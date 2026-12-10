/*
 * Méthodes natives d'Array, sauvegardées AVANT core-js (premier import de index.js).
 *
 * Chromium 47 n'a pas Symbol.species : core-js remplace alors concat, filter, map, slice et
 * splice par des versions qui créent chaque élément avec Object.defineProperty. Sur la TV, ces
 * méthodes appelées partout par React et le site coûtaient ~10 % du temps CPU. Le site ne crée
 * jamais de sous-classe d'Array : la prise en charge de « species » ne lui sert à rien, on remet
 * donc les versions natives (voir restore-natives.js).
 */
var AP = Array.prototype;
window.__FTV_NATIVE_ARRAY__ = {
  concat: AP.concat, filter: AP.filter, map: AP.map, slice: AP.slice, splice: AP.splice
};
