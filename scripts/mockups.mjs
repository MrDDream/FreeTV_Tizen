#!/usr/bin/env node
/**
 * Maquettes de l'app pour le README (docs/mockups/*.png), dessinées en SVG et rendues par resvg.
 *
 * Elles reprennent la mise en page relevée sur la TV, mais avec des visuels et des titres fictifs :
 * aucune image de programme ni aucun logo de chaîne (propriété de leurs ayants droit) n'est publié.
 * Police : Nunito (celle du site, licence OFL), lue dans build/ ou vendor/ si présente, sinon
 * DejaVu Sans du système.
 *
 *   node scripts/mockups.mjs
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';
import { Resvg } from '@resvg/resvg-js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'docs', 'mockups');
const W = 1920, H = 1080;

// ───────────────────────── Police ─────────────────────────

/** WOFF 1.0 → TTF (resvg ne lit pas le WOFF) : tables décompressées et réassemblées. */
function woffToTtf(buf) {
  const flavor = buf.readUInt32BE(4);
  const n = buf.readUInt16BE(12);
  const tables = [];
  for (let i = 0; i < n; i++) {
    const p = 44 + i * 20;
    const tag = buf.readUInt32BE(p), off = buf.readUInt32BE(p + 4);
    const comp = buf.readUInt32BE(p + 8), orig = buf.readUInt32BE(p + 12), sum = buf.readUInt32BE(p + 16);
    const raw = buf.subarray(off, off + comp);
    tables.push({ tag, sum, data: comp < orig ? inflateSync(raw) : raw });
  }
  let size = 12 + 16 * n;
  for (const t of tables) size += (t.data.length + 3) & ~3;
  const out = Buffer.alloc(size);
  const es = Math.floor(Math.log2(n));
  out.writeUInt32BE(flavor, 0);
  out.writeUInt16BE(n, 4);
  out.writeUInt16BE(16 * 2 ** es, 6);
  out.writeUInt16BE(es, 8);
  out.writeUInt16BE(16 * n - 16 * 2 ** es, 10);
  let off = 12 + 16 * n;
  tables.forEach((t, i) => {
    const p = 12 + i * 16;
    out.writeUInt32BE(t.tag, p);
    out.writeUInt32BE(t.sum, p + 4);
    out.writeUInt32BE(off, p + 8);
    out.writeUInt32BE(t.data.length, p + 12);
    t.data.copy(out, off);
    off += (t.data.length + 3) & ~3;
  });
  return out;
}

function fonts() {
  const dirs = [join(ROOT, 'build', 'www', 'fonts'), join(ROOT, 'vendor', 'site', 'fonts')];
  const names = ['nunito-v25-latin-regular.woff', 'nunito-v25-latin-700.woff'];
  for (const d of dirs) {
    if (!names.every((f) => existsSync(join(d, f)))) continue;
    const tmp = join(tmpdir(), 'ftv-mockups-fonts');
    mkdirSync(tmp, { recursive: true });
    return {
      family: 'Nunito',
      files: names.map((f) => {
        const p = join(tmp, f.replace(/\.woff$/, '.ttf'));
        writeFileSync(p, woffToTtf(readFileSync(join(d, f))));
        return p;
      })
    };
  }
  return { family: 'DejaVu Sans', files: [] };
}

// ───────────────────────── Briques ─────────────────────────

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Texte ; o = { size, weight, fill, anchor, opacity } */
function text(x, y, s, o = {}) {
  return `<text x="${x}" y="${y}" font-size="${o.size || 28}" font-weight="${o.weight || 400}" fill="${o.fill || '#fff'}"` +
    (o.anchor ? ` text-anchor="${o.anchor}"` : '') + (o.opacity ? ` opacity="${o.opacity}"` : '') +
    (o.spacing ? ` letter-spacing="${o.spacing}"` : '') + `>${esc(s)}</text>`;
}

