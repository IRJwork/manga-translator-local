<p align="center">
  <img src="https://img.shields.io/badge/Version-1.0.0-2563eb?style=for-the-badge" alt="Version 1.0.0" />
  <img src="https://img.shields.io/badge/Licence-MIT-2ea44f?style=for-the-badge" alt="Licence MIT" />
  <img src="https://img.shields.io/badge/Statut-Non%20publi%C3%A9e-orange?style=for-the-badge" alt="Statut : non publiée" />
  <img src="https://img.shields.io/badge/Local-100%25%20local-059669?style=for-the-badge" alt="Local : 100 % local" />
  <img src="https://img.shields.io/badge/T%C3%A9l%C3%A9m%C3%A9trie-Aucune-0d9488?style=for-the-badge" alt="Télémétrie : aucune" />
</p>

<h1 align="center">Manga Translator Local</h1>

<p align="center">
  Extension de navigateur qui traduit les mangas, manhwas et webtoons <strong>directement dans la page</strong>,<br/>
  avec une IA qui tourne <strong>sur ton ordinateur ou sur ton réseau local</strong>
  (<a href="https://lmstudio.ai/">LM Studio</a> ou <a href="https://ollama.com/">Ollama</a>).<br/>
  Pas de compte, pas de télémétrie, pas de service dans le cloud.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Manifest-V3-4285f4?style=for-the-badge" alt="Manifest V3" />
  <img src="https://img.shields.io/badge/Chrome%2FChromium-116%2B-2563eb?style=for-the-badge" alt="Chrome / Chromium 116+" />
  <img src="https://img.shields.io/badge/Firefox-140%2B-ff7139?style=for-the-badge" alt="Firefox 140+" />
  <img src="https://img.shields.io/badge/Firefox%20Android-142%2B%20%28AMO%29-ff7139?style=for-the-badge" alt="Firefox pour Android 142+ (via AMO)" />
  <img src="https://img.shields.io/badge/Langage-JavaScript-ca8a04?style=for-the-badge" alt="Langage JavaScript" />
  <img src="https://img.shields.io/badge/Node.js-18%2B%20%28build%29-339933?style=for-the-badge" alt="Node.js 18+ pour le build" />
  <img src="https://img.shields.io/badge/Interface-FR%20%2F%20EN-475569?style=for-the-badge" alt="Interface en français et en anglais" />
</p>

<p align="center">
  <img src="https://img.shields.io/badge/D%C3%A9tection-ONNX%20Runtime%20Web-005ced?style=for-the-badge" alt="Détection par ONNX Runtime Web" />
  <img src="https://img.shields.io/badge/OCR-Tesseract.js%20%C2%B7%20PaddleOCR%20%C2%B7%20manga--ocr-0ea5e9?style=for-the-badge" alt="OCR : Tesseract.js, PaddleOCR et manga-ocr" />
  <img src="https://img.shields.io/badge/Traduction-LM%20Studio%20%2F%20Ollama-7c3aed?style=for-the-badge" alt="Traduction avec LM Studio ou Ollama" />
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Formats-Manga%20%C2%B7%20Manhwa%20%C2%B7%20Webtoon-8b5cf6?style=for-the-badge" alt="Manga, manhwa et webtoon" />
  <img src="https://img.shields.io/badge/Polices-6%20libres%20%28OFL%201.1%29-9333ea?style=for-the-badge" alt="6 polices libres sous SIL OFL 1.1" />
</p>

[English version](README.md)

> Version 1.0.0 — code source disponible sous [licence MIT](LICENSE). Pas encore publiée sur les magasins.

## Aperçu

| Avant | Après |
|:-----:|:-----:|
| ![Manga avant traduction](docs/imgs/demo-webtoon-avant_eng2.png) | ![Le même manga avec les bulles traduites en français](docs/imgs/demo-webtoon-apres_fr2.png) |

*D'autres exemples avant / après (webtoon, comics), les recettes de capture et le détail des polices sont dans [DEMO.md](DEMO.md).*

## Fonctionnement

```
image de la page -> détecteur de bulles -> un extrait par bulle -> lecteur de texte -> traduction -> affichage sur la page
                    (ONNX, dans le           (texte + position)      Vision ou OCR      modèle local  (couleur du fond
                     navigateur)                                     local              (LM Studio /   échantillonnée,
                                                                                        Ollama)        police ajustée)
```

- **La détection des bulles** se fait dans le navigateur (ONNX Runtime Web). Le modèle de détection se télécharge à la demande depuis le popup.
- **La lecture du texte** propose six modes :

