#!/usr/bin/env node
/**
 * Télécharge la version courante de https://tv.free.fr/ dans vendor/site/ :
 * index.html, bundle JS, CSS et toutes les ressources locales référencées (images, polices…).
 * Le code de Free n'est jamais commité (vendor/ est ignoré par git).
 */
import { mkdir, writeFile, rm } from 'node:fs/promises';
import { dirname, join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'vendor', 'site');
const ORIGIN = 'https://tv.free.fr';
// UA d'un navigateur de bureau : on veut exactement ce que reçoit le site web.
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36';

const ASSET_EXT = 'png|jpe?g|svg|webp|gif|avif|woff2?|ttf|otf|eot|ico|json|mp4|webm|mp3|wav|webmanifest';
// Chemins relatifs à la racine du site trouvés dans le JS (ex. "./img/logo/x.png", "img/…", "/img/…")
const JS_ASSET_RE = new RegExp(`["'\`](?:\\.?/)?((?:img|images|assets|fonts|static|icons|media|locales|i18n|lottie|animations)/[^"'\`\\s?#$]+\\.(?:${ASSET_EXT}))`, 'g');
// url(...) dans le CSS, relatives au fichier CSS
const CSS_URL_RE = /url\(\s*(['"]?)([^'")]+)\1\s*\)/g;

async function get(path) {
  const url = new URL(path, ORIGIN + '/').href;
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`HTTP ${res.status} pour ${url}`);
  return Buffer.from(await res.arrayBuffer());
}

async function save(relPath, buf) {
  const dest = join(OUT, relPath);
  await mkdir(dirname(dest), { recursive: true });
  await writeFile(dest, buf);
}

function normalize(p) {
  // Retire le "./" ou "/" de tête et normalise les ".."
  return posix.normalize(p.replace(/^\.?\//, '')).replace(/^\/+/, '');
}

async function main() {
  await rm(OUT, { recursive: true, force: true });
  await mkdir(OUT, { recursive: true });

  const html = (await get('/')).toString('utf8');
  await save('index.html', html);

  const scripts = [...html.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)].map((m) => normalize(m[1]));
  const styles = [...html.matchAll(/<link[^>]*rel="stylesheet"[^>]*href="([^"]+)"/g)].map((m) => normalize(m[1]));
  const icons = [...html.matchAll(/<link[^>]*rel="(?:icon|apple-touch-icon)"[^>]*href="([^"]+)"/g)].map((m) => normalize(m[1]));
  if (scripts.length === 0 || styles.length === 0) {
    throw new Error('index.html inattendu : aucun script ou CSS trouvé (le site a changé ?)');
  }

  const assets = new Set(icons);
  const failed = [];

  for (const s of scripts) {
    const buf = await get(s);
    await save(s, buf);
    for (const m of buf.toString('utf8').matchAll(JS_ASSET_RE)) assets.add(normalize(m[1]));
    // Gabarits `…/img/nom_${cond?"a":"b"}.ext` : on récupère les deux variantes
    for (const m of buf.toString('utf8').matchAll(/`\/?((?:img|assets|fonts)\/[^`$]*)\$\{[^}]*?\?"([\w-]+)":"([\w-]+)"\}([^`$]*\.(?:svg|png|jpe?g|webp))`/g)) {
      assets.add(normalize(m[1] + m[2] + m[4]));
      assets.add(normalize(m[1] + m[3] + m[4]));
    }
    console.log(`JS   ${s} (${(buf.length / 1024).toFixed(0)} Ko)`);
  }
  for (const c of styles) {
    const buf = await get(c);
    await save(c, buf);
    for (const m of buf.toString('utf8').matchAll(CSS_URL_RE)) {
      const ref = m[2];
      if (/^(data:|https?:|#)/.test(ref)) continue;
      // Relatif au CSS, sauf s'il commence par "/"
      assets.add(ref.startsWith('/') ? normalize(ref) : normalize(posix.join(posix.dirname(c), ref.split(/[?#]/)[0])));
    }
    console.log(`CSS  ${c} (${(buf.length / 1024).toFixed(0)} Ko)`);
  }

  let ok = 0;
  // Téléchargements en parallèle, par lots de 8
  const list = [...assets];
  for (let i = 0; i < list.length; i += 8) {
    await Promise.all(list.slice(i, i + 8).map(async (a) => {
      try {
        await save(a, await get(a));
        ok++;
      } catch (e) {
        failed.push(`${a} → ${e.message}`);
      }
    }));
  }

  const manifest = { origin: ORIGIN, fetchedAt: new Date().toISOString(), scripts, styles, assets: list, failed };
  await writeFile(join(OUT, 'fetch-manifest.json'), JSON.stringify(manifest, null, 2));
  console.log(`Ressources : ${ok}/${list.length} téléchargées`);
  if (failed.length) console.warn(`⚠ ${failed.length} ressources introuvables (souvent des chemins construits dynamiquement) :\n  ` + failed.slice(0, 15).join('\n  '));
}

main().catch((e) => {
  console.error('✘ fetch-site :', e.message);
  process.exit(1);
});
