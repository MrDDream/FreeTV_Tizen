/*
 * Polyfills DOM absents de Chromium 47 (Tizen 3.0) et non couverts par core-js.
 * Chaque bloc ne s'active que si la fonctionnalité manque.
 */

/* ---------- addEventListener(type, fn, { capture, once, passive, signal }) ---------- */
(function () {
  var supportsOptions = false;
  try {
    var probe = Object.defineProperty({}, 'once', { get: function () { supportsOptions = true; return false; } });
    window.addEventListener('ftv-probe', null, probe);
    window.removeEventListener('ftv-probe', null, probe);
  } catch (e) { /* ignoré */ }
  if (supportsOptions) return;

  var proto = window.EventTarget ? EventTarget.prototype : Node.prototype;
  var nativeAdd = proto.addEventListener;
  var nativeRemove = proto.removeEventListener;
  // listener -> [{ target, type, capture, wrapper }]
  var registry = new WeakMap();

  function findEntry(target, type, listener, capture) {
    var list = registry.get(listener);
    if (!list) return -1;
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      if (e.target === target && e.type === type && e.capture === capture) return i;
    }
    return -1;
  }

  proto.addEventListener = function (type, listener, options) {
    if (!listener) return;
    if (options === null || typeof options !== 'object') {
      return nativeAdd.call(this, type, listener, !!options);
    }
    var capture = !!options.capture;
    var signal = options.signal;
    if (signal && signal.aborted) return;
    if (!options.once && !signal) return nativeAdd.call(this, type, listener, capture);
    if (findEntry(this, type, listener, capture) !== -1) return; // doublon : ignoré comme en natif

    var target = this;
    var wrapper = function (event) {
      if (options.once) proto.removeEventListener.call(target, type, listener, capture);
      return typeof listener === 'function' ? listener.call(this, event) : listener.handleEvent(event);
    };
    var list = registry.get(listener) || [];
    list.push({ target: target, type: type, capture: capture, wrapper: wrapper });
    registry.set(listener, list);
    if (signal) {
      signal.addEventListener('abort', function () {
        proto.removeEventListener.call(target, type, listener, capture);
      });
    }
    return nativeAdd.call(this, type, wrapper, capture);
  };

  proto.removeEventListener = function (type, listener, options) {
    if (!listener) return;
    var capture = options !== null && typeof options === 'object' ? !!options.capture : !!options;
    var idx = findEntry(this, type, listener, capture);
    if (idx !== -1) {
      var list = registry.get(listener);
      var wrapper = list[idx].wrapper;
      list.splice(idx, 1);
      return nativeRemove.call(this, type, wrapper, capture);
    }
    return nativeRemove.call(this, type, listener, capture);
  };
})();

/* ---------- HTMLMediaElement.play() doit renvoyer une Promise (Chrome 50+) ---------- */
(function () {
  var mp = window.HTMLMediaElement && HTMLMediaElement.prototype;
  if (!mp) return;
  var nativePlay = mp.play;
  mp.play = function () {
    var result = nativePlay.apply(this, arguments);
    if (result && typeof result.then === 'function') return result;
    var el = this;
    return new Promise(function (resolve, reject) {
      if (!el.paused) { resolve(); return; }
      function cleanup() {
        el.removeEventListener('play', onPlay);
        el.removeEventListener('error', onError);
      }
      function onPlay() { cleanup(); resolve(); }
      function onError() {
        cleanup();
        var err = new Error('La lecture a échoué');
        err.name = 'NotSupportedError';
        reject(err);
      }
      el.addEventListener('play', onPlay);
      el.addEventListener('error', onError);
    });
  };
})();

