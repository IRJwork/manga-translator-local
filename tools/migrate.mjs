#!/usr/bin/env node
// Range les fichiers des anciens projets (un dossier Chrome, un dossier Firefox) dans la structure du dépôt.
// NE MODIFIE ET NE SUPPRIME RIEN dans les anciens dossiers : il copie, puis écrit migration-report.md.
//
// Usage (à lancer à la racine du dépôt) :
//   node tools/migrate.mjs --firefox "D:\projets\manga-firefox" --chrome "D:\projets\manga-chrome"
//   options : --dev-models   copie aussi les modèles de lib/ vers dev-models/ (travail hors ligne, ignoré par git)
//             --dry-run      n'écrit rien, affiche seulement le rapport
//
// Les fichiers communs aux deux navigateurs sont pris dans le projet Firefox. S'ils DIFFÈRENT dans le projet Chrome,
// la version Chrome est gardée dans migration/conflicts/ avec un diff : à fusionner à la main (rien n'est perdu en silence).
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TARGETS, MANIFESTS, FILES, DIRS, VENDOR, DEV_MODELS } from './layout.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const DRY = args.includes('--dry-run');
const WITH_MODELS = args.includes('--dev-models');
const legacy = { firefox: opt('--firefox') && resolve(opt('--firefox')), chrome: opt('--chrome') && resolve(opt('--chrome')) };
const given = Object.entries(legacy).filter(([, d]) => d);
if (!given.length) { console.error('Indique au moins un projet : --firefox <dossier> et/ou --chrome <dossier>'); process.exit(2); }
for (const [t, d] of given) if (!existsSync(d) || !statSync(d).isDirectory()) { console.error(`Dossier introuvable pour --${t} : ${d}`); process.exit(2); }

const posix = (p) => p.split(sep).join('/');
const sha = (f) => createHash('sha256').update(readFileSync(f)).digest('hex');
const mb = (n) => (n / 1048576).toFixed(1);
const log = { placed: [], conflicts: [], warnings: [], notes: [] };
const accounted = { firefox: new Set(), chrome: new Set() };

function walk(dir, base = dir) {
  const out = [];
  for (const n of readdirSync(dir)) {
    if (n === '.git' || n === 'node_modules') continue;
    const p = join(dir, n);
    if (statSync(p).isDirectory()) out.push(...walk(p, base));
    else out.push(posix(relative(base, p)));
  }
  return out;
}
const at = (t, rel) => (legacy[t] && existsSync(join(legacy[t], rel)) && statSync(join(legacy[t], rel)).isFile() ? join(legacy[t], rel) : null);

function put(from, destRel) {
  const to = join(ROOT, destRel);
  if (!DRY) { mkdirSync(dirname(to), { recursive: true }); copyFileSync(from, to); }
}
const diffOf = (a, b) => { const r = spawnSync('git', ['diff', '--no-index', '--no-color', '--', a, b], { encoding: 'utf8' }); return r.error ? null : r.stdout; };

// Place un fichier : out = chemin dans l'ancien projet (= chemin dans le paquet), src = destination dans le dépôt
function place(out, src, { targets = TARGETS, optional = false } = {}) {
  const f = at('firefox', out), c = at('chrome', out);
  if (f) accounted.firefox.add(out);
  if (c) accounted.chrome.add(out);

  // Choix de la source : un fichier propre à un navigateur vient de son projet ; un fichier commun vient de Firefox
  const only = targets.length === 1 ? targets[0] : null;
  let chosen = only ? (only === 'chrome' ? c : f) : (f ?? c);
  let origin = only ?? (f ? 'firefox' : 'chrome');
  if (only && !chosen) { // projet du navigateur concerné non fourni : on se rabat sur l'autre copie, avec avertissement
    chosen = only === 'chrome' ? f : c;
    origin = only === 'chrome' ? 'firefox' : 'chrome';
    if (chosen) log.warnings.push(`${out} : propre à ${only}, mais pris dans le projet ${origin} (projet ${only} non fourni ou fichier absent) : vérifie son contenu`);
  }
  if (!chosen) { if (!optional) log.warnings.push(`${out} : introuvable dans les projets fournis (attendu : ${src})`); return; }

  put(chosen, src);
  log.placed.push({ out, src, origin });

  if (!only && f && c && sha(f) !== sha(c)) { // fichier commun mais différent entre les deux projets
    const key = out.replaceAll('/', '__');
    if (!DRY) {
      mkdirSync(join(ROOT, 'migration/conflicts'), { recursive: true });
      copyFileSync(c, join(ROOT, 'migration/conflicts', key + '.chrome'));
      const d = diffOf(c, f);
      writeFileSync(join(ROOT, 'migration/conflicts', key + '.diff'), d ?? '(git indisponible : compare migration/conflicts/' + key + '.chrome avec ' + src + ')');
    }
    log.conflicts.push({ out, src, key });
  } else if (only && f && c && sha(f) !== sha(c)) {
    log.notes.push(`${out} : les deux projets ont une copie différente ; seule celle du projet ${only} est reprise`);
  }
}

