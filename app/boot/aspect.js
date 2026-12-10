/*
 * Polyfill aspect-ratio (Chrome 88+) pour Chromium 47.
 * La table window.__FTV_ASPECT__ = [[sélecteur, ratio, media?], …] est générée au build par
 * scripts/css-legacy.mjs, triée par spécificité puis ordre : la dernière règle qui s'applique gagne.
 *  - hauteur imposée par le CSS (min-height = max-height) → on calcule la largeur ;
 *  - sinon → on calcule la hauteur à partir de la largeur.
 *
 * Performances : toutes les mesures d'abord, toutes les écritures ensuite. Alterner lecture et
 * écriture élément par élément forçait un recalcul complet de la mise en page à chaque tuile
 * (Free Ciné : ~30 % du temps de chargement).
 */
(function () {
  var table = window.__FTV_ASPECT__;
  if (!table || !table.length) return;
  // Les déclarations aspect-ratio sont retirées du CSS au build : le polyfill tourne partout.

  var touched = [];
  var scheduled = false;
  var pass = 1;

  function run() {
    scheduled = false;
    var seen = [];
    for (var i = 0; i < table.length; i++) {
      var entry = table[i];
      if (entry[2] && !window.matchMedia(entry[2]).matches) continue;
      var els;
      try { els = document.querySelectorAll(entry[0]); } catch (e) { continue; }
      for (var j = 0; j < els.length; j++) {
        var el = els[j];
        if (el.__ftvArPass !== pass) { el.__ftvArPass = pass; seen.push(el); }
        el.__ftvAr = entry[1];
      }
    }

    // 1. Lectures (une seule mise en page pour tout le lot)
    var writes = [];
    var again = false;
    for (var k = 0; k < touched.length; k++) {
      var old = touched[k];
      if (old.__ftvArPass !== pass) writes.push({ el: old, reset: true });
    }
    var kept = [];
    for (var n = 0; n < seen.length; n++) {
      var w = measure(seen[n]);
      if (w === null) continue;
      kept.push(seen[n]);
      if (w.el) { writes.push(w); if (w.again) again = true; }
    }

    // 2. Écritures
    for (var m = 0; m < writes.length; m++) {
      var wr = writes[m];
      if (wr.reset) { resetStyle(wr.el); continue; }
      if (wr.clear) wr.el.style[wr.clear] = '';
      if (wr.prop) wr.el.style[wr.prop] = wr.value;
      wr.el.__ftvArSet = wr.mode;
    }
    touched = kept;
    pass++;
    // Une taille posée peut changer celle d'éléments imbriqués mesurés avant elle, et un changement
    // de mode (hauteur fixe ↔ libre) faussait la mesure : on refait une passe, jusqu'à stabilité
    var changed = again;
    for (var q = 0; q < writes.length && !changed; q++) if (writes[q].prop || writes[q].clear || writes[q].reset) changed = true;
    if (changed && settle < 4) { settle++; schedule(); } else if (!changed) settle = 0;
  }
  var settle = 0;

  function resetStyle(el) {
    if (el.__ftvArSet === 'w') el.style.width = '';
    if (el.__ftvArSet === 'h') el.style.height = '';
    el.__ftvArSet = null;
  }

  // Renvoie l'écriture à faire ({ prop, value, mode, clear?, again? }), {} si rien, null si ignoré
  function measure(el) {
    var ratio = el.__ftvAr;
    if (!ratio) return el.__ftvArSet ? { reset: true, el: el } : null;
    var cs = window.getComputedStyle(el);
    if (cs.display === 'none') return {};
    var minH = parseFloat(cs.minHeight) || 0;
    var maxH = cs.maxHeight === 'none' ? -1 : parseFloat(cs.maxHeight);
    var r = el.getBoundingClientRect();
    if (minH > 0 && Math.abs(maxH - minH) < 0.5) {
      // Hauteur fixe : largeur = hauteur × ratio
      var w = Math.round(minH * ratio * 100) / 100;
      var out = { el: el, mode: 'w' };
      if (el.__ftvArSet === 'h') { out.clear = 'height'; out.again = true; }
      if (Math.abs(r.width - w) > 1) { out.prop = 'width'; out.value = w + 'px'; }
      return out;
    }
    if (el.__ftvArSet === 'w') return { el: el, mode: null, clear: 'width', again: true };
    if (r.width <= 0) return {};
    var h = Math.round(r.width / ratio * 100) / 100;
    var res = { el: el, mode: 'h' };
    if (Math.abs(r.height - h) > 1) { res.prop = 'height'; res.value = h + 'px'; }
    return res;
  }

  function schedule() {
    if (scheduled) return;
    scheduled = true;
    setTimeout(run, 120);
  }

  function start() {
    run();
    // La classe de sélection de la télécommande (ftv-focus) ne change aucune taille : ignorée
    new MutationObserver(function (recs) {
      var only = window.__FTV_ONLY_FOCUS_CLASS__;
      for (var i = 0; i < recs.length; i++) if (!only || !only(recs[i])) { schedule(); return; }
    }).observe(document.body, {
      childList: true, subtree: true, attributes: true, attributeFilter: ['class'], attributeOldValue: true
    });
    window.addEventListener('resize', schedule);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
  window.__FTV_ASPECT_RUN__ = run;
})();
