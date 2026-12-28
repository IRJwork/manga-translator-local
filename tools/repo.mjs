// Dépôt GitHub (owner/repo) intégré au paquet pour le contrôle de version (src/shared/update.js).
// Ordre de priorité : MTL_GITHUB_REPO, GITHUB_REPOSITORY (fourni par GitHub Actions), puis le champ
// « repository » (ou « homepage ») de package.json. Sans valeur valide, le placeholder OWNER/REPO reste
// dans le paquet et le contrôle automatique est simplement désactivé.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const REPO_PLACEHOLDER = 'OWNER/REPO';
export const REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
export const REPO_LINE = `const REPO = '${REPO_PLACEHOLDER}';`;

// Normalise « owner/repo », une URL GitHub (https, git+https, git@, ssh, github:) ou { url } en « owner/repo ».
// Retourne '' si la valeur n'est pas un dépôt GitHub valide.
export function parseRepo(value) {
  if (value && typeof value === 'object') value = value.url;
  if (typeof value !== 'string') return '';
  let v = value.trim();
  if (!v) return '';
  v = v.replace(/^git\+/i, '').replace(/^github:/i, '');
  if (/^git@github\.com:/i.test(v)) v = v.replace(/^git@github\.com:/i, '');
  else if (/^ssh:\/\/git@github\.com\//i.test(v)) v = v.replace(/^ssh:\/\/git@github\.com\//i, '');
  else if (/^[a-z][a-z0-9+.-]*:\/\//i.test(v)) {
    let u;
    try { u = new URL(v); } catch { return ''; }
    if (!/^(www\.)?github\.com$/i.test(u.hostname)) return '';
    v = u.pathname.replace(/^\/+/, '');
  }
  v = v.replace(/\/+$/, '').replace(/\.git$/i, '');
  return REPO_RE.test(v) ? v : '';
}

export function resolveRepo(root, env = process.env) {
  for (const v of [env?.MTL_GITHUB_REPO, env?.GITHUB_REPOSITORY]) {
    if (v == null || v === '') continue;
    const repo = parseRepo(v);
    if (repo) return repo;
  }
  try {
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
    return parseRepo(pkg.repository) || parseRepo(pkg.homepage);
  } catch {
    return '';
  }
}

// Remplace le placeholder dans le fichier copié (dist/<cible>/src/shared/update.js). Retourne true si modifié.
export function injectRepo(file, repo) {
  if (!REPO_RE.test(repo || '') || !existsSync(file)) return false;
  const src = readFileSync(file, 'utf8');
  if (!src.includes(REPO_LINE)) return false;
  writeFileSync(file, src.replace(REPO_LINE, `const REPO = '${repo}';`));
  return true;
}