// 1. fichiers de l'extension
for (const e of FILES) place(e.out, e.src, { targets: e.targets });

// 2. manifestes (un par navigateur)
for (const t of TARGETS) {
  const m = at(t, 'manifest.json');
  if (!m) { if (legacy[t]) log.warnings.push(`manifest.json introuvable dans le projet ${t}`); continue; }
  accounted[t].add('manifest.json');
  try { JSON.parse(readFileSync(m, 'utf8')); } catch (e) { log.warnings.push(`manifest.json (${t}) n'est pas un JSON valide : ${e.message}`); }
  put(m, MANIFESTS[t]);
  log.placed.push({ out: `manifest.json (${t})`, src: MANIFESTS[t], origin: t });
  // l'autre projet a aussi un manifest.json : on le note s'il s'agit du même navigateur que lui seulement
}

// 3. dossiers copiés tels quels (_locales, icons)
for (const d of DIRS) {
  const rels = new Set();
  for (const t of ['firefox', 'chrome']) if (legacy[t]) for (const r of walk(legacy[t]).filter((x) => x.startsWith(d.out + '/'))) rels.add(r);
  if (!rels.size) log.warnings.push(`dossier ${d.out}/ introuvable`);
  for (const rel of [...rels].sort()) {
    const f = at('firefox', rel), c = at('chrome', rel);
    if (f) accounted.firefox.add(rel);
    if (c) accounted.chrome.add(rel);
    const chosen = f ?? c;
    const dest = d.src + rel.slice(d.out.length);
    put(chosen, dest);
    if (f && c && sha(f) !== sha(c)) log.conflicts.push({ out: rel, src: dest, key: rel.replaceAll('/', '__') }), !DRY && (mkdirSync(join(ROOT, 'migration/conflicts'), { recursive: true }), copyFileSync(c, join(ROOT, 'migration/conflicts', rel.replaceAll('/', '__') + '.chrome')));
  }
  log.placed.push({ out: d.out + '/', src: d.src + '/', origin: 'firefox' });
}

// 4. bibliothèques tierces (seulement celles que l'extension charge) + empreintes
const vendorRows = [];
for (const v of VENDOR) {
  const f = at('firefox', v.out), c = at('chrome', v.out);
  if (f) accounted.firefox.add(v.out);
  if (c) accounted.chrome.add(v.out);
  const chosen = f ?? c;
  if (!chosen) {
    if (existsSync(join(ROOT, v.src))) vendorRows.push({ src: v.src, file: join(ROOT, v.src) });
    else log.warnings.push(`${v.out} : introuvable (attendu : ${v.src}) — copie-le depuis node_modules ou ton ancien dossier lib/`);
    continue;
  }
  put(chosen, v.src);
  vendorRows.push({ src: v.src, file: chosen });
  if (f && c && sha(f) !== sha(c)) log.warnings.push(`${v.out} : version différente entre les projets Firefox et Chrome (Firefox retenue)`);
}
if (!DRY && vendorRows.length) {
  const lines = ['# Bibliothèques tierces versionnées', '', 'Fichiers repris tels quels des anciens projets (rien n\'est modifié). Empreintes SHA-256 :', '', '| Fichier | Taille | SHA-256 |', '|---|---|---|'];
  for (const r of vendorRows) lines.push(`| \`${r.src.replace(/^vendor\//, '')}\` | ${mb(statSync(r.file).size)} Mo | \`${sha(r.file)}\` |`);
  lines.push('', 'Ajoute ici la version de chaque bibliothèque (onnxruntime-web, tesseract.js, tesseract.js-core) et sa licence : voir `THIRD_PARTY_NOTICES.md`.');
  writeFileSync(join(ROOT, 'vendor/VERSIONS.md'), lines.join('\n') + '\n');
}

// 5. outils : générateur d'icônes
const icons = at('firefox', 'make-icons.html') ?? at('chrome', 'make-icons.html');
if (icons) { put(icons, 'tools/make-icons.html'); if (at('firefox', 'make-icons.html')) accounted.firefox.add('make-icons.html'); if (at('chrome', 'make-icons.html')) accounted.chrome.add('make-icons.html'); log.placed.push({ out: 'make-icons.html', src: 'tools/make-icons.html', origin: 'firefox' }); }

// 6. modèles de développement (facultatif)
const isDevModel = (rel) => DEV_MODELS.some((m) => rel.startsWith(m.out + '/'));
if (WITH_MODELS) {
  for (const t of ['firefox', 'chrome']) {
    if (!legacy[t]) continue;
    for (const rel of walk(legacy[t]).filter(isDevModel)) {
      const m = DEV_MODELS.find((x) => rel.startsWith(x.out + '/'));
      const name = rel.slice(m.out.length + 1);
      accounted[t].add(rel);
      if (/^(SHA256SUMS|SOURCES)\.txt$/.test(name)) continue;
      const dest = `dev-models/${m.dir}/${name}`;
      if (t === 'chrome' && existsSync(join(ROOT, dest))) continue;
      put(join(legacy[t], rel), dest);
    }
  }
}

