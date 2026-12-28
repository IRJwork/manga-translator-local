// Correspondance entre les sources du dépôt et le contenu du paquet de l'extension (dist/<cible>/).
// Source unique pour tools/build.mjs (qui construit les paquets) et tools/migrate.mjs (qui range les anciens fichiers).
//
// Les paquets publiés suivent une arborescence lisible :
//   manifest.json, _locales/, icons/, lib/, assets/, src/{background,content,offscreen,popup,options,readers,models,shared}/
// Tous les chemins écrits dans le code, les pages HTML et les manifestes sont relatifs à cette arborescence.

export const TARGETS = ['chrome', 'firefox'];

// Un manifeste par navigateur (ils diffèrent : service worker et document offscreen sur Chrome, page d'événements sur Firefox)
export const MANIFESTS = { chrome: 'manifests/chrome.json', firefox: 'manifests/firefox.json' };

// Fichiers de l'extension : out = chemin dans le paquet, src = chemin dans le dépôt, targets = cibles concernées (toutes par défaut)
export const FILES = [
  // Script de contenu : injecté dans les pages de lecture
  { out: 'src/content/content.js', src: 'src/content/content.js' },
  { out: 'src/content/fonts.js', src: 'src/content/fonts.js' },
  // Code partagé par plusieurs contextes (popup, options, moteur, page de lecture)
  { out: 'src/shared/config.js', src: 'src/shared/config.js' },
  { out: 'src/shared/i18n.js', src: 'src/shared/i18n.js' },
  { out: 'src/shared/ocr-langs.js', src: 'src/shared/ocr-langs.js' },
  { out: 'src/shared/sha256.js', src: 'src/shared/sha256.js' },
  { out: 'src/shared/update.js', src: 'src/shared/update.js' },
  // Gestion des modèles (téléchargement, vérification, cache)
  { out: 'src/models/model.js', src: 'src/shared/model.js' },
  { out: 'src/models/ocr-models.js', src: 'src/shared/ocr-models.js' },
  // Lecteurs de texte (stratégies OCR)
  { out: 'src/readers/readers.js', src: 'src/engine/readers.js' },
  { out: 'src/readers/ocr-local.js', src: 'src/engine/ocr-local.js' },
  { out: 'src/readers/paddle-ocr.js', src: 'src/engine/paddle-ocr.js' },
  { out: 'src/readers/manga-ocr.js', src: 'src/engine/manga-ocr.js' },
  // Moteur lourd : document offscreen sur Chrome, scripts de la page d'arrière-plan sur Firefox
  { out: 'src/offscreen/offscreen.html', src: 'src/engine/offscreen.html', targets: ['chrome'] },
  { out: 'src/offscreen/offscreen.js', src: 'src/engine/offscreen.js' },
  // Interfaces
  { out: 'src/popup/popup.html', src: 'src/ui/popup/popup.html' },
  { out: 'src/popup/popup.js', src: 'src/ui/popup/popup.js' },
  { out: 'src/options/options.html', src: 'src/ui/options/options.html' },
  { out: 'src/options/options.js', src: 'src/ui/options/options.js' },
  { out: 'src/options/options-packs.js', src: 'src/ui/options/options-packs.js' },
  // Arrière-plan : propre à chaque navigateur, même emplacement public dans les deux paquets
  { out: 'src/background/background.js', src: 'src/background/chrome/background.js', targets: ['chrome'] },
  { out: 'src/background/background.js', src: 'src/background/firefox/background-firefox.js', targets: ['firefox'] },
  { out: 'src/background/firefox-env.js', src: 'src/background/firefox/firefox-env.js', targets: ['firefox'] },
  // Ressources lues par le code à l'exécution (manifeste des packs OCR)
  { out: 'assets/ocr-models.manifest.json', src: 'data/ocr-models.manifest.json' }
];

// Dossiers copiés tels quels
export const DIRS = [
  { out: '_locales', src: 'src/_locales' },
  { out: 'icons', src: 'src/icons' }
];

