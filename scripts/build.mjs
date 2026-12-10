#!/usr/bin/env node
/**
 * Construit l'app Tizen à partir de vendor/site/ (voir fetch-site.mjs) :
 *   build/www/   → app Free TV recompilée pour Chromium 47 (Tizen 3.0)
 *   build/diag/  → app de diagnostic
 *
 * Étapes : correctifs ciblés du bundle → Babel (ES5) → vérification ES5 (acorn)
 *          → CSS (variables résolues, préfixes) → index.html → config.xml + icône.
 */
import { readFile, writeFile, mkdir, rm, cp, access } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { transformAsync } from '@babel/core';
import presetEnv from '@babel/preset-env';
import postcss from 'postcss';
import autoprefixer from 'autoprefixer';
import * as acorn from 'acorn';
import { scopeCustomProperties } from './css-vars.mjs';
import { legacyCss } from './css-legacy.mjs';
import { makeIcon, makeSiteIcon } from './make-icon.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const VENDOR = join(ROOT, 'vendor', 'site');
const OUT = join(ROOT, 'build', 'www');
const OUT_DIAG = join(ROOT, 'build', 'diag');
const TARGET = { chrome: '47' };

const log = (...a) => console.log('•', ...a);

/** Lit .env (clé=valeur) sans dépendance. */
async function readEnv() {
  const env = {};
  try {
    for (const line of (await readFile(join(ROOT, '.env'), 'utf8')).split('\n')) {
      const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
      if (m) env[m[1]] = m[2];
    }
  } catch { /* pas de .env */ }
  // L'environnement l'emporte (ex. « DEV_LOG_URL= npm run build » pour un paquet sans journaux)
  for (const k of ['DEV_LOG_URL']) if (k in process.env) env[k] = process.env[k];
  return env;
}

