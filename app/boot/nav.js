/*
 * Navigation à la télécommande pour l'interface web de tv.free.fr (pensée pour la souris).
 *
 *  Flèches   : déplacent le focus vers l'élément cliquable le plus proche dans la direction
 *  OK        : clique sur l'élément sélectionné
 *  Retour    : ferme la fenêtre modale / page précédente ; 2 appuis à l'accueil = quitter
 *  JAUNE     : bascule en mode curseur (flèches = souris virtuelle, OK = clic)
 *  ROUGE     : console de debug        BLEU : recharger l'app
 *  Lecture/Pause/Stop : pilotent la vidéo en cours
 */
(function () {
  var KEY = {
    LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, ENTER: 13, BACK: 10009, ESC: 27,
    RED: 403, GREEN: 404, YELLOW: 405, BLUE: 406,
    PLAY: 415, PAUSE: 19, PLAYPAUSE: 10252, STOP: 413, REWIND: 412, FFWD: 417,
    CH_UP: 427, CH_DOWN: 428
  };

  /* ---------- Enregistrement des touches spéciales auprès de Tizen ---------- */
  function registerKeys() {
    var t = window.tizen;
    if (!t || !t.tvinputdevice) return;
    var wanted = ['ColorF0Red', 'ColorF1Green', 'ColorF2Yellow', 'ColorF3Blue',
      'MediaPlayPause', 'MediaPlay', 'MediaPause', 'MediaStop', 'MediaRewind', 'MediaFastForward',
      'ChannelUp', 'ChannelDown', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];
    wanted.forEach(function (k) {
      try { t.tvinputdevice.registerKey(k); } catch (e) { /* touche absente sur ce modèle */ }
    });
  }

  /* ---------- Champs texte : pas de clavier virtuel sans action de l'utilisateur ---------- */
  function isTextField(el) {
    return !!el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && /^(text|search|email|password|number|tel|url)$/i.test(el.type || 'text')));
  }
  // Le site appelle input.focus() tout seul (autoFocus React, ouverture de la recherche…) :
  // on ne l'autorise que pendant un appui sur OK.
  var allowTextFocus = false;
  [window.HTMLInputElement, window.HTMLTextAreaElement].forEach(function (Ctor) {
    if (!Ctor) return;
    var origFocus = Ctor.prototype.focus;
    Ctor.prototype.focus = function () {
      if (!allowTextFocus && isTextField(this)) return;
      return origFocus.apply(this, arguments);
    };
  });

  /* ---------- Repérage des éléments cliquables ---------- */
  var SELECTOR = [
    // Les liens du site sont souvent des <a> sans href (onClick React) : on les prend tous
    'a', 'button:not([disabled])', 'input:not([disabled]):not([type="hidden"])', 'select', 'textarea',
    '[tabindex]:not([tabindex="-1"])', '[role="button"]', '[role="link"]', '[role="tab"]',
    '[role="menuitem"]', '[role="option"]', '[role="checkbox"]', '[role="switch"]', '[onclick]',
    '[class*="Thumbnail"]', '[class*="thumbnail"]', '[class*="Card"]', '[class*="card"]',
    '[class*="Button"]', '[class*="button"]', '[class*="btn"]', '[class*="Item"]', '[class*="Tab"]',
    '[class*="Channel"]', '[class*="Tile"]', '[class*="Link"]',
    // Listes déroulantes maison du site (ex. choix de saison en Replay : div.Select → div.SelectMenuItem)
    '[class*="Select"]', '[class*="Option"]', '[class*="Dropdown"]'
  ].join(',');
  // Classes trop génériques qui désignent des conteneurs, pas des cibles
  var CONTAINER_RE = /(Container|Wrapper|List|Grid|Row|Rail|Section|Slider|Carousel|Content|Layout|Group|Menu)s?$/;

  // Fenêtre de recherche autour de l'écran : au-delà, inutile (et coûteux : la liste des
  // chaînes contient ~2000 éléments candidats)
  function inRange(r) {
    var vh = window.innerHeight, vw = window.innerWidth;
    return r.width >= 4 && r.height >= 4 && r.bottom > -1.5 * vh && r.top < 2.5 * vh &&
      r.right > -vw && r.left < 2 * vw; // rangées défilantes : un écran de part et d'autre
  }

  function isVisible(el) {
    var cs = window.getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none' || +cs.opacity === 0) return false;
    return true;
  }

  function looksClickable(el) {
    var tag = el.tagName;
    if (tag === 'A' || tag === 'BUTTON' || tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return true;
    if (el.hasAttribute('role') || el.hasAttribute('tabindex') || el.hasAttribute('onclick')) return true;
    // Pour les sélecteurs par nom de classe : on exige un curseur « pointer » (signe d'un onClick React)
    var cls = typeof el.className === 'string' ? el.className.split(/\s+/)[0] : '';
    if (CONTAINER_RE.test(cls)) return false;
    return window.getComputedStyle(el).cursor === 'pointer';
  }

  // Version du DOM : la liste des éléments correspondant à SELECTOR n'est recalculée que si des
  // nœuds ont été ajoutés/retirés ou si une classe a changé (hors notre classe de sélection)
  var domVersion = 0;
  function onlyFocusClass(rec) {
    if (rec.type !== 'attributes') return false;
    var strip = function (c) { return String(c || '').replace(/\s*\bftv-focus\b/g, '').trim(); };
    return strip(rec.oldValue) === strip(rec.target.className);
  }
  window.__FTV_ONLY_FOCUS_CLASS__ = onlyFocusClass;
  function watchDom() {
    new MutationObserver(function (recs) {
      for (var i = 0; i < recs.length; i++) if (!onlyFocusClass(recs[i])) { domVersion++; return; }
    }).observe(document.documentElement, {
      childList: true, subtree: true, attributes: true, attributeFilter: ['class'], attributeOldValue: true
    });
  }
  var nodeCache = { version: -1, scope: null, nodes: null };

  function candidates() {
    var scope = document;
    // Si une fenêtre modale est ouverte, la navigation y reste confinée
    var modal = document.getElementById('modal-root');
    if (modal && modal.children.length > 0) scope = modal;
    if (nodeCache.version !== domVersion || nodeCache.scope !== scope) {
      nodeCache = { version: domVersion, scope: scope, nodes: scope.querySelectorAll(SELECTOR) };
    }
    var nodes = nodeCache.nodes;
    var out = [];
    var culled = null; // élément hors champ : ses descendants (qui le suivent dans la liste) aussi
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      if (el.id === 'ftv-cursor' || !el.parentNode) continue;
      if (culled && culled.contains(el)) continue;
      var r = el.getBoundingClientRect();
      if (!inRange(r)) { // test géométrique d'abord : bien moins cher que getComputedStyle
        if (r.width >= 4 && r.height >= 4) culled = el;
        continue;
      }
      if (el.closest('#ftv-debug') || !looksClickable(el) || !isVisible(el)) continue;
      out.push({ el: el, r: r });
    }
    // Si un cliquable en contient un autre de taille quasi identique, on garde l'intérieur
    // (le clic remonte de toute façon jusqu'au parent). On remonte les ancêtres de chacun plutôt
    // que de comparer toutes les paires.
    for (var a = 0; a < out.length; a++) out[a].el.__ftvCand = out[a];
    for (var b = 0; b < out.length; b++) {
      var o = out[b], area = o.r.width * o.r.height;
      for (var p = o.el.parentElement; p && p !== document.body; p = p.parentElement) {
        var c = p.__ftvCand;
        if (c && area > 0.8 * c.r.width * c.r.height) c.drop = true;
      }
    }
    var kept = [];
    for (var d = 0; d < out.length; d++) {
      out[d].el.__ftvCand = null;
      if (!out[d].drop) kept.push(out[d]);
    }
    return kept;
  }

  /* ---------- Focus ---------- */
  var current = null;

  /* ---------- Mémoire par page (touche Retour) ----------
   * Pour chaque entrée d'historique (clé react-router, sinon chemin) on retient l'élément
   * sélectionné et le défilement ; en revenant sur la page, on les restaure. */
  var memory = {};
  function histKey() {
    var st = history.state;
    return (st && st.key ? st.key : '') + '|' + location.pathname;
  }
  function baseClass(el) {
    return typeof el.className === 'string' ? el.className.replace(/\bftv-focus\b/g, '').split(/\s+/).filter(Boolean)[0] || '' : '';
  }
  function signature(el) {
    var t = (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 80); // textContent : sans calcul de mise en page
    if (t) return t;
    var img = el.querySelector && el.querySelector('img');
    return img ? img.getAttribute('src') || '' : '';
  }
  function sameKind(el, d) {
    return el.tagName === d.tag && baseClass(el) === d.cls && signature(el) === d.sig; // du moins cher au plus cher
  }
  function describe(el) {
    var d = { tag: el.tagName, cls: baseClass(el), sig: signature(el), rank: 0 };
    var all = document.querySelectorAll(SELECTOR);
    for (var i = 0; i < all.length && all[i] !== el; i++) if (sameKind(all[i], d)) d.rank++;
    return d;
  }
  function findDescribed(d) {
    var all = document.querySelectorAll(SELECTOR), found = [];
    for (var i = 0; i < all.length; i++) if (sameKind(all[i], d)) found.push(all[i]);
    return found[Math.min(d.rank, found.length - 1)] || null;
  }
  function mainScroller() { return document.querySelector('.MainDiv'); }
  var described = { el: null, d: null };
  function remember() {
    if (!current || !document.documentElement.contains(current)) return;
    var m = mainScroller();
    try {
      // Le descripteur n'est recalculé que si la sélection a changé ; le défilement à chaque fois
      if (described.el !== current) described = { el: current, d: describe(current) };
      memory[histKey()] = { d: described.d, sy: window.pageYOffset, my: m ? m.scrollTop : 0 };
    } catch (e) { /* ignoré */ }
  }

  function setFocus(el) {
    if (current && current !== el) {
      current.classList.remove('ftv-focus');
      fire(current, 'mouseout');
      fire(current, 'mouseleave');
    }
    current = el;
    if (el) el.classList.add('ftv-focus');
    try { showRing(el); } catch (e) { console.warn('[nav] anneau', e); }
    if (!el) return;
    ensureVisible(el);
    var key = histKey();
    setTimeout(function () { if (histKey() === key) remember(); }, 400); // après le défilement doux
    // Survol simulé : beaucoup d'éléments n'affichent leurs détails qu'au survol
    fire(el, 'mouseover');
    fire(el, 'mouseenter');
    fire(el, 'mousemove');
    // Jamais de focus réel sur un champ texte : sur Tizen, cela ouvre le clavier virtuel.
    // Le champ est seulement surligné ; OK l'active (voir activate).
    if (isTextField(document.activeElement) && document.activeElement !== el) document.activeElement.blur();
    if (!isTextField(el) && (el.hasAttribute('tabindex') || el.tagName === 'A' || el.tagName === 'BUTTON')) {
      try { el.focus(); } catch (e) { /* ignoré */ }
    }
  }

  /* ---------- Anneau de sélection (un seul élément flottant, qui glisse d'une cible à l'autre) ----------
   * Rien n'est modifié sur les éléments du site : pas de décalage de mise en page, et pas de
   * contour rogné par les zones défilantes (overflow) des rangées. */
  var ring = null;
  var ringTarget = null;
  var ringFollowUntil = 0;
  var ringRaf = 0;

  function ensureRing() {
    if (!ring && document.body) {
      ring = document.createElement('div');
      ring.id = 'ftv-ring';
      document.body.appendChild(ring);
    }
    return ring;
  }

  // Sur une tuile (image + titre), l'anneau entoure l'image seulement
  function visualOf(el) {
    var r = el.getBoundingClientRect();
    var area = r.width * r.height;
    if (area < 20000) return el;
    var nodes = el.querySelectorAll('img, [class*="Thumbnail"], [class*="Picture"], [class*="Image"]');
    var best = null, bestArea = 0;
    for (var i = 0; i < nodes.length; i++) {
      var b = nodes[i].getBoundingClientRect();
      var a = b.width * b.height;
      if (a >= 0.35 * area && a > bestArea + 1) { best = nodes[i]; bestArea = a; }
    }
    return best || el;
  }

  function effectivelyVisible(el) {
    for (var p = el; p && p.nodeType === 1; p = p.parentElement) {
      var cs = window.getComputedStyle(p);
      if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity < 0.15) return false;
    }
    return true;
  }

  function syncRing() {
    if (!ensureRing()) return;
    // React réécrit className lors d'un nouveau rendu : on remet la marque de sélection
    if (current && current.classList && !current.classList.contains('ftv-focus') && document.documentElement.contains(current)) {
      current.classList.add('ftv-focus');
    }
    var t = ringTarget;
    if (!t || cursorMode || !document.documentElement.contains(t)) { ring.style.opacity = '0'; return; }
    var r = t.getBoundingClientRect();
    if (r.width < 2 || r.height < 2 || !effectivelyVisible(t)) { ring.style.opacity = '0'; return; }
    // Petite icône (lecteur) : l'anneau entoure le bouton qui la contient
    if (r.width <= 90 && r.height <= 90 && t.parentElement) {
      var pr = t.parentElement.getBoundingClientRect();
      if (pr.width * pr.height <= 3 * r.width * r.height && pr.width <= 120) { t = t.parentElement; r = pr; }
    }
    var pad = 4;
    var x = r.left - pad, y = r.top - pad, w = r.width + 2 * pad, h = r.height + 2 * pad;
    var own = parseFloat(window.getComputedStyle(t).borderTopLeftRadius) || 0;
    var radius = Math.min(Math.max(own, 6) + pad, h / 2);
    ring.style.width = Math.round(w) + 'px';
    ring.style.height = Math.round(h) + 'px';
    ring.style.borderRadius = Math.round(radius) + 'px';
    ring.style.transform = 'translate(' + Math.round(x) + 'px,' + Math.round(y) + 'px)';
    ring.style.opacity = '1';
  }

  // Suit la cible pendant les défilements animés
  function followRing(ms) {
    ringFollowUntil = Math.max(ringFollowUntil, Date.now() + ms);
    if (ringRaf) return;
    var tick = function () {
      syncRing();
      if (Date.now() < ringFollowUntil) ringRaf = requestAnimationFrame(tick);
      else ringRaf = 0;
    };
    ringRaf = requestAnimationFrame(tick);
  }

  function showRing(el) {
    ringTarget = el ? visualOf(el) : null;
    syncRing();
    followRing(SCROLL_MS + 120);
  }

  window.addEventListener('scroll', function () { followRing(60); }, true);
  window.addEventListener('resize', function () { followRing(60); });
  setInterval(syncRing, 250); // changements de mise en page, contrôles du lecteur qui se masquent…

  function fire(el, type, x, y) {
    var r = el.getBoundingClientRect();
    var cx = x != null ? x : r.left + r.width / 2;
    var cy = y != null ? y : r.top + r.height / 2;
    var ev;
    try {
      ev = new MouseEvent(type, {
        bubbles: type !== 'mouseenter' && type !== 'mouseleave',
        cancelable: true, view: window, clientX: cx, clientY: cy, button: 0
      });
    } catch (e) {
      ev = document.createEvent('MouseEvents');
      ev.initMouseEvent(type, true, true, window, 1, cx, cy, cx, cy, false, false, false, false, 0, null);
    }
    el.dispatchEvent(ev);
  }

  function activate(el, x, y) {
    if (isTextField(el)) {
      allowTextFocus = true;
      try { el.focus(); } finally { allowTextFocus = false; } // le clavier virtuel Tizen s'ouvre
      return;
    }
    fire(el, 'mousedown', x, y);
    fire(el, 'mouseup', x, y);
    if (typeof el.click === 'function' && x == null) el.click();
    else fire(el, 'click', x, y);
  }

  /* ---------- Défilement fluide pour garder l'élément visible ---------- */
  var SCROLL_MS = 180;

  // Anime scrollLeft/scrollTop d'un élément (ou de la fenêtre si node === window)
  function smoothScroll(node, axis, delta) {
    if (!delta) return;
    var isWin = node === window;
    var key = axis === 'x' ? '__ftvAnimX' : '__ftvAnimY';
    var get = function () {
      if (isWin) return axis === 'x' ? window.pageXOffset : window.pageYOffset;
      return axis === 'x' ? node.scrollLeft : node.scrollTop;
    };
    var set = function (v) {
      if (isWin) window.scrollTo(axis === 'x' ? v : window.pageXOffset, axis === 'x' ? window.pageYOffset : v);
      else if (axis === 'x') node.scrollLeft = v;
      else node.scrollTop = v;
    };
    // Une animation en cours sur le même axe est terminée immédiatement à sa cible
    var prev = node[key];
    var from = get();
    if (prev) { cancelAnimationFrame(prev.raf); from = prev.to; set(from); }
    var anim = { to: from + delta, raf: 0 };
    node[key] = anim;
    var t0 = null;
    function step(t) {
      if (t0 === null) t0 = t;
      var k = Math.min(1, (t - t0) / SCROLL_MS);
      var ease = 1 - Math.pow(1 - k, 3);
      set(from + delta * ease);
      if (k < 1) anim.raf = requestAnimationFrame(step);
      else node[key] = null;
    }
    anim.raf = requestAnimationFrame(step);
  }

  function ensureVisible(el) {
    var margin = 60;
    var marginY = Math.max(60, Math.round(window.innerHeight * 0.12));
    var er = el.getBoundingClientRect();
    // Position « virtuelle » de l'élément une fois les défilements appliqués
    var left = er.left, right = er.right, top = er.top, bottom = er.bottom;
    var node = el.parentElement;
    while (node && node !== document.body && node !== document.documentElement) {
      var cs = window.getComputedStyle(node);
      var scrollX = (cs.overflowX === 'auto' || cs.overflowX === 'scroll') && node.scrollWidth > node.clientWidth;
      var scrollY = (cs.overflowY === 'auto' || cs.overflowY === 'scroll') && node.scrollHeight > node.clientHeight;
      if (scrollX || scrollY) {
        var nr = node.getBoundingClientRect();
        var dx = 0, dy = 0;
        if (scrollX) {
          if (left < nr.left + margin) dx = -(nr.left + margin - left);
          else if (right > nr.right - margin) dx = right - nr.right + margin;
          dx = Math.max(-node.scrollLeft, Math.min(dx, node.scrollWidth - node.clientWidth - node.scrollLeft));
        }
        if (scrollY) {
          if (top < nr.top + marginY) dy = -(nr.top + marginY - top);
          else if (bottom > nr.bottom - marginY) dy = bottom - nr.bottom + marginY;
          dy = Math.max(-node.scrollTop, Math.min(dy, node.scrollHeight - node.clientHeight - node.scrollTop));
        }
        smoothScroll(node, 'x', dx);
        smoothScroll(node, 'y', dy);
        left -= dx; right -= dx; top -= dy; bottom -= dy;
      }
      node = node.parentElement;
    }
    var vh = window.innerHeight;
    if (top < 120) smoothScroll(window, 'y', top - 120);
    else if (bottom > vh - marginY) smoothScroll(window, 'y', bottom - vh + marginY);
  }

  /* ---------- Choix de la cible dans une direction ---------- */
  function score(from, to, dir) {
    var fcx = from.left + from.width / 2, fcy = from.top + from.height / 2;
    var tcx = to.left + to.width / 2, tcy = to.top + to.height / 2;
    var primary, overlap, ortho;
    if (dir === KEY.RIGHT || dir === KEY.LEFT) {
      primary = dir === KEY.RIGHT ? to.left - from.right : from.left - to.right;
      if ((dir === KEY.RIGHT ? tcx - fcx : fcx - tcx) <= 1) return Infinity;
      overlap = Math.min(from.bottom, to.bottom) - Math.max(from.top, to.top);
      ortho = Math.abs(tcy - fcy);
      // Gauche/Droite restent sur la même rangée (pas de saut vers l'en-tête depuis une tuile)
      if (overlap <= 0 && ortho > Math.max(from.height, to.height)) return Infinity;
    } else {
      primary = dir === KEY.DOWN ? to.top - from.bottom : from.top - to.bottom;
      if ((dir === KEY.DOWN ? tcy - fcy : fcy - tcy) <= 1) return Infinity;
      overlap = Math.min(from.right, to.right) - Math.max(from.left, to.left);
      ortho = Math.abs(tcx - fcx);
    }
    if (primary < -10) primary = Math.abs(primary) * 2; // chevauchement partiel : pénalisé
    else primary = Math.max(0, primary);
    // Les éléments alignés (projections qui se recouvrent) sont nettement favorisés
    return primary + (overlap > 0 ? ortho * 0.3 : ortho * 2.5 + 200);
  }

  function inFixedBar(el) {
    for (var p = el; p && p !== document.body; p = p.parentElement) {
      if (window.getComputedStyle(p).position === 'fixed') return true;
    }
    return false;
  }

  function initialTarget(list) {
    // Premier élément du contenu (hors en-tête fixe), de préférence une vraie tuile
    var vh = window.innerHeight;
    if (document.querySelector('video')) {
      // Lecteur : la commande la plus proche du centre bas (lecture/pause)
      var cx = window.innerWidth / 2, cy = vh * 0.72;
      var near = list.slice().sort(function (a, b) {
        var da = Math.pow(a.r.left + a.r.width / 2 - cx, 2) + Math.pow(a.r.top + a.r.height / 2 - cy, 2);
        var db = Math.pow(b.r.left + b.r.width / 2 - cx, 2) + Math.pow(b.r.top + b.r.height / 2 - cy, 2);
        return da - db;
      });
      if (near[0]) return near[0].el;
    }
    var vis = list.filter(function (c) { return c.r.top >= 0 && c.r.bottom <= vh + 2 && c.r.top < vh; });
    var content = vis.filter(function (c) { return !inFixedBar(c.el); });
    var tiles = content.filter(function (c) { return c.r.width * c.r.height >= 15000; });
    var pool = tiles.length ? tiles : content.length ? content : vis.length ? vis : list;
    pool.sort(function (a, b) { return (a.r.top - b.r.top) || (a.r.left - b.r.left); });
    return pool[0] ? pool[0].el : null;
  }

  // Dès qu'une page s'affiche (ou que l'élément sélectionné disparaît), on sélectionne
  // automatiquement sa première tuile : le cadre jaune est toujours visible.
  var lastPath = '';
  var userActed = false;
  var settleSince = 0;
  var restoring = null;
  function autoFocus() {
    if (cursorMode || document.getElementById('ftv-pair')) return;
    var path = histKey();
    var lost = !current || !document.documentElement.contains(current) || !current.getBoundingClientRect().width;
    if (path !== lastPath) {
      lastPath = path; settleSince = Date.now(); userActed = false;
      restoring = memory[path] || null;
      console.info('[nav] page', location.pathname.replace(window.__FTV_BASENAME__ || '', '') || '/', restoring ? '(retour)' : '');
      if (current) setFocus(null);
      return;
    }
    var age = Date.now() - settleSince;
    if (age < 600) return;
    if (document.querySelector('video')) return; // lecteur : le site gère ses contrôles
    // Retour sur une page déjà visitée : même défilement, même élément sélectionné
    if (restoring && !userActed && age < 6000) {
      var m = mainScroller();
      if (Math.abs(window.pageYOffset - restoring.sy) > 2) window.scrollTo(0, restoring.sy);
      if (m && Math.abs(m.scrollTop - restoring.my) > 2) m.scrollTop = restoring.my;
      var back = findDescribed(restoring.d);
      if (back && back.getBoundingClientRect().width) {
        restoring = null;
        userActed = true; // la sélection restaurée ne doit pas être remplacée par celle de départ
        setFocus(back);
        console.info('[nav] sélection restaurée', back.tagName + '.' + baseClass(back), signature(back).slice(0, 40));
      }
      return;
    }
    restoring = null;
    if (!lost && current) remember();
    // Les tuiles arrivent après le chargement des données : tant que l'utilisateur n'a rien
    // touché, on réévalue la cible de départ pendant 5 s
    if (!lost && (userActed || age > 5000)) return;
    var list = candidates();
    if (age < 6000 && !list.length && age % 2000 < 400) console.info('[nav] aucune cible encore');
    var target = list.length ? initialTarget(list) : null;
    if (target && target !== current) {
      setFocus(target);
      console.info('[nav] sélection de départ', location.pathname.replace(window.__FTV_BASENAME__ || '', ''), '→',
        target.tagName + '.' + String(target.className).split(' ')[0], (target.innerText || '').replace(/\s+/g, ' ').slice(0, 40));
    }
  }
  setInterval(autoFocus, 400);

  function move(dir) {
    var list = candidates();
    if (!list.length) return false;
    if (!current || !document.documentElement.contains(current) || !current.getBoundingClientRect().width) {
      setFocus(initialTarget(list));
      return true;
    }
    var from = current.getBoundingClientRect();
    var best = null, bestScore = Infinity;
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if (c.el === current || c.el.contains(current)) continue;
      // Un descendant n'est une cible que s'il est affiché hors de l'élément courant
      // (ex. options d'une liste déroulante ouverte sous le bouton)
      if (current.contains(c.el)) {
        var ox = Math.min(from.right, c.r.right) - Math.max(from.left, c.r.left);
        var oy = Math.min(from.bottom, c.r.bottom) - Math.max(from.top, c.r.top);
        if (ox > 0 && oy > 0 && ox * oy > 0.5 * c.r.width * c.r.height) continue;
      }
      var s = score(from, c.r, dir);
      if (s < bestScore) { bestScore = s; best = c.el; }
    }
    if (best) { setFocus(best); return true; }
    // Rien dans cette direction : on fait défiler la zone qui contient la sélection pour faire
    // apparaître la suite (tuiles pas encore construites), puis on réessaie une fois
    if ((dir === KEY.DOWN || dir === KEY.UP) && !retryingMove) {
      var sc = verticalScroller(current);
      var before = sc === window ? window.pageYOffset : sc.scrollTop;
      smoothScroll(sc, 'y', (dir === KEY.DOWN ? 1 : -1) * Math.round(window.innerHeight * 0.4));
      setTimeout(function () {
        var after = sc === window ? window.pageYOffset : sc.scrollTop;
        if (after === before) return; // bout de la page
        retryingMove = true;
        try { move(dir); } finally { retryingMove = false; }
      }, 450);
      return true;
    }
    return false;
  }
  var retryingMove = false;

  function verticalScroller(el) {
    for (var p = el && el.parentElement; p && p !== document.body; p = p.parentElement) {
      var oy = window.getComputedStyle(p).overflowY;
      if ((oy === 'auto' || oy === 'scroll') && p.scrollHeight > p.clientHeight + 2) return p;
    }
    return window;
  }

  /* ---------- Mode curseur (souris virtuelle) ---------- */
  var cursorMode = false;
  var cursor = null;
  var cx = 960, cy = 540, speed = 12, lastMove = 0, hoverEl = null;

  function ensureCursor() {
    if (cursor || !document.body) return;
    cursor = document.createElement('div');
    cursor.id = 'ftv-cursor';
    document.body.appendChild(cursor);
  }

  function setCursorMode(on) {
    cursorMode = on;
    ensureCursor();
    document.body.classList.toggle('ftv-cursor-mode', on);
    if (on && current) {
      var r = current.getBoundingClientRect();
      cx = r.left + r.width / 2; cy = r.top + r.height / 2;
    }
    placeCursor();
    toast(on ? 'Mode curseur (JAUNE pour revenir)' : 'Mode navigation');
  }

  function placeCursor() {
    if (!cursor) return;
    cursor.style.left = cx + 'px';
    cursor.style.top = cy + 'px';
  }

  function scrollableAt(x, y, vertical) {
    var el = document.elementFromPoint(x, y);
    while (el && el !== document.body) {
      var cs = window.getComputedStyle(el);
      var ov = vertical ? cs.overflowY : cs.overflowX;
      var can = vertical ? el.scrollHeight > el.clientHeight : el.scrollWidth > el.clientWidth;
      if ((ov === 'auto' || ov === 'scroll') && can) return el;
      el = el.parentElement;
    }
    return null;
  }

  function moveCursor(dir) {
    var now = Date.now();
    speed = now - lastMove < 150 ? Math.min(speed + 6, 60) : 12; // accélération si appui maintenu
    lastMove = now;
    var dx = dir === KEY.LEFT ? -speed : dir === KEY.RIGHT ? speed : 0;
    var dy = dir === KEY.UP ? -speed : dir === KEY.DOWN ? speed : 0;
    var W = window.innerWidth, H = window.innerHeight;
    cx = Math.max(0, Math.min(W - 1, cx + dx));
    cy = Math.max(0, Math.min(H - 1, cy + dy));
    // Bords de l'écran : on fait défiler ce qui est sous le curseur
    if (cy <= 0 || cy >= H - 1) {
      var sv = scrollableAt(cx, Math.max(1, Math.min(H - 2, cy)), true);
      if (sv) sv.scrollTop += dy * 3; else window.scrollBy(0, dy * 3);
    }
    if (cx <= 0 || cx >= W - 1) {
      var sh = scrollableAt(Math.max(1, Math.min(W - 2, cx)), cy, false);
      if (sh) sh.scrollLeft += dx * 3;
    }
    placeCursor();
    var under = document.elementFromPoint(cx, cy);
    if (under && under !== cursor) {
      if (under !== hoverEl) {
        if (hoverEl) fire(hoverEl, 'mouseout', cx, cy);
        fire(under, 'mouseover', cx, cy);
        hoverEl = under;
      }
      fire(under, 'mousemove', cx, cy);
    }
  }

  /* ---------- Message furtif ---------- */
  var toastEl = null, toastTimer = null;
  function toast(msg) {
    if (!document.body) return;
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.id = 'ftv-toast';
      document.body.appendChild(toastEl);
    }
    toastEl.textContent = msg;
    toastEl.style.display = 'block';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.style.display = 'none'; }, 2200);
  }

  window.__FTV_TOAST__ = toast;
  // Accès en lecture pour les tests (scripts de diagnostic via l'inspecteur)
  window.__FTV_NAV__ = {
    candidates: candidates, score: score, initialTarget: initialTarget,
    current: function () { return current; }, memory: memory
  };

  /* ---------- Touche Retour ---------- */
  var startHistory = history.length;
  var lastBack = 0;

  function exitApp() {
    try { tizen.application.getCurrentApplication().exit(); } catch (e) { window.close(); }
  }

  function dispatchEscape() {
    var target = document.activeElement || document.body;
    ['keydown', 'keyup'].forEach(function (type) {
      var ev = document.createEvent('Event');
      ev.initEvent(type, true, true);
      ev.ftvSynthetic = true;
      try {
        Object.defineProperty(ev, 'key', { value: 'Escape' });
        Object.defineProperty(ev, 'keyCode', { value: 27 });
        Object.defineProperty(ev, 'which', { value: 27 });
      } catch (e) { /* ignoré */ }
      target.dispatchEvent(ev);
    });
  }

  function handleBack() {
    if (window.__FTV_PAIR_CLOSE__ && window.__FTV_PAIR_CLOSE__()) return;
    var modal = document.getElementById('modal-root');
    if (modal && modal.children.length > 0) {
      dispatchEscape();
      setTimeout(function () {
        if (modal.children.length === 0) return;
        // Pas de fermeture à Échap : on cherche un bouton « fermer »
        // (pas de drapeau « i » dans les sélecteurs : non supporté avant Chrome 49)
        var btn = modal.querySelector('[aria-label*="ferm"], [aria-label*="Ferm"], [aria-label*="close"], [aria-label*="Close"], [class*="close"], [class*="Close"]');
        if (btn) activate(btn);
      }, 150);
      return;
    }
    if (document.fullscreenElement || document.webkitFullscreenElement) {
      try { (document.exitFullscreen || document.webkitExitFullscreen).call(document); } catch (e) { /* ignoré */ }
      return;
    }
    if (history.length > startHistory || (location.pathname.split('/').pop() !== 'index.html' && location.pathname.indexOf('/home') === -1)) {
      history.back();
      return;
    }
    var now = Date.now();
    if (now - lastBack < 2000) { exitApp(); return; }
    lastBack = now;
    toast('Appuyez encore sur Retour pour quitter');
  }

  /* ---------- Contrôle de la vidéo ---------- */
  function mediaKey(code) {
    var v = document.querySelector('video');
    if (!v) return false;
    if (code === KEY.PLAY) v.play();
    else if (code === KEY.PAUSE) v.pause();
    else if (code === KEY.PLAYPAUSE) { if (v.paused) v.play(); else v.pause(); }
    else if (code === KEY.STOP) v.pause();
    else return false;
    return true;
  }

  /* ---------- Avance / recul dans la vidéo ----------
   * ⏪/⏩ : ±30 s ; Gauche/Droite : ±10 s quand les commandes du lecteur sont masquées (ou pendant
   * une série d'appuis). Les appuis s'accumulent et le saut est appliqué 500 ms après le dernier ;
   * un appui maintenu accélère. */
  var seek = { delta: 0, base: 0, timer: 0, last: 0, repeat: 0 };

  function seekTarget() {
    if (!/\/play$/.test(location.pathname)) return null;
    var v = document.getElementById('PlayerVideoElement') || document.querySelector('video');
    if (!v || !v.readyState) return null;
    var ad = document.querySelector('.PlayerUIControlsAdCounter');
    if (ad && ad.innerText) return null; // pendant les pubs, le site décide
    var p = window.player, r = null;
    try { r = p && p.seekRange ? p.seekRange() : null; } catch (e) { r = null; }
    if (!r) r = { start: 0, end: v.duration };
    if (!(r.end - r.start > 60)) return null; // direct sans retour en arrière
    return { v: v, start: r.start, end: r.end };
  }

  function controlsHidden() {
    var c = document.querySelector('.PlayerUIControls');
    return !c || c.style.opacity === '0';
  }

  function seekSessionActive() { return Date.now() - seek.last < 2500; }

  function fmtTime(sec) {
    sec = Math.max(0, Math.floor(sec));
    var h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, s = sec % 60;
    return (h ? h + ':' + (m < 10 ? '0' : '') : '') + m + ':' + (s < 10 ? '0' : '') + s;
  }

  function doSeek(dir, baseStep) {
    var t = seekTarget();
    if (!t) return false;
    var now = Date.now();
    seek.repeat = now - seek.last < 260 ? seek.repeat + 1 : 0;
    seek.last = now;
    if (!seek.timer) { seek.base = t.v.currentTime; seek.delta = 0; }
    var step = seek.repeat > 16 ? Math.max(baseStep, 60) : seek.repeat > 6 ? Math.max(baseStep, 30) : baseStep;
    seek.delta += dir * step;
    var target = Math.min(Math.max(seek.base + seek.delta, t.start), t.end - 2);
    seek.delta = target - seek.base;
    var pos = target > 1e6 ? new Date(target * 1000).toTimeString().slice(0, 8) : fmtTime(target - t.start);
    toast((seek.delta >= 0 ? '⏩ +' : '⏪ −') + fmtTime(Math.abs(seek.delta)) + '  →  ' + pos);
    clearTimeout(seek.timer);
    seek.timer = setTimeout(function () {
      seek.timer = 0;
      var tt = seekTarget();
      if (!tt) return;
      tt.v.currentTime = Math.min(Math.max(seek.base + seek.delta, tt.start), tt.end - 2);
      var c = document.querySelector('.PlayerUIControls');
      if (c) fire(c, 'mousemove'); // affiche la barre de lecture
    }, 500);
    return true;
  }

  /* ---------- Gestionnaire principal ---------- */

  window.addEventListener('keydown', function (e) {
    if (e.ftvSynthetic) return;
    var code = e.keyCode;
    var handled = true;
    if (code >= KEY.LEFT && code <= KEY.DOWN || code === KEY.ENTER) userActed = true;

    if (code === KEY.RED) { if (window.__FTV_DEBUG__) window.__FTV_DEBUG__.toggle(); }
    else if (code === KEY.YELLOW) setCursorMode(!cursorMode);
    else if (code === KEY.BLUE) location.reload();
    else if (code === KEY.BACK) handleBack();
    else if (code === KEY.PLAY || code === KEY.PAUSE || code === KEY.PLAYPAUSE || code === KEY.STOP) handled = mediaKey(code);
    else if (code === KEY.REWIND || code === KEY.FFWD) handled = doSeek(code === KEY.FFWD ? 1 : -1, 30);
    else if ((code === KEY.LEFT || code === KEY.RIGHT) && !cursorMode && (controlsHidden() || seekSessionActive()) &&
             doSeek(code === KEY.RIGHT ? 1 : -1, 10)) {
      handled = true;
    } else if (code >= KEY.LEFT && code <= KEY.DOWN) {
      // Dans un champ texte, Gauche/Droite déplacent le curseur de saisie
      if (isTextField(document.activeElement) && (code === KEY.LEFT || code === KEY.RIGHT)) handled = false;
      else if (isTextField(document.activeElement) && !cursorMode && (document.activeElement.blur(), false)) handled = false;
      else if (cursorMode) moveCursor(code);
      else {
        // Lecture vidéo plein écran sans rien de focalisable : on laisse l'app gérer les flèches
        handled = move(code) || !document.querySelector('video');
      }
    } else if (code === KEY.ENTER) {
      if (cursorMode) {
        var under = document.elementFromPoint(cx, cy);
        if (under) activate(under, cx, cy);
      } else if (current && document.documentElement.contains(current)) {
        activate(current);
      } else {
        handled = move(KEY.DOWN);
      }
    } else {
      handled = false;
    }

    if (handled) {
      e.preventDefault();
      e.stopPropagation();
    }
  }, true);

  function init() {
    watchDom();
    registerKeys();
    ensureCursor();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
