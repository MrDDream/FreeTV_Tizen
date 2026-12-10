# FreeTV_Tizen

App Tizen (.wgt) pour TV Samsung 2017 (Tizen 3.0, Chromium 47) qui embarque le site tv.free.fr recompilé en ES5 (Babel + polyfills, `app/boot/`), avec navigation télécommande et connexion par appairage. Build : `npm run all` (voir README.md). Le code de Free (`vendor/`, `build/`) n'est jamais commité ; les correctifs du bundle sont dans `scripts/build.mjs` et doivent échouer explicitement si le site change.

## Règles

- Réponds et commente en français
- Ne commite jamais de secrets : ils vont dans .env