/* ---------- ClientRect.x / .y (Chrome 61) et DOMRect ---------- */
(function () {
  ['ClientRect', 'DOMRect'].forEach(function (name) {
    var C = window[name];
    if (!C || 'x' in C.prototype) return;
    Object.defineProperty(C.prototype, 'x', { configurable: true, get: function () { return this.left; } });
    Object.defineProperty(C.prototype, 'y', { configurable: true, get: function () { return this.top; } });
  });
  if (typeof window.DOMRect !== 'function') {
    var DOMRectShim = function (x, y, w, h) {
      this.x = this.left = x || 0;
      this.y = this.top = y || 0;
      this.width = w || 0;
      this.height = h || 0;
      this.right = this.x + this.width;
      this.bottom = this.y + this.height;
    };
    DOMRectShim.fromRect = function (r) { r = r || {}; return new DOMRectShim(r.x, r.y, r.width, r.height); };
    window.DOMRect = DOMRectShim;
  }
})();

/* ---------- scrollTo / scrollBy avec objet d'options (Chrome 61) ---------- */
(function () {
  function applyScroll(el, a, b, relative) {
    var left, top;
    if (a !== null && typeof a === 'object') {
      left = a.left; top = a.top;
    } else {
      left = a; top = b;
    }
    if (relative) {
      if (left != null) el.scrollLeft += +left || 0;
      if (top != null) el.scrollTop += +top || 0;
    } else {
      if (left != null) el.scrollLeft = +left || 0;
      if (top != null) el.scrollTop = +top || 0;
    }
  }
  var ep = Element.prototype;
  if (!ep.scrollTo) ep.scrollTo = function (a, b) { applyScroll(this, a, b, false); };
  if (!ep.scrollBy) ep.scrollBy = function (a, b) { applyScroll(this, a, b, true); };

  var winScrollTo = window.scrollTo;
  var winScrollBy = window.scrollBy;
  window.scrollTo = function (a, b) {
    if (a !== null && typeof a === 'object') {
      return winScrollTo.call(window, a.left != null ? a.left : window.pageXOffset, a.top != null ? a.top : window.pageYOffset);
    }
    return winScrollTo.apply(window, arguments);
  };
  window.scroll = window.scrollTo;
  window.scrollBy = function (a, b) {
    if (a !== null && typeof a === 'object') return winScrollBy.call(window, a.left || 0, a.top || 0);
    return winScrollBy.apply(window, arguments);
  };
  if (!('scrollingElement' in document)) {
    Object.defineProperty(document, 'scrollingElement', { configurable: true, get: function () { return document.body; } });
  }
})();

/* ---------- ChildNode / ParentNode : append, prepend, before, after, replaceWith (Chrome 54) ---------- */
(function () {
  function toNode(args) {
    if (args.length === 1) {
      var only = args[0];
      return only instanceof Node ? only : document.createTextNode(String(only));
    }
    var frag = document.createDocumentFragment();
    for (var i = 0; i < args.length; i++) {
      var a = args[i];
      frag.appendChild(a instanceof Node ? a : document.createTextNode(String(a)));
    }
    return frag;
  }
  [Element.prototype, Document.prototype, DocumentFragment.prototype].forEach(function (p) {
    if (!p.append) p.append = function () { this.appendChild(toNode(arguments)); };
    if (!p.prepend) p.prepend = function () { this.insertBefore(toNode(arguments), this.firstChild); };
  });
  [Element.prototype, CharacterData.prototype, DocumentType.prototype].forEach(function (p) {
    if (!p.before) p.before = function () { if (this.parentNode) this.parentNode.insertBefore(toNode(arguments), this); };
    if (!p.after) p.after = function () { if (this.parentNode) this.parentNode.insertBefore(toNode(arguments), this.nextSibling); };
    if (!p.replaceWith) p.replaceWith = function () { if (this.parentNode) this.parentNode.replaceChild(toNode(arguments), this); };
    if (!p.remove) p.remove = function () { if (this.parentNode) this.parentNode.removeChild(this); };
  });
  var ep = Element.prototype;
  if (!ep.toggleAttribute) {
    ep.toggleAttribute = function (name, force) {
      var has = this.hasAttribute(name);
      if (force === undefined) force = !has;
      if (force && !has) this.setAttribute(name, '');
      if (!force && has) this.removeAttribute(name);
      return force;
    };
  }
  if (!ep.getAttributeNames) {
    ep.getAttributeNames = function () {
      var out = [];
      for (var i = 0; i < this.attributes.length; i++) out.push(this.attributes[i].name);
      return out;
    };
  }
  if (!('isConnected' in Node.prototype)) {
    Object.defineProperty(Node.prototype, 'isConnected', {
      configurable: true,
      get: function () { return this.ownerDocument ? this.ownerDocument.documentElement.contains(this) || this === this.ownerDocument : false; }
    });
  }
})();

