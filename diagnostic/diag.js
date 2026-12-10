/*
 * Diagnostic de compatibilité FreeTV pour Samsung Tizen.
 * Écrit en ES5 strict (pas de let/const/flèches) pour tourner sur Chromium 47 (Tizen 3.0).
 * Chaque test ajoute une ligne au tableau ; le résumé final dit si le portage est viable.
 */
(function () {
  'use strict';

  var table = document.getElementById('results');
  var summary = document.getElementById('summary');
  var verdict = { emeKeySystem: null, apiReadable: null, apiPreflight: null, total: 0, done: 0 };

  function row(label, value, cls) {
    var tr = document.createElement('tr');
    var k = document.createElement('td');
    var v = document.createElement('td');
    k.className = 'k';
    k.textContent = label;
    v.textContent = value;
    if (cls) v.className = cls;
    tr.appendChild(k);
    tr.appendChild(v);
    table.appendChild(tr);
    return v;
  }

  function set(cell, value, cls) {
    cell.textContent = value;
    cell.className = cls || '';
  }

  // Comptage des tests asynchrones pour afficher le résumé à la fin
  function startAsync() { verdict.total++; }
  function endAsync() { verdict.done++; if (verdict.done >= verdict.total) showSummary(); }

  function section(title) {
    var tr = document.createElement('tr');
    var td = document.createElement('td');
    td.colSpan = 2;
    td.style.paddingTop = '14px';
    td.style.color = '#7cf';
    td.style.fontWeight = 'bold';
    td.textContent = title;
    tr.appendChild(td);
    table.appendChild(tr);
  }

  function safe(fn) {
    try { return fn(); } catch (e) { return 'erreur : ' + (e && e.message ? e.message : e); }
  }

  /* ---------- Plateforme ---------- */
  section('Plateforme');
  var ua = navigator.userAgent;
  row('User-Agent', ua);
  var chrome = /Chrome\/(\d+)/.exec(ua);
  row('Version Chromium', chrome ? chrome[1] : 'inconnue', chrome && +chrome[1] >= 47 ? 'ok' : 'warn');
  var tizenVer = /Tizen (\d+(\.\d+)?)/.exec(ua);
  row('Version Tizen (UA)', tizenVer ? tizenVer[1] : 'inconnue');
  row('window.tizen', typeof window.tizen !== 'undefined' ? 'présent' : 'absent', typeof window.tizen !== 'undefined' ? 'ok' : 'ko');
  row('window.webapis', typeof window.webapis !== 'undefined' ? 'présent' : 'absent', typeof window.webapis !== 'undefined' ? 'ok' : 'ko');
  if (window.webapis && webapis.productinfo) {
    row('Modèle', safe(function () { return webapis.productinfo.getModel() + ' (' + webapis.productinfo.getRealModel() + ')'; }));
    row('Firmware', safe(function () { return webapis.productinfo.getFirmware(); }));
    row('DUID', safe(function () { return webapis.productinfo.getDuid(); }));
    row('UHD', safe(function () { return webapis.productinfo.isUHDAModel ? String(webapis.productinfo.isUHDAModel()) : 'n/a'; }));
  }
  row('webapis.avplay', window.webapis && webapis.avplay ? 'présent' : 'absent', window.webapis && webapis.avplay ? 'ok' : 'warn');
  row('Écran', window.innerWidth + '×' + window.innerHeight + ' (dpr ' + window.devicePixelRatio + ')');

  /* ---------- Fonctionnalités JavaScript ---------- */
  section('JavaScript / API web');
  function hasSyntax(src) {
    try { new Function(src); return true; } catch (e) { return false; }
  }
  var features = [
    ['Promise', typeof Promise !== 'undefined'],
    ['fetch', typeof fetch !== 'undefined'],
    ['Symbol', typeof Symbol !== 'undefined'],
    ['Map / Set / WeakMap', typeof Map !== 'undefined' && typeof Set !== 'undefined' && typeof WeakMap !== 'undefined'],
    ['Proxy', typeof Proxy !== 'undefined'],
    ['Reflect', typeof Reflect !== 'undefined'],
    ['Object.assign', typeof Object.assign === 'function'],
    ['Object.entries', typeof Object.entries === 'function'],
    ['Array.from', typeof Array.from === 'function'],
    ['AbortController', typeof AbortController !== 'undefined'],
    ['ResizeObserver', typeof ResizeObserver !== 'undefined'],
    ['IntersectionObserver', typeof IntersectionObserver !== 'undefined'],
    ['MutationObserver', typeof MutationObserver !== 'undefined'],
    ['requestAnimationFrame', typeof requestAnimationFrame !== 'undefined'],
    ['TextEncoder / TextDecoder', typeof TextEncoder !== 'undefined' && typeof TextDecoder !== 'undefined'],
    ['crypto.getRandomValues', !!(window.crypto && crypto.getRandomValues)],
    ['crypto.subtle', !!(window.crypto && crypto.subtle)],
    ['localStorage', safe(function () { localStorage.setItem('__t', '1'); localStorage.removeItem('__t'); return true; }) === true],
    ['indexedDB', typeof indexedDB !== 'undefined'],
    ['Syntaxe let/const', hasSyntax('let a = 1; const b = 2;')],
    ['Syntaxe fonctions fléchées', hasSyntax('var f = (a) => a;')],
    ['Syntaxe class', hasSyntax('class A {}')],
    ['Syntaxe destructuring', hasSyntax('var {a, b} = {a:1, b:2};')],
    ['Syntaxe spread objet', hasSyntax('var a = {...{b:1}};')],
    ['Syntaxe async/await', hasSyntax('async function f(){ await 1; }')],
    ['Syntaxe ?? et ?.', hasSyntax('var a = null ?? 1; var b = a?.c;')],
    ['CSS variables', !!(window.CSS && CSS.supports && CSS.supports('--a', '0'))],
    ['CSS grid', !!(window.CSS && CSS.supports && CSS.supports('display', 'grid'))],
    ['CSS flex (sans préfixe)', !!(window.CSS && CSS.supports && CSS.supports('display', 'flex'))]
  ];
  for (var i = 0; i < features.length; i++) {
    row(features[i][0], features[i][1] ? 'oui' : 'non', features[i][1] ? 'ok' : 'warn');
  }

  // Le routeur de l'app (BrowserRouter) a besoin de pushState sur une URL file://
  var pushStateResult = safe(function () {
    var before = location.href;
    history.pushState({ t: 1 }, '', location.pathname + '/ftv-test');
    var ok = /\/ftv-test$/.test(location.pathname);
    history.replaceState(null, '', before);
    return ok ? true : 'URL inchangée';
  });
  row('history.pushState (file://)', pushStateResult === true ? 'oui' : String(pushStateResult), pushStateResult === true ? 'ok' : 'ko');
  verdict.pushState = pushStateResult === true;

  /* ---------- MSE ---------- */
  section('Media Source Extensions (lecture DASH)');
  var codecs = [
    ['H.264 High 4.0', 'video/mp4; codecs="avc1.640028"'],
    ['H.264 Main 3.1', 'video/mp4; codecs="avc1.4d401f"'],
    ['HEVC Main', 'video/mp4; codecs="hvc1.1.6.L120.90"'],
    ['HEVC Main (hev1)', 'video/mp4; codecs="hev1.1.6.L120.90"'],
    ['AAC-LC', 'audio/mp4; codecs="mp4a.40.2"'],
    ['HE-AAC', 'audio/mp4; codecs="mp4a.40.5"'],
    ['E-AC3', 'audio/mp4; codecs="ec-3"'],
    ['AC3', 'audio/mp4; codecs="ac-3"']
  ];
  var MS = window.MediaSource || window.WebKitMediaSource;
  row('MediaSource', MS ? 'présent' : 'absent', MS ? 'ok' : 'ko');
  if (MS) {
    for (var c = 0; c < codecs.length; c++) {
      var sup = safe(function () { return MS.isTypeSupported(codecs[c][1]); });
      row(codecs[c][0], String(sup), sup === true ? 'ok' : 'warn');
    }
  }

  /* ---------- EME ---------- */
  section('Encrypted Media Extensions (DRM)');
  var keySystems = ['com.microsoft.playready', 'com.microsoft.playready.recommendation', 'com.widevine.alpha'];
  var emeCodecs = [
    ['H.264', 'video/mp4; codecs="avc1.640028"', 'audio/mp4; codecs="mp4a.40.2"'],
    ['HEVC', 'video/mp4; codecs="hvc1.1.6.L120.90"', 'audio/mp4; codecs="mp4a.40.2"']
  ];
  if (!navigator.requestMediaKeySystemAccess) {
    row('requestMediaKeySystemAccess', 'absent (EME non standard)', 'ko');
  } else {
    keySystems.forEach(function (ks) {
      emeCodecs.forEach(function (codec) {
        var cell = row(ks + ' / ' + codec[0], 'test…', 'pending');
        startAsync();
        var config = [{
          initDataTypes: ['cenc'],
          videoCapabilities: [{ contentType: codec[1] }],
          audioCapabilities: [{ contentType: codec[2] }]
        }];
        var timer = setTimeout(function () { set(cell, 'délai dépassé', 'ko'); endAsync(); timer = null; }, 8000);
        navigator.requestMediaKeySystemAccess(ks, config).then(function (access) {
          return access.createMediaKeys().then(function () {
            if (!timer) return;
            clearTimeout(timer);
            set(cell, 'OK (MediaKeys créées)', 'ok');
            if (!verdict.emeKeySystem) verdict.emeKeySystem = ks + ' / ' + codec[0];
            endAsync();
          });
        })['catch'](function (e) {
          if (!timer) return;
          clearTimeout(timer);
          set(cell, 'refusé : ' + (e && (e.name || e.message) || e), 'ko');
          endAsync();
        });
      });
    });
  }

  // Widevine matériel (L1) : condition probable pour que Free délivre les clés 1080p HEVC
  if (navigator.requestMediaKeySystemAccess) {
    ['HW_SECURE_ALL', 'HW_SECURE_DECODE', 'SW_SECURE_DECODE'].forEach(function (rob) {
      var cell = row('Widevine robustesse ' + rob + ' (HEVC)', 'test…', 'pending');
      startAsync();
      navigator.requestMediaKeySystemAccess('com.widevine.alpha', [{
        initDataTypes: ['cenc'],
        videoCapabilities: [{ contentType: 'video/mp4; codecs="hvc1.1.2.L123.90"', robustness: rob }],
        audioCapabilities: [{ contentType: 'audio/mp4; codecs="mp4a.40.2"' }]
      }]).then(function () {
        set(cell, 'oui', 'ok');
        if (!verdict.widevineLevel) verdict.widevineLevel = rob;
        endAsync();
      })['catch'](function (e) {
        set(cell, 'non (' + (e && e.name || e) + ')', 'warn');
        endAsync();
      });
    });
  }

  /* ---------- Réseau / CORS ---------- */
  section('Réseau vers les serveurs OQEE (CORS depuis une app empaquetée)');
  row('Origine de la page', location.protocol + '//' + location.host + ' (' + location.href.slice(0, 60) + '…)');

  function xhrTest(label, method, url, headers, onResult) {
    var cell = row(label, 'test…', 'pending');
    startAsync();
    var xhr = new XMLHttpRequest();
    var finished = false;
    function finish(text, cls, readable) {
      if (finished) return;
      finished = true;
      set(cell, text, cls);
      if (onResult) onResult(readable);
      endAsync();
    }
    try {
      xhr.open(method, url, true);
      for (var h in headers) if (headers.hasOwnProperty(h)) xhr.setRequestHeader(h, headers[h]);
      xhr.timeout = 10000;
      xhr.onload = function () {
        var len = (xhr.responseText || '').length;
        finish('HTTP ' + xhr.status + ', ' + len + ' octets lisibles', len > 0 || xhr.status < 400 ? 'ok' : 'warn', true);
      };
      xhr.onerror = function () { finish('bloqué (erreur réseau ou CORS)', 'ko', false); };
      xhr.ontimeout = function () { finish('délai dépassé', 'ko', false); };
      xhr.send();
    } catch (e) {
      finish('exception : ' + e.message, 'ko', false);
    }
  }

  xhrTest('GET api.oqee.net (simple)', 'GET', 'https://api.oqee.net/api/v7/service_plan', {},
    function (ok) { verdict.apiReadable = ok; });
  xhrTest('GET api.oqee.net (avec en-tête → preflight)', 'GET', 'https://api.oqee.net/api/v7/service_plan',
    { 'x-oqee-platform': 'tizen' }, function (ok) { verdict.apiPreflight = ok; });
  xhrTest('GET tv.free.fr', 'GET', 'https://tv.free.fr/', {});
  xhrTest('GET license.oqee.net', 'GET', 'https://license.oqee.net/', {});

  /* ---------- Résumé ---------- */
  function sendReport(final) {
    var url = window.__FTV_LOG_URL__;
    if (!url) return;
    var out = [];
    var trs = table.getElementsByTagName('tr');
    for (var i = 0; i < trs.length; i++) out.push('[diag] ' + trs[i].textContent.replace(/\s+/g, ' '));
    if (final) out.push('[diag] RÉSUMÉ : ' + summary.textContent);
    try {
      var x = new XMLHttpRequest();
      x.open('POST', url, true);
      x.setRequestHeader('Content-Type', 'text/plain');
      x.send(out.join('\n'));
    } catch (e) { /* ignoré */ }
  }

  function showSummary() {
    var lines = [];
    var good = true;
    if (verdict.emeKeySystem) {
      lines.push('✔ DRM disponible : ' + verdict.emeKeySystem);
    } else {
      good = false;
      lines.push('✘ Aucune DRM utilisable via EME' + (window.webapis && webapis.avplay ? ' (AVPlay présent : piste alternative)' : ''));
    }
    if (verdict.apiReadable && verdict.apiPreflight) {
      lines.push('✔ API OQEE accessible depuis l\'app (CORS contourné par le runtime)');
    } else if (verdict.apiReadable) {
      good = false;
      lines.push('⚠ API OQEE : requêtes simples OK mais preflight CORS bloqué');
    } else {
      good = false;
      lines.push('✘ API OQEE bloquée depuis l\'app');
    }
    if (verdict.widevineLevel) lines.push((/^HW/.test(verdict.widevineLevel) ? '✔ ' : '⚠ ') + 'Widevine ' + verdict.widevineLevel + (/^HW/.test(verdict.widevineLevel) ? ' : 1080p HEVC possible' : ' : qualité probablement limitée à 720p'));
    if (!verdict.pushState) lines.push('⚠ pushState indisponible en file:// (routeur à adapter)');
    lines.push(good ? '→ Portage VIABLE : installer FreeTV.wgt' : '→ Portage compromis : envoyer une photo de cet écran');
    summary.innerHTML = '';
    for (var i = 0; i < lines.length; i++) {
      var d = document.createElement('div');
      d.textContent = lines[i];
      summary.appendChild(d);
    }
    summary.style.borderLeftColor = good ? '#5d5' : '#f66';
    sendReport(true);
  }
  if (verdict.total === 0) showSummary();

  /* ---------- Télécommande ---------- */
  var list = document.getElementById('list');
  document.addEventListener('keydown', function (e) {
    if (e.keyCode === 38) list.scrollTop -= 120;          // Haut
    else if (e.keyCode === 40) list.scrollTop += 120;     // Bas
    else if (e.keyCode === 10009) {                        // Retour
      try { tizen.application.getCurrentApplication().exit(); } catch (err) { /* hors Tizen */ }
    }
  });
})();
