/* ANTOO PELIS · capa visual "streaming premium".
 * Construye filas horizontales por género, el hero con paginador, botones de
 * Mi lista y las interacciones táctiles/de ratón. No sustituye la lógica
 * existente: reutiliza noctraCloud, openDetail y noctraOpenEpisodes.
 */
(() => {
  'use strict';
  const $ = s => document.querySelector(s);
  const $$ = s => [...document.querySelectorAll(s)];
  const body = document.body;
  const hero = $('#hero');
  const main = $('#noctra-app > main');
  if (!hero || !main) return;

  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const cloud = () => window.noctraCloud;
  const catalog = () => (cloud()?.movies || []).filter(m => m && (m.fileId || m.id) && m.title);

  /* ───────── Iconos ───────── */
  const ICON = {
    play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5v15a1 1 0 0 0 1.52.85l12-7.5a1 1 0 0 0 0-1.7l-12-7.5A1 1 0 0 0 7 4.5z" fill="currentColor"/></svg>',
    plus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
    check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    info: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 11v6M12 7.5v.01" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
    search: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M15.5 15.5L21 21" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    home: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11l8-6.5 8 6.5v8.5a1 1 0 0 1-1 1h-4.5v-6h-5v6H5a1 1 0 0 1-1-1z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/></svg>',
    film: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="15" rx="2" fill="none" stroke="currentColor" stroke-width="1.9"/><path d="M8 4.5v15M16 4.5v15M3.5 9.5H8M3.5 14.5H8M16 9.5h4.5M16 14.5h4.5" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>',
    list: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.3S4 15.3 4 9.6A4.6 4.6 0 0 1 12 6.9 4.6 4.6 0 0 1 20 9.6c0 5.7-8 10.7-8 10.7z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/></svg>',
    refresh: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.6-5.9M20 4v5h-5" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    prev: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    next: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>'
  };

  /* ───────── Header: icono de búsqueda, estado de scroll ───────── */
  const searchBox = $('.noctra-global-search');
  const searchInput = $('#search');
  if (searchBox) {
    const old = searchBox.querySelector('.noctra-search-icon');
    if (old) old.innerHTML = ICON.search;
    searchInput?.setAttribute('placeholder', 'Títulos, géneros');
    // Un toque en el icono abre el buscador aunque esté colapsado.
    searchBox.addEventListener('click', () => searchInput?.focus());
  }
  const onScroll = () => body.classList.toggle('hbo-scrolled', (window.scrollY || 0) > 24);
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  /* ───────── Barra inferior móvil con iconos limpios ───────── */
  const mobileIcons = { home: ICON.home, library: ICON.film, list: ICON.list, search: ICON.search };
  $$('.noctra-mobile-link').forEach(b => {
    const key = b.dataset.mobilePage;
    const icon = b.querySelector('.noctra-mobile-icon');
    if (icon && mobileIcons[key]) icon.innerHTML = mobileIcons[key];
    if (b.id === 'antoo-refresh' && icon) icon.innerHTML = ICON.refresh;
  });

  /* ───────── Hero ───────── */
  const heroPlay = $('#hero-feature-play');
  const heroInfo = $('#hero-feature-info');
  const heroActions = $('.hero-actions');
  const heroTitle = $('#hero-feature-title');
  const heroCounter = $('#hero-feature-counter');
  if (heroPlay) heroPlay.innerHTML = ICON.play + '<span>Reproducir</span>';
  if (heroInfo) {
    heroInfo.innerHTML = ICON.info + '<span class="hbo-sr">Más información</span>';
    heroInfo.setAttribute('aria-label', 'Más información');
    heroInfo.classList.add('hbo-round');
  }
  const heroSave = document.createElement('button');
  heroSave.type = 'button';
  heroSave.className = 'secondary hbo-round';
  heroSave.id = 'hbo-hero-save';
  heroSave.hidden = true;
  heroSave.innerHTML = ICON.plus + '<span class="hbo-sr">Añadir a Mi lista</span>';
  heroSave.setAttribute('aria-label', 'Añadir a Mi lista');
  if (heroActions) heroActions.insertBefore(heroSave, heroInfo || heroActions.firstChild?.nextSibling || null);
  const heroMovie = () => {
    const t = heroTitle?.textContent?.trim();
    return t ? catalog().find(m => !m.seriesName && m.title === t) : null;
  };
  function syncHeroSave() {
    const m = heroMovie();
    heroSave.hidden = !m || heroPlay?.hidden;
    if (!m) return;
    heroSave.innerHTML = (m.saved ? ICON.check : ICON.plus) + '<span class="hbo-sr">' + (m.saved ? 'Quitar de Mi lista' : 'Añadir a Mi lista') + '</span>';
    heroSave.setAttribute('aria-label', m.saved ? 'Quitar de Mi lista' : 'Añadir a Mi lista');
    heroSave.classList.toggle('is-on', Boolean(m.saved));
  }
  heroSave.addEventListener('click', () => {
    const m = heroMovie();
    if (!m) return;
    cloud()?.saveFavorite?.(m);
    syncHeroSave();
  });

  // Paginador: barras en lugar del carrusel vertical.
  const pager = document.createElement('div');
  pager.className = 'hbo-pager';
  pager.setAttribute('role', 'tablist');
  pager.setAttribute('aria-label', 'Títulos destacados');
  $('.hero-content')?.after(pager);
  function syncPager() {
    const m = /(\d+)\s*\/\s*(\d+)/.exec(heroCounter?.textContent || '');
    if (!m) { pager.hidden = true; return; }
    const cur = Number(m[1]) - 1, total = Number(m[2]);
    pager.hidden = total < 2;
    if (pager.children.length !== total) {
      pager.replaceChildren(...Array.from({ length: total }, (_, i) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.setAttribute('role', 'tab');
        b.setAttribute('aria-label', 'Destacado ' + (i + 1));
        b.innerHTML = '<i></i>';
        b.addEventListener('click', () => document.querySelector('.abyss-hero-slide[data-feature-index="' + i + '"]')?.click());
        return b;
      }));
    }
    [...pager.children].forEach((b, i) => {
      b.classList.toggle('active', i === cur);
      b.setAttribute('aria-selected', String(i === cur));
    });
    // Reinicia la animación de la barra activa.
    pager.classList.remove('tick');
    void pager.offsetWidth;
    pager.classList.add('tick');
  }
  if (heroCounter) new MutationObserver(() => { syncPager(); syncHeroSave(); }).observe(heroCounter, { childList: true, characterData: true, subtree: true });
  if (heroTitle) new MutationObserver(syncHeroSave).observe(heroTitle, { childList: true, characterData: true, subtree: true });

  /* ───────── Filas por género ───────── */
  const rails = document.createElement('div');
  rails.id = 'hbo-rails';
  rails.hidden = true;
  hero.after(rails);

  const tmdbSize = (url, size) => String(url || '').replace(/^(https:\/\/image\.tmdb\.org\/t\/p\/)(?:w\d+|h\d+|original)\//, '$1' + size + '/');
  const safeImg = (url, size) => {
    const clean = typeof window.antooPosterHD === 'function' ? window.antooPosterHD(url) : '';
    return clean ? tmdbSize(clean, size) : '';
  };
  const seriesTitle = items => items.find(m => m.seriesTitle)?.seriesTitle || items[0]?.seriesName || 'Serie';
  const progressList = () => {
    try {
      const raw = JSON.parse(localStorage.getItem('noctra2.watch-progress.' + String(cloud()?.user?.id || 'anonymous')) || '[]');
      return Array.isArray(raw) ? raw.filter(x => x && x.fileId && Number(x.position) > 0) : [];
    } catch { return []; }
  };

  function tile(entry, wide) {
    const { movie, series } = entry;
    const wrap = document.createElement('div');
    wrap.className = 'hbo-tile' + (wide ? ' hbo-tile--wide' : '');
    const name = series ? seriesTitle(series) : movie.title;
    const src = wide
      ? (safeImg(movie?.backdrop || series?.find(m => m.backdrop)?.backdrop, 'w780') || safeImg(movie?.poster || series?.find(m => m.poster)?.poster, 'w500'))
      : (safeImg(movie?.poster || series?.find(m => m.poster)?.poster, 'w500'));
    const meta = series
      ? 'Serie · ' + series.length + (series.length === 1 ? ' episodio' : ' episodios')
      : [movie.year, movie.genre].filter(Boolean).join(' · ');
    const main = document.createElement('button');
    main.type = 'button';
    main.className = 'hbo-tile-main';
    main.setAttribute('aria-label', (series ? 'Abrir serie ' : 'Abrir ') + name);
    if (movie?.fileId) main.dataset.fileId = movie.fileId;
    main.innerHTML =
      '<span class="hbo-art">' +
      (src ? '<img alt="" loading="lazy" decoding="async" src="' + esc(src) + '">' : '<span class="hbo-art-fallback">' + esc(name) + '</span>') +
      '</span>' +
      '<span class="hbo-tile-info"><strong>' + esc(name) + '</strong><small>' + esc(meta) + '</small></span>';
    main.querySelector('img')?.addEventListener('error', e => {
      e.target.replaceWith(Object.assign(document.createElement('span'), { className: 'hbo-art-fallback', textContent: name }));
    });
    const bar = movie && window.noctraWatchState?.progressElement?.({ fileId: movie.fileId }, 'noctra-card-progress');
    if (bar) main.querySelector('.hbo-art').append(bar);
    main.addEventListener('click', () => {
      if (series) window.noctraOpenEpisodes?.(series[0].seriesName, series);
      else if (entry.resume && window.noctraWatchState?.resume) window.noctraWatchState.resume(movie);
      else if (typeof window.openDetail === 'function') window.openDetail(movie);
      else if (typeof openDetail === 'function') openDetail(movie); // eslint-disable-line no-undef
    });
    wrap.append(main);
    if (movie) {
      const actions = document.createElement('div');
      actions.className = 'hbo-tile-actions';
      const play = document.createElement('button');
      play.type = 'button'; play.className = 'hbo-mini hbo-mini--play';
      play.setAttribute('aria-label', 'Reproducir ' + name); play.innerHTML = ICON.play;
      play.addEventListener('click', e => {
        e.stopPropagation();
        const detail = () => (typeof openDetail === 'function' ? openDetail(movie) : null); // eslint-disable-line no-undef
        window.noctraPlayerFullscreen?.setReturnInfo?.(detail);
        cloud()?.play(movie);
      });
      const save = document.createElement('button');
      save.type = 'button'; save.className = 'hbo-mini hbo-mini--save';
      const paintSave = () => {
        save.innerHTML = movie.saved ? ICON.check : ICON.plus;
        save.setAttribute('aria-label', (movie.saved ? 'Quitar de Mi lista: ' : 'Añadir a Mi lista: ') + name);
        save.classList.toggle('is-on', Boolean(movie.saved));
      };
      paintSave();
      save.addEventListener('click', e => {
        e.stopPropagation();
        cloud()?.saveFavorite?.(movie);
        paintSave();
        syncHeroSave();
        scheduleRails();
      });
      actions.append(play, save);
      wrap.append(actions);
    }
    return wrap;
  }

  function rail(title, entries, opts = {}) {
    if (!entries.length) return null;
    const sec = document.createElement('section');
    sec.className = 'hbo-rail';
    sec.setAttribute('aria-label', title);
    const h = document.createElement('h2');
    h.textContent = title;
    const wrap = document.createElement('div');
    wrap.className = 'hbo-rail-wrap';
    const track = document.createElement('div');
    track.className = 'hbo-rail-track';
    track.setAttribute('role', 'list');
    entries.forEach(entry => { const t = tile(entry, opts.wide); t.setAttribute('role', 'listitem'); track.append(t); });
    const mkArrow = dir => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'hbo-rail-arrow hbo-rail-arrow--' + (dir < 0 ? 'prev' : 'next');
      b.setAttribute('aria-label', dir < 0 ? 'Anterior' : 'Siguiente');
      b.innerHTML = dir < 0 ? ICON.prev : ICON.next;
      b.addEventListener('click', () => track.scrollBy({ left: dir * Math.max(240, track.clientWidth * 0.85), behavior: 'smooth' }));
      return b;
    };
    wrap.append(mkArrow(-1), track, mkArrow(1));
    const edge = () => {
      const max = track.scrollWidth - track.clientWidth - 2;
      wrap.classList.toggle('at-start', track.scrollLeft <= 2);
      wrap.classList.toggle('at-end', track.scrollLeft >= max);
    };
    track.addEventListener('scroll', edge, { passive: true });
    requestAnimationFrame(edge);
    sec.append(h, wrap);
    return sec;
  }

  function buildRails() {
    const all = catalog();
    const movies = all.filter(m => !m.seriesName);
    const seriesMap = new Map();
    all.filter(m => m.seriesName).forEach(m => {
      if (!seriesMap.has(m.seriesName)) seriesMap.set(m.seriesName, []);
      seriesMap.get(m.seriesName).push(m);
    });
    const byFile = new Map(all.map(m => [String(m.fileId), m]));
    const frag = document.createDocumentFragment();
    const push = el => el && frag.append(el);

    const seen = new Set();
    const cont = progressList()
      .sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0))
      .map(p => byFile.get(String(p.fileId)))
      .filter(m => m && !seen.has(m.fileId) && seen.add(m.fileId))
      .slice(0, 20)
      .map(movie => ({ movie, resume: true }));
    push(rail('Continuar viendo', cont, { wide: true }));

    const saved = [
      ...movies.filter(m => m.saved).map(movie => ({ movie })),
    ];
    push(rail('Mi lista', saved));

    const recent = [...movies].sort((a, b) => (b.added || 0) - (a.added || 0)).slice(0, 20).map(movie => ({ movie }));
    push(rail('Agregadas recientemente', recent, { wide: true }));

    const seriesEntries = [...seriesMap.values()].map(series => ({ series }));
    push(rail('Series', seriesEntries));

    const genres = new Map();
    movies.forEach(m => {
      const g = (m.genre || 'Otros').trim() || 'Otros';
      if (!genres.has(g)) genres.set(g, []);
      genres.get(g).push(m);
    });
    [...genres.entries()]
      .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0], 'es'))
      .forEach(([g, list]) => push(rail(g, list.map(movie => ({ movie })))));

    rails.replaceChildren(frag);
    window.noctraWatchState?.render?.();
  }

  let pending = 0;
  function scheduleRails() {
    cancelAnimationFrame(pending);
    pending = requestAnimationFrame(applyMode);
  }
  let lastSig = '';
  function signature() {
    const all = catalog();
    return all.length + '|' + all.map(m => (m.fileId || m.id) + (m.saved ? '*' : '')).join(',') + '|' + progressList().map(p => p.fileId + ':' + Math.round(p.position / 30)).join(',');
  }
  function applyMode() {
    const searching = Boolean(searchInput?.value.trim());
    const home = body.classList.contains('antoo-home-page') && !body.classList.contains('auth-locked');
    const on = home && !searching && catalog().length > 0;
    body.classList.toggle('hbo-rails-on', on);
    body.classList.toggle('hbo-searching', searching);
    rails.hidden = !on;
    if (!on) return;
    const sig = signature();
    if (sig !== lastSig || !rails.children.length) { lastSig = sig; buildRails(); }
  }

  const grid = $('#real-grid');
  if (grid) new MutationObserver(scheduleRails).observe(grid, { childList: true });
  new MutationObserver(scheduleRails).observe(body, { attributes: true, attributeFilter: ['class'] });
  searchInput?.addEventListener('input', scheduleRails);
  window.addEventListener('storage', scheduleRails);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) scheduleRails(); });
  window.antooHboRefresh = () => { lastSig = ''; scheduleRails(); };
  scheduleRails();

  /* ───────── Detalle: usa el fondo panorámico si existe ───────── */
  const detail = $('#detail-content');
  if (detail) {
    new MutationObserver(() => {
      let m = null;
      try { m = typeof active !== 'undefined' ? active : null; } catch { m = null; } // eslint-disable-line no-undef
      const art = detail.querySelector('.detail-art');
      if (!art || !m || art.dataset.hbo) return;
      art.dataset.hbo = '1';
      const wide = safeImg(m.backdrop, 'w1280');
      const img = art.querySelector('img');
      if (wide) {
        if (img) img.src = wide; else art.insertAdjacentHTML('afterbegin', '<img alt="" src="' + esc(wide) + '">');
      }
      const close = art.querySelector('.close');
      if (close) close.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>';
      const play = detail.querySelector('#play-movie');
      if (play && !play.querySelector('svg')) play.innerHTML = ICON.play + '<span>Reproducir</span>';
      const save = detail.querySelector('#save-movie');
      if (save) {
        const paint = () => { save.classList.add('hbo-round'); save.innerHTML = (m.saved ? ICON.check : ICON.plus) + '<span class="hbo-sr">Mi lista</span>'; };
        paint();
        save.addEventListener('click', () => setTimeout(() => { paint(); scheduleRails(); syncHeroSave(); }, 0));
      }
    }).observe(detail, { childList: true });
  }

  // Cierra el menú del buscador al pulsar fuera en móvil.
  document.addEventListener('pointerdown', e => {
    if (searchBox && !searchBox.contains(e.target) && document.activeElement === searchInput && !searchInput.value) searchInput.blur();
  });
})();
