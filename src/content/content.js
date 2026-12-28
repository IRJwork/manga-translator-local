(() => {
  // Une instance vivante tourne déjà dans cette page : rien à faire.
  // Une instance orpheline (extension rechargée sans actualiser la page) est remplacée par celle-ci.
  const alive = () => {
    try {
      return !!chrome.runtime?.id;
    } catch {
      return false;
    }
  };
  
  if (window.__mtlAlive?.()) return;
  const orphan = !!window.__mtlAlive;

  if (!globalThis.MTL) {
    console.error(
      "[MTL] config.js introuvable : vérifie que src/shared/config.js est présent dans l'extension, puis recharge l'extension.",
    );
    return;
  }
  window.__mtlAlive = alive;

  const tr = (s) => globalThis.MTLI?.tr(s) ?? s; // traduit les messages affichés sur la page (jamais la page elle-même)

  if (orphan) {
    // l'ancienne instance est morte : on nettoie ce qu'elle a laissé dans la page
    document
      .querySelectorAll(".mtl-layer,.mtl-dock")
      .forEach((n) => n.remove());
    document.querySelectorAll("[data-mtl-pos]").forEach((s) => {
      s.style.position = "";
      delete s.dataset.mtlPos;
    });
    document
      .querySelectorAll("img[data-mtl-state],img[data-mtl-src]")
      .forEach((i) => {
        delete i.dataset.mtlState;
        delete i.dataset.mtlSrc;
      });
    document.documentElement.classList.remove("mtl-orig");
  }

  const DEFAULTS = {
    baseUrl: "http://localhost:1234",
    model: "",
    targetLang: "français",
    glossary: "",
    fontScale: "1",
    fontFamily: "comic",
    advanced: {},
  };

  const FONTS = {
    comic: '"MTL Comic Neue","Comic Neue","Comic Sans MS","Chalkboard SE",system-ui,sans-serif',
    balsamiq: '"MTL Balsamiq Sans","Balsamiq Sans","MTL Comic Neue","Comic Sans MS",system-ui,sans-serif',
    relief: '"MTL Comic Relief","Comic Relief","MTL Comic Neue","Comic Sans MS",system-ui,sans-serif',
    hand: '"MTL Patrick Hand","Patrick Hand","MTL Comic Neue","Comic Sans MS",system-ui,sans-serif',
    shantell: '"MTL Shantell Sans","Shantell Sans","MTL Comic Neue","Comic Sans MS",system-ui,sans-serif',
    bangers: '"MTL Bangers","Bangers","MTL Comic Neue","Comic Sans MS",system-ui,sans-serif',
    sans: 'system-ui,"Segoe UI",Roboto,Arial,sans-serif',
    serif: 'Georgia,"Times New Roman",serif',
  };

  // Polices WOFF2 embarquées (src/content/fonts.js) : décodées puis ajoutées avec FontFace.
  // Aucun téléchargement, aucune ressource web accessible et aucune dépendance à la CSP de la page.
  const FONT_DATA = globalThis.MTL_FONT_DATA || {};
  const fontLoads = new Map();
  function loadFont(k) {
    const def = FONT_DATA[k];
    if (!def || !globalThis.FontFace || !document.fonts?.add) return Promise.resolve();
    if (fontLoads.has(k)) return fontLoads.get(k);
    const loads = [];
    for (const f of def.faces || []) {
      try {
        const bin = atob(f.b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const desc = { weight: '700', style: 'normal', display: 'swap' };
        if (f.range) desc.unicodeRange = f.range;
        const face = new FontFace(def.family, bytes.buffer, desc);
        document.fonts.add(face);
        loads.push(face.load().catch(() => {}));
      } catch (e) {
        console.warn('[MTL] police :', e.message);
      }
    }
    const done = Promise.race([
      Promise.all(loads).catch(() => {}),
      new Promise((r) => setTimeout(r, 1500)),
    ]);
    fontLoads.set(k, done);
    return done;
  }
  let fontReady = Promise.resolve();

  // Styles de POSITION posés directement sur les éléments : un défaut dans la feuille de style ne peut pas les déplacer
  const POS = {
    layer:
      "position:absolute;left:0;top:0;width:0;height:0;overflow:visible;pointer-events:none;z-index:2147483646;",
    group:
      "position:absolute;left:0;top:0;overflow:hidden;container-type:inline-size;",
    bubble:
      "position:absolute;display:flex;align-items:center;justify-content:center;box-sizing:border-box;overflow:hidden;",
  };

  // ---------- Réglages avancés (page d'options) : modifiables à chaud ----------
  let AHEAD_PAGES,
    BEHIND_PAGES,
    MAX_INFLIGHT,
    MIN_W,
    MIN_H,
    MAX_TRIES,
    RETRY_DELAY,
    PAGE_TIMEOUT,
    FONT_MAX,
    FONT_SAFETY,
    CORS_FALLBACK;
  function applyAdvanced(raw) {
    const c = MTL.normalize(raw);
    AHEAD_PAGES = c.aheadPages;
    BEHIND_PAGES = c.behindPages;
    MAX_INFLIGHT = c.maxInflight;
    MIN_W = c.minPageW;
    MIN_H = c.minPageH;
    MAX_TRIES = c.maxTries;
    RETRY_DELAY = c.retryDelayS * 1000;
    PAGE_TIMEOUT = c.pageTimeoutS * 1000;
    FONT_MAX = c.fontMax;
    FONT_SAFETY = c.fontSafety;
    CORS_FALLBACK = c.corsFallback;
  }
  applyAdvanced({});
  chrome.storage.local
    .get({ advanced: {} })
    .then((s) => applyAdvanced(s.advanced));
  const REF_W = 1000,
    FONT_MIN = 5,
    DISPLAY_MIN_W = 200,
    DISPLAY_MIN_H = 100,
    TICK_MS = 1000;

  // ---------- Styles (apparence) ----------
  const style = document.createElement("style");
  style.textContent = `
    html.mtl-orig .mtl-layer{visibility:hidden}
    html.mtl-orig .mtl-peek{background:#6366f1}
    .mtl-bubble{padding:.3cqw .4cqw;background:#fff;color:#000;border-radius:1.6cqw;text-align:center;
      font-weight:700;line-height:1.22;
      font-family:var(--mtl-font,"MTL Comic Neue","Comic Neue","Comic Sans MS","Chalkboard SE",system-ui,sans-serif);
      word-break:break-word;text-wrap:balance;animation:mtl-in .2s ease-out}
    @keyframes mtl-in{from{opacity:0}to{opacity:1}}
    @keyframes mtl-slide{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
    .mtl-dock{position:fixed;right:16px;bottom:16px;z-index:2147483647;display:flex;align-items:center;gap:8px;
      pointer-events:none;font:13px/1.3 system-ui,-apple-system,"Segoe UI",sans-serif}
    .mtl-dock>*{pointer-events:auto}
    .mtl-pill{position:relative;display:flex;align-items:center;gap:8px;padding:8px 14px 11px;border-radius:12px;
      background:rgba(17,24,39,.92);color:#f9fafb;box-shadow:0 6px 24px rgba(0,0,0,.35);
      backdrop-filter:blur(6px);max-width:min(70vw,420px);cursor:pointer;animation:mtl-slide .18s ease-out}
    .mtl-dot{flex:none;width:8px;height:8px;border-radius:50%;background:var(--mtl-c,#6366f1)}
    .mtl-txt{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .mtl-bar{position:absolute;left:12px;right:12px;bottom:4px;height:3px;border-radius:2px;
      background:rgba(255,255,255,.15);overflow:hidden}
    .mtl-bar b{display:block;height:100%;width:0;background:var(--mtl-c,#6366f1);transition:width .3s}
    .mtl-peek{flex:none;display:grid;place-items:center;width:40px;height:40px;padding:0;border:0;border-radius:50%;
      background:rgba(17,24,39,.92);color:#f9fafb;box-shadow:0 6px 24px rgba(0,0,0,.35);cursor:pointer;
      opacity:.8;touch-action:none;transition:opacity .15s,transform .15s,background .15s}
    .mtl-peek:hover{opacity:1;transform:scale(1.06)}
    @media (prefers-reduced-motion:reduce){
      .mtl-bubble,.mtl-pill{animation:none}.mtl-bar b,.mtl-peek{transition:none}
    }`;
  document.head.appendChild(style);

  // ---------- Réglages appliqués en direct (taille, police, options avancées) ----------
  const applyScale = (v) =>
    document.documentElement.style.setProperty(
      "--mtl-scale",
      String(Math.min(1.3, Math.max(0.5, Number(v) || 1))),
    );
  const applyFont = (k) => {
    const key = FONTS[k] ? k : "comic";
    fontReady = loadFont(key);
    document.documentElement.style.setProperty("--mtl-font", FONTS[key]);
  };
  applyFont(DEFAULTS.fontFamily);
  chrome.storage.local
    .get({ fontScale: "1", fontFamily: "comic" })
    .then((s) => {
      applyScale(s.fontScale);
      applyFont(s.fontFamily);
    });
  chrome.storage.onChanged.addListener((ch) => {
    if (ch.fontScale) applyScale(ch.fontScale.newValue);
    if (ch.fontFamily) applyFont(ch.fontFamily.newValue); // s'applique aux prochaines pages traduites
    if (ch.advanced) applyAdvanced(ch.advanced.newValue);
  });

  // ---------- Interface sur la page : dock (pastille d'état + bouton original/traduction) ----------
  const COLORS = {
    work: "#6366f1",
    pause: "#f59e0b",
    ok: "#22c55e",
    err: "#ef4444",
    info: "#94a3b8",
  };
  let dock, pill, pillTxt, pillBar, pillTimer, peekBtn;
  let badgeKey = "";

  function getDock() {
    if (dock?.isConnected) return dock;
    dock ??= Object.assign(document.createElement("div"), {
      className: "mtl-dock",
    });
    document.body.appendChild(dock);
    return dock;
  }

  // Pastille d'état : kind = work | pause | ok | err | info ; pct = progression 0..100 (ou null)
  function toast(msg, ttl = 0, kind = "info", pct = null) {
    if (!pill) {
      pill = Object.assign(document.createElement("div"), {
        className: "mtl-pill",
        title: tr("Cliquer pour masquer"),
      });
      const dot = Object.assign(document.createElement("span"), {
        className: "mtl-dot",
      });
      pillTxt = Object.assign(document.createElement("span"), {
        className: "mtl-txt",
      });
      pillBar = Object.assign(document.createElement("i"), {
        className: "mtl-bar",
      });
      pillBar.append(document.createElement("b"));
      pill.append(dot, pillTxt, pillBar);
      pill.addEventListener("click", () => pill.remove());
    }
    pillTxt.textContent = tr(msg);
    pill.title = tr(msg);
    pill.style.setProperty("--mtl-c", COLORS[kind] ?? COLORS.info);
    pillBar.style.display = pct == null ? "none" : "";
    if (pct != null)
      pillBar.firstChild.style.width = `${Math.max(0, Math.min(100, pct))}%`;
    if (!pill.isConnected) getDock().prepend(pill);
    clearTimeout(pillTimer);
    if (ttl) pillTimer = setTimeout(() => pill.remove(), ttl);
  }

  // Badge de l'icône de l'extension, pour cet onglet (ON / II / !)
  function setBadge(text, color) {
    const key = text + color;
    if (key === badgeKey) return;
    badgeKey = key;
    chrome.runtime
      .sendMessage({ type: "MTL_BADGE", text, color })
      .catch(() => {});
  }

  function eyeIcon() {
    const NS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(NS, "svg");
    const attrs = {
      viewBox: "0 0 24 24",
      width: 20,
      height: 20,
      fill: "none",
      stroke: "currentColor",
      "stroke-width": 2,
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
    };
    for (const [k, v] of Object.entries(attrs)) svg.setAttribute(k, v);
    const path = document.createElementNS(NS, "path");
    path.setAttribute("d", "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z");
    const iris = document.createElementNS(NS, "circle");
    iris.setAttribute("cx", 12);
    iris.setAttribute("cy", 12);
    iris.setAttribute("r", 3);
    svg.append(path, iris);
    return svg;
  }

  function setOriginal(on) {
    document.documentElement.classList.toggle("mtl-orig", on);
    layers.forEach((layer) => {
      layer.style.visibility = on ? "hidden" : "";
    });
  }
  const toggleOriginal = () =>
    setOriginal(!document.documentElement.classList.contains("mtl-orig"));

  function ensurePeekButton() {
    if (peekBtn?.isConnected) return;
    if (!peekBtn) {
      peekBtn = Object.assign(document.createElement("button"), {
        className: "mtl-peek",
        title: tr(/Android/i.test(navigator.userAgent) ? "Maintenir : voir l'original" : "Maintenir : voir l'original (Alt+O : basculer)"), // pas de raccourci clavier sur Android
      });
      peekBtn.append(eyeIcon());
      peekBtn.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        setOriginal(true);
      });
      for (const ev of ["pointerup", "pointerleave", "pointercancel"]) {
        peekBtn.addEventListener(ev, () => setOriginal(false));
      }
    }
    getDock().append(peekBtn);
  }

  // ---------- État ----------
  let running = false;
  let gen = 0; // change à chaque "Retirer" : ignore les réponses en retard
  let inflight = 0;
  let needsReset = true; // 1re page : on repart d'un contexte de traduction vide
  let placeRaf = 0;
  let placeWatch = 0;
  let placeFull = false;
  let lastFarCheck = -Infinity;
  let tickId = 0;
  let lastChap = "";
  let pausedUntil = 0; // pause générale (serveur indisponible) : aucune page n'est lancée avant cette date
  let backoff = 0;
  let pauseReason = "";
  let progress = { done: 0, total: 0 };
  let emptyPages = 0; // pages sans texte détecté (pour expliquer pourquoi rien ne s'affiche)
  const queue = [];
  const retry = new Map(); // img -> { tries, sys, at }
  const activePages = new Map(); // img -> AbortController (traduction en cours, annulable)
  const CLIENT_ID =
    globalThis.crypto?.randomUUID?.() ||
    `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  let reqSeq = 0;
  const cancelError = () => {
    const e = new Error("Traduction annulée");
    e.name = "AbortError";
    return e;
  };
  function cancelActivePages() {
    for (const ctl of [...activePages.values()]) ctl.abort();
  }
  const groups = new Map(); // img -> { img, g, scroller, x, y, w, h, far, hidden }
  const layers = new Map(); // scroller (ou null = page) -> couche de bulles

  // ---------- Couches de bulles ----------
  function getLayer(scroller) {
    let layer = layers.get(scroller);
    if (layer?.isConnected) return layer;
    layer = document.createElement("div");
    layer.className = "mtl-layer";
    layer.style.cssText = POS.layer;
    if (document.documentElement.classList.contains("mtl-orig"))
      layer.style.visibility = "hidden";
    if (scroller) {
      if (getComputedStyle(scroller).position === "static") {
        scroller.style.position = "relative";
        scroller.dataset.mtlPos = "1";
      }
      scroller.appendChild(layer); // défile avec son conteneur : aucun retard possible
    } else {
      document.documentElement.appendChild(layer);
    }
    layers.set(scroller, layer);
    return layer;
  }

  // Conteneur de défilement interne éventuel (null = c'est la fenêtre qui défile)
  function scrollParent(img) {
    for (
      let el = img.parentElement;
      el && el !== document.body && el !== document.documentElement;
      el = el.parentElement
    ) {
      if (
        /(auto|scroll|overlay)/.test(getComputedStyle(el).overflowY) &&
        el.scrollHeight > el.clientHeight + 1
      ) {
        return el;
      }
    }
    return null;
  }

  // ---------- Construction des bulles ----------
  // Recherche binaire menée en parallèle sur toutes les bulles d'une page : les écritures de style sont
  // groupées avant les lectures, ce qui donne un seul calcul de mise en page par passe au lieu d'un par essai et par bulle.
  function fitFonts(els) {
    const n = els.length;
    if (!n) return;
    const lo = new Array(n).fill(FONT_MIN);
    const hi = new Array(n).fill(FONT_MAX);
    const mids = new Array(n);
    for (;;) {
      let active = 0;
      for (let i = 0; i < n; i++) {
        if (lo[i] >= hi[i]) continue;
        active++;
        mids[i] = (lo[i] + hi[i] + 1) >> 1;
        els[i].style.fontSize = mids[i] + "px";
      }
      if (!active) break;
      for (let i = 0; i < n; i++) {
        if (lo[i] >= hi[i]) continue;
        const el = els[i];
        const fits =
          el.scrollHeight <= el.clientHeight + 1 &&
          el.scrollWidth <= el.clientWidth + 1;
        if (fits) lo[i] = mids[i];
        else hi[i] = mids[i] - 1;
      }
    }
    for (let i = 0; i < n; i++) {
      const px = Math.max(FONT_MIN, lo[i] * FONT_SAFETY); // marge de confort : le texte ne touche pas les bords
      // --mtl-scale : réglage « Taille du texte » du popup (1 = taille calculée)
      els[i].style.fontSize =
        `calc(${((px / REF_W) * 100).toFixed(3)}cqw * var(--mtl-scale, 1))`;
    }
  }

  function buildGroup(img, bubbles) {
    const g = document.createElement("div");
    g.className = "mtl-group";
    g.style.cssText = POS.group;
    const refH = Math.round((REF_W * img.naturalHeight) / img.naturalWidth);
    Object.assign(g.style, {
      visibility: "hidden",
      transform: "translate(-99999px,0)",
      width: REF_W + "px",
      height: refH + "px",
    });
    getLayer(null).appendChild(g); // mesure hors écran, à la largeur de référence

    const items = [];
    for (const { box, translation, bg, bg2, fg, free } of bubbles) {
      if (
        !Array.isArray(box) ||
        box.length !== 4 ||
        !box.every(Number.isFinite)
      )
        continue; // données invalides : ignorées
      const [x1, y1, x2, y2] = box;
      if (x2 <= x1 || y2 <= y1) continue;
      const el = document.createElement("div");
      el.className = "mtl-bubble";
      el.style.cssText = POS.bubble;
      el.textContent = translation;
      Object.assign(el.style, {
        left: `${x1 / 10}%`,
        top: `${y1 / 10}%`,
        width: `${(x2 - x1) / 10}%`,
        height: `${(y2 - y1) / 10}%`,
        ...(bg && { background: bg2 || bg, color: fg }), // fond mesuré : uni ou dégradé
        ...(free && bg && { boxShadow: `0 0 .8cqw .5cqw ${bg}` }), // texte hors bulle : fondu dans le dessin
      });
      g.appendChild(el);
      items.push(el);
    }
    // Marge intérieure proportionnelle à la bulle : lectures groupées, puis écritures groupées
    const pads = items.map((el) =>
      Math.min(9, 0.07 * Math.min(el.clientWidth, el.clientHeight)),
    );
    items.forEach((el, i) => {
      const p = pads[i];
      el.style.padding = `${((p * 0.8) / REF_W) * 100}cqw ${(p / REF_W) * 100}cqw`;
    });
    fitFonts(items);
    g.style.visibility = "";
    return g;
  }

  // ---------- Collage à l'image ----------
  const round = Math.round;

  function place(rec) {
    const { img, g, scroller } = rec;
    if (!img.isConnected) return false;
    const r = img.getBoundingClientRect();
    const vh = window.innerHeight;
    rec.far = r.bottom < -3 * vh || r.top > 4 * vh;

    const hidden = !(r.width >= 1 && r.height >= 1); // inclut les valeurs invalides
    if (hidden !== rec.hidden) {
      g.style.display = hidden ? "none" : "";
      rec.hidden = hidden;
    }
    if (hidden) return true;

    let x, y;
    if (scroller) {
      const s = scroller.getBoundingClientRect();
      x = r.left - s.left - scroller.clientLeft + scroller.scrollLeft;
      y = r.top - s.top - scroller.clientTop + scroller.scrollTop;
    } else {
      x = r.left + window.scrollX;
      y = r.top + window.scrollY;
    }
    x = round(x);
    y = round(y);
    const w = round(r.width),
      h = round(r.height);

    if (x !== rec.x || y !== rec.y) {
      g.style.transform = `translate(${x}px,${y}px)`;
      rec.x = x;
      rec.y = y;
    }
    if (w !== rec.w || h !== rec.h) {
      g.style.width = w + "px";
      g.style.height = h + "px";
      rec.w = w;
      rec.h = h;
    }
    return true;
  }

  // Positionnement événementiel : un seul rAF par rafale de scroll/redimensionnement, aucun rAF permanent.
  // Les pages lointaines ne sont revérifiées qu'au plus toutes les 500 ms (ou par le filet de sécurité lent).
  const FAR_CHECK_MS = 500,
    PLACE_WATCH_MS = 2000;

  function placeAll() {
    placeRaf = 0;
    if (document.hidden) return;
    const now = performance.now();
    const full = placeFull || now - lastFarCheck >= FAR_CHECK_MS;
    placeFull = false;
    if (full) lastFarCheck = now;
    for (const [img, rec] of groups) {
      if (rec.far && !full) continue;
      if (!place(rec)) {
        rec.g.remove();
        groups.delete(img);
        ro.unobserve(img);
      }
    }
    if (!groups.size) stopPlaceWatch();
  }

  function schedulePlace(full = false) {
    if (!groups.size || document.hidden) return;
    if (full) placeFull = true;
    if (!placeRaf) placeRaf = requestAnimationFrame(placeAll);
  }

  function stopPlaceWatch() {
    if (placeWatch) {
      clearInterval(placeWatch);
      placeWatch = 0;
    }
  }

  function startPlaceWatch() {
    if (placeWatch || document.hidden || !groups.size) return;
    placeWatch = setInterval(() => schedulePlace(true), PLACE_WATCH_MS);
  }

  const ro = new ResizeObserver((entries) => {
    for (const e of entries) {
      const rec = groups.get(e.target);
      if (rec && !place(rec)) {
        rec.g.remove();
        groups.delete(e.target);
        ro.unobserve(e.target);
        if (!groups.size) stopPlaceWatch();
      }
    }
  });

  function render(img, bubbles) {
    if (!bubbles.length) return;
    groups.get(img)?.g.remove();
    const scroller = scrollParent(img);
    const g = buildGroup(img, bubbles);
    getLayer(scroller).appendChild(g);
    const rec = {
      img,
      g,
      scroller,
      x: -99999,
      y: -99999,
      w: -1,
      h: -1,
      far: false,
      hidden: null,
    };
    groups.set(img, rec);
    ensurePeekButton();
    place(rec);
    ro.observe(img);
    startPlaceWatch();
  }

  // Retire les bulles d'une image et la remet à zéro (le site a changé son contenu)
  function resetImg(img) {
    const rec = groups.get(img);
    if (rec) {
      rec.g.remove();
      groups.delete(img);
      ro.unobserve(img);
      if (!groups.size) {
        stopPlaceWatch();
        if (placeRaf) {
          cancelAnimationFrame(placeRaf);
          placeRaf = 0;
        }
      }
    }
    delete img.dataset.mtlState;
    delete img.dataset.mtlSrc;
    retry.delete(img);
  }

  // ---------- Sélection des pages à traduire ----------
  const isReady = (img) =>
    img.complete && img.naturalWidth >= MIN_W && img.naturalHeight >= MIN_H;
  const curSrc = (img) => img.currentSrc || img.src;

  // Un seul getBoundingClientRect() par image et par passage : le rectangle est réutilisé pour choisir la page courante.
  function pageCandidates() {
    const out = [];
    for (const img of document.images) {
      // Image déjà chargée mais trop petite par nature (icône, vignette…) : inutile de mesurer sa mise en page
      if (
        img.complete &&
        img.naturalWidth > 0 &&
        (img.naturalWidth < MIN_W || img.naturalHeight < MIN_H)
      )
        continue;
      const r = img.getBoundingClientRect();
      const hidden = r.width < 1 || r.height < 1; // masquée / préchargée par le site : gardée
      const bigEnough = r.width >= DISPLAY_MIN_W && r.height >= DISPLAY_MIN_H;
      if (isReady(img)) {
        if (hidden || bigEnough) out.push({ img, r }); // chargée : écarte les petites images affichées
      } else if (
        !(img.complete && img.naturalWidth > 0) &&
        r.width >= 200 &&
        r.height >= 200
      ) {
        out.push({ img, r }); // pas encore chargée : on la suit
      }
    }
    return out;
  }

  // Un même <img> peut recevoir une nouvelle image (MangaDex, mode "une page") : on repart de zéro
  function checkSwap(img) {
    const s = img.dataset.mtlSrc;
    if (s && s !== curSrc(img) && img.dataset.mtlState !== "busy")
      resetImg(img);
  }

  function schedule() {
    if (!running || document.hidden) return;
    const candidates = pageCandidates();
    if (!candidates.length) return;
    const pages = candidates.map((c) => c.img);
    pages.forEach(checkSwap);

    // Page courante = celle qui occupe le plus de place à l'écran (ignore les éléments fixes ou minuscules)
    const vw = window.innerWidth,
      vh = window.innerHeight;
    let cur = -1,
      best = 0;
    for (let i = 0; i < candidates.length; i++) {
      const r = candidates[i].r;
      const a =
        Math.max(0, Math.min(r.right, vw) - Math.max(r.left, 0)) *
        Math.max(0, Math.min(r.bottom, vh) - Math.max(r.top, 0));
      if (a > best) {
        best = a;
        cur = i;
      }
    }
    if (cur < 0) {
      // aucune page à l'écran : la première affichée sous l'écran, sinon la dernière au-dessus
      for (let i = 0; i < candidates.length; i++) {
        const r = candidates[i].r;
        if (r.height < 1) continue;
        cur = i;
        if (r.top >= vh) break;
      }
    }
    if (cur < 0) cur = 0;

    const from = Math.max(0, cur - BEHIND_PAGES);
    const to = Math.min(pages.length - 1, cur + AHEAD_PAGES);
    // Priorité : page courante, puis les suivantes dans l'ordre, puis les précédentes
    const ordered = [
      ...pages.slice(cur, to + 1),
      ...pages.slice(from, cur).reverse(),
    ];
    const rank = new Map(ordered.map((img, i) => [img, i]));

    for (let i = queue.length - 1; i >= 0; i--) {
      if (!queue[i].isConnected || !rank.has(queue[i])) {
        delete queue[i].dataset.mtlState;
        queue.splice(i, 1);
      }
    }
    // Page quittée, hors de la fenêtre de lecture ou dont l'image a changé : on abandonne sa traduction
    // pour ne pas encombrer le moteur ni retarder les pages courantes.
    for (const [img, ctl] of [...activePages]) {
      if (
        !img.isConnected ||
        !rank.has(img) ||
        (img.dataset.mtlSrc && curSrc(img) !== img.dataset.mtlSrc)
      )
        ctl.abort();
    }

    const now = Date.now();
    for (const img of ordered) {
      if (img.dataset.mtlState) continue;
      if ((retry.get(img)?.at ?? 0) > now) continue; // en attente avant une nouvelle tentative
      if (!isReady(img)) {
        if (img.loading === "lazy") img.loading = "eager"; // force le chargement des pages à venir
        continue;
      }
      img.dataset.mtlState = "queued";
      queue.push(img);
    }
    queue.sort((a, b) => rank.get(a) - rank.get(b));
    progress = {
      done: ordered.filter((i) => i.dataset.mtlState === "done").length,
      total: ordered.length,
    };
    pump();
  }

  function pump() {
    const paused = Date.now() < pausedUntil;
    while (running && !paused && inflight < MAX_INFLIGHT && queue.length) {
      const img = queue.shift();
      inflight++;
      img.dataset.mtlState = "busy";
      processImage(img).finally(() => {
        inflight--;
        schedule();
        if (running && !inflight && !queue.length && !retry.size) {
          const errs = document.querySelectorAll(
            'img[data-mtl-state="err"]',
          ).length;
          if (errs) {
            toast(
              `${errs} page(s) ignorée(s) · Démarrer pour réessayer`,
              0,
              "err",
            );
            setBadge("!", COLORS.err);
          } else {
            toast(
              `Tout est traduit${emptyPages ? ` · ${emptyPages} page(s) sans texte détecté` : ""}`,
              2500,
              "ok",
              100,
            );
          }
        }
      });
    }
    if (!running) return;
    if (paused) {
      toast(
        `En pause : ${pauseReason} — reprise dans ${Math.ceil((pausedUntil - Date.now()) / 1000)} s`,
        0,
        "pause",
      );
      setBadge("II", COLORS.pause);
    } else if (inflight || queue.length) {
      const pct = progress.total
        ? (progress.done / progress.total) * 100
        : null;
      toast(
        `Traduction · ${progress.done}/${progress.total} pages`,
        0,
        "work",
        pct,
      );
      setBadge("ON", COLORS.ok);
    }
  }

  // ---------- Lecture des images ----------
  const blobToDataUrl = (blob) =>
    new Promise((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(r.result);
      r.onerror = () => rej(r.error);
      r.readAsDataURL(blob);
    });

  // blob: (MangaDex…) : l'extension ne peut pas télécharger cette adresse, on lit les octets ici, dans la page
  async function readLocalImage(img, src) {
    try {
      const res = await fetch(src);
      if (!res.ok) throw new Error("HTTP " + res.status);
      return await blobToDataUrl(await res.blob());
    } catch {
      // Blob révoqué par le site (l'image reste affichée) : on redessine l'image déjà décodée
      const bmp = await createImageBitmap(img);
      try {
        const c = new OffscreenCanvas(bmp.width, bmp.height);
        c.getContext("2d").drawImage(bmp, 0, 0);
        return await blobToDataUrl(
          await c.convertToBlob({ type: "image/jpeg", quality: 0.92 }),
        );
      } finally {
        bmp.close();
      }
    }
  }

  // Si le téléchargement par l'extension est refusé (403…) : on recharge l'image depuis la page, CORS autorisé
  // pour ce seul CDN. La requête porte les cookies, le Referer et l'Origin du site.
  const viaPageHosts = new Set(); // CDN qui refusent l'extension : leurs images passent directement par la page
  const corsReady = new Set(); // CDN pour lesquels la règle CORS est déjà installée

  const hostOf = (src) => {
    try {
      return new URL(src, location.href).hostname;
    } catch {
      return "";
    }
  };

  async function readViaCors(src) {
    const host = hostOf(src);
    if (!corsReady.has(host)) {
      const r = await chrome.runtime.sendMessage({ type: "ALLOW_CORS", host });
      if (!r?.ok)
        throw new Error(
          "Règle CORS refusée : " + (r?.error || "pas de réponse"),
        );
      corsReady.add(host);
    }
    const im = new Image();
    im.crossOrigin = "anonymous"; // sans cookies : seules des images publiques sont lisibles
    await new Promise((ok, ko) => {
      im.onload = ok;
      im.onerror = () => ko(new Error("Rechargement depuis la page refusé"));
      im.src = src;
    });
    const bmp = await createImageBitmap(im);
    try {
      if (bmp.width * bmp.height > 120e6)
        throw new Error("Image refusée : dimensions trop grandes");
      const c = new OffscreenCanvas(bmp.width, bmp.height);
      c.getContext("2d").drawImage(bmp, 0, 0);
      return await blobToDataUrl(
        await c.convertToBlob({ type: "image/jpeg", quality: 0.95 }),
      );
    } finally {
      bmp.close();
    }
  }

  // ---------- Communication avec le document offscreen ----------
  let offscreenP = null;
  function ensureOffscreen() {
    offscreenP ??= chrome.runtime
      .sendMessage({ type: "ENSURE_OFFSCREEN", referer: location.origin + "/" })
      .then((r) => {
        if (!r?.ok)
          throw new Error(
            "Offscreen indisponible : " +
              (r?.error || "pas de réponse du service worker"),
          );
      })
      .catch((e) => {
        offscreenP = null;
        // Moteur injoignable (service worker endormi ou absent) : traité comme une pause avec reprise automatique
        throw /^Offscreen indisponible/.test(e.message)
          ? e
          : new Error("Offscreen indisponible : " + e.message);
      });
    return offscreenP;
  }

  function raceAbort(promise, signal) {
    if (!signal) return promise;
    if (signal.aborted) {
      Promise.resolve(promise).catch(() => {});
      return Promise.reject(cancelError());
    }
    return new Promise((resolve, reject) => {
      const onAbort = () => {
        cleanup();
        reject(cancelError());
      };
      const cleanup = () => signal.removeEventListener("abort", onAbort);
      signal.addEventListener("abort", onAbort, { once: true });
      Promise.resolve(promise).then(
        (v) => {
          cleanup();
          resolve(v);
        },
        (e) => {
          cleanup();
          reject(e);
        },
      );
    });
  }

  async function translateRemote(payload, key, reset, reqId, signal) {
    const settings = {
      ...(await chrome.storage.local.get(DEFAULTS)),
      incognito: !!chrome.extension?.inIncognitoContext,
    };
    if (signal?.aborted) throw cancelError();
    for (let attempt = 0; attempt < 2; attempt++) {
      await ensureOffscreen();
      if (signal?.aborted) throw cancelError();
      const res = await raceAbort(
        chrome.runtime.sendMessage({
          type: "OFFSCREEN_TRANSLATE",
          reqId,
          clientId: CLIENT_ID,
          url: payload,
          key,
          settings,
          reset,
        }),
        signal,
      ).catch((e) => {
        if (e?.name === "AbortError") throw e;
        return undefined;
      });
      if (res) {
        if (!res.ok) {
          const err = new Error(res.error || "Erreur inconnue");
          if (res.cancelled) err.name = "AbortError";
          throw err;
        }
        return res;
      }
      if (signal?.aborted) throw cancelError();
      offscreenP = null; // pas de réponse : document fermé ou pas encore prêt, on le recrée
      await raceAbort(new Promise((r) => setTimeout(r, 400)), signal);
    }
    throw new Error("Aucune réponse du document offscreen (voir sa console)");
  }

  function giveUp(img, e) {
    retry.delete(img);
    img.dataset.mtlState = "err";
    toast("Page ignorée : " + e.message, 4000, "err");
  }

  async function processImage(img) {
    const myGen = gen;
    const src = curSrc(img);
    if (!src) {
      delete img.dataset.mtlState;
      return;
    }
    img.dataset.mtlSrc = src;
    const reset = needsReset;
    needsReset = false;
    const pageCtl = new AbortController();
    activePages.set(img, pageCtl);
    const signal = pageCtl.signal;

    // Chaque tentative a son propre identifiant et son délai ; à l'expiration ou à l'annulation,
    // le moteur reçoit OFFSCREEN_CANCEL pour libérer tout de suite sa file.
    const runRemote = async (payload) => {
      if (signal.aborted) throw cancelError();
      const reqId = `${CLIENT_ID}:${++reqSeq}`;
      const ctl = new AbortController();
      let timedOut = false;
      const onPageAbort = () => ctl.abort();
      signal.addEventListener("abort", onPageAbort, { once: true });
      if (signal.aborted) ctl.abort();
      const timer = setTimeout(() => {
        timedOut = true;
        ctl.abort();
      }, PAGE_TIMEOUT);
      ctl.signal.addEventListener(
        "abort",
        () => {
          chrome.runtime
            .sendMessage({
              type: "OFFSCREEN_CANCEL",
              reqId,
              clientId: CLIENT_ID,
            })
            .catch(() => {});
        },
        { once: true },
      );
      try {
        return await translateRemote(payload, src, reset, reqId, ctl.signal);
      } catch (e) {
        if (timedOut) throw new Error("Délai dépassé (page)");
        throw e;
      } finally {
        clearTimeout(timer);
        signal.removeEventListener("abort", onPageAbort);
      }
    };

    try {
      // blob: lu dans la page ; CDN déjà connu pour refuser l'extension : lu par la page ; sinon l'extension télécharge
      const host = hostOf(src);
      let payload = src;
      if (src.startsWith("blob:")) payload = await readLocalImage(img, src);
      else if (CORS_FALLBACK && viaPageHosts.has(host))
        payload = await readViaCors(src);
      if (signal.aborted) throw cancelError();

      let res;
      try {
        res = await runRemote(payload);
      } catch (e) {
        if (signal.aborted) throw e;
        // Téléchargement refusé (403…) : on recharge l'image depuis la page, CORS autorisé pour ce CDN
        if (
          !CORS_FALLBACK ||
          !/Image inaccessible/.test(e.message) ||
          payload !== src
        )
          throw e;
        console.warn(
          "[MTL] téléchargement refusé, lecture depuis la page :",
          e.message,
        );
        const viaPage = await readViaCors(src);
        if (signal.aborted) throw cancelError();
        res = await runRemote(viaPage);
        viaPageHosts.add(host); // ça marche : les prochaines images de ce CDN passeront directement par la page
      }

      if (signal.aborted || myGen !== gen) return; // "Retirer" ou page quittée entre-temps
      backoff = 0; // la chaîne fonctionne : on repart normalement
      pausedUntil = 0;
      if (curSrc(img) !== src) {
        // le site a changé l'image entre-temps : on recommencera
        resetImg(img);
        return;
      }
      retry.delete(img);
      img.dataset.mtlState = "done";
      if (!res.bubbles.length && !res.skipped) emptyPages++;
      if (res.bubbles.length) {
        await fontReady; // la police choisie est mesurée seulement une fois chargée (ajustement des bulles fiable)
        if (signal.aborted || myGen !== gen) return;
        render(img, res.bubbles);
      }
    } catch (e) {
      if (signal.aborted || myGen !== gen) {
        if (reset) needsReset = true; // le contexte de traduction n'a pas forcément été remis à zéro
        delete img.dataset.mtlState;
        return;
      }
      console.warn("[MTL]", e);
      img.dataset.mtlErr = String(e.message).slice(0, 140); // raison du dernier échec, consultable dans la console
      if (reset) needsReset = true;

      if (/context invalidated/i.test(e.message)) {
        stop();
        toast("Extension rechargée : actualise la page.", 0, "err");
        return;
      }
      delete img.dataset.mtlState;
      const r = retry.get(img) ?? { tries: 0, sys: 0, at: 0 };

      if (/Modèle de détection absent/i.test(e.message)) {
        // rien ne peut être traduit tant que le modèle n'est pas installé
        stop();
        toast(e.message, 0, "err");
        return;
      }
      if (/Téléchargement du modèle/i.test(e.message)) {
        // le modèle se télécharge : attente sans compter d'échec
        pausedUntil = Date.now() + 3000;
        pauseReason = e.message;
        r.at = pausedUntil;
        retry.set(img, r);
        return;
      }

      if (/LM Studio|Ollama|offscreen|délai dépassé/i.test(e.message)) {
        // Serveur (ou moteur) qui ne répond pas : pause générale à attente croissante, puis reprise automatique
        backoff = Math.min(60000, backoff ? backoff * 2 : 5000);
        pausedUntil = Date.now() + backoff;
        pauseReason = /offscreen|service worker/i.test(e.message)
          ? "Moteur de traduction injoignable · popup › Redémarrer"
          : e.message.slice(0, 90);
        r.at = pausedUntil;
        if (++r.sys >= 4) return giveUp(img, e); // cette page semble poser problème : on l'abandonne
      } else {
        r.at = Date.now() + RETRY_DELAY * ++r.tries; // problème propre à cette page (image inaccessible…)
        if (r.tries >= MAX_TRIES) return giveUp(img, e);
      }
      retry.set(img, r);
    } finally {
      if (activePages.get(img) === pageCtl) activePages.delete(img);
    }
  }

  // ---------- Déclencheurs ----------
  let timer = 0;
  const scheduleSoon = () => {
    if (!timer)
      timer = setTimeout(() => {
        timer = 0;
        schedule();
      }, 120);
  };
  window.addEventListener(
    "scroll",
    () => {
      scheduleSoon();
      schedulePlace();
    },
    { passive: true, capture: true },
  ); // capture : conteneurs internes
  window.addEventListener("resize", () => {
    scheduleSoon();
    schedulePlace(true);
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      stopPlaceWatch();
      if (placeRaf) {
        cancelAnimationFrame(placeRaf);
        placeRaf = 0;
      }
      return;
    }
    if (groups.size) {
      startPlaceWatch();
      schedulePlace(true);
    }
    scheduleSoon();
  });
  document.addEventListener(
    "load",
    (e) => {
      if (!(e.target instanceof HTMLImageElement)) return;
      checkSwap(e.target); // nouvelle image sur le même élément : les anciennes bulles disparaissent tout de suite
      scheduleSoon();
      if (groups.size) schedulePlace(true);
    },
    true,
  );

  const ours = (n) =>
    (n instanceof Element ? n : n.parentElement)?.closest(
      ".mtl-layer,.mtl-dock",
    );
  const mo = new MutationObserver((muts) => {
    if (!muts.every((m) => ours(m.target))) {
      scheduleSoon();
      if (groups.size) schedulePlace(true);
    }
  });

  const chapterId = () => location.pathname.split("/").slice(0, 3).join("/");

  // ---------- Commandes ----------
  function start() {
    if (running) {
      // Nouveau clic sur Démarrer : on relance les pages en erreur et on lève la pause
      retry.clear();
      pausedUntil = 0;
      backoff = 0;
      document
        .querySelectorAll('img[data-mtl-state="err"]')
        .forEach((i) => delete i.dataset.mtlState);
      toast("Relance de la traduction…", 2000, "work");
      schedule();
      return;
    }
    running = true;
    lastChap = chapterId();
    ensureOffscreen().catch((e) => toast(e.message, 5000, "err")); // crée le document + charge le modèle tout de suite
    mo.observe(document.documentElement, { childList: true, subtree: true });
    tickId = setInterval(() => {
      const chap = chapterId();
      if (chap !== lastChap) {
        // nouveau chapitre (site à navigation interne) : contexte de traduction remis à zéro
        lastChap = chap;
        needsReset = true;
        cancelActivePages(); // les pages de l'ancien chapitre n'occupent plus le moteur
      }
      if (!document.hidden) schedule(); // filet de sécurité : ne dépend d'aucun événement
    }, TICK_MS);
    setBadge("ON", COLORS.ok);
    toast("Traduction automatique activée", 2500, "ok");
    schedule();
  }

  function stop() {
    running = false;
    mo.disconnect();
    clearInterval(tickId);
    cancelActivePages();
    queue.splice(0).forEach((img) => delete img.dataset.mtlState);
    setBadge("", "");
    toast("Traduction automatique arrêtée", 2000);
  }

  function clearAll() {
    stop();
    gen++;
    retry.clear();
    groups.forEach(({ g }) => g.remove());
    groups.clear();
    ro.disconnect();
    layers.forEach((layer, scroller) => {
      layer.remove();
      if (scroller?.dataset.mtlPos) {
        scroller.style.position = "";
        delete scroller.dataset.mtlPos;
      }
    });
    layers.clear();
    if (placeRaf) {
      cancelAnimationFrame(placeRaf);
      placeRaf = 0;
    }
    placeFull = false;
    lastFarCheck = -Infinity;
    stopPlaceWatch();
    setOriginal(false);
    peekBtn?.remove();
    document.querySelectorAll("img[data-mtl-state]").forEach((i) => {
      delete i.dataset.mtlState;
      delete i.dataset.mtlSrc;
    });
    needsReset = true;
    progress = { done: 0, total: 0 };
    emptyPages = 0;
  }

  // Page quittée ou rechargée : on libère tout de suite les traductions en cours dans le moteur
  window.addEventListener(
    "pagehide",
    () => {
      cancelActivePages();
      chrome.runtime
        .sendMessage({ type: "OFFSCREEN_CANCEL_CLIENT", clientId: CLIENT_ID })
        .catch(() => {});
    },
    true,
  );

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg.type === "MTL_START") start();
    else if (msg.type === "MTL_STOP") stop();
    else if (msg.type === "MTL_CLEAR") clearAll();
    else if (msg.type === "MTL_TOGGLE") toggleOriginal();
    else if (msg.type === "MTL_STATUS") {
      sendResponse({
        running,
        paused: Date.now() < pausedUntil,
        inflight,
        queued: queue.length,
        done: progress.done,
        total: progress.total,
        errors: document.querySelectorAll('img[data-mtl-state="err"]').length,
      });
    }
  });

  // Un canal fermé est un incident transitoire (document offscreen recréé) : on le journalise
  window.addEventListener("unhandledrejection", (e) => {
    const m = e.reason?.message ?? "";
    if (/message channel closed|Extension context invalidated/i.test(m)) {
      console.warn("[MTL] canal fermé (ignoré) :", m);
      e.preventDefault();
    }
  });
})();
