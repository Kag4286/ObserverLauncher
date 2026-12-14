// ObserverLauncher Website Controller (v13.2.0)
// Lean, zero-dependency vanilla JS: live GitHub release resolver, desktop showcase switcher,
// accessible lightbox dialog, Dark/Light theme toggle, EN/VI i18n, and CLI copy.
(() => {
  const FALLBACK_VERSION = 'v13.2.1';
  const REPO_API = 'https://api.github.com/repos/Kag4286/ObserverLauncher/releases/latest';
  const RELEASES_URL = 'https://github.com/Kag4286/ObserverLauncher/releases/latest';

  const SHOTS = [
    { src: 'docs/screenshot-overview.png', w: 1440, h: 900, tabKey: 'shot.0.tab', descKey: 'shot.0.desc', alt: 'ObserverLauncher Overview interface' },
    { src: 'docs/screenshot-worldmap.png', w: 1440, h: 900, tabKey: 'shot.1.tab', descKey: 'shot.1.desc', alt: 'ObserverLauncher World Map 2.0 interface' },
    { src: 'docs/screenshot-player-inspector.png', w: 1920, h: 1080, tabKey: 'shot.2.tab', descKey: 'shot.2.desc', alt: 'ObserverLauncher 3D Player Inspector interface' },
    { src: 'docs/screenshot-content.png', w: 1440, h: 900, tabKey: 'shot.3.tab', descKey: 'shot.3.desc', alt: 'ObserverLauncher Content and Config Editor interface' },
    { src: 'docs/screenshot-performance.png', w: 1440, h: 900, tabKey: 'shot.4.tab', descKey: 'shot.4.desc', alt: 'ObserverLauncher Performance and Spark profiler interface' },
    { src: 'docs/screenshot-personal-theme.png', w: 1440, h: 900, tabKey: 'shot.5.tab', descKey: 'shot.5.desc', alt: 'ObserverLauncher Personal Theme customization with custom wallpaper' },
  ];

  // Resolve asset paths both on GitHub Pages (_site root) and local /website/ preview.
  const isLocalSubdir = /\/website(\/|$)/.test(location.pathname);
  function assetUrl(rel) {
    if (!isLocalSubdir) return rel;
    if (rel.startsWith('fonts/') || rel.startsWith('software/')) return '../src/renderer/assets/' + rel;
    if (rel.startsWith('docs/') || rel.startsWith('build/')) return '../' + rel;
    return rel;
  }

  if (isLocalSubdir) {
    const fl = document.getElementById('fontsStylesheet');
    if (fl) fl.href = assetUrl('fonts/fonts.css');
    const fp = document.getElementById('fontPreload');
    if (fp) fp.href = assetUrl('fonts/manrope-latin-wght-normal.woff2');
    document.querySelectorAll('[data-asset]').forEach((el) => {
      const rel = el.getAttribute('data-asset');
      if (rel) el.setAttribute('src', assetUrl(rel));
    });
  }

  const ASSET_VER = '13.2.1';
  const SUPPORTED_LANGS = ['en', 'vi', 'es', 'pt-BR', 'de', 'ru', 'zh-CN'];
  const localeCache = {};
  let currentLang = (() => {
    try {
      const saved = localStorage.getItem('ol_web_lang');
      if (SUPPORTED_LANGS.includes(saved)) return saved;
    } catch {}
    const nav = String(navigator.language || '').toLowerCase();
    if (nav.startsWith('vi')) return 'vi';
    if (nav.startsWith('es')) return 'es';
    if (nav.startsWith('pt')) return 'pt-BR';
    if (nav.startsWith('de')) return 'de';
    if (nav.startsWith('ru')) return 'ru';
    if (nav.startsWith('zh')) return 'zh-CN';
    return 'en';
  })();
  let currentShot = 0;
  let releaseState = { status: 'loading', tag: FALLBACK_VERSION, win: null, linux: null };

  const isLinux = /linux/i.test(navigator.userAgent || '') && !/android/i.test(navigator.userAgent || '');

  function announce(msg) {
    const el = document.getElementById('srStatus');
    if (!el || !msg) return;
    el.textContent = '';
    requestAnimationFrame(() => { el.textContent = msg; });
  }

  function t(key, fallback = '') {
    const dict = localeCache[currentLang] || localeCache.en || {};
    return dict[key] ?? fallback;
  }

  function loadLocale(lang) {
    if (localeCache[lang]) return Promise.resolve(localeCache[lang]);
    return new Promise((resolve) => {
      const s = document.createElement('script');
      s.src = `locales/${lang}.js?v=${ASSET_VER}`;
      s.onload = () => {
        const loaded = window.__OBSERVER_WEB_LOCALES && window.__OBSERVER_WEB_LOCALES[lang];
        if (loaded) localeCache[lang] = loaded;
        resolve(localeCache[lang] || {});
      };
      s.onerror = () => resolve({});
      document.head.appendChild(s);
    });
  }

  function formatMB(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return '';
    return `${(bytes / 1048576).toFixed(1)} MB`;
  }

  function renderReleaseUi() {
    const verEl = document.getElementById('headerVer');
    const priBtn = document.getElementById('dlPrimary');
    const priLbl = document.getElementById('dlPrimaryLabel');
    const secBtn = document.getElementById('dlSecondary');
    const secLbl = document.getElementById('dlSecondaryLabel');
    const metaEl = document.getElementById('releaseMeta');

    if (verEl) verEl.textContent = releaseState.tag || FALLBACK_VERSION;

    const primaryOs = isLinux ? 'linux' : 'win';
    const secondaryOs = isLinux ? 'win' : 'linux';
    const priAsset = releaseState[primaryOs];
    const secAsset = releaseState[secondaryOs];

    if (priBtn) priBtn.href = (priAsset && priAsset.url) || RELEASES_URL;
    if (secBtn) secBtn.href = (secAsset && secAsset.url) || RELEASES_URL;
    if (priLbl) priLbl.textContent = t(primaryOs === 'linux' ? 'dl.linuxFull' : 'dl.win', primaryOs === 'linux' ? 'Download for Linux (.AppImage)' : 'Download for Windows (.exe)');
    if (secLbl) secLbl.textContent = t(secondaryOs === 'linux' ? 'dl.linux' : 'dl.winShort', secondaryOs === 'linux' ? 'Linux (.AppImage)' : 'Windows (.exe)');

    if (!metaEl) return;
    if (releaseState.status === 'loading') {
      metaEl.textContent = t('dl.checking', 'Checking latest GitHub release...');
      return;
    }
    if (releaseState.status === 'ready') {
      const bits = [releaseState.tag];
      const sz = priAsset ? formatMB(priAsset.size) : '';
      if (sz) bits.push(sz);
      bits.push(primaryOs === 'linux' ? 'Linux x86_64' : 'Windows 10/11 x64');
      metaEl.textContent = bits.join(' · ');
      return;
    }
    metaEl.textContent = `${FALLBACK_VERSION} · ${t('dl.fallback', 'Direct download on GitHub Releases')}`;
  }

  function applyTranslations() {
    document.documentElement.lang = currentLang;
    document.querySelectorAll('[data-i18n]').forEach((el) => {
      const k = el.getAttribute('data-i18n');
      const v = t(k);
      if (v) el.textContent = v;
    });
    const sel = document.getElementById('langSelect');
    if (sel && sel.value !== currentLang) sel.value = currentLang;
    syncThemeLabel();
    selectShot(currentShot, false);
    renderReleaseUi();
  }

  async function setLanguage(lang) {
    if (!SUPPORTED_LANGS.includes(lang)) return;
    currentLang = lang;
    try { localStorage.setItem('ol_web_lang', lang); } catch {}
    await loadLocale(lang);
    applyTranslations();
  }

  // Theme Toggle (Dark / Light)
  function syncThemeLabel() {
    const icon = document.getElementById('themeIcon');
    const isLight = document.documentElement.getAttribute('data-theme') === 'light';
    if (icon) icon.textContent = isLight ? t('theme.dark', 'Dark') : t('theme.light', 'Light');
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', isLight ? '#F6F3EC' : '#0C0D0F');
  }

  document.getElementById('themeToggle')?.addEventListener('click', () => {
    const cur = document.documentElement.getAttribute('data-theme');
    const next = cur === 'light' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', next);
    try { localStorage.setItem('ol_web_theme', next); } catch {}
    syncThemeLabel();
    announce(next === 'light' ? 'Light theme enabled' : 'Dark theme enabled');
  });

  // Language Switcher (7 locales)
  document.getElementById('langSelect')?.addEventListener('change', (e) => setLanguage(e.target.value));

  // Mobile Menu Drawer
  const menuBtn = document.getElementById('mobileMenuBtn');
  const drawer = document.getElementById('mobileDrawer');
  function setDrawerOpen(open) {
    if (!menuBtn || !drawer) return;
    drawer.hidden = !open;
    menuBtn.setAttribute('aria-expanded', String(open));
  }
  menuBtn?.addEventListener('click', () => setDrawerOpen(drawer ? drawer.hidden : false));
  drawer?.querySelectorAll('a').forEach((a) => a.addEventListener('click', () => setDrawerOpen(false)));

  // Desktop Showcase Tabs
  const stageImg = document.getElementById('stageImg');
  const stageCaption = document.getElementById('stageCaption');
  const tabBtns = Array.from(document.querySelectorAll('#stageTabs .stage-tab'));

  function selectShot(idx, moveFocus = false) {
    const safeIdx = ((idx % SHOTS.length) + SHOTS.length) % SHOTS.length;
    currentShot = safeIdx;
    const shot = SHOTS[safeIdx];
    if (stageImg) {
      stageImg.src = assetUrl(shot.src);
      stageImg.width = shot.w;
      stageImg.height = shot.h;
      stageImg.alt = shot.alt;
    }
    if (stageCaption) stageCaption.textContent = t(shot.descKey, shot.alt);
    tabBtns.forEach((b, i) => {
      const on = i === safeIdx;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', String(on));
      b.setAttribute('tabindex', on ? '0' : '-1');
      if (on && moveFocus) b.focus();
    });
  }

  tabBtns.forEach((btn, i) => {
    btn.addEventListener('click', () => selectShot(i, false));
    btn.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight') { e.preventDefault(); selectShot(i + 1, true); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); selectShot(i - 1, true); }
      else if (e.key === 'Home') { e.preventDefault(); selectShot(0, true); }
      else if (e.key === 'End') { e.preventDefault(); selectShot(SHOTS.length - 1, true); }
    });
  });

  // Fullscreen Lightbox Dialog
  const dialog = document.getElementById('shotDialog');
  const dialogImg = document.getElementById('shotDialogImg');
  const dialogTitle = document.getElementById('shotDialogTitle');
  const dialogClose = document.getElementById('shotDialogClose');
  let lastTrigger = null;

  function openLightbox(src, title, alt, triggerEl) {
    if (!dialog || !dialogImg) return;
    lastTrigger = triggerEl || document.activeElement;
    dialogImg.src = assetUrl(src);
    dialogImg.alt = alt || title || '';
    if (dialogTitle) dialogTitle.textContent = title || 'Screenshot';
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
    dialogClose?.focus();
  }

  function closeLightbox() {
    if (!dialog) return;
    if (typeof dialog.close === 'function' && dialog.open) dialog.close();
    else dialog.removeAttribute('open');
    if (lastTrigger && typeof lastTrigger.focus === 'function') lastTrigger.focus();
  }

  const openCurrentStageShot = (el) => {
    const s = SHOTS[currentShot];
    openLightbox(s.src, t(s.tabKey, s.alt), s.alt, el);
  };
  document.getElementById('stageZoomBtn')?.addEventListener('click', (e) => openCurrentStageShot(e.currentTarget));
  document.getElementById('stageExpandBtn')?.addEventListener('click', (e) => openCurrentStageShot(e.currentTarget));
  document.querySelectorAll('[data-zoom-src]').forEach((btn) => {
    btn.addEventListener('click', () => {
      openLightbox(btn.dataset.zoomSrc, btn.dataset.zoomAlt, btn.dataset.zoomAlt, btn);
    });
  });
  dialogClose?.addEventListener('click', closeLightbox);
  dialog?.addEventListener('click', (e) => { if (e.target === dialog) closeLightbox(); });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && drawer && !drawer.hidden) {
      setDrawerOpen(false);
      menuBtn?.focus();
    }
  });

  // Copy CLI Command
  const copyBtn = document.getElementById('copyCmdBtn');
  const cliCmd = document.getElementById('cliCmd');
  let copyTimer = 0;
  copyBtn?.addEventListener('click', async () => {
    const text = cliCmd ? cliCmd.textContent.trim() : '';
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      copyBtn.textContent = t('stk.copied', 'Copied');
      announce(t('stk.copied', 'Copied'));
    } catch {
      copyBtn.textContent = t('stk.copyFail', 'Select text');
    }
    clearTimeout(copyTimer);
    copyTimer = setTimeout(() => { copyBtn.textContent = t('stk.copy', 'Copy'); }, 1800);
  });

  // Fetch Latest GitHub Release (with honest loading & fallback states)
  async function fetchLatestRelease() {
    renderReleaseUi();
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 6000);
      const res = await fetch(REPO_API, { headers: { Accept: 'application/vnd.github+json' }, signal: ctrl.signal });
      clearTimeout(timer);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      const assets = Array.isArray(data.assets) ? data.assets : [];
      const winAsset = assets.find((a) => /\.exe$/i.test(a.name || ''));
      const linuxAsset = assets.find((a) => /\.AppImage$/i.test(a.name || ''));
      releaseState = {
        status: 'ready',
        tag: data.tag_name || FALLBACK_VERSION,
        win: winAsset ? { url: winAsset.browser_download_url, size: winAsset.size } : null,
        linux: linuxAsset ? { url: linuxAsset.browser_download_url, size: linuxAsset.size } : null,
      };
    } catch {
      releaseState = { status: 'fallback', tag: FALLBACK_VERSION, win: null, linux: null };
    }
    renderReleaseUi();
  }

  // Boot
  Promise.all([loadLocale('en'), currentLang !== 'en' ? loadLocale(currentLang) : Promise.resolve()])
    .then(() => {
      applyTranslations();
      fetchLatestRelease();
    });
})();
