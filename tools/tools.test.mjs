// Tests des outils de construction : disposition, archive ZIP, contrôle de cohérence, construction des deux cibles.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { FILES, VENDOR, DIRS, DOCS, MANIFESTS, TARGETS, MODEL_EXTENSIONS } from '../tools/layout.mjs';
import { buildTarget } from '../tools/build.mjs';
import { checkDist } from '../tools/check.mjs';
import { crc32, zipDir } from '../tools/zip.mjs';
import { parseRepo, resolveRepo, injectRepo, REPO_LINE } from '../tools/repo.mjs';

// Dépôt minimal : un faux fichier pour chaque entrée de la disposition, et deux manifestes cohérents
function fixtureRepo() {
  const root = mkdtempSync(join(tmpdir(), 'mtl-test-'));
  const w = (rel, text) => { mkdirSync(dirname(join(root, rel)), { recursive: true }); writeFileSync(join(root, rel), text); };
  w('package.json', JSON.stringify({ name: 'demo', version: '1.0.0' }));
  for (const f of FILES) w(f.src, f.out.endsWith('.html') ? `<!doctype html><script src="../shared/config.js"></script>` : f.out.endsWith('.json') ? '{"version":1,"files":{}}' : `// ${f.out}`);
  for (const v of VENDOR) w(v.src, `// ${v.out}`);
  for (const d of DOCS) w(d.src, `# ${d.out}`);
  for (const l of ['fr', 'en']) w(`src/_locales/${l}/messages.json`, JSON.stringify({ extName: { message: 'Démo' } }));
  w('src/icons/icon16.png', 'png');
  const base = { manifest_version: 3, name: '__MSG_extName__', version: '1.0.0', default_locale: 'fr', icons: { 16: 'icons/icon16.png' }, action: { default_popup: 'src/popup/popup.html' } };
  w(MANIFESTS.chrome, JSON.stringify({ ...base, background: { service_worker: 'src/background/background.js' } }));
  w(MANIFESTS.firefox, JSON.stringify({ ...base, background: { scripts: ['src/shared/config.js', 'src/background/background.js'] } }));
  return root;
}
const list = (dir, base = dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? list(join(dir, e.name), base) : [join(dir, e.name).slice(base.length + 1).replaceAll('\\', '/')]));

test('disposition : pas de doublon par cible, cibles valides', () => {
  for (const t of TARGETS) {
    const outs = [
      ...FILES.filter((f) => !f.targets || f.targets.includes(t)).map((f) => f.out),
      ...VENDOR.map((v) => v.out),
      ...DIRS.map((d) => d.out),
      ...DOCS.map((d) => d.out),
      'manifest.json'
    ];
    assert.equal(new Set(outs).size, outs.length, `deux entrées écrivent au même endroit du paquet ${t}`);
  }
  const srcs = [...FILES.map((f) => f.src), ...VENDOR.map((v) => v.src)];
  assert.equal(new Set(srcs).size, srcs.length, 'deux entrées lisent la même source');
  for (const f of FILES) for (const t of f.targets ?? []) assert.ok(TARGETS.includes(t), `cible inconnue : ${t}`);
  assert.ok(FILES.some((f) => f.targets?.join() === 'chrome') && FILES.some((f) => f.targets?.join() === 'firefox'), 'des fichiers propres à chaque navigateur existent');
});

test('zip : CRC-32 de référence et structure de l\'archive', () => {
  assert.equal(crc32(Buffer.from('123456789')), 0xcbf43926);
  const dir = mkdtempSync(join(tmpdir(), 'mtl-zip-'));
  mkdirSync(join(dir, 'sub'));
  writeFileSync(join(dir, 'a.txt'), 'bonjour '.repeat(500)); writeFileSync(join(dir, 'sub', 'é.txt'), 'x');
  const out = join(dir, '..', `mtl-${process.pid}.zip`);
  assert.equal(zipDir(dir, out), 2);
  const z = readFileSync(out);
  assert.equal(z.readUInt32LE(0), 0x04034b50, 'signature du premier fichier');
  const eocd = z.length - 22;
  assert.equal(z.readUInt32LE(eocd), 0x06054b50, 'fin d\'archive');
  assert.equal(z.readUInt16LE(eocd + 10), 2, 'nombre d\'entrées');
  assert.ok(z.length < 1000, 'le texte répétitif est compressé');
  rmSync(out); rmSync(dir, { recursive: true });
});