/** Contour de sélection de la télécommande (fin contour blanc qui suit la forme) */
function focus(x, y, w, h, r = 12) {
  return `<rect x="${x - 7}" y="${y - 7}" width="${w + 14}" height="${h + 14}" rx="${r + 7}" fill="none" stroke="#fff" stroke-width="4"/>`;
}

let uid = 0;
/**
 * Visuel fictif : dégradé, collines ou soleil stylisés, et titre en grandes lettres.
 * Remplace les images de programme, qui ne peuvent pas être publiées.
 */
function art(x, y, w, h, palette, title, opt = {}) {
  const id = `a${uid++}`;
  const [c1, c2, c3] = palette;
  const r = opt.r == null ? 10 : opt.r;
  const big = Math.min(h * 0.2, (w * 1.2) / Math.max(title.length, 6));
  const motif = opt.motif || 'hills';
  let shapes = '';
  if (motif === 'hills') {
    shapes = `<path d="M${x},${y + h * 0.72} Q${x + w * 0.25},${y + h * 0.48} ${x + w * 0.5},${y + h * 0.68} T${x + w},${y + h * 0.6} V${y + h} H${x} Z" fill="${c3}" opacity="0.55"/>` +
      `<path d="M${x},${y + h * 0.85} Q${x + w * 0.35},${y + h * 0.66} ${x + w * 0.7},${y + h * 0.84} T${x + w},${y + h * 0.8} V${y + h} H${x} Z" fill="${c3}" opacity="0.85"/>`;
  } else if (motif === 'sun') {
    shapes = `<circle cx="${x + w * 0.72}" cy="${y + h * 0.42}" r="${h * 0.26}" fill="${c3}" opacity="0.7"/>` +
      `<rect x="${x}" y="${y + h * 0.7}" width="${w}" height="${h * 0.3}" fill="${c3}" opacity="0.35"/>`;
  } else if (motif === 'stripes') {
    for (let i = 0; i < 5; i++) {
      shapes += `<path d="M${x + w * (0.35 + i * 0.16)},${y} l${-h * 0.6},${h} h${w * 0.06} l${h * 0.6},${-h} z" fill="${c3}" opacity="0.35"/>`;
    }
  } else if (motif === 'circles') {
    shapes = `<circle cx="${x + w * 0.2}" cy="${y + h * 0.3}" r="${h * 0.22}" fill="${c3}" opacity="0.45"/>` +
      `<circle cx="${x + w * 0.85}" cy="${y + h * 0.8}" r="${h * 0.35}" fill="${c3}" opacity="0.45"/>`;
  }
  return `<defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient>` +
    `<clipPath id="${id}c"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}"/></clipPath></defs>` +
    `<g clip-path="url(#${id}c)"><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="url(#${id})"/>${shapes}` +
    (title ? text(x + w * 0.07, y + h * 0.5 + big * 0.35, title.toUpperCase(), { size: big, weight: 700, opacity: 0.92, spacing: 1 }) : '') +
    (opt.badge ? `<rect x="${x + w - 128}" y="${y + h - 46}" width="112" height="32" rx="6" fill="#d62727"/>` +
      text(x + w - 72, y + h - 23, opt.badge, { size: 20, weight: 700, anchor: 'middle' }) : '') +
    (opt.progress != null ? `<rect x="${x}" y="${y + h - 8}" width="${w}" height="8" fill="#000" opacity="0.5"/><rect x="${x}" y="${y + h - 8}" width="${w * opt.progress}" height="8" fill="#ffd400"/>` : '') +
    `</g>`;
}

const P = {
  sea: ['#0f4c75', '#1b262c', '#3282b8'], forest: ['#2d6a4f', '#081c15', '#52b788'],
  dusk: ['#5a189a', '#10002b', '#ff9e00'], fire: ['#9d0208', '#370617', '#f48c06'],
  ice: ['#48cae4', '#023e8a', '#caf0f8'], sand: ['#bc6c25', '#283618', '#fefae0'],
  rose: ['#c9184a', '#590d22', '#ffb3c1'], night: ['#22223b', '#0b090a', '#9a8c98'],
  lime: ['#55a630', '#004b23', '#bfd200'], steel: ['#495057', '#121212', '#adb5bd'],
  coral: ['#e76f51', '#264653', '#f4a261'], violet: ['#7b2cbf', '#240046', '#e0aaff']
};

