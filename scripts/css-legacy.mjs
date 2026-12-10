/**
 * Plugin PostCSS : réécrit pour Chromium 47 (TV Samsung 2017) ce qu'il ne comprend pas.
 * À placer APRÈS scopeCustomProperties (les var() doivent être résolues) et avant autoprefixer.
 *
 *  - #rrggbbaa / #rgba            → rgba()                       (Chrome 62)
 *  - :where(x) / :is(x)           → x ; :focus-visible → :focus ; sélecteurs :has() retirés
 *  - padding/margin-inline|block  → propriétés physiques          (Chrome 87)
 *  - justify/align …: start|end   → flex-start|flex-end
 *  - width: max-content           → -webkit-max-content ; height: max-content → auto
 *  - display: grid                → flex + wrap, largeur des enfants calculée (Chrome 57)
 *  - gap en flexbox               → marges sur les enfants        (Chrome 84)
 *  - aspect-ratio                 → table (sélecteur, ratio) pour le polyfill JS app/boot/aspect.js
 *  - position: sticky             → relative, sans top/bottom (Chrome 56) : sinon l'élément
 *                                   redevient statique, son z-index est ignoré et un menu
 *                                   déroulant qu'il contient passe sous le contenu suivant
 *
 * Les conversions grid/gap sont des approximations : la direction du flex est lue dans la même
 * règle (ou une règle de même sélecteur), sinon on suppose « row ».
 */

const HEX8 = /#([0-9a-fA-F]{8}|[0-9a-fA-F]{4})\b/g;

function hexToRgba(_, h) {
  if (h.length === 4) h = h.split('').map((c) => c + c).join('');
  const n = (i) => parseInt(h.slice(i, i + 2), 16);
  const a = Math.round((n(6) / 255) * 1000) / 1000;
  return `rgba(${n(0)},${n(2)},${n(4)},${a})`;
}

/** Découpe une liste de sélecteurs au niveau 0 (hors parenthèses). */
function splitSelectors(sel) {
  const out = [];
  let depth = 0, cur = '';
  for (const ch of sel) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = ''; } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/** :where(x)/:is(x) sans virgule → x ; renvoie null si le sélecteur reste inutilisable. */
function fixSelector(sel) {
  let s = sel.replace(/:focus-visible/g, ':focus');
  for (let guard = 0; guard < 10 && /:(?:where|is)\(/.test(s); guard++) {
    s = s.replace(/:(?:where|is)\(([^(),]*(?:\([^()]*\)[^(),]*)*)\)/, (m, inner) => inner);
    if (/:(?:where|is)\([^)]*,/.test(s)) return null;
  }
  if (/:(?:where|is|has)\(/.test(s)) return null;
  return s;
}

function specificity(sel) {
  const s = sel.replace(/:not\(([^)]*)\)/g, ' $1');
  const ids = (s.match(/#[\w-]+/g) || []).length;
  const cls = (s.match(/\.[\w-]+|\[[^\]]+\]|:(?!:)[\w-]+/g) || []).length;
  const els = (s.replace(/\[[^\]]+\]/g, '').match(/(^|[\s>+~])[a-zA-Z][\w-]*/g) || []).length;
  return ids * 10000 + cls * 100 + els;
}

/** « 8px 16px » → { row, col } */
function parseGap(decls) {
  let row = null, col = null;
  for (const d of decls) {
    const v = d.value.replace(/!important/, '').trim();
    if (d.prop === 'gap' || d.prop === 'grid-gap') {
      const p = v.split(/\s+/);
      row = p[0]; col = p[1] || p[0];
    } else if (d.prop === 'row-gap' || d.prop === 'grid-row-gap') row = v;
    else if (d.prop === 'column-gap' || d.prop === 'grid-column-gap') col = v;
  }
  const zero = (x) => x == null || /^0(px|rem|em|%)?$/.test(x) || x === 'normal';
  return { row: zero(row) ? null : row, col: zero(col) ? null : col };
}

function columnsCount(tpl) {
  const m = /repeat\(\s*(\d+)\s*,\s*([^)]*(?:\([^)]*\))?[^)]*)\)/.exec(tpl);
  if (m) return { n: +m[1], track: m[2].trim() };
  const parts = tpl.trim().split(/\s+(?![^(]*\))/);
  return { n: parts.length, track: parts[0] };
}

