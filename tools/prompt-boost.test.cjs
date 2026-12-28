const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ROOT = path.join(__dirname, '..');

test('Renforcement du prompt : réglage désactivable, même appel, contexte borné et cache distinct', async () => {
  // ---------- 1. Réglage dans config.js (défaut actif, désactivable, traduit en anglais) ----------
  vm.runInThisContext(fs.readFileSync(path.join(ROOT, 'src/shared/config.js'), 'utf8'), { filename: 'config.js' });
  const MTL = globalThis.MTL;
  const schema = MTL.SCHEMA.find((s) => s.key === 'promptBoost');
  assert.ok(schema, 'le réglage promptBoost existe dans le schéma des options');
  assert.strictEqual(schema.type, 'bool');
  assert.strictEqual(schema.def, true, 'renforcement actif par défaut');
  assert.strictEqual(MTL.normalize({}).promptBoost, true);
  assert.strictEqual(MTL.normalize({ promptBoost: false }).promptBoost, false, 'désactivable');
  assert.strictEqual(MTL.text(schema, 'label', 'en'), 'Prompt reinforcement');
  assert.match(MTL.text(schema, 'hint', 'en'), /no extra call/i);
  assert.match(MTL.text(schema, 'hint', 'fr'), /aucun appel supplémentaire/i);

  // ---------- 2. Moteur : prompt renforcé dans le même appel, désactivation et invalidation du cache ----------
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
  const BOXES = [], SCORES = [];
  for (let i = 0; i < 6; i++) { BOXES.push(100, 10 + i * 60, 240, 60 + i * 60); SCORES.push(0.9); }
  globalThis.ort = {
    env: { wasm: { wasmPaths: '', numThreads: 1 } },
    Tensor: class Tensor { constructor(type, data, dims) { this.type = type; this.data = data; this.dims = dims; } },
    InferenceSession: {
      create: async () => ({
        inputNames: ['a', 'b'], outputNames: ['labels', 'boxes', 'scores'],
        run: async () => ({
          labels: { data: BOXES.length / 4 === 0 ? [] : new Array(BOXES.length / 4).fill(1) },
          boxes: { data: BOXES },
          scores: { data: SCORES },
        }),
      }),
    },
  };
  globalThis.MTLMODEL = { getFile: async () => ({ arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer }) };

  const LONG = 'x'.repeat(500);
  globalThis.MTL_READERS = {
    preload: async () => {},
    readAll: async (mode, bmp, regs) => ({
      texts: regs.map((_, i) => `${'ABCDEF'[i % 6]}${LONG}`),
      failures: 0, scores: regs.map(() => 95), failed: regs.map(() => false),
    }),
  };

  const st = { chatCalls: [] };
  const parseBody = (body) => { try { return JSON.parse(body); } catch { return null; } };
  const replyFor = (body) => {
    if (body.response_format?.json_schema?.name === 'translations') {
      return JSON.stringify({ translations: JSON.parse(body.messages[1].content).items.map((it) => ({ id: it.id, translation: 'T'.repeat(500) })) });
    }
    return 'VISION';
  };
  globalThis.fetch = async (url, opts = {}) => {
    if (/\/v1\/chat\/completions$/.test(url)) {
      const body = parseBody(opts.body);
      st.chatCalls.push({ body });
      return {
        ok: true, async json() { return { choices: [{ message: { content: replyFor(body) } }] }; },
      };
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
    globalThis.MTLI = { tr: (s) => s };
    vm.runInThisContext(fs.readFileSync(path.join(ROOT, 'src/engine/offscreen.js'), 'utf8'), { filename: 'offscreen.js' });
    const onMsg = listeners[0];
    const send = (msg) => new Promise((resolve, reject) => {
      let done = false;
      const doneOnce = (v) => { if (!done) { done = true; resolve(v); } };
      try { const ret = onMsg(msg, { tab: { id: 1 }, frameId: 0 }, doneOnce); if (!ret && !done) doneOnce(undefined); } catch (e) { reject(e); }
    });
    const settings = (boost) => ({
      baseUrl: 'http://localhost:1234', model: '', targetLang: 'français', glossary: 'Naruto = Naruto',
      fontScale: '1', fontFamily: 'comic', incognito: true,
      advanced: {
        reader: 'hybrid', ocrMode: 'single', llmTimeoutS: 20, ocrConcurrency: 1, chunk: 4, contextLines: 6,
        ...(boost === undefined ? {} : { promptBoost: boost }),
      },
    });
    const translationCalls = () => st.chatCalls.filter((c) => c.body?.response_format?.json_schema?.name === 'translations');
    const ocrCalls = () => st.chatCalls.filter((c) => Array.isArray(c.body?.messages?.[0]?.content));
    const request = (url, boost) => send({
      type: 'OFFSCREEN_TRANSLATE', reqId: 'p:' + Math.random(), clientId: 'P', url, settings: settings(boost),
    });

    await send({ type: 'PURGE_CACHE' });

    // A. Par défaut (réglage absent) : renforcement actif, 2 requêtes de traduction (2 groupes), 0 appel OCR Vision
    st.chatCalls = [];
    let r = await request('https://img.test/p1.jpg');
    assert.ok(r.ok, 'page traduite : ' + JSON.stringify(r));
    assert.strictEqual(r.bubbles.length, 6);
    assert.strictEqual(translationCalls().length, 2, 'un seul appel par groupe de bulles, aucun appel de relecture');
    assert.strictEqual(ocrCalls().length, 0, 'aucun appel Vision supplémentaire (scores locaux élevés)');
    assert.strictEqual(st.chatCalls.length, 2, 'aucun appel supplémentaire au modèle');
    let lastUser = JSON.parse(translationCalls()[1].body.messages[1].content);
    assert.deepStrictEqual(Object.keys(lastUser), ['previous', 'items'], 'même structure JSON, aucun champ supplémentaire');
    assert.ok(lastUser.previous.length >= 1 && lastUser.previous.length <= 4, 'contexte borné : ' + lastUser.previous.length + ' réplique(s)');
    for (const p of lastUser.previous) {
      assert.strictEqual(p.text.length, 320, 'texte du contexte tronqué à 320 caractères');
      assert.strictEqual(p.translation.length, 320, 'traduction du contexte tronquée à 320 caractères');
    }
    assert.ok(JSON.stringify(lastUser.previous).length <= 1600, 'contexte borné à 1600 caractères JSON');
    const sysBoost = translationCalls()[0].body.messages[0].content;
    assert.match(sysBoost, /Règles renforcées/);
    assert.match(sysBoost, /Naruto = Naruto/);
    assert.match(sysBoost, /Réponds uniquement en JSON/);

    // B. Même URL, réglage désactivé : pas de cache de A (empreinte distincte), prompt d'origine et contexte non tronqué
    st.chatCalls = [];
    r = await request('https://img.test/p1.jpg', false);
    assert.ok(r.ok);
    assert.strictEqual(translationCalls().length, 2, 'changement du réglage = nouvelle traduction (empreinte du cache)');
    assert.strictEqual(ocrCalls().length, 0);
    const sysOff = translationCalls()[0].body.messages[0].content;
    assert.ok(!/Règles renforcées/.test(sysOff), 'désactivé : prompt simple sans règles renforcées');
    assert.match(sysOff, /Naruto = Naruto/, 'le glossaire reste envoyé');
    lastUser = JSON.parse(translationCalls()[1].body.messages[1].content);
    assert.ok(lastUser.previous.some((p) => p.text.length > 320 || p.translation.length > 320), 'désactivé : contexte d’origine non tronqué');
    assert.ok(JSON.stringify(lastUser.previous).length > 1600, 'désactivé : aucun plafond de contexte ajouté');

    // C. Contexte désactivé (contextLines = 0) : previous vide même avec le renforcement actif
    st.chatCalls = [];
    const s0 = settings(true);
    s0.advanced.contextLines = 0;
    r = await send({ type: 'OFFSCREEN_TRANSLATE', reqId: 'p:zero', clientId: 'P2', url: 'https://img.test/p2.jpg', settings: s0 });
    assert.ok(r.ok);
    assert.strictEqual(translationCalls().length, 2);
    for (const c of translationCalls()) {
      assert.deepStrictEqual(JSON.parse(c.body.messages[1].content).previous, []);
      assert.match(c.body.messages[0].content, /Règles renforcées/);
    }
  } finally {
    console.log = origLog; console.warn = origWarn;
  }
});