/* ------------------------------------------------------------------ */
/* Correctifs du bundle : chacun DOIT s'appliquer, sinon le build échoue */
/* (signe que tv.free.fr a changé et qu'il faut revoir le correctif).   */
/* ------------------------------------------------------------------ */
function patchBundle(src) {
  const applied = [];
  function patch(name, re, replacer, { min = 1 } = {}) {
    let count = 0;
    src = src.replace(re, (...m) => {
      count++;
      return typeof replacer === 'function' ? replacer(...m) : replacer;
    });
    if (count < min) throw new Error(`Correctif « ${name} » introuvable dans le bundle (le site a changé ?)`);
    applied.push(`${name} (×${count})`);
  }

  // 1. immer : remplacer la classe Immer embarquée (sans plugin ES5) par celle du boot.
  const immerMatch = /new ([\w$]+)\(\{useProxies:/.exec(src);
  if (!immerMatch) throw new Error('Correctif « immer » : instanciation easy-peasy introuvable');
  const immerClass = immerMatch[1].replace(/\$/g, '\\$');
  patch('immer → window.__FTV_Immer', new RegExp(`new ${immerClass}(?![\\w$])`, 'g'), 'new window.__FTV_Immer', { min: 2 });

  // 2. Base du routeur : le site attend /_web/<version>/ ou /, l'app est en file://…/index.html
  patch(
    'basename du routeur',
    /([\w$]+)=([\w$]+)\.match\("\^\/_web\/\[\^\/\]\+"\),([\w$]+)=\1\?`\$\{\1\[0\]\}\/`:"\/"/g,
    (_m, a, _b, c) => `${a}=null,${c}=window.__FTV_BASENAME__`
  );

  // 3. Import dynamique (mocks MSW, jamais utilisés en production) et import.meta
  patch('import() dynamique', /\bimport\(("[^"]+")\)/g, 'Promise.reject(new Error("import dynamique désactivé"))');
  patch('import.meta.url', /\bimport\.meta\.url\b/g, 'location.href', { min: 0 });

  // 3b. Export final ajouté par Vite (le bundle devient un script classique)
  patch('export final', /\bexport\s*\{[^}]*\};?\s*$/, '', { min: 0 });

  // 3c. Connexion OAuth (redirection hors de l'app) → écran d'appairage par code (boot/pairing.js)
  patch(
    'OAuth → appairage',
    /window\.location\.assign\(([\w$]+)\.result\.redirect_url\)/g,
    (_m, v) => `window.__FTV_PAIR__(${v}.result.redirect_url)`,
    { min: 2 }
  );

  // 3e. Accès au store et au changement de chaîne du lecteur (zapping Chaîne +/− : boot/tv.js)
  patch(
    'exposition du store',
    /(webStore=createStore\(webModel,\{[^}]*\}\));/,
    (_m, def) => `${def};window.__FTV_STORE__=webStore;window.__FTV_SWITCH_CHANNEL__=switchChannel;`
  );

  // 3f. Chiffrement : le Widevine de Tizen 3.0 (2017) ne gère pas « cbcs » ; si le site l'annonce,
  //     le serveur renvoie des Replay en dash_cbcs que la TV ne déchiffre pas (lecture bloquée).
  patch(
    'chiffrement cenc seul',
    /selectedStreamingType:([\w$]+)\.DASH,availableCiphers:\["cbcs","cenc"\]/g,
    (_m, q) => `selectedStreamingType:${q}.DASH,availableCiphers:window.__FTV_CIPHERS__||["cbcs","cenc"]`,
    { min: 2 }
  );

  // 3g. Compteur des pubs : sur la TV, currentTime de certaines pubs ne bouge pas (00:00 figé) →
  //     repli sur l'horloge (boot/tv.js, __FTV_AD_ELAPSED__)
  patch(
    'compteur de pub',
    /Annonce \$\{([\w$]+)\} sur \$\{([\w$]+)\} - \$\{([\w$]+)\(Math\.floor\(([\w$]+)-([\w$]+)\)\)\}/,
    (_m, pos, len, fmt, dur, rem) =>
      `Annonce \${${pos}} sur \${${len}} - \${${fmt}(Math.floor(window.__FTV_AD_ELAPSED__?window.__FTV_AD_ELAPSED__(${dur},${rem},${pos},${len}):${dur}-${rem}))}`
  );

  // 3h. clamp() (Chrome 79+) dans les styles posés en JS par la barre de lecture : rejeté par
  //     Chromium 47, le curseur et la progression restaient figés à 0.
  patch(
    'barre de lecture : clamp(0%, x%, 100%)',
    /`clamp\(0%, \$\{([^`{}]+)\}%, 100%\)`/g,
    (_m, x) => `Math.min(Math.max(${x},0),100)+"%"`,
    { min: 3 }
  );
  patch(
    'barre de lecture : clamp(calc…)',
    /([\w$]+)\.style\.left=`clamp\(calc\(0% \+ \$\{([\w$]+)\}px\), \$\{([\w$]+)\}%, calc\(100% - \$\{\2\}px\)\)`/,
    (_m, el, half, pct) => `${el}.style.left=window.__FTV_CLAMP_PX__(${el},${pct},${half})`
  );

  // 3i. « Pour vous » : pas de lecteur d'aperçu en direct en tête de page (lourd sur la TV) ;
  //     la page commence directement par « Reprendre avec… »
  patch('accueil sans lecteur', /jsxRuntimeExports\.jsx\(LiveSection,\{\}\),/, 'null,');

  // 3j. Choix de saison : le Select n'a pas de valeur initiale et affiche toujours la 1re saison,
  //     même sur …/season_07 (retour arrière, lien direct). On lui passe la saison de l'URL ;
  //     l'objet doit rester le même d'un rendu à l'autre (useEffect sur la valeur) : boot/tv.js.
  patch(
    'saison affichée',
    /(function MultiPageList\(\{pageMulti:[\w$]+,segmentedId:([\w$]+)=""[\s\S]{0,1500}?)jsx\(Select,\{options:([\w$]+)\.map\(\(\{id:([\w$]+),title:([\w$]+)\}\)=>\(\{value:\4,text:\5\|\|""\}\)\),onSelect:([\w$]+)\}\)/,
    (_m, pre, seg, list, id, title, onSel) =>
      `${pre}jsx(Select,{options:${list}.map(({id:${id},title:${title}})=>({value:${id},text:${title}||""})),value:window.__FTV_SEASON__(${list},${seg}),onSelect:${onSel}})`
  );

  // 3k. Page Chaînes, vue « Tout » (et Favoris/Incluses) : sans les chaînes locales ni étrangères
  //     (boot/tv.js, __FTV_HIDE_CHANNEL__) ; l'onglet de catégorie « Locale » les montre toujours.
  patch(
    'chaînes masquées',
    /return ([\w$]+)&&([\w$]+)\?([\w$]+)==null\?void 0:\3\.includeMosaics:\1\|\|([\w$]+)===([\w$]+)\.categoryId\}/,
    (_m, mo, uo, cfg, je, no) =>
      `return ${mo}&&${uo}?${cfg}==null?void 0:${cfg}.includeMosaics:${mo}?!(window.__FTV_HIDE_CHANNEL__&&window.__FTV_HIDE_CHANNEL__(${no})):${je}===${no}.categoryId}`
  );

  // 3l. Sentry (remontée d'erreurs vers Free) : inutile ici, et ses intégrations enveloppent chaque
  //     setTimeout / addEventListener (coûteux sur la TV) → jamais initialisé
  patch('Sentry désactivé', /function initializeSentry\(\)\{init\(\{dsn:[^}]*\}\)\}/, 'function initializeSentry(){}');

  // 3m. Free Ciné : sans les grandes bannières promotionnelles (une tuile de presque tout l'écran,
  //     lourde à afficher et à parcourir à la télécommande) ; on garde les rangées de films
  patch(
    'Free Ciné sans bannières',
    /HANDLED_SECTION_TYPES=\["contents","group_banner","groups","head","grid_banner","contents_landscape","content_banner"\]/,
    'HANDLED_SECTION_TYPES=["contents","groups","head","contents_landscape"]'
  );

  // 3d. Chemins absolus vers les ressources locales : en file:// ils pointeraient à la racine du disque
  patch('chemins /img/ → img/', /(["'`])\/(img|landing|fonts)\//g, (_m, q, dir) => `${q}${dir}/`, { min: 10 });

  // 4. Regex \p{Diacritic} construite à l'exécution : Babel ne peut pas la transpiler
  patch('regex \\p{Diacritic}', /new RegExp\("\\\\p\{Diacritic\}","gu"\)/g, '/[\\u0300-\\u036f]/g');

  // Alerte sur d'autres RegExp dynamiques à drapeaux modernes (non bloquant)
  const risky = [...src.matchAll(/new RegExp\([^)]{0,80},\s*"[a-z]*[usyd][a-z]*"\)/g)].map((m) => m[0]);
  if (risky.length) console.warn('⚠ RegExp dynamiques à drapeaux modernes (à surveiller) :\n  ' + risky.slice(0, 5).join('\n  '));

  return { src, applied };
}

