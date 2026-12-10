/*
 * Console de debug à l'écran (la TV n'a pas de DevTools sans câble sdb).
 *  - Touche ROUGE : afficher / masquer la console.
 *  - S'ouvre toute seule si une erreur survient alors que l'app n'a encore rien affiché.
 */
(function () {
  // Chromium 47 : les méthodes de console exigent console comme « this ». Le logger du site les
  // rappelle avec this = undefined (console.assert dans Shaka) → « Illegal invocation », ce qui
  // faisait échouer le test Widevine et basculer la lecture sur HLS/FairPlay.
  ['assert', 'trace', 'table', 'group', 'groupCollapsed', 'groupEnd', 'time', 'timeEnd', 'count',
    'dir', 'dirxml', 'clear', 'profile', 'profileEnd', 'timeStamp'].forEach(function (name) {
    var orig = console[name];
    if (typeof orig !== 'function') return;
    console[name] = function () { return orig.apply(console, arguments); };
  });

  var MAX_LINES = 300;
  var lines = [];
  var panel = null;
  var visible = false;
  // Envoi des journaux vers le PC de développement (scripts/logserver.mjs), si configuré au build
  var remoteUrl = window.__FTV_LOG_URL__;
  var remoteQueue = [];
  function flushRemote() {
    if (!remoteUrl || !remoteQueue.length) return;
    var body = remoteQueue.join('\n');
    remoteQueue = [];
    try {
      var x = new XMLHttpRequest();
      x.open('POST', remoteUrl, true);
      x.setRequestHeader('Content-Type', 'text/plain');
      x.send(body);
    } catch (e) { /* jamais bloquant */ }
  }
  if (remoteUrl) setInterval(flushRemote, 1000);

  function stringify(arg) {
    if (arg instanceof Error) return (arg.name || 'Error') + ': ' + arg.message + (arg.stack ? '\n' + String(arg.stack).split('\n').slice(1, 4).join('\n') : '');
    if (typeof arg === 'object') {
      try { return JSON.stringify(arg).slice(0, 400); } catch (e) { return String(arg); }
    }
    return String(arg);
  }

  function push(level, args) {
    var parts = [];
    for (var i = 0; i < args.length; i++) parts.push(stringify(args[i]));
    var d = new Date();
    var time = ('0' + d.getMinutes()).slice(-2) + ':' + ('0' + d.getSeconds()).slice(-2);
    lines.push({ level: level, text: time + ' ' + parts.join(' ') });
    if (remoteUrl) remoteQueue.push('[app][' + level + '] ' + parts.join(' ').slice(0, 2000));
    if (lines.length > MAX_LINES) lines.shift();
    if (visible) render();
  }

  function ensurePanel() {
    if (panel || !document.body) return panel;
    panel = document.createElement('div');
    panel.id = 'ftv-debug';
    document.body.appendChild(panel);
    return panel;
  }

  function render() {
    if (!ensurePanel()) return;
    var html = '';
    var start = Math.max(0, lines.length - 40);
    for (var i = start; i < lines.length; i++) {
      var l = lines[i];
      var safe = l.text.replace(/&/g, '&amp;').replace(/</g, '&lt;');
      html += '<div class="ftv-' + l.level + '">' + safe + '</div>';
    }
    panel.innerHTML = '<div class="ftv-debug-title">Console FreeTV (touche ROUGE pour fermer) — ' +
      navigator.userAgent.replace(/</g, '') + '</div>' + html;
  }

  function show(on) {
    visible = on;
    if (!ensurePanel()) return;
    panel.style.display = on ? 'block' : 'none';
    if (on) render();
  }

  ['log', 'info', 'warn', 'error', 'debug'].forEach(function (level) {
    var orig = console[level] || console.log;
    console[level] = function () {
      try { push(level, arguments); } catch (e) { /* jamais bloquant */ }
      return orig.apply(console, arguments);
    };
  });

  function appIsEmpty() {
    var root = document.getElementById('root');
    return !root || root.children.length === 0;
  }

  window.addEventListener('error', function (e) {
    push('error', ['[window.onerror]', e.message, (e.filename || '').split('/').pop() + ':' + e.lineno + ':' + e.colno]);
    if (appIsEmpty()) show(true);
  });
  window.addEventListener('unhandledrejection', function (e) {
    push('error', ['[promesse rejetée]', e.reason]);
  });

  // Si rien ne s'affiche après 20 s, on montre la console pour comprendre pourquoi.
  setTimeout(function () { if (appIsEmpty()) show(true); }, 20000);

  // Sondes lecture : codecs choisis par Shaka et statut des clés DRM (qualité obtenue)
  try {
    if (window.MediaSource) {
      var asb = MediaSource.prototype.addSourceBuffer;
      MediaSource.prototype.addSourceBuffer = function (mime) {
        push('info', ['[lecture] tampon', mime]);
        return asb.apply(this, arguments);
      };
    }
    if (window.MediaKeySession) {
      var gen = MediaKeySession.prototype.generateRequest;
      MediaKeySession.prototype.generateRequest = function () {
        var session = this;
        session.addEventListener('keystatuseschange', function () {
          var parts = [];
          session.keyStatuses.forEach(function (status, kid) {
            var u = new Uint8Array(kid.buffer ? kid.buffer : kid);
            var hex = '';
            for (var i = 0; i < 4 && i < u.length; i++) hex += ('0' + u[i].toString(16)).slice(-2);
            parts.push(hex + '=' + status);
          });
          push('info', ['[lecture] clés DRM', parts.join(' ')]);
        });
        return gen.apply(this, arguments);
      };
    }
    document.addEventListener('resize', function (e) {
      if (e.target && e.target.tagName === 'VIDEO') push('info', ['[lecture] résolution', e.target.videoWidth + 'x' + e.target.videoHeight]);
    }, true);
  } catch (e) { /* sondes facultatives */ }

  window.__FTV_DEBUG__ = {
    toggle: function () { show(!visible); },
    show: show,
    log: function () { push('info', arguments); }
  };
})();
