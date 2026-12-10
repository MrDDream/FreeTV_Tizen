/*
 * Shim minimal de Proxy pour Chromium 47 (Proxy n'existe qu'à partir de Chrome 49).
 *
 * Il ne couvre que les usages du bundle Free TV :
 *  - Sentry enveloppe XMLHttpRequest.open/send avec des pièges `apply` (cibles fonctions) ;
 *  - la lib `idb` (Firebase) enveloppe des objets IndexedDB avec des pièges `get`/`set`.
 *
 * Volontairement, Proxy.revocable n'est PAS défini : immer et easy-peasy testent sa présence
 * pour choisir leur mode, et doivent rester en mode ES5 (voir boot/index.js).
 * Les pièges non gérés (has, ownKeys…) sont ignorés au lieu de lever une erreur.
 */
if (typeof window.Proxy === 'undefined') {
  (function () {
    var slice = Array.prototype.slice;

    function proxyFunction(target, handler) {
      var wrapper = function () {
        var args = slice.call(arguments);
        if (this instanceof wrapper) {
          if (handler.construct) return handler.construct(target, args, wrapper);
          // new sur la cible d'origine
          var bound = Function.prototype.bind.apply(target, [null].concat(args));
          return new bound();
        }
        if (handler.apply) return handler.apply(target, this, args);
        return target.apply(this, args);
      };
      // Les méthodes natives (ex. XMLHttpRequest.prototype.open) n'ont pas de prototype :
      // l'écraser par undefined ferait planter « this instanceof wrapper ».
      if (target.prototype) wrapper.prototype = target.prototype;
      try { Object.setPrototypeOf(wrapper, Object.getPrototypeOf(target)); } catch (e) { /* ignoré */ }
      return wrapper;
    }

    function collectKeys(obj) {
      var keys = {};
      var cur = obj;
      while (cur && cur !== Object.prototype) {
        var names = Object.getOwnPropertyNames(cur);
        for (var i = 0; i < names.length; i++) keys[names[i]] = true;
        cur = Object.getPrototypeOf(cur);
      }
      return Object.keys(keys);
    }

    function proxyObject(target, handler) {
      var proxy = Object.create(Object.getPrototypeOf(target));
      collectKeys(target).forEach(function (key) {
        if (key === 'constructor' || key === '__proto__') return;
        Object.defineProperty(proxy, key, {
          configurable: true,
          enumerable: true,
          get: function () {
            return handler.get ? handler.get(target, key, proxy) : target[key];
          },
          set: function (value) {
            if (handler.set) handler.set(target, key, value, proxy);
            else target[key] = value;
          }
        });
      });
      return proxy;
    }

    function ProxyShim(target, handler) {
      if (!(this instanceof ProxyShim)) throw new TypeError("Constructor Proxy requires 'new'");
      if (target === null || (typeof target !== 'object' && typeof target !== 'function')) {
        throw new TypeError('Cannot create proxy with a non-object as target or handler');
      }
      return typeof target === 'function' ? proxyFunction(target, handler) : proxyObject(target, handler);
    }

    window.Proxy = ProxyShim;
  })();
}
