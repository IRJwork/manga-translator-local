const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const SRC = (p) => path.join(__dirname, '..', 'src', p);
const ok = (c, m) => assert.ok(c, m);
require('fake-indexeddb/auto'); require(SRC('shared/sha256.js'));
const crypto = require('crypto'); const fs = require('fs'); const { JSDOM } = require('jsdom');
const STATIC = fs.readFileSync(path.join(__dirname, 'fixtures', 'options-section.html'), 'utf8');
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const tick = (ms = 40) => new Promise((r) => setTimeout(r, ms));
const FILES = { 'paddle/det.onnx': 4, 'paddle/rec-latin.onnx': 7, 'paddle/dict-latin.txt': 0.01, 'paddle/rec-eslav.onnx': 7, 'paddle/dict-eslav.txt': 0.01, 'paddle/rec-zh-ja.onnx': 16, 'paddle/dict-zh-ja.txt': 0.07, 'paddle/rec-ko.onnx': 13, 'paddle/dict-ko.txt': 0.05,
  'mangaocr/encoder_model.onnx': 22, 'mangaocr/decoder_model.onnx': 118, 'mangaocr/vocab.txt': 0.03, 'tesseract/eng.traineddata': 4, 'tesseract/jpn.traineddata': 2.4, 'tesseract/jpn_vert.traineddata': 3, 'tesseract/kor.traineddata': 1.7, 'tesseract/vie.traineddata': 0.53 };
const data = {}; const MAN = { version: 1, generated: '2026-12-01', files: {} };
for (const [id, mb] of Object.entries(FILES)) { const b = crypto.randomBytes(Math.max(64, Math.round(mb * 1000))); data[id] = b; MAN.files[id] = { url: 'https://models.test/' + id, size: b.length, sha256: sha(b) }; }
const BIG = { ...MAN, files: Object.fromEntries(Object.entries(MAN.files).map(([id, f]) => [id, { ...f, size: Math.round(FILES[id] * 1048576) }])) };
const IDLE = { state: 'idle', received: 0, total: 0, error: '', runs: 0 };

function boot({ lang = 'fr', staticHtml = true, manifest = true, lib = {}, big = false, st = IDLE } = {}) {
  const dom = new JSDOM('<!doctype html><html lang="' + lang + '"><head></head><body><main><section class="group" id="detector"><h2>Modèle de détection</h2></section>' + (staticHtml ? STATIC : '') + '<section class="group" id="cache"><h2>Cache</h2></section></main></body></html>');
  globalThis.document = dom.window.document; globalThis.MutationObserver = dom.window.MutationObserver;
  const ctx = { sent: [], st, perm: true, dom };
  globalThis.chrome = { i18n: { getUILanguage: () => lang }, runtime: { getURL: (p) => 'file:///x/' + p, sendMessage: async (m) => { ctx.sent.push(m.type + (m.packs ? ':' + m.packs.join('+') : '')); return m.type === 'PACK_STATE' ? ctx.st : { ok: true }; } },
    permissions: { request: () => { ctx.sent.push('request'); return Promise.resolve(ctx.perm); } } };
  globalThis.fetch = async (u) => {
    if (u.startsWith('file:')) {
      const path = u.replace('file:///x/', '');
      if (path === 'ocr-models.manifest.json' || path === 'assets/ocr-models.manifest.json') return manifest ? new Response(JSON.stringify(big ? BIG : MAN)) : new Response(null, { status: 404 });
      if (lib.all === 'empty') return new Response(new Uint8Array(0), { status: 200 });   // faux « OK » de Firefox
      if (lib[path] === true) return new Response(new Uint8Array([1, 2, 3]));
      return new Response(null, { status: 404 });
    }
    const d = data[new URL(u).pathname.slice(1)]; return d ? new Response(d) : new Response(null, { status: 404 });
  };
  delete globalThis.MTLPACKS; delete globalThis.MTL_OPTIONS_PACKS;
  for (const f of ['shared/ocr-langs.js', 'shared/ocr-models.js', 'ui/options/options-packs.js']) { delete require.cache[require.resolve(SRC(f))]; require(SRC(f)); }
  ctx.$ = (s) => document.querySelector(s); ctx.$$ = (s) => [...document.querySelectorAll(s)];
  ctx.row = (id) => document.getElementById('pkrow-' + id);
  ctx.wait = async () => { await MTL_OPTIONS_PACKS.refresh(); await tick(); await MTL_OPTIONS_PACKS.refresh(); await tick(); };
  return ctx;
}
const wait = async () => { while (['downloading', 'verifying'].includes(MTLPACKS.state().state)) await tick(15); };
const eng = Object.fromEntries(['tesseract.min.js', 'worker.min.js', 'tesseract-core-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js'].map((f) => ['lib/tesseract/' + f, true]));

