// Section « Modèles des lecteurs de texte » de la page d'options : état, téléchargement et suppression de chaque lot,
// avec un diagnostic (liste des modèles, moteur de Tesseract).
// Le balisage est dans options.html (classes group / row / label / hint / ctl, comme la carte du modèle de détection) ;
// ce script le remplit. Si la section n'existe pas dans la page, il la crée à la fin de <main>.
// À charger dans options.html après ocr-models.js. Le texte de la section est géré ici (français / anglais, suit la
// langue de la page en direct) : la section porte data-keep pour que i18n.js n'y touche pas.
(() => {
  const TXT = {
    title: ['Modèles des lecteurs de texte', 'Text reader models'],
    intro: ["PaddleOCR, manga-ocr et les données de langue de Tesseract se téléchargent à la demande, une seule fois, et restent dans le stockage privé de l'extension.", 'PaddleOCR, manga-ocr and the Tesseract language data are downloaded on demand, once, and stay in the extension’s private storage.'],
    manifest: ['Liste des modèles', 'Model list'],
    manifestOk: [(n) => `${n} fichiers`, (n) => `${n} files`],
    manifestAbsent: ["⚠ Absente de l'extension : lance « node tools/make-manifest.mjs » à la racine, puis recharge l'extension.", '⚠ Missing from the extension: run "node tools/make-manifest.mjs" at the root, then reload the extension.'],
    manifestError: [(e) => `⚠ Illisible : ${e}`, (e) => `⚠ Unreadable: ${e}`],
    engine: ['Moteur Tesseract', 'Tesseract engine'],
    engineOk: ['présent', 'present'],
    engineMissing: [(l) => `⚠ Incomplet : ${l} manque. Ces fichiers sont du code et doivent rester dans lib/tesseract/ (seules les données de langue se téléchargent).`, (l) => `⚠ Incomplete: ${l} missing. These files are code and must stay in lib/tesseract/ (only the language data is downloaded).`],
    installed: ['Installé', 'Installed'],
    bundled: ['Fichiers de développement (assets/models/)', 'Development files (assets/models/)'],
    missing: ['Non installé', 'Not installed'],
    unknown: ['Indisponible : absent de la liste des modèles', 'Unavailable: not in the model list'],
    unsure: ['Lecture du stockage impossible, nouvel essai…', 'Storage unreadable, retrying…'],
    download: ['Télécharger', 'Download'],
    del: ['Supprimer', 'Delete'],
    confirm: ['Confirmer la suppression', 'Confirm deletion'],
    delAll: [(n) => `Tout supprimer (${n} Mo)`, (n) => `Delete all (${n} MB)`],
    cancel: ['Annuler', 'Cancel'],
    idle: ['Aucun téléchargement en cours', 'No download in progress'],
    downloading: [(p, a, b) => `Téléchargement… ${p} % · ${a} / ${b}`, (p, a, b) => `Downloading… ${p} % · ${a} / ${b}`],
    verifying: ['Vérification…', 'Checking…'],
    failed: [(e) => `⚠ Échec du téléchargement : ${e}`, (e) => `⚠ Download failed: ${e}`],
    refused: ['⚠ Accès à Hugging Face et GitHub refusé : les modèles ne peuvent pas être téléchargés.', '⚠ Access to Hugging Face and GitHub refused: the models cannot be downloaded.'],
    deleted: ['Modèles supprimés ✓', 'Models deleted ✓'],
    deleteFailed: [(e) => `⚠ Suppression impossible : ${e}`, (e) => `⚠ Could not delete: ${e}`]
  };
  // La langue est relue à chaque affichage : i18n.js la met sur <html lang> et la change en direct
  const isEn = () => String(document.documentElement.lang || chrome.i18n?.getUILanguage?.() || navigator.language || 'fr').toLowerCase().startsWith('en');
  const t = (key, ...a) => { const v = TXT[key][isEn() ? 1 : 0]; return typeof v === 'function' ? v(...a) : v; };
  const EN_WORDS = { 'détecteur de lignes': 'line detector', 'alphabet latin': 'Latin alphabet', 'chinois et japonais': 'Chinese and Japanese', russe: 'Russian', coréen: 'Korean', japonais: 'Japanese', anglais: 'English', vietnamien: 'Vietnamese' };
  const label = (l) => (isEn() ? l.replace(/détecteur de lignes|alphabet latin|chinois et japonais|russe|coréen|japonais|anglais|vietnamien/g, (w) => EN_WORDS[w]) : l);
  const mo = (n) => `${Math.round(n / 1048576)} ${isEn() ? 'MB' : 'Mo'}`;
  const sleep = (ms) => new Promise((r) => setTimeout(() => r(null), ms));
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

  // ---------- Balisage : celui d'options.html, ou le même créé ici s'il n'y est pas ----------
  const row = (labelKids, ctlKids = []) => el('div', { className: 'row' }, el('div', { className: 'label' }, ...labelKids), el('div', { className: 'ctl' }, ...ctlKids));
  function skeleton() {
    const s = el('section', { id: 'mtl-packs', className: 'group' }, el('h2', { id: 'pkTitle' }), el('p', { id: 'pkIntro', className: 'hint' }));
    s.dataset.keep = '';
    s.append(
      row([el('b', { id: 'pkManifest' }), el('span', { id: 'pkManifestHint', className: 'hint' })]),
      row([el('b', { id: 'pkEngine' }), el('span', { id: 'pkEngineHint', className: 'hint' })]),
      el('div', { id: 'pkList' }),
      row([el('b', { id: 'pkProgress' }), el('span', { id: 'pkNote', className: 'hint' })],
        [el('button', { id: 'pkCancel', hidden: true }), el('button', { id: 'pkDelAll' })])
    );
    (document.querySelector('main') || document.body).append(s);
    return s;
  }
  const section = document.getElementById('mtl-packs') || skeleton();
  section.dataset.keep = ''; // i18n.js ne traduit pas cette section : elle le fait elle-même
  const $id = (id) => section.querySelector('#' + id);
  const setText = (id, text) => { const e = $id(id); if (e) e.textContent = text; };

  const ids = Object.keys(MTLPACKS.PACKS);
  let cache = null, dirty = true, flight = false, again = false, wasBusy = false, lastSt = null, lastSig = '', lastRuns, note = '';
  let pollTimer = 0;
  let armed = { key: null, until: 0 }; // bouton de suppression en attente de confirmation (4 s)

  // ---------- Actions ----------
  // La demande d'accès part dans le clic, avant toute attente (Firefox l'exige)
  async function download(packs) {
    const reqP = chrome.permissions.request({ origins: MTLPACKS.ORIGINS });
    let granted = false;
    try { granted = await reqP; } catch { granted = false; }
    if (!granted) { note = t('refused'); redraw(); return; }
    await chrome.runtime.sendMessage({ type: 'ENSURE_OFFSCREEN' }).catch(() => {});
    await chrome.runtime.sendMessage({ type: 'PACK_DOWNLOAD', packs }).catch(() => {});
    note = '';
    dirty = true;
    refresh();
  }

  async function removePacks(packs) {
    try {
      await MTLPACKS.remove(packs);
      chrome.runtime.sendMessage({ type: 'PACK_RESET' }).catch(() => {}); // le moteur oublie les modèles chargés en mémoire
      note = t('deleted');
    } catch (e) {
      note = t('deleteFailed', e?.message || e);
    }
    dirty = true;
    refresh();
  }

  // Suppression en deux temps : un premier clic demande confirmation (4 s), le second supprime.
  // L'état « en attente » est gardé ici, pas dans le dessin : la page peut se redessiner sans l'annuler.
  const isArmed = (key) => armed.key === key && Date.now() < armed.until;
  function twoStep(button, key, normalText, action) {
    button.textContent = isArmed(key) ? t('confirm') : normalText;
    button.onclick = () => {
      if (isArmed(key)) {
        armed = { key: null, until: 0 };
        action();
      } else {
        armed = { key, until: Date.now() + 4000 };
        redraw();
        setTimeout(redraw, 4100); // retour au texte normal sans confirmation
      }
    };
  }

  const cancelBtn = $id('pkCancel');
  if (cancelBtn) cancelBtn.onclick = () => chrome.runtime.sendMessage({ type: 'PACK_CANCEL' }).then(refresh, refresh);

  // ---------- Affichage ----------
  function redraw() { if (cache && lastSt) { lastSig = ''; render(cache, lastSt); } }

  function render(c, st) {
    lastSt = st;
    const sig = JSON.stringify([isEn(), note, c.infos, c.codeMissing, c.absent, c.manifestError, c.fileCount, st.state, st.received, st.total, st.error, armed.key && Date.now() < armed.until ? armed.key : null]);
    if (sig === lastSig) return; // rien n'a changé : on ne touche pas à la page (un clic en cours ne doit pas être perdu)
    lastSig = sig;
    const busy = st.state === 'downloading' || st.state === 'verifying';

    setText('pkTitle', t('title'));
    setText('pkIntro', t('intro'));
    setText('pkManifest', t('manifest'));
    setText('pkManifestHint', c.manifestError ? t('manifestError', c.manifestError) : c.absent ? t('manifestAbsent') : t('manifestOk', c.fileCount));
    setText('pkEngine', t('engine'));
    setText('pkEngineHint', c.codeMissing.length ? t('engineMissing', c.codeMissing.join(', ')) : t('engineOk'));

    setText('pkProgress', st.state === 'error' ? t('failed', st.error)
      : st.state === 'verifying' ? t('verifying')
      : busy ? t('downloading', st.total ? Math.min(100, Math.round((st.received / st.total) * 100)) : 0, mo(st.received), mo(st.total))
      : t('idle'));
    setText('pkNote', note);
    if (cancelBtn) { cancelBtn.hidden = !busy || st.state === 'verifying'; cancelBtn.textContent = t('cancel'); }

    const list = $id('pkList');
    if (list) {
      list.replaceChildren(...c.infos.map((i) => {
        const status = i.unsure ? t('unsure') : i.installed ? t('installed') : i.bundled ? t('bundled') : !i.known ? t('unknown') : t('missing');
        const ctl = [];
        if (i.known && !i.installed && !i.bundled && !i.unsure) ctl.push(el('button', { className: 'pk-get', textContent: t('download'), disabled: busy, onclick: () => download([i.id]) }));
        if (i.installed && !busy) {
          const b = el('button', { className: 'pk-del' });
          twoStep(b, 'del:' + i.id, t('del'), () => removePacks([i.id]));
          ctl.push(b);
        }
        const r = row([el('b', { textContent: label(i.label) }), el('span', { className: 'hint', textContent: i.known ? `${status} · ${mo(i.size)}` : status })], ctl);
        r.id = 'pkrow-' + i.id;
        return r;
      }));
    }

    const have = c.infos.filter((i) => i.installed);
    const all = $id('pkDelAll');
    if (all) {
      all.hidden = false;                    // toujours visible : désactivé tant qu'il n'y a rien à supprimer
      all.disabled = !have.length || busy;
      twoStep(all, 'all', t('delAll', Math.round(have.reduce((n, i) => n + i.size, 0) / 1048576)), () => removePacks(have.map((i) => i.id)));
    }
  }

  // ---------- Contrôle (un à la fois ; le stockage n'est relu que si nécessaire) ----------
  async function refresh() {
    if (flight) { again = true; return; }
    flight = true;
    try {
      const st = (await Promise.race([chrome.runtime.sendMessage({ type: 'PACK_STATE' }).catch(() => null), sleep(1500)])) ?? { state: 'idle', received: 0, total: 0, error: '' };
      const busy = st.state === 'downloading' || st.state === 'verifying';
      // Un téléchargement s'est terminé (même trop court pour être vu « en cours ») : on relit le stockage
      if ((wasBusy && !busy) || (lastRuns !== undefined && st.runs !== lastRuns)) { dirty = true; MTLPACKS.invalidate(); }
      wasBusy = busy;
      lastRuns = st.runs;
      if (dirty || !cache || Date.now() - cache.at > cache.ttl) {
        try {
          const m = await MTLPACKS.manifest().catch((e) => ({ files: {}, error: String(e?.message || e) }));
          const infos = await MTLPACKS.info(ids);
          const codeMissing = await MTLPACKS.codeMissing();
          const unsure = infos.some((i) => i.unsure);
          cache = { at: Date.now(), ttl: unsure ? 3000 : 30000, infos, codeMissing, absent: !!m.absent, manifestError: m.error || '', fileCount: Object.keys(m.files || {}).length };
          dirty = unsure;
        } catch (e) {
          if (!cache) cache = { at: 0, ttl: 0, infos: [], codeMissing: [], absent: false, manifestError: String(e?.message || e), fileCount: 0 };
        }
      }
      render(cache, st);
    } finally {
      flight = false;
      if (again) {
        again = false;
        refresh().catch(() => {});
      } else {
        schedulePoll();
      }
    }
  }

  // Contrôle rapide pendant un téléchargement, 3 s en cas de doute, 5 s au repos ; en pause onglet caché.
  function schedulePoll() {
    if (pollTimer) clearTimeout(pollTimer);
    pollTimer = 0;
    if (document.hidden) return;
    const delay = wasBusy ? 800 : dirty || (cache && cache.ttl > 0 && cache.ttl <= 3000) ? 3000 : 5000;
    pollTimer = setTimeout(() => {
      pollTimer = 0;
      if (!document.hidden) refresh().catch(() => {});
    }, delay);
  }

  // Changement de langue de la page (i18n.js met à jour <html lang>) : on réécrit la section tout de suite
  new MutationObserver(redraw).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (pollTimer) clearTimeout(pollTimer);
      pollTimer = 0;
    } else {
      refresh().catch(() => {});
    }
  });
  refresh().catch(() => {});
  globalThis.MTL_OPTIONS_PACKS = { refresh };
})();
