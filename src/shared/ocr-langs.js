// Langues lisibles par les lecteurs de texte locaux, et langues gérées par chaque lecteur.
// Données seulement : chargé par le popup, le moteur (offscreen / page de fond Firefox) et l'aiguillage readers.js.
globalThis.MTL_LANGS = (() => {
  // Libellés : même style que la liste « Langue de traduction » du popup (nom natif · nom français)
  const LABELS = {
    eng: 'English · anglais',
    fra: 'Français',
    spa: 'Español · espagnol',
    por: 'Português · portugais',          // portugais, brésilien compris
    ita: 'Italiano · italien',
    ind: 'Bahasa Indonesia · indonésien',
    tur: 'Türkçe · turc',
    vie: 'Tiếng Việt · vietnamien',
    rus: 'Русский · russe',
    zho: '中文 · chinois',                  // simplifié et traditionnel
    jpn: '日本語 · japonais',
    kor: '한국어 · coréen'
  };
  const READER_LANGS = {
    vision: [],                             // le modèle lit les images : pas de langue à choisir
    auto: ['eng', 'fra', 'spa', 'por', 'ita', 'ind', 'tur', 'vie', 'rus', 'zho', 'jpn', 'kor'], // meilleur lecteur local selon la langue
    hybrid: ['eng', 'fra', 'spa', 'por', 'ita', 'ind', 'tur', 'vie', 'rus', 'zho', 'jpn', 'kor'], // OCR local puis relecture Vision
    mangaocr: ['jpn'],                      // japonais seulement
    paddle: ['eng', 'fra', 'spa', 'por', 'ita', 'ind', 'tur', 'vie', 'rus', 'zho', 'jpn', 'kor'],
    ocr: ['eng', 'vie', 'jpn', 'kor']       // Tesseract : les données de langue disponibles
  };
  // PaddleOCR : modèle de lecture utilisé pour chaque langue (partagé par le moteur et le gestionnaire de modèles)
  const PADDLE_GROUP = { eng: 'latin', fra: 'latin', spa: 'latin', por: 'latin', ita: 'latin', ind: 'latin', tur: 'latin', rus: 'eslav', zho: 'zhja', jpn: 'zhja', kor: 'korean' };
  // Langues proposées avec PaddleOCR mais lues par Tesseract : le modèle latin de PaddleOCR ne contient que 56 des 146 formes
  // de lettres vietnamiennes (les voyelles à tons manquent presque toutes), il ne peut donc pas les écrire.
  const VIA_TESSERACT = ['vie'];
  // Mode Auto : lecteurs locaux essayés dans l'ordre du meilleur au secours, selon la langue du texte.
  // Le premier lecteur dont les modèles sont installés (ou embarqués) est utilisé ; les suivants prennent le relais
  // s'il échoue. Le vietnamien est lu par Tesseract directement ; chinois et russe n'ont que PaddleOCR.
  const AUTO_CHAIN = {
    jpn: ['mangaocr', 'paddle', 'ocr'],
    kor: ['paddle', 'ocr'],
    vie: ['ocr'],
    zho: ['paddle'],
    rus: ['paddle'],
    eng: ['paddle', 'ocr'], fra: ['paddle', 'ocr'], spa: ['paddle', 'ocr'], por: ['paddle', 'ocr'],
    ita: ['paddle', 'ocr'], ind: ['paddle', 'ocr'], tur: ['paddle', 'ocr']
  };
  const autoChain = (lang) => AUTO_CHAIN[lang] || ['paddle', 'ocr'];
  return { LABELS, READER_LANGS, PADDLE_GROUP, VIA_TESSERACT, AUTO_CHAIN, autoChain, CODES: Object.keys(LABELS) };
})();
