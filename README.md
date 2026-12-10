# Free TV pour Samsung Tizen 2017

L'application officielle Free TV n'existe que pour les TV Samsung **2018 et plus récentes**.
Ce projet en construit une pour les TV Samsung **2017** (Tizen 3.0, moteur web Chromium 47) :
direct en 1080p, Replay, Free Ciné, guide TV, le tout à la télécommande.

> Projet personnel, **non affilié à Free ni à Samsung**. Il faut un accès Free TV : abonnement
> Freebox, forfait Free Mobile qui l'inclut, ou compte Free TV.

Site du projet : <https://mrddream.github.io/FreeTV_Tizen/>

## Aperçu

| | |
|---|---|
| ![Chaînes](docs/mockups/chaines.png) | ![Pour vous](docs/mockups/accueil.png) |
| **Chaînes** : grille des directs, sélection à la télécommande | **Pour vous** : commence à « Reprendre » |
| ![Fiche Replay](docs/mockups/fiche.png) | ![Lecteur](docs/mockups/lecteur.png) |
| **Replay** : Retour ramène à la même saison et au même épisode | **Lecteur** : ⏪ / ⏩ et Gauche / Droite pour avancer |
| ![Appairage](docs/mockups/appairage.png) | |
| **Connexion** par code et QR code depuis le téléphone | |

> Maquettes fidèles à la mise en page de l'app, avec des visuels et des titres **fictifs** : les
> images des programmes et les logos des chaînes appartiennent à leurs ayants droit
> (`npm run mockups` les régénère).

## Téléviseur testé

| | |
|---|---|
| Modèle | **Samsung UE49MU6655** (2017, 49″, UHD, incurvé) |
| Système | Tizen 3.0, moteur web Chromium 47 |
| DRM | Widevine matériel |
| Résultat | direct jusqu'en **1080p HEVC à 14,8 Mb/s**, Replay, Free Ciné, guide, zapping |

Les autres TV Samsung de 2017 (séries MU, Q, M…) ont le même système et devraient fonctionner,
sans garantie. Les TV 2018 et plus récentes ont l'application officielle.

## Fonctionnalités

- **Le vrai client Free TV** : c'est le site officiel <https://tv.free.fr/>, recompilé pour
  Chromium 47. Aucune API n'est réimplémentée, l'offre et les droits sont ceux de votre compte.
- **Navigation à la télécommande** sur tout le site, avec un fin contour blanc autour de
  l'élément sélectionné. **Retour** ramène à la page précédente avec la même sélection, le même
  défilement et la même saison.
- **Zapping** Chaîne + / − et saisie du numéro au pavé numérique, y compris hors du lecteur.
- **Avance et retour** dans le lecteur : ⏪ / ⏩ (30 s), Gauche / Droite (10 s, accélère au maintien).
- **1080p** : le HEVC est préféré, ce que les navigateurs de PC ne savent pas faire (720p max).
- **Connexion par appairage** : un code et un QR code à valider depuis le téléphone.
- **Pages allégées** pour le processeur de 2017 :
  - « Pour vous » commence à « Reprendre », sans lecteur en tête ;
  - Free Ciné n'affiche pas les grandes bannières ;
  - Chaînes masque les chaînes locales et étrangères, qui restent dans l'onglet « Locale » et
    au pavé numérique.
- **Zoom** réglable (touche VERTE) et **console de debug** à l'écran (touche ROUGE).

## Télécommande

| Touche | Action |
|---|---|
| Flèches / OK | se déplacer / valider |
| Retour | fermer une fenêtre, page précédente ; 2 fois à l'accueil = quitter |
| Chaîne + / − | chaîne suivante / précédente |
| Pavé numérique | taper un numéro de chaîne (validé après 1,5 s) |
| Lecture / Pause / Stop | contrôle de la vidéo |
| ⏪ / ⏩ | reculer / avancer de 30 s (appuis cumulés, appliqués 0,5 s après le dernier) |
| Gauche / Droite dans le lecteur | reculer / avancer de 10 s quand les boutons sont masqués (maintien : 30 puis 60 s) |
| **VERTE** | zoom 100 % → 115 % → 130 % (défaut) → 150 %, mémorisé |
| **JAUNE** | mode curseur (souris virtuelle) ↔ mode navigation |
| **ROUGE** | console de debug |
| **BLEU** | recharger l'app |

Au démarrage, l'app ouvre directement la liste des chaînes.

## Installation

