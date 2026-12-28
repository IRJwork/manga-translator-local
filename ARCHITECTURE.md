# Architecture

## Les contextes d'exécution

```
                    +---------------------------------+   messages    +----------------------------------+
   page de lecture  | content.js                      | <-----------> | arrière-plan                     |
   (images, bulles) | (script de contenu)             |               | Chrome : service worker          |
                    +---------------------------------+               | Firefox : page d'événements      |
                                                                        +----------------------------------+
                                                                                 | crée / réveille
   +----------------+   +----------------+                                  +----------------------------------+
   | popup          |   | options        | ---- messages -----------------> | moteur                           |
   | (choix,        |   | (réglages,     |                                  | Chrome : document offscreen      |
   |  modèles)      |   |  modèles)      |                                  | Firefox : dans la page           |
   +----------------+   +----------------+                                  | d'arrière-plan                   |
                                                                           +----------------------------------+
```

| Contexte          | Sources                                             | Rôle                                                                                                                                                 |
| ----------------- | --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Script de contenu | `src/content/`                                      | repère les images de lecture, demande la traduction, dessine les bulles traduites, bouton original / traduction                                      |
| Arrière-plan      | `src/background/chrome/`, `src/background/firefox/` | permissions, badge de l'icône, règles réseau (Referer / Origin), cycle de vie du moteur, reprise des téléchargements après une demande de permission |
| Moteur            | `src/engine/`                                       | détecteur de bulles (ONNX), lecteurs de texte, appels au serveur de traduction (local ou réseau local), cache                                        |
| Popup et options  | `src/ui/`                                           | choix du lecteur et de la langue, réglages, téléchargement et suppression des modèles                                                                |
| Partagé           | `src/shared/`                                       | réglages (`config.js`), traduction de l'interface (`i18n.js`), gestionnaires de modèles, empreintes, table des langues, contrôle de version (`update.js`)  |

Différences entre navigateurs :

