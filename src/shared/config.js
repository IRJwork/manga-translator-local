// Réglages avancés : source unique des valeurs par défaut, des limites et des textes de la page d'options.
// Fichier partagé par la page d'options, le document offscreen et le script injecté dans les pages.
globalThis.MTL ??= (() => {
  const F = (key, group, label, hint, type, def, extra = {}) => ({ key, group, label, hint, type, def, ...extra });

  const SCHEMA = [
    // ----- Performances -----
    F('maxInflight', 'Performances', 'Pages traitées en parallèle',
      `Pendant que le modèle lit une page, la suivante est détectée en même temps. Chaque page en cours garde son image en mémoire : à 1, c'est le plus sobre en RAM.`,
      'int', 2, { min: 1, max: 4 }),
    F('ocrConcurrency', 'Performances', 'Lecture des bulles en parallèle',
      `Nombre de bulles lues en même temps. À 1, c'est le plus sobre. S'applique à tous les lecteurs : en mode Vision, plus haut n'est utile que si ton serveur accepte plusieurs requêtes à la fois (réglage du serveur) et si la mémoire graphique suit ; avec les lecteurs locaux, il règle le nombre de bulles traitées simultanément (Tesseract ouvre plusieurs workers).`,
      'int', 2, { min: 1, max: 6 }),
    F('aheadPages', 'Performances', `Pages traduites à l'avance`,
      `Nombre de pages après celle que tu lis. 500 revient à tout le chapitre. Plus c'est haut, plus le modèle travaille en continu.`,
      'int', 12, { min: 0, max: 500 }),
    F('behindPages', 'Performances', 'Pages précédentes conservées',
      `Traduites en dernier, au cas où tu remontes dans le chapitre.`,
      'int', 2, { min: 0, max: 50 }),

    F('reader', 'Lecture du texte', 'Lecteur de texte',
      `Vision : le modèle lit les images (il doit avoir la vision). Les autres lecteurs lisent le texte dans l'extension et le modèle ne reçoit que du texte, donc n'importe quel modèle convient. Auto : choisit le meilleur lecteur local pour la langue (manga-ocr pour le japonais, PaddleOCR sinon) et se rabat sur un autre lecteur local si ses modèles manquent. Hybride : lit d'abord avec l'OCR local (comme Auto), puis fait relire par le modèle les bulles vides, en échec ou peu sûres (le modèle doit avoir la vision). manga-ocr : japonais seulement, le plus précis pour le manga. PaddleOCR : douze langues (le vietnamien est lu par Tesseract). Tesseract : anglais, vietnamien, japonais, coréen, léger et livré avec l'extension.`,
      'select', 'vision', {
        options: [
          { value: 'vision', label: 'Vision (le modèle lit les images)' },
          { value: 'auto', label: 'Auto (meilleur OCR local)' },
          { value: 'hybrid', label: 'Hybride (OCR local + Vision)' },
          { value: 'mangaocr', label: 'manga-ocr (japonais seulement)' },
          { value: 'paddle', label: 'PaddleOCR (12 langues)' },
          { value: 'ocr', label: `Tesseract (léger, livré avec l'extension)` }
        ]
      }),
    F('ocrLang', 'Lecture du texte', `Langue lue par l'OCR local`,
      `Langue du texte des pages (celle du manga, du manhwa ou du webtoon d'origine), pour Tesseract et PaddleOCR. Elle ne se devine pas : choisis celle de ta lecture. Le choix se fait aussi dans le popup`,
      'select', 'eng', {
        options: [
          { value: 'eng', label: 'Anglais' }, { value: 'fra', label: 'Français' }, { value: 'spa', label: 'Espagnol' },
          { value: 'por', label: 'Portugais (Brésil compris)' }, { value: 'ita', label: 'Italien' },
          { value: 'ind', label: 'Indonésien' }, { value: 'tur', label: 'Turc' },
          { value: 'vie', label: 'Vietnamien (lu par Tesseract)' }, { value: 'rus', label: 'Russe' },
          { value: 'zho', label: 'Chinois' }, { value: 'jpn', label: 'Japonais' }, { value: 'kor', label: 'Coréen' }
        ]
      }),


    F('ocrJpnDirection', 'Lecture du texte', 'Sens du texte japonais',
      `Automatique : texte vertical si la zone est plus haute que large. Si les bulles japonaises sortent en texte mélangé, impose le sens (la plupart des mangas sont verticaux). Ne concerne que l'OCR local en japonais.`,
      'select', 'auto', {
        options: [
          { value: 'auto', label: 'Automatique' },
          { value: 'vertical', label: 'Vertical' },
          { value: 'horizontal', label: 'Horizontal' }
        ]
      }),

    F('ocrMinConf', 'Lecture du texte', `Confiance minimale de l'OCR local`,
      `Un texte lu avec une confiance plus basse est ignoré (évite de traduire du bruit sur le dessin). Plus bas : plus de texte lu, avec plus d'erreurs. Ne concerne que l'OCR local.`,
      'int', 45, { min: 0, max: 90, step: 5, unit: '%' }),

    // ----- Lecture du texte -----
    F('ocrMode', 'Lecture du texte', 'Mode de lecture',
      `Par planches : plusieurs bulles par requête, bien moins d'appels au modèle. Bulle par bulle : plus lent, utile si le modèle se trompe sur les planches.`,
      'select', 'batch', {
        options: [
          { value: 'batch', label: 'Par planches (rapide)' },
          { value: 'single', label: 'Bulle par bulle (précis)' }
        ]
      }),
    F('batchMax', 'Lecture du texte', 'Bulles par planche',
      `Nombre maximal de bulles regroupées dans une même image envoyée au modèle.`,
      'int', 6, { min: 2, max: 12 }),
    F('cropSize', 'Lecture du texte', 'Taille des extraits',
      `Côté long de chaque bulle envoyée au modèle. Plus grand : lecture plus fine, mais plus lent et plus gourmand.`,
      'int', 320, { min: 160, max: 640, step: 16, unit: 'px' }),
    F('minScore', 'Lecture du texte', 'Sensibilité de détection (seuil)',
      `Plus bas : plus de bulles détectées, avec un risque de fausses détections. Plus haut : seulement les bulles sûres.`,
      'float', 0.35, { min: 0.1, max: 0.9, step: 0.05 }),
    F('translateFree', 'Lecture du texte', 'Traduire le texte hors bulle',
      `Légendes, onomatopées et texte posé directement sur le dessin.`,
      'bool', true),
    F('minPageW', 'Lecture du texte', 'Largeur minimale d\'une page',
      `Les images plus petites (icônes, miniatures, bandeaux) sont ignorées.`,
      'int', 300, { min: 100, max: 1500, step: 10, unit: 'px' }),
    F('minPageH', 'Lecture du texte', 'Hauteur minimale d\'une page',
      `Les tranches de webtoon peuvent être courtes : baisse cette valeur si certaines ne sont pas traduites.`,
      'int', 200, { min: 100, max: 1500, step: 10, unit: 'px' }),

    // ----- Traduction -----
    F('chunk', 'Traduction', 'Bulles par requête de traduction',
      `Plus de bulles par requête donne plus de cohérence entre elles, mais des réponses plus longues.`,
      'int', 12, { min: 4, max: 30 }),
    F('contextLines', 'Traduction', 'Répliques de contexte',
      `Nombre de répliques déjà traduites envoyées au modèle pour garder les noms et le ton. 0 désactive le contexte.`,
      'int', 6, { min: 0, max: 20 }),
    F('promptBoost', 'Traduction', 'Renforcement du prompt',
      `Ajoute des consignes de cohérence (noms, ton, pronoms), de correction des erreurs d'OCR et un contexte borné, dans le même appel au modèle : aucun appel supplémentaire. Désactive pour revenir au prompt simple.`,
      'bool', true),
    F('temperature', 'Traduction', 'Créativité (température)',
      `Bas = fidèle et stable. Haut = plus libre, mais moins régulier.`,
      'float', 0.1, { min: 0, max: 1.2, step: 0.05 }),

    // ----- Affichage du texte -----
    F('fontMax', 'Affichage du texte', 'Taille maximale du texte',
      `Plafond, mesuré sur une page de 1000 px de large. Évite un texte énorme dans les grandes bulles.`,
      'int', 38, { min: 16, max: 80 }),
    F('fontSafety', 'Affichage du texte', 'Marge de confort',
      `1 = le texte remplit la bulle. Plus bas = plus d'air autour du texte.`,
      'float', 0.9, { min: 0.6, max: 1, step: 0.02 }),

    // ----- Fiabilité -----
    F('pageTimeoutS', 'Fiabilité', 'Délai maximum par page',
      `Au-delà, la page est abandonnée puis retentée.`,
      'int', 180, { min: 30, max: 900, step: 10, unit: 's' }),
    F('llmTimeoutS', 'Fiabilité', 'Délai maximum par requête au modèle',
      `Au-delà, la requête est coupée (modèle bloqué ou génération sans fin).`,
      'int', 120, { min: 20, max: 600, step: 10, unit: 's' }),
    F('maxTries', 'Fiabilité', 'Tentatives par page',
      `Nombre d'essais avant d'ignorer une page en erreur.`,
      'int', 3, { min: 1, max: 10 }),
    F('retryDelayS', 'Fiabilité', 'Attente avant un nouvel essai',
      `Le délai augmente à chaque tentative.`,
      'int', 3, { min: 1, max: 60, unit: 's' }),


        // ----- Sécurité et confidentialité -----
    F('corsFallback', 'Sécurité et confidentialité', 'Lecture directe des images protégées',
      `Quand un site refuse le téléchargement par l'extension (HTTP 403), l'image est rechargée depuis la page elle-même. Sans cookies, limité à cet onglet. Désactive pour l'interdire.`,
      'bool', true),
    F('allowLan', 'Sécurité et confidentialité', 'Autoriser les images du réseau local',
      `Désactivé par défaut : les images hébergées sur localhost ou un réseau privé (192.168.x.x…) sont refusées. À activer seulement pour un lecteur auto-hébergé de confiance.`,
      'bool', false),
    F('cacheDays', 'Sécurité et confidentialité', 'Durée de conservation du cache',
      `Nombre de jours pendant lesquels les traductions restent sur le disque. 0 désactive le cache disque. Le cache n'est jamais utilisé en navigation privée.`,
      'int', 30, { min: 0, max: 365 }),

    // ----- Cache -----
    F('cacheMax', 'Cache', 'Pages gardées en mémoire',
      `Résultats gardés pendant la session. Baisse cette valeur pour économiser de la RAM.`,
      'int', 500, { min: 50, max: 2000, step: 50 }),
    F('dbMax', 'Cache', 'Pages gardées sur disque',
      `Au-delà, le cache disque est vidé en entier au démarrage du moteur.`,
      'int', 8000, { min: 500, max: 50000, step: 500 })
  ];

  const DEFAULTS = Object.fromEntries(SCHEMA.map((s) => [s.key, s.def]));

  // Polices de texte proposées dans le popup (content.js les associe aux piles CSS, fonts.js aux polices embarquées).
  const FONT_KEYS = ['comic', 'balsamiq', 'relief', 'hand', 'shantell', 'bangers', 'sans', 'serif'];
  const isFont = (v) => FONT_KEYS.includes(v);

  // Valeurs saisies -> valeurs sûres (type, limites)
  function normalize(raw = {}) {
    const out = {};
    for (const s of SCHEMA) {
      let v = raw?.[s.key];
      if (s.type === 'bool') {
        v = typeof v === 'boolean' ? v : s.def;
      } else if (s.type === 'select') {
        v = s.options.some((o) => o.value === v) ? v : s.def;
      } else {
        v = Number(v);
        if (!Number.isFinite(v)) v = s.def;
        v = Math.min(s.max, Math.max(s.min, v));
        if (s.type === 'int') v = Math.round(v);
      }
      out[s.key] = v;
    }
    return out;
  }

  const PRESETS = {
    eco: { maxInflight: 1, ocrConcurrency: 1, aheadPages: 4, behindPages: 1, batchMax: 4, cacheMax: 100 },
    balanced: {},
    fast: { maxInflight: 3, ocrConcurrency: 3, aheadPages: 24, behindPages: 3 }
  };

    // Textes anglais de la page d'options (le français reste la langue source du schéma)
  const EN = {
    groups: {
      'Performances': 'Performance', 'Lecture du texte': 'Text reading', 'Traduction': 'Translation',
      'Affichage du texte': 'Text display', 'Fiabilité': 'Reliability', 'Cache': 'Cache', 'Sécurité et confidentialité': 'Security and privacy'
    },
    options: {  reader: { vision: 'Vision (the model reads the images)', auto: 'Auto (best local OCR)', hybrid: 'Hybrid (local OCR + Vision)', mangaocr: 'manga-ocr (Japanese only)', paddle: 'PaddleOCR (12 languages)', ocr: 'Tesseract (light, bundled with the extension)' },
      ocrLang: { eng: 'English', fra: 'French', por: 'Portuguese (incl. Brazilian)', ita: 'Italian', ind: 'Indonesian', tur: 'Turkish', rus: 'Russian', zho: 'Chinese', jpn: 'Japanese', kor: 'Korean', spa: 'Spanish', vie: 'Vietnamese (read by Tesseract)' },
      ocrJpnDirection: { auto: 'Automatic', vertical: 'Vertical', horizontal: 'Horizontal' }
     },
    items: {
      reader: ['Text reader', 'Vision: the model reads the images (it needs vision). The other readers read the text inside the extension and the model only receives text, so any model works. Auto: picks the best local reader for the language (manga-ocr for Japanese, PaddleOCR otherwise) and falls back to another local reader when its models are missing. Hybrid: reads first with local OCR (like Auto), then has the model re-read empty, failed or low-confidence bubbles (the model needs vision). manga-ocr: Japanese only, the most accurate for manga. PaddleOCR: twelve languages (Vietnamese is read by Tesseract). Tesseract: English, Vietnamese, Japanese, Korean, light and bundled with the extension.'],
      ocrMinConf: ['Minimum confidence of local OCR', 'Text read with a lower confidence is ignored (avoids translating noise on the artwork). Lower: more text read, with more mistakes. Only applies to local OCR.'],
      maxInflight: ['Pages processed in parallel', 'While the model reads one page, the next one is detected at the same time. Each page in progress keeps its image in memory: at 1, it is the lightest on RAM.'],
      ocrConcurrency: ['Bubbles read in parallel', 'Number of bubbles read at the same time. At 1, it is the lightest. Applies to all readers: in Vision mode, higher is only faster if your server accepts several requests at once (server setting) and your graphics memory can keep up; with local readers, it sets how many bubbles are processed at the same time (Tesseract opens several workers).'],
      aheadPages: ['Pages translated in advance', 'Number of pages after the one you are reading. 500 means the whole chapter. The higher it is, the more continuously the model works.'],
      behindPages: ['Previous pages kept', 'Translated last, in case you scroll back up.'],
      ocrMode: ['Reading mode', 'By sheets: several bubbles per request, far fewer calls to the model. Bubble by bubble: slower, useful if the model makes mistakes on sheets.'],
      batchMax: ['Bubbles per sheet', 'Maximum number of bubbles grouped in one image sent to the model.'],
      cropSize: ['Crop size', 'Long side of each bubble sent to the model. Larger: finer reading, but slower and heavier.'],
      minScore: ['Detection sensitivity (threshold)', 'Lower: more bubbles detected, with a risk of false detections. Higher: only the sure bubbles.'],
      translateFree: ['Translate text outside bubbles', 'Captions, sound effects and text placed directly on the artwork.'],
      minPageW: ['Minimum page width', 'Smaller images (icons, thumbnails, banners) are ignored.'],
      minPageH: ['Minimum page height', 'Webtoon slices can be short: lower this value if some are not translated.'],
      chunk: ['Bubbles per translation request', 'More bubbles per request gives more consistency between them, but longer answers.'],
      contextLines: ['Context lines', 'Number of already translated lines sent to the model to keep names and tone. 0 disables context.'],
      promptBoost: ['Prompt reinforcement', 'Adds consistency instructions (names, tone, pronouns), OCR error correction and bounded context, within the same model request: no extra call. Turn off to return to the simple prompt.'],
      temperature: ['Creativity (temperature)', 'Low = faithful and stable. High = freer, but less consistent.'],
      fontMax: ['Maximum text size', 'Cap, measured on a page 1000 px wide. Prevents huge text in large bubbles.'],
      fontSafety: ['Comfort margin', '1 = the text fills the bubble. Lower = more space around the text.'],
      pageTimeoutS: ['Maximum time per page', 'Beyond this, the page is abandoned then retried.'],
      llmTimeoutS: ['Maximum time per model request', 'Beyond this, the request is cut off (blocked model or endless generation).'],
      maxTries: ['Attempts per page', 'Number of tries before skipping a page that fails.'],
      retryDelayS: ['Wait before retrying', 'The delay increases with each attempt.'],
      cacheMax: ['Pages kept in memory', 'Results kept during the session. Lower this to save RAM.'],
      dbMax: ['Pages kept on disk', 'Beyond this, the disk cache is cleared entirely when the engine starts.'],
      corsFallback: ['Direct reading of protected images', 'When a site refuses downloads by the extension (HTTP 403), the image is reloaded from the page itself. Anonymous (no cookies) and limited to that tab. Turn off to forbid it.'],
      allowLan: ['Allow images from the local network', 'Off by default: images hosted on localhost or a private network (192.168.x.x…) are refused. Turn on only for a self-hosted reader you trust.'],
      cacheDays: ['Cache retention', 'Number of days translations are kept on disk. 0 turns the disk cache off. The cache is never used in private browsing.'],
      ocrLang: ['Language read by local OCR', 'Language of the text on the pages (the original manga, manhwa or webtoon language), for Tesseract and PaddleOCR. It is not guessed: pick the one you read. You can also choose it in the popup.'],
      ocrJpnDirection: ['Japanese text direction', 'Automatic: vertical text if the area is taller than wide. If Japanese bubbles come out as scrambled text, force the direction (most manga are vertical). Only applies to local OCR in Japanese.']
    
    }
  };
  // Adresse d'un serveur de modèle (LM Studio, Ollama ou compatible OpenAI) : normalise l'adresse et
  // déduit la permission d'hôte à demander. Les motifs de permission ignorent le port :
  // http://192.168.1.50:1234 demande http://192.168.1.50/* (tous les ports de cet hôte).
  function serverInfo(raw) {
    const bad = 'Adresse de serveur invalide : utilise une adresse http:// ou https:// complète.';
    const input = String(raw ?? '').trim();
    if (!input) return { ok: false, error: bad };
    let u;
    try { u = new URL(input); } catch { return { ok: false, error: bad }; }
    if (!/^https?:$/.test(u.protocol) || !u.hostname) return { ok: false, error: bad };
    const hostname = u.hostname.toLowerCase();
    // Les motifs de permission n'acceptent pas les adresses IPv6 entre crochets : on l'explique clairement.
    if (hostname.startsWith('[')) return { ok: false, error: "Adresse IPv6 non prise en charge : utilise l'adresse IPv4 ou le nom de machine du serveur." };
    const covered = hostname === 'localhost' || hostname === '127.0.0.1'; // déjà dans host_permissions
    return {
      ok: true, input, base: input.replace(/\/+$/, ''), origin: u.origin, protocol: u.protocol, hostname,
      pattern: `${u.protocol}//${hostname}/*`, covered, needsPermission: !covered
    };
  }

  const text = (s, field, lang) => (lang === 'en' ? EN.items[s.key]?.[field === 'label' ? 0 : 1] : null) ?? s[field];
  const groupName = (g, lang) => (lang === 'en' ? EN.groups[g] : null) ?? g;
  const optionLabel = (s, o, lang) => (lang === 'en' ? EN.options[s.key]?.[o.value] : null) ?? o.label;

  return { SCHEMA, DEFAULTS, PRESETS, normalize, text, groupName, optionLabel, FONT_KEYS, isFont, serverInfo };
})();