/** En-tête du site : logo, onglets (pilule blanche sur l'onglet actif), profil */
function header(active) {
  const tabs = ['Pour vous', 'Chaînes', 'Replay', 'Free Ciné', 'Guide'];
  let x = 210, s = `<rect width="${W}" height="84" fill="#1c1c1c"/>` +
    text(58, 54, 'Free TV', { size: 30, weight: 700 });
  for (const t of tabs) {
    const w = t.length * 15 + 60;
    if (t === active) s += `<rect x="${x}" y="17" width="${w}" height="50" rx="25" fill="#fff"/>`;
    s += text(x + w / 2, 50, t, { size: 26, fill: t === active ? '#161616' : '#bdbdbd', anchor: 'middle', weight: t === active ? 700 : 400 });
    x += w + 26;
  }
  s += `<circle cx="1757" cy="42" r="30" fill="#373737"/><circle cx="1753" cy="38" r="11" stroke="#e0e0e0" stroke-width="4" fill="none"/>` +
    `<path d="M1761,46 l9,9" stroke="#e0e0e0" stroke-width="4" stroke-linecap="round"/>` +
    `<circle cx="1840" cy="42" r="26" fill="#2d6a4f"/>` + text(1840, 52, 'C', { size: 28, weight: 700, anchor: 'middle' });
  return s;
}