|                      | Chrome / Chromium                       | Firefox                                                                                                         |
| -------------------- | --------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Arrière-plan         | service worker (peut s'endormir)        | page d'événements                                                                                               |
| Moteur               | document *offscreen* (`offscreen.html`) | scripts listés dans `background.scripts` du manifeste ; maintien en éveil pendant le travail (`firefox-env.js`) |
| Stockage des modèles | OPFS, repli IndexedDB                   | OPFS si le navigateur sait écrire en flux, sinon IndexedDB                                                      |

## Parcours d'une page

1. **Lecture de l'image.** Le script de contenu récupère l'image : directement depuis la page quand c'est possible (images `blob:`), sinon par le moteur. La lecture d'images protégées est limitée (images seulement, sans cookies, un seul onglet, hôtes publics ; le Referer est recalculé ; taille plafonnée).
2. **Détection des bulles** (`src/engine/offscreen.js`, `src/shared/model.js`). Un modèle ONNX détecte bulles et textes libres ; la géométrie est ensuite affinée (contours, lignes fusionnées, boîtes d'affichage, couleur du fond échantillonnée).
3. **Lecture du texte.** Le mode choisi dans les réglages est appliqué par `src/engine/readers.js` et `src/engine/offscreen.js` (voir ci-dessous) : Vision, Auto, Hybride, Tesseract, PaddleOCR ou manga-ocr.
4. **Traduction.** Les textes de la page sont envoyés au serveur de traduction configuré (LM Studio ou Ollama, sur cet ordinateur ou sur le réseau local) par groupes de bulles (`chunk`, 12 par défaut), avec le glossaire et les consignes du lecteur, les dernières répliques déjà traduites (`contextLines`, 6 par défaut, 0 pour désactiver) et, si le renforcement du prompt est actif (`promptBoost`, actif par défaut), des consignes renforcées et un contexte borné dans la même requête. Aucun appel de traduction supplémentaire n'est fait. Chaque nouveau chapitre remet l'historique à zéro.
5. **Affichage.** Le moteur renvoie les zones et les textes ; le script de contenu dessine, avec une taille de police ajustée.
6. **Cache.** Les résultats sont mémorisés (mémoire, puis disque selon le réglage). La clé inclut une empreinte des réglages qui changent le résultat (lecteur, langue, modèle, `promptBoost`, contexte, glossaire…), donc un changement de réglage retraduit. Une page avec des échecs de lecture ou un résultat incomplet n'est pas mémorisée.

## Les lecteurs de texte

Contrat commun : `readAll(bitmap, regions, options) -> Promise<{ texts, failures, scores, failed }>`.

- `texts[i]` : texte de la région `i` (`''` si rien de fiable n'est lu).
- `scores[i]` : confiance de lecture en pourcentage (0 à 100).
- `failed[i]` : vrai si la lecture de la région `i` a échoué.
- `failures` : nombre de régions en échec (une page avec des échecs n'est pas mémorisée).

`src/engine/readers.js` normalise les résultats des lecteurs plus anciens qui ne fournissent pas `scores`/`failed` (score 100 si un texte est rendu, 0 sinon).

| Fichier / mode  | Lecteur              | Particularités                                                                                                                                                                                                                                                           |
| --------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `ocr-local.js`  | Tesseract.js         | un worker par modèle (`eng`, `vie`, `jpn`, `jpn_vert`, `kor`) ; le japonais choisit horizontal / vertical d'après la forme de la zone (la confiance de Tesseract ne permet pas de choisir) ; moteur inclus, données de langue téléchargées                                        |
| `paddle-ocr.js` | PaddleOCR (PP-OCRv5) | détection des lignes (DB) puis lecture (CTC) avec ONNX Runtime ; groupes de modèles latin, slave de l'Est, chinois-japonais, coréen ; le vietnamien et le japonais vertical sont confiés à Tesseract                                                                        |
| `manga-ocr.js`  | manga-ocr            | lit la bulle entière en une passe : encodeur d'image puis décodeur de texte, génération gloutonne avec interdiction des répétitions de trois jetons                                                                                                                       |
| `auto`          | `readers.js`         | choisit le meilleur lecteur local disponible pour la langue d'après les packs installés/embarqués, essaie les candidats dans l'ordre et se replie sur le suivant en cas d'échec total (une annulation ne déclenche pas de repli). Cache de disponibilité de 10 s, invalidé au reset et après un téléchargement/suppression de packs |
| `hybrid`        | `offscreen.js`       | lit d'abord avec l'OCR local Auto, puis fait relire par `readVision` (même mécanique que Vision, par planches puis bulle par bulle) les bulles vides, en échec ou dont le score local est inférieur à 70 (`HYBRID_MIN_SCORE`). Un texte local est conservé si Vision ne rend rien ; si l'OCR local est indisponible ou échoue, toutes les bulles passent par Vision |

Chaînes Auto (`src/shared/ocr-langs.js`, `autoChain`) :

| Langue                                            | Chaîne                                     |
| ------------------------------------------------- | ------------------------------------------ |
| japonais (`jpn`)                                  | `mangaocr -> paddle -> ocr`                |
| coréen (`kor`)                                    | `paddle -> ocr`                            |
| chinois (`zho`), russe (`rus`)                    | `paddle`                                   |
| vietnamien (`vie`)                                | `ocr`                                      |
| langues latines (`eng`, `fra`, `spa`, `por`, `ita`, `ind`, `tur`) | `paddle -> ocr`              |

`src/shared/ocr-langs.js` est la table des langues : libellés, langues gérées par chaque lecteur, groupe de modèle PaddleOCR, langues confiées à Tesseract. `src/shared/ocr-models.js` (`neededPacks`) en déduit les lots nécessaires, y compris pour Auto et Hybride.

**Ajouter une langue ou un lecteur :** voir `CONTRIBUTING.md`.

## Renforcement du prompt

Dans `src/engine/offscreen.js` (`translateChunk`, `promptContext`) :

- `promptBoost` (actif par défaut, désactivable dans les options avancées) ajoute des règles de cohérence, de correction des erreurs d'OCR évidentes et de concision au prompt système, dans **le même appel** que la traduction.
- Le contexte `previous` est borné à 1600 caractères JSON, chaque texte/traduction étant tronqué à 320 caractères, en gardant les répliques les plus récentes.
- Désactivé, le prompt et le contexte d'origine sont utilisés sans plafond supplémentaire.
- `promptBoost` entre dans l'empreinte du cache : changer le réglage relance la traduction.

## Modèles à la demande

- `data/ocr-models.manifest.json` liste chaque fichier : adresse **figée sur un commit**, taille, SHA-256. Il est généré par `tools/make-manifest.mjs`, qui télécharge lui-même les fichiers pour calculer les empreintes.
- `src/shared/ocr-models.js` (`MTLPACKS`) regroupe les fichiers en lots (détecteur Paddle, groupes de reconnaissance PaddleOCR, manga-ocr, données de langue Tesseract) ; téléchargement, vérification, stockage et suppression. Le détecteur de bulles a son propre gestionnaire (`src/shared/model.js`).
- **Vérification** : l'empreinte est calculée au fil du téléchargement (`sha256.js`), sans relire le fichier entier en mémoire ; la taille est contrôlée, et tout fichier qui ne correspond pas est refusé et supprimé.
- **Seules des données se téléchargent.** Le code (ONNX Runtime, Tesseract.js) reste dans le paquet.
- **Données de langue de Tesseract** : Tesseract.js 5.1.1 lit son cache IndexedDB (`keyval-store` / `keyval`, clé `mtl/<langue>.traineddata`) avant le réseau ; le gestionnaire y dépose les données vérifiées. Ce détail interne dépend de la version : c'est pourquoi elle est épinglée (`vendor/README.md`).
- **Messages** entre interfaces et moteur : `PACK_STATE`, `PACK_DOWNLOAD`, `PACK_CANCEL`, `PACK_RESET` (modèles), `MODEL_STATUS`, `MODEL_DOWNLOAD` (détecteur), `ENSURE_OFFSCREEN`, `OFFSCREEN_TRANSLATE`, `OFFSCREEN_CANCEL`, `OFFSCREEN_CANCEL_CLIENT`, `PURGE_CACHE`.
- **Pour que l'interface reste fluide** pendant que le moteur calcule : un seul contrôle à la fois, résultats gardés en mémoire, un doute de lecture du stockage n'est jamais pris pour « absent », et la relecture est déclenchée par un compteur de téléchargements terminés.

## Contrôle de version

- `src/shared/update.js` (`MTLUPDATE`) interroge `https://api.github.com/repos/<owner>/<repo>/releases/latest` (GET public, CORS, sans permission d'hôte, délai de 8 s) et compare le tag de la release à la version du manifeste (`compareVersions`, pré-versions SemVer gérées). Le résultat est mis en cache 24 h dans `chrome.storage.local` (`updateCheck`), complété par `check({ force: true })` pour le bouton « Vérifier les mises à jour ». En cas d'échec automatique, un cache existant est conservé ; `updateDismissed` retient le « Plus tard » pour une version.
- Le dépôt (`owner/repo`) est le placeholder `OWNER/REPO` dans les sources. `tools/build.mjs` l'injecte dans la copie du paquet (`dist/<cible>/src/shared/update.js`) via `tools/repo.mjs`, par ordre de priorité : `MTL_GITHUB_REPO`, `GITHUB_REPOSITORY` (GitHub Actions), puis `repository` / `homepage` de `package.json`. Sans dépôt valide, le contrôle est désactivé (`status: 'unconfigured'`).
- Les URL renvoyées par l'API ne sont reprises que si elles commencent par `https://github.com/<owner>/<repo>/` ; l'archive choisie suit le navigateur (`Firefox/` dans l'agent utilisateur, sinon Chrome). Rien n'est téléchargé ni installé automatiquement : le bouton ouvre l'archive ou la page de la release dans un nouvel onglet.
- UI : bandeau `#updateBanner` du popup (affiché sauf « Plus tard » pour cette version), pied de page `#checkUpdate` et `#verTxt`, section « Mises à jour » `#updSection` des options.

## Firefox pour Android et serveur de traduction sur le réseau local

- **Android** : même paquet Firefox (`manifests/firefox.json`), avec `browser_specific_settings.gecko_android.strict_min_version: "142.0"` ; `gecko.strict_min_version` reste à `140.0` et `data_collection_permissions.required` vaut `["none"]`. L'API `commands` n'existe pas sur Firefox Android : la clé `toggle-original` reste déclarée pour le bureau, le popup ajoute la classe `android` sur `<html>` (UA Android ou `runtime.getPlatformInfo().os === 'android'`) pour masquer `.kbd-hint`, et le titre de `#peekBtn` dans `content.js` omet `Alt+O`. `popup.html` déclare un viewport et une largeur adaptée aux écrans tactiles. Le paquet `.zip` non signé ne s'installe pas durablement sur Android : la distribution passe par addons.mozilla.org.
- **Adresse du serveur** : `MTL.serverInfo(raw)` (`src/shared/config.js`) valide une adresse `http://` ou `https://` complète et renvoie `{ ok, base, origin, hostname, pattern, covered, needsPermission }` (ou `{ ok: false, error }`). Les adresses IPv6 entre crochets sont refusées (les motifs de permission ne les acceptent pas). `localhost` et `127.0.0.1` sont déjà couverts par `host_permissions` ; toute autre origine (réseau local, `*.local`, autre hôte) demande une permission d'hôte optionnelle `${protocol}//${hostname}/*` — le motif ignore le port et `optional_host_permissions` déclare `<all_urls>`.
- **Popup** : avant de lister les modèles ou de traduire, le popup vérifie `permissions.contains({ origins: [pattern] })` ; sinon il affiche la bannière `#serverBanner` avec le bouton `#serverAllow`. Le clic sur **Autoriser ce serveur** appelle `permissions.request({ origins: [info.pattern] })` **synchroniquement dans le gestionnaire de clic** (exigence Firefox : aucune attente avant la demande), puis enregistre `baseUrl`, envoie `MTL_LOCAL_RULE` et recharge les modèles. `Démarrer` demande `<all_urls>` et, si `needsPermission`, le motif du serveur, puis vérifie l'accord après la réponse. `permissions.onRemoved` relance l'état des modèles. Après import de réglages dans les options, un serveur LAN non autorisé donne un simple message invitant à l'autoriser dans le popup (pas de demande de permission hors geste utilisateur).
- **Règles DNR** (`src/background/chrome/background.js`, `src/background/firefox/background-firefox.js`) : `MTL_LOCAL_RULE` (avec `baseUrl`) et `ENSURE_OFFSCREEN` recalculent les règles. L'hôte du serveur est retiré des requêtes `Origin` (règle id 3) seulement s'il est local ou si sa permission est accordée ; il est ajouté à `excludedRequestDomains` de la règle `Referer` (id 1) pour que le Referer de la page ne parte jamais vers le serveur ; `localhost` et `127.0.0.1` restent toujours présents. `github.com` et `api.github.com` sont aussi exclus du Referer.
- **Moteur** : `src/engine/offscreen.js` appelle `${settings.baseUrl}/v1/chat/completions` ; changer `baseUrl` dans le popup normalise l'adresse (slash final retiré) et met à jour les règles.

## Polices de lettrage

- **Clés partagées** : `FONT_KEYS` et `isFont` (`src/shared/config.js`) listent `comic`, `balsamiq`, `relief`, `hand`, `shantell`, `bangers`, `sans`, `serif`. Le sélecteur `fontFamily` du popup, `validImport` (`src/ui/options/options.js`) et le script de contenu s'y alignent ; `comic`, `sans` et `serif` restent compatibles avec les anciens réglages.
- **Piles CSS** : `FONTS` (`src/content/content.js`) associe chaque clé à une pile `font-family` commençant par la famille embarquée `MTL …`, puis la police système équivalente et un repli `sans-serif`.
- **Chargement hors ligne** : `src/content/fonts.js` (`MTL_FONT_DATA`) contient les WOFF2 encodés en base64 (générés par `tools/make-fonts-data.mjs` depuis `vendor/fonts/`). `loadFont` décode les octets et enregistre chaque sous-ensemble avec `new FontFace(famille, octets, { weight: '700', unicodeRange })`, puis `document.fonts.add` / `face.load()`. Aucune requête réseau, aucune `web_accessible_resources` et aucune dépendance à la CSP `font-src` de la page : c'est pourquoi les polices ne sont pas chargées par `@font-face { src: url(...) }`.
- **Mise en page** : `applyFont` met à jour la variable `--mtl-font` et la promesse `fontReady` ; une page attend `fontReady` (plafonnée à 1,5 s) avant `render`, pour mesurer les bulles avec la police réellement chargée. Un échec de chargement laisse les replis système.
- **Injection** : `src/content/fonts.js` est injecté juste avant `src/content/content.js` par le popup et les scripts d'arrière-plan Chrome et Firefox.
- **Licences** : les six polices sont sous SIL OFL 1.1 ; `vendor/fonts/<slug>/OFL.txt` est copié dans `lib/fonts/OFL-<slug>.txt` (`tools/layout.mjs`). Anime Ace BB et CC Wild Words ne sont pas embarquées (redistribution incompatible avec la licence MIT du projet).

## Construction

Les paquets construits utilisent une arborescence organisée : `manifest.json`, `_locales/`, `icons/`, `lib/onnxruntime-web/`, `lib/tesseract/`, `lib/fonts/` (licences OFL), `assets/ocr-models.manifest.json`, `src/{background,content,offscreen,popup,options,readers,models,shared}/`, et la documentation à la racine. `tools/layout.mjs` dit d'où vient chaque fichier. `tools/build.mjs` copie les sources et la documentation, applique le manifeste du navigateur, copie `vendor/`, remplace dans la copie de `src/shared/update.js` le placeholder `OWNER/REPO` par le dépôt GitHub résolu (`tools/repo.mjs`, voir « Contrôle de version »), puis `tools/check.mjs` vérifie : références du manifeste et des pages HTML, syntaxe des scripts, traductions, aucun modèle embarqué. `--with-models` ajoute `dev-models/` dans `assets/models/` pour travailler hors ligne.

La documentation jointe (`DOCS` dans `tools/layout.mjs`) comprend les deux README, la licence, le changelog, les guides, `DEMO.md` (galerie avant / après), `MATERIEL.md` (matériel et configuration) et `docs/imgs/README.md`. Les captures `docs/imgs/*.png` restent réservées à la documentation du dépôt : elles ne sont pas copiées dans `dist/` ni dans les archives et ne doivent contenir aucune information personnelle. Voir [DEMO.md](DEMO.md), [MATERIEL.md](MATERIEL.md) et [docs/imgs/README.md](docs/imgs/README.md).

Tests : `npm test` (`node --test` sur les fichiers `tools/*.test.*`). Licence du projet : MIT (voir `LICENSE`), composants tiers dans `THIRD_PARTY_NOTICES.md`.
