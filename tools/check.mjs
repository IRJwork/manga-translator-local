#!/usr/bin/env node
// Contrôle de cohérence d'un paquet construit (dist/<cible>/) : toutes les références du manifeste et des pages HTML
// existent, les scripts se compilent, les traductions sont complètes, aucun modèle n'est embarqué par erreur.
// Usage : node tools/check.mjs [chrome|firefox|all] [--allow-models]
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve, posix, relative, sep, extname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import vm from 'node:vm';
import { TARGETS, MODEL_EXTENSIONS } from './layout.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function walk(dir) {
  const out = [];
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else out.push(p);
  }
  return out;
}

// Références (chemins relatifs à la racine du paquet) trouvées dans un manifeste
function manifestRefs(m) {
  const refs = [];
  const add = (p, where) => { if (typeof p === 'string' && p && !/^(https?:|data:|\*)/.test(p) && !p.includes('*')) refs.push({ path: p.replace(/^\//, ''), where }); };
  add(m.background?.service_worker, 'background.service_worker');
  for (const s of m.background?.scripts ?? []) add(s, 'background.scripts');
  for (const cs of m.content_scripts ?? []) { for (const j of cs.js ?? []) add(j, 'content_scripts.js'); for (const c of cs.css ?? []) add(c, 'content_scripts.css'); }
  for (const key of ['action', 'browser_action', 'page_action']) {
    add(m[key]?.default_popup, `${key}.default_popup`);
    const di = m[key]?.default_icon;
    if (typeof di === 'string') add(di, `${key}.default_icon`); else for (const v of Object.values(di ?? {})) add(v, `${key}.default_icon`);
  }
  add(m.options_ui?.page, 'options_ui.page'); add(m.options_page, 'options_page');
  for (const v of Object.values(m.icons ?? {})) add(v, 'icons');
  for (const w of m.web_accessible_resources ?? []) for (const r of (typeof w === 'string' ? [w] : w.resources ?? [])) add(r, 'web_accessible_resources');
  return refs;
}

export function checkDist(dir, { allowModels = false } = {}) {
  const errors = [], warnings = [];
  const exists = (p) => existsSync(join(dir, p));
  if (!exists('manifest.json')) return { errors: ['manifest.json absent'], warnings, info: {} };

  let manifest;
  try { manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')); } catch (e) { return { errors: ['manifest.json illisible : ' + e.message], warnings, info: {} }; }

  // 1. références du manifeste
  for (const r of manifestRefs(manifest)) if (!exists(r.path)) errors.push(`manifest.json (${r.where}) : fichier introuvable : ${r.path}`);

  // 2. références des pages HTML
  const htmls = walk(dir).filter((f) => f.endsWith('.html') && !relative(dir, f).startsWith('lib' + sep));
  for (const f of htmls) {
    const html = readFileSync(f, 'utf8');
    const rel = relative(dir, f).split(sep).join('/');
    const base = posix.dirname(rel);
    const found = [...html.matchAll(/<script\b[^>]*?\ssrc\s*=\s*["']([^"']+)["']/gi)].map((x) => x[1])
      .concat([...html.matchAll(/<link\b[^>]*?\shref\s*=\s*["']([^"']+)["']/gi)].map((x) => x[1]));
    for (const ref of found) {
      if (/^(https?:|data:|\/\/)/.test(ref)) { errors.push(`${rel} : ressource distante interdite : ${ref}`); continue; }
      const target = ref.startsWith('/') ? ref.slice(1) : posix.normalize(posix.join(base, ref));
      if (!exists(target.split('?')[0])) errors.push(`${rel} : fichier introuvable : ${ref}`);
    }
  }

  // 3. syntaxe de chaque script de l'extension (les bibliothèques de lib/ ne sont pas relues)
  for (const f of walk(dir).filter((x) => extname(x) === '.js' && !relative(dir, x).startsWith('lib' + sep))) {
    const rel = relative(dir, f).split(sep).join('/');
    try { new vm.Script(readFileSync(f, 'utf8'), { filename: rel }); } catch (e) { errors.push(`${rel} : erreur de syntaxe : ${e.message}`); }
  }

  // 4. traductions : langue par défaut, clés __MSG_x__, mêmes clés dans toutes les langues
  const locales = exists('_locales') ? readdirSync(join(dir, '_locales')).filter((l) => existsSync(join(dir, '_locales', l, 'messages.json'))) : [];
  const keys = {};
  for (const l of locales) { try { keys[l] = new Set(Object.keys(JSON.parse(readFileSync(join(dir, '_locales', l, 'messages.json'), 'utf8')))); } catch (e) { errors.push(`_locales/${l}/messages.json illisible : ${e.message}`); } }
  if (manifest.default_locale && !locales.includes(manifest.default_locale)) errors.push(`default_locale « ${manifest.default_locale} » sans dossier _locales/${manifest.default_locale}/messages.json`);
  const used = [...readFileSync(join(dir, 'manifest.json'), 'utf8').matchAll(/__MSG_(\w+)__/g)].map((x) => x[1]);
  if (used.length && !locales.length) errors.push('le manifeste utilise __MSG_…__ mais _locales est absent');
  for (const l of locales) for (const k of used) if (keys[l] && !keys[l].has(k)) errors.push(`_locales/${l}/messages.json : clé « ${k} » manquante (utilisée par le manifeste)`);
  if (locales.length > 1) {
    const all = new Set(locales.flatMap((l) => [...(keys[l] ?? [])]));
    for (const l of locales) for (const k of all) if (keys[l] && !keys[l].has(k)) warnings.push(`_locales/${l}/messages.json : clé « ${k} » absente (présente dans une autre langue)`);
  }

  // 5. pas de modèle embarqué dans un paquet de publication
  const files = walk(dir);
  if (!allowModels) for (const f of files) if (MODEL_EXTENSIONS.includes(extname(f))) errors.push(`modèle embarqué : ${relative(dir, f).split(sep).join('/')} (les modèles se téléchargent à la demande ; « --with-models » est réservé au développement)`);

  const bytes = files.reduce((n, f) => n + statSync(f).size, 0);
  return { errors, warnings, info: { files: files.length, bytes, version: manifest.version, name: manifest.name } };
}

// ---------- Ligne de commande ----------
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const allowModels = args.includes('--allow-models');
  const wanted = args.find((a) => !a.startsWith('--')) ?? 'all';
  const targets = wanted === 'all' ? TARGETS : [wanted];
  let failed = false;
  for (const t of targets) {
    const dir = join(ROOT, 'dist', t);
    if (!existsSync(dir)) { console.error(`dist/${t} n'existe pas : lance « npm run build » d'abord.`); failed = true; continue; }
    const { errors, warnings, info } = checkDist(dir, { allowModels });
    console.log(`\n[${t}] ${info.files ?? '?'} fichiers, ${((info.bytes ?? 0) / 1048576).toFixed(1)} Mo, version ${info.version ?? '?'}`);
    for (const w of warnings) console.log('  ⚠ ' + w);
    for (const e of errors) console.log('  ✖ ' + e);
    if (!errors.length) console.log('  ✔ aucune erreur');
    if (errors.length) failed = true;
  }
  process.exit(failed ? 1 : 0);
}
