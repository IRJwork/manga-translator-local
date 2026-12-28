# Contribuer

Merci de ton intérêt ! Ce document explique comment travailler sur le code. Le projet est publié sous licence MIT ; en proposant une contribution, tu acceptes qu'elle soit distribuée sous cette même licence.

## Mise en route

```bash
npm install
npm run build        # dist/chrome et dist/firefox
npm test
```

Charge ensuite `dist/firefox` (`about:debugging`) ou `dist/chrome` (`chrome://extensions`, mode développeur). **Après chaque modification des sources, relance `npm run build` et recharge l'extension** : le navigateur lit `dist/`, pas `src/`.

Pour travailler **hors ligne**, télécharge les modèles une fois (`npm run models:fetch`) puis construis avec `npm run build -- --with-models`. Ces paquets ne doivent jamais être publiés (le contrôle le refuse sans `--with-models`).

## Principes du code

- **Pas de bundler.** Les scripts sont des scripts classiques qui exposent des objets globaux (`MTLPACKS`, `MTL_PADDLE`, etc.), chargés dans l'ordre par les pages HTML et par `background.scripts` (Firefox). Le paquet garde une arborescence organisée (`src/background`, `src/content`, `src/offscreen`, `src/popup`, `src/options`, `src/readers`, `src/models`, `src/shared`, `lib/`, `assets/`) : un fichier déplacé doit être mis à jour dans `tools/layout.mjs` ainsi que dans les chemins relatifs des pages HTML, des manifestes et des appels `chrome.runtime.getURL()`.
- **Chaque texte visible existe en français et en anglais** (`src/_locales` pour le manifeste, `i18n.js` pour les interfaces, et les tables `EN` de `config.js` pour les options).
- **Interface fluide** : le moteur peut être occupé à calculer. Les interfaces ne doivent pas l'interroger en boucle serrée ; voir « Modèles à la demande » dans `ARCHITECTURE.md`.
- **Sécurité** : pas de code téléchargé, tout fichier téléchargé est vérifié (taille + SHA-256), seules les adresses `https` sont acceptées pour les téléchargements (le serveur de traduction configuré par l'utilisateur, sur `localhost` ou le réseau local, peut être en `http` ou `https`).
- **Firefox Android et serveur LAN** : même paquet Firefox (`gecko_android` 142+) ; le popup ne doit pas compter sur l'API `commands` (absente sur Android). Toute demande de permission d'hôte (`permissions.request`) doit être appelée de façon **synchrone dans le gestionnaire de clic** (exigence Firefox) ; l'adresse du serveur de traduction est validée par `MTL.serverInfo` (`src/shared/config.js`) et toute adresse hors `localhost` / `127.0.0.1` passe par la permission d'hôte optionnelle.
- **Hors ligne d'abord** : aucune ressource distante n'est chargée sans action de l'utilisateur ; les modèles restent des données téléchargées à la demande. Les polices de lettrage sont embarquées (WOFF2 dans `src/content/fonts.js`) : aucun CDN n'est appelé à l'exécution.

## Tests

Les tests unitaires sont dans `tools/*.test.cjs` et `tools/tools.test.mjs` ; `npm test` les exécute tous avec `node --test`. Pour vérifier aussi un paquet construit :

```bash
npm run check
```

Après une modification du moteur ou des lecteurs, ajoute ou adapte un test ciblé dans `tools/` (par exemple `tools/auto-hybrid.test.cjs`, `tools/prompt-boost.test.cjs`, `tools/fonts.test.cjs`, `tools/server-lan.test.cjs` pour le serveur LAN, les règles DNR et Firefox Android).

La CI GitHub Actions (`.github/workflows/ci.yml`) rejoue `npm test`, la construction et `node tools/check.mjs all` sur chaque push et pull request. Les releases GitHub sont publiées automatiquement par `.github/workflows/release.yml` quand une nouvelle version est poussée sur `main`/`master` (ou via un tag `vX.Y.Z`).

## Ajouter une langue à un lecteur

1. `src/shared/ocr-langs.js` : libellé (`LABELS`), liste du lecteur (`READER_LANGS`) et, pour PaddleOCR, groupe de modèle (`PADDLE_GROUP`) ou lecture par Tesseract (`VIA_TESSERACT`). Mets à jour `AUTO_CHAIN` si le mode Auto doit desservir cette langue.
2. **Vérifie que le modèle sait écrire la langue** : compare ses caractères au dictionnaire du modèle (c'est ce qui a montré que PaddleOCR ne peut pas écrire la plupart des lettres vietnamiennes).
3. Si un nouveau fichier est nécessaire : lot dans `PACKS` et `neededPacks` (`src/shared/ocr-models.js`), entrée dans `SOURCES` de `tools/make-manifest.mjs`, puis `npm run models:manifest -- --only <préfixe>`.
4. Liste des langues dans `src/shared/config.js` (réglage `ocrLang`) et ses traductions ; textes d'aide du popup.
5. Test dans `tools/` (cohérence de la table des langues, lots demandés).

## Ajouter un lecteur de texte

Implémente le contrat `readAll(bitmap, regions, options) -> Promise<{ texts, failures, scores, failed }>` (voir `ARCHITECTURE.md`) : `texts[i]` est le texte lu, `scores[i]` sa confiance de 0 à 100, `failed[i]` indique une erreur de lecture et `failures` en est le total. `src/engine/readers.js` normalise les résultats qui ne fournissent pas `scores`/`failed`. Branche le lecteur dans `src/engine/readers.js`, déclare ses langues dans `src/shared/ocr-langs.js`, ses modèles dans `src/shared/ocr-models.js`, puis ajoute-le au choix du popup et des options. Pour qu'il participe au mode Auto, ajoute-le dans `AUTO_CHAIN` ; pour le mode Hybride, il est utilisé à travers la chaîne Auto.

## Ajouter une police de lettrage

Les polices embarquées sont **libres** (SIL OFL 1.1 ou Apache-2.0) et chargées hors ligne via l'API `FontFace` à partir de `src/content/fonts.js`. N'ajoute jamais une police dont la licence interdit la redistribution dans un projet MIT (par exemple Anime Ace BB de Blambot ou CC Wild Words de Comicraft) : choisis un équivalent libre.

1. Ajoute l'entrée dans `FONTS` de `tools/make-fonts-data.mjs` (identifiant, dossier `vendor/fonts/<slug>/`, dépôt `google/fonts`, familles CSS et sous-ensembles utiles), puis lance `npm run fonts:data` : les WOFF2 et `OFL.txt` sont téléchargés dans `vendor/fonts/<slug>/` et `src/content/fonts.js` est régénéré. Commite les deux.
2. Déclare l'identifiant dans `FONT_KEYS` (`src/shared/config.js`), la pile CSS dans `FONTS` (`src/content/content.js`) avec la famille `MTL …` en tête, l'option dans `src/ui/popup/popup.html` et sa traduction dans `PAIRS` (`src/shared/i18n.js`).
3. Ajoute la licence copiée dans `VENDOR` (`tools/layout.mjs`, cible `lib/fonts/OFL-<slug>.txt`) et mets à jour `vendor/VERSIONS.md`, `vendor/README.md` et `THIRD_PARTY_NOTICES.md`.
4. Ajoute l'identifiant à `BUNDLED` dans `tools/fonts.test.cjs`, puis vérifie avec `npm test` et `npm run build`.

## Captures de démonstration

Les captures avant / après affichées par [DEMO.md](DEMO.md) et les README vivent dans `docs/imgs/` avec des noms imposés (voir [docs/imgs/README.md](docs/imgs/README.md)). Utilise des pages libres de droits ou tes propres captures, sans information personnelle. Les images restent hors des paquets : `tools/layout.mjs` ne joint que `docs/imgs/README.md`, `DEMO.md` et `MATERIEL.md`.

## Avant d'ouvrir une demande de fusion

`npm test` et `npm run build` doivent passer, et il faut avoir testé le paquet construit dans au moins un navigateur. Décris ce que tu as testé dans la demande.