export function legacyCss({ onAspect } = {}) {
  return {
    postcssPlugin: 'ftv-legacy-css',
    Once(root, { Rule }) {
      const stats = { hex: 0, sel: 0, logical: 0, grid: 0, gap: 0, aspect: 0, content: 0 };

      // Valeurs de flex-direction / flex-wrap connues par sélecteur exact
      const dirBySel = new Map();
      const wrapBySel = new Map();
      root.walkRules((rule) => {
        rule.walkDecls(/^(flex-direction|flex-flow|flex-wrap)$/, (d) => {
          for (const s of splitSelectors(rule.selector)) {
            if (/column/.test(d.value) && d.prop !== 'flex-wrap') dirBySel.set(s, /reverse/.test(d.value) ? 'column-reverse' : 'column');
            else if (/row/.test(d.value) && d.prop !== 'flex-wrap') dirBySel.set(s, /reverse/.test(d.value) ? 'row-reverse' : 'row');
            if (/(^|\s)wrap/.test(d.value)) wrapBySel.set(s, true);
          }
        });
      });

      const aspects = [];
      let order = 0;

      root.walkRules((rule) => {
        // Les @keyframes contiennent des « règles » 0%/100% : on n'y touche pas
        if (rule.parent && rule.parent.type === 'atrule' && /keyframes/.test(rule.parent.name)) return;
        order++;

        /* --- Sélecteurs --- */
        if (/:(?:where|is|has)\(|:focus-visible/.test(rule.selector)) {
          const kept = splitSelectors(rule.selector).map(fixSelector).filter(Boolean);
          stats.sel++;
          if (!kept.length) { rule.remove(); return; }
          rule.selector = kept.join(',');
        }
        const sels = splitSelectors(rule.selector);
        const media = rule.parent && rule.parent.type === 'atrule' && rule.parent.name === 'media' ? rule.parent.params : '';

        /* --- Déclarations simples --- */
        rule.walkDecls((d) => {
          if (HEX8.test(d.value)) { d.value = d.value.replace(HEX8, hexToRgba); stats.hex++; }
          HEX8.lastIndex = 0;

          const lm = /^(padding|margin)-(inline|block)(-start|-end)?$/.exec(d.prop);
          if (lm) {
            const [, box, axis, side] = lm;
            const imp = d.important;
            const [a, b] = d.value.split(/\s+/);
            const sides = axis === 'inline' ? ['left', 'right'] : ['top', 'bottom'];
            if (side) d.cloneBefore({ prop: `${box}-${side === '-start' ? sides[0] : sides[1]}`, value: d.value, important: imp });
            else {
              d.cloneBefore({ prop: `${box}-${sides[0]}`, value: a, important: imp });
              d.cloneBefore({ prop: `${box}-${sides[1]}`, value: b || a, important: imp });
            }
            d.remove();
            stats.logical++;
            return;
          }
          if (/^(justify-content|align-items|align-self|align-content)$/.test(d.prop) && /^(start|end)$/.test(d.value.trim())) {
            d.value = 'flex-' + d.value.trim();
          }
          const cm = /^(max|min|fit)-content$/.exec(d.value.replace(/!important/, '').trim());
          if (cm) {
            stats.content++;
            if (/width$/.test(d.prop)) d.value = '-webkit-' + cm[0];
            else if (d.prop === 'height' || d.prop === 'flex-basis') d.value = 'auto';
            else if (d.prop === 'min-height') d.value = '0';
            else if (d.prop === 'max-height') d.value = 'none';
          }
        });

        /* --- position: sticky → relative --- */
        if (rule.nodes.some((n) => n.type === 'decl' && n.prop === 'position' && /sticky/.test(n.value))) {
          rule.walkDecls((d) => {
            if (d.prop === 'position' && /sticky/.test(d.value)) d.value = 'relative';
            else if (/^(top|bottom)$/.test(d.prop)) d.remove();
          });
          stats.sticky = (stats.sticky || 0) + 1;
        }

        const decls = rule.nodes.filter((n) => n.type === 'decl');
        const get = (p) => { let v = null; for (const d of decls) if (d.prop === p) v = d.value; return v; };
        const gaps = decls.filter((d) => /^(grid-)?(row-|column-)?gap$/.test(d.prop));

        /* --- aspect-ratio → table pour le polyfill JS --- */
        const ar = get('aspect-ratio');
        if (ar) {
          const m = /(\d+(?:\.\d+)?)\s*(?:\/\s*(\d+(?:\.\d+)?))?\s*$/.exec(ar);
          const ratio = m ? +m[1] / (m[2] ? +m[2] : 1) : 0; // « auto » → 0 : annule une règle précédente
          for (const s of sels) aspects.push({ s, r: Math.round(ratio * 10000) / 10000, spec: specificity(s), order, media });
          stats.aspect++;
          for (const d of decls) if (d.prop === 'aspect-ratio') d.remove();
        }

        /* --- Grille → flex --- */
        const display = get('display');
        const tpl = get('grid-template-columns');
        const isGrid = display && /^(inline-)?grid/.test(display);
        if (isGrid || (tpl && /repeat|fr/.test(tpl))) {
          const { row, col } = parseGap(gaps);
          const after = [];
          if (isGrid) {
            for (const d of decls) if (d.prop === 'display') d.value = display.startsWith('inline') ? 'inline-flex' : 'flex';
            if (!tpl) {
              rule.append({ prop: 'flex-direction', value: 'column' });
              if (row) after.push({ sel: '>*+*', decls: { 'margin-top': row } });
            } else rule.append({ prop: 'flex-wrap', value: 'wrap' });
          }
          if (tpl) {
            const { n, track } = columnsCount(tpl);
            const child = { 'flex-shrink': '0' };
            if (/fr|minmax/.test(track)) {
              child.width = col ? `calc((100% - ${n - 1} * ${col}) / ${n} - 1px) !important` : `calc(100% / ${n} - 1px) !important`;
              child['box-sizing'] = 'border-box';
            }
            if (row) child['margin-bottom'] = row;
            after.push({ sel: '>*', decls: child });
            if (col && n > 1) {
              after.push({ sel: `>*:not(:nth-child(${n}n))`, decls: { 'margin-right': col } });
              // Remise à zéro : une surcharge @media à N' colonnes doit annuler la marge de la grille de base
              after.push({ sel: `>*:nth-child(${n}n)`, decls: { 'margin-right': '0' } });
            }
          }
          for (const g of gaps) g.remove();
          let anchor = rule;
          for (const a of after) {
            const r = new Rule({ selector: sels.map((s) => s + a.sel).join(',') });
            for (const [p, v] of Object.entries(a.decls)) {
              const imp = /!important/.test(v);
              r.append({ prop: p, value: v.replace(/\s*!important/, ''), important: imp });
            }
            anchor.after(r);
            anchor = r;
          }
          stats.grid++;
          return;
        }

        /* --- gap en flexbox → marges --- */
        if (gaps.length) {
          const { row, col } = parseGap(gaps);
          for (const g of gaps) g.remove();
          if (!row && !col) return;
          let anchor = rule;
          // Regroupe les sélecteurs par direction effective
          const groups = new Map();
          for (const s of sels) {
            const ownDir = get('flex-direction') || (get('flex-flow') || '').split(/\s+/)[0] || null;
            const dir = ownDir || dirBySel.get(s) || 'row';
            const wrap = /wrap/.test(get('flex-wrap') || get('flex-flow') || '') || wrapBySel.get(s) || false;
            const key = dir + '|' + wrap;
            if (!groups.has(key)) groups.set(key, []);
            groups.get(key).push(s);
          }
          for (const [key, list] of groups) {
            const [dir, wrapS] = key.split('|');
            const wrap = wrapS === 'true';
            const out = [];
            if (dir.startsWith('column')) {
              if (row) out.push(['>*+*', { [dir === 'column' ? 'margin-top' : 'margin-bottom']: row }]);
            } else {
              if (col) out.push(['>*+*', { [dir === 'row' ? 'margin-left' : 'margin-right']: col }]);
              if (wrap && row) out.push(['>*', { 'margin-bottom': row }]);
            }
            for (const [suffix, dd] of out) {
              const r = new Rule({ selector: list.map((s) => s + suffix).join(',') });
              for (const [p, v] of Object.entries(dd)) r.append({ prop: p, value: v });
              anchor.after(r);
              anchor = r;
            }
          }
          stats.gap++;
        }
      });

      aspects.sort((a, b) => a.spec - b.spec || a.order - b.order);
      if (onAspect) onAspect(aspects.map((a) => (a.media ? [a.s, a.r, a.media] : [a.s, a.r])), stats);
    }
  };
}
legacyCss.postcss = true;