test('build : chaque cible reçoit ses propres fichiers, sans modèle, avec archive', () => {
  const root = fixtureRepo();
  const ch = buildTarget('chrome', { root, zip: true }), ff = buildTarget('firefox', { root, zip: true });
  assert.deepEqual([ch.errors, ff.errors, ch.missing, ff.missing], [[], [], [], []]);
  const chrome = list(ch.dist), firefox = list(ff.dist);
  assert.ok(chrome.includes('src/background/background.js') && chrome.includes('src/offscreen/offscreen.html') && !chrome.includes('src/background/firefox-env.js'), 'paquet Chrome');
  assert.ok(firefox.includes('src/background/background.js') && firefox.includes('src/background/firefox-env.js') && !firefox.includes('src/offscreen/offscreen.html'), 'paquet Firefox');
  for (const f of [...chrome, ...firefox]) assert.ok(!MODEL_EXTENSIONS.some((e) => f.endsWith(e)), `modèle dans le paquet : ${f}`);
  assert.ok(chrome.includes('lib/onnxruntime-web/ort.wasm.min.js') && chrome.includes('lib/tesseract/worker.min.js') && chrome.includes('_locales/fr/messages.json'));
  assert.ok(chrome.includes('README.md') && chrome.includes('LICENSE'));
  assert.ok(chrome.includes('DEMO.md') && chrome.includes('MATERIEL.md') && chrome.includes('docs/imgs/README.md'));
  assert.ok(!chrome.some((f) => f.startsWith('docs/imgs/') && f.endsWith('.png')), 'captures absentes du paquet');
  assert.ok(existsSync(ch.zipFile) && existsSync(ff.zipFile) && ch.zipFile.endsWith('demo-chrome-v1.0.0.zip'));
  rmSync(root, { recursive: true });
});

test('contrôle : référence manquante, syntaxe, ressource distante, traduction, modèle embarqué', () => {
  const root = fixtureRepo();
  const { dist } = buildTarget('chrome', { root });
  const errs = (o) => checkDist(dist, o).errors.join('\n');
  assert.equal(errs(), '');

  writeFileSync(join(dist, 'src/popup/popup.html'), '<script src="ghost.js"></script>');
  assert.match(errs(), /src\/popup\/popup\.html : fichier introuvable : ghost\.js/);
  writeFileSync(join(dist, 'src/popup/popup.html'), '<!doctype html><script src="https://cdn.example.com/x.js"></script>');
  assert.match(errs(), /ressource distante interdite/);
  writeFileSync(join(dist, 'src/popup/popup.html'), '<!doctype html><script src="../shared/config.js"></script>');

  writeFileSync(join(dist, 'src/content/content.js'), 'function (');
  assert.match(errs(), /src\/content\/content\.js : erreur de syntaxe/);
  writeFileSync(join(dist, 'src/content/content.js'), '// ok');

  writeFileSync(join(dist, '_locales/en/messages.json'), '{}');
  assert.match(errs(), /_locales\/en\/messages\.json : clé « extName » manquante/);
  writeFileSync(join(dist, '_locales/en/messages.json'), JSON.stringify({ extName: { message: 'x' } }));

  const m = JSON.parse(readFileSync(join(dist, 'manifest.json'), 'utf8'));
  writeFileSync(join(dist, 'manifest.json'), JSON.stringify({ ...m, background: { service_worker: 'src/background/backgroud.js' } }));
  assert.match(errs(), /background\.service_worker\) : fichier introuvable : src\/background\/backgroud\.js/);
  writeFileSync(join(dist, 'manifest.json'), JSON.stringify(m));

  writeFileSync(join(dist, 'lib', 'x.onnx'), 'modèle');
  assert.match(errs(), /modèle embarqué : lib\/x\.onnx/);
  assert.equal(errs({ allowModels: true }), '', '--with-models l\'autorise (développement seulement)');
  rmSync(root, { recursive: true });
});

