const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const BUNDLED = ['comic', 'balsamiq', 'relief', 'hand', 'shantell', 'bangers'];

test('Polices : choix du popup, piles CSS, données WOFF2 embarquées, traductions et licences', async () => {
  // 1. Clés partagées (config.js) et import/export des options
  vm.runInThisContext(read('src/shared/config.js'), { filename: 'config.js' });
  const MTL = globalThis.MTL;
  assert.deepStrictEqual([...MTL.FONT_KEYS], ['comic', 'balsamiq', 'relief', 'hand', 'shantell', 'bangers', 'sans', 'serif']);
  for (const k of MTL.FONT_KEYS) assert.equal(MTL.isFont(k), true, 'police acceptée : ' + k);
  assert.equal(MTL.isFont('inconnue'), false, 'police inconnue refusée');
  assert.match(read('src/ui/options/options.js'), /isFont\(base\.fontFamily\)/, 'l’import des réglages valide les nouvelles polices');

  // 2. Menu du popup : mêmes clés, mêmes libellés français qu'en i18n
  const html = read('src/ui/popup/popup.html');
  const select = /<select id="fontFamily">([\s\S]*?)<\/select>/.exec(html)?.[1] ?? '';
  const options = [...select.matchAll(/<option value="([^"]+)">([^<]+)<\/option>/g)].map((m) => ({ value: m[1], label: m[2].trim() }));
  assert.deepStrictEqual(options.map((o) => o.value), [...MTL.FONT_KEYS], 'options du popup = clés autorisées');

  const i18n = read('src/shared/i18n.js');
  const pairsSrc = /const PAIRS = (\[[\s\S]*?\n  \]);/.exec(i18n)?.[1];
  assert.ok(pairsSrc, 'table PAIRS trouvée dans i18n.js');
  const pairs = vm.runInNewContext('(' + pairsSrc + ')');
  const EN = new Map(pairs.map(([fr, en]) => [fr, en]));
  for (const o of options) {
    assert.ok(EN.has(o.label), 'traduction anglaise du libellé : ' + o.label);
    assert.ok(EN.get(o.label) && EN.get(o.label) !== o.label, 'libellé traduit de façon distincte : ' + o.label);
  }

  // 3. content.js : une pile CSS par clé, avec la famille embarquée en tête pour les polices fournies
  const content = read('src/content/content.js');
  const fontsSrc = /const FONTS = (\{[\s\S]*?\n  \});/.exec(content)?.[1];
  assert.ok(fontsSrc, 'table FONTS trouvée dans content.js');
  const STACKS = vm.runInNewContext('(' + fontsSrc + ')');
  for (const k of MTL.FONT_KEYS) assert.equal(typeof STACKS[k], 'string', 'pile CSS présente : ' + k);
  assert.match(content, /new FontFace\(/, 'enregistrement des polices via FontFace');
  assert.match(content, /await fontReady/, 'la mise en page attend le chargement de la police');

  // 4. Données embarquées (fonts.js) : familles, WOFF2 valides et identiques à vendor/fonts, sous-ensembles
  const ctx = {};
  vm.runInNewContext(read('src/content/fonts.js'), ctx);
  const DATA = ctx.MTL_FONT_DATA;
  assert.ok(DATA, 'MTL_FONT_DATA défini par src/content/fonts.js');
  assert.deepStrictEqual(Object.keys(DATA).sort(), [...BUNDLED].sort(), 'six polices libres embarquées');
  let totalBytes = 0;
  for (const id of BUNDLED) {
    const entry = DATA[id];
    assert.match(entry.family, /^MTL /, 'famille préfixée MTL : ' + id);
    assert.ok(STACKS[id].includes('"' + entry.family + '"'), 'pile CSS cite la famille embarquée : ' + id);
    assert.ok(entry.faces.length > 0, 'au moins un fichier WOFF2 pour ' + id);
    for (const face of entry.faces) {
      assert.ok(face.range && face.range.startsWith('U+'), 'unicode-range présent : ' + face.src);
      const bytes = Buffer.from(face.b64, 'base64');
      assert.equal(bytes.subarray(0, 4).toString('latin1'), 'wOF2', 'signature WOFF2 : ' + face.src);
      const onDisk = fs.readFileSync(path.join(ROOT, face.src));
      assert.ok(bytes.equals(onDisk), 'données embarquées identiques à ' + face.src);
      totalBytes += bytes.length;
    }
  }
  assert.ok(totalBytes > 200000 && totalBytes < 600000, 'taille des polices raisonnable : ' + totalBytes + ' octets');

  // 5. Injection du script de données avant content.js (popup et arrière-plans Chrome/Firefox)
  let injections = 0;
  for (const file of ['src/ui/popup/popup.js', 'src/background/chrome/background.js', 'src/background/firefox/background-firefox.js']) {
    const src = read(file);
    for (const m of src.matchAll(/files:\s*\[([^\]]*content\.js[^\]]*)\]/g)) {
      const files = [...m[1].matchAll(/['"]([^'"]+)['"]/g)].map((x) => x[1]);
      const fi = files.indexOf('src/content/fonts.js');
      const ci = files.indexOf('src/content/content.js');
      assert.ok(fi >= 0 && fi < ci, `${file} : fonts.js injecté avant content.js (${files.join(', ')})`);
      injections++;
    }
  }
  assert.ok(injections >= 4, 'toutes les injections de content.js chargent fonts.js (' + injections + ')');

  // 6. Disposition du paquet : fonts.js + licences OFL copiées dans l'extension
  const { FILES, VENDOR } = await import('../tools/layout.mjs');
  assert.ok(FILES.some((f) => f.src === 'src/content/fonts.js' && f.out === 'src/content/fonts.js'));
  const lic = VENDOR.filter((v) => v.out.startsWith('lib/fonts/'));
  assert.equal(lic.length, 6, 'six licences OFL copiées dans lib/fonts/');
  for (const v of lic) {
    assert.ok(fs.existsSync(path.join(ROOT, v.src)), 'fichier de licence présent : ' + v.src);
    assert.match(fs.readFileSync(path.join(ROOT, v.src), 'utf8'), /SIL OPEN FONT LICENSE/);
  }
});
