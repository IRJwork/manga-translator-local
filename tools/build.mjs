#!/usr/bin/env node
// Construit les paquets de l'extension à partir des sources : dist/chrome et dist/firefox (+ archives .zip avec --zip).
// Usage :
//   node tools/build.mjs                  construit les deux cibles
//   node tools/build.mjs firefox --zip    une seule cible, avec l'archive dans build/
//   node tools/build.mjs --with-models    ajoute les modèles de dev-models/ (développement hors ligne, pas pour publier)
// Le paquet Chrome sert aussi pour Edge, Brave et Opera.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { TARGETS, MANIFESTS, FILES, DIRS, VENDOR, DOCS, DEV_MODELS } from './layout.mjs';
import { checkDist } from './check.mjs';
import { resolveRepo, injectRepo } from './repo.mjs';
import { zipDir } from './zip.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function copy(from, to) {
  mkdirSync(dirname(to), { recursive: true });
  cpSync(from, to, { recursive: true });
}

export function buildTarget(target, { withModels = false, zip = false, root = ROOT, env = process.env } = {}) {
  const dist = join(root, 'dist', target);
  rmSync(dist, { recursive: true, force: true });
  mkdirSync(dist, { recursive: true });
  const missing = [];
  const take = (src, out) => { const from = join(root, src); if (existsSync(from)) copy(from, join(dist, out)); else missing.push(src); };

  take(MANIFESTS[target], 'manifest.json');
  for (const f of FILES) if (!f.targets || f.targets.includes(target)) take(f.src, f.out);
  for (const d of DIRS) take(d.src, d.out);
  for (const v of VENDOR) take(v.src, v.out);
  for (const d of DOCS) take(d.src, d.out);
  if (withModels) {
    for (const m of DEV_MODELS) {
      const from = join(root, 'dev-models', m.dir);
      if (existsSync(from)) for (const n of readdirSync(from)) if (statSync(join(from, n)).isFile()) copy(join(from, n), join(dist, m.out, n));
    }
  }
  if (missing.length) return { target, dist, missing, errors: [], warnings: [], info: {} };

  // Dépôt GitHub intégré au paquet pour le contrôle de version (placeholder laissé si non configuré)
  injectRepo(join(dist, 'src/shared/update.js'), resolveRepo(root, env));

  const { errors, warnings, info } = checkDist(dist, { allowModels: withModels });
  let zipFile = null;
  if (zip && !errors.length) {
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
    mkdirSync(join(root, 'build'), { recursive: true });
    zipFile = join(root, 'build', `${pkg.name}-${target}-v${info.version}.zip`);
    zipDir(dist, zipFile);
  }
  return { target, dist, missing, errors, warnings, info, zipFile };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const wanted = args.find((a) => !a.startsWith('--')) ?? 'all';
  if (wanted !== 'all' && !TARGETS.includes(wanted)) { console.error(`Cible inconnue : ${wanted} (chrome, firefox ou all)`); process.exit(2); }
  const results = (wanted === 'all' ? TARGETS : [wanted]).map((t) => buildTarget(t, { withModels: args.includes('--with-models'), zip: args.includes('--zip') }));
  const repo = resolveRepo(ROOT, process.env);
  console.log(repo ? `  dépôt GitHub pour les mises à jour : ${repo}`
    : '  ⚠ dépôt GitHub non configuré (mises à jour désactivées dans ce paquet) : MTL_GITHUB_REPO=owner/repo ou champ repository de package.json');
  let failed = false;
  for (const r of results) {
    console.log(`\n[${r.target}] -> ${r.dist}`);
    if (r.missing.length) { failed = true; console.log('  ✖ sources manquantes (lance d\'abord tools/migrate.mjs ou ajoute-les) :'); r.missing.forEach((m) => console.log('     - ' + m)); continue; }
    console.log(`  ${r.info.files} fichiers, ${(r.info.bytes / 1048576).toFixed(1)} Mo, version ${r.info.version}`);
    r.warnings.forEach((w) => console.log('  ⚠ ' + w));
    r.errors.forEach((e) => console.log('  ✖ ' + e));
    if (r.errors.length) failed = true;
    else console.log('  ✔ contrôle de cohérence : aucune erreur');
    if (r.zipFile) console.log(`  📦 ${r.zipFile} (${(statSync(r.zipFile).size / 1048576).toFixed(1)} Mo)`);
  }
  const versions = new Set(results.filter((r) => r.info.version).map((r) => r.info.version));
  if (versions.size > 1) console.log(`\n⚠ les manifestes n'ont pas la même version : ${[...versions].join(' / ')}`);
  process.exit(failed ? 1 : 0);
}