L'app se construit sur un PC (Linux, ou macOS/Windows en adaptant les chemins), puis s'installe
sur la TV en **mode développeur**. Le code de Free n'est pas dans ce dépôt : il est téléchargé
depuis tv.free.fr au moment du build.

> **Pourquoi pas de `FreeTV.wgt` prêt à installer ?** Il contiendrait le code du site de Free,
> qui ne peut pas être redistribué. La [release](https://github.com/MrDDream/FreeTV_Tizen/releases/latest)
> fournit le code source et l'app **Diagnostic** ; l'app se construit en une commande.
>
> **Et par clé USB ?** Samsung indique qu'un `.wgt` ne s'installe pas par USB sur ses TV. Un
> dossier `userwidget` à la racine de la clé fonctionne sur certains modèles 2017, sans garantie :
> la méthode fiable est celle ci-dessous.

### Prérequis

- **Node.js 20** ou plus récent ;
- **Tizen Studio** en ligne de commande (≈ 280 Mo) ;
- la TV et le PC sur le même réseau.

### 1. Tizen Studio (une fois)

```bash
mkdir -p ~/tizen-installer
curl -L -o ~/tizen-installer/web-cli.bin \
  https://download.tizen.org/sdk/Installer/tizen-studio_6.1/web-cli_Tizen_Studio_6.1_ubuntu-64.bin
chmod +x ~/tizen-installer/web-cli.bin
~/tizen-installer/web-cli.bin --accept-license ~/tizen-studio

# Extensions Samsung TV (certificats Samsung)
~/tizen-studio/package-manager/package-manager-cli.bin install --accept-license \
  TV-SAMSUNG-Public cert-add-on
```

### 2. TV en mode développeur (une fois)

1. Sur la TV : **Apps**, puis tapez `1 2 3 4 5` avec la télécommande.
2. Activez **Developer mode**, saisissez l'IP du PC, puis **redémarrez la TV** (débranchez-la 30 s).
3. Copiez `.env.example` en `.env` et indiquez l'IP de la TV (`TV_IP=…`).

### 3. Certificat, build et installation

```bash
git clone https://github.com/MrDDream/FreeTV_Tizen.git && cd FreeTV_Tizen
npm install
npm run cert          # certificat auteur Tizen + profil « freetv » (mot de passe rangé dans .env)
npm run all           # téléchargement du site + build + paquet → dist/FreeTV.wgt et dist/FreeTV-Diagnostic.wgt
npm run install-tv && npm run launch
```

L'application **Free TV (perso)** apparaît ensuite dans les applications de la TV.

**Si la TV refuse l'installation** (erreur de signature ou de privilège), il faut un certificat
**Samsung** lié à la TV :
1. lancez `~/tizen-studio/tools/certificate-manager/certificate-manager` ;
2. créez un profil *Samsung* (TV, compte Samsung, DUID de la TV détecté via sdb) nommé `freetv`,
   ou changez `TIZEN_CERT_PROFILE` dans `.env` ;
3. relancez `npm run package` puis l'installation.

### 4. Diagnostic (en cas de problème)

L'app **FreeTV Diagnostic** (`npm run install-diag && npm run launch-diag`, ou le `.wgt` de la
release) vérifie sur la TV les DRM (PlayReady / Widevine), MSE et les codecs, l'accès à l'API
depuis une app empaquetée, et la navigation. Prenez l'écran en photo si le résumé est rouge.

## Connexion (Free Mobile, Freebox ou compte Free TV)

