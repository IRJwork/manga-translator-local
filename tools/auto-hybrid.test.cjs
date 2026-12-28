const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const SRC = (p) => path.join(__dirname, '..', 'src', p);
const ROOT = path.join(__dirname, '..');

// ---------- 1. Chaînes Auto / Hybride, packs nécessaires, aiguillage readers.js ----------
test('Auto / Hybride : chaînes par langue, packs et repli des lecteurs locaux', async () => {
  globalThis.chrome = { runtime: { getURL: (p) => 'file:///x/' + p } };
  require(SRC('shared/ocr-langs.js'));
  const L = MTL_LANGS;
  assert.deepStrictEqual(L.READER_LANGS.auto, L.READER_LANGS.paddle, 'Auto gère les 12 langues de PaddleOCR');
  assert.deepStrictEqual(L.READER_LANGS.hybrid, L.READER_LANGS.paddle, 'Hybride gère les 12 langues de PaddleOCR');
  assert.deepStrictEqual(L.autoChain('jpn'), ['mangaocr', 'paddle', 'ocr']);
  assert.deepStrictEqual(L.autoChain('kor'), ['paddle', 'ocr']);
  assert.deepStrictEqual(L.autoChain('vie'), ['ocr']);
  assert.deepStrictEqual(L.autoChain('zho'), ['paddle']);
  assert.deepStrictEqual(L.autoChain('rus'), ['paddle']);
  assert.deepStrictEqual(L.autoChain('fra'), ['paddle', 'ocr']);
  assert.deepStrictEqual(L.autoChain('spa'), ['paddle', 'ocr']);

  require(SRC('shared/ocr-models.js'));
  const neededPacks = MTLPACKS.neededPacks.bind(MTLPACKS);
  const nm = (...a) => neededPacks(...a).join('+');
  assert.strictEqual(nm('auto', 'jpn', 'auto'), 'mangaocr', 'Auto japonais : manga-ocr en premier');
  assert.strictEqual(nm('hybrid', 'fra', 'auto'), 'paddle-det+paddle-latin', 'Hybride : packs du meilleur lecteur local');
  assert.strictEqual(nm('auto', 'vie', 'auto'), 'tess-vie', 'Auto vietnamien : Tesseract');
  assert.strictEqual(nm('auto', 'kor', 'auto'), 'paddle-det+paddle-korean', 'Auto coréen : PaddleOCR');
  assert.strictEqual(nm('auto', 'zho', 'auto'), 'paddle-det+paddle-zhja', 'Auto chinois : PaddleOCR');

  // Disponibilité simulée des packs (les vrais neededPacks restent utilisés)
  const avail = new Set();
  globalThis.MTLPACKS = {
    neededPacks,
    info: async (ids) => ids.map((id) => ({ id, label: id, installed: avail.has(id), bundled: false, known: true, size: 1, unsure: false, absent: false, unknownFiles: [] })),
  };
  const calls = [];
  const mk = (name, impl) => ({
    readAll: async (bmp, regs, opts) => {
      calls.push(name + (opts.lang ? ':' + opts.lang : ''));
      if (impl) return impl(bmp, regs, opts);
      return { texts: regs.map((_, i) => name + i), failures: 0, scores: regs.map(() => 85), failed: regs.map(() => false) };
    },
    preload: async () => { calls.push('preload:' + name); },
  });
  globalThis.MTL_OCR = mk('ocr');
  globalThis.MTL_PADDLE = mk('paddle');
  globalThis.MTL_MANGAOCR = mk('mangaocr');
  require(SRC('engine/readers.js'));
  const read = (mode, lang) => MTL_READERS.readAll(mode, {}, [{}, {}], { lang });
  const setAvail = (...ids) => { avail.clear(); ids.forEach((x) => avail.add(x)); MTL_READERS.reset(); calls.length = 0; };

  setAvail('mangaocr', 'paddle-det', 'paddle-zhja', 'tess-jpn', 'tess-eng');
  let r = await read('auto', 'jpn');
  assert.deepStrictEqual(calls, ['mangaocr'], 'Auto japonais : manga-ocr prioritaire');
  assert.deepStrictEqual(Array.from(r.scores), [85, 85]);
  assert.deepStrictEqual(Array.from(r.failed), [false, false]);

  setAvail('paddle-det', 'paddle-zhja', 'tess-jpn', 'tess-eng');
  await read('auto', 'jpn');
  assert.deepStrictEqual(calls, ['paddle:jpn'], 'Auto japonais sans manga-ocr : PaddleOCR');

  setAvail('tess-jpn');
  await read('auto', 'jpn');
  assert.deepStrictEqual(calls, ['ocr:jpn'], 'Auto japonais sans PaddleOCR : Tesseract');

  // Une panne totale du lecteur préféré passe au suivant ; AbortError ne déclenche pas de repli
  setAvail('mangaocr', 'paddle-det', 'paddle-zhja', 'tess-jpn');
  const origManga = globalThis.MTL_MANGAOCR.readAll;
  globalThis.MTL_MANGAOCR.readAll = async () => { calls.push('mangaocr-fail'); throw new Error('panne'); };
  r = await read('auto', 'jpn');
  assert.deepStrictEqual(calls, ['mangaocr-fail', 'paddle:jpn'], 'Auto : repli après panne');
  assert.strictEqual(r.texts[0], 'paddle0');
  globalThis.MTL_MANGAOCR.readAll = async () => { calls.push('mangaocr-abort'); const e = new Error('stop'); e.name = 'AbortError'; throw e; };
  calls.length = 0;
  await assert.rejects(() => read('auto', 'jpn'), (e) => e.name === 'AbortError');
  assert.deepStrictEqual(calls, ['mangaocr-abort'], 'annulation : pas de repli');
  globalThis.MTL_MANGAOCR.readAll = origManga;

  // Langue sans Tesseract (chinois) : PaddleOCR seulement
  setAvail('tess-eng');
  await assert.rejects(() => read('auto', 'zho'), /aucun lecteur disponible/);
  assert.strictEqual(calls.length, 0);

  // Vietnamien : Tesseract, en Auto comme en Hybride
  setAvail('tess-vie');
  await read('hybrid', 'vie');
  assert.deepStrictEqual(calls, ['ocr:vie']);
  setAvail('mangaocr');
  await read('hybrid', 'jpn');
  assert.deepStrictEqual(calls, ['mangaocr'], 'Hybride utilise la même chaîne que Auto');

  // Préchargement du premier lecteur disponible
  setAvail('paddle-det', 'paddle-zhja', 'tess-jpn');
  await MTL_READERS.preload('auto', 'jpn', 'auto', 2);
  assert.deepStrictEqual(calls, ['preload:paddle']);

  // Le cache de disponibilité est oublié par reset()
  setAvail('mangaocr');
  await read('auto', 'jpn');
  avail.clear(); ['paddle-det', 'paddle-zhja', 'tess-jpn'].forEach((x) => avail.add(x));
  calls.length = 0;
  await read('auto', 'jpn');
  assert.deepStrictEqual(calls, ['mangaocr'], 'sans reset : disponibilité en cache');
  MTL_READERS.reset(); calls.length = 0;
  await read('auto', 'jpn');
  assert.deepStrictEqual(calls, ['paddle:jpn'], 'après reset : nouveau lecteur disponible');

  // Normalisation : scores et failed conservés
  setAvail('mangaocr');
  const origM2 = globalThis.MTL_MANGAOCR.readAll;
  globalThis.MTL_MANGAOCR.readAll = async () => ({ texts: ['a', '', 'c'], failures: 1, scores: [90, 20, 40], failed: [false, true, false] });
  r = await MTL_READERS.readAll('auto', {}, [{}, {}, {}], { lang: 'jpn' });
  assert.deepStrictEqual(Array.from(r.texts), ['a', '', 'c']);
  assert.deepStrictEqual(Array.from(r.scores), [90, 20, 40]);
  assert.deepStrictEqual(Array.from(r.failed), [false, true, false]);
  assert.strictEqual(r.failures, 1);
  globalThis.MTL_MANGAOCR.readAll = origM2;
});