| Mode / lecteur | Langues                                                                                                                   | Remarques                                                                                                                                       |
| -------------- | ------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| **Vision**     | celles que le modèle lit                                                                                                  | le modèle de traduction lit les images lui-même (il doit gérer la vision)                                                                        |
| **Auto**       | les 12 langues de PaddleOCR                                                                                               | choisit le meilleur lecteur local disponible pour la langue et se rabat sur le suivant si les modèles manquent ou si un lecteur échoue             |
| **Hybride**    | les 12 langues de PaddleOCR + Vision                                                                                      | lit d'abord avec l'OCR local (comme Auto), puis fait relire par le modèle les bulles vides, en échec ou peu sûres (confiance sous 70 %) ; exige un modèle vision |
| **manga-ocr**  | japonais                                                                                                                  | texte horizontal et vertical ; le plus précis pour le manga ; environ 140 Mo                                                                     |
| **PaddleOCR**  | anglais, français, espagnol, portugais, italien, indonésien, turc, vietnamien*, russe, chinois, japonais, coréen           | rapide ; les lignes de texte sont détectées dans chaque bulle                                                                                    |
| **Tesseract**  | anglais, vietnamien, japonais, coréen                                                                                     | le plus léger ; moteur inclus, données de langue de quelques Mo                                                                                  |

\* Le modèle latin de PaddleOCR ne sait pas écrire la plupart des lettres vietnamiennes à ton : le vietnamien est lu par Tesseract.

- Chaînes **Auto** : japonais `manga-ocr -> PaddleOCR -> Tesseract` ; coréen `PaddleOCR -> Tesseract` ; chinois et russe `PaddleOCR` ; vietnamien `Tesseract` ; langues latines `PaddleOCR -> Tesseract`.
- **Hybride** utilise la chaîne Auto pour l'OCR local. Si l'OCR local est indisponible, toutes les bulles passent par Vision. Si Vision ne rend rien sur une bulle à faible confiance qui avait un texte local, le texte local est conservé.
- **La traduction** est faite par le modèle lancé dans LM Studio ou Ollama. Le prompt contient le glossaire et les consignes du lecteur, les dernières répliques déjà traduites (6 par défaut, réglable de 0 à 20) et, quand le **renforcement du prompt** est activé (par défaut), des consignes renforcées de cohérence et de correction OCR ainsi qu'un contexte borné dans la même requête — sans appel supplémentaire au modèle. Les modes OCR n'envoient que du texte ; Vision et la relecture Hybride envoient des extraits de bulles.
- Les **modèles** (détecteur et lots OCR) se **téléchargent à la demande** depuis le popup, sont vérifiés par SHA-256 et peuvent être supprimés depuis le popup ou la page d'options. Ce sont des données ; le code de l'extension est inclus dans le paquet.
- **Polices du texte traduit** : le sélecteur « Police du texte » propose, en plus des valeurs historiques Manga (Comic Neue), Sans-serif nette et Serif, cinq polices de lettrage libres (SIL OFL 1.1) embarquées hors ligne : Balsamiq Sans, Comic Relief, Patrick Hand, Shantell Sans et Bangers. Aucun CDN n'est contacté ; les WOFF2 sont intégrés à l'extension. Les polices commerciales Anime Ace BB et CC Wild Words ne sont pas redistribuées.
- **Mise à jour** : à l'ouverture du popup ou des options (au plus une fois par 24 h, résultat mis en cache), l'extension compare sa version à la dernière GitHub Release du dépôt. Si une version plus récente est publiée, un bandeau « Mise à jour disponible » propose l'archive de ton navigateur et la page de la release ; « Plus tard » masque le rappel pour cette version. Rien n'est installé automatiquement. Le popup et la page d'options ont aussi un bouton « Vérifier les mises à jour ».
- **Serveur de traduction sur le réseau local** : LM Studio ou Ollama peut tourner sur le même ordinateur (`http://localhost:1234`, `http://localhost:11434`) ou sur une autre machine du réseau local (par exemple `http://192.168.1.50:1234` ou `http://mon-pc.local:11434`). Localhost est autorisé par le manifeste ; pour toute autre adresse, l'extension demande ton accord (bouton **Autoriser ce serveur** dans le popup, et de nouveau au clic sur **Démarrer** si nécessaire) et ne contacte le serveur qu'une fois la permission accordée. La permission peut être retirée à tout moment dans les réglages des extensions du navigateur.
- **Firefox pour Android** : le paquet Firefox déclare la prise en charge d'Android (`gecko_android` 142+) et son popup s'adapte aux écrans tactiles. Il est distribué via addons.mozilla.org (paquet signé par Mozilla) une fois publié ; l'archive `.zip` non signée des releases est destinée à Firefox sur ordinateur. Voir [Firefox pour Android](#firefox-pour-android).

