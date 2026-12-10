/**
 * Plugin PostCSS : résout statiquement les variables CSS (var(--x)) pour Chromium 47,
 * qui ne les connaît pas (support à partir de Chrome 49).
 *
 *  - Variables « globales » : définies sur :root, html, body, .web (classe posée sur <html>)
 *    ou dans les règles universelles de Tailwind → substituées partout.
 *  - Variables « de composant » (ex. --thumb-height sur .ContentThumbnailContainer.small) :
 *    chaque déclaration qui les utilise est dupliquée en règles plus spécifiques, une par
 *    combinaison de définitions, pour reproduire la cascade.
 *  - Les définitions --x: … sont supprimées (inutiles pour Chrome 47).
 */
const GLOBAL_SELECTORS = new Set([':root', 'html', 'body', '.web', 'html.web', ':host']);
const MAX_COMBOS = 1024; // ex. largeur des vignettes : 4 variables × (taille × type) ≈ 200 combinaisons

function isGlobalSelector(sel) {
  const s = sel.trim();
  return GLOBAL_SELECTORS.has(s) || /(^|\s)\*$/.test(s) || /^\.tailwind(\s|\.|:|$)/.test(s);
}

/** Découpe une liste de sélecteurs en tenant compte des parenthèses. */
function splitSelectors(selector) {
  const out = [];
  let depth = 0, cur = '';
  for (const ch of selector) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = ''; continue; }
    cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/** Trouve les appels var(...) de premier niveau : [{ start, end, name, fallback }] */
function findVars(value) {
  const res = [];
  let i = 0;
  while ((i = value.indexOf('var(', i)) !== -1) {
    let depth = 0, j = i + 3;
    for (; j < value.length; j++) {
      if (value[j] === '(') depth++;
      else if (value[j] === ')') { depth--; if (depth === 0) break; }
    }
    const inner = value.slice(i + 4, j);
    const comma = topLevelComma(inner);
    res.push({
      start: i,
      end: j + 1,
      name: (comma === -1 ? inner : inner.slice(0, comma)).trim(),
      fallback: comma === -1 ? null : inner.slice(comma + 1).trim()
    });
    i = j + 1;
  }
  return res;
}

function topLevelComma(s) {
  let depth = 0;
  for (let k = 0; k < s.length; k++) {
    if (s[k] === '(') depth++;
    else if (s[k] === ')') depth--;
    else if (s[k] === ',' && depth === 0) return k;
  }
  return -1;
}

/** Substitue récursivement ; renvoie null si une variable reste sans valeur ni repli. */
function substitute(value, env, seen = new Set()) {
  const vars = findVars(value);
  if (!vars.length) return value;
  let out = '', last = 0;
  for (const v of vars) {
    out += value.slice(last, v.start);
    let rep = null;
    if (env.has(v.name) && !seen.has(v.name)) {
      const next = new Set(seen).add(v.name);
      rep = substitute(env.get(v.name), env, next);
    }
    if (rep === null && v.fallback !== null) rep = substitute(v.fallback, env, seen);
    if (rep === null) return null;
    out += rep;
    last = v.end;
  }
  return out + value.slice(last);
}

/** Toutes les variables référencées (y compris dans les replis). */
function referencedVars(value, acc = new Set()) {
  for (const v of findVars(value)) {
    acc.add(v.name);
    if (v.fallback) referencedVars(v.fallback, acc);
  }
  return acc;
}

/** Premier sélecteur composé (avant tout combinateur). */
function firstCompound(sel) {
  const m = /^[^\s>+~]+/.exec(sel);
  return m ? m[0] : '';
}

function firstClass(compound) {
  const m = /^\.[\w-]+/.exec(compound);
  return m ? m[0] : null;
}

