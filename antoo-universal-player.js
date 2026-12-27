/* ANTOO | Reproductor universal
 * Un solo aspecto para los tres motores de video, con cambio automático si uno falla:
 *  - native (etiqueta <video>), movi (MKV con pistas) y avplayer (respaldo en WebAssembly).
 *  - Ratón, táctil, teclado y mando de TV.
 *  - Episodios, audio, subtítulos, velocidad y ajustes en un mismo panel (lateral, u hoja inferior en el móvil).
 *  - Si el enlace caduca o se corta la red, pide otro y sigue donde estaba.
 *
 * Orden del archivo: utilidades y armazón · controles · panel · subtítulos y sonido · tiempo ·
 * avisos · motores (adaptadores) · arranque y recuperación · gestos · teclado · cierre.
 */
(() => {
  'use strict';

  const PREFS_KEY = 'antoo.universalPlayer.prefs.v1';
  const MOVI_CDN = 'https://cdn.jsdelivr.net/npm/movi-player/dist/element.js';
  const { icon, el: h } = window.antooUI;

  const HUD_MS = 3000;
  const HUD_TV_MS = 6000;
  const SLOW_MS = 12000;
  const MAX_RECOVERIES = 3;
  const INTRO_SKIP_SEC = 85;
  const NEXT_OFFER_SEC = 40;

  let moviPromise = null;
  let activeSession = null;
  let runCounter = 0;
  // En iPhone solo arranca con sonido un <video> preparado durante un toque: se guarda hasta que llega el enlace
  // y se reutiliza en el episodio siguiente.
  let spareVideo = null;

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
      subPos: 'bottom',
      subEnabled: true,
      showRemaining: false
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

  const autoNextEnabled = () => {
    try { return localStorage.getItem('noctra2.autonext') !== '0'; } catch { return true; }
  };
  const setAutoNext = (value) => {
    try { localStorage.setItem('noctra2.autonext', value ? '1' : '0'); } catch {}
  };

  const getCore = () => window.antooPlayerCore;

  /* ── Armazón común ──
   * El mismo fondo, botón de volver, título y rueda de carga para el arranque, la película y los avisos,
   * así no hay saltos entre una pantalla y otra. */
  function describeMedia(media = {}, heading = null) {
    if (heading?.title) return { title: heading.title, meta: heading.meta || '' };
    if (media.seriesName) {
      const code = media.season && media.episode ? `T${media.season}:E${media.episode}` : '';
      return {
        title: media.seriesTitle || media.seriesName,
        meta: [code, media.episodeTitle].filter(Boolean).join(' · ') || media.title || ''
      };
    }
    return {
      title: media.title || 'ANTOO',
      meta: [media.year, media.genre !== 'Otros' && media.genre, getCore()?.formatLength(media.duration)].filter(Boolean).join(' · ')
    };
  }

  function artwork(value, size = 'w1280') {
    const url = String(value || '');
    if (!/^https:\/\//i.test(url)) return '';
    return url.replace(/^(https:\/\/image\.tmdb\.org\/t\/p\/)(?:w\d+|h\d+|original)\//, `$1${size}/`);
  }

  function buildShell({ media = {}, heading = null, onBack }) {
    const names = describeMedia(media, heading);
    const art = artwork(media.episodeStill, 'w780') || artwork(media.backdrop) || artwork(media.poster, 'w780');
    const poster = h('div', { class: 'aup-poster', 'aria-hidden': 'true' }, art && h('img', { src: art, alt: '', decoding: 'async' }));
    poster.querySelector('img')?.addEventListener('error', (e) => e.target.remove());

    const backBtn = h('button', { class: 'aup-btn aup-back', type: 'button', 'aria-label': 'Volver', html: icon('back'), onclick: onBack });
    const titleEl = h('h2', { class: 'aup-title', text: names.title });
    const metaEl = h('p', { class: 'aup-meta', text: names.meta, hidden: !names.meta });
    const topActions = h('div', { class: 'aup-top-actions' });
    const topbar = h('div', { class: 'aup-topbar' }, backBtn, h('div', { class: 'aup-titles' }, titleEl, metaEl), topActions);

    const loaderText = h('p', { class: 'aup-loader-text' });
    const loaderActions = h('div', { class: 'aup-loader-actions', hidden: true });
    const loader = h('div', { class: 'aup-loader', role: 'status', hidden: true }, h('span', { class: 'aup-spinner', 'aria-hidden': 'true' }), loaderText, loaderActions);

    const message = h('section', { class: 'aup-message', hidden: true, 'aria-live': 'polite' });
    const stage = h('div', { class: 'aup-stage', tabindex: '-1', autofocus: '' }, poster, topbar, loader, message);

    // La pantalla final y la de error comparten forma: título, una frase y como mucho tres acciones.
    function showMessage({ title, text = '', actions = [], extra = null, iconName = '' }) {
      message.replaceChildren(
        h('div', { class: 'aup-message-box' },
          iconName && h('span', { class: 'aup-message-icon', html: icon(iconName) }),
          h('h3', { text: title }),
          text && h('p', { text }),
          h('div', { class: 'aup-message-actions' }, actions.filter(Boolean).map(({ label, onclick, primary, iconName: name }) =>
            h('button', { type: 'button', class: primary ? 'aup-solid' : 'aup-outline', onclick, html: name ? icon(name) : '' }, h('span', { text: label }))
          )),
          extra
        )
      );
      message.hidden = false;
      stage.classList.add('has-message');
      message.querySelector('button')?.focus({ preventScroll: true });
    }
    function hideMessage() {
      if (message.hidden) return;
      message.hidden = true;
      message.replaceChildren();
      stage.classList.remove('has-message');
    }

    return { stage, poster, topbar, topActions, titleEl, metaEl, backBtn, loader, loaderText, loaderActions, message, showMessage, hideMessage };
  }

  // Pantalla inmediata mientras se pide el enlace del video.
  function boot({ container, dialog = null, media = {}, heading = null, onClose }) {
    const shell = buildShell({ media, heading, onBack: () => onClose?.() });
    shell.loaderText.textContent = 'Cargando…';
    shell.loader.hidden = false;
    container.replaceChildren(shell.stage);
    dialog?.setAttribute('aria-label', 'Reproductor: ' + shell.titleEl.textContent);
    if (dialog?.open) shell.stage.focus({ preventScroll: true });
  }

  // Aviso cuando ni siquiera se pudo pedir el video (sin conexión, archivo no publicado…).
  function fail({ container, media = {}, heading = null, message = '', onRetry, onClose }) {
    const shell = buildShell({ media, heading, onBack: () => onClose?.() });
    container.replaceChildren(shell.stage);
    shell.showMessage({
      title: 'No se pudo abrir',
      text: message,
      iconName: 'warning',
      actions: [
        onRetry && { label: 'Reintentar', primary: true, iconName: 'refresh', onclick: () => onRetry() },
        { label: 'Volver', onclick: () => onClose?.() }
      ]
    });
  }

  async function stop({ keepFullscreen = false } = {}) {
    runCounter++;
    const session = activeSession;
    activeSession = null;
    if (!session) {
      if (!keepFullscreen) spareVideo = null;
      return;
    }
    await session.destroy({ keepFullscreen });
    if (!keepFullscreen) spareVideo = null;
  }

  async function play(options = {}) {
    const core = getCore();
    if (!core) throw new Error('Falta cargar antoo-player-core.js.');

    const {
      container,
      dialog = null,
      hint = null,
      media = {},
      heading = null,
      resumeAt = 0,
      preferredEngine = null,
      onClose = null,
      onNextEpisode = null,
      onPreviousEpisode = null,
      nextEpisode = null,
      getEpisodes = null,
      onPlayEpisode = null,
      getRelated = null,
      onPlayRelated = null,
      onRefreshUrl = null
    } = options;
    let { url } = options;

    if (!url || !container) {
      throw new Error('Faltan el enlace de video o el contenedor del reproductor.');
    }

    await stop({ keepFullscreen: true });
    const myRun = ++runCounter;

    const capabilities = core.detectCapabilities();
    const prefs = loadPrefs();
    const engineChain = core.chooseEngineOrder({ ...media, url }, preferredEngine || prefs.preferredEngine || 'auto', capabilities);
    const isTV = document.body.classList.contains('noctra-tv');
    const touchUI = capabilities.isMobile && !isTV;
    const isEpisode = Boolean(media && media.seriesName);

    let disposed = false;
    let currentEngine = engineChain[0];
    let adapter = null;
    let playbackStarted = false;
    let announceResume = true;
    let lastGoodTime = Number(resumeAt) || 0;
    let failedEngines = new Set();
    let recoveries = 0;
    let recovering = false;
    let healthyTimer = 0;
    let ended = false;
    let awaitingTap = false;
    let isLocked = false;
    let hudVisible = true;
    let hudTimer = 0;
    let osdTimer = 0;
    let unlockTimer = 0;
    let resumeTimer = 0;
    let slowTimer = 0;
    let pollTimer = 0;
    let sleepTimer = 0;
    let sleepMinutes = 0;
    let sleepUntil = 0;
    let sleepAtEnd = false;
    let wakeLock = null;
    let fileCues = [];
    let fileName = '';
    let usingFile = false;
    let lastEmbeddedSubId = null;
    let subOffset = 0;
    let subSwitchSeq = 0;
    let subEnabled = prefs.subEnabled !== false;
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

    // Solo toca el DOM cuando el valor cambia (syncUI se ejecuta varias veces por segundo).
    const painted = new Map();
    const paint = (key, value, apply) => {
      if (painted.get(key) === value) return;
      painted.set(key, value);
      apply(value);
    };

    // --- Escenario ---
    const shell = buildShell({ media, heading, onBack: () => leave() });
    const { stage, poster, topbar, topActions, titleEl, loader, loaderText, loaderActions, message, hideMessage } = shell;
    const mediaLayer = h('div', { class: 'aup-media-layer' });
    stage.dataset.engine = currentEngine;
    stage.dataset.aspect = prefs.aspect || 'contain';
    stage.dataset.subSize = prefs.subSize || 'md';
    stage.dataset.subTheme = prefs.subTheme || 'shadow';
    stage.dataset.subPos = prefs.subPos || 'bottom';
    stage.classList.toggle('is-touch', touchUI);
    stage.classList.toggle('is-tv', isTV);
    paintBrightness();

    const gestureSurface = h('div', { class: 'aup-gesture-surface' });
    const subLayer = h('div', { class: 'aup-subtitles', hidden: true, 'aria-live': 'off' });

    // --- Controles ---
    const button = (name, label, onclick, className = '') =>
      h('button', { class: 'aup-btn' + (className ? ' ' + className : ''), type: 'button', 'aria-label': label, title: touchUI ? null : label, html: icon(name), onclick });
    // En pantallas táctiles, los botones de la fila inferior llevan su nombre a la vista.
    const labelled = (name, label, onclick, className = '') => {
      const node = button(name, label, onclick, className);
      node.append(h('span', { class: 'aup-btn-label', text: label, 'aria-hidden': 'true' }));
      return node;
    };

    const playPauseBtn = button('play', 'Reproducir', () => togglePlay(), 'aup-play');
    const centerPlayBtn = button('play', 'Reproducir', () => togglePlay(), 'aup-play aup-center-play');
    const center = h('div', { class: 'aup-center' },
      button('back10', 'Retroceder 10 segundos', () => seekBy(-10), 'aup-center-seek'),
      centerPlayBtn,
      button('forward10', 'Avanzar 10 segundos', () => seekBy(10), 'aup-center-seek')
    );

    const muteBtn = button('volume', 'Silenciar', () => { adapter?.toggleMute?.(); paintVolume(); awakeHud(); });
    const volSlider = h('input', {
      class: 'aup-volume-slider', type: 'range', min: '0', max: '1', step: '0.05', value: String(prefs.volume), 'aria-label': 'Volumen',
      oninput: () => { adapter?.setVolume?.(Number(volSlider.value)); paintVolume(); awakeHud(); },
      // Tras usar el ratón, las flechas del teclado vuelven a mover el video y no el volumen.
      onpointerup: () => volSlider.blur()
    });
    const timeBtn = h('button', { class: 'aup-time', type: 'button', 'aria-label': 'Alternar tiempo total y restante', onclick: () => toggleRemaining() });
    const timeNow = h('span', { class: 'aup-time-edge', text: '0:00' });
    const timeEnd = h('button', { class: 'aup-time-edge', type: 'button', 'aria-label': 'Alternar tiempo total y restante', text: '0:00', onclick: () => toggleRemaining() });

    const played = h('span', { class: 'aup-played' });
    const buffered = h('span', { class: 'aup-buffered' });
    const thumb = h('span', { class: 'aup-thumb' });
    const bubble = h('span', { class: 'aup-bubble', hidden: true });
    const timeline = h('div', { class: 'aup-timeline', role: 'slider', tabindex: '0', 'aria-label': 'Posición del video', 'aria-valuemin': '0', 'aria-valuemax': '0', 'aria-valuenow': '0' },
      h('span', { class: 'aup-track' }, buffered, played), thumb, bubble);

    const nextBtn = onNextEpisode ? labelled('skipNext', 'Siguiente', () => goNext(), 'aup-next-btn') : null;
    if (nextBtn && !touchUI) nextBtn.title = 'Siguiente episodio (Mayús + N)';
    nextBtn?.setAttribute('aria-label', 'Siguiente episodio');
    const listBtn = getEpisodes
      ? labelled('episodes', 'Episodios', () => togglePanel('episodes', listBtn))
      : getRelated
        ? labelled('related', 'Relacionadas', () => togglePanel('related', listBtn))
        : null;
    const tracksBtn = labelled('captions', touchUI ? 'Subtítulos' : 'Audio y subtítulos', () => togglePanel('tracks', tracksBtn), 'aup-tracks-btn');
    tracksBtn.setAttribute('aria-label', 'Audio y subtítulos');
    const speedBtn = labelled('speed', 'Velocidad', () => togglePanel('speed', speedBtn), 'aup-speed-btn');
    const speedBadge = h('span', { class: 'aup-badge', hidden: true });
    speedBtn.append(speedBadge);
    const settingsBtn = button('sliders', 'Ajustes', () => togglePanel('settings', settingsBtn));
    const pipBtn = button('pip', 'Ventana flotante', () => { void adapter?.togglePiP?.(); awakeHud(); }, 'aup-pip-btn');
    pipBtn.hidden = true;
    const lockBtn = touchUI ? button('lock', 'Bloquear la pantalla', () => setLocked(true)) : null;
    const canFullscreen = !capabilities.isIOS && Boolean(container.requestFullscreen || container.webkitRequestFullscreen);
    const fsBtn = canFullscreen ? button('fullscreen', 'Pantalla completa', () => toggleFullscreen(), 'aup-fs-btn') : null;

    const bottombar = touchUI
      ? h('div', { class: 'aup-bottombar' },
          h('div', { class: 'aup-timeline-row' }, timeNow, timeline, timeEnd, fsBtn),
          h('div', { class: 'aup-controls' }, listBtn, tracksBtn, speedBtn, nextBtn))
      : h('div', { class: 'aup-bottombar' },
          h('div', { class: 'aup-timeline-row' }, timeline),
          h('div', { class: 'aup-controls' },
            h('div', { class: 'aup-controls-side' },
              playPauseBtn,
              button('back10', 'Retroceder 10 segundos', () => seekBy(-10)),
              button('forward10', 'Avanzar 10 segundos', () => seekBy(10)),
              h('div', { class: 'aup-volume' }, muteBtn, volSlider),
              timeBtn),
            h('div', { class: 'aup-controls-side' }, nextBtn, listBtn, tracksBtn, speedBtn, settingsBtn, pipBtn, fsBtn)));
    if (touchUI) topActions.append(pipBtn, lockBtn, settingsBtn);

    // --- Avisos breves ---
    const osdIcon = h('span', { class: 'aup-osd-icon' });
    const osdLabel = h('span', { class: 'aup-osd-label' });
    const osdFill = h('span', { class: 'aup-osd-fill' });
    const osdMeter = h('span', { class: 'aup-osd-meter', hidden: true }, osdFill);
    const osd = h('div', { class: 'aup-osd', role: 'status', hidden: true }, osdIcon, osdLabel, osdMeter);
    const bump = h('span', { class: 'aup-bump', 'aria-hidden': 'true', hidden: true });

    const resumeLabel = h('span');
    const resumeToast = h('div', { class: 'aup-resume-toast', hidden: true }, resumeLabel,
      h('button', { type: 'button', text: 'Ver desde el inicio', onclick: () => { resumeToast.hidden = true; commitSeek(0); awakeHud(); } }));

    const unlockBtn = h('button', { class: 'aup-unlock-btn aup-solid', type: 'button', hidden: true, html: icon('unlock'), onclick: () => setLocked(false) }, h('span', { text: 'Desbloquear' }));

    let introDismissed = false;
    let introShownAt = 0;
    const introBtn = h('button', {
      class: 'aup-intro-btn aup-outline', type: 'button', hidden: true, 'aria-label': `Saltar intro: avanzar ${INTRO_SKIP_SEC} segundos`,
      onclick: () => skipIntro()
    }, h('span', { text: 'Saltar intro' }));

    // --- Siguiente episodio ---
    let nextTimer = 0;
    let nextCancelled = false;
    let nextBusy = false;
    const nextArt = artwork(nextEpisode?.still, 'w300') || artwork(nextEpisode?.poster, 'w300');
    const nextKicker = h('p', { class: 'aup-next-kicker', text: 'A continuación' });
    const nextLine = h('span', { class: 'aup-next-line', hidden: true });
    const nextCard = h('div', { class: 'aup-next-card', hidden: true, role: 'group', 'aria-label': 'Siguiente episodio' },
      nextArt && h('img', { src: nextArt, alt: '', decoding: 'async' }),
      h('div', { class: 'aup-next-info' },
        nextKicker,
        h('p', { class: 'aup-next-title', text: [nextEpisode?.code, nextEpisode?.title].filter(Boolean).join(' · ') || 'Siguiente episodio' }),
        h('div', { class: 'aup-next-actions' },
          h('button', { class: 'aup-solid', type: 'button', html: icon('play'), onclick: () => goNext() }, h('span', { text: 'Ver ahora' })),
          h('button', { class: 'aup-quiet', type: 'button', text: 'Ahora no', onclick: () => dismissNext() }))),
      nextLine);

    function stopNextCountdown() {
      clearInterval(nextTimer);
      nextTimer = 0;
      nextLine.hidden = true;
    }

    // Al terminar el episodio: diez segundos para cancelar y empieza el siguiente.
    function startNextCountdown() {
      let left = 10;
      stopNextCountdown();
      nextKicker.textContent = `Siguiente episodio en ${left} s`;
      nextLine.hidden = false;
      nextCard.hidden = false;
      nextTimer = setInterval(() => {
        left -= 1;
        if (disposed) return stopNextCountdown();
        if (left <= 0) {
          stopNextCountdown();
          goNext();
          return;
        }
        nextKicker.textContent = `Siguiente episodio en ${left} s`;
      }, 1000);
    }

    function goNext() {
      if (nextBusy || typeof onNextEpisode !== 'function') return;
      nextBusy = true;
      stopNextCountdown();
      nextCard.hidden = true;
      void onNextEpisode();
    }

    function dismissNext() {
      nextCancelled = true;
      stopNextCountdown();
      nextCard.hidden = true;
      if (ended) showEnd();
      else stage.focus({ preventScroll: true });
    }

    function handleEnded() {
      if (disposed || myRun !== runCounter || ended) return;
      ended = true;
      hideLoader();
      releaseWakeLock();
      closePanel();
      setHudVisible(true);
      if (sleepAtEnd) {
        setSleepTimer(0, { silent: true });
        showEnd();
      } else if (typeof onNextEpisode === 'function' && !nextCancelled && autoNextEnabled()) {
        startNextCountdown();
      } else {
        showEnd();
      }
    }

    function showEnd() {
      const canNext = typeof onNextEpisode === 'function';
      const related = !isEpisode && getRelated ? getRelated().slice(0, 4) : [];
      shell.showMessage({
        title: canNext ? 'Fin del episodio' : isEpisode ? 'Este era el último episodio' : 'Fin',
        text: related.length ? '' : canNext ? [nextEpisode?.code, nextEpisode?.title].filter(Boolean).join(' · ') : titleEl.textContent,
        actions: [
          canNext && { label: 'Siguiente episodio', primary: true, iconName: 'skipNext', onclick: () => goNext() },
          { label: 'Ver de nuevo', primary: !canNext, iconName: 'restart', onclick: () => replay() },
          { label: 'Volver', onclick: () => leave() }
        ],
        extra: related.length ? h('div', { class: 'aup-end-related' }, h('h4', { text: 'Para seguir viendo' }), h('div', { class: 'aup-end-row' }, related.map(relatedCard))) : null
      });
    }

    function relatedCard(item) {
      const src = artwork(item.poster, 'w300');
      return h('button', { class: 'aup-end-card', type: 'button', onclick: () => onPlayRelated?.(item.media) },
        h('span', { class: 'aup-end-art' }, src ? h('img', { src, alt: '', loading: 'lazy' }) : h('span', { text: item.title })),
        h('span', { class: 'aup-end-title', text: item.title }));
    }

    function replay() {
      hideMessage();
      ended = false;
      nextCancelled = false;
      if (adapter?.needsReload?.()) return void bootEngine(currentEngine, 0);
      commitSeek(0);
      void adapter?.play?.();
      awakeHud();
    }

    // --- Ayuda del teclado ---
    const SHORTCUTS = [
      ['Reproducir o pausar', 'Espacio'],
      ['Retroceder o avanzar 10 s', '←  →'],
      ['Volumen', '↑  ↓'],
      ['Silenciar', 'M'],
      ['Pantalla completa', 'F'],
      ['Subtítulos', 'C'],
      ['Audio y subtítulos', 'A'],
      ...(getEpisodes ? [['Lista de episodios', 'E'], ['Episodio siguiente o anterior', 'Mayús + N, P'], ['Saltar intro', 'I']] : []),
      ['Velocidad', '<  >'],
      ['Formato de imagen', 'Z'],
      ['Ir a un punto del video', '0 – 9'],
      ['Ver esta ayuda', '?']
    ];
    const helpPanel = h('div', { class: 'aup-help', hidden: true, role: 'dialog', 'aria-label': 'Atajos de teclado' },
      h('div', { class: 'aup-panel-head' }, h('h3', { text: 'Atajos de teclado' }), button('close', 'Cerrar la ayuda', () => toggleHelp(false))),
      h('dl', {}, SHORTCUTS.map(([what, keys]) => [h('dt', { text: what }), h('dd', {}, h('kbd', { text: keys }))])));

    function toggleHelp(show = helpPanel.hidden) {
      helpPanel.hidden = !show;
      if (show) {
        closePanel({ restoreFocus: false });
        helpPanel.querySelector('button').focus({ preventScroll: true });
      } else stage.focus({ preventScroll: true });
      awakeHud();
    }

    // --- Panel: una sola pieza para episodios, pistas, velocidad y ajustes ---
    const panelTitle = h('h3', { id: 'aup-panel-title' });
    const panelBack = button('left', 'Volver', () => openPanel(VIEWS[panelView]?.parent), 'aup-panel-back');
    const panelHead = h('div', { class: 'aup-panel-head' }, panelBack, panelTitle, button('close', 'Cerrar', () => closePanel(), 'aup-panel-close'));
    const panelBody = h('div', { class: 'aup-panel-body' });
    const panel = h('section', { class: 'aup-panel', role: 'dialog', 'aria-labelledby': 'aup-panel-title', hidden: true }, panelHead, panelBody);
    const panelScrim = h('div', { class: 'aup-panel-scrim', hidden: true, onclick: () => closePanel() });
    let panelView = '';
    // Botón al que vuelve el foco al cerrar: solo si se abrió con el teclado o el mando.
    let panelOpener = null;

    const VIEWS = {
      episodes: { title: 'Episodios', render: renderEpisodes },
      related: { title: 'Relacionadas', render: renderRelated },
      tracks: { title: 'Audio y subtítulos', render: renderTracks },
      substyle: { title: 'Aspecto de los subtítulos', render: renderSubStyle, parent: 'tracks' },
      speed: { title: 'Velocidad', render: renderSpeed },
      settings: { title: 'Ajustes', render: renderSettings },
      aspect: { title: 'Formato de imagen', render: renderAspect, parent: 'settings' },
      sleep: { title: 'Apagado automático', render: renderSleep, parent: 'settings' },
      engine: { title: 'Reproductor', render: renderEngine, parent: 'settings' }
    };

    function openPanel(id, opener = null) {
      if (!VIEWS[id] || isLocked) return;
      if (panel.hidden) panelOpener = opener?.matches(':focus-visible') ? opener : null;
      panelView = id;
      panel.dataset.view = id;
      panel.hidden = false;
      panelScrim.hidden = false;
      helpPanel.hidden = true;
      stage.classList.add('has-panel');
      renderPanel();
      panelBody.scrollTop = 0;
      const target = panelBody.querySelector('[aria-checked="true"], [aria-current="true"]') || panelBody.querySelector('button, input, select');
      target?.scrollIntoView({ block: 'center' });
      (target || panel.querySelector('button'))?.focus({ preventScroll: true });
      awakeHud();
      applyAspectToMedia();
    }

    function renderPanel() {
      const view = VIEWS[panelView];
      if (!view) return;
      panelTitle.textContent = view.title;
      panelBack.hidden = !view.parent;
      const focusKey = panelBody.contains(document.activeElement) ? document.activeElement.dataset.key : '';
      const scroll = panelBody.scrollTop;
      panelBody.replaceChildren(...[view.render()].flat(3).filter(Boolean));
      panelBody.scrollTop = scroll;
      if (focusKey) [...panelBody.querySelectorAll('[data-key]')].find((n) => n.dataset.key === focusKey)?.focus({ preventScroll: true });
    }

    function closePanel({ restoreFocus = true } = {}) {
      if (panel.hidden) return;
      panel.hidden = true;
      panelScrim.hidden = true;
      stage.classList.remove('has-panel');
      panelView = '';
      if (restoreFocus) (panelOpener || stage).focus({ preventScroll: true });
      panelOpener = null;
      awakeHud();
      applyAspectToMedia();
    }

    const togglePanel = (id, opener) => (panelView === id ? closePanel() : openPanel(id, opener));

    // Piezas del panel
    const group = (title, ...children) => h('div', { class: 'aup-group' }, title && h('h4', { text: title }), ...children);
    const optionList = (label, rows) => h('div', { class: 'aup-options', role: 'radiogroup', 'aria-label': label }, rows);
    const option = ({ key, label, note, selected, onPick }) =>
      h('button', { class: 'aup-option', type: 'button', role: 'radio', 'aria-checked': String(Boolean(selected)), dataset: { key }, onclick: onPick },
        h('span', { class: 'aup-option-check', html: selected ? icon('check') : '' }),
        h('span', { class: 'aup-option-text' }, h('span', { text: label }), note && h('small', { text: note })));
    const linkRow = ({ key, iconName, label, value, onOpen, chevron = true }) =>
      h('button', { class: 'aup-row', type: 'button', dataset: { key }, onclick: onOpen },
        h('span', { class: 'aup-row-icon', html: icon(iconName) }),
        h('span', { class: 'aup-row-label', text: label }),
        value && h('span', { class: 'aup-row-value', text: value }),
        chevron && h('span', { class: 'aup-row-chevron', html: icon('right') }));
    const switchRow = ({ key, iconName, label, checked, onChange }) => {
      const node = h('button', { class: 'aup-row', type: 'button', role: 'switch', 'aria-checked': String(checked), dataset: { key } },
        h('span', { class: 'aup-row-icon', html: icon(iconName) }),
        h('span', { class: 'aup-row-label', text: label }),
        h('span', { class: 'aup-switch', 'aria-hidden': 'true' }));
      node.addEventListener('click', () => {
        const next = node.getAttribute('aria-checked') !== 'true';
        node.setAttribute('aria-checked', String(next));
        onChange(next);
      });
      return node;
    };
    const rangeRow = ({ key, iconName, label, min, max, step, value, format, onInput }) => {
      const output = h('output', { class: 'aup-row-value', text: format(value) });
      const input = h('input', { class: 'aup-range', type: 'range', min, max, step, value, 'aria-label': label, dataset: { key } });
      const fill = () => input.style.setProperty('--val', `${((input.value - min) / (max - min)) * 100}%`);
      input.addEventListener('input', () => { fill(); onInput(Number(input.value)); output.textContent = format(Number(input.value)); });
      fill();
      return h('div', { class: 'aup-range-row' },
        h('div', { class: 'aup-row aup-row--static' }, h('span', { class: 'aup-row-icon', html: icon(iconName) }), h('span', { class: 'aup-row-label', text: label }), output),
        input);
    };
    const segmented = (label, items, current, onPick) =>
      h('div', { class: 'aup-segmented', role: 'radiogroup', 'aria-label': label }, items.map((item) =>
        h('button', { type: 'button', role: 'radio', 'aria-checked': String(item.id === current), dataset: { key: label + item.id }, text: item.label, onclick: () => { onPick(item.id); renderPanel(); } })));

    // Vista: episodios de la serie, con la temporada elegida arriba
    let shownSeason = '';
    function renderEpisodes() {
      const data = getEpisodes?.();
      if (!data?.seasons?.length) return h('p', { class: 'aup-note', text: 'No hay más episodios de esta serie' });
      const seasons = data.seasons;
      const season = seasons.find((s) => s.key === shownSeason) || seasons.find((s) => s.items.some((i) => i.current)) || seasons[0];
      const picker = seasons.length > 1
        ? h('div', { class: 'aup-seasons', role: 'radiogroup', 'aria-label': 'Temporada' }, seasons.map((s) =>
            h('button', { type: 'button', role: 'radio', 'aria-checked': String(s === season), dataset: { key: 'temporada-' + s.key }, text: s.label, onclick: () => { shownSeason = s.key; renderPanel(); panelBody.scrollTop = 0; } })))
        : null;
      return [picker, h('div', { class: 'aup-episodes' }, season.items.map((item) => {
        const src = artwork(item.still, 'w300');
        return h('button', {
          class: 'aup-episode' + (item.current ? ' is-current' : ''), type: 'button', dataset: { key: 'episodio-' + item.id },
          'aria-current': item.current ? 'true' : null,
          onclick: () => (item.current ? closePanel() : onPlayEpisode?.(item.media))
        },
          h('span', { class: 'aup-episode-art' },
            src ? h('img', { src, alt: '', loading: 'lazy', decoding: 'async' }) : h('span', { class: 'aup-episode-number', text: String(item.number || '') }),
            item.progress > 0 && !item.watched && h('span', { class: 'aup-line' }, h('span', { style: `width:${Math.round(item.progress * 100)}%` }))),
          h('span', { class: 'aup-episode-text' },
            h('span', { class: 'aup-episode-title', text: item.title }),
            h('small', { text: item.current ? 'Viendo ahora' : item.note || '' })),
          item.watched && !item.current && h('span', { class: 'aup-episode-seen', html: icon('check'), role: 'img', 'aria-label': 'Visto' }));
      }))];
    }

    function renderRelated() {
      const items = getRelated?.() || [];
      if (!items.length) return h('p', { class: 'aup-note', text: 'No hay otros títulos parecidos en el catálogo' });
      const row = (item) => {
        const src = artwork(item.poster, 'w185');
        return h('button', { class: 'aup-episode aup-episode--poster', type: 'button', dataset: { key: 'titulo-' + item.media.fileId }, onclick: () => onPlayRelated?.(item.media) },
          h('span', { class: 'aup-episode-art' }, src && h('img', { src, alt: '', loading: 'lazy', decoding: 'async' })),
          h('span', { class: 'aup-episode-text' }, h('span', { class: 'aup-episode-title', text: item.title }), item.note && h('small', { text: item.note })));
      };
      const parts = items.filter((item) => item.part);
      const similar = items.filter((item) => !item.part);
      return [
        parts.length > 0 && group('Otras partes', h('div', { class: 'aup-episodes' }, parts.map(row))),
        similar.length > 0 && group(parts.length ? 'Parecidas' : '', h('div', { class: 'aup-episodes' }, similar.map(row)))
      ];
    }

    // Vista: audio y subtítulos
    const fileInput = h('input', { type: 'file', accept: '.srt,.vtt,.ass,.ssa,.sub', hidden: true, onchange: () => void loadSubtitleFile(fileInput.files?.[0]) });
    let trackNote = '';
    function renderTracks() {
      const audio = adapter?.getAudioTracks?.() || [];
      const subs = adapter?.getSubtitleTracks?.() || [];
      const activeAudio = adapter?.getActiveAudioTrackId?.();
      const activeSub = currentSubtitle();
      const subRows = [
        option({ key: 'sub-off', label: 'Desactivados', selected: activeSub === 'off', onPick: () => void selectSubtitle('off') }),
        ...subs.map((track, i) => {
          const id = String(track.id ?? i);
          return option({ key: 'sub-' + id, ...core.describeTrack(track, i, 'subtitle'), selected: activeSub === id, onPick: () => void selectSubtitle(id) });
        }),
        fileCues.length > 0 && option({ key: 'sub-file', label: fileName, note: 'Tu archivo', selected: activeSub === 'file', onPick: () => void selectSubtitle('file') })
      ];
      return [
        audio.length > 0 && group('Audio', optionList('Audio', audio.map((track, i) => {
          const id = String(track.id ?? i);
          return option({ key: 'audio-' + id, ...core.describeTrack(track, i, 'audio'), selected: activeAudio != null ? String(activeAudio) === id : i === 0, onPick: () => selectAudio(id, track, i) });
        }))),
        group('Subtítulos',
          subs.length || fileCues.length ? optionList('Subtítulos', subRows) : h('p', { class: 'aup-note', text: 'Este video no trae subtítulos' }),
          trackNote && h('p', { class: 'aup-note aup-note--warn', text: trackNote })),
        h('div', { class: 'aup-group' },
          linkRow({ key: 'cargar', iconName: 'upload', label: 'Abrir un archivo de subtítulos', chevron: false, onOpen: () => fileInput.click() }),
          linkRow({ key: 'aspecto', iconName: 'captions', label: 'Aspecto y sincronización', value: subOffset ? core.formatOffset(subOffset) : '', onOpen: () => openPanel('substyle') }))
      ];
    }

    function renderSubStyle() {
      const spec = subtitleSpec();
      const sample = h('span', { class: 'aup-sub-sample', text: 'Así se leerán los subtítulos' });
      Object.assign(sample.style, { fontSize: `${spec.previewPx + 2}px`, color: spec.color, background: spec.bgCss, textShadow: spec.textShadow });
      const step = (seconds, label) => h('button', { type: 'button', dataset: { key: 'desfase' + seconds }, 'aria-label': label, text: `${seconds > 0 ? '+' : '−'}${String(Math.abs(seconds)).replace('.', ',')}`, onclick: () => { setSubOffset(subOffset + seconds); renderPanel(); } });
      return [
        h('div', { class: 'aup-sub-preview', dataset: { pos: spec.positionId } }, sample),
        group('Tamaño', segmented('Tamaño', core.SUBTITLE_SIZES, prefs.subSize || 'md', (id) => setSubtitlePref('subSize', id))),
        group('Estilo', segmented('Estilo', core.SUBTITLE_THEMES, prefs.subTheme || 'shadow', (id) => setSubtitlePref('subTheme', id))),
        group('Posición', segmented('Posición', core.SUBTITLE_POSITIONS, prefs.subPos || 'bottom', (id) => setSubtitlePref('subPos', id))),
        group('Sincronización',
          h('div', { class: 'aup-stepper' },
            step(-0.5, 'Adelantar medio segundo'), step(-0.25, 'Adelantar un cuarto de segundo'),
            h('button', { type: 'button', class: 'aup-stepper-value', dataset: { key: 'desfase0' }, 'aria-label': `${core.formatOffset(subOffset)}. Pulsa para quitar el ajuste`, text: core.formatOffset(subOffset), onclick: () => { setSubOffset(0); renderPanel(); } }),
            step(0.25, 'Retrasar un cuarto de segundo'), step(0.5, 'Retrasar medio segundo')),
          h('p', { class: 'aup-note', text: 'Si el texto sale tarde, usa los botones de menos' }))
      ];
    }

    function renderSpeed() {
      return optionList('Velocidad', core.SPEED_OPTIONS.map((rate) =>
        option({ key: 'x' + rate, label: core.formatRate(rate), selected: rate === (Number(prefs.speed) || 1), onPick: () => { setSpeed(rate); closePanel(); } })));
    }

    function renderSettings() {
      const aspect = core.ASPECT_MODES.find((m) => m.id === prefs.aspect) || core.ASPECT_MODES[0];
      return [
        group('',
          linkRow({ key: 'formato', iconName: 'aspect', label: 'Formato de imagen', value: aspect.shortLabel, onOpen: () => openPanel('aspect') }),
          rangeRow({ key: 'brillo', iconName: 'sun', label: 'Brillo', min: 40, max: 150, step: 5, value: prefs.brightness || 100, format: (v) => `${v} %`, onInput: setBrightness }),
          rangeRow({ key: 'sonido', iconName: 'volume', label: 'Sonido más fuerte', min: 100, max: 200, step: 10, value: prefs.audioBoost || 100, format: (v) => (v > 100 ? `${v} %` : 'No'), onInput: setAudioBoost })),
        group('',
          linkRow({ key: 'apagado', iconName: 'timer', label: 'Apagado automático', value: sleepLabel(), onOpen: () => openPanel('sleep') }),
          isEpisode && switchRow({ key: 'autonext', iconName: 'skipNext', label: 'Seguir con el próximo episodio', checked: autoNextEnabled(), onChange: (on) => { setAutoNext(on); if (!on) stopNextCountdown(); } })),
        group('',
          linkRow({ key: 'recargar', iconName: 'refresh', label: 'Volver a cargar el video', chevron: false, onOpen: () => { closePanel(); void recoverPlayback({ manual: true }); } }),
          linkRow({ key: 'reproductor', iconName: 'film', label: 'Reproductor', value: core.ENGINE_LABELS[prefs.preferredEngine] || core.ENGINE_LABELS.auto, onOpen: () => openPanel('engine') }),
          !touchUI && linkRow({ key: 'atajos', iconName: 'keyboard', label: 'Atajos de teclado', chevron: false, onOpen: () => toggleHelp(true) }))
      ];
    }

    function renderAspect() {
      return optionList('Formato de imagen', core.ASPECT_MODES.map((mode) =>
        option({ key: mode.id, label: mode.label, selected: mode.id === (prefs.aspect || 'contain'), onPick: () => { setAspect(mode.id, { silent: true }); renderPanel(); } })));
    }

    function renderSleep() {
      return optionList('Apagado automático', core.SLEEP_OPTIONS.map((o) =>
        option({ key: 'min' + o.value, label: o.label, selected: o.value === sleepMinutes, onPick: () => { setSleepTimer(o.value); closePanel(); } })));
    }

    function renderEngine() {
      const resolution = adapter?.getResolution?.();
      return [
        optionList('Reproductor', Object.entries(core.ENGINE_LABELS).map(([id, label]) =>
          option({ key: id, label, note: core.ENGINE_NOTES[id], selected: id === (prefs.preferredEngine || 'auto'), onPick: () => void switchEngine(id) }))),
        h('p', { class: 'aup-note', text: `En uso: ${core.ENGINE_LABELS[currentEngine]}${resolution ? ` · ${resolution}` : ''}. Si un video se ve mal o no tiene sonido, prueba otro: seguirá en el mismo punto.` })
      ];
    }

    // --- Montaje ---
    const shade = h('div', { class: 'aup-shade', 'aria-hidden': 'true' });
    stage.prepend(mediaLayer);
    poster.after(gestureSurface, subLayer, shade);
    stage.append(center, bump, osd, resumeToast, introBtn, nextCard, bottombar, unlockBtn, panelScrim, panel, helpPanel, fileInput);
    stage.append(message);
    container.replaceChildren(stage);
    dialog?.setAttribute('aria-label', 'Reproductor: ' + titleEl.textContent);
    stage.focus({ preventScroll: true });

    // --- Utilidades de interfaz ---
    function setHintText(text) {
      if (!hint) return;
      const value = String(text || '').trim();
      hint.textContent = value;
      if (hint.classList?.contains('hint')) hint.hidden = !value;
    }

    // El arranque dice qué pasa; si tarda de más, ofrece volver a cargar en lugar de dejar girando la rueda.
    function showLoader(title = 'Cargando…') {
      if (disposed || !message.hidden) return;
      loaderText.textContent = title;
      if (!loader.hidden) return;
      loaderActions.hidden = true;
      loader.hidden = false;
      stage.classList.add('is-loading');
      clearTimeout(slowTimer);
      slowTimer = setTimeout(() => {
        if (disposed || loader.hidden) return;
        loaderText.textContent = navigator.onLine === false ? 'Sin conexión a internet' : 'Está tardando más de lo normal';
        loaderActions.replaceChildren(h('button', { type: 'button', class: 'aup-outline', html: icon('refresh'), onclick: () => void recoverPlayback({ manual: true }) }, h('span', { text: 'Volver a cargar' })));
        loaderActions.hidden = false;
        setHudVisible(true);
      }, SLOW_MS);
    }

    function hideLoader() {
      clearTimeout(slowTimer);
      loader.hidden = true;
      loaderActions.hidden = true;
      stage.classList.remove('is-loading');
    }

    function showOsd(text, { side = 'top', progress = null, durationMs = 900, iconName = '' } = {}) {
      osdLabel.textContent = text;
      osdIcon.innerHTML = iconName ? icon(iconName) : '';
      osdIcon.hidden = !iconName;
      osd.dataset.side = side;
      osdMeter.hidden = !Number.isFinite(progress);
      if (Number.isFinite(progress)) osdFill.style.transform = `scaleX(${Math.max(0, Math.min(100, progress)) / 100})`;
      osd.hidden = false;
      clearTimeout(osdTimer);
      osdTimer = setTimeout(() => { osd.hidden = true; }, durationMs);
    }

    function flash(name) {
      bump.innerHTML = icon(name);
      bump.hidden = true;
      void bump.offsetWidth;
      bump.hidden = false;
    }
    on(bump, 'animationend', () => { bump.hidden = true; });

    let lastControl = null;
    function setHudVisible(visible) {
      hudVisible = Boolean(visible);
      const focused = document.activeElement;
      if (!hudVisible && focused !== stage && [topbar, center, bottombar].some((zone) => zone.contains(focused))) {
        lastControl = focused;
        stage.focus({ preventScroll: true });
      }
      stage.classList.toggle('aup-hud-hidden', !hudVisible);
    }

    // Los controles se quedan a la vista en pausa, con un panel abierto, con el ratón encima o al navegar con el teclado.
    let hoveringBars = false;
    function canHideHud() {
      if (!panel.hidden || !helpPanel.hidden || !message.hidden || isScrubbing || hoveringBars || awaitingTap || ended) return false;
      if (!adapter?.isPlaying?.()) return false;
      const focused = document.activeElement;
      if (!isTV && focused && focused !== stage && (topbar.contains(focused) || bottombar.contains(focused)) && focused.matches(':focus-visible')) return false;
      return true;
    }

    function awakeHud() {
      if (disposed || isLocked) return;
      setHudVisible(true);
      armHud();
    }

    function armHud(ms = isTV ? HUD_TV_MS : HUD_MS) {
      clearTimeout(hudTimer);
      hudTimer = setTimeout(() => {
        if (disposed || isLocked) return;
        if (canHideHud()) setHudVisible(false);
        else armHud(1000);
      }, ms);
    }

    for (const bar of [topbar, bottombar]) {
      on(bar, 'pointerenter', (e) => { if (e.pointerType === 'mouse') hoveringBars = true; });
      on(bar, 'pointerleave', () => { hoveringBars = false; });
      on(bar, 'focusin', () => awakeHud());
    }

    function setLocked(locked) {
      isLocked = Boolean(locked);
      clearTimeout(unlockTimer);
      stage.classList.toggle('aup-locked', isLocked);
      if (isLocked) {
        closePanel({ restoreFocus: false });
        setHudVisible(false);
        showUnlock();
      } else {
        unlockBtn.hidden = true;
        awakeHud();
      }
    }

    function showUnlock() {
      unlockBtn.hidden = false;
      clearTimeout(unlockTimer);
      unlockTimer = setTimeout(() => { unlockBtn.hidden = true; }, 2600);
    }

    function leave() {
      if (typeof onClose === 'function') onClose();
      else if (dialog?.open) dialog.close();
      else void stop();
    }

    // --- Imagen: formato, tamaño y brillo ---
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
        return {
          w: Number(node.videoWidth || info?.width || info?.codedWidth || meta?.videoTrack?.width || innerVideo?.videoWidth || 0),
          h: Number(node.videoHeight || info?.height || info?.codedHeight || meta?.videoTrack?.height || innerVideo?.videoHeight || 0)
        };
      }
      return adapter?.getVideoSize?.() || { w: 0, h: 0 };
    }

    function applyAspectToMedia() {
      const node = mediaLayer.firstElementChild;
      if (!node || disposed) return;
      // clientWidth no cuenta el zoom de «tamaño de letra» de la página, igual que las medidas de CSS.
      const boxW = mediaLayer.clientWidth || stage.clientWidth || 16;
      const boxH = mediaLayer.clientHeight || stage.clientHeight || 9;
      const { w: mediaW, h: mediaH } = getIntrinsicMediaSize(node);
      const mode = prefs.aspect || 'contain';
      const style = core.computeAspectStyle(mode, boxW, boxH, mediaW, mediaH);
      // En vertical la imagen queda en medio: los subtítulos se apoyan en su borde y no al pie de la pantalla.
      stage.style.setProperty('--aup-letterbox', `${boxH > boxW ? core.computeLetterbox(mode, boxW, boxH, mediaW, mediaH) : 0}px`);

      node.style.maxWidth = 'none';
      node.style.maxHeight = 'none';
      node.style.transformOrigin = 'center center';

      if (node.tagName === 'VIDEO') {
        node.style.width = style.width;
        node.style.height = style.height;
        node.style.objectFit = style.objectFit;
        node.style.transform = style.scale !== 1 ? `scale(${style.scale})` : '';
        return;
      }
      node.style.width = '100%';
      node.style.height = '100%';
      const sx = Number(style.scaleX) || 1;
      const sy = Number(style.scaleY) || 1;
      const scaled = sx !== 1 || sy !== 1;
      if (node.tagName !== 'MOVI-PLAYER') {
        node.style.transform = scaled ? `scale(${sx}, ${sy})` : '';
        return;
      }
      // Se escala solo la imagen dentro de <movi-player>; así sus subtítulos nunca se recortan ni se deforman.
      node.style.transform = '';
      if (!node.shadowRoot) return;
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
          transform: ${scaled ? `scale(${sx}, ${sy})` : 'none'} !important;
          transform-origin: center center !important;
          transition: transform 0.2s ease !important;
        }
      `;
    }

    // Medidas que usa el CSS: ancho para la letra de los subtítulos, alto de la barra para que no los tape y tipo de pantalla.
    function measure() {
      const width = stage.clientWidth || 800;
      const height = stage.clientHeight || 450;
      stage.style.setProperty('--aup-cw', `${width / 100}px`);
      stage.style.setProperty('--aup-bar-h', `${bottombar.offsetHeight || 0}px`);
      stage.classList.toggle('is-narrow', width < 640);
      stage.classList.toggle('is-compact', width < 960);
      stage.classList.toggle('is-short', height < 480);
      stage.classList.toggle('is-tall', height > width);
      adapter?.resize?.();
      applyAspectToMedia();
    }
    measure();
    if (typeof ResizeObserver === 'function') {
      const observer = new ResizeObserver(measure);
      observer.observe(stage);
      observer.observe(bottombar);
      cleanups.push(() => observer.disconnect());
    }
    on(window, 'resize', measure);
    on(window, 'orientationchange', () => setTimeout(measure, 120));

    function setAspect(mode, { silent = false } = {}) {
      prefs.aspect = mode;
      savePrefs(prefs);
      stage.dataset.aspect = mode;
      applyAspectToMedia();
      if (!silent) showOsd(core.ASPECT_MODES.find((m) => m.id === mode)?.label || mode, { iconName: 'aspect' });
    }

    function cycleAspect() {
      const index = core.ASPECT_MODES.findIndex((m) => m.id === prefs.aspect);
      setAspect(core.ASPECT_MODES[(index + 1) % core.ASPECT_MODES.length].id);
    }

    function setBrightness(value) {
      const clamped = Math.max(40, Math.min(150, Math.round(Number(value) || 100)));
      prefs.brightness = clamped;
      savePrefs(prefs);
      paintBrightness();
    }

    // El filtro solo se pone si hace falta: con él, el móvil gasta más batería.
    function paintBrightness() {
      const value = prefs.brightness || 100;
      if (value === 100) mediaLayer.style.removeProperty('filter');
      else mediaLayer.style.filter = `brightness(${value}%)`;
    }

    // --- Sonido y velocidad ---
    function setAudioBoost(percent) {
      const clamped = Math.max(100, Math.min(200, Math.round(Number(percent) || 100)));
      prefs.audioBoost = clamped;
      savePrefs(prefs);
      adapter?.setAudioBoost?.(clamped);
    }

    function paintVolume() {
      const volume = adapter?.getVolume?.() ?? prefs.volume ?? 1;
      paint('volume', Math.round(volume * 100), (percent) => {
        volSlider.value = String(percent / 100);
        volSlider.style.setProperty('--val', `${percent}%`);
        muteBtn.innerHTML = icon(percent === 0 ? 'volumeOff' : percent < 50 ? 'volumeLow' : 'volume');
        muteBtn.setAttribute('aria-label', percent === 0 ? 'Activar el sonido' : 'Silenciar');
        if (!touchUI) muteBtn.title = percent === 0 ? 'Activar el sonido (M)' : 'Silenciar (M)';
      });
    }

    function changeVolume(value) {
      const next = Math.max(0, Math.min(1, value));
      adapter?.setVolume?.(next);
      paintVolume();
      showOsd(`${Math.round(next * 100)} %`, { iconName: next === 0 ? 'volumeOff' : 'volume', progress: next * 100 });
    }

    function setSpeed(rate, { silent = false } = {}) {
      const valid = Number(rate) || 1;
      prefs.speed = valid;
      savePrefs(prefs);
      adapter?.setPlaybackRate?.(valid);
      paintSpeed();
      if (!silent) showOsd(valid === 1 ? 'Velocidad normal' : `Velocidad ${core.formatRate(valid)}`, { iconName: 'speed' });
    }

    function paintSpeed() {
      const rate = Number(prefs.speed) || 1;
      speedBadge.textContent = core.formatRate(rate);
      speedBadge.hidden = rate === 1;
      speedBtn.classList.toggle('has-badge', rate !== 1);
      speedBtn.setAttribute('aria-label', rate === 1 ? 'Velocidad' : `Velocidad: ${core.formatRate(rate)}`);
    }
    paintSpeed();

    function stepSpeed(direction) {
      const index = core.SPEED_OPTIONS.indexOf(Number(prefs.speed) || 1);
      const next = core.SPEED_OPTIONS[Math.max(0, Math.min(core.SPEED_OPTIONS.length - 1, (index < 0 ? 2 : index) + direction))];
      setSpeed(next);
      if (panelView === 'speed') renderPanel();
    }

    // --- Subtítulos ---
    const subtitleSpec = () => core.computeSubtitleStyleSpec(prefs.subSize || 'md', prefs.subTheme || 'shadow', prefs.subPos || 'bottom');

    // 'off', 'file' (el archivo que abrió la persona) o el id de una pista del video.
    function currentSubtitle() {
      if (!subEnabled) return 'off';
      if (usingFile && fileCues.length) return 'file';
      const active = adapter?.getActiveSubtitleTrackId?.();
      return active == null ? 'off' : String(active);
    }

    function applySubtitleAppearance() {
      const spec = subtitleSpec();
      stage.dataset.subSize = spec.sizeId;
      stage.dataset.subTheme = spec.themeId;
      stage.dataset.subPos = spec.positionId;
      adapter?.applySubtitleStyle?.(spec, { hidden: !subEnabled || (usingFile && fileCues.length > 0) });
    }

    function setSubtitlePref(name, value) {
      prefs[name] = value;
      savePrefs(prefs);
      applySubtitleAppearance();
    }

    function setSubOffset(seconds) {
      subOffset = Math.max(-10, Math.min(10, Math.round(seconds * 100) / 100));
      adapter?.setSubtitleDelay?.(subOffset);
    }

    function rememberSubtitles(enabled) {
      subEnabled = enabled;
      prefs.subEnabled = enabled;
      savePrefs(prefs);
    }

    async function selectSubtitle(choice, { announce = false } = {}) {
      const seq = ++subSwitchSeq;
      const embedded = adapter?.getActiveSubtitleTrackId?.();
      trackNote = '';
      if (embedded != null) lastEmbeddedSubId = embedded;
      if (choice === 'off' || choice === 'file') {
        usingFile = choice === 'file';
        rememberSubtitles(choice === 'file');
        if (embedded != null) await Promise.resolve(adapter?.selectSubtitleTrack?.(null));
      } else {
        usingFile = false;
        rememberSubtitles(true);
        lastEmbeddedSubId = choice;
        const result = await Promise.resolve(adapter?.selectSubtitleTrack?.(choice));
        if (disposed || seq !== subSwitchSeq) return;
        if (result && result.ok === false) {
          trackNote = core.isImageSubtitle(result.track)
            ? 'Estos subtítulos son imágenes y no se pudieron mostrar. Prueba con el reproductor Compatible o abre un archivo .srt.'
            : 'No se pudieron mostrar estos subtítulos. Prueba con otros o abre un archivo .srt.';
        }
      }
      if (disposed || seq !== subSwitchSeq) return;
      if (!usingFile) paintCue('');
      applySubtitleAppearance();
      refreshEmbeddedTracks({ force: true });
      if (announce) showOsd(choice === 'off' ? 'Subtítulos desactivados' : 'Subtítulos activados', { iconName: 'captions' });
    }

    // Tecla C: enciende los últimos usados, los de español o los primeros que haya.
    function toggleSubtitles() {
      if (currentSubtitle() !== 'off') return void selectSubtitle('off', { announce: true });
      if (fileCues.length) return void selectSubtitle('file', { announce: true });
      const tracks = adapter?.getSubtitleTracks?.() || [];
      const wanted = tracks.find((t) => String(t.id) === String(lastEmbeddedSubId))
        || tracks.find((t) => /^(es|spa)/i.test(String(t.language || '')) || /espa|latino/i.test(String(t.label || t.title || '')))
        || tracks[0];
      if (wanted) return void selectSubtitle(String(wanted.id), { announce: true });
      openPanel('tracks', tracksBtn);
    }

    async function loadSubtitleFile(file) {
      if (!file) return;
      try {
        const cues = core.parseSubtitles(core.decodeSubtitleBuffer(await file.arrayBuffer()), file.name);
        if (!cues.length) throw new Error('Ese archivo no tiene subtítulos que se puedan leer.');
        fileCues = cues;
        fileName = file.name;
        await selectSubtitle('file');
        showOsd('Subtítulos cargados', { iconName: 'captions' });
      } catch (err) {
        trackNote = err?.message || 'No se pudo leer el archivo de subtítulos.';
        if (panelView === 'tracks') renderPanel();
      } finally {
        fileInput.value = '';
      }
    }

    function paintCue(text) {
      paint('cue', text, (value) => {
        subLayer.hidden = !value;
        subLayer.replaceChildren(...value.split('\n').filter(Boolean).map((line) => h('span', { class: 'aup-sub-line', text: line })));
      });
    }

    function selectAudio(id, track, index) {
      adapter?.selectAudioTrack?.(id);
      showOsd(core.describeTrack(track, index, 'audio').label, { iconName: 'volume', durationMs: 1200 });
      setTimeout(() => refreshEmbeddedTracks({ force: true }), 120);
    }

    // Los motores avisan cuando conocen las pistas; el panel solo se rehace si de verdad cambió algo.
    let tracksSignature = '';
    function refreshEmbeddedTracks({ force = false } = {}) {
      const signature = JSON.stringify([
        (adapter?.getAudioTracks?.() || []).map((t) => [t.id, t.label, t.language]),
        (adapter?.getSubtitleTracks?.() || []).map((t) => [t.id, t.label, t.language]),
        String(adapter?.getActiveAudioTrackId?.()), currentSubtitle(), fileName
      ]);
      if (!force && signature === tracksSignature) return;
      tracksSignature = signature;
      tracksBtn.classList.toggle('is-on', currentSubtitle() !== 'off');
      if (panelView === 'tracks') renderPanel();
    }

    // --- Apagado automático ---
    function sleepLabel() {
      if (sleepAtEnd) return 'Al terminar';
      if (!sleepUntil) return 'No';
      return `Quedan ${Math.max(1, Math.ceil((sleepUntil - Date.now()) / 60000))} min`;
    }

    function setSleepTimer(minutes, { silent = false } = {}) {
      clearTimeout(sleepTimer);
      sleepMinutes = Number(minutes) || 0;
      sleepAtEnd = sleepMinutes === -1;
      sleepUntil = sleepMinutes > 0 ? Date.now() + sleepMinutes * 60000 : 0;
      if (sleepMinutes > 0) {
        sleepTimer = setTimeout(() => {
          if (disposed) return;
          sleepMinutes = 0;
          sleepUntil = 0;
          adapter?.pause?.();
          setHudVisible(true);
          showOsd('Video en pausa por el apagado automático', { iconName: 'timer', durationMs: 4000 });
        }, sleepMinutes * 60000);
      }
      if (silent) return;
      showOsd(sleepMinutes > 0 ? `Se pausará en ${sleepMinutes} min` : sleepAtEnd ? 'Se detendrá al terminar' : 'Apagado automático desactivado', { iconName: 'timer', durationMs: 1400 });
    }

    // --- Pantalla encendida mientras se reproduce ---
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

    // --- Controles del sistema (pantalla de bloqueo, audífonos, teclado multimedia) ---
    const MEDIA_ACTIONS = ['play', 'pause', 'stop', 'seekbackward', 'seekforward', 'seekto', 'nexttrack', 'previoustrack'];
    // Botones de los auriculares y de la pantalla de bloqueo. Movi pone los suyos al cargar, así que se repite después.
    function setupMediaSession() {
      if (!('mediaSession' in navigator)) return;
      const names = describeMedia(media, heading);
      const image = artwork(media.poster, 'w500');
      const set = (action, handler) => { try { navigator.mediaSession.setActionHandler(action, handler); } catch {} };
      try {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: names.title,
          artist: isEpisode ? names.meta : 'ANTOO',
          artwork: image ? [{ src: image, sizes: '500x750', type: 'image/jpeg' }] : []
        });
      } catch {}
      set('play', () => adapter?.play?.());
      set('pause', () => adapter?.pause?.());
      set('stop', () => adapter?.pause?.());
      set('seekbackward', (d) => seekBy(-(d?.seekOffset || 10)));
      set('seekforward', (d) => seekBy(d?.seekOffset || 10));
      set('seekto', (d) => { if (Number.isFinite(d?.seekTime)) commitSeek(d.seekTime); });
      if (onNextEpisode) set('nexttrack', () => goNext());
      if (onPreviousEpisode) set('previoustrack', () => void onPreviousEpisode());
    }

    function clearMediaSession() {
      if (!('mediaSession' in navigator)) return;
      for (const action of MEDIA_ACTIONS) {
        try { navigator.mediaSession.setActionHandler(action, null); } catch {}
      }
      try { navigator.mediaSession.playbackState = 'none'; } catch {}
    }

    function syncMediaSession(cur, dur, playing) {
      if (!('mediaSession' in navigator)) return;
      paint('media-state', playing ? 'playing' : 'paused', (state) => { try { navigator.mediaSession.playbackState = state; } catch {} });
      // Basta con actualizar la posición cada pocos segundos: el sistema la va calculando.
      paint('media-position', `${Math.round(cur / 5)}|${Math.round(dur)}|${playing}|${prefs.speed}`, () => {
        try { navigator.mediaSession.setPositionState({ duration: dur, position: Math.min(cur, dur), playbackRate: Number(prefs.speed) || 1 }); } catch {}
      });
    }

    // --- Pantalla completa ---
    // Se pide para el contenedor, que no cambia entre episodios: así no se sale al pasar al siguiente.
    function isFullscreen() {
      const node = document.fullscreenElement || document.webkitFullscreenElement;
      return Boolean(node && (node === container || container.contains(node)));
    }

    function syncFsButton() {
      const active = isFullscreen();
      stage.classList.toggle('is-fullscreen', active);
      if (fsBtn) {
        fsBtn.innerHTML = icon(active ? 'fullscreenExit' : 'fullscreen');
        fsBtn.setAttribute('aria-label', active ? 'Salir de pantalla completa' : 'Pantalla completa');
        if (!touchUI) fsBtn.title = active ? 'Salir de pantalla completa (F)' : 'Pantalla completa (F)';
      }
      setTimeout(measure, 60);
    }

    async function toggleFullscreen() {
      if (!canFullscreen) return;
      awakeHud();
      try {
        if (isFullscreen()) await Promise.resolve((document.exitFullscreen || document.webkitExitFullscreen)?.call(document));
        else await Promise.resolve((container.requestFullscreen || container.webkitRequestFullscreen).call(container, { navigationUI: 'hide' }));
      } catch {}
    }
    on(document, 'fullscreenchange', syncFsButton);
    on(document, 'webkitfullscreenchange', syncFsButton);
    syncFsButton();

    // --- Reproducir, pausar y moverse por el video ---
    function togglePlay({ feedback = false } = {}) {
      if (!adapter) return;
      if (ended) return replay();
      const playing = adapter.isPlaying();
      awaitingTap = false;
      if (playing) adapter.pause();
      else void adapter.play();
      if (feedback) flash(playing ? 'pause' : 'play');
      awakeHud();
    }

    // El navegador no dejó arrancar con sonido sin tocar la pantalla: se ofrece el botón grande.
    function waitForTap() {
      if (disposed || myRun !== runCounter) return;
      awaitingTap = true;
      hideLoader();
      setHudVisible(true);
      syncUI();
      centerPlayBtn.focus({ preventScroll: true });
    }

    let burst = null;
    let commitTimer = 0;
    let pendingSeek = null;

    // Tiempo que se muestra: durante un salto, el destino, para que la barra no vuelva atrás mientras carga.
    function shownTime() {
      const real = Number(adapter?.getCurrentTime?.()) || 0;
      if (!pendingSeek) return real;
      if (pendingSeek.sent && (Math.abs(real - pendingSeek.target) < 1.5 || performance.now() > pendingSeek.until)) {
        pendingSeek = null;
        return real;
      }
      return pendingSeek.target;
    }

    function commitSeek(target) {
      if (!adapter) return;
      clearTimeout(commitTimer);
      const clamped = core.clampSeek(target, adapter.getDuration());
      pendingSeek = { target: clamped, sent: true, until: performance.now() + 3000 };
      lastGoodTime = clamped;
      ended = false;
      hideMessage();
      if (nextTimer) stopNextCountdown();
      nextCard.hidden = true;
      painted.delete('offer');
      adapter.seekTo(clamped);
      syncUI();
    }

    function seekBy(delta) {
      if (!adapter) return;
      const now = performance.now();
      burst = core.accumulateSeek(burst, delta, now, shownTime(), adapter.getDuration());
      pendingSeek = { target: burst.target, sent: false, until: 0 };
      const { target } = burst;
      clearTimeout(commitTimer);
      commitTimer = setTimeout(() => commitSeek(target), 260);
      showOsd(`${Math.abs(burst.total)} s`, { side: delta < 0 ? 'left' : 'right', iconName: delta < 0 ? 'back10' : 'forward10', durationMs: 760 });
      syncUI();
      awakeHud();
    }

    function skipIntro() {
      introDismissed = true;
      introBtn.hidden = true;
      commitSeek(shownTime() + INTRO_SKIP_SEC);
      stage.focus({ preventScroll: true });
      awakeHud();
    }

    function toggleRemaining() {
      prefs.showRemaining = !prefs.showRemaining;
      savePrefs(prefs);
      painted.delete('time');
      syncUI();
    }

    function showResumeBanner(seconds) {
      if (!announceResume || !Number.isFinite(seconds) || seconds < 10) return;
      announceResume = false;
      resumeLabel.textContent = `Sigues en ${core.formatTime(seconds)}`;
      resumeToast.hidden = false;
      clearTimeout(resumeTimer);
      resumeTimer = setTimeout(() => { resumeToast.hidden = true; }, 6500);
    }

    // --- Refresco periódico: tiempo, subtítulos propios, intro y siguiente episodio ---
    let isScrubbing = false;
    function paintTime(cur, dur) {
      const percent = Math.max(0, Math.min(100, (cur / dur) * 100));
      paint('time', `${Math.floor(cur)}|${Math.floor(dur)}`, () => {
        const now = core.formatTime(cur);
        const total = core.formatTime(dur);
        const left = `−${core.formatTime(Math.max(0, dur - cur))}`;
        timeBtn.textContent = prefs.showRemaining ? `${left} / ${total}` : `${now} / ${total}`;
        timeNow.textContent = now;
        timeEnd.textContent = prefs.showRemaining ? left : total;
        timeline.setAttribute('aria-valuemax', String(Math.floor(dur)));
        timeline.setAttribute('aria-valuenow', String(Math.floor(cur)));
        timeline.setAttribute('aria-valuetext', `${now} de ${total}`);
      });
      paint('percent', percent.toFixed(2), (value) => {
        played.style.transform = `scaleX(${value / 100})`;
        thumb.style.left = `${value}%`;
      });
    }

    function syncUI() {
      if (disposed || !adapter) return;
      const cur = shownTime();
      const dur = Number(adapter.getDuration()) || 0;
      const playing = Boolean(adapter.isPlaying());
      if (playing && !pendingSeek && cur > 0) lastGoodTime = cur;

      paint('playing', playing, () => {
        const label = playing ? 'Pausar' : 'Reproducir';
        for (const node of [playPauseBtn, centerPlayBtn]) {
          node.innerHTML = icon(playing ? 'pause' : 'play');
          node.setAttribute('aria-label', label);
        }
        if (!touchUI) playPauseBtn.title = `${label} (espacio)`;
        stage.classList.toggle('is-playing', playing);
      });
      paint('awaiting', awaitingTap, (value) => stage.classList.toggle('is-awaiting', value));
      paintVolume();
      paintCue(!subEnabled ? '' : usingFile && fileCues.length ? core.getActiveSubtitleText(fileCues, cur, subOffset) : adapter.getCueText?.() || '');

      if (dur > 0) {
        if (!isScrubbing) paintTime(cur, dur);
        const bufferedPercent = Math.max((cur / dur) * 100, adapter.getBufferedPercent?.() || 0);
        paint('buffer', bufferedPercent.toFixed(1), (value) => { buffered.style.transform = `scaleX(${Math.min(100, value) / 100})`; });
        syncMediaSession(cur, dur, playing);
      }

      // Saltar intro: doce segundos a la vista y después solo junto a los controles, hasta el minuto 3.
      const inIntro = isEpisode && !introDismissed && playbackStarted && cur >= 5 && cur <= 180 && (!dur || dur > 600);
      if (inIntro && !introShownAt) introShownAt = performance.now();
      const introFresh = introShownAt && performance.now() - introShownAt < 12000;
      paint('intro', Boolean(inIntro && (introFresh || hudVisible) && !panelView), (show) => { introBtn.hidden = !show; });

      // Cerca del final se ofrece el siguiente sin prisa; la cuenta atrás empieza solo cuando termina.
      const remaining = dur - cur;
      const offer = typeof onNextEpisode === 'function' && !nextCancelled && !sleepAtEnd && dur > 120 && remaining > 0 && remaining <= NEXT_OFFER_SEC;
      if (!nextTimer && !ended) {
        paint('offer', offer, (show) => {
          if (show) nextKicker.textContent = 'A continuación';
          nextCard.hidden = !show;
        });
      }
      if (currentEngine === 'avplayer' && !ended && adapter.hasEnded?.()) handleEnded();
    }

    // --- Motores (Adapters) ---
    async function mountNativeEngine(startSec) {
      const video = spareVideo || document.createElement('video');
      spareVideo = null;
      video.muted = false;
      video.playsInline = true;
      video.setAttribute('playsinline', '');
      video.setAttribute('webkit-playsinline', '');
      video.preload = 'metadata';
      video.crossOrigin = 'anonymous';
      video.volume = Number.isFinite(prefs.volume) ? Math.max(0, Math.min(1, prefs.volume)) : 1;
      video.playbackRate = Number(prefs.speed) || 1;
      mediaLayer.replaceChildren(video);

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
        if (nativeReady) hideLoader();
      };

      const onPlaying = () => {
        if (disposed || myRun !== runCounter) return;
        clearWaitingLoader();
        markPlaying();
        if (audioCtx && audioCtx.state === 'suspended') {
          void audioCtx.resume().catch(() => {});
        }
        applyAspectToMedia();
        void acquireWakeLock();
        armHud();
        syncUI();
      };

      const onReadyFrame = () => {
        if (disposed || myRun !== runCounter) return;
        if (video.readyState >= 3) clearWaitingLoader();
        applyAspectToMedia();
        syncUI();
      };

      const onWaiting = () => {
        if (disposed || myRun !== runCounter || video.paused) return;
        clearTimeout(waitingTimer);
        waitingTimer = setTimeout(() => {
          if (!disposed && myRun === runCounter && !video.paused && video.readyState < 3) {
            showLoader();
          }
        }, 300);
      };

      const onPause = () => {
        if (disposed || myRun !== runCounter) return;
        clearWaitingLoader();
        releaseWakeLock();
        setHudVisible(true);
        syncUI();
      };

      const onEnded = () => {
        clearWaitingLoader();
        handleEnded();
      };

      const onError = () => {
        if (disposed || myRun !== runCounter) return;
        clearWaitingLoader();
        // Al arrancar, un error es del formato: prueba otro motor. Con la película en marcha, es del enlace o de la red.
        if (playbackStarted) void recoverPlayback();
        else void attemptFailover(video.error?.message || 'formato no compatible');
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

      Promise.resolve(video.play()).catch((err) => {
        if (err?.name === 'NotAllowedError') waitForTap();
      });

      return {
        engine: 'native',
        node: video,
        setAudioBoost: applyNativeBoost,
        // En iPhone y iPad el volumen solo se cambia con los botones del aparato.
        canSetVolume: () => !capabilities.isIOS,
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
            // Solo cuenta el tramo descargado a partir de donde se está viendo.
            for (let i = 0; i < video.buffered.length; i++) {
              if (video.buffered.start(i) <= video.currentTime + 0.5 && video.buffered.end(i) >= video.currentTime) {
                return Math.max(0, Math.min(100, (video.buffered.end(i) / video.duration) * 100));
              }
            }
            return 0;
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
        },
        getVolume: () => (video.muted ? 0 : video.volume),
        toggleMute: () => {
          video.muted = !video.muted;
          if (!video.muted && video.volume === 0) video.volume = 0.7;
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
        // Safari sí deja elegir el idioma de un MP4; los demás navegadores no exponen sus pistas.
        getAudioTracks: () => {
          try { return Array.from(video.audioTracks || []).map((t, idx) => ({ id: idx, label: t.label || '', language: t.language || '' })); } catch { return []; }
        },
        getActiveAudioTrackId: () => {
          try {
            const idx = Array.from(video.audioTracks || []).findIndex(t => t.enabled);
            return idx >= 0 ? idx : null;
          } catch { return null; }
        },
        selectAudioTrack: (id) => {
          try { Array.from(video.audioTracks || []).forEach((t, idx) => { t.enabled = idx === Number(id); }); } catch {}
        },
        getSubtitleTracks: () => {
          try {
            return Array.from(video.textTracks || []).map((t, idx) => ({
              id: idx,
              label: t.label || '',
              language: t.language || ''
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
        getResolution: () => (video.videoWidth && video.videoHeight ? `${video.videoWidth}×${video.videoHeight}` : ''),
        async destroy({ keepVideo = false } = {}) {
          clearTimeout(waitingTimer);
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
          // Entre episodios se reutiliza la etiqueta (salvo si su sonido ya pasa por el amplificador, que se cierra aquí).
          if (keepVideo && !audioCtx) spareVideo = video;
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
      pipBtn.hidden = true;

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
      let moviReady = false;
      let holdPause = false;
      const clearMoviWait = () => {
        clearTimeout(moviWaitingTimer);
        moviWaitingTimer = 0;
        if (moviReady) hideLoader();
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
        } catch {}
      };

      const onMeta = async () => {
        if (disposed || myRun !== runCounter) return;
        setupMediaSession();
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
        moviReady = true;
        clearMoviWait();
        markPlaying();
        applyMoviVolume();
        applyAspectToMedia();
        applySubtitleAppearance();
        void acquireWakeLock();
        armHud();
        refreshEmbeddedTracks();
        syncUI();
      };

      const onPause = () => {
        if (disposed || myRun !== runCounter) return;
        clearMoviWait();
        releaseWakeLock();
        setHudVisible(true);
        syncUI();
      };

      const onEnded = () => {
        if (disposed || myRun !== runCounter) return;
        clearMoviWait();
        handleEnded();
      };

      const onReadyFrame = () => {
        if (disposed || myRun !== runCounter) return;
        moviReady = true;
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
            showLoader();
          }
        }, 250);
      };

      const onError = () => {
        if (disposed || myRun !== runCounter) return;
        clearMoviWait();
        if (playbackStarted) void recoverPlayback();
        else void attemptFailover('no pudo abrir el archivo');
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
        if (disposed || myRun !== runCounter || playbackStarted) return;
        waitForTap();
      });

      const pauseMovi = () => { try { el.pause?.(); moviApi().pause?.(); } catch {} };
      // Movi retoma solo al terminar un salto: si en medio se pidió pausa, se vuelve a pausar. A veces anuncia «play»
      // cuando ya está parado y su `paused` se queda al revés; por eso mientras dure la pausa manda `holdPause`.
      const keepPaused = () => {
        if (holdPause && !disposed && myRun === runCounter) { pauseMovi(); syncUI(); }
      };
      el.addEventListener('play', keepPaused);
      el.addEventListener('playing', keepPaused);
      el.addEventListener('seeked', keepPaused);

      return {
        engine: 'movi',
        node: el,
        play: () => { holdPause = false; return Promise.resolve(el.play?.()).catch(() => {}); },
        pause: () => { holdPause = true; pauseMovi(); },
        isPlaying: () => {
          if (holdPause) return false;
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
            if (typeof api.seek === 'function') void Promise.resolve(api.seek(clamped)).then(keepPaused, () => {});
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
        getResolution: () => (el.videoWidth && el.videoHeight ? `${el.videoWidth}×${el.videoHeight}` : (({ w, h: high }) => (w && high ? `${w}×${high}` : ''))(getIntrinsicMediaSize(el))),
        async destroy() {
          clearTimeout(moviWaitingTimer);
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

    // Tercer motor (libmedia, en WebAssembly): solo pone la imagen y el sonido; los mandos son los mismos.
    async function mountAVPlayerEngine(startSec) {
      const engine = window.antooAVPlayerMain;
      if (!engine?.start) throw new Error('AVPlayer no está cargado');
      pipBtn.hidden = true;

      const avHost = h('div', { class: 'aup-av-host' });
      mediaLayer.replaceChildren(avHost);
      let cueText = '';
      const player = await engine.start({
        url,
        frame: avHost,
        dialog: dialog || Object.assign(stage, { open: true }),
        resumeAt: startSec,
        media,
        controls: false,
        onCue: (text) => { cueText = text; syncUI(); }
      });
      if (disposed || myRun !== runCounter || !player) return null;

      const status = () => { try { return Number(player.getStatus?.()); } catch { return 0; } };
      const quiet = (result) => Promise.resolve(result).catch((err) => console.warn('ANTOO AVPlayer:', err));
      let baseVolume = Number.isFinite(prefs.volume) ? Math.max(0, Math.min(1, prefs.volume)) : 1;
      let muted = baseVolume === 0;
      let subtitlesOn = subEnabled && engine.selectedSubtitle(player) >= 0;
      const applyVolume = () => {
        try { player.setVolume?.(muted ? 0 : core.computeBoostedVolume(baseVolume, prefs.audioBoost || 100, 2)); } catch {}
      };
      applyVolume();
      player.setSubtitleEnable?.(subtitlesOn);
      if (startSec > 10) showResumeBanner(startSec);
      setTimeout(() => refreshEmbeddedTracks({ force: true }), 0);
      markPlaying();
      void acquireWakeLock();
      armHud();

      return {
        engine: 'avplayer',
        node: player,
        play: () => quiet(player.play?.()),
        pause: () => { try { player.pause?.(); } catch {} releaseWakeLock(); },
        isPlaying: () => status() === 6,
        hasEnded: () => status() === 7,
        getCurrentTime: () => { try { return Number(player.currentTime) / 1000; } catch { return 0; } },
        getDuration: () => { try { return Number(player.getDuration?.() || 0) / 1000; } catch { return 0; } },
        getBufferedPercent: () => 0,
        seekTo: (sec) => void quiet(player.seek?.(BigInt(Math.max(0, Math.round(sec * 1000))))),
        setVolume: (v) => {
          baseVolume = Math.max(0, Math.min(1, Number(v)));
          muted = baseVolume === 0;
          prefs.volume = baseVolume;
          savePrefs(prefs);
          applyVolume();
        },
        getVolume: () => (muted ? 0 : baseVolume),
        setAudioBoost: applyVolume,
        toggleMute: () => {
          muted = !muted;
          if (!muted && baseVolume <= 0) baseVolume = 0.8;
          applyVolume();
        },
        setPlaybackRate: (r) => { try { player.setPlaybackRate?.(r); } catch {} },
        getAudioTracks: () => engine.tracks(player, 'audio'),
        getActiveAudioTrackId: () => { try { return player.getSelectedAudioStreamId?.() ?? null; } catch { return null; } },
        selectAudioTrack: (id) => void quiet(player.selectAudio?.(Number(id))),
        getSubtitleTracks: () => engine.tracks(player, 'subtitle'),
        getActiveSubtitleTrackId: () => (subtitlesOn && engine.selectedSubtitle(player) >= 0 ? engine.selectedSubtitle(player) : null),
        selectSubtitleTrack: async (id) => {
          const off = id === '' || id == null;
          const track = off ? null : engine.tracks(player, 'subtitle').find((t) => t.id === Number(id)) || null;
          const ok = await engine.selectSubtitle(player, off ? null : Number(id)).catch(() => false);
          subtitlesOn = !off && ok;
          cueText = '';
          return { ok, track };
        },
        setSubtitleDelay: (seconds) => window.antooAVCaptions?.setDelay?.(player, seconds),
        getCueText: () => (subtitlesOn ? cueText : ''),
        // El lienzo de libmedia no se entera de los cambios de tamaño: hay que decírselo.
        resize: () => {
          if (status() >= 4 && avHost.clientWidth) { try { player.resize?.(avHost.clientWidth, avHost.clientHeight); } catch {} }
        },
        getVideoSize: () => { const track = engine.tracks(player, 'video')[0]; return { w: track?.width || 0, h: track?.height || 0 }; },
        getResolution: () => { const track = engine.tracks(player, 'video')[0]; return track?.width ? `${track.width}×${track.height}` : ''; },
        // Al llegar al final, libmedia cierra el archivo: para volver a verlo hay que abrirlo otra vez.
        needsReload: () => status() !== 6 && status() !== 8,
        async destroy() {
          try { await engine.stop?.(); } catch {}
          avHost.remove();
        }
      };
    }

    // --- Arranque, respaldo y recuperación ---
    async function bootEngine(engineName, startSec) {
      if (disposed || myRun !== runCounter) return;
      if (adapter) {
        const previous = adapter;
        adapter = null;
        await previous.destroy({ keepVideo: true });
      }
      currentEngine = engineName;
      playbackStarted = false;
      awaitingTap = false;
      ended = false;
      pendingSeek = null;
      stage.dataset.engine = engineName;
      showLoader();
      try {
        if (engineName === 'native') adapter = await mountNativeEngine(startSec);
        else if (engineName === 'movi') adapter = await mountMoviEngine(startSec);
        else if (engineName === 'avplayer') adapter = await mountAVPlayerEngine(startSec);
        else throw new Error('Reproductor desconocido: ' + engineName);
        if (disposed || myRun !== runCounter) {
          await adapter?.destroy?.();
          adapter = null;
          return;
        }
        if (Number(prefs.speed) !== 1) adapter?.setPlaybackRate?.(Number(prefs.speed) || 1);
        measure();
        applySubtitleAppearance();
        syncUI();
      } catch (err) {
        console.warn(`ANTOO reproductor (${engineName}):`, err);
        await attemptFailover(err?.message || 'no arrancó');
      }
    }

    // Una vez que hay imagen se retira la portada y se deja de contar como arranque.
    function markPlaying() {
      playbackStarted = true;
      awaitingTap = false;
      ended = false;
      recovering = false;
      hideLoader();
      hideMessage();
      poster.classList.add('is-gone');
      clearTimeout(healthyTimer);
      healthyTimer = setTimeout(() => { recoveries = 0; }, 60000);
      setHintText('');
    }

    // Pide el primer byte del video para saber si el problema es del enlace, del archivo o de la red.
    async function sourceProblem() {
      if (navigator.onLine === false) return { status: 0, text: 'No hay conexión a internet.' };
      try {
        const r = await fetch(url, { headers: { Range: 'bytes=0-0' }, cache: 'no-store' });
        if (r.ok) {
          void r.body?.cancel?.();
          return null;
        }
        const data = await r.json().catch(() => null);
        const text = typeof data?.error === 'string' && data.error;
        return { status: r.status, text: text || (r.status === 404 ? 'Este archivo ya no está disponible.' : 'El servidor no pudo abrir este video. Espera un momento y vuelve a intentarlo.') };
      } catch {
        return { status: 0, text: 'No se pudo conectar con el servidor. Revisa tu conexión y vuelve a intentarlo.' };
      }
    }

    // Si falla el origen, ningún motor podrá con el video: se explica enseguida en vez de probarlos todos.
    async function attemptFailover(reason) {
      if (disposed || myRun !== runCounter) return;
      const problem = await sourceProblem();
      if (disposed || myRun !== runCounter) return;
      if (problem) {
        if ([401, 403, 410].includes(problem.status) && !recoveries && onRefreshUrl) return recoverPlayback();
        return showFailure(problem.text, { canSwitch: false });
      }
      failedEngines.add(currentEngine);
      const next = engineChain.find((name) => !failedEngines.has(name));
      console.warn(`ANTOO reproductor: ${currentEngine} no pudo (${reason}). Siguiente: ${next || 'ninguno'}`);
      if (next) {
        await bootEngine(next, lastGoodTime);
        return;
      }
      showFailure('Ningún reproductor pudo abrir este archivo. Vuelve a intentarlo y, si sigue igual, avisa a quien administra ANTOO.');
    }

    function showFailure(text, { canSwitch = true } = {}) {
      hideLoader();
      closePanel({ restoreFocus: false });
      setHudVisible(true);
      window.noctraWatchState?.reportError?.(media, 'PLAYBACK_FAILED');
      const other = canSwitch && engineChain.find((name) => name !== currentEngine);
      shell.showMessage({
        title: 'No se pudo reproducir',
        text,
        iconName: 'warning',
        actions: [
          { label: 'Reintentar', primary: true, iconName: 'refresh', onclick: () => void recoverPlayback({ manual: true }) },
          other && { label: 'Probar otro reproductor', onclick: () => { hideMessage(); failedEngines = new Set([currentEngine]); void bootEngine(other, lastGoodTime); } },
          { label: 'Volver', onclick: () => leave() }
        ]
      });
    }

    // El enlace firmado caduca a las cuatro horas y la red se corta: se pide otro enlace y se sigue en el mismo punto.
    async function recoverPlayback({ manual = false } = {}) {
      if (disposed || myRun !== runCounter || (recovering && !manual)) return;
      if (manual) {
        recoveries = 0;
        failedEngines = new Set();
      }
      if (recoveries >= MAX_RECOVERIES) {
        const problem = await sourceProblem();
        if (!disposed) showFailure(problem?.text || 'El video se corta una y otra vez. Puede ser la conexión o el propio archivo.', { canSwitch: !problem });
        return;
      }
      recovering = true;
      recoveries += 1;
      clearTimeout(healthyTimer);
      hideMessage();
      hideLoader();
      showLoader(manual ? 'Cargando…' : 'Recuperando el video…');
      const position = lastGoodTime;
      try {
        if (navigator.onLine === false && !manual) await backOnline();
        if (typeof onRefreshUrl === 'function') url = (await onRefreshUrl()) || url;
      } catch (err) {
        recovering = false;
        if (!disposed && myRun === runCounter) showFailure(err?.message || 'No se pudo volver a pedir el video.', { canSwitch: false });
        return;
      }
      if (disposed || myRun !== runCounter) return;
      recovering = false;
      await bootEngine(currentEngine, position);
    }

    const backOnline = () => new Promise((resolve) => {
      loaderText.textContent = 'Sin conexión. Seguirá cuando vuelva internet';
      const done = () => { window.removeEventListener('online', done); resolve(); };
      window.addEventListener('online', done);
      cleanups.push(done);
    });

    async function switchEngine(chosen) {
      prefs.preferredEngine = chosen;
      savePrefs(prefs);
      failedEngines = new Set();
      recoveries = 0;
      engineChain.splice(0, engineChain.length, ...core.chooseEngineOrder({ ...media, url }, chosen, capabilities));
      closePanel();
      if (engineChain[0] === currentEngine) return;
      await bootEngine(engineChain[0], lastGoodTime);
    }

    // --- Línea de tiempo: se previsualiza al arrastrar y se salta al soltar ---
    function timelinePoint(e) {
      const rect = timeline.getBoundingClientRect();
      const ratio = rect.width ? Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)) : 0;
      return { ratio, seconds: ratio * (Number(adapter?.getDuration?.()) || 0) };
    }

    function previewAt(ratio, seconds) {
      const duration = Number(adapter?.getDuration?.()) || 0;
      if (!duration) return;
      bubble.textContent = core.formatTime(seconds);
      bubble.hidden = false;
      // La burbuja no se sale por los bordes de la pantalla.
      const half = bubble.offsetWidth / 2;
      const width = timeline.clientWidth;
      bubble.style.left = `${Math.max(half, Math.min(width - half, ratio * width))}px`;
      if (isScrubbing) paintTime(seconds, duration);
    }

    function endScrub(commit, e) {
      if (!isScrubbing) return;
      isScrubbing = false;
      stage.classList.remove('is-scrubbing');
      bubble.hidden = true;
      if (commit) commitSeek(timelinePoint(e).seconds);
      else syncUI();
      awakeHud();
    }

    on(timeline, 'pointerdown', (e) => {
      if (!adapter || (e.pointerType === 'mouse' && e.button !== 0)) return;
      isScrubbing = true;
      stage.classList.add('is-scrubbing');
      try { timeline.setPointerCapture(e.pointerId); } catch {}
      const { ratio, seconds } = timelinePoint(e);
      previewAt(ratio, seconds);
      awakeHud();
    });
    on(timeline, 'pointermove', (e) => {
      if (!isScrubbing && e.pointerType !== 'mouse') return;
      const { ratio, seconds } = timelinePoint(e);
      previewAt(ratio, seconds);
    });
    on(timeline, 'pointerup', (e) => endScrub(true, e));
    on(timeline, 'pointercancel', (e) => endScrub(false, e));
    on(timeline, 'pointerleave', () => { if (!isScrubbing) bubble.hidden = true; });

    // --- Gestos sobre la imagen ---
    const EDGE_PX = 24;
    const pointers = new Map();
    let gesture = null;
    let pinchStart = 0;
    let holdTimer = 0;
    let holding = false;
    let tapTimer = 0;
    let lastTap = { at: 0, side: '', series: false, opened: false };
    let lastClick = 0;

    const distance = () => {
      const [a, b] = [...pointers.values()];
      return Math.hypot(a.x - b.x, a.y - b.y);
    };

    function endHold() {
      clearTimeout(holdTimer);
      if (!holding) return false;
      holding = false;
      adapter?.setPlaybackRate?.(Number(prefs.speed) || 1);
      osd.hidden = true;
      return true;
    }

    on(gestureSurface, 'pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (isLocked) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) {
        clearTimeout(holdTimer);
        gesture = null;
        pinchStart = distance();
        return;
      }
      const rect = gestureSurface.getBoundingClientRect();
      const x = rect.width ? (e.clientX - rect.left) / rect.width : 0.5;
      const nearEdge = e.clientX - rect.left < EDGE_PX || rect.right - e.clientX < EDGE_PX || e.clientY - rect.top < EDGE_PX || rect.bottom - e.clientY < EDGE_PX;
      gesture = {
        id: e.pointerId, x: e.clientX, y: e.clientY, width: rect.width, height: rect.height, mode: '',
        side: x < 0.36 ? 'left' : x > 0.64 ? 'right' : 'center', canDrag: e.pointerType !== 'mouse' && !nearEdge, from: 0, target: 0
      };
      try { gestureSurface.setPointerCapture(e.pointerId); } catch {}
      clearTimeout(holdTimer);
      holdTimer = setTimeout(() => {
        if (disposed || !gesture || gesture.mode || !adapter?.isPlaying?.()) return;
        holding = true;
        adapter?.setPlaybackRate?.(Math.max(2, Number(prefs.speed) || 1));
        showOsd('2×', { iconName: 'speed', durationMs: 600000 });
      }, 450);
    });

    on(gestureSurface, 'pointermove', (e) => {
      if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (!gesture || e.pointerId !== gesture.id || isLocked || holding || !gesture.canDrag) return;
      const dx = e.clientX - gesture.x;
      const dy = e.clientY - gesture.y;
      if (!gesture.mode) {
        if (Math.hypot(dx, dy) < 18) return;
        clearTimeout(holdTimer);
        if (Math.abs(dx) > Math.abs(dy) * 1.3) {
          gesture.mode = 'seek';
          gesture.from = shownTime();
          gesture.target = gesture.from;
        } else if (Math.abs(dy) > Math.abs(dx) * 1.3 && gesture.side !== 'center') {
          gesture.mode = gesture.side === 'left' ? 'brightness' : 'volume';
          gesture.from = gesture.mode === 'brightness' ? prefs.brightness || 100 : adapter?.getVolume?.() ?? 1;
        } else {
          gesture.mode = 'none';
        }
      }
      if (gesture.mode === 'seek') {
        const duration = Number(adapter?.getDuration?.()) || 0;
        if (!duration) return;
        gesture.target = core.clampSeek(gesture.from + (dx / gesture.width) * core.swipeSpan(duration), duration);
        const moved = Math.round(gesture.target - gesture.from);
        setHudVisible(true);
        paintTime(gesture.target, duration);
        isScrubbing = true;
        showOsd(`${core.formatTime(gesture.target)}  (${moved < 0 ? '−' : '+'}${core.formatTime(Math.abs(moved))})`, { durationMs: 1200 });
      } else if (gesture.mode === 'brightness') {
        const next = core.computeGestureDelta(gesture.from, dy, gesture.height, 40, 150);
        setBrightness(next);
        showOsd(`${Math.round(next)} %`, { iconName: 'sun', progress: ((next - 40) / 110) * 100 });
      } else if (gesture.mode === 'volume') {
        if (adapter?.canSetVolume?.() === false) showOsd('Usa los botones de volumen de tu dispositivo', { iconName: 'volume', durationMs: 1400 });
        else changeVolume(core.computeGestureDelta(gesture.from, dy, gesture.height, 0, 1));
      }
    });

    function finishGesture(e, cancelled) {
      const pinching = pointers.size === 2;
      const ratio = pinching && pinchStart ? distance() / pinchStart : 1;
      pointers.delete(e.pointerId);
      if (isLocked) {
        if (!cancelled) showUnlock();
        return;
      }
      if (pinching) {
        gesture = null;
        if (ratio > 1.15) setAspect('cover');
        else if (ratio < 0.87) setAspect('contain');
        return;
      }
      const done = gesture;
      gesture = null;
      if (endHold() || !done || e.pointerId !== done.id) return;
      if (done.mode === 'seek') {
        isScrubbing = false;
        if (cancelled) syncUI();
        else commitSeek(done.target);
        awakeHud();
        return;
      }
      if (cancelled || done.mode) return;
      if (e.pointerType === 'mouse') tapWithMouse();
      else tapWithFinger(done.side);
    }
    on(gestureSurface, 'pointerup', (e) => finishGesture(e, false));
    on(gestureSurface, 'pointercancel', (e) => finishGesture(e, true));

    // Ratón: un clic pausa al momento; el segundo deshace esa pausa y pone la pantalla completa.
    function tapWithMouse() {
      const now = performance.now();
      if (now - lastClick < 320) {
        lastClick = 0;
        togglePlay();
        void toggleFullscreen();
        return;
      }
      lastClick = now;
      togglePlay({ feedback: true });
    }

    // Dedo: un toque muestra u oculta los controles; dos en un lado saltan 10 s y cada toque más suma otros 10.
    function tapWithFinger(side) {
      const now = performance.now();
      const near = now - lastTap.at < (lastTap.series ? 650 : 300);
      clearTimeout(tapTimer);
      if (side !== 'center' && near && lastTap.side === side) {
        lastTap = { at: now, side, series: true, opened: false };
        seekBy(side === 'left' ? -10 : 10);
        return;
      }
      lastTap = { at: now, side, series: false, opened: !hudVisible };
      if (!hudVisible) awakeHud();
      else tapTimer = setTimeout(() => { if (!disposed && canHideHud()) setHudVisible(false); }, side === 'center' ? 0 : 240);
    }

    on(stage, 'pointermove', (e) => {
      if (e.pointerType === 'mouse' && !isLocked) awakeHud();
    }, { passive: true });
    on(stage, 'pointerleave', (e) => {
      if (e.pointerType === 'mouse' && canHideHud()) setHudVisible(false);
    });

    // --- Teclado y mando de TV ---
    const FOCUSABLE = 'button:not([disabled]), input, select, [tabindex="0"]';
    const isShown = (node) => node.getClientRects().length > 0 && getComputedStyle(node).visibility !== 'hidden' && !node.closest('[hidden]');

    function moveInPanel(direction) {
      const items = [...panel.querySelectorAll(FOCUSABLE)].filter(isShown);
      const index = items.indexOf(document.activeElement);
      const next = items[Math.max(0, Math.min(items.length - 1, index + direction))];
      next?.focus({ preventScroll: true });
      next?.scrollIntoView({ block: 'nearest' });
    }

    // Con el mando, las flechas van al control más cercano en esa dirección.
    function moveFocus(key) {
      const items = [topbar, center, message, nextCard, introBtn, resumeToast, bottombar].flatMap((zone) => (zone.matches(FOCUSABLE) ? [zone] : [...zone.querySelectorAll(FOCUSABLE)])).filter(isShown);
      const current = items.includes(document.activeElement) ? document.activeElement : null;
      if (!current) return (items.find((n) => n === lastControl) || items.find((n) => n === playPauseBtn) || items[0])?.focus({ preventScroll: true });
      const a = current.getBoundingClientRect();
      const horizontal = key === 'ArrowLeft' || key === 'ArrowRight';
      const sign = key === 'ArrowRight' || key === 'ArrowDown' ? 1 : -1;
      let best = null;
      let bestScore = Infinity;
      for (const node of items) {
        if (node === current) continue;
        const b = node.getBoundingClientRect();
        const dx = (b.left + b.right - a.left - a.right) / 2;
        const dy = (b.top + b.bottom - a.top - a.bottom) / 2;
        const ahead = (horizontal ? dx : dy) * sign;
        if (ahead <= 4) continue;
        const score = ahead + Math.abs(horizontal ? dy : dx) * (horizontal ? 3 : 0.6);
        if (score < bestScore) { bestScore = score; best = node; }
      }
      best?.focus({ preventScroll: true });
    }

    let lastRepeat = 0;
    on(document, 'keydown', (e) => {
      if (disposed || (dialog && !dialog.open) || e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target instanceof Element ? e.target : null;
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      const consume = () => { e.preventDefault(); e.stopPropagation(); };
      const goingBack = key === 'Escape' || key === 'Backspace' || key === 'BrowserBack' || key === 'GoBack';

      if (goingBack) {
        if (closeTopLayer()) consume();
        else if (key === 'Escape' && isFullscreen()) { consume(); void toggleFullscreen(); }
        return;
      }
      if (isLocked) return;

      const onRange = target?.matches('input, textarea, select');
      const onTimeline = target === timeline;
      const onButton = target?.closest('button') && stage.contains(target) && target.matches(':focus-visible');
      if (onRange && !['m', 'f'].includes(key)) {
        if (key === 'ArrowUp' || key === 'ArrowDown') {
          if (!panel.hidden) { consume(); moveInPanel(key === 'ArrowDown' ? 1 : -1); }
        }
        return;
      }
      // Un botón elegido con el teclado se pulsa con espacio o Intro, como en cualquier página.
      if (onButton && (key === ' ' || key === 'Enter')) return;

      if (!panel.hidden || !helpPanel.hidden) {
        if (key === 'ArrowDown' || key === 'ArrowUp') { consume(); moveInPanel(key === 'ArrowDown' ? 1 : -1); return; }
        if (key === 'ArrowLeft' && VIEWS[panelView]?.parent) { consume(); openPanel(VIEWS[panelView].parent); return; }
        if (key === 'ArrowLeft' || key === 'ArrowRight') { consume(); return; }
      }

      if (isTV && key.startsWith('Arrow')) {
        const seeking = key === 'ArrowLeft' || key === 'ArrowRight';
        if (hudVisible && !(onTimeline && seeking)) { consume(); moveFocus(key); awakeHud(); return; }
        if (!hudVisible && !seeking) { consume(); awakeHud(); moveFocus(key); return; }
      }
      if (isTV && key === 'Enter' && !onButton) { consume(); togglePlay({ feedback: true }); return; }

      const duration = Number(adapter?.getDuration?.()) || 0;
      if (e.shiftKey && key === 'n' && onNextEpisode) { consume(); goNext(); return; }
      if (e.shiftKey && key === 'p' && onPreviousEpisode) { consume(); void onPreviousEpisode(); return; }

      const actions = {
        ' ': () => togglePlay({ feedback: true }),
        k: () => togglePlay({ feedback: true }),
        ArrowLeft: () => seekBy(-10),
        j: () => seekBy(-10),
        ArrowRight: () => seekBy(10),
        l: () => seekBy(10),
        ArrowUp: () => changeVolume((adapter?.getVolume?.() ?? 1) + 0.05),
        ArrowDown: () => changeVolume((adapter?.getVolume?.() ?? 1) - 0.05),
        PageUp: () => seekBy(60),
        PageDown: () => seekBy(-60),
        Home: () => commitSeek(0),
        End: () => duration && commitSeek(duration - 5),
        m: () => { adapter?.toggleMute?.(); paintVolume(); showOsd((adapter?.getVolume?.() ?? 1) === 0 ? 'Sin sonido' : 'Con sonido', { iconName: (adapter?.getVolume?.() ?? 1) === 0 ? 'volumeOff' : 'volume' }); },
        f: () => void toggleFullscreen(),
        n: () => onNextEpisode && goNext(),
        i: () => isEpisode && skipIntro(),
        c: () => toggleSubtitles(),
        a: () => togglePanel('tracks', tracksBtn),
        e: () => getEpisodes && togglePanel('episodes', listBtn),
        z: () => cycleAspect(),
        p: () => void adapter?.togglePiP?.(),
        '<': () => stepSpeed(-1),
        ',': () => stepSpeed(-1),
        '>': () => stepSpeed(1),
        '.': () => stepSpeed(1),
        '?': () => toggleHelp(),
        h: () => toggleHelp()
      };
      if (/^[0-9]$/.test(key)) {
        if (duration) { consume(); commitSeek((Number(key) / 10) * duration); awakeHud(); }
        return;
      }
      const action = Object.hasOwn(actions, key) ? actions[key] : null;
      if (!action) return;
      consume();
      // Al dejar pulsada una flecha se avanza a un ritmo controlable.
      if (e.repeat && !['ArrowUp', 'ArrowDown'].includes(key)) {
        if (!['ArrowLeft', 'ArrowRight', 'j', 'l', 'PageUp', 'PageDown'].includes(key) || performance.now() - lastRepeat < 120) return;
        lastRepeat = performance.now();
      }
      action();
      awakeHud();
    }, true);

    // «Atrás» cierra lo que esté encima antes de salir de la película.
    function closeTopLayer() {
      if (isLocked) { showUnlock(); return true; }
      if (!helpPanel.hidden) { toggleHelp(false); return true; }
      if (!panel.hidden) {
        const parent = VIEWS[panelView]?.parent;
        if (parent) openPanel(parent);
        else closePanel();
        return true;
      }
      if (nextTimer) { dismissNext(); return true; }
      return false;
    }
    // También el gesto de atrás de Android, que no llega como tecla.
    on(dialog, 'cancel', (e) => { if (closeTopLayer() || isFullscreen()) e.preventDefault(); });

    // --- Sesión ---
    const sessionController = {
      get engine() { return currentEngine; },
      get adapter() { return adapter; },
      get stage() { return stage; },
      switchEngine,
      recover: () => recoverPlayback({ manual: true }),
      async destroy({ keepFullscreen = false } = {}) {
        disposed = true;
        for (const timer of [hudTimer, osdTimer, unlockTimer, resumeTimer, slowTimer, sleepTimer, healthyTimer, holdTimer, tapTimer, commitTimer]) clearTimeout(timer);
        clearInterval(pollTimer);
        clearInterval(nextTimer);
        releaseWakeLock();
        clearMediaSession();
        if (!keepFullscreen && isFullscreen()) {
          try { await Promise.resolve((document.exitFullscreen || document.webkitExitFullscreen)?.call(document)); } catch {}
        }
        for (const fn of cleanups) {
          try { fn(); } catch {}
        }
        cleanups = [];
        const last = adapter;
        adapter = null;
        await last?.destroy({ keepVideo: keepFullscreen });
        stage.remove();
      }
    };

    activeSession = sessionController;
    setupMediaSession();
    pollTimer = setInterval(syncUI, 200);
    awakeHud();
    await bootEngine(engineChain[0], Number(resumeAt) || 0);
    return sessionController;
  }

  // Deja listo el motor que hará falta (el de MKV es un módulo grande) antes de pulsar «Reproducir».
  // Con gesture (se llama dentro del toque) prepara además la etiqueta de video para iPhone.
  function preload(media = {}, { gesture = false } = {}) {
    try {
      const core = getCore();
      if (!core) return;
      const capabilities = core.detectCapabilities();
      const order = core.chooseEngineOrder({ ...media }, loadPrefs().preferredEngine || 'auto', capabilities);
      if (order[0] === 'movi') void loadMoviModule().catch(() => {});
      if (gesture && capabilities.isIOS && order[0] === 'native' && !spareVideo) {
        spareVideo = document.createElement('video');
        spareVideo.playsInline = true;
        spareVideo.load();
      }
    } catch {
      /* solo es una optimización */
    }
  }

  window.antooUniversalPlayer = {
    play,
    stop,
    boot,
    fail,
    preload,
    get active() { return Boolean(activeSession); },
    get engine() { return activeSession?.engine || null; },
    get instance() { return activeSession; }
  };
})();