test('page d\'options : section des modèles (état, téléchargement, suppression, langue)', { timeout: 60000 }, async () => {
  // 0. balisage : la section reste à sa place dans options.html (entre « détecteur » et « cache »), data-keep présent
  let c = boot(); await c.wait();
  const kids = [...c.$('main').children].map((e) => e.id);
  ok(kids.join() === 'detector,mtl-packs,cache' && c.$('#mtl-packs').hasAttribute('data-keep'), 'la section reste à sa place dans options.html (' + kids.join(' › ') + '), protégée de la traduction automatique (data-keep)');
  ok(c.$('#pkDelAll') && !c.$('#pkDelAll').hidden && c.$('#pkDelAll').disabled && /Tout supprimer \(0 Mo\)/.test(c.$('#pkDelAll').textContent), 'bouton « Tout supprimer » toujours visible (désactivé tant que rien n\'est installé)');
  c = boot({ staticHtml: false }); await c.wait();
  ok(c.$('#pkList') && c.$$('#pkList .row').length === 10 && c.$('main').lastElementChild.id === 'mtl-packs', 'sans balisage dans la page : la section est créée à la fin de <main> avec la même structure');
  // 1. liste absente
  c = boot({ manifest: false }); await c.wait();
  ok(/Absente de l'extension/.test(c.$('#pkManifestHint').textContent) && c.$$('.pk-get').length === 0 && /Indisponible/.test(c.row('paddle-det').textContent), 'liste absente : message clair, aucun bouton Télécharger, lots « Indisponible »');
  // 2. liste présente, rien d'installé, moteur Tesseract absent
  c = boot({ big: true }); await c.wait();
  ok(c.$$('#pkList .row').length === 10 && /Non installé/.test(c.row('paddle-latin').textContent) && c.$$('.pk-get').length === 10 && c.$$('.pk-del').length === 0, '10 lots listés « Non installé » (dont Tesseract · vietnamien), 10 boutons Télécharger, aucune suppression');
  ok(/Incomplet : lib\/tesseract\/tesseract\.min\.js, lib\/tesseract\/worker\.min\.js/.test(c.$('#pkEngineHint').textContent) && /17 fichiers/.test(c.$('#pkManifestHint').textContent), 'moteur absent signalé : ' + c.$('#pkEngineHint').textContent.slice(0, 80) + '… | liste : ' + c.$('#pkManifestHint').textContent);
  ok(/Non installé · 7 Mo/.test(c.row('paddle-latin').textContent) && /Non installé · 140 Mo/.test(c.row('mangaocr').textContent), 'tailles dans les lignes : « ' + c.row('paddle-latin').querySelector('.hint').textContent + ' », « ' + c.row('mangaocr').querySelector('.hint').textContent + ' »');
  // 3. faux « 200 OK » de Firefox
  c = boot({ lib: { all: 'empty' } }); await c.wait();
  ok(!/Fichiers de développement/.test(c.$('#pkList').textContent) && c.$$('.pk-get').length === 10 && /Incomplet/.test(c.$('#pkEngineHint').textContent), 'Firefox « 200 OK » vide : pas de faux « fichiers de développement »');
  // 4. vrais fichiers de développement
  c = boot({ lib: { ...eng, 'assets/models/paddle/rec-latin.onnx': true, 'assets/models/paddle/dict-latin.txt': true } }); await c.wait();
  ok(/présent/.test(c.$('#pkEngineHint').textContent) && /Fichiers de développement/.test(c.row('paddle-latin').textContent) && !c.row('paddle-latin').querySelector('.pk-del'), 'moteur présent ; fichiers réellement dans lib/ : « Fichiers de développement », pas de Supprimer');
  // 5. téléchargement et refus
  c = boot({ lib: eng }); await c.wait(); c.sent.length = 0;
  const click = c.row('paddle-latin').querySelector('.pk-get').onclick(); ok(c.sent[0] === 'request', 'Télécharger : la permission est demandée immédiatement'); await click;
  ok(c.sent.slice(0, 3).join() === 'request,ENSURE_OFFSCREEN,PACK_DOWNLOAD:paddle-latin', 'puis moteur réveillé et téléchargement du seul lot cliqué (' + c.sent.slice(0, 3).join(' → ') + ')');
  c.perm = false; c.sent.length = 0; await c.row('paddle-det').querySelector('.pk-get').onclick(); await tick();
  ok(!c.sent.includes('PACK_DOWNLOAD:paddle-det') && /refusé/.test(c.$('#pkNote').textContent), 'permission refusée : rien lancé, message dans la ligne d\'état');
  // 6. installation réelle, suppression en deux temps
  c = boot({ lib: eng }); await c.wait(); MTLPACKS.start(['paddle-latin', 'tess-eng']); await wait(); c.st = { ...IDLE, runs: 1 }; await c.wait();
  ok(/Installé/.test(c.row('paddle-latin').textContent) && c.$$('.pk-del').length === 2 && !c.$('#pkDelAll').disabled, 'après installation réelle : 2 lots « Installé », 2 boutons Supprimer, « Tout supprimer » actif');
  c.sent.length = 0; c.row('paddle-latin').querySelector('.pk-del').onclick();
  ok(c.row('paddle-latin').querySelector('.pk-del').textContent === 'Confirmer la suppression', 'premier clic : « Confirmer la suppression »');
  await MTL_OPTIONS_PACKS.refresh(); await tick(); await MTL_OPTIONS_PACKS.refresh(); await tick(3200);
  ok(c.row('paddle-latin').querySelector('.pk-del')?.textContent === 'Confirmer la suppression', 'une actualisation de la page n\'annule pas la confirmation en cours');
  c.row('paddle-latin').querySelector('.pk-del').onclick(); await tick(80); await c.wait();
  ok(/Non installé/.test(c.row('paddle-latin').textContent) && c.sent.includes('PACK_RESET') && /supprimés/.test(c.$('#pkNote').textContent) && /Installé/.test(c.row('tess-eng').textContent), 'second clic : lot supprimé (réellement), PACK_RESET envoyé, le reste intact');
  // 7. tout supprimer
  const all = c.$('#pkDelAll'); all.onclick(); ok(all.textContent === 'Confirmer la suppression', 'Tout supprimer : confirmation demandée'); all.onclick(); await tick(80); await c.wait();
  ok(c.$$('.pk-del').length === 0 && c.$('#pkDelAll').disabled && /Non installé/.test(c.row('tess-eng').textContent), 'tout supprimé : plus rien d\'installé, bouton désactivé mais toujours visible');
  // 8. téléchargement en cours
  c = boot({ lib: eng }); await c.wait(); MTLPACKS.start(['tess-kor']); await wait(); c.st = { state: 'downloading', received: 5 * 1048576, total: 20 * 1048576, error: '', runs: 1 }; await c.wait();
  ok(/Téléchargement… 25 % · 5 Mo \/ 20 Mo/.test(c.$('#pkProgress').textContent) && !c.$('#pkCancel').hidden && c.$$('.pk-del').length === 0 && c.$('#pkDelAll').disabled, 'en cours : « ' + c.$('#pkProgress').textContent + ' », Annuler visible, suppression bloquée');
  c.sent.length = 0; c.$('#pkCancel').onclick(); await tick(); ok(c.sent[0] === 'PACK_CANCEL', 'Annuler envoie PACK_CANCEL');
  // 9. langue : anglais au départ, puis changement EN DIRECT de la langue de la page (comme i18n.js)
  c = boot({ lang: 'en', lib: eng }); await c.wait();
  ok(/Text reader models/.test(c.$('#pkTitle').textContent) && /Not installed/.test(c.row('paddle-latin').textContent) && /Latin alphabet/.test(c.row('paddle-latin').textContent) && /Download/.test(c.row('paddle-latin').textContent), 'anglais : titre, statuts, noms des lots, boutons');
  document.documentElement.lang = 'fr'; await tick(60);
  ok(/Modèles des lecteurs de texte/.test(c.$('#pkTitle').textContent) && /Non installé/.test(c.row('paddle-latin').textContent) && /alphabet latin/.test(c.row('paddle-latin').textContent), 'changement de langue de la page en direct : la section passe au français sans rechargement');
});