function page(body, bg = '#181818') {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="${FONT.family}">` +
    `<rect width="${W}" height="${H}" fill="${bg}"/>${body}</svg>`;
}

/** Rangée de vignettes 16:9 avec titre et sous-titre */
function row(y, title, items, o = {}) {
  const w = o.w || 400, h = Math.round(w * 9 / 16), gap = 28;
  let s = text(100, y, title, { size: 34, weight: 700 });
  items.forEach((it, i) => {
    const x = 100 + i * (w + gap);
    s += art(x, y + 26, w, h, it.p, it.t, { motif: it.m, progress: it.progress, badge: it.badge });
    if (it.sub) s += text(x, y + 26 + h + 40, it.sub, { size: 24, fill: '#bdbdbd' });
    if (o.focus === i) s += focus(x, y + 26, w, h, 10);
  });
  return s;
}

// ───────────────────────── Écrans ─────────────────────────

function accueil() {
  return page(header('Pour vous') +
    row(160, 'Reprendre avec le profil de Camille', [
      { p: P.sea, t: 'Mission Océan', m: 'sun', progress: 0.62, sub: 'Mission Océan · S02E04' },
      { p: P.forest, t: 'Rivière sauvage', m: 'hills', progress: 0.25, sub: 'Rivière sauvage' },
      { p: P.fire, t: 'Brigade Sud', m: 'stripes', progress: 0.8, sub: 'Brigade Sud · S07E12' },
      { p: P.ice, t: 'Nuit polaire', m: 'hills', progress: 0.4, sub: 'Nuit polaire' }
    ], { focus: 0 }) +
    row(520, 'Les programmes du moment', [
      { p: P.dusk, t: 'Le grand quiz', m: 'circles', sub: 'Divertissement' },
      { p: P.sand, t: 'Terres lointaines', m: 'sun', sub: 'Documentaire' },
      { p: P.rose, t: 'Atelier pâtisserie', m: 'circles', sub: 'Cuisine' },
      { p: P.night, t: 'Le journal', m: 'stripes', sub: 'Information' }
    ]) +
    row(880, 'Séries', [
      { p: P.coral, t: 'Les voisins', m: 'hills' }, { p: P.violet, t: 'Code rouge', m: 'stripes' },
      { p: P.lime, t: 'La ferme', m: 'hills' }, { p: P.steel, t: 'Enquêtes', m: 'circles' }
    ]));
}

function chaines() {
  const tabs = ['Tout', 'Incluses', 'Généralistes', 'Info', 'Sport', 'Jeunesse', 'Locale'];
  let s = header('Chaînes'), x = 100;
  tabs.forEach((t, i) => {
    const w = t.length * 14 + 56;
    s += `<rect x="${x}" y="122" width="${w}" height="52" rx="26" fill="${i === 0 ? '#fff' : '#262626'}"/>` +
      text(x + w / 2, 157, t, { size: 24, weight: i === 0 ? 700 : 400, fill: i === 0 ? '#161616' : '#e0e0e0', anchor: 'middle' });
    x += w + 18;
  });
  const progs = [
    ['Le journal', P.night, 'stripes', '20h00 – 20h45', 0.3], ['Le grand quiz', P.dusk, 'circles', '19h55 – 20h50', 0.42],
    ['Terres lointaines', P.sand, 'sun', '19h30 – 20h25', 0.6], ['Les voisins', P.coral, 'hills', '20h05 – 20h50', 0.1],
    ['Mission Océan', P.sea, 'sun', '19h45 – 20h40', 0.5], ['Code rouge', P.violet, 'stripes', '20h00 – 21h00', 0.28],
    ['Rivière sauvage', P.forest, 'hills', '19h20 – 20h15', 0.74], ['Atelier pâtisserie', P.rose, 'circles', '19h50 – 20h35', 0.47],
    ['Enquêtes', P.steel, 'circles', '20h10 – 21h05', 0.05], ['Nuit polaire', P.ice, 'hills', '19h40 – 20h30', 0.55],
    ['La ferme', P.lime, 'hills', '19h35 – 20h20', 0.66], ['Brigade Sud', P.fire, 'stripes', '20h00 – 20h55', 0.33]
  ];
  const cw = 404, ch = 227, gx = 36, gy = 116;
  progs.forEach(([t, p, m, time, pr], i) => {
    const cx = 100 + (i % 4) * (cw + gx), cy = 214 + Math.floor(i / 4) * (ch + gy);
    s += art(cx, cy, cw, ch, p, t, { motif: m, progress: pr, badge: 'En direct' });
    s += `<rect x="${cx + 14}" y="${cy + 14}" width="76" height="40" rx="8" fill="#000" opacity="0.7"/>` +
      text(cx + 52, cy + 42, String(i + 1).padStart(3, '0'), { size: 24, weight: 700, anchor: 'middle' });
    s += text(cx, cy + ch + 36, t, { size: 26, weight: 700 }) + text(cx, cy + ch + 70, time, { size: 22, fill: '#bdbdbd' });
    if (i === 5) s += focus(cx, cy, cw, ch, 10);
  });
  return page(s);
}

function fiche() {
  let s = header('Replay');
  // Bandeau de la série
  s += art(980, 84, 940, 470, P.fire, '', { motif: 'stripes', r: 0 }) +
    `<defs><linearGradient id="fade" x1="0" x2="1"><stop offset="0" stop-color="#181818"/><stop offset="0.45" stop-color="#181818" stop-opacity="0"/></linearGradient>` +
    `<linearGradient id="fadeb" x1="0" y1="0" x2="0" y2="1"><stop offset="0.6" stop-color="#181818" stop-opacity="0"/><stop offset="1" stop-color="#181818"/></linearGradient></defs>` +
    `<rect x="980" y="84" width="940" height="470" fill="url(#fade)"/><rect x="980" y="84" width="940" height="470" fill="url(#fadeb)"/>`;
  s += text(100, 160, '‹  Retour', { size: 26, fill: '#bdbdbd' }) +
    text(100, 250, 'Brigade Sud', { size: 64, weight: 700 }) +
    text(100, 300, 'Série · Cuisine · 10 saisons', { size: 26, fill: '#bdbdbd' }) +
    text(100, 360, 'Un chef au caractère bien trempé parcourt la France pour redresser', { size: 26, fill: '#e0e0e0' }) +
    text(100, 396, 'des restaurants au bord de la faillite.', { size: 26, fill: '#e0e0e0' });
  // Sélecteur de saison
  s += `<rect x="100" y="452" width="230" height="64" rx="32" fill="#262626"/>` +
    text(150, 494, 'Saison 7', { size: 28, weight: 700 }) +
    `<path d="M290,478 l10,10 l10,-10" stroke="#fff" stroke-width="4" fill="none" stroke-linecap="round"/>`;
  const eps = [
    ['Marseille (2/2)', 'Diffusé le 09/08/2025 · 45 min', 0],
    ['Marseille (1/2)', 'Diffusé le 02/08/2025 · 45 min', 0.35],
    ['Toulon', 'Diffusé le 26/07/2025 · 46 min', 1],
    ['Nîmes', 'Diffusé le 19/07/2025 · 44 min', 1]
  ];
  eps.forEach(([t, d, pr], i) => {
    const y = 566 + i * 124;
    s += art(100, y, 190, 107, P.fire, '', { motif: i % 2 ? 'hills' : 'stripes', progress: pr || null, r: 8 }) +
      text(320, y + 44, t, { size: 30, weight: 700 }) + text(320, y + 84, d, { size: 24, fill: '#bdbdbd' });
    if (i === 1) s += focus(100, y, 900, 107, 10);
  });
  return page(s);
}

function lecteur() {
  let s = art(0, 0, W, H, P.sea, '', { motif: 'hills', r: 0 }) +
    `<defs><linearGradient id="sh" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0.75"/><stop offset="0.25" stop-color="#000" stop-opacity="0"/>` +
    `<stop offset="0.6" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.9"/></linearGradient></defs>` +
    `<rect width="${W}" height="${H}" fill="url(#sh)"/>`;
  s += text(60, 84, 'Mission Océan', { size: 40, weight: 700 }) + text(60, 126, 'Saison 2 · Épisode 4 — Les grands fonds', { size: 26, fill: '#e0e0e0' });
  // Barre de lecture
  const x0 = 120, x1 = 1800, y = 880, pos = 0.38, buf = 0.52;
  const cx = x0 + (x1 - x0) * pos;
  s += `<rect x="${x0}" y="${y - 4}" width="${x1 - x0}" height="8" rx="4" fill="#fff" opacity="0.3"/>` +
    `<rect x="${x0}" y="${y - 4}" width="${(x1 - x0) * buf}" height="8" rx="4" fill="#fff" opacity="0.45"/>` +
    `<rect x="${x0}" y="${y - 4}" width="${cx - x0}" height="8" rx="4" fill="#ffd400"/>` +
    `<circle cx="${cx}" cy="${y}" r="16" fill="#fff"/>` +
    text(x0, y + 56, '17:05', { size: 32, weight: 700 }) + text(x1, y + 56, '45:00', { size: 32, weight: 700, anchor: 'end' });
  // Boutons : −10 s, pause, +10 s
  const bx = W / 2, by = 990;
  s += `<circle cx="${bx - 130}" cy="${by}" r="36" fill="#fff" opacity="0.15"/>` + text(bx - 130, by + 9, '−10', { size: 24, weight: 700, anchor: 'middle' }) +
    `<circle cx="${bx}" cy="${by}" r="44" fill="#fff"/><rect x="${bx - 14}" y="${by - 18}" width="9" height="36" rx="2" fill="#161616"/><rect x="${bx + 5}" y="${by - 18}" width="9" height="36" rx="2" fill="#161616"/>` +
    `<circle cx="${bx + 130}" cy="${by}" r="36" fill="#fff" opacity="0.15"/>` + text(bx + 130, by + 9, '+10', { size: 24, weight: 700, anchor: 'middle' });
  // Message d'avance (toast de app/boot/nav.js)
  s += `<rect x="${bx - 210}" y="700" width="420" height="72" rx="12" fill="#000" opacity="0.85"/>` +
    `<path d="M${bx - 168},722 l20,14 l-20,14 z M${bx - 146},722 l20,14 l-20,14 z" fill="#fff"/>` +
    text(bx + 20, 747, '+0:30   ›   17:35', { size: 32, weight: 700, anchor: 'middle' });
  return page(s, '#000');
}