/* ---------------------------- JavaScript ---------------------------- */
async function toES5(code, { filename, sourceType }) {
  const res = await transformAsync(code, {
    filename,
    sourceType,
    babelrc: false,
    configFile: false,
    compact: true,
    comments: false,
    // { ...props } (omniprésent avec React) : Object.assign plutôt qu'un defineProperty par clé,
    // nettement plus rapide sur le V8 de 2017
    assumptions: { setSpreadProperties: true },
    presets: [[presetEnv, { targets: TARGET, forceAllTransforms: true, modules: false, useBuiltIns: false }]]
  });
  return res.code;
}

function assertES5(code, name) {
  try {
    acorn.parse(code, { ecmaVersion: 5, sourceType: 'script' });
  } catch (e) {
    const pos = e.pos ?? 0;
    throw new Error(`${name} n'est pas de l'ES5 valide (${e.message}) près de : ${code.slice(Math.max(0, pos - 80), pos + 80)}`);
  }
}

async function buildBoot() {
  const res = await esbuild.build({
    entryPoints: [join(ROOT, 'app', 'boot', 'index.js')],
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: 'esnext',
    write: false,
    logLevel: 'warning',
    define: { 'process.env.NODE_ENV': '"production"' }
  });
  const es5 = await toES5(res.outputFiles[0].text, { filename: 'boot.js', sourceType: 'script' });
  assertES5(es5, 'boot.js');
  return es5;
}

