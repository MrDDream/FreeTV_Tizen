/*
 * Confort « TV » au-dessus de l'interface web :
 *  - zoom global réglable (touche VERTE : 100 % → 115 % → 130 % → 150 %), mémorisé ;
 *  - zapping : Chaîne +/− et saisie du numéro au pavé numérique (pendant la lecture ou ailleurs) ;
 *  - au démarrage, on arrive directement sur la liste des chaînes au lieu de l'accueil.
 */
(function () {
  var ZOOMS = [1, 1.15, 1.3, 1.5];
  var ZOOM_KEY = 'ftv-zoom';
  var DEFAULT_ZOOM = 1.3;
  var SERVICE_PLAN_URL = 'https://api.oqee.net/api/v7/service_plan';

  /* ---------------- Utilitaires de navigation (React Router) ---------------- */
  function basename() {
    return window.__FTV_BASENAME__ || '';
  }

  /** Chemin courant de l'app, sans la base file://…/index.html */
  function appPath() {
    var p = location.pathname;
    var base = basename();
    if (base && p.indexOf(base) === 0) p = p.slice(base.length);
    return p || '/';
  }

  /** Navigue dans l'app comme un <Link> React Router (pushState + popstate). */
  function navigate(path, replace) {
    var url = basename() + path;
    var state = { usr: null, key: Math.random().toString(36).slice(2, 10), idx: (history.state && history.state.idx || 0) + (replace ? 0 : 1) };
    if (replace) history.replaceState(state, '', url);
    else history.pushState(state, '', url);
    var ev;
    try { ev = new PopStateEvent('popstate', { state: state }); } catch (e) {
      ev = document.createEvent('Event');
      ev.initEvent('popstate', false, false);
    }
    window.dispatchEvent(ev);
  }

  function toast(msg) {
    if (window.__FTV_TOAST__) window.__FTV_TOAST__(msg);
  }

  /* ---------------- Zoom ---------------- */
  function currentZoom() {
    var z = parseFloat(localStorage.getItem(ZOOM_KEY));
    return ZOOMS.indexOf(z) !== -1 ? z : DEFAULT_ZOOM;
  }
  /*
   * Zoom par la largeur du viewport (méthode recommandée sur TV Samsung) : la page est mise en
   * page sur 1920/z pixels CSS puis agrandie à l'écran. Contrairement à la propriété CSS zoom,
   * les unités vw/vh et les coordonnées restent cohérentes.
   */
  function applyZoom(z) {
    var meta = document.querySelector('meta[name="viewport"]');
    if (!meta) {
      meta = document.createElement('meta');
      meta.name = 'viewport';
      document.head.appendChild(meta);
    }
    var screenW = 1920;
    meta.setAttribute('content', 'width=' + Math.round(screenW / z) + ', user-scalable=no');
  }
  function cycleZoom() {
    var z = currentZoom();
    var next = ZOOMS[(ZOOMS.indexOf(z) + 1) % ZOOMS.length];
    localStorage.setItem(ZOOM_KEY, String(next));
    applyZoom(next);
    toast('Zoom ' + Math.round(next * 100) + ' %');
  }

  /* ---------------- Chaînes (zapping) ---------------- */
  var plan = null;      // { list: [{number, id}], names: {id: name} }
  var planPromise = null;

  function loadPlan() {
    if (plan) return Promise.resolve(plan);
    if (planPromise) return planPromise;
    planPromise = fetch(SERVICE_PLAN_URL).then(function (r) { return r.json(); }).then(function (json) {
      var res = json.result || {};
      var names = {};
      var chans = res.channels || {};
      Object.keys(chans).forEach(function (k) { names[String(chans[k].id)] = chans[k].name; });
      var list = (res.channel_list || [])
        .filter(function (c) { return c.channel_id && c.number; })
        .map(function (c) { return { number: c.number, id: String(c.channel_id) }; })
        .sort(function (a, b) { return a.number - b.number; });
      plan = { list: list, names: names };
      return plan;
    })['catch'](function (e) {
      planPromise = null;
      throw e;
    });
    return planPromise;
  }

  /** Chaînes du compte, depuis le store du site (droits et régions déjà résolus). */
  /* Chaînes masquées de la page Chaînes (vue « Tout ») et du zapping : locales et étrangères.
   * Elles restent accessibles par leur onglet (« Locale ») et en tapant leur numéro. */
  var HIDDEN_CATEGORIES = { local: 1, foreigner: 1 };
  function hiddenChannel(c) { return !!(c && HIDDEN_CATEGORIES[c.categoryId]); }
  window.__FTV_HIDE_CHANNEL__ = hiddenChannel;

  function storeChannels() {
    var st = window.__FTV_STORE__;
    var list = st && st.getState().channel && st.getState().channel.list;
    if (!list || !list.length) return null;
    return list.filter(function (c) { return c && c.number && c.type !== 'mosaic' && c.type !== 'test_mosaic'; })
      .slice().sort(function (a, b) { return a.number - b.number; });
  }

  /** Liste unifiée [{ id, number, name, locked, raw }] : store du site, sinon plan de service public. */
  function channelList() {
    var fromStore = storeChannels();
    if (fromStore) {
      return Promise.resolve(fromStore.map(function (c) {
        return { id: String(c.id), number: c.number, name: c.name || c.title || '', locked: !!c.isLocked || !!c.isAdult, hidden: hiddenChannel(c), raw: c };
      }));
    }
    return loadPlan().then(function (p) {
      return p.list.map(function (c) { return { id: c.id, number: c.number, name: p.names[c.id] || '', locked: false, raw: null }; });
    });
  }

  function playerChannelId() {
    var m = /^\/(?:home\/(?:favorite_)?channels|channel)\/([^/]+)\/play/.exec(appPath());
    if (!m) return null;
    // Dans le lecteur, la chaîne courante est la dernière de la pile de zapping du site
    var st = window.__FTV_STORE__;
    var stack = st && st.getState().webPlayer && st.getState().webPlayer.switchedChannelsStack;
    var last = stack && stack.length && stack[stack.length - 1];
    return last && last.id != null ? String(last.id) : m[1];
  }

  function playChannel(entry) {
    toast(entry.number + (entry.name ? '  ' + entry.name : ''));
    localStorage.setItem('ftv-last-channel', entry.id);
    if (playerChannelId() !== null && entry.raw && window.__FTV_SWITCH_CHANNEL__) {
      // Déjà dans le lecteur : même mécanisme que la liste de zapping du site (pas de rechargement de page)
      window.__FTV_SWITCH_CHANNEL__(entry.raw, { name: 'channels_list_player' });
    } else {
      navigate('/channel/' + entry.id + '/play', playerChannelId() !== null);
    }
  }

  function zap(step) {
    channelList().then(function (list) {
      var usable = list.filter(function (c) { return !c.locked && !c.hidden; });
      if (!usable.length) return;
      var cur = playerChannelId() || localStorage.getItem('ftv-last-channel');
      var idx = -1;
      for (var i = 0; i < usable.length; i++) if (usable[i].id === cur) { idx = i; break; }
      if (idx === -1) {
        // Chaîne courante absente (verrouillée…) : on repart du numéro le plus proche
        var curEntry = list.filter(function (c) { return c.id === cur; })[0];
        idx = 0;
        if (curEntry) for (var j = 0; j < usable.length; j++) if (usable[j].number <= curEntry.number) idx = j;
        if (curEntry && step < 0 && usable[idx].number === curEntry.number) idx++;
        else if (!curEntry) idx = step > 0 ? -1 : 0;
      }
      playChannel(usable[(idx + step + usable.length) % usable.length]);
    })['catch'](function () { toast('Liste des chaînes indisponible'); });
  }

  var digits = '';
  var digitTimer = null;
  function typeDigit(d) {
    digits = (digits + d).slice(-4);
    toast('Chaîne ' + digits + ' …');
    clearTimeout(digitTimer);
    digitTimer = setTimeout(function () {
      var wanted = parseInt(digits, 10);
      digits = '';
      channelList().then(function (list) {
        for (var i = 0; i < list.length; i++) {
          if (list[i].number === wanted) { playChannel(list[i]); return; }
        }
        toast('Chaîne ' + wanted + ' introuvable');
      })['catch'](function () { toast('Liste des chaînes indisponible'); });
    }, 1500);
  }

  /* ---------------- Qualité : préférer le HEVC (seul codec des flux 1080p) ---------------- */
  // Le site crée le lecteur Shaka puis fait « window.player = player » : on le configure au passage.
  // Sans préférence, Shaka retient la famille H.264, plafonnée à 720p chez Free. La TV décode
  // le HEVC en matériel et Free délivre les clés 1080p à son Widevine matériel (vérifié sur UE49MU6655).
  var shakaPlayer = null;
  try {
    Object.defineProperty(window, 'player', {
      configurable: true,
      get: function () { return shakaPlayer; },
      set: function (p) {
        shakaPlayer = p;
        if (p && typeof p.configure === 'function' && localStorage.getItem('ftv-hevc') !== '0') {
          try { p.configure({ preferredVideoCodecs: ['hvc1', 'hev1'] }); } catch (e) { console.warn('[qualité] configure', e); }
        }
      }
    });
  } catch (e) { /* propriété déjà définie */ }

  /* ---------------- Chiffrement : cenc seulement sur la TV (voir scripts/build.mjs, 3f) ---------------- */
  if (window.tizen) window.__FTV_CIPHERS__ = ['cenc'];

  /* ---------------- Compteur de pub (voir scripts/build.mjs, 3g) ---------------- */
  // Si le temps restant fourni par Shaka ne bouge pas, on compte nous-mêmes le temps écoulé
  // pendant que la vidéo joue.
  var ad = { key: null, firstRem: 0, native: false, elapsed: 0, last: 0 };
  window.__FTV_AD_ELAPSED__ = function (dur, rem, pos, len) {
    var now = Date.now();
    var key = pos + '/' + len + '/' + Math.round(dur);
    if (key !== ad.key) { ad = { key: key, firstRem: rem, native: false, elapsed: 0, last: now }; }
    if (!ad.native && Math.abs(rem - ad.firstRem) > 0.3) ad.native = true;
    if (ad.native) return dur - rem;
    var playing = false;
    var vids = document.getElementsByTagName('video');
    for (var i = 0; i < vids.length; i++) if (!vids[i].paused && !vids[i].ended) playing = true;
    if (playing) ad.elapsed += Math.min(now - ad.last, 1000) / 1000;
    ad.last = now;
    return Math.min(ad.elapsed, dur);
  };

  /* ---------------- clamp(calc(0% + Npx), P%, calc(100% - Npx)) (voir scripts/build.mjs, 3h) ---------------- */
  window.__FTV_CLAMP_PX__ = function (el, pct, half) {
    var parent = el && el.parentElement;
    var w = parent ? parent.getBoundingClientRect().width : 0;
    if (!w) return Math.min(Math.max(pct, 0), 100) + '%';
    var px = Math.min(Math.max(w * pct / 100, half), w - half);
    return px + 'px';
  };

  /* ---------------- Saison affichée (voir scripts/build.mjs, 3j) ---------------- */
  var seasonCache = {};
  window.__FTV_SEASON__ = function (list, id) {
    if (!list || !list.length) return undefined;
    var s = null;
    for (var i = 0; i < list.length; i++) if (list[i].id === id) s = list[i];
    if (!s) s = list[0];
    var key = s.id + '|' + (s.title || '');
    if (!seasonCache[key]) seasonCache[key] = { value: s.id, text: s.title || '' };
    return seasonCache[key];
  };

  /* ---------------- Raccourci au démarrage ---------------- */
  function startupShortcut() {
    var started = Date.now();
    var timer = setInterval(function () {
      var p = appPath();
      if (Date.now() - started > 30000) { clearInterval(timer); return; }
      // L'app redirige vers /home une fois la session ouverte
      if (p === '/home' || p === '/home/') {
        clearInterval(timer);
        var link = document.querySelector('a[href$="/home/channels"]');
        if (link) link.click();
        else navigate('/home/channels');
      } else if (p !== '/' && p !== '/index.html' && p.indexOf('/home') !== 0) {
        // L'utilisateur est ailleurs (connexion, erreur…) : on ne force rien
        if (p.indexOf('/login') === 0 || p.indexOf('/logout') === 0) clearInterval(timer);
      }
    }, 500);
  }

  /* ---------------- Touches ---------------- */
  var KEY = { GREEN: 404, CH_UP: 427, CH_DOWN: 428 };
  window.addEventListener('keydown', function (e) {
    if (e.ftvSynthetic) return;
    var code = e.keyCode;
    var active = document.activeElement;
    var typing = active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA');
    var handled = true;
    if (code === KEY.GREEN) cycleZoom();
    else if (code === KEY.CH_UP) zap(1);
    else if (code === KEY.CH_DOWN) zap(-1);
    else if (!typing && code >= 48 && code <= 57 && !document.getElementById('ftv-pair')) typeDigit(String(code - 48));
    else handled = false;
    if (handled) { e.preventDefault(); e.stopPropagation(); }
  }, true);

  function init() {
    applyZoom(currentZoom());
    startupShortcut();
    loadPlan()['catch'](function () { /* réessayé au premier zapping */ });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  window.__FTV_TV__ = { navigate: navigate, appPath: appPath, zap: zap, channelList: channelList };
})();
