/*
 * Point d'entrée du « boot » : chargé AVANT le bundle de tv.free.fr.
 * L'ordre des imports compte : esbuild les évalue dans cet ordre.
 */
import './natives.js';
import 'core-js/stable';
import './restore-natives.js';
import 'regenerator-runtime/runtime';
import './debug.js';
import './dom.js';
import 'abortcontroller-polyfill/dist/polyfill-patch-fetch';
import './late.js';
import ResizeObserverPolyfill from 'resize-observer-polyfill';
import 'intersection-observer';
// Le shim Proxy doit être en place AVANT l'évaluation d'immer (qui teste Proxy au chargement)
import './proxy.js';
import { Immer, enableAllPlugins } from 'immer';
import './pairing.js';
import './nav.js';
import './tv.js';
import './aspect.js';

if (typeof window.ResizeObserver === 'undefined') window.ResizeObserver = ResizeObserverPolyfill;

// Polyfill IntersectionObserver : le site en crée un par tuile (virtualisation des grilles), et
// chacun écoutait lui-même le défilement, le redimensionnement et les mutations du DOM (un
// MutationObserver par tuile !) → des centaines de recalculs à chaque événement. On remplace
// tout cela par une seule surveillance partagée, qui recalcule toutes les instances au plus
// toutes les 200 ms.
(function () {
  var IO = window.IntersectionObserver;
  var check = IO && IO.prototype._checkForIntersections; // version non temporisée
  if (!check) return; // natif : rien à faire
  var noop = function () {};
  // Intersection simplifiée : rectangle de la cible ∩ écran élargi de la marge, sans tenir compte
  // des zones défilantes intermédiaires (la page entière défile dans .MainDiv, qui sinon annulerait
  // la marge). Beaucoup moins coûteux que le parcours des ancêtres du polyfill.
  IO.prototype._computeTargetAndRootIntersection = function (target, targetRect, rootRect) {
    if (!targetRect.width && !targetRect.height) return null; // display:none
    var top = Math.max(rootRect.top, targetRect.top), bottom = Math.min(rootRect.bottom, targetRect.bottom);
    var left = Math.max(rootRect.left, targetRect.left), right = Math.min(rootRect.right, targetRect.right);
    var width = right - left, height = bottom - top;
    return width >= 0 && height >= 0 ? { top: top, bottom: bottom, left: left, right: right, width: width, height: height } : null;
  };
  IO.prototype._monitorIntersections = noop;
  IO.prototype._unmonitorIntersections = noop;
  IO.prototype._unmonitorAllIntersections = noop;
  var live = [];
  var observe = IO.prototype.observe, disconnect = IO.prototype.disconnect;
  IO.prototype.observe = function (target) {
    if (live.indexOf(this) === -1) {
      live.push(this);
      // Tuiles préparées une demi-page avant d'entrer à l'écran : la rangée suivante existe déjà
      // quand on descend à la télécommande
      if (!this.root && !this.__ftvMargin) {
        this.__ftvMargin = true;
        try { this._rootMarginValues = this._parseRootMargin('50% 0px'); } catch (e) { /* ignoré */ }
      }
    }
    return observe.call(this, target);
  };
  IO.prototype.disconnect = function () {
    var i = live.indexOf(this);
    if (i !== -1) live.splice(i, 1);
    return disconnect.call(this);
  };
  var timer = 0, last = 0;
  function checkAll() {
    timer = 0; last = Date.now();
    for (var i = live.length - 1; i >= 0; i--) {
      if (!live[i]._observationTargets.length) { live.splice(i, 1); continue; } // plus rien à observer
      try { check.call(live[i]); } catch (e) { /* ignoré */ }
    }
  }
  function schedule() {
    if (timer) return;
    timer = setTimeout(checkAll, Math.max(0, 200 - (Date.now() - last)));
  }
  new MutationObserver(function (recs) {
    var only = window.__FTV_ONLY_FOCUS_CLASS__; // la sélection de la télécommande ne déplace rien
    for (var i = 0; i < recs.length; i++) if (!only || !only(recs[i])) { schedule(); return; }
  }).observe(document, { childList: true, subtree: true, attributes: true, attributeOldValue: true, characterData: true });
  document.addEventListener('scroll', schedule, true);
  window.addEventListener('resize', schedule);
})();

// Le bundle embarque immer 9 sans son plugin ES5 : sans Proxy natif il planterait (erreur 18).
// build.mjs remplace ses « new Immer(...) » par cette classe, issue d'immer 9 avec tous les plugins.
enableAllPlugins();
window.__FTV_Immer = Immer;

// Base du routeur React : la page est servie en file://…/index.html
window.__FTV_BASENAME__ = window.location.pathname;
