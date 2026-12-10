#!/usr/bin/env node
/**
 * Empaquetage et déploiement sur la TV via le CLI de Tizen Studio.
 *
 *   node scripts/tizen.mjs cert              crée un certificat auteur Tizen + profil de signature
 *   node scripts/tizen.mjs package           build/www → dist/FreeTV.wgt, build/diag → dist/FreeTV-Diagnostic.wgt
 *   node scripts/tizen.mjs install [diag]    installe sur la TV (TV_IP dans .env)
 *   node scripts/tizen.mjs launch [diag]     lance l'app sur la TV
 *   node scripts/tizen.mjs debug             lance en mode debug et ouvre un tunnel vers l'inspecteur web
 *
 * Configuration dans .env (jamais commité) : TV_IP, TIZEN_STUDIO, TIZEN_CERT_PROFILE, TIZEN_CERT_PASSWORD
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, readdirSync, mkdirSync, renameSync, rmSync, appendFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { homedir } from 'node:os';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const ENV_FILE = join(ROOT, '.env');

function loadEnv() {
  const env = {};
  if (existsSync(ENV_FILE)) {
    for (const line of readFileSync(ENV_FILE, 'utf8').split('\n')) {
      const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
      if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  }
  return { ...env, ...Object.fromEntries(Object.entries(process.env).filter(([k]) => k in env)) };
}

const env = loadEnv();
const STUDIO = env.TIZEN_STUDIO || join(homedir(), 'tizen-studio');
const TIZEN = join(STUDIO, 'tools', 'ide', 'bin', 'tizen');
const SDB = join(STUDIO, 'tools', 'sdb');
const PROFILE = env.TIZEN_CERT_PROFILE || 'freetv';

const APPS = {
  app: { dir: join(ROOT, 'build', 'www'), wgt: 'FreeTV.wgt', id: 'FrTvPerso1.FreeTV' },
  diag: { dir: join(ROOT, 'build', 'diag'), wgt: 'FreeTV-Diagnostic.wgt', id: 'FrTvDiag01.FreeTVDiag' }
};

function run(cmd, args, opts = {}) {
  console.log('$', [cmd.replace(STUDIO, '$TIZEN_STUDIO'), ...args].join(' ').replace(/-p \S+/, '-p ****'));
  const { allowFail, capture, ...rest } = opts;
  try {
    return execFileSync(cmd, args, { encoding: 'utf8', stdio: capture ? 'pipe' : 'inherit', ...rest });
  } catch (e) {
    // sdb renvoie parfois un code d'erreur alors que la commande a abouti (ex. debug sur Tizen 3.0)
    if (allowFail) return String(e.stdout || '') + String(e.stderr || '');
    throw e;
  }
}

function requireStudio() {
  if (!existsSync(TIZEN)) {
    console.error(`✘ CLI Tizen introuvable : ${TIZEN}\n  Installez Tizen Studio (voir README.md) ou réglez TIZEN_STUDIO dans .env.`);
    process.exit(1);
  }
}

function target() {
  if (!env.TV_IP) {
    console.error('✘ TV_IP manquant dans .env');
    process.exit(1);
  }
  return `${env.TV_IP}:26101`;
}

function connect() {
  const out = run(SDB, ['connect', env.TV_IP], { capture: true });
  console.log(out.trim());
  if (/failed|unable|error/i.test(out)) {
    console.error('✘ Connexion impossible : la TV est-elle allumée, en mode développeur, avec l\'IP de ce PC ?');
    process.exit(1);
  }
}

const commands = {
  cert() {
    requireStudio();
    const password = env.TIZEN_CERT_PASSWORD || randomBytes(12).toString('base64url');
    const keystore = join(homedir(), 'tizen-studio-data', 'keystore', 'author');
    mkdirSync(keystore, { recursive: true });
    run(TIZEN, ['certificate', '-a', PROFILE, '-p', password, '-c', 'FR', '-n', 'FreeTV perso', '-f', PROFILE, '--', keystore]);
    run(TIZEN, ['security-profiles', 'add', '-n', PROFILE, '-a', join(keystore, `${PROFILE}.p12`), '-p', password]);
    // Sous Linux sans trousseau, le CLI ne sait pas relire les mots de passe chiffrés (.pwd) qu'il
    // écrit dans profiles.xml (« Invaild password ») : on y met les valeurs en clair (hors dépôt).
    const profilesXml = join(homedir(), 'tizen-studio-data', 'profile', 'profiles.xml');
    let xml = readFileSync(profilesXml, 'utf8');
    xml = xml
      .replace(/(distributor="0" key="[^"]*" password=")[^"]*"/, (_m, a) => `${a}${password}"`)
      .replace(/(distributor="1" key="[^"]*" password=")[^"]*"/, (_m, a) => `${a}tizenpkcs12passfordsigner"`);
    writeFileSync(profilesXml, xml);
    run(TIZEN, ['cli-config', `profiles.path=${profilesXml}`]);
    if (!env.TIZEN_CERT_PASSWORD) {
      appendFileSync(ENV_FILE, `\nTIZEN_CERT_PASSWORD=${password}\n`);
      console.log('Mot de passe du certificat enregistré dans .env');
    }
    console.log(`✔ Profil de signature « ${PROFILE} » prêt.`);
  },

  package() {
    requireStudio();
    const dist = join(ROOT, 'dist');
    mkdirSync(dist, { recursive: true });
    for (const [name, app] of Object.entries(APPS)) {
      if (!existsSync(join(app.dir, 'config.xml'))) {
        console.error(`✘ ${app.dir} absent : lancez « npm run build »`);
        process.exit(1);
      }
      for (const f of readdirSync(app.dir)) if (f.endsWith('.wgt')) rmSync(join(app.dir, f));
      rmSync(join(app.dir, '.buildResult'), { recursive: true, force: true });
      run(TIZEN, ['package', '-t', 'wgt', '-s', PROFILE, '--', app.dir]);
      const produced = readdirSync(app.dir).find((f) => f.endsWith('.wgt'));
      if (!produced) throw new Error(`Aucun .wgt produit pour ${name}`);
      renameSync(join(app.dir, produced), join(dist, app.wgt));
      console.log(`✔ dist/${app.wgt}`);
    }
  },

  install(which = 'app') {
    requireStudio();
    const app = APPS[which] || APPS.app;
    connect();
    run(TIZEN, ['install', '-n', app.wgt, '-s', target(), '--', join(ROOT, 'dist')]);
  },

  launch(which = 'app') {
    requireStudio();
    const app = APPS[which] || APPS.app;
    connect();
    run(TIZEN, ['run', '-p', app.id, '-s', target()]);
  },

  debug(which = 'app') {
    requireStudio();
    const app = APPS[which] || APPS.app;
    connect();
    // Relance propre ; sur Tizen 3.0 le délai (300) est indispensable, même si app_launcher
    // affiche « unrecognized option --timeout » (sans lui, la réponse est juste « closed »)
    run(SDB, ['-s', target(), 'shell', '0', 'kill', app.id], { capture: true, allowFail: true });
    // Laisse le temps à l'app de se fermer ; sans cela, debug reste parfois bloqué
    execFileSync('sleep', ['2']);
    const out = run(SDB, ['-s', target(), 'shell', '0', 'debug', app.id, '300'], { capture: true, allowFail: true, timeout: 45000 });
    run(SDB, ['-s', target(), 'forward', '--remove', 'tcp:9222'], { capture: true, allowFail: true });
    console.log(out.trim());
    const port = /port:\s*(\d+)/i.exec(out);
    if (!port) {
      console.error('✘ Port de debug introuvable dans la réponse');
      process.exit(1);
    }
    run(SDB, ['-s', target(), 'forward', 'tcp:9222', `tcp:${port[1]}`]);
    console.log('✔ Inspecteur web : ouvrez http://localhost:9222 dans Chrome (ou chrome://inspect → localhost:9222)');
  }
};

const [cmd, arg] = process.argv.slice(2);
if (!commands[cmd]) {
  console.log('Usage : node scripts/tizen.mjs <cert|package|install|launch|debug> [diag]');
  process.exit(1);
}
try {
  commands[cmd](arg);
} catch (e) {
  console.error('✘', e.message.split('\n')[0]);
  process.exit(1);
}