## Prérequis

- Firefox 140+ sur ordinateur, Firefox pour Android 142+ (publié sur AMO, voir ci-dessous), ou un navigateur Chromium 116+ sur ordinateur (Chrome, Edge, Brave, Opera). Chrome pour Android ne prend pas en charge les extensions.
- LM Studio ou Ollama lancé sur le même ordinateur ou sur une autre machine de ton réseau local, avec un modèle de traduction (les modes Vision et Hybride demandent en plus un modèle capable de lire les images). Si le serveur n'est pas sur localhost, l'extension demande la permission avant de le contacter.
- Node.js 18+ seulement pour construire l'extension depuis les sources.

### Firefox pour Android

Le même paquet Firefox fonctionne sur Firefox pour Android à partir de la version 142 : le manifeste déclare `gecko_android`, le popup utilise toute la largeur disponible et masque le raccourci clavier `Alt+O` (indisponible sur mobile ; le bouton **Original** fait la même chose), et la permission du serveur du réseau local est demandée quand c'est nécessaire.

- **Installation** : l'archive `.zip` des releases n'étant pas signée, Firefox pour Android ne peut pas l'installer durablement. Il faut attendre la publication de l'extension sur [addons.mozilla.org](https://addons.mozilla.org/) (Mozilla signe le paquet et le distribue sur Android) ; l'installation depuis AMO est alors la voie normale. Pour le développement, `web-ext run -t firefox-android` de Mozilla permet de charger le paquet sur un appareil connecté.
- **Usage typique** : lire sur un téléphone ou une tablette pendant que LM Studio ou Ollama tourne sur un ordinateur du même réseau Wi-Fi ; autorise l'adresse du serveur dans le popup la première fois.
- **Limites** : la détection des bulles et l'OCR local tournent dans le navigateur (WebAssembly) et peuvent être lents ou gourmands en mémoire sur un téléphone ; cette prise en charge d'Android n'a pas été évaluée ni testée sur appareil pour cette version, donc privilégie un ordinateur ou une tablette pour les pages lourdes. L'interface et la superposition sur la page sont pensées pour le tactile (le bouton **Original** doit être maintenu).

**Matériel** : aucune carte graphique n'est nécessaire pour les modes OCR (Auto, Tesseract, PaddleOCR, manga-ocr) ; un GPU est en revanche conseillé pour Vision et Hybride. La configuration réellement testée (Windows 11, i5-14450HX, 16 Go de RAM, RTX 3050 6 Go), la configuration minimale, la taille des téléchargements et les réglages utiles quand la mémoire est juste sont détaillés dans [MATERIEL.md](MATERIEL.md).

## Installation

Pas encore publiée sur les magasins. Les versions prêtes à l'emploi sont jointes aux **Releases GitHub** du dépôt : télécharge l'archive de ton navigateur, sans avoir besoin de Node.js ni des sources.

| Navigateur | Archive à télécharger (exemple pour la version 1.0.0) |
| --- | --- |
| Firefox 140+ (ordinateur) | `manga-translator-local-firefox-v1.0.0.zip` |
| Firefox pour Android 142+ | via [addons.mozilla.org](https://addons.mozilla.org/) une fois publiée (paquet signé) ; pas le `.zip` |
| Chrome, Edge, Brave, Opera (Chromium 116+, ordinateur) | `manga-translator-local-chrome-v1.0.0.zip` |

### Installer une archive de release

**Firefox** — archive non signée, chargement temporaire dans Firefox standard :

1. Télécharge `manga-translator-local-firefox-v1.0.0.zip`.
2. Ouvre `about:debugging#/runtime/this-firefox` dans la barre d'adresse.
3. Clique sur **Charger un module complémentaire temporaire…** et choisis directement le `.zip` téléchargé (ou `manifest.json` après l'avoir décompressé).
4. L'extension reste active jusqu'à la fermeture de Firefox. Pour la réinstaller au prochain démarrage, refais l'étape 2 : Firefox standard ne conserve pas une extension non signée chargée ainsi.

Pour une **installation permanente** d'une archive non signée, utilise Firefox Developer Edition, Nightly ou ESR : dans `about:config`, passe `xpinstall.signatures.required` à `false`, renomme le `.zip` en `.xpi` si le sélecteur de fichiers l'exige, puis `about:addons` → roue dentée → **Installer un module à partir d'un fichier…**. Avec Firefox standard, l'installation permanente passera par le magasin une fois l'extension publiée ; pour essayer l'extension, le chargement temporaire ci-dessus suffit.

**Firefox pour Android** — l'archive `.zip` non signée ne peut pas être installée durablement sur Android. Une fois l'extension publiée sur addons.mozilla.org, installe-la depuis ce site (paquet signé par Mozilla, mises à jour gérées par Firefox). Voir [Firefox pour Android](#firefox-pour-android).

**Chrome / Edge / Brave / Opera** — archive à décompresser :

1. Télécharge `manga-translator-local-chrome-v1.0.0.zip` et décompresse-le dans un dossier que tu conserves.
2. Ouvre `chrome://extensions` (ou `edge://extensions`, `brave://extensions`, `opera://extensions`).
3. Active le **Mode développeur**.
4. Clique sur **Charger l'extension non empaquetée** puis choisis le dossier décompressé (celui qui contient `manifest.json`).
5. L'extension reste installée tant que le dossier est en place. Pour passer à une version plus récente : retélécharge l'archive, remplace le contenu du dossier, puis clique sur **Actualiser** dans la page des extensions.

> Les archives ne sont pas encore signées par les magasins : Chrome peut afficher un avertissement pour les extensions hors magasin et les mises à jour ne sont pas automatiques. Le popup et la page d'options préviennent quand une release plus récente est publiée (bandeau « Mise à jour disponible » ou bouton « Vérifier les mises à jour ») ; pour l'installer, retélécharge l'archive et réinstalle-la comme ci-dessus. Les modèles (détecteur de bulles et lots OCR) ne sont pas dans l'archive : ils se téléchargent une seule fois depuis le popup de l'extension.

### Première utilisation

1. Épingle l'icône de l'extension dans la barre d'outils, puis ouvre son popup.
2. Télécharge le modèle de détection (**Télécharger le modèle**, obligatoire, environ 168 Mo) ainsi que les modèles des lecteurs OCR que tu utilises.
3. Lance LM Studio ou Ollama avec ton modèle de traduction (sur cet ordinateur, ou sur une autre machine de ton réseau local). Pour un serveur réseau, saisis son adresse dans **Serveur de traduction** (par exemple `http://192.168.1.50:1234`) et clique sur **Autoriser ce serveur** quand le popup le demande ; la permission est aussi demandée au clic sur **Démarrer** si nécessaire.
4. Ouvre une page de lecture, puis clique sur **Démarrer** dans le popup en autorisant l'accès au site.

### Depuis les sources

```bash
git clone <ce dépôt>
cd manga-translator-local
npm install          # seulement nécessaire pour les tests
npm run build        # construit dist/chrome et dist/firefox
```

- **Firefox** : `about:debugging` -> *Ce Firefox* -> *Charger un module complémentaire temporaire...* -> `dist/firefox/manifest.json`.
- **Chrome / Edge / Brave / Opera** : `chrome://extensions` -> *Mode développeur* -> *Charger l'extension non empaquetée* -> `dist/chrome`.
- **Contrôle de version** : le paquet connaît son dépôt GitHub via `GITHUB_REPOSITORY` (fourni automatiquement par GitHub Actions) ou, pour un build local, via le champ `repository` de `package.json` ou `MTL_GITHUB_REPO=owner/repo npm run pack`. Sans dépôt configuré, le contrôle automatique est simplement désactivé et la page d'options l'indique.

## Confidentialité

Tout tourne sur ta machine ou sur ton réseau local. L'extension contacte : le site que tu lis (pour récupérer ses images), le serveur de modèle que tu configures (par défaut sur ton ordinateur, ou sur ton réseau local une fois que tu l'as autorisé), l'API GitHub (`api.github.com`, au plus une fois par 24 h) pour savoir si une mise à jour est disponible et — seulement quand tu cliques sur *Télécharger* — Hugging Face et `raw.githubusercontent.com` pour récupérer les modèles. Détails dans [PRIVACY.md](PRIVACY.md).

## Développement

| Commande                  | Rôle                                                                                                                      |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `npm run build`           | construit `dist/chrome` et `dist/firefox` et les contrôle                                                                 |
| `npm run pack`            | idem, plus `build/*.zip` prêts pour les magasins                                                                          |
| `npm run check`           | contrôle de cohérence des paquets construits (références, syntaxe, traductions, aucun modèle embarqué)                    |
| `npm test`                | tests unitaires (`tools/*.test.*`)                                                                                        |
| `npm run models:fetch`    | télécharge les modèles OCR dans `dev-models/` pour travailler hors ligne, puis `npm run build -- --with-models`           |
| `npm run models:manifest` | régénère `data/ocr-models.manifest.json` (adresses figées, tailles, SHA-256)                                              |
| `npm run fonts:data`      | retélécharge les polices libres dans `vendor/fonts/` (WOFF2 + `OFL.txt`) et régénère `src/content/fonts.js`              |
| `npm run lint:firefox`    | `web-ext lint` facultatif sur `dist/firefox`                                                                              |

**Intégration continue (GitHub Actions)** : chaque push et pull request exécute les tests, construit et contrôle les paquets (`.github/workflows/ci.yml`). Une version poussée sur `main`/`master` (ou un tag `vX.Y.Z`) est publiée automatiquement dans les Releases GitHub avec les deux archives si elle n'a pas encore de release (`.github/workflows/release.yml`) ; détails dans [RELEASING.md](RELEASING.md). Les paquets construits par les workflows intègrent automatiquement le dépôt GitHub (`GITHUB_REPOSITORY`) pour le contrôle de version.

Organisation du dépôt :

```
src/
  background/   chrome/ (service worker) et firefox/ (page d'événements)
  content/      scripts injectés dans les pages de lecture (`content.js`, `fonts.js`)
  engine/       détection, lecteurs de texte, appels au serveur de traduction (local ou réseau local)
  shared/       réglages, i18n, table des langues OCR, gestionnaires de modèles, SHA-256, contrôle de version (`update.js`)
  ui/           popup/ et options/
  _locales/     en, fr
  icons/
manifests/      chrome.json, firefox.json
data/           ocr-models.manifest.json
vendor/         fichiers tiers réellement chargés (README.md, VERSIONS.md)
tools/          build, contrôle, disposition, outils modèles et tests (*.test.*)
.github/        workflows GitHub Actions (CI, release) et notes de release
dev-models/     modèles locaux hors ligne (jamais livrés)
docs/imgs/      captures avant / après de la galerie (documentation du dépôt uniquement)
```

Documentation à la racine : [DEMO.md](DEMO.md) (galerie avant / après), [MATERIEL.md](MATERIEL.md) (matériel et configuration), [ARCHITECTURE.md](ARCHITECTURE.md), [CONTRIBUTING.md](CONTRIBUTING.md), [PRIVACY.md](PRIVACY.md), [RELEASING.md](RELEASING.md), [SECURITY.md](SECURITY.md), [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md), [CHANGELOG.md](CHANGELOG.md).

Les paquets construits reprennent la même arborescence organisée (`tools/layout.mjs` donne la correspondance exacte) :

```
manifest.json
_locales/        en, fr
icons/
lib/
  onnxruntime-web/
  tesseract/
  fonts/          licences OFL des polices embarquées (les WOFF2 sont dans src/content/fonts.js)
assets/
  ocr-models.manifest.json
src/
  background/    service worker (Chrome) ou page d'événements (Firefox)
  content/       script injecté dans les pages de lecture
  offscreen/     page moteur (document offscreen Chrome + script moteur partagé)
  popup/
  options/
  readers/       lecteurs OCR
  models/        gestionnaires de modèles
  shared/        config, i18n, table des langues, SHA-256, contrôle de version (dépôt GitHub intégré au build)
README.md, README.fr.md, LICENSE, CHANGELOG.md, CONTRIBUTING.md, ARCHITECTURE.md, PRIVACY.md, RELEASING.md, SECURITY.md, THIRD_PARTY_NOTICES.md, DEMO.md, MATERIEL.md, docs/imgs/README.md
```

Les captures `docs/imgs/*.png` servent uniquement la documentation du dépôt : elles sont référencées par `DEMO.md` et les README, mais ne sont pas copiées dans `dist/` ni dans les archives `.zip`. Plus de détails dans [ARCHITECTURE.md](ARCHITECTURE.md) et [CONTRIBUTING.md](CONTRIBUTING.md).

## Licence

Le projet est publié sous **licence MIT** — voir [LICENSE](LICENSE). Tu peux utiliser, modifier et redistribuer le code, y compris commercialement, à condition de conserver la notice de copyright et de permission.

Les composants tiers embarqués conservent leurs propres licences (MIT pour ONNX Runtime Web, Apache-2.0 pour Tesseract.js et tesseract.js-core, SIL OFL 1.1 pour les six polices de lettrage) ; leurs fichiers de licence sont copiés dans le paquet (`lib/`). Les modèles téléchargés ne font pas partie de ce dépôt et restent soumis à leurs licences respectives. Voir [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
