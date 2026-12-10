#!/usr/bin/env node
/**
 * Génère app/icon.png (512×423, format recommandé pour Tizen TV) : un téléviseur dont l'écran
 * affiche « FreeTV ». Les lettres sont des tracés vectoriels à traits arrondis (pas de police
 * requise, rendu identique partout), converties en PNG par resvg.
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { Resvg } from '@resvg/resvg-js';

const W = 512, H = 423;

/*
 * Lettres dessinées dans une boîte de 100 unités de haut (ligne de base y=100, capitales y=0,
 * hauteur des minuscules y=30). Chaque lettre : tracé + avance horizontale.
 */
const GLYPHS = {
  F: { d: 'M0,100 V0 H54 M0,47 H44', adv: 72 },
  r: { d: 'M0,100 V30 M0,62 C0,42 14,30 40,30', adv: 56 },
  e: { d: 'M3,66 H69 C69,44 54,30 36,30 C16,30 3,46 3,65 C3,86 17,100 38,100 C50,100 59,95 65,87', adv: 84 },
  T: { d: 'M0,0 H66 M33,0 V100', adv: 74 },
  V: { d: 'M0,0 L35,100 L70,0', adv: 70 }
};

function word(text, x, y, scale, color, stroke) {
  let cx = 0;
  let paths = '';
  for (const ch of text) {
    const g = GLYPHS[ch];
    paths += `<path d="${g.d}" transform="translate(${cx} 0)"/>`;
    cx += g.adv;
  }
  return {
    width: cx * scale,
    svg: `<g transform="translate(${x} ${y}) scale(${scale})" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round">${paths}</g>`
  };
}

function iconSvg() {
  // Écran : cadre, dalle et pied
  const scr = { x: 40, y: 34, w: 432, h: 300, r: 30 };
  const pad = 16;

  // « FreeTV » centré dans la dalle : « Free » en blanc, « TV » en rouge
  const scale = 0.7;
  const stroke = 17;
  const gap = 20;
  const free = word('Free', 0, 0, scale, '#ffffff', stroke);
  const tv = word('TV', 0, 0, scale, '#ff3b3b', stroke);
  const total = free.width + gap + tv.width - 10 * scale; // la dernière avance contient de l'air
  const x0 = scr.x + (scr.w - total) / 2;
  const y0 = scr.y + (scr.h - 100 * scale) / 2;
  const textFree = word('Free', x0, y0, scale, '#ffffff', stroke).svg;
  const textTv = word('TV', x0 + free.width + gap, y0, scale, '#ff3b3b', stroke).svg;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <linearGradient id="dalle" x1="0" y1="0" x2="0.35" y2="1">
      <stop offset="0" stop-color="#2b3550"/>
      <stop offset="1" stop-color="#0c1020"/>
    </linearGradient>
    <linearGradient id="cadre" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#3a3d45"/>
      <stop offset="1" stop-color="#1c1e23"/>
    </linearGradient>
    <linearGradient id="reflet" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#ffffff" stop-opacity="0.10"/>
      <stop offset="0.5" stop-color="#ffffff" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <!-- pied -->
  <path d="M226,334 L212,378 H300 L286,334 Z" fill="#2a2c32"/>
  <rect x="150" y="372" width="212" height="18" rx="9" fill="#34373e"/>
  <!-- cadre et dalle -->
  <rect x="${scr.x}" y="${scr.y}" width="${scr.w}" height="${scr.h}" rx="${scr.r}" fill="url(#cadre)"/>
  <rect x="${scr.x + pad}" y="${scr.y + pad}" width="${scr.w - 2 * pad}" height="${scr.h - 2 * pad}" rx="${scr.r - 12}" fill="url(#dalle)"/>
  <rect x="${scr.x + pad}" y="${scr.y + pad}" width="${scr.w - 2 * pad}" height="${scr.h - 2 * pad}" rx="${scr.r - 12}" fill="url(#reflet)"/>
  ${textFree}
  ${textTv}
  <!-- voyant -->
  <circle cx="${scr.x + scr.w / 2}" cy="${scr.y + scr.h - 8}" r="3" fill="#ff3b3b" opacity="0.8"/>
</svg>`;
}

/**
 * Icône à partir du logo FreeTV du site (vendor/site/img/logo/freetv-150x80.svg, jamais commité) :
 * logo centré sur fond noir arrondi. Les identifiants de dégradés du SVG commencent par un
 * chiffre (« url('#2432…') ») : resvg les ignore, on les préfixe.
 */
export function makeSiteIcon(logoSvg) {
  let svg = logoSvg.replace(/<\?xml[^>]*>/, '');
  svg = svg.replace(/id="(\d)/g, 'id="g$1').replace(/url\('?#(\d+)'?\)/g, 'url(#g$1)');
  svg = svg.replace(/<svg\b[^>]*>/, (m) =>
    m.replace(/\s(width|height|x|y)="[^"]*"/g, '').replace('<svg', '<svg x="31" y="91" width="450" height="240"')
  );
  const page = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="${W}" height="${H}" rx="48" fill="#000"/>${svg}</svg>`;
  return new Resvg(page, { fitTo: { mode: 'original' } }).render().asPng();
}

export function makeIcon() {
  return new Resvg(iconSvg(), { fitTo: { mode: 'original' } }).render().asPng();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'app', 'icon.png');
  writeFileSync(out, makeIcon());
  console.log('✔ app/icon.png');
}
