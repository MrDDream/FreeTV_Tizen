/*
 * Remet les méthodes natives d'Array sauvegardées par natives.js : juste après core-js, puis
 * après le chargement de chaque script externe (le SDK de consentement Didomi embarque son propre
 * core-js et les remplace à nouveau).
 */
(function () {
  var saved = window.__FTV_NATIVE_ARRAY__;
  if (!saved) return;
  function restore() {
    for (var k in saved) {
      if (Array.prototype[k] !== saved[k]) {
        try {
          Object.defineProperty(Array.prototype, k, { value: saved[k], writable: true, configurable: true, enumerable: false });
        } catch (e) { /* propriété verrouillée : on laisse */ }
      }
    }
  }
  restore();
  document.addEventListener('load', function (e) {
    if (e.target && e.target.tagName === 'SCRIPT') restore();
  }, true);
  window.addEventListener('load', restore);
})();