// 7. tout ce qui n'a pas été repris, classé par raison
const REASONS = [
  [/^build-[\w-]+\.ps1$/, 'Script de build : remplacé par `npm run build`'],
  [/^setup-[\w-]+\.ps1$/, 'Script d\'installation des modèles : remplacé par `npm run models:fetch` (ou le téléchargement depuis le popup)'],
  [/popup-snippet/, 'Extrait de code à coller dans popup.js : sans objet une fois fusionné (vérifie que popup.js le contient avant de le jeter)'],
  [/^lib\/ort[\w.\-]*$/, 'Variante d\'ONNX Runtime non utilisée par l\'extension (seuls ort.wasm.min.js et ort-wasm-simd-threaded.{mjs,wasm} sont chargés)'],
  [/^lib\/(paddle|mangaocr|tesseract\/lang)\//, 'Modèle de développement : ne va pas dans git (relance avec --dev-models pour le garder dans dev-models/)'],
  [/^tools\/make-manifest\.mjs$/, 'Déjà dans le dépôt (tools/make-manifest.mjs)'],
  [/^(README|LICENSE|CHANGELOG)/i, 'Documentation existante : à comparer avec celle du dépôt']
];
const left = {};
for (const t of ['firefox', 'chrome']) {
  if (!legacy[t]) continue;
  for (const rel of walk(legacy[t])) {
    if (accounted[t].has(rel)) continue;
    const reason = (REASONS.find(([re]) => re.test(rel)) ?? [null, 'Autre fichier : à examiner'])[1];
    (left[reason] ??= []).push({ t, rel, size: statSync(join(legacy[t], rel)).size });
  }
}

// ---------- Rapport ----------
const L = [];
L.push('# Rapport de migration', '', `Projets lus : ${given.map(([t, d]) => `${t} (\`${d}\`)`).join(', ')}${DRY ? '  — **simulation, rien n\'a été écrit**' : ''}`, '');
L.push(`- ${log.placed.length} éléments rangés dans le dépôt`, `- ${log.conflicts.length} fichier(s) **différent(s) entre Chrome et Firefox** à fusionner à la main`, `- ${log.warnings.length} avertissement(s)`, '');
if (log.conflicts.length) {
  L.push('## ⚠ Fichiers qui diffèrent entre les deux projets', '', 'La version Firefox a été placée dans `src/`. La version Chrome est dans `migration/conflicts/` avec un diff. Pour chaque fichier, reporte dans `src/` ce qui manque (les deux navigateurs doivent partager ce fichier), puis supprime `migration/`.', '');
  for (const c of log.conflicts) L.push(`- \`${c.out}\` → \`${c.src}\` — voir \`migration/conflicts/${c.key}.diff\``);
  L.push('');
}
if (log.warnings.length) { L.push('## Avertissements', '', ...log.warnings.map((w) => `- ${w}`), ''); }
if (log.notes.length) { L.push('## Notes', '', ...log.notes.map((w) => `- ${w}`), ''); }
L.push('## Fichiers rangés', '', '| Ancien emplacement | Nouvel emplacement | Pris dans |', '|---|---|---|', ...log.placed.map((p) => `| \`${p.out}\` | \`${p.src}\` | ${p.origin} |`), '');
L.push('## Non repris', '');
let savedBytes = 0;
for (const [reason, items] of Object.entries(left)) {
  const total = items.reduce((n, i) => n + i.size, 0);
  if (/Variante d'ONNX/.test(reason)) savedBytes += total;
  L.push(`### ${reason} — ${items.length} fichier(s), ${mb(total)} Mo`, '');
  const names = [...new Set(items.map((i) => i.rel))];
  L.push(...(names.length > 12 ? [...names.slice(0, 12).map((n) => `- \`${n}\``), `- … et ${names.length - 12} autres`] : names.map((n) => `- \`${n}\``)), '');
}
L.push('## Étapes suivantes', '', '1. Résous les conflits ci-dessus (s\'il y en a), puis `npm install`.', '2. `npm run build` : construit `dist/chrome` et `dist/firefox` et vérifie leur cohérence.', '3. Charge `dist/firefox` dans `about:debugging` et `dist/chrome` dans `chrome://extensions` (mode développeur) et teste.', '4. Quand tout fonctionne : `git init`, premier commit, puis tu peux archiver les anciens dossiers.', '');
const report = L.join('\n');
if (!DRY) writeFileSync(join(ROOT, 'migration-report.md'), report);

console.log(report);
console.log(DRY ? '\n(simulation : aucun fichier écrit)' : '\nRapport écrit dans migration-report.md');
if (savedBytes) console.log(`Variantes ONNX Runtime laissées de côté : ${mb(savedBytes)} Mo`);