/* ---------- KeyboardEvent.key (Chrome 51) : indispensable pour la télécommande ---------- */
(function () {
  var KEYS = {
    8: 'Backspace', 9: 'Tab', 13: 'Enter', 27: 'Escape', 32: ' ',
    33: 'PageUp', 34: 'PageDown', 35: 'End', 36: 'Home',
    37: 'ArrowLeft', 38: 'ArrowUp', 39: 'ArrowRight', 40: 'ArrowDown', 46: 'Delete',
    // Télécommande Samsung (codes Tizen)
    10009: 'XF86Back', 10182: 'XF86Exit',
    427: 'XF86RaiseChannel', 428: 'XF86LowerChannel',
    412: 'XF86AudioRewind', 417: 'XF86AudioNext', 415: 'XF86AudioPlay', 19: 'XF86AudioPause',
    10252: 'XF86PlayBack', 413: 'XF86AudioStop', 416: 'XF86AudioRecord',
    403: 'XF86Red', 404: 'XF86Green', 405: 'XF86Yellow', 406: 'XF86Blue',
    457: 'XF86Info', 458: 'XF86ChannelGuide', 10073: 'XF86ChannelList',
    447: 'XF86AudioRaiseVolume', 448: 'XF86AudioLowerVolume', 449: 'XF86AudioMute'
  };
  var proto = window.KeyboardEvent && KeyboardEvent.prototype;
  if (!proto) return;
  var desc = Object.getOwnPropertyDescriptor(proto, 'key');
  var nativeGet = desc && desc.get;
  Object.defineProperty(proto, 'key', {
    configurable: true,
    enumerable: true,
    get: function () {
      var k = nativeGet ? nativeGet.call(this) : undefined;
      if (k && k !== 'Unidentified') return k;
      var code = this.keyCode || this.which;
      if (KEYS[code]) return KEYS[code];
      if (code >= 48 && code <= 57) return String(code - 48);
      if (code >= 96 && code <= 105) return String(code - 96);
      if (code >= 65 && code <= 90) return String.fromCharCode(this.shiftKey ? code : code + 32);
      return k || 'Unidentified';
    }
  });
})();

/* ---------- crypto.randomUUID (Chrome 92) ---------- */
(function () {
  var c = window.crypto;
  if (!c || c.randomUUID || !c.getRandomValues) return;
  c.randomUUID = function () {
    var b = c.getRandomValues(new Uint8Array(16));
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    var h = [];
    for (var i = 0; i < 16; i++) h.push((b[i] + 0x100).toString(16).slice(1));
    return h.slice(0, 4).join('') + '-' + h.slice(4, 6).join('') + '-' + h.slice(6, 8).join('') + '-' +
      h.slice(8, 10).join('') + '-' + h.slice(10, 16).join('');
  };
})();

/* ---------- Blob.text / Blob.arrayBuffer (Chrome 76), reportError (Chrome 95) ---------- */
(function () {
  var bp = window.Blob && Blob.prototype;
  function read(blob, method) {
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () { resolve(fr.result); };
      fr.onerror = function () { reject(fr.error); };
      fr[method](blob);
    });
  }
  if (bp && !bp.text) bp.text = function () { return read(this, 'readAsText'); };
  if (bp && !bp.arrayBuffer) bp.arrayBuffer = function () { return read(this, 'readAsArrayBuffer'); };
  if (typeof window.reportError !== 'function') {
    window.reportError = function (err) { setTimeout(function () { throw err; }); };
  }
})();