/** Fusionne plusieurs sélecteurs composés partageant la même classe de base. */
function mergeCompounds(sels) {
  const base = firstClass(sels[0]);
  if (base && sels.every((s) => firstClass(s) === base && firstCompound(s) === s)) {
    const extras = new Set();
    for (const s of sels) for (const part of s.slice(base.length).match(/[.:#][\w-]+(\([^)]*\))?|\[[^\]]+\]/g) || []) extras.add(part);
    return base + [...extras].join('');
  }
  return sels.join(' ');
}

/** Applique un sélecteur de contexte (définisseur) à un sélecteur d'usage. */
function scopeSelector(ctxSel, useSel) {
  const ctxBase = firstClass(firstCompound(ctxSel));
  const useFirst = firstCompound(useSel);
  if (ctxBase && firstCompound(ctxSel) === ctxSel && firstClass(useFirst) === ctxBase) {
    // Même composant : on fusionne les classes du premier composé
    return mergeCompounds([ctxSel, useFirst]) + useSel.slice(useFirst.length);
  }
  return `${ctxSel} ${useSel}`;
}

export function scopeCustomProperties({ onUnresolved } = {}) {
  return {
    postcssPlugin: 'ftv-scope-custom-properties',
    Once(root) {
      const globalEnv = new Map();
      const scoped = new Map(); // nom → [{ sel, value }]

      root.walkDecls(/^--/, (decl) => {
        const rule = decl.parent;
        if (!rule || rule.type !== 'rule') return;
        for (const sel of splitSelectors(rule.selector)) {
          if (isGlobalSelector(sel)) {
            if (!globalEnv.has(decl.prop) || sel === ':root' || sel === '.web') globalEnv.set(decl.prop, decl.value);
          } else {
            if (!scoped.has(decl.prop)) scoped.set(decl.prop, []);
            scoped.get(decl.prop).push({ sel, value: decl.value });
          }
        }
      });

      const unresolved = new Map();
      const toRemove = [];

      root.walkDecls((decl) => {
        if (decl.prop.startsWith('--')) { toRemove.push(decl); return; }
        if (!decl.value.includes('var(')) return;
        const rule = decl.parent;

        // Variables de composant impliquées
        const refs = referencedVars(decl.value);
        const scopedRefs = [...refs].filter((n) => scoped.has(n));

        if (scopedRefs.length && rule.type === 'rule') {
          // Combinaisons de définitions (produit cartésien borné)
          let combos = [{ sels: [], env: new Map() }];
          for (const name of scopedRefs) {
            const next = [];
            for (const c of combos) {
              next.push(c);
              for (const def of scoped.get(name)) {
                if (next.length >= MAX_COMBOS) break;
                const env = new Map(c.env).set(name, def.value);
                next.push({ sels: c.sels.includes(def.sel) ? c.sels : [...c.sels, def.sel], env });
              }
            }
            combos = next;
          }
          // Plus il y a de définitions combinées, plus la règle est spécifique : on les émet dans cet ordre
          combos.sort((a, b) => a.sels.length - b.sels.length);
          let anchor = rule;
          for (const c of combos) {
            if (!c.sels.length) continue;
            const env = new Map([...globalEnv, ...c.env]);
            const value = substitute(decl.value, env);
            if (value === null) continue;
            const ctxSel = mergeCompounds(c.sels);
            const selectors = splitSelectors(rule.selector).map((s) => scopeSelector(ctxSel, s));
            const clone = rule.clone({ selector: selectors.join(',') });
            clone.removeAll();
            clone.append(decl.clone({ value }));
            anchor.after(clone);
            anchor = clone;
          }
        }

        const value = substitute(decl.value, globalEnv);
        if (value === null) {
          for (const n of refs) if (!globalEnv.has(n) && !scoped.has(n)) unresolved.set(n, (unresolved.get(n) || 0) + 1);
          // Sans valeur connue : la déclaration serait invalide → on la retire
          toRemove.push(decl);
        } else {
          decl.value = value;
        }
      });

      for (const d of toRemove) {
        const parent = d.parent;
        d.remove();
        if (parent && parent.type === 'rule' && parent.nodes.length === 0) parent.remove();
      }
      if (unresolved.size) {
        const list = [...unresolved.entries()].sort((a, b) => b[1] - a[1]).map(([n, c]) => `${n}×${c}`);
        (onUnresolved || ((l) => console.warn('⚠ Variables CSS sans définition (posées par JS ?) :', l.slice(0, 20).join(', '))))(list);
      }
    }
  };
}
scopeCustomProperties.postcss = true;