« Se connecter » → « Je suis abonné Free » → « Mes identifiants Free Mobile ». La TV affiche un
**code à 5 caractères et un QR code**. Sur le téléphone, scannez le QR code (ou ouvrez
<https://pairing.oqee.net/> et tapez le code), choisissez votre offre et connectez-vous : la TV
se connecte toute seule.

> Sur un réseau Freebox **sans** option TV, le site affiche d'abord « no_tv_option » :
> choisissez « Se déconnecter » puis « Se connecter ».

## Comment ça marche

`npm run all` télécharge le site officiel, le recompile pour Chromium 47 et l'emballe dans une
app Tizen (`.wgt`) avec ces ajouts :

| Ajout | Fichier | Pourquoi |
|---|---|---|
| Transpilation ES5 + polyfills (core-js, fetch annulable, ResizeObserver…) | `scripts/build.mjs`, `app/boot/` | Chromium 47 ne connaît ni `async`, ni `??`, ni les modules ES |
| Immer 9 avec plugin ES5 | `app/boot/index.js` | pas de `Proxy` natif avant Chrome 49 |
| Variables CSS résolues à la compilation | `scripts/css-vars.mjs` | pas de `var(--x)` avant Chrome 49 |
| Grilles, `gap`, couleurs `#rrggbbaa`, propriétés logiques… converties | `scripts/css-legacy.mjs` | inconnus de Chromium 47 |
| Polyfill `aspect-ratio` | `app/boot/aspect.js` | table générée au build par `css-legacy.mjs` |
| Correctifs ciblés du site (barre de lecture, saison affichée, chiffrement, pages allégées…) | `scripts/build.mjs` | un `patch()` commenté par correctif, qui échoue si le site change |
| Zoom, zapping, préférence HEVC, démarrage sur les chaînes | `app/boot/tv.js` | confort TV et qualité 1080p |
| Navigation à la télécommande | `app/boot/nav.js` | le site est pensé pour la souris |
| Connexion par code d'appairage + QR code | `app/boot/pairing.js` | la connexion du site sortirait de l'app |
| Console de debug à l'écran | `app/boot/debug.js` | pas d'outils de développement sur la TV |

Le code de Free n'est **jamais versionné** : `vendor/` et `build/` sont ignorés par git.

### Qualité vidéo

Le direct (DASH, Widevine) propose 216p à 720p en H.264, et la **1080p uniquement en HEVC**. Les
navigateurs de PC ne décodent pas le HEVC et leur Widevine est logiciel, d'où leur limite à 720p.
La TV, elle, a un Widevine matériel et décode le HEVC : l'app demande au lecteur de le
**préférer**, et la lecture monte en 1080p si le débit le permet. Pour revenir au choix par défaut
(H.264, 720p max) : `localStorage.setItem('ftv-hevc', '0')` dans l'inspecteur.

Pièges de Chromium 47 corrigés :
- le site appelait `console.assert` sans `this` (« Illegal invocation »), ce qui faisait échouer
  le test Widevine et basculer la lecture sur HLS/FairPlay ;
- la vidéo restait à sa taille native (1280×720) au lieu de remplir l'écran ;
- le Widevine de 2017 ne gère pas le chiffrement « cbcs » : l'app n'annonce que « cenc », sinon
  certains Replay tournent dans le vide (ils plafonnent alors à la qualité fournie en cenc) ;
- la barre de lecture était positionnée en `clamp()`, inconnu de Chromium 47 (curseur figé).

### Performances

Mesures au profileur CPU de la TV :
- core-js remplaçait `concat`, `filter`, `map`, `slice` et `splice` par des versions lentes
  (~10 % du temps CPU) : les versions natives sont restaurées (`app/boot/natives.js`) ;
- le site crée un IntersectionObserver par tuile : une seule surveillance partagée ;
- le polyfill `aspect-ratio` mesure tout puis écrit tout, au lieu d'une mise en page par tuile ;
- Sentry (remontée d'erreurs) enveloppait chaque `setTimeout` : désactivé.

Résultat : temps libre du processeur au chargement de Free Ciné de 15 % → 45 %, de Chaînes de
46 % → 67 % ; un déplacement coûte ~50 ms sur Chaînes et ~85 ms sur Free Ciné.

## Debug

- Touche **ROUGE** sur la TV : console intégrée.
- **Journaux sur le PC** : avec `DEV_LOG_URL=http://<IP du PC>:8765/log` dans `.env` (puis
  rebuild), l'app et le diagnostic envoient leurs journaux au PC. `npm run logs` les affiche et
  les ajoute à `logs/tv.log`.
- `npm run debug` relance l'app en mode debug et ouvre l'inspecteur web sur `localhost:9222`
  (`Runtime.evaluate` et `Profiler` fonctionnent, pas la capture d'écran). Sur Tizen 3.0, la
  commande se bloque parfois : redémarrer la TV la débloque.
  `window.__FTV_NAV__` (candidats, sélection courante, mémoire de Retour) aide à tester la navigation.

## Mise à jour du site

Free met régulièrement tv.free.fr à jour : `npm run all` récupère la dernière version. Si un
correctif ciblé ne s'applique plus, le build échoue explicitement (« Correctif … introuvable »)
plutôt que de produire une app cassée.

## Mentions

Free, Free TV et OQEE sont des marques de Free ; Samsung et Tizen, de leurs propriétaires
respectifs. Ce dépôt ne contient aucun code, logo ni contenu de Free : seulement les outils qui
adaptent le site officiel à une TV de 2017, pour un usage personnel avec un accès Free TV valide.
