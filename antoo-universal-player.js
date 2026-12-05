/* ANTOO PELIS | Reproductor Universal Multi-Motor
 * Funciona en escritorio, iOS Safari, Android Chrome, tablets y TVs:
 *  - Selección inteligente + respaldo automático: Nativo HTML5 <-> Movi MKV <-> AVPlayer WASM
 *  - Controles cinematográficos táctiles y de teclado, gestos (±10s, 2x pulsado, brillo, volumen)
 *  - Subtítulos universales (.srt/.vtt/.ass/.ssa) con desfase temporal y apariencia personalizable
 *  - Relación de aspecto, amplificador de audio, temporizador de apagado, bloqueo de pantalla,
 *    Wake Lock, Picture-in-Picture, Media Session y reanudación sincronizada.
 */
(() => {
  'use strict';

  const PREFS_KEY = 'antoo.universalPlayer.prefs.v1';
  const MOVI_CDN = 'https://cdn.jsdelivr.net/npm/movi-player/dist/element.js';

  const ICONS = {
    back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>',
    play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.14v14l11-7-11-7z"/></svg>',
    pause: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>',
    back10: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><text x="12" y="15" text-anchor="middle" font-size="7" font-weight="700" fill="currentColor" stroke="none">10</text></svg>',
    fwd10: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/><text x="12" y="15" text-anchor="middle" font-size="7" font-weight="700" fill="currentColor" stroke="none">10</text></svg>',
    volHigh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>',
    volMute: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>',
    cc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M10 10.5a2 2 0 1 0 0 3"/><path d="M17 10.5a2 2 0 1 0 0 3"/></svg>',
    lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>',
    unlock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.6-1.7"/></svg>',
    aspect: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M7 9v2h2M17 15v-2h-2"/></svg>',
    pip: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="16" rx="2"/><rect x="12" y="11" width="7" height="5" rx="1" fill="currentColor"/></svg>',
    settings: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>',
    fsEnter: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"/></svg>',
    fsExit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7"/></svg>',
    close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>'
  };

  let moviPromise = null;
  let activeSession = null;
  let runCounter = 0;

  function loadMoviModule() {
    if (!moviPromise) {
      moviPromise = import(MOVI_CDN).catch((err) => {
        moviPromise = null;
        throw err;
      });
    }
    return moviPromise;
  }

  function loadPrefs() {
    const defaults = {
      preferredEngine: 'auto',
      speed: 1,
      aspect: 'contain',
      brightness: 100,
      audioBoost: 100,
      volume: 1,
      subSize: 'md',
      subTheme: 'shadow',
      subEnabled: true
    };
    try {
      const saved = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}');
      return { ...defaults, ...(saved && typeof saved === 'object' ? saved : {}) };
    } catch {
      return defaults;
    }
  }

  function savePrefs(prefs) {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch {}
  }

  function getCore() {
    return window.antooPlayerCore;
  }

  async function stop() {
    runCounter++;
    const s = activeSession;
    activeSession = null;
    if (!s) return;
    await s.destroy();
  }

  async function play(options = {}) {
    const core = getCore();
    if (!core) throw new Error('Falta cargar antoo-player-core.js.');

    const {
      url,
      container,
      dialog = null,
      hint = null,
      media = {},
      resumeAt = 0,
      preferredEngine = null,
      onClose = null,
      onNextEpisode = null,
      nextEpisodeTitle = ''
    } = options;

    if (!url || !container) {
      throw new Error('Faltan el enlace de video o el contenedor del reproductor.');
    }

    await stop();
    const myRun = ++runCounter;

    const capabilities = core.detectCapabilities();
    const prefs = loadPrefs();
    const effectivePref = preferredEngine || prefs.preferredEngine || 'auto';
    const engineChain = core.chooseEngineOrder({ ...media, url }, effectivePref, capabilities);

    let disposed = false;
    let currentEngine = engineChain[0];
    let adapter = null;
    let isLocked = false;
    let isImmersive = false;
    let subSwitchSeq = 0;
    let hudVisible = true;
    let hudTimer = 0;
    let osdTimer = 0;
    let resumeTimer = 0;
    let pollTimer = 0;
    let sleepTimer = 0;
    let sleepMinutes = 0;
    let sleepAtEnd = false;
    let showRemaining = false;
    let wakeLock = null;
    let externalCues = [];
    let externalSubName = '';
    let lastEmbeddedSubId = null;
    let subOffset = 0;
    let subEnabled = prefs.subEnabled !== undefined ? Boolean(prefs.subEnabled) : true;
    let playbackStarted = false;
    let failedEngines = new Set();
    let audioCtx = null;
    let gainNode = null;
    let compressorNode = null;
    let cleanups = [];

    const on = (target, event, handler, opts) => {
      if (!target || typeof target.addEventListener !== 'function') return;
      target.addEventListener(event, handler, opts);
      cleanups.push(() => {
        try { target.removeEventListener(event, handler, opts); } catch {}
      });
    };

    // --- Construir escenario DOM del reproductor universal ---
    const stage = document.createElement('div');
    stage.className = 'aup-stage';
    stage.dataset.engine = currentEngine;
    stage.dataset.aspect = prefs.aspect || 'contain';
    stage.dataset.subSize = prefs.subSize || 'md';
    stage.dataset.subTheme = prefs.subTheme || 'shadow';
    stage.dataset.subPos = prefs.subPos || 'bottom';
    stage.style.setProperty('--aup-brightness', `${prefs.brightness || 100}%`);
    stage.tabIndex = 0;

    const mediaLayer = document.createElement('div');
    mediaLayer.className = 'aup-media-layer';

    const gestureSurface = document.createElement('div');
    gestureSurface.className = 'aup-gesture-surface';

    const subLayer = document.createElement('div');
    subLayer.className = 'aup-subtitles';
    subLayer.setAttribute('aria-live', 'off');
    subLayer.hidden = true;
    // Cada línea del diálogo es su propio bloque: así el fondo y el borde se ajustan a cada línea (no a un rectángulo gigante).
    let subShownText = '';
    const setSubtitleText = (text) => {
      const value = String(text || '');
      if (value === subShownText) return;
      subShownText = value;
      if (!value) { subLayer.replaceChildren(); return; }
      subLayer.replaceChildren(...value.split('\n').map((line) => {
        const el = document.createElement('span');
        el.className = 'aup-sub-line';
        el.textContent = line;
        return el;
      }));
    };

    // Barra superior
    const topbar = document.createElement('div');
    topbar.className = 'aup-topbar';

    const titleGroup = document.createElement('div');
    titleGroup.className = 'aup-title-group';

    const backBtn = document.createElement('button');
    backBtn.type = 'button';
    backBtn.className = 'aup-btn aup-btn-ghost';
    backBtn.setAttribute('aria-label', 'Volver');
    backBtn.innerHTML = ICONS.back;

    const titleWrap = document.createElement('div');
    titleWrap.className = 'aup-title-text';
    const titleEl = document.createElement('p');
    titleEl.className = 'aup-title';
    titleEl.textContent = media.episodeTitle
      ? `${media.seriesTitle || media.seriesName || ''} · ${media.episodeTitle}`
      : (media.title || 'Reproducción');
    const metaEl = document.createElement('span');
    metaEl.className = 'aup-subtitle-meta';
    metaEl.textContent = [media.genre, media.year, core.ENGINE_LABELS[currentEngine]?.split(' ')[0]].filter(Boolean).join(' · ');
    titleWrap.append(titleEl, metaEl);
    titleGroup.append(backBtn, titleWrap);

    const topActions = document.createElement('div');
    topActions.className = 'aup-top-actions';

    const aspectQuickBtn = document.createElement('button');
    aspectQuickBtn.type = 'button';
    aspectQuickBtn.className = 'aup-btn';
    aspectQuickBtn.setAttribute('aria-label', 'Cambiar relación de aspecto');
    aspectQuickBtn.innerHTML = `${ICONS.aspect}<span class="aup-btn-label">Formato</span>`;

    const ccQuickBtn = document.createElement('button');
    ccQuickBtn.type = 'button';
    ccQuickBtn.className = 'aup-btn';
    ccQuickBtn.setAttribute('aria-label', 'Subtítulos');
    ccQuickBtn.innerHTML = `${ICONS.cc}<span class="aup-btn-label">Subtítulos</span>`;

    const lockBtn = document.createElement('button');
    lockBtn.type = 'button';
    lockBtn.className = 'aup-btn';
    lockBtn.setAttribute('aria-label', 'Bloquear pantalla táctil');
    lockBtn.innerHTML = ICONS.lock;

    const settingsTopBtn = document.createElement('button');
    settingsTopBtn.type = 'button';
    settingsTopBtn.className = 'aup-btn';
    settingsTopBtn.setAttribute('aria-label', 'Ajustes del reproductor');
    settingsTopBtn.innerHTML = `${ICONS.settings}<span class="aup-btn-label">Ajustes</span>`;

    topActions.append(aspectQuickBtn, ccQuickBtn, lockBtn, settingsTopBtn);
    topbar.append(titleGroup, topActions);

    // Botón central Play (motor nativo pausado)
    const centerPlayBtn = document.createElement('button');
    centerPlayBtn.type = 'button';
    centerPlayBtn.className = 'aup-center-play';
    centerPlayBtn.setAttribute('aria-label', 'Reproducir');
    centerPlayBtn.innerHTML = ICONS.play;
    centerPlayBtn.hidden = true;

    // Loader
    const loader = document.createElement('div');
    loader.className = 'aup-loader';
    loader.setAttribute('role', 'status');
    loader.innerHTML = '<div class="aup-spinner" aria-hidden="true"></div>';
    const loaderText = document.createElement('div');
    loaderText.className = 'aup-loader-text';
    loaderText.textContent = 'Preparando reproductor…';
    const loaderSub = document.createElement('div');
    loaderSub.className = 'aup-loader-sub';
    loaderSub.textContent = 'Detectando el mejor motor para tu dispositivo';
    loader.append(loaderText, loaderSub);

    // OSD central
    const osd = document.createElement('div');
    osd.className = 'aup-osd';
    osd.setAttribute('role', 'status');
    osd.hidden = true;
    const osdLabel = document.createElement('div');
    osdLabel.className = 'aup-osd-label';
    const osdMeter = document.createElement('div');
    osdMeter.className = 'aup-osd-meter';
    osdMeter.hidden = true;
    const osdFill = document.createElement('div');
    osdFill.className = 'aup-osd-fill';
    osdMeter.appendChild(osdFill);
    osd.append(osdLabel, osdMeter);

    // Aviso de reanudación
    const resumeToast = document.createElement('div');
    resumeToast.className = 'aup-resume-toast';
    resumeToast.hidden = true;
    const resumeLabel = document.createElement('span');
    const restartBtn = document.createElement('button');
    restartBtn.type = 'button';
    restartBtn.textContent = 'Empezar desde el inicio';
    resumeToast.append(resumeLabel, restartBtn);

    // Botón desbloquear pantalla
    const unlockBtn = document.createElement('button');
    unlockBtn.type = 'button';
    unlockBtn.className = 'aup-unlock-btn';
    unlockBtn.hidden = true;
    unlockBtn.innerHTML = `${ICONS.unlock}<span>Desbloquear pantalla</span>`;

    // Tarjeta siguiente episodio
    const nextCard = document.createElement('div');
    nextCard.className = 'aup-next-card';
    nextCard.hidden = true;
    const nextKicker = document.createElement('div');
    nextKicker.className = 'aup-next-kicker';
    nextKicker.textContent = 'A continuación';
    const nextTitleEl = document.createElement('div');
    nextTitleEl.className = 'aup-next-title';
    nextTitleEl.textContent = nextEpisodeTitle || 'Siguiente episodio';
    const nextActions = document.createElement('div');
    nextActions.className = 'aup-next-actions';
    const nextPlayBtn = document.createElement('button');
    nextPlayBtn.type = 'button';
    nextPlayBtn.className = 'aup-next-play';
    nextPlayBtn.textContent = 'Reproducir ahora';
    const nextCancelBtn = document.createElement('button');
    nextCancelBtn.type = 'button';
    nextCancelBtn.className = 'aup-next-cancel';
    nextCancelBtn.textContent = 'Cerrar';
    nextActions.append(nextPlayBtn, nextCancelBtn);
    nextCancelBtn.textContent = 'Cancelar';
    // Reproducción automática del siguiente episodio (se recuerda en este dispositivo).
    const autoNextLabel = document.createElement('label');
    autoNextLabel.className = 'aup-next-auto';
    const autoNextInput = document.createElement('input');
    autoNextInput.type = 'checkbox';
    try { autoNextInput.checked = localStorage.getItem('noctra2.autonext') !== '0'; } catch { autoNextInput.checked = true; }
    autoNextInput.addEventListener('change', () => {
      try { localStorage.setItem('noctra2.autonext', autoNextInput.checked ? '1' : '0'); } catch {}
      if (!autoNextInput.checked) stopNextCountdown();
    });
    autoNextLabel.append(autoNextInput, document.createTextNode(' Reproducir el siguiente automáticamente'));
    nextCard.append(nextKicker, nextTitleEl, nextActions, autoNextLabel);
    let nextTimer = 0;
    let nextCancelled = false;
    function stopNextCountdown() {
      clearInterval(nextTimer);
      nextTimer = 0;
    }
    // Al terminar el episodio: cuenta atrás de 10 s y pasa al siguiente (se puede cancelar).
    function startNextCountdown() {
      nextCard.hidden = false;
      if (typeof onNextEpisode !== 'function' || nextCancelled || !autoNextInput.checked || nextTimer) {
        if (!nextTimer) nextKicker.textContent = 'Episodio finalizado';
        return;
      }
      let left = 10;
      nextKicker.textContent = `Siguiente episodio en ${left} s`;
      nextTimer = setInterval(() => {
        left -= 1;
        if (left <= 0) {
          stopNextCountdown();
          nextCard.hidden = true;
          void onNextEpisode();
        } else nextKicker.textContent = `Siguiente episodio en ${left} s`;
      }, 1000);
    }

    // «Saltar intro»: para episodios de series, durante los primeros minutos. Avanza un salto fijo
    // (no hay marcas de intro en los archivos, así que es una ayuda manual).
    const INTRO_SKIP_SEC = 85;
    const introBtn = document.createElement('button');
    introBtn.type = 'button';
    introBtn.className = 'aup-intro-btn';
    introBtn.hidden = true;
    introBtn.textContent = 'Saltar intro';
    introBtn.setAttribute('aria-label', `Saltar intro: avanzar ${INTRO_SKIP_SEC} segundos`);
    let introDismissed = false;
    const isEpisode = Boolean(media && media.seriesName);

    // Ayuda de atajos de teclado (tecla ? o H).
    const helpPanel = document.createElement('div');
    helpPanel.className = 'aup-help';
    helpPanel.hidden = true;
    helpPanel.setAttribute('role', 'dialog');
    helpPanel.setAttribute('aria-label', 'Atajos de teclado');
    const helpRows = [
      ['Espacio / K', 'Pausar o reanudar'],
      ['← / J · → / L', 'Retroceder o avanzar 10 s'],
      ['↑ / ↓', 'Volumen'],
      ['M', 'Silenciar'],
      ['F', 'Pantalla completa'],
      ['C', 'Subtítulos'],
      ['Z', 'Ajustar la imagen'],
      ['0 – 9', 'Saltar al 0 % – 90 %'],
      ['N', 'Siguiente episodio'],
      ['I', 'Saltar intro'],
      ['? / H', 'Mostrar u ocultar esta ayuda']
    ];
    const helpTitle = document.createElement('strong');
    helpTitle.textContent = 'Atajos de teclado';
    const helpList = document.createElement('dl');
    for (const [k, d] of helpRows) {
      const dt = document.createElement('dt');
      dt.textContent = k;
      const dd = document.createElement('dd');
      dd.textContent = d;
      helpList.append(dt, dd);
    }
    const helpClose = document.createElement('button');
    helpClose.type = 'button';
    helpClose.textContent = 'Cerrar';
    helpClose.addEventListener('click', () => { helpPanel.hidden = true; });
    helpPanel.append(helpTitle, helpList, helpClose);

    // Barra inferior (motor nativo)
    const bottombar = document.createElement('div');
    bottombar.className = 'aup-bottombar';

    const timelineWrap = document.createElement('div');
    timelineWrap.className = 'aup-timeline-wrap';
    timelineWrap.setAttribute('role', 'slider');
    timelineWrap.setAttribute('aria-label', 'Progreso de reproducción');
    timelineWrap.setAttribute('aria-valuemin', '0');
    timelineWrap.setAttribute('aria-valuemax', '100');
    timelineWrap.setAttribute('aria-valuenow', '0');
    timelineWrap.tabIndex = 0;

    const timelineTrack = document.createElement('div');
    timelineTrack.className = 'aup-timeline-track';
    const timelineBuffered = document.createElement('div');
    timelineBuffered.className = 'aup-timeline-buffered';
    const timelinePlayed = document.createElement('div');
    timelinePlayed.className = 'aup-timeline-played';
    timelineTrack.append(timelineBuffered, timelinePlayed);

    const timelineThumb = document.createElement('div');
    timelineThumb.className = 'aup-timeline-thumb';

    const timelineTooltip = document.createElement('div');
    timelineTooltip.className = 'aup-timeline-tooltip';
    timelineTooltip.hidden = true;

    timelineWrap.append(timelineTrack, timelineThumb, timelineTooltip);

    const controlsRow = document.createElement('div');
    controlsRow.className = 'aup-controls-row';

    const controlsLeft = document.createElement('div');
    controlsLeft.className = 'aup-controls-left';

    const playPauseBtn = document.createElement('button');
    playPauseBtn.type = 'button';
    playPauseBtn.className = 'aup-btn aup-btn-ghost';
    playPauseBtn.setAttribute('aria-label', 'Reproducir o pausar');
    playPauseBtn.innerHTML = ICONS.play;

    const back10Btn = document.createElement('button');
    back10Btn.type = 'button';
    back10Btn.className = 'aup-btn aup-btn-ghost aup-mobile-compact-hide';
    back10Btn.setAttribute('aria-label', 'Retroceder 10 segundos');
    back10Btn.innerHTML = ICONS.back10;

    const fwd10Btn = document.createElement('button');
    fwd10Btn.type = 'button';
    fwd10Btn.className = 'aup-btn aup-btn-ghost aup-mobile-compact-hide';
    fwd10Btn.setAttribute('aria-label', 'Avanzar 10 segundos');
    fwd10Btn.innerHTML = ICONS.fwd10;

    const volGroup = document.createElement('div');
    volGroup.className = 'aup-volume-group';
    const muteBtn = document.createElement('button');
    muteBtn.type = 'button';
    muteBtn.className = 'aup-btn aup-btn-ghost';
    muteBtn.setAttribute('aria-label', 'Silenciar o activar sonido');
    muteBtn.innerHTML = ICONS.volHigh;
    const volSlider = document.createElement('input');
    volSlider.type = 'range';
    volSlider.className = 'aup-volume-slider';
    volSlider.min = '0';
    volSlider.max = '1';
    volSlider.step = '0.02';
    volSlider.value = String(prefs.volume ?? 1);
    volSlider.setAttribute('aria-label', 'Volumen');
    volGroup.append(muteBtn, volSlider);

    const timeBtn = document.createElement('button');
    timeBtn.type = 'button';
    timeBtn.className = 'aup-time-btn';
    timeBtn.setAttribute('aria-label', 'Cambiar entre tiempo transcurrido y restante');
    timeBtn.textContent = '0:00 / 0:00';

    controlsLeft.append(playPauseBtn, back10Btn, fwd10Btn, volGroup, timeBtn);

    const controlsRight = document.createElement('div');
    controlsRight.className = 'aup-controls-right';

    const speedQuickBtn = document.createElement('button');
    speedQuickBtn.type = 'button';
    speedQuickBtn.className = 'aup-btn aup-btn-ghost aup-mobile-compact-hide';
    speedQuickBtn.setAttribute('aria-label', 'Velocidad de reproducción');
    speedQuickBtn.textContent = `${prefs.speed || 1}×`;

    const pipBtn = document.createElement('button');
    pipBtn.type = 'button';
    pipBtn.className = 'aup-btn aup-btn-ghost';
    pipBtn.setAttribute('aria-label', 'Imagen en imagen');
    pipBtn.innerHTML = ICONS.pip;

    const fsBtn = document.createElement('button');
    fsBtn.type = 'button';
    fsBtn.className = 'aup-btn aup-btn-ghost';
    fsBtn.setAttribute('aria-label', 'Pantalla completa');
    fsBtn.innerHTML = ICONS.fsEnter;

    controlsRight.append(speedQuickBtn, pipBtn, fsBtn);
    controlsRow.append(controlsLeft, controlsRight);
    bottombar.append(timelineWrap, controlsRow);

    // --- Panel de Configuración Universal (Drawer / Hoja Inferior) ---
    const drawerBackdrop = document.createElement('div');
    drawerBackdrop.className = 'aup-drawer-backdrop';
    drawerBackdrop.hidden = true;
    drawerBackdrop.setAttribute('role', 'dialog');
    drawerBackdrop.setAttribute('aria-modal', 'true');
    drawerBackdrop.setAttribute('aria-label', 'Ajustes del reproductor');

    const drawer = document.createElement('div');
    drawer.className = 'aup-drawer';

    const drawerHead = document.createElement('div');
    drawerHead.className = 'aup-drawer-head';
    const drawerTitle = document.createElement('h3');
    drawerTitle.textContent = 'Ajustes de reproducción';
    const drawerCloseBtn = document.createElement('button');
    drawerCloseBtn.type = 'button';
    drawerCloseBtn.className = 'aup-btn aup-btn-ghost';
    drawerCloseBtn.setAttribute('aria-label', 'Cerrar ajustes');
    drawerCloseBtn.innerHTML = ICONS.close;
    drawerHead.append(drawerTitle, drawerCloseBtn);

    const drawerTabs = document.createElement('div');
    drawerTabs.className = 'aup-drawer-tabs';
    drawerTabs.setAttribute('role', 'tablist');

    const TAB_DEFS = [
      { id: 'playback', label: 'General' },
      { id: 'subtitles', label: 'Subtítulos' },
      { id: 'av', label: 'Imagen' },
      { id: 'engine', label: 'Motor' }
    ];

    const drawerBody = document.createElement('div');
    drawerBody.className = 'aup-drawer-body';

    const sections = {};
    const tabButtons = {};

    for (const def of TAB_DEFS) {
      const tb = document.createElement('button');
      tb.type = 'button';
      tb.className = 'aup-tab-btn' + (def.id === 'playback' ? ' is-active' : '');
      tb.textContent = def.label;
      tb.setAttribute('role', 'tab');
      tb.setAttribute('aria-selected', String(def.id === 'playback'));
      tb.onclick = () => selectTab(def.id);
      drawerTabs.appendChild(tb);
      tabButtons[def.id] = tb;

      const sec = document.createElement('div');
      sec.className = 'aup-section';
      sec.hidden = def.id !== 'playback';
      drawerBody.appendChild(sec);
      sections[def.id] = sec;
    }

    function selectTab(id) {
      for (const def of TAB_DEFS) {
        const active = def.id === id;
        tabButtons[def.id].classList.toggle('is-active', active);
        tabButtons[def.id].setAttribute('aria-selected', String(active));
        sections[def.id].hidden = !active;
      }
    }

    // Tab 1: Reproducción (Velocidad, Temporizador, Bloqueo)
    const speedField = document.createElement('div');
    speedField.className = 'aup-field';
    speedField.innerHTML = '<div class="aup-field-label"><span>Velocidad</span><span class="aup-field-value" id="aup-speed-val"></span></div>';
    const speedGrid = document.createElement('div');
    speedGrid.className = 'aup-segmented aup-segmented-4';
    const speedBtns = new Map();
    for (const rate of core.SPEED_OPTIONS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'aup-seg-btn' + (Number(prefs.speed) === rate ? ' is-active' : '');
      b.textContent = `${rate}×`;
      b.onclick = () => setSpeed(rate);
      speedGrid.appendChild(b);
      speedBtns.set(rate, b);
    }
    speedField.appendChild(speedGrid);

    const sleepField = document.createElement('div');
    sleepField.className = 'aup-field';
    sleepField.innerHTML = '<div class="aup-field-label"><span>Temporizador de apagado</span><span class="aup-field-value" id="aup-sleep-val">Desactivado</span></div>';
    const sleepSelect = document.createElement('select');
    sleepSelect.className = 'aup-select';
    sleepSelect.setAttribute('aria-label', 'Temporizador de apagado');
    for (const opt of core.SLEEP_OPTIONS) {
      const o = document.createElement('option');
      o.value = String(opt.value);
      o.textContent = opt.label;
      sleepSelect.appendChild(o);
    }
    sleepField.appendChild(sleepSelect);

    const audioTrackField = document.createElement('div');
    audioTrackField.className = 'aup-field';
    audioTrackField.hidden = true;
    audioTrackField.innerHTML = '<div class="aup-field-label"><span>Pista de audio (idioma)</span></div>';
    const audioTrackSelect = document.createElement('select');
    audioTrackSelect.className = 'aup-select';
    audioTrackSelect.setAttribute('aria-label', 'Pista de audio');
    audioTrackField.appendChild(audioTrackSelect);

    const extraActionsNote = document.createElement('p');
    extraActionsNote.className = 'aup-note';
    extraActionsNote.textContent = 'En pantallas táctiles: doble toque a los lados salta 10 s, mantén pulsado para 2×, desliza en el borde izquierdo para brillo y en el derecho para volumen.';

    sections.playback.append(speedField, audioTrackField, sleepField, extraActionsNote);

    // Tab 2: Subtítulos (integrados MKV, externos, activar/desactivar, desfase, tamaño, posición, estilo)
    const embeddedSubField = document.createElement('div');
    embeddedSubField.className = 'aup-field';
    embeddedSubField.hidden = true;
    embeddedSubField.innerHTML = '<div class="aup-field-label"><span>Subtítulos integrados del archivo</span></div>';
    const embeddedSubSelect = document.createElement('select');
    embeddedSubSelect.className = 'aup-select';
    embeddedSubSelect.setAttribute('aria-label', 'Subtítulos integrados del archivo');
    const embeddedSubNote = document.createElement('p');
    embeddedSubNote.className = 'aup-note';
    embeddedSubNote.hidden = true;
    embeddedSubField.append(embeddedSubSelect, embeddedSubNote);

    // Cargar archivo externo: zona con icono (toda ella es clicable)
    const subFileField = document.createElement('div');
    subFileField.className = 'aup-field aup-field-plain';
    const subFileLabel = document.createElement('label');
    subFileLabel.className = 'aup-file-btn aup-dropzone';
    subFileLabel.innerHTML = '<span class="aup-dropzone-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/></svg></span><span class="aup-dropzone-text"><strong>Cargar subtítulos externos</strong><small>Archivos .srt, .vtt, .ass o .sub</small></span>';
    const subFileInput = document.createElement('input');
    subFileInput.type = 'file';
    subFileInput.accept = '.srt,.vtt,.ass,.ssa,.sub';
    subFileInput.className = 'aup-visually-hidden';
    subFileInput.setAttribute('aria-label', 'Cargar subtítulos externos (.srt, .vtt, .ass, .sub)');
    subFileLabel.appendChild(subFileInput);
    const subStatusNote = document.createElement('p');
    subStatusNote.className = 'aup-note';
    subStatusNote.textContent = 'Compatible con subtítulos integrados y archivos externos en todos los motores.';
    subFileField.append(subFileLabel, subStatusNote);

    // Interruptor de subtítulos
    const subToggleField = document.createElement('div');
    subToggleField.className = 'aup-field aup-field-plain';
    const subToggleBtn = document.createElement('button');
    subToggleBtn.type = 'button';
    subToggleBtn.className = 'aup-switch-row';
    subToggleBtn.setAttribute('role', 'switch');
    subToggleBtn.innerHTML = '<span class="aup-switch-text"><strong>Mostrar subtítulos</strong><small></small></span><span class="aup-switch-track" aria-hidden="true"><span class="aup-switch-thumb"></span></span>';
    const subToggleState = subToggleBtn.querySelector('small');
    const paintSubToggle = () => {
      subToggleBtn.classList.toggle('is-on', subEnabled);
      subToggleBtn.setAttribute('aria-checked', String(Boolean(subEnabled)));
      subToggleState.textContent = subEnabled ? 'Activados' : 'Desactivados';
    };
    paintSubToggle();
    subToggleField.appendChild(subToggleBtn);

    // Vista previa: una escena con dos líneas, con el tamaño, estilo y posición elegidos
    const subPreviewBox = document.createElement('div');
    subPreviewBox.className = 'aup-sub-preview';
    subPreviewBox.setAttribute('aria-hidden', 'true');
    subPreviewBox.innerHTML = '<span class="aup-sub-preview-tag">Vista previa</span>';
    const subPreviewText = document.createElement('div');
    subPreviewText.className = 'aup-sub-preview-text';
    const subPreviewLines = ['Así se verán tus subtítulos.', 'Ajústalos a tu gusto.'].map((t) => {
      const el = document.createElement('span');
      el.className = 'aup-sub-line';
      el.textContent = t;
      subPreviewText.appendChild(el);
      return el;
    });
    subPreviewBox.appendChild(subPreviewText);

    const offsetField = document.createElement('div');
    offsetField.className = 'aup-field';
    offsetField.innerHTML = '<div class="aup-field-label"><span>Sincronización</span><span class="aup-field-hint">Toca el valor para restablecer</span></div>';
    const offsetRow = document.createElement('div');
    offsetRow.className = 'aup-offset-row';
    const offsetMinusHalf = document.createElement('button');
    offsetMinusHalf.type = 'button';
    offsetMinusHalf.textContent = '−0.5';
    offsetMinusHalf.setAttribute('aria-label', 'Adelantar subtítulos 0,5 segundos');
    const offsetMinusQuarter = document.createElement('button');
    offsetMinusQuarter.type = 'button';
    offsetMinusQuarter.textContent = '−0.25';
    offsetMinusQuarter.setAttribute('aria-label', 'Adelantar subtítulos 0,25 segundos');
    const offsetDisplay = document.createElement('button');
    offsetDisplay.type = 'button';
    offsetDisplay.className = 'aup-offset-display';
    offsetDisplay.textContent = '0.00 s';
    offsetDisplay.title = 'Restablecer desfase';
    const offsetPlusQuarter = document.createElement('button');
    offsetPlusQuarter.type = 'button';
    offsetPlusQuarter.textContent = '+0.25';
    offsetPlusQuarter.setAttribute('aria-label', 'Retrasar subtítulos 0,25 segundos');
    const offsetPlusHalf = document.createElement('button');
    offsetPlusHalf.type = 'button';
    offsetPlusHalf.textContent = '+0.5';
    offsetPlusHalf.setAttribute('aria-label', 'Retrasar subtítulos 0,5 segundos');
    offsetRow.append(offsetMinusHalf, offsetMinusQuarter, offsetDisplay, offsetPlusQuarter, offsetPlusHalf);
    offsetField.appendChild(offsetRow);

    const subSizeField = document.createElement('div');
    subSizeField.className = 'aup-field';
    subSizeField.innerHTML = '<div class="aup-field-label"><span>Tamaño</span></div>';
    const subSizeGrid = document.createElement('div');
    subSizeGrid.className = 'aup-segmented';
    subSizeGrid.setAttribute('role', 'group');
    subSizeGrid.setAttribute('aria-label', 'Tamaño de subtítulos');
    const subSizeBtns = new Map();
    for (const sz of core.SUBTITLE_SIZES) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'aup-seg-btn' + ((prefs.subSize || 'md') === sz.id ? ' is-active' : '');
      b.textContent = sz.label;
      b.setAttribute('aria-pressed', String((prefs.subSize || 'md') === sz.id));
      b.onclick = () => setSubSize(sz.id);
      subSizeGrid.appendChild(b);
      subSizeBtns.set(sz.id, b);
    }
    subSizeField.appendChild(subSizeGrid);

    const subPosField = document.createElement('div');
    subPosField.className = 'aup-field';
    subPosField.innerHTML = '<div class="aup-field-label"><span>Posición</span></div>';
    const subPosGrid = document.createElement('div');
    subPosGrid.className = 'aup-segmented';
    subPosGrid.setAttribute('role', 'group');
    subPosGrid.setAttribute('aria-label', 'Posición vertical de subtítulos');
    const subPosBtns = new Map();
    for (const posDef of (core.SUBTITLE_POSITIONS || [])) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'aup-seg-btn' + ((prefs.subPos || 'bottom') === posDef.id ? ' is-active' : '');
      b.textContent = posDef.label;
      b.setAttribute('aria-pressed', String((prefs.subPos || 'bottom') === posDef.id));
      b.onclick = () => setSubPos(posDef.id);
      subPosGrid.appendChild(b);
      subPosBtns.set(posDef.id, b);
    }
    subPosField.appendChild(subPosGrid);

    // Estilos: cada opción se ve tal como quedará
    const subThemeField = document.createElement('div');
    subThemeField.className = 'aup-field';
    subThemeField.innerHTML = '<div class="aup-field-label"><span>Estilo</span></div>';
    const subThemeGrid = document.createElement('div');
    subThemeGrid.className = 'aup-theme-grid';
    subThemeGrid.setAttribute('role', 'group');
    subThemeGrid.setAttribute('aria-label', 'Estilo visual de subtítulos');
    const subThemeBtns = new Map();
    for (const th of core.SUBTITLE_THEMES) {
      const tspec = core.computeSubtitleStyleSpec('md', th.id, 'bottom');
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'aup-theme-btn' + ((prefs.subTheme || 'shadow') === th.id ? ' is-active' : '');
      b.setAttribute('aria-pressed', String((prefs.subTheme || 'shadow') === th.id));
      b.setAttribute('aria-label', th.label);
      const sample = document.createElement('span');
      sample.className = 'aup-theme-sample';
      const sampleText = document.createElement('span');
      sampleText.textContent = 'Aa';
      sampleText.style.color = tspec.color;
      sampleText.style.background = tspec.bgCss;
      sampleText.style.textShadow = tspec.textShadow;
      sample.appendChild(sampleText);
      const name = document.createElement('span');
      name.className = 'aup-theme-name';
      name.textContent = th.label;
      b.append(sample, name);
      b.onclick = () => setSubTheme(th.id);
      subThemeGrid.appendChild(b);
      subThemeBtns.set(th.id, b);
    }
    subThemeField.appendChild(subThemeGrid);

    sections.subtitles.append(
      embeddedSubField,
      subToggleField,
      subPreviewBox,
      subThemeField,
      subSizeField,
      subPosField,
      offsetField,
      subFileField
    );

    // Tab 3: Imagen y sonido (Relación de aspecto, Brillo, Amplificador de audio)
    const aspectField = document.createElement('div');
    aspectField.className = 'aup-field';
    aspectField.innerHTML = '<div class="aup-field-label"><span>Formato de pantalla</span></div>';
    const aspectSelect = document.createElement('select');
    aspectSelect.className = 'aup-select';
    aspectSelect.setAttribute('aria-label', 'Formato de pantalla');
    for (const m of core.ASPECT_MODES) {
      const o = document.createElement('option');
      o.value = m.id;
      o.textContent = m.label;
      if (prefs.aspect === m.id) o.selected = true;
      aspectSelect.appendChild(o);
    }
    aspectField.appendChild(aspectSelect);

    const brightField = document.createElement('div');
    brightField.className = 'aup-field';
    const brightVal = document.createElement('span');
    brightVal.className = 'aup-field-value';
    brightVal.textContent = `${prefs.brightness || 100}%`;
    const brightHeader = document.createElement('div');
    brightHeader.className = 'aup-field-label';
    brightHeader.append(Object.assign(document.createElement('span'), { textContent: 'Brillo de video' }), brightVal);
    const brightRange = document.createElement('input');
    brightRange.type = 'range';
    brightRange.className = 'aup-range';
    brightRange.min = '40';
    brightRange.max = '150';
    brightRange.step = '5';
    brightRange.value = String(prefs.brightness || 100);
    brightRange.setAttribute('aria-label', 'Brillo de video');
    brightField.append(brightHeader, brightRange);

    const boostField = document.createElement('div');
    boostField.className = 'aup-field';
    const boostVal = document.createElement('span');
    boostVal.className = 'aup-field-value';
    boostVal.textContent = `${prefs.audioBoost || 100}%`;
    const boostHeader = document.createElement('div');
    boostHeader.className = 'aup-field-label';
    boostHeader.append(Object.assign(document.createElement('span'), { textContent: 'Amplificador de audio' }), boostVal);
    const boostRange = document.createElement('input');
    boostRange.type = 'range';
    boostRange.className = 'aup-range';
    boostRange.min = '100';
    boostRange.max = '200';
    boostRange.step = '10';
    boostRange.value = String(prefs.audioBoost || 100);
    boostRange.setAttribute('aria-label', 'Amplificador de audio');
    const boostNote = document.createElement('p');
    boostNote.className = 'aup-note';
    boostNote.textContent = 'Aumenta el volumen hasta 200 % con limitador anti-distorsión en todos los motores.';
    boostField.append(boostHeader, boostRange, boostNote);

    sections.av.append(aspectField, brightField, boostField);

    // Tab 4: Motor y atajos
    const engineField = document.createElement('div');
    engineField.className = 'aup-field';
    engineField.innerHTML = '<div class="aup-field-label"><span>Motor de reproducción</span></div>';
    const engineSelect = document.createElement('select');
    engineSelect.className = 'aup-select';
    engineSelect.setAttribute('aria-label', 'Motor de reproducción');
    for (const [id, label] of Object.entries(core.ENGINE_LABELS)) {
      const o = document.createElement('option');
      o.value = id;
      o.textContent = label;
      if (effectivePref === id) o.selected = true;
      engineSelect.appendChild(o);
    }
    const engineNote = document.createElement('p');
    engineNote.className = 'aup-note';
    engineNote.textContent = 'Si un archivo MKV no carga o no tiene audio, cambia de motor aquí y conservarás tu posición.';
    engineField.append(engineSelect, engineNote);

    const diagList = document.createElement('dl');
    diagList.className = 'aup-diag-grid';
    const diagEngineDd = document.createElement('dd');
    const diagResDd = document.createElement('dd');
    const diagSimdDd = document.createElement('dd');
    diagSimdDd.textContent = capabilities.hasSimd ? 'WASM SIMD activo' : (capabilities.hasWasm ? 'WASM estándar' : 'Solo nativo');
    const addDiagRow = (dtText, ddNode) => {
      const dt = document.createElement('dt');
      dt.textContent = dtText;
      diagList.append(dt, ddNode);
    };
    addDiagRow('Motor activo', diagEngineDd);
    addDiagRow('Resolución', diagResDd);
    addDiagRow('Compatibilidad', diagSimdDd);

    const shortcutsEl = document.createElement('div');
    shortcutsEl.className = 'aup-shortcuts-list';
    const SHORTCUTS = [
      ['Reproducir / Pausar', 'Espacio / K'],
      ['Retroceder / Avanzar 10 s', '← / →'],
      ['Subir / Bajar volumen', '↑ / ↓'],
      ['Silenciar', 'M'],
      ['Pantalla completa', 'F'],
      ['Subtítulos', 'C'],
      ['Cambiar formato', 'Z'],
      ['Saltar a 0%–90%', '0 – 9']
    ];
    for (const [desc, key] of SHORTCUTS) {
      const d = document.createElement('span');
      d.textContent = desc;
      const k = document.createElement('kbd');
      k.textContent = key;
      shortcutsEl.append(d, k);
    }

    sections.engine.append(engineField, diagList, shortcutsEl);

    drawer.append(drawerHead, drawerTabs, drawerBody);
    drawerBackdrop.appendChild(drawer);

    stage.append(
      mediaLayer,
      gestureSurface,
      subLayer,
      topbar,
      centerPlayBtn,
      loader,
      osd,
      resumeToast,
      unlockBtn,
      nextCard,
      introBtn,
      helpPanel,
      bottombar,
      drawerBackdrop
    );

    container.replaceChildren(stage);

    // --- Utilidades de interfaz ---
    function setHintText(text) {
      if (!hint) return;
      const value = String(text || '').trim();
      hint.textContent = value;
      if (hint.classList?.contains('hint')) {
        hint.hidden = !value;
      }
    }

    function showLoader(title, subtitle = '') {
      loaderText.textContent = title;
      loaderSub.textContent = subtitle;
      loader.hidden = false;
    }

    function hideLoader() {
      loader.hidden = true;
    }

    function showOsd(text, { side = 'center', progress = null, durationMs = 900 } = {}) {
      osdLabel.textContent = text;
      osd.classList.remove('is-left', 'is-right', 'is-top');
      if (side === 'left') osd.classList.add('is-left');
      else if (side === 'right') osd.classList.add('is-right');
      else if (side === 'top') osd.classList.add('is-top');
      if (progress !== null && Number.isFinite(progress)) {
        osdMeter.hidden = false;
        osdFill.style.width = `${Math.max(0, Math.min(100, progress))}%`;
      } else {
        osdMeter.hidden = true;
      }
      osd.hidden = false;
      clearTimeout(osdTimer);
      osdTimer = setTimeout(() => { osd.hidden = true; }, durationMs);
    }

    function setHudVisible(visible) {
      hudVisible = Boolean(visible);
      stage.classList.toggle('aup-hud-hidden', !hudVisible);
    }

    function awakeHud() {
      if (disposed || isLocked) return;
      setHudVisible(true);
      clearTimeout(hudTimer);
      hudTimer = setTimeout(() => {
        if (disposed || !drawerBackdrop.hidden || isLocked) return;
        if (adapter && adapter.isPlaying()) setHudVisible(false);
      }, 3200);
    }

    function setLocked(locked) {
      isLocked = Boolean(locked);
      stage.classList.toggle('aup-locked', isLocked);
      unlockBtn.hidden = !isLocked;
      lockBtn.classList.toggle('is-active', isLocked);
      if (isLocked) {
        drawerBackdrop.hidden = true;
        showOsd('Pantalla bloqueada', { side: 'top', durationMs: 1100 });
      } else {
        awakeHud();
        showOsd('Pantalla desbloqueada', { side: 'top', durationMs: 900 });
      }
    }

    function getIntrinsicMediaSize(node) {
      if (!node) return { w: 0, h: 0 };
      if (node.tagName === 'VIDEO') {
        return { w: Number(node.videoWidth) || 0, h: Number(node.videoHeight) || 0 };
      }
      if (node.tagName === 'MOVI-PLAYER') {
        const api = node.player;
        const info = typeof api?.getVideoInfo === 'function' ? api.getVideoInfo() : null;
        const meta = typeof api?.getMetadata === 'function' ? api.getMetadata() : null;
        const innerVideo = node.shadowRoot?.querySelector('video');
        const w = Number(node.videoWidth || info?.width || info?.codedWidth || meta?.videoTrack?.width || innerVideo?.videoWidth || 0);
        const h = Number(node.videoHeight || info?.height || info?.codedHeight || meta?.videoTrack?.height || innerVideo?.videoHeight || 0);
        return { w, h };
      }
      const innerVideo = node.querySelector?.('video');
      return {
        w: Number(innerVideo?.videoWidth || 0),
        h: Number(innerVideo?.videoHeight || 0)
      };
    }

    function applyAspectToMedia() {
      const node = mediaLayer.firstElementChild;
      if (!node) return;
      const rect = mediaLayer.getBoundingClientRect();
      const fallbackRect = stage.getBoundingClientRect();
      const boxW = rect.width > 0 ? rect.width : (fallbackRect.width || 16);
      const boxH = rect.height > 0 ? rect.height : (fallbackRect.height || 9);
      const { w: mediaW, h: mediaH } = getIntrinsicMediaSize(node);
      const mode = prefs.aspect || 'contain';
      const style = core.computeAspectStyle(mode, boxW, boxH, mediaW, mediaH);

      node.style.maxWidth = 'none';
      node.style.maxHeight = 'none';
      node.style.transformOrigin = 'center center';

      if (node.tagName === 'VIDEO') {
        node.style.width = style.width;
        node.style.height = style.height;
        node.style.objectFit = style.objectFit;
        node.style.transform = style.scale !== 1 ? `scale(${style.scale})` : '';
      } else if (node.tagName === 'MOVI-PLAYER') {
        // Mantener <movi-player> al 100% sin transform en el host para que los subtítulos (.movi-subtitle-overlay)
        // nunca se recorten ni se deformen al hacer zoom o cambiar formato; escalar solo canvas/video en Shadow DOM.
        node.style.width = '100%';
        node.style.height = '100%';
        node.style.transform = '';
        const sx = Number(style.scaleX) || 1;
        const sy = Number(style.scaleY) || 1;
        const tf = (sx !== 1 || sy !== 1) ? `scale(${sx}, ${sy})` : 'none';
        if (node.shadowRoot) {
          let shadowStyle = node.shadowRoot.getElementById('aup-shadow-aspect');
          if (!shadowStyle) {
            shadowStyle = document.createElement('style');
            shadowStyle.id = 'aup-shadow-aspect';
            node.shadowRoot.appendChild(shadowStyle);
          }
          shadowStyle.textContent = `
            :host { overflow: hidden !important; }
            video, canvas {
              width: 100% !important;
              height: 100% !important;
              max-width: none !important;
              max-height: none !important;
              transform: ${tf} !important;
              transform-origin: center center !important;
              transition: transform 0.2s ease !important;
            }
          `;
        }
      } else {
        node.style.width = '100%';
        node.style.height = '100%';
        const sx = Number(style.scaleX) || 1;
        const sy = Number(style.scaleY) || 1;
        node.style.transform = (sx !== 1 || sy !== 1) ? `scale(${sx}, ${sy})` : '';
      }
    }

    if (typeof ResizeObserver === 'function') {
      const ro = new ResizeObserver(() => applyAspectToMedia());
      ro.observe(mediaLayer);
      cleanups.push(() => ro.disconnect());
    }
    // El tamaño de los subtítulos sigue el ancho real del reproductor (ventana, pantalla completa o móvil).
    const syncStageWidth = () => stage.style.setProperty('--aup-cw', `${(stage.clientWidth || 800) / 100}px`);
    syncStageWidth();
    if (typeof ResizeObserver === 'function') {
      const roW = new ResizeObserver(syncStageWidth);
      roW.observe(stage);
      cleanups.push(() => roW.disconnect());
    }
    on(window, 'resize', applyAspectToMedia);
    on(document, 'fullscreenchange', () => setTimeout(applyAspectToMedia, 60));

    function setAspect(mode) {
      prefs.aspect = mode;
      savePrefs(prefs);
      stage.dataset.aspect = mode;
      aspectSelect.value = mode;
      applyAspectToMedia();
      const found = core.ASPECT_MODES.find(x => x.id === mode);
      showOsd(`Formato: ${found ? found.shortLabel : mode}`, { side: 'top', durationMs: 900 });
    }

    function cycleAspect() {
      const idx = core.ASPECT_MODES.findIndex(x => x.id === prefs.aspect);
      const next = core.ASPECT_MODES[(idx + 1) % core.ASPECT_MODES.length];
      setAspect(next.id);
    }

    function setBrightness(value) {
      const clamped = Math.max(40, Math.min(150, Math.round(Number(value) || 100)));
      prefs.brightness = clamped;
      savePrefs(prefs);
      stage.style.setProperty('--aup-brightness', `${clamped}%`);
      brightRange.value = String(clamped);
      brightVal.textContent = `${clamped}%`;
    }

    function setAudioBoost(percent, { silent = false } = {}) {
      const clamped = Math.max(100, Math.min(200, Math.round(Number(percent) || 100)));
      prefs.audioBoost = clamped;
      savePrefs(prefs);
      boostRange.value = String(clamped);
      boostVal.textContent = `${clamped}%`;
      adapter?.setAudioBoost?.(clamped);
      if (!silent) {
        showOsd(`Amplificador ${clamped}%`, { side: 'top', progress: (clamped - 100), durationMs: 850 });
      }
    }

    function setSpeed(rate) {
      const valid = Number(rate) || 1;
      prefs.speed = valid;
      savePrefs(prefs);
      speedQuickBtn.textContent = `${valid}×`;
      const valEl = speedField.querySelector('#aup-speed-val');
      if (valEl) valEl.textContent = `${valid}×`;
      for (const [r, btn] of speedBtns.entries()) {
        btn.classList.toggle('is-active', r === valid);
      }
      adapter?.setPlaybackRate?.(valid);
      showOsd(`Velocidad ${valid}×`, { side: 'top', durationMs: 850 });
    }

    function applySubtitleAppearance() {
      const spec = core.computeSubtitleStyleSpec(
        prefs.subSize || 'md',
        prefs.subTheme || 'shadow',
        prefs.subPos || 'bottom'
      );
      stage.dataset.subSize = spec.sizeId;
      stage.dataset.subTheme = spec.themeId;
      stage.dataset.subPos = spec.positionId;

      // Actualizar vista previa en vivo dentro de Ajustes -> Subtítulos
      subPreviewBox.dataset.pos = spec.positionId;
      for (const line of subPreviewLines) {
        line.style.fontSize = `${spec.previewPx}px`;
        line.style.color = spec.color;
        line.style.background = spec.bgCss;
        line.style.textShadow = spec.textShadow;
      }

      // Aplicar también a subtítulos integrados del motor activo (Movi MKV Shadow DOM o Nativo HTML5)
      const hideEmbedded = !subEnabled || externalCues.length > 0;
      adapter?.applySubtitleStyle?.(spec, { hidden: hideEmbedded });
    }

    function setSubSize(id) {
      prefs.subSize = id;
      savePrefs(prefs);
      for (const [k, btn] of subSizeBtns.entries()) {
        btn.classList.toggle('is-active', k === id);
        btn.setAttribute('aria-pressed', String(k === id));
      }
      applySubtitleAppearance();
    }

    function setSubPos(id) {
      prefs.subPos = id;
      savePrefs(prefs);
      for (const [k, btn] of subPosBtns.entries()) {
        btn.classList.toggle('is-active', k === id);
        btn.setAttribute('aria-pressed', String(k === id));
      }
      applySubtitleAppearance();
    }

    function setSubTheme(id) {
      prefs.subTheme = id;
      savePrefs(prefs);
      for (const [k, btn] of subThemeBtns.entries()) {
        btn.classList.toggle('is-active', k === id);
        btn.setAttribute('aria-pressed', String(k === id));
      }
      applySubtitleAppearance();
    }

    function updateSubToggleUI() {
      const activeEmbedded = adapter?.getActiveSubtitleTrackId?.();
      const hasAnyActive = subEnabled && (externalCues.length > 0 || activeEmbedded != null);
      paintSubToggle();
      ccQuickBtn.classList.toggle('is-active', hasAnyActive);
      if (!subEnabled) {
        subLayer.hidden = true;
        setSubtitleText('');
      }
      applySubtitleAppearance();
    }

    function setSubOffset(nextOffset) {
      subOffset = Math.max(-10, Math.min(10, Math.round(nextOffset * 100) / 100));
      offsetDisplay.textContent = `${subOffset >= 0 ? '+' : ''}${subOffset.toFixed(2)} s`;
      adapter?.setSubtitleDelay?.(subOffset);
      showOsd(`Desfase subtítulos: ${offsetDisplay.textContent}`, { side: 'top', durationMs: 900 });
    }

    function setSleepTimer(minutes) {
      clearTimeout(sleepTimer);
      sleepTimer = 0;
      sleepMinutes = Number(minutes) || 0;
      sleepAtEnd = sleepMinutes === -1;
      const valEl = sleepField.querySelector('#aup-sleep-val');
      if (sleepMinutes > 0) {
        if (valEl) valEl.textContent = `${sleepMinutes} min`;
        sleepTimer = setTimeout(() => {
          if (disposed) return;
          adapter?.pause?.();
          showOsd('Temporizador de apagado activado', { side: 'top', durationMs: 2600 });
          sleepSelect.value = '0';
          if (valEl) valEl.textContent = 'Desactivado';
        }, sleepMinutes * 60 * 1000);
        showOsd(`Se pausará en ${sleepMinutes} min`, { side: 'top', durationMs: 1200 });
      } else if (sleepAtEnd) {
        if (valEl) valEl.textContent = 'Fin del video';
        showOsd('Se pausará al terminar el video', { side: 'top', durationMs: 1200 });
      } else {
        if (valEl) valEl.textContent = 'Desactivado';
      }
    }

    // --- Screen Wake Lock ---
    async function acquireWakeLock() {
      if (disposed || !('wakeLock' in navigator) || document.hidden) return;
      try {
        if (!wakeLock) {
          wakeLock = await navigator.wakeLock.request('screen');
          wakeLock.addEventListener?.('release', () => { wakeLock = null; });
        }
      } catch {}
    }

    function releaseWakeLock() {
      try { wakeLock?.release?.(); } catch {}
      wakeLock = null;
    }

    on(document, 'visibilitychange', () => {
      if (!document.hidden && adapter?.isPlaying?.()) void acquireWakeLock();
      else if (document.hidden) releaseWakeLock();
    });

    // --- Media Session API (pantalla de bloqueo / audífonos / Bluetooth) ---
    function setupMediaSession() {
      if (!('mediaSession' in navigator)) return;
      try {
        const artwork = media.poster && /^https:\/\//.test(media.poster)
          ? [{ src: media.poster, sizes: '512x512', type: 'image/jpeg' }]
          : [];
        navigator.mediaSession.metadata = new MediaMetadata({
          title: titleEl.textContent,
          artist: media.seriesTitle || 'ANTOO PELIS',
          album: media.genre || 'Catálogo',
          artwork
        });
        navigator.mediaSession.setActionHandler('play', () => adapter?.play?.());
        navigator.mediaSession.setActionHandler('pause', () => adapter?.pause?.());
        navigator.mediaSession.setActionHandler('seekbackward', (d) => seekBy(-(d?.seekOffset || 10)));
        navigator.mediaSession.setActionHandler('seekforward', (d) => seekBy(d?.seekOffset || 10));
        navigator.mediaSession.setActionHandler('seekto', (d) => {
          if (Number.isFinite(d?.seekTime)) adapter?.seekTo?.(d.seekTime);
        });
        if (typeof onNextEpisode === 'function') {
          navigator.mediaSession.setActionHandler('nexttrack', () => {
            void onNextEpisode();
          });
        }
      } catch {}
    }

    function clearMediaSession() {
      if (!('mediaSession' in navigator)) return;
      for (const action of ['play', 'pause', 'seekbackward', 'seekforward', 'seekto', 'nexttrack']) {
        try { navigator.mediaSession.setActionHandler(action, null); } catch {}
      }
    }

    // --- Pantalla completa universal (Nativa + modo inmersivo en iOS/iPadOS) ---
    function isNativeFs() {
      const el = document.fullscreenElement || document.webkitFullscreenElement;
      return Boolean(el && (el === stage || stage.contains(el) || el === container));
    }

    function syncFsButton() {
      const active = isNativeFs() || isImmersive;
      fsBtn.innerHTML = active ? ICONS.fsExit : ICONS.fsEnter;
      fsBtn.setAttribute('aria-label', active ? 'Salir de pantalla completa' : 'Pantalla completa');
    }

    async function enterFullscreen() {
      if (isNativeFs() || isImmersive) return;

      if (capabilities.isIOS) {
        isImmersive = true;
        stage.classList.add('aup-immersive-fs');
        document.documentElement.classList.add('aup-immersive-lock');
        dialog?.classList.add('aup-dialog-immersive');
        syncFsButton();
        setTimeout(applyAspectToMedia, 80);
        return;
      }

      const req = stage.requestFullscreen || stage.webkitRequestFullscreen;
      if (req) {
        try {
          await Promise.resolve(req.call(stage, { navigationUI: 'hide' }));
          syncFsButton();
          setTimeout(applyAspectToMedia, 80);
          return;
        } catch {}
      }

      isImmersive = true;
      stage.classList.add('aup-immersive-fs');
      document.documentElement.classList.add('aup-immersive-lock');
      dialog?.classList.add('aup-dialog-immersive');
      syncFsButton();
      setTimeout(applyAspectToMedia, 80);
    }

    async function exitFullscreen() {
      if (isNativeFs()) {
        try {
          await Promise.resolve((document.exitFullscreen || document.webkitExitFullscreen)?.call(document));
        } catch {}
      }
      if (isImmersive) {
        isImmersive = false;
        stage.classList.remove('aup-immersive-fs');
        document.documentElement.classList.remove('aup-immersive-lock');
        dialog?.classList.remove('aup-dialog-immersive');
      }
      syncFsButton();
      setTimeout(applyAspectToMedia, 60);
    }

    function toggleFullscreen() {
      if (isNativeFs() || isImmersive) void exitFullscreen();
      else void enterFullscreen();
    }

    on(document, 'fullscreenchange', () => {
      syncFsButton();
      setTimeout(applyAspectToMedia, 60);
    });
    on(document, 'webkitfullscreenchange', () => {
      syncFsButton();
      setTimeout(applyAspectToMedia, 60);
    });
    on(window, 'orientationchange', () => {
      setTimeout(applyAspectToMedia, 120);
    });
    on(window, 'resize', () => {
      applyAspectToMedia();
    });

    // --- Acciones de reproducción compartidas ---
    function seekBy(deltaSec) {
      if (!adapter) return;
      const cur = adapter.getCurrentTime();
      const dur = adapter.getDuration();
      if (!Number.isFinite(cur)) return;
      const target = core.clampSeek(cur + deltaSec, dur);
      adapter.seekTo(target);
      showOsd(deltaSec < 0 ? `↶ ${Math.abs(deltaSec)} s` : `${deltaSec} s ↷`, {
        side: deltaSec < 0 ? 'left' : 'right',
        durationMs: 760
      });
      awakeHud();
    }

    function showResumeBanner(seconds) {
      if (!Number.isFinite(seconds) || seconds < 10) return;
      resumeLabel.textContent = `Reanudado en ${core.formatTime(seconds)}`;
      resumeToast.hidden = false;
      clearTimeout(resumeTimer);
      resumeTimer = setTimeout(() => { resumeToast.hidden = true; }, 7500);
    }

    restartBtn.onclick = () => {
      resumeToast.hidden = true;
      adapter?.seekTo?.(0);
      showOsd('Desde el inicio', { side: 'top', durationMs: 850 });
    };

    const usesUnifiedControls = () => currentEngine === 'native' || currentEngine === 'movi';

    function formatTrackLabel(track, index, kind) {
      const title = String(track?.title || track?.label || track?.name || '').trim();
      const lang = String(track?.language || track?.lang || '').trim().toUpperCase();
      const rawCodec = String(track?.codec || '').trim();
      const codecLower = rawCodec.toLowerCase();
      const isImageSub = kind === 'subtitle' && (
        track?.subtitleType === 'image' || /pgs|dvd_sub|vobsub|dvb_sub/i.test(codecLower)
      );
      const codecLabel = codecLower.includes('pgs')
        ? 'PGS imagen'
        : (codecLower.includes('dvd_sub') || codecLower.includes('vobsub'))
          ? 'VobSub imagen'
          : (rawCodec ? rawCodec.toUpperCase() : (isImageSub ? 'Imagen' : ''));
      const ch = Number(track?.channels || 0);
      const parts = [];
      if (title) parts.push(title);
      if (lang && !title.toUpperCase().includes(lang)) parts.push(lang);
      if (!parts.length) parts.push(`${kind === 'audio' ? 'Audio' : 'Subtítulo'} ${index + 1}`);
      const meta = [codecLabel, ch > 0 ? `${ch}ch` : ''].filter(Boolean).join(' · ');
      return meta ? `${parts.join(' · ')} (${meta})` : parts.join(' · ');
    }

    function refreshEmbeddedTracks() {
      const audioTracks = adapter?.getAudioTracks?.() || [];
      audioTrackSelect.replaceChildren();
      if (audioTracks.length > 0) {
        const activeAudioId = adapter?.getActiveAudioTrackId?.();
        audioTracks.forEach((tr, idx) => {
          const opt = document.createElement('option');
          opt.value = String(tr.id ?? idx);
          opt.textContent = formatTrackLabel(tr, idx, 'audio');
          if (activeAudioId != null && String(tr.id ?? idx) === String(activeAudioId)) opt.selected = true;
          audioTrackSelect.appendChild(opt);
        });
        audioTrackField.hidden = false;
      } else {
        audioTrackField.hidden = true;
      }

      const subTracks = adapter?.getSubtitleTracks?.() || [];
      embeddedSubSelect.replaceChildren();
      if (subTracks.length > 0) {
        const activeSubId = adapter?.getActiveSubtitleTrackId?.();
        if (activeSubId != null) lastEmbeddedSubId = activeSubId;
        const offOpt = document.createElement('option');
        offOpt.value = '';
        offOpt.textContent = 'Desactivados';
        if (activeSubId == null) offOpt.selected = true;
        embeddedSubSelect.appendChild(offOpt);
        subTracks.forEach((tr, idx) => {
          const opt = document.createElement('option');
          opt.value = String(tr.id ?? idx);
          opt.textContent = formatTrackLabel(tr, idx, 'subtitle');
          if (activeSubId != null && String(tr.id ?? idx) === String(activeSubId)) opt.selected = true;
          embeddedSubSelect.appendChild(opt);
        });
        embeddedSubField.hidden = false;
      } else {
        embeddedSubField.hidden = true;
        embeddedSubNote.hidden = true;
      }
      updateSubToggleUI();
    }

    // --- Sincronización periódica (timeline, subtítulos externos, diagnósticos) ---
    let isScrubbing = false;
    function syncUI() {
      if (disposed || !adapter) return;
      const cur = adapter.getCurrentTime();
      const dur = adapter.getDuration();
      const playing = adapter.isPlaying();

      // Subtítulos externos universales (funciona en Nativo, Movi y AVPlayer)
      if (subEnabled && externalCues.length && Number.isFinite(cur)) {
        const text = core.getActiveSubtitleText(externalCues, cur, subOffset);
        if (text) {
          setSubtitleText(text);
          subLayer.hidden = false;
        } else {
          subLayer.hidden = true;
        }
      } else if (externalCues.length) {
        subLayer.hidden = true;
      }

      // Controles unificados (Nativo HTML5 y Movi MKV)
      if (usesUnifiedControls()) {
        playPauseBtn.innerHTML = playing ? ICONS.pause : ICONS.play;
        centerPlayBtn.hidden = playing || !loader.hidden;
        if (!isScrubbing && Number.isFinite(cur) && Number.isFinite(dur) && dur > 0) {
          const pct = Math.max(0, Math.min(100, (cur / dur) * 100));
          timelinePlayed.style.width = `${pct}%`;
          timelineThumb.style.left = `${pct}%`;
          timelineWrap.setAttribute('aria-valuenow', String(Math.round(pct)));
          const bufPct = adapter.getBufferedPercent?.() || 0;
          timelineBuffered.style.width = `${Math.max(pct, bufPct)}%`;
          timeBtn.textContent = showRemaining
            ? `-${core.formatTime(Math.max(0, dur - cur))} / ${core.formatTime(dur)}`
            : `${core.formatTime(cur)} / ${core.formatTime(dur)}`;
        }
      }

      // Diagnóstico
      const res = adapter.getResolution?.();
      diagResDd.textContent = res || 'Detectando…';
      diagEngineDd.textContent = core.ENGINE_LABELS[currentEngine] || currentEngine;

      // Saltar intro: visible entre los 5 s y los 3 min de un episodio, mientras no se haya usado.
      introBtn.hidden = !(isEpisode && !introDismissed && Number.isFinite(cur) && cur >= 5 && cur <= 180 && (!Number.isFinite(dur) || dur > 600));

      // Siguiente episodio
      if (typeof onNextEpisode === 'function' && Number.isFinite(dur) && dur > 60 && Number.isFinite(cur)) {
        const rem = dur - cur;
        if (rem > 0 && rem <= 45 && !sleepAtEnd) {
          nextKicker.textContent = `Siguiente episodio en ${Math.ceil(rem)} s`;
          nextCard.hidden = false;
        }
      }
    }

    // --- Motores (Adapters) ---
    async function mountNativeEngine(startSec) {
      const video = document.createElement('video');
      video.playsInline = true;
      video.setAttribute('playsinline', '');
      video.setAttribute('webkit-playsinline', '');
      video.preload = 'metadata';
      video.crossOrigin = 'anonymous';
      video.volume = Number.isFinite(prefs.volume) ? Math.max(0, Math.min(1, prefs.volume)) : 1;
      video.playbackRate = Number(prefs.speed) || 1;
      mediaLayer.replaceChildren(video);

      bottombar.hidden = false;
      centerPlayBtn.hidden = false;
      pipBtn.hidden = !(document.pictureInPictureEnabled || typeof video.webkitSetPresentationMode === 'function');

      let nativeReady = false;
      const onLoadedMeta = () => {
        if (disposed || myRun !== runCounter) return;
        nativeReady = true;
        if (startSec > 10) {
          const clamped = core.clampSeek(startSec, video.duration);
          try { video.currentTime = clamped; } catch {}
          showResumeBanner(clamped);
        }
        window.noctraWatchState?.attach?.(video, { media, resumeAt: startSec, timeScale: 1 });
        applyAspectToMedia();
        syncUI();
      };

      let waitingTimer = 0;
      const clearWaitingLoader = () => {
        clearTimeout(waitingTimer);
        waitingTimer = 0;
        hideLoader();
      };

      const onPlaying = () => {
        if (disposed || myRun !== runCounter) return;
        playbackStarted = true;
        clearWaitingLoader();
        centerPlayBtn.hidden = true;
        if (audioCtx && audioCtx.state === 'suspended') {
          void audioCtx.resume().catch(() => {});
        }
        applyAspectToMedia();
        void acquireWakeLock();
        awakeHud();
        setHintText('');
      };

      const onReadyFrame = () => {
        if (disposed || myRun !== runCounter) return;
        clearWaitingLoader();
        applyAspectToMedia();
        syncUI();
      };

      const onWaiting = () => {
        if (disposed || myRun !== runCounter || video.paused) return;
        clearTimeout(waitingTimer);
        waitingTimer = setTimeout(() => {
          if (!disposed && myRun === runCounter && !video.paused && video.readyState < 3) {
            showLoader('Cargando video…', 'Esperando datos del servidor');
          }
        }, 220);
      };

      const onPause = () => {
        clearWaitingLoader();
        releaseWakeLock();
        centerPlayBtn.hidden = false;
        setHudVisible(true);
        syncUI();
      };

      const onEnded = () => {
        clearWaitingLoader();
        releaseWakeLock();
        centerPlayBtn.hidden = false;
        setHudVisible(true);
        if (sleepAtEnd) {
          sleepAtEnd = false;
          sleepSelect.value = '0';
          showOsd('Temporizador completado', { side: 'top', durationMs: 2200 });
          return;
        }
        if (typeof onNextEpisode === 'function') startNextCountdown();
      };

      const onError = () => {
        if (disposed || myRun !== runCounter) return;
        clearWaitingLoader();
        if (!playbackStarted) {
          void attemptFailover('El contenedor o códec requiere decodificación avanzada.');
        } else {
          showOsd('Error de reproducción en el archivo', { side: 'top', durationMs: 2500 });
          setHintText('Ocurrió un error al leer el video. Puedes probar otro motor desde Ajustes (⚙).');
        }
      };

      video.addEventListener('loadedmetadata', onLoadedMeta);
      video.addEventListener('loadeddata', onReadyFrame);
      video.addEventListener('canplay', onReadyFrame);
      video.addEventListener('seeked', onReadyFrame);
      video.addEventListener('playing', onPlaying);
      video.addEventListener('waiting', onWaiting);
      video.addEventListener('pause', onPause);
      video.addEventListener('ended', onEnded);
      video.addEventListener('error', onError);

      // Conectar amplificador de audio Web Audio con limitador anti-distorsión cuando el usuario sube >100%
      const ensureAudioBoostNode = () => {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) return false;
        if (!audioCtx) {
          try {
            audioCtx = new Ctx();
            const source = audioCtx.createMediaElementSource(video);
            gainNode = audioCtx.createGain();
            compressorNode = audioCtx.createDynamicsCompressor();
            compressorNode.threshold.value = -12;
            compressorNode.knee.value = 12;
            compressorNode.ratio.value = 8;
            compressorNode.attack.value = 0.005;
            compressorNode.release.value = 0.15;
            gainNode.gain.value = (prefs.audioBoost || 100) / 100;
            source.connect(gainNode);
            gainNode.connect(compressorNode);
            compressorNode.connect(audioCtx.destination);
          } catch {
            audioCtx = null;
            gainNode = null;
            compressorNode = null;
            return false;
          }
        }
        if (audioCtx && audioCtx.state === 'suspended') {
          void audioCtx.resume().catch(() => {});
        }
        return Boolean(gainNode);
      };

      const applyNativeBoost = (percent) => {
        const gain = Math.max(1, Math.min(2, (Number(percent) || 100) / 100));
        if (gain > 1) ensureAudioBoostNode();
        if (audioCtx && audioCtx.state === 'suspended') {
          void audioCtx.resume().catch(() => {});
        }
        if (gainNode && audioCtx) {
          try {
            gainNode.gain.setTargetAtTime(gain, audioCtx.currentTime, 0.02);
          } catch {
            try { gainNode.gain.value = gain; } catch {}
          }
        }
      };

      if ((prefs.audioBoost || 100) > 100) applyNativeBoost(prefs.audioBoost);

      // Al reanudar, el navegador pide directamente el tramo guardado (fragmento #t=): no descarga el inicio para luego saltar.
      video.preload = startSec > 10 ? 'auto' : 'metadata';
      video.src = startSec > 10 ? url + '#t=' + Math.floor(startSec) : url;
      video.load();
      applyAspectToMedia();

      Promise.resolve(video.play()).catch(() => {
        if (disposed || myRun !== runCounter) return;
        hideLoader();
        centerPlayBtn.hidden = false;
        setHintText('Pulsa ▶ para iniciar la reproducción con audio.');
      });

      return {
        engine: 'native',
        node: video,
        ensureAudioBoost: ensureAudioBoostNode,
        setAudioBoost: applyNativeBoost,
        getAudioGain: () => (gainNode ? Number(gainNode.gain.value) : 1),
        play: () => {
          if (audioCtx && audioCtx.state === 'suspended') void audioCtx.resume().catch(() => {});
          return Promise.resolve(video.play()).catch(() => {});
        },
        pause: () => video.pause(),
        togglePlay: () => {
          if (video.paused) {
            if (audioCtx && audioCtx.state === 'suspended') void audioCtx.resume().catch(() => {});
            return Promise.resolve(video.play()).catch(() => {});
          }
          return video.pause();
        },
        isPlaying: () => !video.paused && !video.ended,
        getCurrentTime: () => Number(video.currentTime) || 0,
        getDuration: () => Number(video.duration) || 0,
        getBufferedPercent: () => {
          try {
            if (!video.buffered?.length || !video.duration) return 0;
            const end = video.buffered.end(video.buffered.length - 1);
            return Math.max(0, Math.min(100, (end / video.duration) * 100));
          } catch { return 0; }
        },
        seekTo: (sec) => {
          try { video.currentTime = core.clampSeek(sec, video.duration); } catch {}
          syncUI();
        },
        setVolume: (v) => {
          const clamped = Math.max(0, Math.min(1, Number(v)));
          video.volume = clamped;
          video.muted = clamped === 0;
          prefs.volume = clamped;
          savePrefs(prefs);
          volSlider.value = String(clamped);
          muteBtn.innerHTML = (video.muted || clamped === 0) ? ICONS.volMute : ICONS.volHigh;
        },
        getVolume: () => (video.muted ? 0 : video.volume),
        toggleMute: () => {
          video.muted = !video.muted;
          if (!video.muted && video.volume === 0) video.volume = 0.7;
          volSlider.value = String(video.muted ? 0 : video.volume);
          muteBtn.innerHTML = video.muted ? ICONS.volMute : ICONS.volHigh;
        },
        setPlaybackRate: (r) => {
          try { video.playbackRate = Number(r) || 1; } catch {}
        },
        togglePiP: async () => {
          try {
            if (document.pictureInPictureElement) {
              await document.exitPictureInPicture();
            } else if (typeof video.requestPictureInPicture === 'function') {
              await video.requestPictureInPicture();
            } else if (typeof video.webkitSetPresentationMode === 'function') {
              const mode = video.webkitPresentationMode === 'picture-in-picture' ? 'inline' : 'picture-in-picture';
              video.webkitSetPresentationMode(mode);
            }
          } catch {}
        },
        getSubtitleTracks: () => {
          try {
            return Array.from(video.textTracks || []).map((t, idx) => ({
              id: idx,
              label: t.label || '',
              language: t.language || '',
              codec: 'VTT'
            }));
          } catch { return []; }
        },
        getActiveSubtitleTrackId: () => {
          try {
            const tracks = Array.from(video.textTracks || []);
            const idx = tracks.findIndex(t => t.mode === 'showing');
            return idx >= 0 ? idx : null;
          } catch { return null; }
        },
        selectSubtitleTrack: async (id) => {
          try {
            const tracks = Array.from(video.textTracks || []);
            const targetIdx = (id === '' || id == null) ? -1 : Number(id);
            tracks.forEach((t, idx) => {
              t.mode = idx === targetIdx ? 'showing' : 'disabled';
            });
            return { ok: true };
          } catch { return { ok: false }; }
        },
        applySubtitleStyle: (spec, { hidden = false } = {}) => {
          try {
            let cueStyle = stage.querySelector('#aup-native-cue-style');
            if (!cueStyle) {
              cueStyle = document.createElement('style');
              cueStyle.id = 'aup-native-cue-style';
              stage.appendChild(cueStyle);
            }
            cueStyle.textContent = hidden
              ? `.aup-stage video::cue { opacity: 0 !important; }`
              : `.aup-stage video::cue {
                  color: ${spec.color} !important;
                  background: ${spec.bgCss} !important;
                  text-shadow: ${spec.textShadow} !important;
                  font-size: ${Math.round(spec.sizeMult * 100)}% !important;
                }`;
          } catch {}
        },
        getResolution: () => (video.videoWidth && video.videoHeight ? `${video.videoWidth}×${video.videoHeight}` : (nativeReady ? 'Estándar' : 'Cargando…')),
        async destroy() {
          clearWaitingLoader();
          window.noctraWatchState?.detach?.(video);
          video.removeEventListener('loadedmetadata', onLoadedMeta);
          video.removeEventListener('loadeddata', onReadyFrame);
          video.removeEventListener('canplay', onReadyFrame);
          video.removeEventListener('seeked', onReadyFrame);
          video.removeEventListener('playing', onPlaying);
          video.removeEventListener('waiting', onWaiting);
          video.removeEventListener('pause', onPause);
          video.removeEventListener('ended', onEnded);
          video.removeEventListener('error', onError);
          try {
            video.muted = true;
            video.pause();
            video.removeAttribute('src');
            video.load();
          } catch {}
          try { await audioCtx?.close?.(); } catch {}
          audioCtx = null;
          gainNode = null;
          compressorNode = null;
          video.remove();
        }
      };
    }

    async function mountMoviEngine(startSec) {
      // Modo headless: Movi decodifica MKV/audio/subtítulos, pero ANTOO muestra UNA sola interfaz unificada.
      bottombar.hidden = false;
      centerPlayBtn.hidden = false;
      pipBtn.hidden = true;
      showLoader('Cargando video MKV…', 'Preparando pistas de audio y subtítulos');

      await loadMoviModule();
      if (disposed || myRun !== runCounter) return null;

      const el = document.createElement('movi-player');
      ['autoplay', 'playsinline', 'fastseek', 'nohotkeys'].forEach(a => el.setAttribute(a, ''));
      el.setAttribute('spinnerdelay', '0');
      el.setAttribute('sw', 'auto');
      if (capabilities.isMobile) el.setAttribute('renderer', 'canvas');
      el.setAttribute('theme', 'dark');
      el.setAttribute('persist', 'speed audiolang subtitlelang');
      el.setAttribute('persistkey', 'noctra2-cine');

      let baseVolume = Number.isFinite(prefs.volume) ? Math.max(0, Math.min(1, prefs.volume)) : 1;
      let lastAudibleVolume = baseVolume > 0 ? baseVolume : 1;
      let isMuted = baseVolume === 0;
      let moviWaitingTimer = 0;
      const moviApi = () => el.player || el;
      const clearMoviWait = () => {
        clearTimeout(moviWaitingTimer);
        moviWaitingTimer = 0;
        hideLoader();
      };

      // Movi AudioRenderer soporta nativamente ganancia 0..2.0 (200%) con compresor anti-distorsión integrado
      const applyMoviVolume = () => {
        try {
          const api = moviApi();
          const boosted = isMuted ? 0 : core.computeBoostedVolume(baseVolume, prefs.audioBoost || 100, 2);
          api.setMuted?.(isMuted);
          if (typeof api.setVolume === 'function') {
            api.setVolume(boosted);
          } else {
            el.muted = isMuted;
            el.volume = Math.min(1, boosted);
          }
          volSlider.value = String(isMuted ? 0 : baseVolume);
          muteBtn.innerHTML = (isMuted || baseVolume === 0) ? ICONS.volMute : ICONS.volHigh;
        } catch {}
      };

      const onMeta = async () => {
        if (disposed || myRun !== runCounter) return;
        const api = moviApi();
        try {
          if (api.getMuted?.() && !isMuted) api.setMuted?.(false);
          applyMoviVolume();
          if (prefs.speed && Number(prefs.speed) !== 1) {
            api.setPlaybackRate?.(Number(prefs.speed));
          }
        } catch {}
        if (startSec > 10) {
          try {
            if (typeof api.seek === 'function') await api.seek(startSec);
            else el.currentTime = startSec;
            showResumeBanner(startSec);
          } catch {}
        }
        window.noctraWatchState?.attach?.(api, { media, resumeAt: startSec, timeScale: 1 });
        applyAspectToMedia();
        refreshEmbeddedTracks();
        applySubtitleAppearance();
        if (subOffset !== 0) adapter?.setSubtitleDelay?.(subOffset);
        syncUI();
      };

      const onTracksChange = () => {
        if (disposed || myRun !== runCounter) return;
        refreshEmbeddedTracks();
        applySubtitleAppearance();
      };

      const onPlaying = () => {
        if (disposed || myRun !== runCounter) return;
        playbackStarted = true;
        clearMoviWait();
        centerPlayBtn.hidden = true;
        applyMoviVolume();
        applyAspectToMedia();
        applySubtitleAppearance();
        void acquireWakeLock();
        awakeHud();
        setHintText('');
        refreshEmbeddedTracks();
        syncUI();
      };

      const onPause = () => {
        if (disposed || myRun !== runCounter) return;
        clearMoviWait();
        releaseWakeLock();
        centerPlayBtn.hidden = false;
        setHudVisible(true);
        syncUI();
      };

      const onEnded = () => {
        if (disposed || myRun !== runCounter) return;
        clearMoviWait();
        releaseWakeLock();
        centerPlayBtn.hidden = false;
        setHudVisible(true);
        if (sleepAtEnd) {
          sleepAtEnd = false;
          sleepSelect.value = '0';
          showOsd('Temporizador completado', { side: 'top', durationMs: 2200 });
          return;
        }
        if (typeof onNextEpisode === 'function') startNextCountdown();
      };

      const onReadyFrame = () => {
        if (disposed || myRun !== runCounter) return;
        clearMoviWait();
        applyMoviVolume();
        applyAspectToMedia();
        applySubtitleAppearance();
        syncUI();
      };

      const onWaiting = () => {
        if (disposed || myRun !== runCounter) return;
        const p = moviApi();
        if (p?.paused || el.paused) return;
        clearTimeout(moviWaitingTimer);
        moviWaitingTimer = setTimeout(() => {
          if (!disposed && myRun === runCounter && !(moviApi()?.paused || el.paused)) {
            showLoader('Preparando MKV…', 'Algunas películas tardan unos segundos en iniciar');
          }
        }, 250);
      };

      const onError = () => {
        if (disposed || myRun !== runCounter) return;
        clearMoviWait();
        if (!playbackStarted) {
          void attemptFailover('Movi Player no pudo abrir el archivo; cambiando a respaldo…');
        } else {
          setHintText('Ocurrió un problema con este motor. Puedes cambiar a AVPlayer WASM desde Ajustes (⚙).');
        }
      };

      el.addEventListener('loadedmetadata', onMeta);
      el.addEventListener('trackschange', onTracksChange);
      el.addEventListener('playing', onPlaying);
      el.addEventListener('pause', onPause);
      el.addEventListener('ended', onEnded);
      el.addEventListener('seeked', onReadyFrame);
      el.addEventListener('canplay', onReadyFrame);
      el.addEventListener('waiting', onWaiting);
      el.addEventListener('error', onError);

      mediaLayer.replaceChildren(el);
      el.src = url;
      applyAspectToMedia();
      setTimeout(() => { if (!disposed && myRun === runCounter) applyAspectToMedia(); }, 120);
      Promise.resolve(el.play?.()).catch(() => {
        if (disposed || myRun !== runCounter) return;
        clearMoviWait();
        centerPlayBtn.hidden = false;
        setHintText('Pulsa ▶ para iniciar la reproducción con audio.');
      });

      return {
        engine: 'movi',
        node: el,
        play: () => Promise.resolve(el.play?.()).catch(() => {}),
        pause: () => { try { el.pause?.(); moviApi().pause?.(); } catch {} },
        togglePlay: () => {
          try {
            const p = moviApi();
            if (p.paused || el.paused) Promise.resolve(el.play?.()).catch(() => {});
            else { el.pause?.(); p.pause?.(); }
          } catch {}
        },
        isPlaying: () => {
          try { return !(moviApi().paused ?? el.paused); } catch { return false; }
        },
        getCurrentTime: () => {
          try {
            const api = moviApi();
            return Number(typeof api.getCurrentTime === 'function' ? api.getCurrentTime() : (api.currentTime ?? el.currentTime)) || 0;
          } catch { return 0; }
        },
        getDuration: () => {
          try {
            const api = moviApi();
            return Number(typeof api.getDuration === 'function' ? api.getDuration() : (api.duration ?? el.duration)) || 0;
          } catch { return 0; }
        },
        getBufferedPercent: () => 0,
        seekTo: (sec) => {
          try {
            const api = moviApi();
            const dur = Number(typeof api.getDuration === 'function' ? api.getDuration() : (api.duration ?? el.duration)) || 0;
            const clamped = core.clampSeek(sec, dur);
            if (typeof api.seek === 'function') void api.seek(clamped);
            else el.currentTime = clamped;
            syncUI();
          } catch {}
        },
        setVolume: (v) => {
          const clamped = Math.max(0, Math.min(1, Number(v)));
          baseVolume = clamped;
          if (clamped > 0) lastAudibleVolume = clamped;
          isMuted = clamped === 0;
          prefs.volume = clamped;
          savePrefs(prefs);
          applyMoviVolume();
        },
        getVolume: () => (isMuted ? 0 : baseVolume),
        setAudioBoost: () => applyMoviVolume(),
        getBoostedVolume: () => {
          try { return Number(moviApi().getVolume?.() ?? (isMuted ? 0 : baseVolume)); } catch { return baseVolume; }
        },
        toggleMute: () => {
          isMuted = !isMuted;
          if (!isMuted && baseVolume <= 0) {
            baseVolume = lastAudibleVolume || 0.8;
            prefs.volume = baseVolume;
            savePrefs(prefs);
          }
          applyMoviVolume();
        },
        setPlaybackRate: (r) => {
          try {
            const api = moviApi();
            api.setPlaybackRate?.(r);
            el.playbackRate = r;
          } catch {}
        },
        getAudioTracks: () => {
          try { return moviApi().getAudioTracks?.() || []; } catch { return []; }
        },
        getActiveAudioTrackId: () => {
          try {
            const api = moviApi();
            const tr = api.trackManager?.getActiveAudioTrack?.() || api.getActiveAudioTrack?.() || api.activeAudioTrack;
            return tr?.id ?? null;
          } catch { return null; }
        },
        selectAudioTrack: (id) => {
          try {
            const numId = Number.isNaN(Number(id)) ? id : Number(id);
            if (typeof el.pickAudioTrack === 'function') void Promise.resolve(el.pickAudioTrack(numId)).catch(() => {});
            else void Promise.resolve(moviApi().selectAudioTrack?.(numId)).catch(() => {});
          } catch {}
        },
        getSubtitleTracks: () => {
          try { return moviApi().getSubtitleTracks?.() || []; } catch { return []; }
        },
        getActiveSubtitleTrackId: () => {
          try {
            const api = moviApi();
            const tr = api.trackManager?.getActiveSubtitleTrack?.() || api.getActiveSubtitleTrack?.() || api.activeSubtitleTrack;
            return tr?.id ?? null;
          } catch { return null; }
        },
        selectSubtitleTrack: async (id) => {
          try {
            const api = moviApi();
            const val = id === '' || id == null ? null : (Number.isNaN(Number(id)) ? id : Number(id));
            const tracks = api.getSubtitleTracks?.() || [];
            const targetTrack = val == null ? null : tracks.find(t => String(t.id) === String(val)) || null;
            // Limpiar el subtítulo anterior inmediatamente al cambiar de pista
            try { api.videoRenderer?.clearSubtitles?.(); } catch {}
            // Evitar que Movi ejecute un escaneo HTTP completo del MKV (prefetchActiveSubtitleStream)
            // cuando hay un desfase distinto de 0 al cambiar de pista, lo cual congela el video remoto.
            let savedDelay = 0;
            try {
              savedDelay = Number(api.videoRenderer?.getSubtitleDelay?.() ?? 0) || 0;
              if (savedDelay !== 0) api.videoRenderer?.setSubtitleDelay?.(0);
            } catch {}
            let result = true;
            try {
              if (typeof api.selectSubtitleTrack === 'function') {
                result = await Promise.resolve(api.selectSubtitleTrack(val));
              } else if (typeof el.pickSubtitleTrack === 'function') {
                result = await Promise.resolve(el.pickSubtitleTrack(val));
              }
            } finally {
              if (savedDelay !== 0) {
                try { api.videoRenderer?.setSubtitleDelay?.(savedDelay); } catch {}
              }
            }
            return { ok: result !== false, track: targetTrack };
          } catch {
            return { ok: false, track: null };
          }
        },
        setSubtitleDelay: (delaySec) => {
          try {
            const val = Number(delaySec) || 0;
            const api = moviApi();
            // Aplicar directamente sobre videoRenderer (en memoria) para no disparar
            // api.prefetchActiveSubtitleStream(), que pausa el video y re-escanea todo el archivo MKV.
            if (typeof api.videoRenderer?.setSubtitleDelay === 'function') {
              api.videoRenderer.setSubtitleDelay(val);
            }
            try { el._subtitleDelay = val; } catch {}
          } catch {}
        },
        getSubtitleDelay: () => {
          try {
            const api = moviApi();
            return Number(api.videoRenderer?.getSubtitleDelay?.() ?? el._subtitleDelay ?? 0);
          } catch { return 0; }
        },
        applySubtitleStyle: (spec, { hidden = false } = {}) => {
          try {
            el.style.setProperty('--movi-sub-size-mult', String(spec.sizeMult));
            el.style.setProperty('--movi-sub-color', spec.color);
            el.style.setProperty('--movi-sub-bg-rgb', spec.bgRgb);
            el.style.setProperty('--movi-sub-bg-alpha', String(spec.bgAlpha));
            el.style.setProperty('--movi-sub-edge', spec.textShadow);
            if (el._subtitleSettings && typeof el._subtitleSettings === 'object') {
              el._subtitleSettings.sizeMult = spec.sizeMult;
              el._subtitleSettings.color = spec.color;
              el._subtitleSettings.bgAlpha = spec.bgAlpha;
              el._subtitleSettings.edge = spec.edge;
            }
            if (el.shadowRoot) {
              let subStyle = el.shadowRoot.getElementById('aup-shadow-subs');
              if (!subStyle) {
                subStyle = document.createElement('style');
                subStyle.id = 'aup-shadow-subs';
                el.shadowRoot.appendChild(subStyle);
              }
              subStyle.textContent = hidden
                ? `.movi-subtitle-overlay { display: none !important; opacity: 0 !important; }`
                : `
                  .movi-subtitle-overlay {
                    display: block !important;
                    opacity: 1 !important;
                    padding-bottom: var(--aup-sub-offset, ${spec.moviPaddingBottom}) !important;
                  }
                  .movi-subtitle-block {
                    background: ${spec.bgCss} !important;
                  }
                  .movi-subtitle-line {
                    color: ${spec.color} !important;
                    font-size: calc(clamp(16px, calc(var(--movi-player-width, 100vw) * 0.028), 36px) * ${spec.sizeMult}) !important;
                    text-shadow: ${spec.textShadow} !important;
                    background: ${spec.bgCss} !important;
                  }
                  img.movi-subtitle-image {
                    transform: scale(${spec.sizeMult}) !important;
                    transform-origin: center bottom !important;
                  }
                `;
            }
          } catch {}
        },
        getResolution: () => (el.videoWidth && el.videoHeight ? `${el.videoWidth}×${el.videoHeight}` : 'MKV original'),
        async destroy() {
          clearMoviWait();
          window.noctraWatchState?.detach?.(moviApi());
          el.removeEventListener('loadedmetadata', onMeta);
          el.removeEventListener('trackschange', onTracksChange);
          el.removeEventListener('playing', onPlaying);
          el.removeEventListener('pause', onPause);
          el.removeEventListener('ended', onEnded);
          el.removeEventListener('seeked', onReadyFrame);
          el.removeEventListener('canplay', onReadyFrame);
          el.removeEventListener('waiting', onWaiting);
          el.removeEventListener('error', onError);
          for (const node of [el, el.player, ...(el.shadowRoot?.querySelectorAll('audio,video') || [])].filter(Boolean)) {
            try {
              node.muted = true;
              node.volume = 0;
              node.setVolume?.(0);
              node.pause?.();
              node.stop?.();
            } catch {}
          }
          try { el.removeAttribute('src'); } catch {}
          el.remove();
        }
      };
    }

    async function mountAVPlayerEngine(startSec) {
      if (!window.antooAVPlayerMain?.start) {
        throw new Error('AVPlayer WASM no está disponible en esta página.');
      }
      bottombar.hidden = true;
      centerPlayBtn.hidden = true;
      showLoader('Cargando AVPlayer WASM…', capabilities.hasSimd ? 'Modo SIMD de alto rendimiento' : 'Modo compatible sin SIMD');

      const avHost = document.createElement('div');
      avHost.className = 'aup-av-host';
      avHost.style.cssText = 'position:relative;width:100%;height:100%;background:#000;';
      mediaLayer.replaceChildren(avHost);

      const player = await window.antooAVPlayerMain.start({
        url,
        frame: avHost,
        dialog: dialog || stage,
        hint,
        resumeAt: startSec,
        media
      });

      if (disposed || myRun !== runCounter || !player) return null;
      let avBaseVolume = Number.isFinite(prefs.volume) ? Math.max(0, Math.min(1, prefs.volume)) : 1;
      let avMuted = avBaseVolume === 0;
      const applyAvVolume = () => {
        try {
          const boosted = avMuted ? 0 : core.computeBoostedVolume(avBaseVolume, prefs.audioBoost || 100, 2);
          player.setVolume?.(boosted);
        } catch {}
      };
      playbackStarted = true;
      hideLoader();
      setHintText('');
      applyAvVolume();
      applyAspectToMedia();
      void acquireWakeLock();
      awakeHud();
      if (startSec > 10) showResumeBanner(startSec);

      return {
        engine: 'avplayer',
        node: player,
        play: () => Promise.resolve(player.play?.()).catch(() => {}),
        pause: () => { try { player.pause?.(); } catch {} },
        togglePlay: () => {
          try {
            if (Number(player.getStatus?.()) === 6) player.pause?.();
            else player.play?.();
          } catch {}
        },
        isPlaying: () => Number(player.getStatus?.()) === 6,
        getCurrentTime: () => {
          try { return Number(player.currentTime) / 1000; } catch { return 0; }
        },
        getDuration: () => {
          try { return Number(player.getDuration?.() || 0) / 1000; } catch { return 0; }
        },
        seekTo: (sec) => {
          try {
            const ms = Math.max(0, Math.round(sec * 1000));
            void player.seek?.(BigInt(ms));
          } catch {}
        },
        setVolume: (v) => {
          avBaseVolume = Math.max(0, Math.min(1, Number(v)));
          avMuted = avBaseVolume === 0;
          prefs.volume = avBaseVolume;
          savePrefs(prefs);
          applyAvVolume();
        },
        getVolume: () => (avMuted ? 0 : avBaseVolume),
        setAudioBoost: () => applyAvVolume(),
        toggleMute: () => {
          avMuted = !avMuted;
          if (!avMuted && avBaseVolume <= 0) avBaseVolume = 0.8;
          applyAvVolume();
        },
        setPlaybackRate: (r) => {
          try { player.setPlaybackRate?.(r); } catch {}
        },
        getResolution: () => 'MKV WASM',
        async destroy() {
          try { await window.antooAVPlayerMain?.stop?.(); } catch {}
          avHost.remove();
        }
      };
    }

    async function bootEngine(engineName, startSec) {
      if (disposed || myRun !== runCounter) return;
      if (adapter) {
        await adapter.destroy();
        adapter = null;
      }
      currentEngine = engineName;
      playbackStarted = false;
      stage.dataset.engine = engineName;
      audioTrackField.hidden = true;
      embeddedSubField.hidden = true;
      metaEl.textContent = [media.genre, media.year, core.ENGINE_LABELS[engineName]?.split(' ')[0]].filter(Boolean).join(' · ');
      diagEngineDd.textContent = core.ENGINE_LABELS[engineName] || engineName;

      try {
        if (engineName === 'native') adapter = await mountNativeEngine(startSec);
        else if (engineName === 'movi') adapter = await mountMoviEngine(startSec);
        else if (engineName === 'avplayer') adapter = await mountAVPlayerEngine(startSec);
        else throw new Error('Motor desconocido: ' + engineName);
        applyAspectToMedia();
        applySubtitleAppearance();
      } catch (err) {
        console.warn(`ANTOO Universal Player (${engineName}):`, err);
        await attemptFailover(err?.message || 'Error al iniciar el motor.');
      }
    }

    // Pide el primer byte del video: si el servidor responde con un error JSON, devuelve su mensaje.
    async function explainSourceFailure() {
      try {
        const r = await fetch(url, { headers: { Range: 'bytes=0-0' }, cache: 'no-store' });
        if (r.ok) return '';
        const data = await r.json().catch(() => null);
        return data && typeof data.error === 'string' ? data.error : '';
      } catch {
        return '';
      }
    }

    async function attemptFailover(reason) {
      if (disposed || myRun !== runCounter) return;
      failedEngines.add(currentEngine);
      const next = engineChain.find(e => !failedEngines.has(e));
      if (!next) {
        hideLoader();
        // Si el servidor explica el motivo (cuota de Drive, archivo borrado…), se lo mostramos al usuario.
        const why = await explainSourceFailure();
        setHintText(why || `No se pudo reproducir el video con ningún motor (${reason}). Comprueba tu conexión o avisa al administrador.`);
        showOsd(why ? 'Video no disponible' : 'No se pudo abrir el video', { side: 'top', durationMs: 3000 });
        return;
      }
      const resumePos = Math.max(resumeAt, adapter?.getCurrentTime?.() || 0);
      showLoader('Cambiando a motor de respaldo…', `Probando ${core.ENGINE_LABELS[next] || next}`);
      await bootEngine(next, resumePos);
    }

    // --- Eventos de controles de UI ---
    backBtn.onclick = () => {
      if (isNativeFs() || isImmersive) {
        void exitFullscreen();
        return;
      }
      if (typeof onClose === 'function') onClose();
      else if (dialog?.open) dialog.close();
      else void stop();
    };

    aspectQuickBtn.onclick = () => { cycleAspect(); awakeHud(); };
    ccQuickBtn.onclick = () => {
      selectTab('subtitles');
      drawerBackdrop.hidden = false;
    };
    lockBtn.onclick = () => setLocked(!isLocked);
    unlockBtn.onclick = () => setLocked(false);

    settingsTopBtn.onclick = () => {
      drawerBackdrop.hidden = !drawerBackdrop.hidden;
      if (!drawerBackdrop.hidden) setHudVisible(true);
    };
    drawerCloseBtn.onclick = () => { drawerBackdrop.hidden = true; awakeHud(); };
    drawerBackdrop.onclick = (e) => {
      if (e.target === drawerBackdrop) {
        drawerBackdrop.hidden = true;
        awakeHud();
      }
    };

    playPauseBtn.onclick = () => { adapter?.togglePlay?.(); awakeHud(); };
    centerPlayBtn.onclick = () => { adapter?.play?.(); awakeHud(); };
    back10Btn.onclick = () => seekBy(-10);
    fwd10Btn.onclick = () => seekBy(10);
    muteBtn.onclick = () => { adapter?.toggleMute?.(); awakeHud(); };
    volSlider.oninput = () => { adapter?.setVolume?.(Number(volSlider.value)); awakeHud(); };
    timeBtn.onclick = () => { showRemaining = !showRemaining; syncUI(); };
    speedQuickBtn.onclick = () => {
      const idx = core.SPEED_OPTIONS.indexOf(Number(prefs.speed) || 1);
      const next = core.SPEED_OPTIONS[(idx + 1) % core.SPEED_OPTIONS.length];
      setSpeed(next);
    };
    pipBtn.onclick = () => { adapter?.togglePiP?.(); awakeHud(); };
    fsBtn.onclick = () => { toggleFullscreen(); awakeHud(); };

    sleepSelect.onchange = () => setSleepTimer(Number(sleepSelect.value));
    audioTrackSelect.onchange = () => {
      adapter?.selectAudioTrack?.(audioTrackSelect.value);
      const label = audioTrackSelect.selectedOptions?.[0]?.textContent || 'Audio actualizado';
      showOsd(`Audio: ${label}`, { side: 'top', durationMs: 1200 });
    };
    embeddedSubSelect.onchange = async () => {
      const seq = ++subSwitchSeq;
      const val = embeddedSubSelect.value;
      embeddedSubNote.hidden = true;
      if (val) {
        // Desactivar overlay externo si existía para evitar subtítulos duplicados
        externalCues = [];
        subLayer.hidden = true;
        setSubtitleText('');
        subEnabled = true;
        prefs.subEnabled = true;
        savePrefs(prefs);
        lastEmbeddedSubId = val;
      }
      const res = await Promise.resolve(adapter?.selectSubtitleTrack?.(val));
      if (disposed || seq !== subSwitchSeq) return;
      if (val && res && res.ok === false) {
        const isImg = res.track?.subtitleType === 'image' || /pgs|dvd_sub|vobsub|dvb_sub/i.test(String(res.track?.codec || ''));
        embeddedSubNote.textContent = isImg
          ? 'Esta pista de subtítulos es de imagen (PGS/VobSub) y este motor no pudo decodificarla. Prueba cambiar a AVPlayer WASM en la pestaña Motor o cargar un archivo .srt/.vtt.'
          : 'No se pudo activar esta pista de subtítulos en este motor. Prueba otra pista, cambia a AVPlayer WASM o carga un .srt/.vtt.';
        embeddedSubNote.hidden = false;
        showOsd('Pista no compatible con este motor', { side: 'top', durationMs: 2200 });
        refreshEmbeddedTracks();
        return;
      }
      updateSubToggleUI();
      const label = embeddedSubSelect.selectedOptions?.[0]?.textContent || 'Desactivados';
      showOsd(val ? `Subtítulos: ${label}` : 'Subtítulos integrados desactivados', { side: 'top', durationMs: 1200 });
    };
    aspectSelect.onchange = () => setAspect(aspectSelect.value);
    brightRange.oninput = () => setBrightness(Number(brightRange.value));
    boostRange.oninput = () => {
      setAudioBoost(Number(boostRange.value));
    };

    subToggleBtn.onclick = async () => {
      subEnabled = !subEnabled;
      prefs.subEnabled = subEnabled;
      savePrefs(prefs);
      if (!subEnabled) {
        if (adapter?.getActiveSubtitleTrackId?.() != null) {
          lastEmbeddedSubId = adapter.getActiveSubtitleTrackId();
          await Promise.resolve(adapter?.selectSubtitleTrack?.(null));
          embeddedSubSelect.value = '';
        }
      } else if (!externalCues.length) {
        const tracks = adapter?.getSubtitleTracks?.() || [];
        if (tracks.length && adapter?.getActiveSubtitleTrackId?.() == null) {
          const preferred = tracks.find(t => String(t.id) === String(lastEmbeddedSubId))
            || tracks.find(t => /^es|spa|lat/i.test(String(t.language || t.label || '')))
            || tracks[0];
          if (preferred) {
            lastEmbeddedSubId = preferred.id;
            embeddedSubSelect.value = String(preferred.id);
            await Promise.resolve(adapter?.selectSubtitleTrack?.(preferred.id));
          }
        }
      }
      updateSubToggleUI();
      showOsd(subEnabled ? 'Subtítulos activados' : 'Subtítulos desactivados', { side: 'top', durationMs: 900 });
    };

    offsetMinusHalf.onclick = () => setSubOffset(subOffset - 0.5);
    offsetMinusQuarter.onclick = () => setSubOffset(subOffset - 0.25);
    offsetDisplay.onclick = () => setSubOffset(0);
    offsetPlusQuarter.onclick = () => setSubOffset(subOffset + 0.25);
    offsetPlusHalf.onclick = () => setSubOffset(subOffset + 0.5);

    subFileInput.onchange = async () => {
      const file = subFileInput.files?.[0];
      if (!file) return;
      try {
        const buffer = await file.arrayBuffer();
        const text = core.decodeSubtitleBuffer(buffer);
        const cues = core.parseSubtitles(text, file.name);
        if (!cues.length) throw new Error('No se encontraron líneas válidas de subtítulos.');
        // Desactivar pista integrada para evitar subtítulos superpuestos
        if (adapter?.getActiveSubtitleTrackId?.() != null) {
          await Promise.resolve(adapter?.selectSubtitleTrack?.(null));
          embeddedSubSelect.value = '';
        }
        embeddedSubNote.hidden = true;
        externalCues = cues;
        externalSubName = file.name;
        subEnabled = true;
        prefs.subEnabled = true;
        savePrefs(prefs);
        updateSubToggleUI();
        subStatusNote.textContent = `Cargado: ${file.name} (${cues.length} diálogos)`;
        showOsd(`Subtítulos cargados (${cues.length})`, { side: 'top', durationMs: 1200 });
      } catch (err) {
        subStatusNote.textContent = err?.message || 'No se pudo leer el archivo de subtítulos.';
      } finally {
        subFileInput.value = '';
      }
    };

    engineSelect.onchange = async () => {
      const chosen = engineSelect.value;
      prefs.preferredEngine = chosen;
      savePrefs(prefs);
      drawerBackdrop.hidden = true;
      failedEngines.clear();
      const pos = Math.max(resumeAt, adapter?.getCurrentTime?.() || 0);
      const nextChain = core.chooseEngineOrder({ ...media, url }, chosen, capabilities);
      engineChain.length = 0;
      engineChain.push(...nextChain);
      await bootEngine(engineChain[0], pos);
    };

    nextPlayBtn.onclick = () => {
      stopNextCountdown();
      nextCard.hidden = true;
      void onNextEpisode?.();
    };
    nextCancelBtn.onclick = () => {
      nextCancelled = true;
      stopNextCountdown();
      nextCard.hidden = true;
    };
    introBtn.onclick = () => {
      introDismissed = true;
      introBtn.hidden = true;
      seekBy(INTRO_SKIP_SEC);
    };

    // --- Scrubbing en la línea de tiempo (mouse + touch) ---
    function ratioFromPointerEvent(e) {
      const rect = timelineWrap.getBoundingClientRect();
      if (!rect.width) return 0;
      return Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    }

    function updateScrubPreview(e) {
      const dur = adapter?.getDuration?.() || 0;
      const ratio = ratioFromPointerEvent(e);
      const sec = ratio * dur;
      timelineTooltip.textContent = core.formatTime(sec);
      timelineTooltip.style.left = `${ratio * 100}%`;
      timelineTooltip.hidden = dur <= 0;
      if (isScrubbing && dur > 0) {
        timelinePlayed.style.width = `${ratio * 100}%`;
        timelineThumb.style.left = `${ratio * 100}%`;
      }
      return sec;
    }

    on(timelineWrap, 'pointerdown', (e) => {
      if (!usesUnifiedControls()) return;
      isScrubbing = true;
      timelineWrap.classList.add('is-scrubbing');
      try { timelineWrap.setPointerCapture(e.pointerId); } catch {}
      const sec = updateScrubPreview(e);
      adapter?.seekTo?.(sec);
      awakeHud();
    });

    on(timelineWrap, 'pointermove', (e) => {
      if (!usesUnifiedControls()) return;
      const sec = updateScrubPreview(e);
      if (isScrubbing) adapter?.seekTo?.(sec);
    });

    on(timelineWrap, 'pointerup', (e) => {
      if (!isScrubbing) return;
      isScrubbing = false;
      timelineWrap.classList.remove('is-scrubbing');
      timelineTooltip.hidden = true;
      try { timelineWrap.releasePointerCapture(e.pointerId); } catch {}
    });

    on(timelineWrap, 'pointerleave', () => {
      if (!isScrubbing) timelineTooltip.hidden = true;
    });

    // --- Gestos táctiles + clic + 2× mantenido (controles unificados y bloqueo) ---
    let lastTap = { time: 0, side: '', x: 0, y: 0 };
    let tapSingleTimer = 0;
    let holdTimer = 0;
    let holdSpeedActive = false;
    let savedSpeedBeforeHold = 1;
    let dragState = null;

    on(gestureSurface, 'pointerdown', (e) => {
      if (isLocked) {
        unlockBtn.hidden = false;
        return;
      }
      if (!usesUnifiedControls()) return;
      const rect = gestureSurface.getBoundingClientRect();
      const xRatio = rect.width ? (e.clientX - rect.left) / rect.width : 0.5;
      dragState = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        side: xRatio < 0.38 ? 'left' : xRatio > 0.62 ? 'right' : 'center',
        dragging: false,
        startVal: xRatio < 0.5 ? (prefs.brightness || 100) : (adapter?.getVolume?.() ?? 1)
      };

      // Pulsación larga (>450ms) activa 2× temporal
      clearTimeout(holdTimer);
      holdTimer = setTimeout(() => {
        if (!dragState || dragState.dragging || disposed || !usesUnifiedControls()) return;
        holdSpeedActive = true;
        savedSpeedBeforeHold = Number(prefs.speed) || 1;
        adapter?.setPlaybackRate?.(2);
        showOsd('2× velocidad rápida', { side: 'top', durationMs: 30000 });
      }, 450);
    });

    on(gestureSurface, 'pointermove', (e) => {
      if (!dragState || e.pointerId !== dragState.pointerId || isLocked || !usesUnifiedControls()) return;
      const dx = e.clientX - dragState.startX;
      const dy = e.clientY - dragState.startY;
      if (!dragState.dragging && Math.abs(dy) > 18 && Math.abs(dy) > Math.abs(dx) * 1.4 && dragState.side !== 'center') {
        dragState.dragging = true;
        clearTimeout(holdTimer);
      }
      if (!dragState.dragging) return;
      const rect = gestureSurface.getBoundingClientRect();
      if (dragState.side === 'left') {
        const nextBright = core.computeGestureDelta(dragState.startVal, dy, rect.height, 40, 150);
        setBrightness(nextBright);
        showOsd(`Brillo ${Math.round(nextBright)}%`, { progress: ((nextBright - 40) / 110) * 100, durationMs: 700 });
      } else if (dragState.side === 'right') {
        const nextVol = core.computeGestureDelta(dragState.startVal, dy, rect.height, 0, 1);
        adapter?.setVolume?.(nextVol);
        showOsd(`Volumen ${Math.round(nextVol * 100)}%`, { progress: nextVol * 100, durationMs: 700 });
      }
    });

    const endGesture = (e) => {
      clearTimeout(holdTimer);
      if (holdSpeedActive) {
        holdSpeedActive = false;
        adapter?.setPlaybackRate?.(savedSpeedBeforeHold);
        osd.hidden = true;
        dragState = null;
        return;
      }
      if (!dragState || (e && e.pointerId !== dragState.pointerId)) return;
      const wasDragging = dragState.dragging;
      const side = dragState.side;
      dragState = null;
      if (wasDragging || isLocked || !usesUnifiedControls()) return;

      const now = Date.now();
      const isDouble = lastTap.side === side && now - lastTap.time < 320 && side !== 'center';
      lastTap = { time: now, side, x: e?.clientX || 0, y: e?.clientY || 0 };

      if (isDouble) {
        clearTimeout(tapSingleTimer);
        lastTap.time = 0;
        seekBy(side === 'left' ? -10 : 10);
      } else {
        clearTimeout(tapSingleTimer);
        tapSingleTimer = setTimeout(() => {
          if (disposed || !usesUnifiedControls()) return;
          if (e?.pointerType === 'mouse') {
            adapter?.togglePlay?.();
            awakeHud();
          } else {
            if (hudVisible) setHudVisible(false);
            else awakeHud();
          }
        }, side === 'center' ? 0 : 210);
      }
    };

    on(gestureSurface, 'pointerup', endGesture);
    on(gestureSurface, 'pointercancel', endGesture);

    on(stage, 'pointermove', (e) => {
      if (e.pointerType === 'mouse' && !isLocked) awakeHud();
    }, { passive: true });

    // --- Atajos de teclado (PC / Smart TV / D-pad) ---
    on(document, 'keydown', (e) => {
      if (disposed) return;
      if (dialog && !dialog.open) return;
      if (e.target?.closest?.('input,textarea,select,[contenteditable="true"]')) return;

      if (e.key === 'Escape' && !helpPanel.hidden) {
        e.preventDefault();
        e.stopPropagation();
        helpPanel.hidden = true;
        return;
      }
      if (e.key === 'Escape') {
        if (!drawerBackdrop.hidden) {
          e.preventDefault();
          e.stopPropagation();
          drawerBackdrop.hidden = true;
          awakeHud();
          return;
        }
        if (isNativeFs() || isImmersive) {
          e.preventDefault();
          e.stopPropagation();
          void exitFullscreen();
          return;
        }
      }

      if (isLocked) return;

      const key = e.key.toLowerCase();
      const unifiedEngine = currentEngine === 'native' || currentEngine === 'movi';
      if (key === ' ' || key === 'k') {
        if (unifiedEngine) {
          e.preventDefault();
          adapter?.togglePlay?.();
          awakeHud();
        }
      } else if (key === 'arrowleft' || key === 'j') {
        if (unifiedEngine) {
          e.preventDefault();
          seekBy(-10);
        }
      } else if (key === 'arrowright' || key === 'l') {
        if (unifiedEngine) {
          e.preventDefault();
          seekBy(10);
        }
      } else if (key === 'arrowup') {
        if (unifiedEngine) {
          e.preventDefault();
          const v = Math.min(1, (adapter?.getVolume?.() ?? 1) + 0.05);
          adapter?.setVolume?.(v);
          showOsd(`Volumen ${Math.round(v * 100)}%`, { progress: v * 100 });
        }
      } else if (key === 'arrowdown') {
        if (unifiedEngine) {
          e.preventDefault();
          const v = Math.max(0, (adapter?.getVolume?.() ?? 1) - 0.05);
          adapter?.setVolume?.(v);
          showOsd(`Volumen ${Math.round(v * 100)}%`, { progress: v * 100 });
        }
      } else if (key === 'm') {
        if (unifiedEngine) {
          e.preventDefault();
          adapter?.toggleMute?.();
          showOsd((adapter?.getVolume?.() ?? 0) === 0 ? 'Silenciado' : 'Sonido activo', { side: 'top' });
        }
      } else if (key === 'f') {
        e.preventDefault();
        toggleFullscreen();
      } else if (key === 'n' && typeof onNextEpisode === 'function') {
        e.preventDefault();
        stopNextCountdown();
        void onNextEpisode();
      } else if (key === 'i' && isEpisode) {
        e.preventDefault();
        introDismissed = true;
        introBtn.hidden = true;
        seekBy(INTRO_SKIP_SEC);
      } else if (key === '?' || key === 'h') {
        e.preventDefault();
        helpPanel.hidden = !helpPanel.hidden;
        awakeHud();
      } else if (key === 'z') {
        e.preventDefault();
        cycleAspect();
      } else if (key === 'c') {
        e.preventDefault();
        subToggleBtn.click();
      } else if (key === 'p' && currentEngine === 'native') {
        e.preventDefault();
        void adapter?.togglePiP?.();
      } else if (/^[0-9]$/.test(key) && unifiedEngine) {
        const dur = adapter?.getDuration?.() || 0;
        if (dur > 0) {
          e.preventDefault();
          const target = (Number(key) / 10) * dur;
          adapter?.seekTo?.(target);
          showOsd(`${Number(key) * 10}% · ${core.formatTime(target)}`, { side: 'top' });
        }
      }
    }, true);

    // Arrancar la sesión
    const sessionController = {
      get engine() { return currentEngine; },
      get adapter() { return adapter; },
      get stage() { return stage; },
      async switchEngine(engineId) {
        engineSelect.value = engineId;
        await engineSelect.onchange();
      },
      async destroy() {
        disposed = true;
        clearTimeout(hudTimer);
        clearTimeout(osdTimer);
        clearTimeout(resumeTimer);
        clearTimeout(sleepTimer);
        clearTimeout(holdTimer);
        clearTimeout(tapSingleTimer);
        clearInterval(pollTimer);
        clearInterval(nextTimer);
        releaseWakeLock();
        clearMediaSession();
        await exitFullscreen();
        for (const fn of cleanups) {
          try { fn(); } catch {}
        }
        cleanups = [];
        if (adapter) {
          await adapter.destroy();
          adapter = null;
        }
        stage.remove();
      }
    };

    activeSession = sessionController;
    updateSubToggleUI();
    setupMediaSession();
    pollTimer = setInterval(syncUI, 150);

    await bootEngine(engineChain[0], Number(resumeAt) || 0);
    awakeHud();

    return sessionController;
  }

  // Calienta el motor que hará falta (el de MKV es un módulo grande de la red) antes de pulsar «Reproducir»/«Reanudar».
  function preload(media = {}) {
    try {
      const core = getCore();
      if (!core) return;
      const order = core.chooseEngineOrder({ ...media }, loadPrefs().preferredEngine || 'auto', core.detectCapabilities());
      if (order[0] === 'movi') void loadMoviModule().catch(() => {});
    } catch {
      /* solo es una optimización */
    }
  }

  window.antooUniversalPlayer = {
    play,
    stop,
    preload,
    get active() { return Boolean(activeSession); },
    get engine() { return activeSession?.engine || null; },
    get instance() { return activeSession; }
  };
})();
