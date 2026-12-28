// Interface bilingue (français / anglais). Le français est la langue source : le texte français du code et des pages
// sert de clé au dictionnaire. Sans traduction trouvée, le texte reste en français.
globalThis.MTLI ??= (() => {
  const norm = (s) => s.replace(/\s+/g, ' ').trim();

  // ---------- Dictionnaire (français -> anglais) ----------
  const PAIRS = [
    // Popup
    ['Traduction locale', 'Local translation'],
    ['Vérification…', 'Checking…'],
    ['Le moteur de traduction ne répond pas.', 'The translation engine is not responding.'],
    ["Un redémarrage de l'extension le répare (comme le bouton ⟳ de chrome://extensions).", 'Restarting the extension fixes it (like the ⟳ button on chrome://extensions).'],
    ["Redémarrer l'extension", 'Restart the extension'],
    ['Inactif sur cette page', 'Inactive on this page'],
    ['Arrêté', 'Stopped'],
    ['En pause (LM Studio ne répond pas)', 'Paused (the server is not responding)'],
    ['En pause (service indisponible)', 'Paused (service unavailable)'],
    ['Traduction en cours…', 'Translating…'],
    ['À jour', 'Up to date'],
    ['▶ Démarrer', '▶ Start'],
    ['⟳ Relancer', '⟳ Retry'],
    ['■ Arrêter', '■ Stop'],
    ['👁 Original', '👁 Original'],
    ['↺ Retirer', '↺ Clear'],
    ['Serveur local', 'Local server'],
    ['Serveur de traduction', 'Translation server'],
    ['Serveur compatible OpenAI', 'OpenAI-compatible server'],
    ['Serveur LM Studio', 'LM Studio server'],
    ['LM Studio, Ollama ou tout serveur compatible OpenAI.', 'LM Studio, Ollama or any OpenAI-compatible server.'],
    ['LM Studio, Ollama ou tout serveur compatible OpenAI, sur cet ordinateur ou sur ton réseau local.', 'LM Studio, Ollama or any OpenAI-compatible server, on this computer or on your local network.'],
    ['Modèle', 'Model'],
    ['Automatique (modèle chargé)', 'Automatic (loaded model)'],
    ['Automatique (modèle chargé dans LM Studio)', 'Automatic (model loaded in LM Studio)'],
    ['— Choisir un modèle —', '— Choose a model —'],
    ['Actualiser la liste des modèles', 'Refresh the model list'],
    ['Langue de traduction', 'Translation language'],
    ["Langue de l'interface", 'Interface language'],
    ['Automatique', 'Automatic'],
    ['Courantes', 'Common'],
    ['Autres', 'Others'],
    ['Autre langue…', 'Other language…'],
    ['Nom de la langue, ex. : suédois', 'Language name, e.g. Swedish'],
    ['Apparence et glossaire', 'Appearance and glossary'],
    ['Réglages avancés', 'Advanced settings'],
    ['Police du texte', 'Text font'],
    ['Manga (style BD)', 'Manga (comic style)'],
    ['Lettrage comics (Balsamiq)', 'Comic lettering (Balsamiq)'],
    ['Bulle BD (Comic Relief)', 'Comic bubble (Comic Relief)'],
    ['Manuscrite (Patrick Hand)', 'Handwritten (Patrick Hand)'],
    ['Comics moderne (Shantell Sans)', 'Modern comics (Shantell Sans)'],
    ['Titres et onomatopées (Bangers)', 'Titles and sound effects (Bangers)'],
    ['Sans-serif nette', 'Clean sans-serif'],
    ['Serif de lecture', 'Reading serif'],
    ['Taille du texte', 'Text size'],
    ['Glossaire et consignes', 'Glossary and instructions'],
    ["Une ligne par entrée, par exemple :\nNom d'origine = traduction choisie\nTon familier, tutoiement entre amis",
     'One entry per line, for example:\nOriginal name = chosen translation\nCasual tone, informal address between friends'],
    ['⚙ Options avancées', '⚙ Advanced options'],
    ['Redémarrer', 'Restart'],
    ['Vider le cache', 'Clear cache'],
    ['Alt+O : original / traduction', 'Alt+O: original / translation'],
    ['Accès au serveur requis', 'Server access required'],
    ['Autoriser ce serveur', 'Allow this server'],
    ["Afficher l'original ou la traduction", 'Show the original or the translation'],
    ['Adresse de serveur invalide : utilise une adresse http:// ou https:// complète.', 'Invalid server address: use a full http:// or https:// address.'],
    ["Adresse IPv6 non prise en charge : utilise l'adresse IPv4 ou le nom de machine du serveur.", 'IPv6 address not supported: use the server\'s IPv4 address or machine name.'],
    ['Adresse de serveur invalide', 'Invalid server address'],
    ['Autorise le serveur pour voir ses modèles.', 'Allow the server to see its models.'],
    ['Autorise le serveur ci-dessus pour lister les modèles.', 'Allow the server above to list models.'],
    ["Demande d'accès au serveur…", 'Requesting server access…'],
    ['Accès au serveur autorisé', 'Server access granted'],
    ["Accès au serveur refusé : l'extension ne peut pas l'utiliser.", 'Server access denied: the extension cannot use it.'],
    ["Accès au serveur refusé : autorise-le dans le popup, puis relance Démarrer.", 'Server access denied: allow it in the popup, then press Start again.'],
    ['Accès aux sites et au serveur refusé : la traduction ne peut pas démarrer.', 'Site and server access denied: translation cannot start.'],
    ['Accès aux sites refusé : seuls les lecteurs qui affichent leurs images localement fonctionneront.', 'Site access denied: only readers that display their images locally will work.'],
    ["Le navigateur n'a pas pu afficher la demande d'accès aux sites. Clique à nouveau sur Démarrer.", 'The browser could not show the site-access request. Click Start again.'],
    ['Impossible de vérifier le modèle', 'Unable to check the model'],
        ['Lecteur de texte', 'Text reader'],
    ['Vision (le modèle lit les images)', 'Vision (the model reads the images)'],
    ['Auto (meilleur OCR local)', 'Auto (best local OCR)'],
    ['Hybride (OCR local + Vision)', 'Hybrid (local OCR + Vision)'],
    ['manga-ocr (japonais)', 'manga-ocr (Japanese)'],
    ['PaddleOCR (12 langues)', 'PaddleOCR (12 languages)'],
    ['Rapide, 12 langues (le vietnamien passe par Tesseract). Modèles à installer (setup-paddle.ps1).', 'Fast, 12 languages (Vietnamese goes through Tesseract). Models to install (setup-paddle.ps1).'],
    ['Tesseract (léger)', 'Tesseract (light)'],
    ['Langue du texte à lire', 'Language of the text to read'],
    ['中文 · chinois', '中文 · Chinese'],
    ['Le modèle de traduction lit les images : il doit avoir la vision.', 'The translation model reads the images: it needs vision.'],
    ['Choisit le meilleur lecteur local selon la langue (manga-ocr pour le japonais, PaddleOCR sinon) et se rabat sur un autre lecteur si les modèles manquent. Le modèle ne reçoit que du texte.',
     'Picks the best local reader for the language (manga-ocr for Japanese, PaddleOCR otherwise) and falls back to another reader if its models are missing. The model only receives text.'],
    ["Lit d'abord avec l'OCR local (comme Auto), puis fait relire par le modèle les bulles vides, en échec ou peu sûres. Le modèle doit avoir la vision.",
     'Reads first with local OCR (like Auto), then has the model re-read empty, failed or low-confidence bubbles. The model needs vision.'],
    ['Japonais, horizontal ou vertical. Modèle à télécharger depuis ce popup (environ 140 Mo).', 'Japanese, horizontal or vertical. Model to download from this popup (about 140 MB).'],
    ['Rapide, 12 langues (le vietnamien passe par Tesseract). Modèles à télécharger depuis ce popup.', 'Fast, 12 languages (Vietnamese goes through Tesseract). Models to download from this popup.'],
    ["Léger : anglais, vietnamien, japonais, coréen. Le moteur est inclus, les données de langue (quelques Mo) se téléchargent depuis ce popup.", 'Light: English, Vietnamese, Japanese, Korean. The engine is bundled, language data (a few MB) is downloaded from this popup.'],
    ['Hybride (repli Vision)', 'Hybrid (Vision fallback)'],
    ['Modèles locaux optionnels', 'Optional local models'],
    ['Japonais, horizontal ou vertical. Modèles à installer (setup-mangaocr.ps1).', 'Japanese, horizontal or vertical. Models to install (setup-mangaocr.ps1).'],
    ['Rapide, 12 langues (le vietnamien passe par Tesseract). Modèles à installer (setup-paddle.ps1).', 'Fast, 12 languages (Vietnamese goes through Tesseract). Models to install (setup-paddle.ps1).'],
    ["Léger et inclus avec l'extension : anglais, vietnamien, japonais, coréen.", 'Light and bundled with the extension: English, Vietnamese, Japanese, Korean.'],
    ['Modèles du lecteur requis', 'Text reader models required'],
    ['Modèles introuvables', 'Models not found'],
    ['Vérification des modèles…', 'Checking the models…'],
    ['Télécharger les modèles', 'Download the models'],
    ['⚠ Accès à Hugging Face et GitHub refusé : les modèles ne peuvent pas être téléchargés.', '⚠ Access to Hugging Face and GitHub refused: the models cannot be downloaded.'],
    ["⚠ Télécharge d'abord les modèles du lecteur de texte (bouton ci-dessus).", '⚠ Download the text reader models first (button above).'],
    ['Confirmer la suppression', 'Confirm deletion'],
    ['Modèles supprimés ✓', 'Models deleted ✓'],
    ["Le script ocr-models.js n'est pas chargé : ajoute <script src=\"../models/ocr-models.js\"></script> dans popup.html, avant popup.js.", 'The ocr-models.js script is not loaded: add <script src="../models/ocr-models.js"></script> to popup.html, before popup.js.'],
    ["Le fichier ocr-models.manifest.json est absent de l'extension : lance « node tools/make-manifest.mjs » à la racine, puis recharge l'extension.", 'The ocr-models.manifest.json file is missing from the extension: run "node tools/make-manifest.mjs" at the root, then reload the extension.'],

    // Mises à jour (popup et options)
    ['Mise à jour disponible', 'Update available'],
    ['Télécharger la mise à jour', 'Download the update'],
    ['Voir la version sur GitHub', 'View the release on GitHub'],
    ['Notes de version', 'Release notes'],
    ['Plus tard', 'Later'],
    ['Vérifier les mises à jour', 'Check for updates'],
    ['Mises à jour', 'Updates'],
    ['Vérification de la dernière version publiée sur GitHub…', 'Checking the latest version published on GitHub…'],
    ['Vérification automatique impossible pour le moment (hors ligne ?).', 'Automatic check unavailable right now (offline?).'],
    ['Tu as la dernière version publiée sur GitHub Releases.', 'You have the latest version published on GitHub Releases.'],
    ['Aucune release publiée pour le moment.', 'No release has been published yet.'],
    ['Aucune version publiée pour le moment.', 'No version has been published yet.'],
    ['Ce paquet ne connaît pas son dépôt GitHub : la vérification automatique est désactivée.', 'This build does not know its GitHub repository: automatic update checks are disabled.'],
    ["La vérification interroge l'API GitHub (api.github.com) au plus une fois par 24 h ; aucune donnée personnelle n'est envoyée.", 'The check queries the GitHub API (api.github.com) at most once every 24 hours; no personal data is sent.'],
    ['Dépôt GitHub non configuré : contrôle automatique désactivé.', 'GitHub repository not configured: automatic check disabled.'],
    ['Contrôle de version indisponible', 'Version check unavailable'],
    ['dépôt GitHub non configuré', 'GitHub repository not configured'],
    ['aucune release publiée (ou dépôt introuvable)', 'no release published (or repository not found)'],
    ['connexion à GitHub impossible', 'could not connect to GitHub'],
    ['GitHub ne répond pas (délai dépassé)', 'GitHub did not respond (timed out)'],
    ["limite de l'API GitHub atteinte, réessaie plus tard", 'GitHub API rate limit reached, try again later'],
    ['réponse de GitHub illisible', 'unreadable GitHub response'],
    ['version illisible', 'unreadable version'],
    ['module de mise à jour absent', 'update module missing'],

    // Langues de traduction (la valeur enregistrée reste le nom français)
    ['Français', 'French'],
    ['English · anglais', 'English'],
    ['Español · espagnol', 'Spanish (Español)'],
    ['Português · portugais', 'Portuguese (Português)'],
    ['Deutsch · allemand', 'German (Deutsch)'],
    ['Italiano · italien', 'Italian (Italiano)'],
    ['Nederlands · néerlandais', 'Dutch (Nederlands)'],
    ['Polski · polonais', 'Polish (Polski)'],
    ['Русский · russe', 'Russian (Русский)'],
    ['Türkçe · turc', 'Turkish (Türkçe)'],
    ['العربية · arabe', 'Arabic (العربية)'],
    ['Bahasa Indonesia · indonésien', 'Indonesian (Bahasa Indonesia)'],
    ['Tiếng Việt · vietnamien', 'Vietnamese (Tiếng Việt)'],
    ['ไทย · thaï', 'Thai (ไทย)'],
    ['हिन्दी · hindi', 'Hindi (हिन्दी)'],
    ['简体中文 · chinois simplifié', 'Simplified Chinese (简体中文)'],
    ['日本語 · japonais', 'Japanese (日本語)'],
    ['한국어 · coréen', 'Korean (한국어)'],
    ['vietnamien: Vietnamese', 'Tiếng Việt · vietnamien', 'Vietnamese (Tiếng Việt)'],

    // Popup : messages dynamiques
    ['Serveur injoignable', 'Server unreachable'],
    ['Démarrage du moteur…', 'Starting the engine…'],
    ['Liste actualisée', 'List refreshed'],
    ['Connexion réussie', 'Connection successful'],
    ['Cache vidé', 'Cache cleared'],
    ['Impossible de vider le cache', 'Unable to clear the cache'],
    ['… en attente de la fermeture du cache', '… waiting for the cache to close'],
    ['pas de réponse du serveur', 'no response from the server'],
    ["le script de la page n'a pas démarré. Ouvre la console de la page (F12) : une erreur rouge indique pourquoi.",
     'the page script did not start. Open the page console (F12): a red error tells you why.'],
    ['Choisis un modèle dans la liste : ce serveur ne charge pas de modèle automatiquement.', 'Choose a model from the list: this server does not load a model automatically.'],
    ['Ce modèle ne lit pas les images : choisis un modèle vision.', 'This model cannot read images: choose a vision model.'],
    ["Ce modèle n'est pas chargé : charge-le dans LM Studio, ou active le chargement automatique des modèles dans les réglages du serveur (si ta version le propose).",
     'This model is not loaded: load it in LM Studio, or enable automatic model loading in the server settings (if your version offers it).'],
    ["Aucun modèle vision n'est chargé dans LM Studio.", 'No vision model is loaded in LM Studio.'],
    ['Ce modèle est introuvable dans LM Studio.', 'This model was not found in LM Studio.'],
    ['Modèles vision (recommandés)', 'Vision models (recommended)'],
    ['Capacités inconnues', 'Unknown capabilities'],
    ['Modèles disponibles', 'Available models'],
    ['Texte seulement (ne lisent pas les images)', 'Text only (cannot read images)'],
    ['LM Studio utilisera le modèle actuellement chargé.', 'LM Studio will use the model that is currently loaded.'],
    ['Choisis un modèle dans la liste.', 'Choose a model from the list.'],
    ['Modèle enregistré, absent de la liste actuelle (serveur arrêté ?).', 'Saved model, missing from the current list (server stopped?).'],
    ['Capacité vision inconnue : vérifie que ce modèle accepte les images.', 'Vision capability unknown: check that this model accepts images.'],
    ['Vision', 'Vision'],
    ['chargé', 'loaded'],
    ['en mémoire', 'in memory'],
    ['sera chargé au premier appel', 'will load on first call'],
    ['pas encore chargé (1er appel plus lent)', 'not loaded yet (first call slower)'],

    ['Modèle de détection requis', 'Detection model required'],
    ['OCR local : texte seulement', 'Local OCR: text only'],
    ["Téléchargement unique d'environ 168 Mo depuis Hugging Face (licence Apache-2.0), vérifié par empreinte SHA-256.", 'One-time download of about 168 MB from Hugging Face (Apache-2.0 license), verified by SHA-256 fingerprint.'],
    ['Télécharger le modèle', 'Download the model'],
    ['Annuler', 'Cancel'],
    ['Vérification du modèle…', 'Verifying the model…'],
    ['Échec du téléchargement', 'Download failed'],
    ['Accès à huggingface.co refusé : le modèle ne peut pas être téléchargé.', 'Access to huggingface.co denied: the model cannot be downloaded.'],
    ['Accès à huggingface.co refusé', 'Access to huggingface.co denied'],
    ["Télécharge d'abord le modèle de détection (bouton ci-dessus).", 'Download the detection model first (button above).'],
    ['Accès aux sites refusé : seuls les lecteurs qui affichent leurs images localement fonctionneront.', 'Site access denied: only readers that display their images locally will work.'],
    ['Modèle de détection de bulles', 'Bubble detection model'],
    ['Télécharger', 'Download'],
    ['Re-télécharger', 'Download again'],
    ['Importer un fichier', 'Import a file'],
    ["Si tu as déjà le fichier detector.onnx (même empreinte SHA-256 que celle indiquée plus bas), tu peux l'importer au lieu de le télécharger.", 'If you already have the detector.onnx file (same SHA-256 fingerprint as the one shown below), you can import it instead of downloading it.'],
    ['Choisir un fichier', 'Choose a file'],
    ['Supprimer', 'Delete'],
    ['Source et licence', 'Source and license'],
    ["huggingface.co/ogkalu/comic-text-and-bubble-detector · licence Apache-2.0 d'après la fiche du modèle · SHA-256 :", 'huggingface.co/ogkalu/comic-text-and-bubble-detector · Apache-2.0 license according to the model card · SHA-256:'],
    ['Modèle installé', 'Model installed'],
    ["Modèle embarqué dans l'extension", 'Model bundled with the extension'],
    ['Modèle non installé', 'Model not installed'],
    ['Import en cours…', 'Importing…'],
    ['Modèle importé ✓', 'Model imported ✓'],
    ['Modèle supprimé ✓', 'Model deleted ✓'],
    ['Modèle de détection absent : ouvre le popup › Télécharger le modèle', 'Detection model missing: open the popup › Download the model'],

    // Page d'options
    ['Manga Translator — Options avancées', 'Manga Translator — Advanced options'],
    ['Options avancées', 'Advanced options'],
    ["Manga Translator · les réglages s'enregistrent automatiquement", 'Manga Translator · settings are saved automatically'],
    ['Profils :', 'Profiles:'],
    ['🍃 Économe', '🍃 Light'],
    ['⚖ Équilibré', '⚖ Balanced'],
    ['⚡ Rapide', '⚡ Fast'],
    ['Peu de RAM et de VRAM', 'Low RAM and VRAM'],
    ['Valeurs par défaut', 'Default values'],
    ['Plus de parallélisme', 'More parallelism'],
    ['Enregistré ✓', 'Saved ✓'],
    ['Tout réinitialiser', 'Reset everything'],
    ["Les changements s'appliquent aux pages pas encore traduites. Pour retraduire une page déjà affichée : popup → Retirer, puis Démarrer.",
     'Changes apply to pages that are not translated yet. To retranslate a page that is already displayed: popup → Clear, then Start.'],
    ['Cache de traduction', 'Translation cache'],
    ['Pages mémorisées sur disque', 'Pages stored on disk'],
    ['Calcul…', 'Calculating…'],
    ['Cache indisponible', 'Cache unavailable'],
    ['Cache vidé ✓', 'Cache cleared ✓'],
    ['Réglages importés ✓', 'Settings imported ✓'],
    ['Réglages importés ✓ · autorise le serveur dans le popup', 'Settings imported ✓ · allow the server in the popup'],
    ['Diagnostic copié ✓', 'Diagnostic copied ✓'],
    ['Copie impossible', 'Copy failed'],
    ['fichier non reconnu', 'unrecognized file'],
    ['Sauvegarde et diagnostic', 'Backup and diagnostics'],
    ['Exporter / importer les réglages', 'Export / import settings'],
    ['Un fichier JSON : serveur, modèle, langue, glossaire, apparence et réglages avancés.', 'A JSON file: server, model, language, glossary, appearance and advanced settings.'],
    ['Exporter', 'Export'],
    ['Importer', 'Import'],
    ['Diagnostic', 'Diagnostics'],
    ['Copie un résumé technique (sans aucune donnée sensible) à partager en cas de problème.', 'Copies a technical summary (no sensitive data) to share if you have a problem.'],
    ['Copier le diagnostic', 'Copy diagnostics'],
    ['oui', 'yes'],
    ['non', 'no'],
    ['adresse de serveur invalide', 'invalid server address'],
    ['import annulé', 'import cancelled'],

    // Pastille et bouton sur la page
    ['Cliquer pour masquer', 'Click to hide'],
    ["Maintenir : voir l'original", 'Hold: show the original'],
    ["Maintenir : voir l'original (Alt+O : basculer)", 'Hold: show the original (Alt+O: toggle)'],
    ['Traduction automatique activée', 'Automatic translation enabled'],
    ['Relance de la traduction…', 'Restarting translation…'],
    ['Traduction automatique arrêtée', 'Automatic translation stopped'],
    ['Extension rechargée : actualise la page.', 'Extension reloaded: refresh the page.'],
    ['Tout est traduit', 'All translated'],
    ['Moteur de traduction injoignable · popup › Redémarrer', 'Translation engine unreachable · popup › Restart']
  ];
  const EXACT = Object.fromEntries(PAIRS.map(([fr, en]) => [norm(fr), en]));

  // Messages avec des valeurs variables
  const PATTERNS = [
    [/^Traduction locale · (.+)$/, (_, a) => `Local translation · ${translateCore(a)}`],
    [/^(.+) · (\d+) modèles?$/, (_, a, n) => `${translateCore(a)} · ${n} model${n > 1 ? 's' : ''}`],
    [/^(\d+)\/(\d+) pages(?: · (\d+) ignorée\(s\))?$/, (_, d, t, e) => `${d}/${t} pages${e ? ` · ${e} skipped` : ''}`],
    [/^Traduction · (\d+)\/(\d+) pages$/, (_, d, t) => `Translating · ${d}/${t} pages`],
    [/^En pause : (.+) — reprise dans (\d+) s$/, (_, r, s) => `Paused: ${translateCore(r)} — resuming in ${s} s`],
    [/^Tout est traduit · (\d+) page\(s\) sans texte détecté$/, (_, n) => `All translated · ${n} page(s) without detected text`],
    [/^(\d+) page\(s\) ignorée\(s\) · Démarrer pour réessayer$/, (_, n) => `${n} page(s) skipped · press Start to retry`],
    [/^Page ignorée : (.+)$/, (_, r) => `Page skipped: ${translateCore(r)}`],
    [/^(.+) \(introuvable\)$/, (_, a) => `${a} (not found)`],
    [/^Valeur par défaut : (.+)$/, (_, v) => `Default value: ${translateCore(v)}`],
    [/^(\d+) pages? en cache(?: · environ (\d+) Mo utilisés par l'extension)?$/,
      (_, n, mb) => `${n} page${n > 1 ? 's' : ''} cached${mb ? ` · about ${mb} MB used by the extension` : ''}`],
    [/^Ce fichier envoie les extraits de pages vers (.+)\. Continuer \?$/, (_, u) => `This file sends page excerpts to ${u}. Continue?`],
        [/^Téléchargement du modèle… (\d+) %$/, (_, n) => `Downloading the model… ${n} %`],
    [/^(\d+) Mo \/ (\d+) Mo$/, (_, a, b) => `${a} MB / ${b} MB`],
    [/^Fichier vérifié \(SHA-256\) · (\d+) Mo$/, (_, n) => `Verified file (SHA-256) · ${n} MB`],
    [/^Téléchargement du modèle de détection en cours \((.+)\)$/, (_, x) => `Detection model download in progress (${x === 'vérification' ? 'verifying' : x})`],
    [/^Téléchargement des modèles… (\d+) %$/, (_, n) => `Downloading the models… ${n} %`],
    [/^(.+) : (\d+) Mo\. Téléchargement unique depuis Hugging Face et GitHub, vérifié par empreinte SHA-256\.$/, (_, names, n) => {
      const en = { 'détecteur de lignes': 'line detector', 'alphabet latin': 'Latin alphabet', 'chinois et japonais': 'Chinese and Japanese', russe: 'Russian', coréen: 'Korean', japonais: 'Japanese', anglais: 'English' };
      return `${names.replace(/détecteur de lignes|alphabet latin|chinois et japonais|russe|coréen|japonais|anglais/g, (w) => en[w])} : ${n} MB. One-time download from Hugging Face and GitHub, verified by SHA-256 fingerprint.`;
    }],
    [/^Modèles installés : (\d+) Mo$/, (_, n) => `Installed models: ${n} MB`],
    [/^Le manifeste ne contient pas : (.+)\. Régénère-le avec « node tools\/make-manifest\.mjs »\.$/, (_, f) => `The manifest does not contain: ${f}. Regenerate it with "node tools/make-manifest.mjs".`],
    [/^⚠ Suppression impossible : (.+)$/, (_, e) => `⚠ Could not delete: ${e}`],
    [/^Le moteur de Tesseract est incomplet : (.+) manque\. Ces fichiers sont du code et doivent rester dans lib\/tesseract\/ \(seules les données de langue se téléchargent\)\.$/, (_, f) => `The Tesseract engine is incomplete: ${f} missing. These files are code and must stay in lib/tesseract/ (only the language data is downloaded).`],
    [/^OCR local : aucun lecteur disponible pour « (.+) » \(modèles non installés : ouvre le popup pour les télécharger\)$/, (_, l) => `Local OCR: no reader available for "${translateCore(l)}" (models not installed: open the popup to download them)`],

    // Serveur (popup)
    [/^Le serveur (.+) n'est pas sur cet ordinateur : autorise l'extension à lui parler pour lister les modèles et traduire\.$/,
      (_, o) => `The server ${o} is not on this computer: allow the extension to talk to it to list models and translate.`],
    [/^La demande d'accès au serveur a échoué : (.+)$/, (_, e) => `The server access request failed: ${translateCore(e)}`],

    // Mises à jour
    [/^Mise à jour disponible : v(.+)$/, (_, v) => `Update available: v${v}`],
    [/^Version installée : (.+)\. Installe la version (.+) pour être à jour\.$/, (_, cur, v) => `Installed version: ${cur}. Install version ${v} to stay up to date.`],
    [/^Version (.+) · à jour$/, (_, v) => `Version ${v} · up to date`],
    [/^Extension à jour \(v(.+)\)$/, (_, v) => `Extension is up to date (v${v})`],
    [/^Vérification impossible : (.+)$/, (_, e) => `Unable to check: ${translateCore(e)}`],
    [/^GitHub a répondu HTTP (\d+)$/, (_, n) => `GitHub responded HTTP ${n}`]
  ];

  // Détails techniques des erreurs (appliqués à l'intérieur d'un texte déjà reconnu ou non)
  const FRAGMENTS = [
    [/Aucune réponse du document offscreen \(voir sa console\)/g, 'No response from the engine (see its console)'],
    [/Offscreen indisponible/g, 'Engine unavailable'],
    [/pas de réponse du service worker/g, 'no response from the service worker'],
    [/Image inaccessible/g, 'Image unreachable'],
    [/Image illisible/g, 'Unreadable image'],
    [/injoignable/g, 'unreachable'],
    [/délai dépassé/gi, 'timed out'],
    [/lecture impossible/g, 'unable to read'],
    [/Traduction illisible/g, 'Unreadable translation'],
    [/planche illisible/g, 'unreadable sheet'],
    [/Règle CORS refusée/g, 'CORS rule refused'],
    [/Rechargement depuis la page refusé/g, 'Reload from the page refused'],
    [/Image refusée/g, 'Image refused'],
    [/adresse non autorisée/g, 'address not allowed'],
    [/fichier trop volumineux/g, 'file too large'],
    [/dimensions trop grandes/g, 'dimensions too large'],
    [/empreinte SHA-256 différente : fichier refusé/g, 'different SHA-256 fingerprint: file rejected'],
    [/fichier plus grand que prévu/g, 'file larger than expected'],
    [/téléchargement annulé/g, 'download cancelled'],
    [/taille différente/g, 'different size'],
    [/adresse refusée/g, 'address refused'],
    [/manifeste incomplet/g, 'incomplete manifest'],
  ];

  // ---------- Langue ----------
  let lang = 'fr';
  let observer = null;
  const listeners = new Set();
  const isExt = /^(chrome|moz)-extension:$/.test(location.protocol);
  const PREF_KEY = 'mtl_uiLang';

  const detect = () => {
    const ui = (chrome.i18n?.getUILanguage?.() || navigator.language || 'fr').toLowerCase();
    return ui.startsWith('fr') ? 'fr' : 'en';
  };
  const resolve = (pref) => (pref === 'fr' || pref === 'en' ? pref : detect());
  const rememberPref = (pref) => {
    if (!isExt) return;
    try { localStorage.setItem(PREF_KEY, pref); } catch { /* stockage indisponible */ }
  };

  // Pages de l'extension : langue connue tout de suite (avant le premier affichage)
  if (isExt) {
    try { lang = resolve(localStorage.getItem(PREF_KEY) || 'auto'); } catch { /* on reste en français */ }
  }

  // ---------- Traduction d'un texte ----------
  const trCache = new Map(); // texte source -> traduction (les messages de statut se répètent souvent)
  const TR_CACHE_MAX = 500;

  function translateCore(core) {
    if (EXACT[core] !== undefined) return EXACT[core];
    const sym = /^([✖✔⚠]) (.+)$/u.exec(core); // symbole de statut + message
    if (sym) return `${sym[1]} ${translateCore(sym[2])}`;
    for (const [re, fn] of PATTERNS) {
      const m = re.exec(core);
      if (m) return fn(...m);
    }
    if (core.includes(' · ')) { // « a · b · c » : chaque morceau est traduit séparément
      const parts = core.split(' · ');
      const out = parts.map(translateCore);
      if (out.some((p, i) => p !== parts[i])) return out.join(' · ');
    }
    let out = core;
    for (const [re, en] of FRAGMENTS) out = out.replace(re, en);
    return out;
  }

  function tr(text) {
    if (lang === 'fr' || typeof text !== 'string') return text;
    const cached = trCache.get(text);
    if (cached !== undefined) return cached;
    const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(text);
    const core = norm(m[2]);
    const out = core ? m[1] + translateCore(core) + m[3] : text;
    if (trCache.size >= TR_CACHE_MAX) trCache.clear(); // borne simple : les textes dynamiques ne s'accumulent pas
    trCache.set(text, out);
    return out;
  }

  // ---------- Traduction automatique d'une page de l'extension (popup, options) ----------
  const ATTRS = ['title', 'placeholder', 'aria-label', 'label'];
  const SKIP_TEXT = new Set(['SCRIPT', 'STYLE', 'TEXTAREA']);
  const srcText = new WeakMap();  // nœud texte -> texte source (français)
  const outText = new WeakMap();  // nœud texte -> dernière valeur écrite par nous
  const srcAttr = new WeakMap();  // élément -> { attribut: { src, out } }
  const kept = (el) => !!el?.closest?.('[data-keep]'); // zones à ne pas traduire

  function doText(n) {
    const el = n.parentElement;
    if (!el || SKIP_TEXT.has(el.tagName) || kept(el)) return;
    if (!srcText.has(n) || n.nodeValue !== outText.get(n)) srcText.set(n, n.nodeValue); // texte écrit par la page : nouvelle source
    const src = srcText.get(n);
    const out = lang === 'fr' ? src : tr(src);
    if (n.nodeValue !== out) n.nodeValue = out;
    outText.set(n, out);
  }

  function doAttrs(el) {
    if (kept(el)) return;
    for (const a of ATTRS) {
      if (!el.hasAttribute?.(a)) continue;
      const rec = srcAttr.get(el) ?? srcAttr.set(el, {}).get(el);
      const cur = el.getAttribute(a);
      if (!rec[a] || cur !== rec[a].out) rec[a] = { src: cur, out: cur };
      const out = lang === 'fr' ? rec[a].src : tr(rec[a].src);
      if (cur !== out) el.setAttribute(a, out);
      rec[a].out = out;
    }
  }

  function walk(root) {
    if (root.nodeType === 3) return doText(root);
    if (root.nodeType !== 1) return;
    doAttrs(root);
    const w = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) (n.nodeType === 3 ? doText(n) : doAttrs(n));
  }

  function onMutations(muts) {
    for (const m of muts) {
      if (m.type === 'childList') m.addedNodes.forEach(walk);
      else if (m.type === 'characterData') doText(m.target);
      else if (m.type === 'attributes') doAttrs(m.target);
    }
  }

  function setLang(l) {
    if (l === lang) return;
    lang = l;
    trCache.clear();
    if (observer) {
      document.documentElement.lang = l;
      walk(document.documentElement);
    }
    listeners.forEach((fn) => fn(l));
  }

  // À appeler depuis le popup et la page d'options : traduit la page, puis suit les changements de texte
  async function start() {
    document.documentElement.lang = lang;
    observer = new MutationObserver(onMutations);
    observer.observe(document.documentElement, {
      childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS
    });
    walk(document.documentElement);
    try {
      const s = await chrome.storage.local.get({ uiLang: 'auto' });
      rememberPref(s.uiLang);
      setLang(resolve(s.uiLang));
    } catch { /* on garde la langue déjà appliquée */ }
  }

  // Changement de langue depuis une autre page de l'extension (popup <-> options)
  chrome.storage?.onChanged?.addListener((ch) => {
    if (!ch.uiLang) return;
    const pref = ch.uiLang.newValue || 'auto';
    rememberPref(pref);
    setLang(resolve(pref));
  });

  // Script injecté dans une page web : seule la fonction tr() est utilisée (jamais de modification de la page)
  if (!isExt) {
    chrome.storage?.local?.get({ uiLang: 'auto' }).then((s) => setLang(resolve(s.uiLang)), () => {});
  }

  return { tr, start, lang: () => lang, onChange: (fn) => listeners.add(fn) };
})();