// Bibliothèques tierces versionnées dans vendor/ (seulement ce que l'extension charge réellement)
export const VENDOR = [
  { out: 'lib/onnxruntime-web/ort.wasm.min.js', src: 'vendor/onnxruntime-web/ort.wasm.min.js' },
  { out: 'lib/onnxruntime-web/ort-wasm-simd-threaded.mjs', src: 'vendor/onnxruntime-web/ort-wasm-simd-threaded.mjs' },
  { out: 'lib/onnxruntime-web/ort-wasm-simd-threaded.wasm', src: 'vendor/onnxruntime-web/ort-wasm-simd-threaded.wasm' },
  { out: 'lib/onnxruntime-web/LICENSE-onnxruntime-web.txt', src: 'vendor/onnxruntime-web/LICENSE' },
  { out: 'lib/tesseract/tesseract.min.js', src: 'vendor/tesseract/tesseract.min.js' },
  { out: 'lib/tesseract/worker.min.js', src: 'vendor/tesseract/worker.min.js' },
  { out: 'lib/tesseract/tesseract-core-lstm.wasm.js', src: 'vendor/tesseract/tesseract-core-lstm.wasm.js' },
  { out: 'lib/tesseract/tesseract-core-simd-lstm.wasm.js', src: 'vendor/tesseract/tesseract-core-simd-lstm.wasm.js' },
  { out: 'lib/tesseract/LICENSE-tesseract.js.md', src: 'vendor/tesseract/LICENSE-tesseract.js.md' },
  { out: 'lib/tesseract/LICENSE-tesseract.js-core.txt', src: 'vendor/tesseract/LICENSE-tesseract.js-core.txt' },
  // Licences des polices embarquées (les fichiers WOFF2 sont intégrés dans src/content/fonts.js)
  { out: 'lib/fonts/OFL-comic-neue.txt', src: 'vendor/fonts/comic-neue/OFL.txt' },
  { out: 'lib/fonts/OFL-balsamiq-sans.txt', src: 'vendor/fonts/balsamiq-sans/OFL.txt' },
  { out: 'lib/fonts/OFL-comic-relief.txt', src: 'vendor/fonts/comic-relief/OFL.txt' },
  { out: 'lib/fonts/OFL-patrick-hand.txt', src: 'vendor/fonts/patrick-hand/OFL.txt' },
  { out: 'lib/fonts/OFL-shantell-sans.txt', src: 'vendor/fonts/shantell-sans/OFL.txt' },
  { out: 'lib/fonts/OFL-bangers.txt', src: 'vendor/fonts/bangers/OFL.txt' }
];

// Documentation jointe au paquet (les captures docs/imgs/*.png restent réservées au dépôt : voir docs/imgs/README.md)
export const DOCS = [
  { out: 'README.md', src: 'README.md' },
  { out: 'README.fr.md', src: 'README.fr.md' },
  { out: 'LICENSE', src: 'LICENSE' },
  { out: 'CHANGELOG.md', src: 'CHANGELOG.md' },
  { out: 'CONTRIBUTING.md', src: 'CONTRIBUTING.md' },
  { out: 'ARCHITECTURE.md', src: 'ARCHITECTURE.md' },
  { out: 'DEMO.md', src: 'DEMO.md' },
  { out: 'MATERIEL.md', src: 'MATERIEL.md' },
  { out: 'docs/imgs/README.md', src: 'docs/imgs/README.md' },
  { out: 'PRIVACY.md', src: 'PRIVACY.md' },
  { out: 'RELEASING.md', src: 'RELEASING.md' },
  { out: 'SECURITY.md', src: 'SECURITY.md' },
  { out: 'THIRD_PARTY_NOTICES.md', src: 'THIRD_PARTY_NOTICES.md' }
];

// Modèles de développement (dev-models/, jamais dans git) copiés dans le paquet avec « --with-models » pour travailler hors ligne.
// dev-models/<identifiant du manifeste> -> assets/models/…  (les identifiants sont ceux de data/ocr-models.manifest.json)
// legacyOut garde l'ancien emplacement dans les anciens projets plats, pour tools/migrate.mjs.
export const DEV_MODELS = [
  { dir: 'paddle', out: 'assets/models/paddle', legacyOut: 'lib/paddle' },
  { dir: 'mangaocr', out: 'assets/models/mangaocr', legacyOut: 'lib/mangaocr' },
  { dir: 'tesseract', out: 'assets/models/tesseract', legacyOut: 'lib/tesseract/lang' },
  { dir: 'detector', out: 'assets/models', legacyOut: 'models' }
];

// Types de fichiers qui ne doivent pas se retrouver dans un paquet de publication (les modèles se téléchargent à la demande)
export const MODEL_EXTENSIONS = ['.onnx', '.traineddata'];