// ---------- 2. Hybride dans le moteur : relecture Vision des bulles douteuses ----------
test('Hybride (moteur) : bulles faibles relues par Vision, texte local conservé si Vision ne rend rien, repli complet si OCR absent', async () => {
  const listeners = [];
  globalThis.chrome = {
    runtime: {
      getURL: (p) => 'chrome-extension://test/' + p,
      onMessage: { addListener: (fn) => listeners.push(fn) },
      sendMessage: async () => ({ ok: true }),
    },
  };
  globalThis.self = { crossOriginIsolated: false, addEventListener() {} };
  globalThis.MTLPACKS = { onEvent: null, start() {}, cancel() {}, state() { return {}; } };
  globalThis.MTL_EVENT_PAGE = true;
  class OffscreenCanvas {
    constructor(w, h) { this.width = w; this.height = h; }
    getContext() {
      return {
        imageSmoothingQuality: '', fillStyle: '', font: '', textBaseline: '', strokeStyle: '',
        drawImage() {}, fillRect() {}, fillText() {}, stroke() {}, beginPath() {}, moveTo() {}, lineTo() {}, putImageData() {},
        getImageData(x, y, w, h) { return { data: new Uint8ClampedArray(w * h * 4) }; },
      };
    }
    async convertToBlob() { return { size: 4, type: 'image/jpeg' }; }
  }
  globalThis.OffscreenCanvas = OffscreenCanvas;
  globalThis.createImageBitmap = async () => ({ width: 400, height: 400, close() {} });
  globalThis.FileReader = class {
    readAsDataURL() { this.result = 'data:image/jpeg;base64,AAAA'; setTimeout(() => this.onload && this.onload(), 0); }
  };
  globalThis.ort = {
    env: { wasm: { wasmPaths: '', numThreads: 1 } },
    Tensor: class Tensor { constructor(type, data, dims) { this.type = type; this.data = data; this.dims = dims; } },
    InferenceSession: {
      create: async () => ({
        inputNames: ['a', 'b'], outputNames: ['labels', 'boxes', 'scores'],
        run: async () => ({
          labels: { data: [1, 1, 1] },
          boxes: { data: [100, 20, 240, 70, 100, 130, 240, 180, 100, 240, 240, 290] },
          scores: { data: [0.9, 0.9, 0.9] },
        }),
      }),
    },
  };
  globalThis.MTLMODEL = { getFile: async () => ({ arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer }) };

  const localState = { available: true };
  const localCalls = [];
  globalThis.MTL_READERS = {
    preload: async () => {},
    readAll: async (mode, bmp, regs, opts) => {
      localCalls.push({ mode, opts });
      if (!localState.available) throw new Error('OCR local : aucun lecteur disponible pour « x »');
      if (regs.length !== 3) throw new Error('3 bulles attendues, reçu ' + regs.length);
      return { texts: ['STRONG', 'LOCAL_WEAK', ''], failures: 1, scores: [95, 55, 0], failed: [false, false, true] };
    },
  };

  const st = { chatCalls: [], ocrReplies: [] };
  const parseBody = (body) => { try { return JSON.parse(body); } catch { return null; } };
  const replyFor = (body) => {
    if (body.response_format?.json_schema?.name === 'translations') {
      const user = JSON.parse(body.messages[1].content);
      return JSON.stringify({ translations: user.items.map((it) => ({ id: it.id, translation: 'T(' + it.text + ')' })) });
    }
    if (Array.isArray(body.messages?.[0]?.content)) return st.ocrReplies.length ? st.ocrReplies.shift() : 'VISION';
    return 'HELLO';
  };
  globalThis.fetch = async (url, opts = {}) => {
    if (/\/v1\/chat\/completions$/.test(url)) {
      const body = parseBody(opts.body);
      st.chatCalls.push({ body, signal: opts.signal });
      return await new Promise((resolve, reject) => {
        const onAbort = () => reject(new DOMException('Aborted', 'AbortError'));
        if (opts.signal?.aborted) return onAbort();
        opts.signal?.addEventListener('abort', onAbort, { once: true });
        setTimeout(() => {
          opts.signal?.removeEventListener('abort', onAbort);
          resolve({ ok: true, async json() { return { choices: [{ message: { content: replyFor(body) } }] }; } });
        }, 2);
      });
    }
    const bytes = new TextEncoder().encode(url);
    return {
      ok: true, status: 200, headers: { get: () => null },
      async blob() { return { size: bytes.length, async arrayBuffer() { return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength); } }; },
    };
  };

  const origLog = console.log, origWarn = console.warn;
  console.log = () => {}; console.warn = () => {};
  try {
    vm.runInThisContext(fs.readFileSync(path.join(ROOT, 'src/shared/config.js'), 'utf8'), { filename: 'config.js' });
    globalThis.MTLI = { tr: (s) => s };
    vm.runInThisContext(fs.readFileSync(path.join(ROOT, 'src/engine/offscreen.js'), 'utf8'), { filename: 'offscreen.js' });
    const onMsg = listeners[0];
    const send = (msg) => new Promise((resolve, reject) => {
      let done = false;
      const doneOnce = (v) => { if (!done) { done = true; resolve(v); } };
      try { const ret = onMsg(msg, { tab: { id: 1 }, frameId: 0 }, doneOnce); if (!ret && !done) doneOnce(undefined); } catch (e) { reject(e); }
    });
    const settings = (reader) => ({
      baseUrl: 'http://localhost:1234', model: '', targetLang: 'français', glossary: '',
      fontScale: '1', fontFamily: 'comic', incognito: true,
      advanced: { reader, ocrMode: 'single', llmTimeoutS: 20, ocrConcurrency: 1 },
    });
    const ocrCalls = () => st.chatCalls.filter((c) => Array.isArray(c.body?.messages?.[0]?.content));

    // 1. OCR local partiel : bulle forte conservée, bulle faible relue (EMPTY -> texte local gardé), bulle en échec relue (VISION_FIX)
    st.chatCalls = []; st.ocrReplies = ['EMPTY', 'VISION_FIX'];
    let r = await send({ type: 'OFFSCREEN_TRANSLATE', reqId: 'h:1', clientId: 'H1', url: 'https://img.test/h1.jpg', settings: settings('hybrid') });
    assert.ok(r.ok, 'page hybride traduite : ' + JSON.stringify(r));
    assert.deepStrictEqual(r.bubbles.map((b) => b.translation), ['T(STRONG)', 'T(LOCAL_WEAK)', 'T(VISION_FIX)']);
    assert.strictEqual(ocrCalls().length, 2, 'seules les 2 bulles faibles/échouées sont relues par Vision');
    assert.strictEqual(localCalls[0].mode, 'auto', 'Hybride utilise l’OCR local Auto');
    assert.strictEqual(localCalls[0].opts.concurrency, 1, 'options du lecteur transmises');

    // 2. Aucun modèle local : toutes les bulles passent par Vision
    localState.available = false;
    st.chatCalls = []; st.ocrReplies = ['A', 'B', 'C'];
    r = await send({ type: 'OFFSCREEN_TRANSLATE', reqId: 'h:2', clientId: 'H2', url: 'https://img.test/h2.jpg', settings: settings('hybrid') });
    assert.ok(r.ok, 'page hybride sans OCR local traduite : ' + JSON.stringify(r));
    assert.deepStrictEqual(r.bubbles.map((b) => b.translation), ['T(A)', 'T(B)', 'T(C)']);
    assert.strictEqual(ocrCalls().length, 3, 'toutes les bulles relues par Vision');
  } finally {
    console.log = origLog; console.warn = origWarn;
  }
});