/** Motif façon QR code, volontairement illisible (pas de vrai code d'appairage publié) */
function fakeQr(x, y, size) {
  const n = 29, c = size / n;
  let seed = 7, s = `<rect x="${x - 14}" y="${y - 14}" width="${size + 28}" height="${size + 28}" rx="20" fill="#fff"/>`;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const finder = (i, j) => (i < 8 && j < 8) || (i < 8 && j >= n - 8) || (i >= n - 8 && j < 8);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    if (!finder(i, j) && rnd() < 0.48) s += `<rect x="${x + j * c}" y="${y + i * c}" width="${c + 0.4}" height="${c + 0.4}" fill="#000"/>`;
  }
  for (const [i, j] of [[0, 0], [0, n - 7], [n - 7, 0]]) {
    s += `<rect x="${x + j * c}" y="${y + i * c}" width="${7 * c}" height="${7 * c}" fill="#000"/>` +
      `<rect x="${x + (j + 1) * c}" y="${y + (i + 1) * c}" width="${5 * c}" height="${5 * c}" fill="#fff"/>` +
      `<rect x="${x + (j + 2) * c}" y="${y + (i + 2) * c}" width="${3 * c}" height="${3 * c}" fill="#000"/>`;
  }
  return s;
}

function appairage() {
  let s = `<defs><radialGradient id="bg" cx="0.2" cy="0.3" r="0.9"><stop offset="0" stop-color="#3a0a12"/><stop offset="0.7" stop-color="#0b0b0f"/></radialGradient></defs>` +
    `<rect width="${W}" height="${H}" fill="url(#bg)"/>` + fakeQr(224, 314, 452);
  s += text(770, 266, 'Connexion à Free TV', { size: 56, weight: 700 }) +
    text(776, 350, '1. Scannez le QR code avec votre téléphone, ou ouvrez', { size: 32 }) +
    text(810, 398, 'pairing.oqee.net/', { size: 32, weight: 700, fill: '#ffd400' }) +
    text(776, 468, '2. Saisissez le code :', { size: 32 }) +
    text(810, 590, 'A 3 K 9 P', { size: 96, weight: 700, fill: '#ffd400', spacing: 12 }) +
    text(776, 688, '3. Choisissez « Je suis abonné Free » puis « Mes identifiants Free', { size: 32 }) +
    text(810, 736, 'Mobile » (ou Freebox), et connectez-vous.', { size: 32 }) +
    text(770, 802, 'En attente de la connexion depuis votre téléphone…', { size: 28, fill: '#aaa' }) +
    text(770, 866, 'RETOUR : annuler', { size: 24, fill: '#777' });
  return page(s, '#0b0b0f');
}

// ───────────────────────── Rendu ─────────────────────────

const FONT = fonts();
const SCREENS = { accueil, chaines, fiche, lecteur, appairage };

mkdirSync(OUT, { recursive: true });
for (const [name, fn] of Object.entries(SCREENS)) {
  const svg = fn();
  const png = new Resvg(svg, {
    fitTo: { mode: 'width', value: 1280 },
    font: { fontFiles: FONT.files, loadSystemFonts: true, defaultFontFamily: FONT.family }
  }).render().asPng();
  writeFileSync(join(OUT, `${name}.png`), png);
  console.log(`✔ docs/mockups/${name}.png`);
}
console.log(`(police : ${FONT.family})`);
