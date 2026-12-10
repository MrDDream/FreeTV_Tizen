/*
 * Connexion par appairage (comme les apps TV officielles).
 *
 * Le site web se connecte par redirection OAuth vers mobile.free.fr / free.fr, puis revient sur
 * https://tv.free.fr/?oauth_result=1&result=<jeton>&provider=<fournisseur> : impossible dans une
 * app TV (la page Free refuse les iframes et le retour sortirait de l'app).
 *
 * build.mjs remplace donc les « window.location.assign(<redirect OAuth>) » du bundle par
 * window.__FTV_PAIR__(). On utilise alors l'API officielle d'appairage :
 *   POST /api/v1/user/create_pairing  → { url, pairing_code }
 *   GET  /api/v1/user/pairing/<code>  → { status: "init" | … }   (interrogé toutes les 3 s)
 * L'utilisateur saisit le code sur https://pairing.oqee.net/ (ou scanne le QR code), choisit
 * son fournisseur et se connecte. Une fois validé, on recharge l'app avec les paramètres
 * oauth_result attendus par getOAuthValues() dans le bundle.
 */
import qrcode from 'qrcode-generator';

(function () {
  var API = 'https://api.oqee.net/api/v1/user';
  var POLL_MS = 3000;
  var overlay = null;
  var pollTimer = null;
  var currentCode = null;

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text) e.textContent = text;
    return e;
  }

  function request(method, url) {
    return new Promise(function (resolve, reject) {
      var xhr = new XMLHttpRequest();
      xhr.open(method, url, true);
      xhr.setRequestHeader('Content-Type', 'application/json');
      xhr.timeout = 15000;
      xhr.onload = function () {
        try { resolve(JSON.parse(xhr.responseText)); } catch (e) { reject(new Error('Réponse illisible (HTTP ' + xhr.status + ')')); }
      };
      xhr.onerror = function () { reject(new Error('Erreur réseau')); };
      xhr.ontimeout = function () { reject(new Error('Délai dépassé')); };
      xhr.send(method === 'POST' ? '{}' : null);
    });
  }

  function setStatus(text, isError) {
    if (!overlay) return;
    var s = overlay.querySelector('.ftv-pair-status');
    s.textContent = text;
    s.className = 'ftv-pair-status' + (isError ? ' ftv-pair-error' : '');
  }

  function appUrl(query) {
    // Base = index.html (le routeur a pu changer le chemin avec pushState)
    var base = location.protocol + '//' + location.host + (window.__FTV_BASENAME__ || location.pathname);
    return base + (query ? '?' + query : '');
  }

  /** Cherche dans la réponse un jeton OAuth, quel que soit son emplacement exact. */
  function extractLogin(json) {
    var r = (json && json.result) || {};
    // 1. Une URL de retour contenant déjà oauth_result=…
    var asText = JSON.stringify(json);
    var m = /oauth_result=[^"\\\s]*/.exec(asText);
    if (m) return m[0].replace(/\\u0026/g, '&');
    // 2. Un jeton explicite
    var token = r.token || r.result || r.oauth_token || r.access_token || (r.oauth && r.oauth.token) || (r.auth && r.auth.token);
    if (typeof token === 'string' && token.length > 20) {
      var provider = r.provider || (r.oauth && r.oauth.provider) || 'freemobile';
      return 'oauth_result=1&result=' + encodeURIComponent(token) + '&provider=' + encodeURIComponent(provider);
    }
    return null;
  }

  function poll() {
    if (!currentCode) return;
    request('GET', API + '/pairing/' + currentCode).then(function (json) {
      if (!overlay) return;
      if (!json.success) {
        var code = json.error && json.error.code;
        console.warn('[appairage] erreur', JSON.stringify(json));
        if (code === 'pairing_timeout' || code === 'not_found') {
          setStatus('Code expiré, nouveau code…');
          createCode();
          return;
        }
        setStatus('Erreur : ' + (code || 'inconnue'), true);
        pollTimer = setTimeout(poll, POLL_MS * 2);
        return;
      }
      var status = json.result && json.result.status;
      if (status === 'init' || status === 'pending' || status === 'in_progress' || status === 'waiting') {
        pollTimer = setTimeout(poll, POLL_MS);
        return;
      }
      console.info('[appairage] réponse finale', JSON.stringify(json));
      var query = extractLogin(json);
      if (query) {
        setStatus('Connexion réussie, chargement…');
        location.href = appUrl(query);
      } else {
        // Format inattendu : on l'affiche pour pouvoir adapter extractLogin()
        setStatus('Réponse inattendue (statut « ' + status + ' ») — touche ROUGE pour le détail', true);
        pollTimer = setTimeout(poll, POLL_MS * 2);
      }
    })['catch'](function (e) {
      setStatus(e.message + ', nouvelle tentative…', true);
      pollTimer = setTimeout(poll, POLL_MS * 2);
    });
  }

  function showCode(code, url) {
    currentCode = code;
    var link = (url || 'https://pairing.oqee.net/').replace(/\/?$/, '/') + '#' + code;
    overlay.querySelector('.ftv-pair-code').textContent = code.split('').join(' ');
    overlay.querySelector('.ftv-pair-url').textContent = (url || 'https://pairing.oqee.net/').replace(/^https?:\/\//, '');
    var qr = qrcode(0, 'M');
    qr.addData(link);
    qr.make();
    overlay.querySelector('.ftv-pair-qr').innerHTML = qr.createSvgTag({ cellSize: 9, margin: 3, scalable: true });
    setStatus('En attente de la connexion depuis votre téléphone…');
    clearTimeout(pollTimer);
    pollTimer = setTimeout(poll, POLL_MS);
  }

  function createCode() {
    clearTimeout(pollTimer);
    request('POST', API + '/create_pairing').then(function (json) {
      if (!overlay) return;
      if (!json.success || !json.result || !json.result.pairing_code) throw new Error('création du code refusée');
      showCode(json.result.pairing_code, json.result.url);
    })['catch'](function (e) {
      setStatus('Impossible d\'obtenir un code (' + e.message + '). Nouvel essai dans 10 s.', true);
      pollTimer = setTimeout(createCode, 10000);
    });
  }

  function close() {
    clearTimeout(pollTimer);
    currentCode = null;
    if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
    overlay = null;
  }

  function open(redirectUrl) {
    if (redirectUrl) console.info('[appairage] redirection OAuth remplacée :', String(redirectUrl).slice(0, 80));
    close();
    overlay = el('div');
    overlay.id = 'ftv-pair';
    var box = el('div', 'ftv-pair-box');
    var left = el('div', 'ftv-pair-qr');
    var right = el('div', 'ftv-pair-text');
    right.appendChild(el('h1', '', 'Connexion à Free TV'));
    var ol = el('ol');
    var li1 = el('li', '', 'Scannez le QR code avec votre téléphone, ou ouvrez ');
    li1.appendChild(el('b', 'ftv-pair-url', 'pairing.oqee.net'));
    ol.appendChild(li1);
    var li2 = el('li', '', 'Saisissez le code :');
    li2.appendChild(el('div', 'ftv-pair-code', '· · · · ·'));
    ol.appendChild(li2);
    ol.appendChild(el('li', '', 'Choisissez « Je suis abonné Free » puis « Mes identifiants Free Mobile » (ou Freebox), et connectez-vous.'));
    right.appendChild(ol);
    right.appendChild(el('div', 'ftv-pair-status', 'Création du code…'));
    right.appendChild(el('div', 'ftv-pair-hint', 'RETOUR : annuler'));
    box.appendChild(left);
    box.appendChild(right);
    overlay.appendChild(box);
    document.body.appendChild(overlay);
    createCode();
  }

  window.__FTV_PAIR__ = open;
  window.__FTV_PAIR_CLOSE__ = function () {
    if (!overlay) return false;
    close();
    return true;
  };
})();