test('dépôt GitHub : normalisation, priorité des sources et injection dans le paquet', () => {
  assert.equal(parseRepo('owner/repo'), 'owner/repo');
  assert.equal(parseRepo('https://github.com/owner/repo'), 'owner/repo');
  assert.equal(parseRepo('https://github.com/owner/repo.git'), 'owner/repo');
  assert.equal(parseRepo('git+https://github.com/owner/repo.git'), 'owner/repo');
  assert.equal(parseRepo('git@github.com:owner/my.repo.git'), 'owner/my.repo');
  assert.equal(parseRepo('github:owner/repo'), 'owner/repo');
  assert.equal(parseRepo({ url: 'https://github.com/owner/repo' }), 'owner/repo');
  for (const bad of ['', 'owner', 'a/b/c', 'https://gitlab.com/owner/repo', 'https://github.com/owner', 'owner/repo?x=1', null, 42, {}]) {
    assert.equal(parseRepo(bad), '', `refusé : ${String(bad)}`);
  }

  const root = fixtureRepo();
  const w = (rel, text) => { mkdirSync(dirname(join(root, rel)), { recursive: true }); writeFileSync(join(root, rel), text); };
  const realUpdate = readFileSync(new URL('../src/shared/update.js', import.meta.url), 'utf8');
  assert.ok(realUpdate.includes(REPO_LINE), 'placeholder présent dans src/shared/update.js');
  w('src/shared/update.js', realUpdate);
  w('package.json', JSON.stringify({ name: 'demo', version: '1.0.0', repository: { type: 'git', url: 'https://github.com/pkg-owner/pkg-repo.git' } }));
  const distFile = (r) => readFileSync(join(r.dist, 'src/shared/update.js'), 'utf8');

  // package.json (repository) sert de valeur par défaut
  const fromPkg = buildTarget('chrome', { root, env: {} });
  assert.deepEqual(fromPkg.errors, []);
  assert.match(distFile(fromPkg), /const REPO = 'pkg-owner\/pkg-repo';/);
  assert.ok(!distFile(fromPkg).includes(REPO_LINE));
  assert.ok(readFileSync(join(root, 'src/shared/update.js'), 'utf8').includes(REPO_LINE), 'la source n’est jamais modifiée');

  // GITHUB_REPOSITORY (GitHub Actions) prioritaire sur package.json ; MTL_GITHUB_REPO prioritaire sur tout
  const fromGh = buildTarget('chrome', { root, env: { GITHUB_REPOSITORY: 'actions-owner/actions-repo' } });
  assert.match(distFile(fromGh), /const REPO = 'actions-owner\/actions-repo';/);
  const fromMtl = buildTarget('firefox', { root, env: { MTL_GITHUB_REPO: 'mtl-owner/mtl-repo', GITHUB_REPOSITORY: 'actions-owner/actions-repo' } });
  assert.deepEqual(fromMtl.errors, []);
  assert.match(distFile(fromMtl), /const REPO = 'mtl-owner\/mtl-repo';/);

  // valeurs invalides ignorées : on retombe sur package.json ; sans aucune source, le placeholder reste
  const fromBad = buildTarget('chrome', { root, env: { MTL_GITHUB_REPO: 'https://gitlab.com/a/b', GITHUB_REPOSITORY: 'pas-un-depot' } });
  assert.match(distFile(fromBad), /const REPO = 'pkg-owner\/pkg-repo';/);
  w('package.json', JSON.stringify({ name: 'demo', version: '1.0.0' }));
  const none = buildTarget('chrome', { root, env: {} });
  assert.ok(distFile(none).includes(REPO_LINE));
  assert.equal(resolveRepo(root, {}), '');
  assert.equal(injectRepo(join(root, 'absent.js'), 'owner/repo'), false);
  rmSync(root, { recursive: true });
});

test('build : une source manquante est signalée, aucune archive n\'est créée', () => {
  const root = fixtureRepo();
  rmSync(join(root, 'src/shared/sha256.js'));
  const r = buildTarget('firefox', { root, zip: true });
  assert.deepEqual(r.missing, ['src/shared/sha256.js']);
  assert.ok(!existsSync(join(root, 'build')), 'pas d\'archive');
  rmSync(root, { recursive: true });
});
