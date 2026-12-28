const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const SRC = (p) => path.join(__dirname, '..', 'src', p);
const ok = (c, m) => assert.ok(c, m);
globalThis.chrome = { runtime: { getURL: (p) => 'file:///x/' + p } };
require(SRC('shared/ocr-langs.js'));
const L = MTL_LANGS;
// 1. cohérence de la table des langues
ok(L.READER_LANGS.paddle.length === 12 && L.READER_LANGS.paddle.includes('spa') && L.READER_LANGS.paddle.includes('vie'), 'PaddleOCR : 12 langues, avec espagnol et vietnamien (' + L.READER_LANGS.paddle.join(' ') + ')');
ok(L.READER_LANGS.ocr.join() === 'eng,vie,jpn,kor', 'Tesseract : ' + L.READER_LANGS.ocr.join(' '));
ok(Object.values(L.READER_LANGS).flat().every((c) => L.LABELS[c]), 'chaque langue de chaque lecteur a un libellé');
const paddleLangs = new Set(L.READER_LANGS.paddle), covered = new Set([...Object.keys(L.PADDLE_GROUP), ...L.VIA_TESSERACT]);
ok(paddleLangs.size === covered.size && [...paddleLangs].every((c) => covered.has(c)), 'chaque langue de PaddleOCR a soit un groupe de modèle, soit une lecture par Tesseract');
ok(L.PADDLE_GROUP.spa === 'latin' && !('vie' in L.PADDLE_GROUP) && L.VIA_TESSERACT.every((c) => L.READER_LANGS.ocr.includes(c)), 'espagnol : groupe latin ; vietnamien : pas de modèle PaddleOCR, et bien lisible par Tesseract');
// 2. lots nécessaires
require(SRC('shared/ocr-models.js')); const P = MTLPACKS; const nm = (...a) => P.neededPacks(...a).join('+');
ok(nm('paddle', 'spa') === 'paddle-det+paddle-latin', 'PaddleOCR espagnol : détecteur + groupe latin (aucun nouveau modèle à télécharger si le français est déjà installé)');
ok(nm('paddle', 'vie') === 'tess-vie' && nm('ocr', 'vie') === 'tess-vie', 'vietnamien (PaddleOCR ou Tesseract) : données Tesseract vie seulement (0,5 Mo)');
ok(nm('ocr', 'eng') === 'tess-eng' && nm('paddle', 'jpn', 'auto') === 'paddle-det+paddle-zhja+tess-jpn' && nm('ocr', 'kor') === 'tess-kor', 'langues existantes inchangées');
ok(P.PACKS['tess-vie'] && P.family('ocr').includes('tess-vie') && P.family('paddle').every((id) => id.startsWith('paddle-')), 'lot tess-vie rattaché à la famille Tesseract (suppression, liste)');
// 3. PaddleOCR : délégation du vietnamien à Tesseract, espagnol vers le groupe latin
const calls = []; globalThis.MTL_OCR = { readAll: async (b, r, o) => { calls.push('ocr:' + JSON.stringify(o)); return { texts: r.map(() => 'texte'), failures: 0 }; }, preload: async (l) => { calls.push('preload:' + l); }, internals: {} };
globalThis.ort = {}; globalThis.OffscreenCanvas = class {};
require(SRC('engine/paddle-ocr.js'));
test('langues, lots demandés, vietnamien confié à Tesseract, espagnol, aiguillage', async () => {
  const r = await MTL_PADDLE.readAll({ width: 10, height: 10 }, [{ box: [0, 0, 9, 9] }], { lang: 'vie', minConf: 40 });
  ok(calls[0] === 'ocr:{"minConf":40,"lang":"vie"}' && r.texts[0] === 'texte', 'PaddleOCR + vietnamien : la lecture est confiée à Tesseract avec lang=vie');
  await MTL_PADDLE.preload('vie'); ok(calls[1] === 'preload:vie', 'préchargement du vietnamien : celui de Tesseract');
  ok(MTL_PADDLE.internals.GROUP_OF.spa === 'latin', 'espagnol : lu avec le modèle latin');
  delete globalThis.MTL_OCR; let err = ''; try { await MTL_PADDLE.readAll({}, [{ box: [0, 0, 9, 9] }], { lang: 'vie' }); } catch (e) { err = e.message; }
  ok(/lue par Tesseract.*ocr-local\.js/.test(err), 'sans ocr-local.js : message clair (« ' + err.slice(0, 70) + '… »)');
  // 4. aiguillage readers.js
  globalThis.MTL_OCR = { readAll: async () => ({ texts: [], failures: 0 }) };
  require(SRC('engine/readers.js')); let seen = null; const orig = MTL_PADDLE.readAll; MTL_PADDLE.readAll = async (b, r, o) => { seen = o.lang; return { texts: [], failures: 0 }; };
  await MTL_READERS.readAll('paddle', {}, [], { lang: 'vie' }); ok(seen === 'vie', 'readers.js : PaddleOCR accepte « vie » sans la remplacer');
  await MTL_READERS.readAll('paddle', {}, [], { lang: 'spa' }); ok(seen === 'spa', 'readers.js : PaddleOCR accepte « spa »');
  let warn = ''; const w = console.warn; console.warn = (m) => (warn = m); globalThis.MTL_OCR.readAll = async (b, r, o) => { seen = o.lang; return { texts: [], failures: 0 }; };
  await MTL_READERS.readAll('ocr', {}, [], { lang: 'spa' }); console.warn = w;
  ok(seen === 'eng' && /ne gère pas la langue « spa »/.test(warn), 'Tesseract + espagnol (réglage venu de la page d\'options) : repli sur « eng » avec avertissement');
});