async function buildApp(jsPath) {
  const original = await readFile(jsPath, 'utf8');
  const { src, applied } = patchBundle(original);
  log('Correctifs appliqués :', applied.join(', '));
  const t0 = Date.now();
  const es5 = await toES5(src, { filename: 'app.js', sourceType: 'module' });
  log(`Babel : ${(original.length / 1e6).toFixed(2)} Mo → ${(es5.length / 1e6).toFixed(2)} Mo en ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  // Le bundle était un module ES (strict, portée propre) : on reproduit ça dans une IIFE.
  const wrapped = '(function(){"use strict";\n' + es5 + '\n}).call(window);';
  assertES5(wrapped, 'app.js');
  return wrapped;
}

/* ------------------------------- CSS -------------------------------- */
async function buildCss(cssPath) {
  const css = await readFile(cssPath, 'utf8');
  let aspects = [];
  let stats = {};
  const result = await postcss([
    scopeCustomProperties(), // résout toutes les var(--x) : globales et propres aux composants
    legacyCss({ onAspect: (a, s) => { aspects = a; stats = s; } }), // grid, gap, aspect-ratio, #rrggbbaa…
    autoprefixer({ overrideBrowserslist: ['chrome 47'] })
  ]).process(css, { from: cssPath });
  const left = (result.css.match(/var\(--/g) || []).length;
  log(`CSS : ${(css.length / 1024).toFixed(0)} Ko, var() restants non résolus : ${left}`);
  log(`CSS Chromium 47 : ${Object.entries(stats).map(([k, v]) => `${k} ${v}`).join(', ')}`);
  if (!stats.grid || !stats.gap || !aspects.length) throw new Error('Conversion CSS legacy : aucune grille/gap/aspect-ratio trouvé (le site a changé ?)');
  return { css: result.css, aspects };
}

/* ------------------------------ HTML -------------------------------- */
function indexHtml(logUrl, aspects) {
  return `<!DOCTYPE html>
<html lang="fr" class="web">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=1920">
  <title>Free TV</title>
  <base href="./">
  ${logUrl ? `<script>window.__FTV_LOG_URL__=${JSON.stringify(logUrl)};</script>` : ''}
  <script>window.__FTV_ASPECT__=${JSON.stringify(aspects)};</script>
  <link rel="stylesheet" href="assets/app.css">
  <link rel="stylesheet" href="ftv.css">
  <script src="$WEBAPIS/webapis/webapis.js"></script>
  <script src="boot.js"></script>
</head>
<body>
  <div id="root"></div>
  <div id="modal-root"></div>
  <script src="assets/app.js"></script>
</body>
</html>
`;
}

async function exists(p) {
  try { await access(p); return true; } catch { return false; }
}

async function main() {
  const manifestPath = join(VENDOR, 'fetch-manifest.json');
  if (!(await exists(manifestPath))) throw new Error('vendor/site absent : lancez d\'abord « npm run fetch »');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  if (manifest.scripts.length !== 1 || manifest.styles.length !== 1) {
    throw new Error(`Attendu 1 script et 1 CSS, trouvé ${manifest.scripts.length} et ${manifest.styles.length} (le site a changé ?)`);
  }

  // Icône (générée une fois)
  const iconPath = join(ROOT, 'app', 'icon.png');
  if (!(await exists(iconPath))) await writeFile(iconPath, makeIcon());

  /* --- App principale --- */
  await rm(OUT, { recursive: true, force: true });
  await cp(VENDOR, OUT, { recursive: true });
  await rm(join(OUT, 'fetch-manifest.json'), { force: true });
  await rm(join(OUT, manifest.scripts[0]), { force: true });
  await rm(join(OUT, manifest.styles[0]), { force: true });

  const [boot, app, { css, aspects }] = await Promise.all([
    buildBoot(),
    buildApp(join(VENDOR, manifest.scripts[0])),
    buildCss(join(VENDOR, manifest.styles[0]))
  ]);
  await mkdir(join(OUT, 'assets'), { recursive: true });
  await writeFile(join(OUT, 'boot.js'), boot);
  await writeFile(join(OUT, 'assets', 'app.js'), app);
  await writeFile(join(OUT, 'assets', 'app.css'), css);
  const env = await readEnv();
  const logUrl = env.DEV_LOG_URL || '';
  if (logUrl) log(`Journaux distants activés → ${logUrl}`);
  await writeFile(join(OUT, 'index.html'), indexHtml(logUrl, aspects));
  await cp(join(ROOT, 'app', 'ftv.css'), join(OUT, 'ftv.css'));
  await cp(join(ROOT, 'app', 'config.xml'), join(OUT, 'config.xml'));
  // Icône de l'app : logo FreeTV du site s'il est présent, sinon l'icône générée (app/icon.png)
  const siteLogo = join(VENDOR, 'img', 'logo', 'freetv-150x80.svg');
  if (await exists(siteLogo)) await writeFile(join(OUT, 'icon.png'), makeSiteIcon(await readFile(siteLogo, 'utf8')));
  else await cp(iconPath, join(OUT, 'icon.png'));
  log(`App : build/www/ (boot ${(boot.length / 1024).toFixed(0)} Ko, site du ${manifest.fetchedAt})`);

  /* --- App de diagnostic --- */
  await rm(OUT_DIAG, { recursive: true, force: true });
  await cp(join(ROOT, 'diagnostic'), OUT_DIAG, { recursive: true });
  await cp(iconPath, join(OUT_DIAG, 'icon.png'));
  await writeFile(join(OUT_DIAG, 'log-config.js'), `window.__FTV_LOG_URL__=${JSON.stringify(logUrl)};\n`);
  assertES5(await readFile(join(OUT_DIAG, 'diag.js'), 'utf8'), 'diag.js');
  log('Diagnostic : build/diag/');
}

main().catch((e) => {
  console.error('✘ build :', e.message);
  process.exit(1);
});
