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
    tv: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="12.5" rx="2" fill="none" stroke="currentColor" stroke-width="1.9"/><path d="M8 21h8M12 17.5V21" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>',
    refresh: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.6-5.9M20 4v5h-5" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    prev: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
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
      const raw = JSON.parse(localStorage.getItem('noctra2.watch-progress.' + String(cloud()?.scope || cloud()?.user?.id || 'anonymous')) || '[]');
      return Array.isArray(raw) ? raw.filter(x => x && x.fileId && Number(x.position) > 0) : [];
    } catch { return []; }
  };

  const fmtClock = sec => {
    sec = Math.max(0, Math.round(sec));
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s).padStart(2, '0');
  };
  const remainingText = p => {
    if (!p || !(Number(p.duration) > 0)) return '';
    const left = Math.max(1, Math.round((Number(p.duration) - Number(p.position)) / 60));
    return left >= 60 ? 'Quedan ' + Math.floor(left / 60) + ' h ' + (left % 60 ? (left % 60) + ' min' : '').trim() : 'Quedan ' + left + ' min';
  };
  const episodeTag = m => {
    const x = /(?:^|[^\p{L}\p{N}])[st]\s*0*(\d{1,2})\s*e\s*0*(\d{1,3})(?!\d)/iu.exec(m?.title || '');
    return x ? 'T' + x[1] + ' · E' + x[2] : '';
  };

  // Insignia de calidad según la altura del archivo publicado.
  function qualityBadge(m) {
    const h = Number(m?.height) || 0;
    return h >= 2000 ? '4K' : h >= 1000 ? 'HD' : h >= 700 ? 'HD 720' : '';
  }

  function tile(entry, wide) {
    const { movie, series } = entry;
    const wrap = document.createElement('div');
    wrap.className = 'hbo-tile' + (wide ? ' hbo-tile--wide' : '');
    wrap.dataset.key = series ? 's:' + series[0].seriesName : 'm:' + (movie.fileId || movie.id);
    const prog = entry.resume ? progressList().find(x => String(x.fileId) === String(movie?.fileId)) : null;
    const isEpisode = Boolean(movie?.seriesName);
    const name = series ? seriesTitle(series) : isEpisode ? movie.seriesTitle || movie.seriesName : movie.title;
    const src = wide
      ? (safeImg(movie?.backdrop || series?.find(m => m.backdrop)?.backdrop, 'w780') || safeImg(movie?.poster || series?.find(m => m.poster)?.poster, 'w500'))
      : (safeImg(movie?.poster || series?.find(m => m.poster)?.poster, 'w500'));
    const meta = entry.resume
      ? [isEpisode ? episodeTag(movie) || movie.episodeTitle : '', remainingText(prog)].filter(Boolean).join(' · ') || 'Reanudar'
      : series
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
    // Imágenes de TMDB en varios tamaños: el navegador descarga solo el que necesita su pantalla.
    const tileImg = main.querySelector('img');
    if (tileImg && /^https:\/\/image\.tmdb\.org\//.test(src)) {
      const widths = wide ? [300, 780] : [342, 500];
      tileImg.srcset = widths.map(w => tmdbSize(src, 'w' + w) + ' ' + w + 'w').join(', ');
      tileImg.sizes = wide ? '(max-width: 700px) 70vw, 380px' : '(max-width: 700px) 42vw, 230px';
    }
    main.querySelector('img')?.addEventListener('error', e => {
      e.target.replaceWith(Object.assign(document.createElement('span'), { className: 'hbo-art-fallback', textContent: name }));
    });
    const bar = movie && window.noctraWatchState?.progressElement?.({ fileId: movie.fileId }, 'noctra-card-progress');
    if (bar) main.querySelector('.hbo-art').append(bar);
    if (entry.resume && prog) {
      const badge = document.createElement('span');
      badge.className = 'hbo-resume-badge';
      badge.setAttribute('aria-hidden', 'true');
      main.setAttribute('aria-label', main.getAttribute('aria-label') + ', reanudar desde ' + fmtClock(prog.position));
      badge.innerHTML = ICON.play;
      badge.dataset.text = 'Reanudar · ' + fmtClock(prog.position);
      main.querySelector('.hbo-art').append(badge);
      wrap.classList.add('hbo-tile--resume');
    }
    const allSeen = series ? series.every(m => m.watched) : Boolean(movie?.watched);
    if (allSeen) {
      const seen = document.createElement('span');
      seen.className = 'hbo-seen';
      seen.setAttribute('aria-hidden', 'true');
      main.setAttribute('aria-label', main.getAttribute('aria-label') + ', visto');
      seen.innerHTML = ICON.check;
      seen.dataset.text = 'Visto';
      main.querySelector('.hbo-art').append(seen);
    }
    const q = movie ? qualityBadge(movie) : '';
    if (q && !entry.resume) {
      const qb = document.createElement('span');
      qb.className = 'hbo-quality';
      qb.setAttribute('aria-hidden', 'true');
      qb.dataset.text = q;
      main.querySelector('.hbo-art').append(qb);
    }
    main.addEventListener('click', () => {
      if (series) window.noctraOpenEpisodes?.(series[0].seriesName, series);
      else if (entry.resume && window.noctraWatchState?.resume) window.noctraWatchState.resume(movie);
      else if (typeof window.openDetail === 'function') window.openDetail(movie);
      else if (typeof openDetail === 'function') openDetail(movie);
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
        const detail = () => (typeof openDetail === 'function' ? openDetail(movie) : null);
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
      if (entry.resume) {
        const drop = document.createElement('button');
        drop.type = 'button'; drop.className = 'hbo-mini hbo-mini--drop';
        drop.setAttribute('aria-label', 'Quitar de Continuar viendo: ' + name);
        drop.title = 'Quitar de Continuar viendo';
        drop.innerHTML = ICON.close;
        drop.addEventListener('click', e => {
          e.stopPropagation();
          window.noctraWatchState?.clearProgress?.(movie.fileId, { remote: true });
          scheduleRails();
        });
        actions.append(drop);
      }
      wrap.append(actions);
    } else if (series?.length) {
      const actions = document.createElement('div');
      actions.className = 'hbo-tile-actions';
      const save = document.createElement('button');
      save.type = 'button'; save.className = 'hbo-mini hbo-mini--save';
      const first = series[0];
      const paintSave = () => {
        save.innerHTML = first.saved ? ICON.check : ICON.plus;
        save.setAttribute('aria-label', (first.saved ? 'Quitar de Mi lista: ' : 'Añadir a Mi lista: ') + name);
        save.classList.toggle('is-on', Boolean(first.saved));
      };
      paintSave();
      save.addEventListener('click', e => {
        e.stopPropagation();
        cloud()?.saveFavorite?.(first);
        paintSave();
        scheduleRails();
      });
      actions.append(save);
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
      ...[...seriesMap.values()].filter(list => list.some(m => m.saved)).map(series => ({ series }))
    ];
    push(rail('Mi lista', saved));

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
    return all.length + '|' + all.map(m => (m.fileId || m.id) + (m.saved ? '*' : '') + (m.watched ? '~' : '')).join(',') + '|' + progressList().map(p => p.fileId + ':' + Math.round(p.position / 30)).join(',');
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

  /* ───────── Páginas de título y de serie (pantalla completa) ───────── */
  const fmtDuration = v => {
    const n = Math.round(Number(v));
    if (!(n > 0)) return '';
    return n >= 60 ? Math.floor(n / 60) + ' h ' + (n % 60 ? (n % 60) + ' min' : '').trim() : n + ' min';
  };
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  const BACK_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  function chips(parts) {
    const wrap = el('div', 'hbo-chips');
    parts.filter(Boolean).forEach(p => wrap.append(el('span', 'hbo-chip' + (p.cls ? ' ' + p.cls : ''), esc(p.text || p))));
    return wrap;
  }
  function facts(rows) {
    const dl = el('dl', 'hbo-facts');
    rows.filter(r => r[1]).forEach(([k, v]) => { dl.append(el('dt', null, esc(k)), el('dd', null, esc(v))); });
    return dl;
  }
  function pageHero(src, copyNodes) {
    const hero = el('div', 'hbo-page-hero');
    if (src) {
      const img = el('img', 'hbo-page-backdrop');
      img.alt = ''; img.src = src;
      img.addEventListener('error', () => img.remove());
      hero.append(img);
    }
    const copy = el('div', 'hbo-page-copy');
    copy.append(...copyNodes);
    hero.append(copy);
    return hero;
  }
  function pageClose(dlg, original) {
    const btn = el('button', 'hbo-page-close', BACK_ICON + '<span>Volver</span>');
    btn.type = 'button';
    btn.setAttribute('aria-label', 'Cerrar y volver');
    btn.addEventListener('click', () => { if (original) original.click(); else dlg.close(); });
    return btn;
  }

  const detail = $('#detail-content');
  const detailDlg = $('#details');
  if (detail) {
    new MutationObserver(() => {
      let m = null;
      try { m = typeof active !== 'undefined' ? active : null; } catch { m = null; }
      const art = detail.querySelector('.detail-art');
      if (!art || !m || art.dataset.hbo) return;
      art.dataset.hbo = '1';

      const title = detail.querySelector(':scope > h2');
      const desc = detail.querySelector(':scope > .detail-desc');
      const row = detail.querySelector(':scope > .button-row');
      const notice = detail.querySelector(':scope > .notice');
      const recs = detail.querySelector(':scope > .detail-recommendations');
      const bottom = detail.querySelector(':scope > .detail-bottom');
      const closeOrig = art.querySelector('.close');

      const wide = safeImg(m.backdrop, 'w1280') || safeImg(m.poster, 'w780');
      const play = row?.querySelector('#play-movie');
      if (play) play.innerHTML = ICON.play + '<span>Reproducir</span>';
      const save = row?.querySelector('#save-movie');
      if (save) {
        const paint = () => { save.classList.add('hbo-round'); save.innerHTML = (m.saved ? ICON.check : ICON.plus) + '<span class="hbo-sr">Mi lista</span>'; };
        paint();
        save.addEventListener('click', () => setTimeout(() => { paint(); scheduleRails(); syncHeroSave(); }, 0));
      }
      if (row && m.fileId && cloud()?.setWatched) {
        const seen = el('button', 'secondary hbo-round hbo-seen-btn');
        seen.type = 'button';
        const paintSeen = () => {
          const on = Boolean(cloud().isWatched(m));
          seen.innerHTML = ICON.check + '<span class="hbo-sr">' + (on ? 'Marcar como pendiente' : 'Marcar como visto') + '</span>';
          seen.setAttribute('aria-label', on ? 'Marcar como pendiente' : 'Marcar como visto');
          seen.title = on ? 'Visto · pulsa para marcar como pendiente' : 'Marcar como visto';
          seen.classList.toggle('is-on', on);
          seen.setAttribute('aria-pressed', String(on));
        };
        paintSeen();
        seen.addEventListener('click', async () => { await cloud().setWatched(m, !cloud().isWatched(m)); paintSeen(); });
        row.append(seen);
      }
      const rating = Number(m.rating) > 0 ? '★ ' + Number(m.rating).toFixed(1) : '';
      const quality = Array.isArray(m.variants) && m.variants.length ? (m.variants.length + 1) + ' versiones' : '';
      const copy = [];
      if (title) copy.push(title);
      copy.push(chips([m.year && String(m.year), rating && { text: rating, cls: 'is-rating' }, fmtDuration(m.duration), m.genre && m.genre !== 'Otros' ? m.genre : '', qualityBadge(m), quality]));
      if (desc) { desc.classList.add('hbo-clamp'); copy.push(desc); }
      if (row) copy.push(row);
      const hero = pageHero(wide, copy);
      const page = el('div', 'hbo-page');
      const body = el('div', 'hbo-page-body');
      const about = el('section', 'hbo-about');
      about.append(el('h3', null, 'Acerca de'));
      const full = el('p', 'hbo-about-text', esc(m.description || 'Sin sinopsis disponible por ahora.'));
      about.append(full, facts([
        ['Género', m.genre], ['Año', m.year && String(m.year)], ['Duración', fmtDuration(m.duration)],
        ['Calificación', Number(m.rating) > 0 ? Number(m.rating).toFixed(1) + ' / 10' : ''],
        ['Versiones', quality]
      ]));
      body.append(about);
      if (recs) {
        let h = recs.querySelector('h3');
        if (h) h.textContent = 'Más títulos como este';
        body.append(recs);
      }
      if (notice) body.append(notice);
      if (bottom) body.append(bottom);
      page.append(hero, body, pageClose(detailDlg, closeOrig));
      closeOrig?.remove();
      art.remove();
      detail.replaceChildren(page);
    }).observe(detail, { childList: true });
  }

  /* Selector de temporada desplegable (reutiliza los botones originales) */
  function seasonPicker(tabs) {
    const wrap = el('div', 'hbo-season-picker');
    tabs.classList.add('hbo-season-source');
    const buttons = () => [...tabs.querySelectorAll('button')];
    const labelOf = b => b.textContent.trim();
    const current = () => buttons().find(b => b.classList.contains('is-current') || b.getAttribute('aria-selected') === 'true') || buttons()[0];
    const trigger = el('button', 'hbo-season-btn', '<span class="hbo-season-label"></span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>');
    trigger.type = 'button';
    trigger.setAttribute('aria-haspopup', 'listbox');
    trigger.setAttribute('aria-expanded', 'false');
    const menu = el('ul', 'hbo-season-menu');
    menu.setAttribute('role', 'listbox');
    menu.hidden = true;
    const close = (focus) => { menu.hidden = true; trigger.setAttribute('aria-expanded', 'false'); wrap.classList.remove('is-open'); if (focus) trigger.focus(); };
    const paint = () => {
      const cur = current();
      trigger.querySelector('.hbo-season-label').textContent = cur ? labelOf(cur) : 'Temporadas';
      [...menu.children].forEach((li, i) => {
        const on = buttons()[i] === cur;
        li.setAttribute('aria-selected', String(on));
        li.classList.toggle('is-on', on);
      });
    };
    const build = () => {
      menu.replaceChildren(...buttons().map(b => {
        const li = el('li', 'hbo-season-item', '<span>' + esc(labelOf(b)) + '</span>' + ICON.check);
        li.setAttribute('role', 'option');
        li.tabIndex = -1;
        const pick = () => { b.click(); close(true); setTimeout(paint, 0); };
        li.addEventListener('click', pick);
        li.addEventListener('keydown', e => {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); }
          if (e.key === 'ArrowDown') { e.preventDefault(); li.nextElementSibling?.focus(); }
          if (e.key === 'ArrowUp') { e.preventDefault(); li.previousElementSibling?.focus(); }
          if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); }
        });
        return li;
      }));
      paint();
      wrap.classList.toggle('is-single', buttons().length < 2);
    };
    trigger.addEventListener('click', () => {
      if (buttons().length < 2) return;
      const open = menu.hidden;
      if (open) { menu.hidden = false; trigger.setAttribute('aria-expanded', 'true'); wrap.classList.add('is-open'); (menu.querySelector('.is-on') || menu.firstElementChild)?.focus(); }
      else close();
    });
    trigger.addEventListener('keydown', e => { if (e.key === 'ArrowDown' && menu.hidden) { e.preventDefault(); trigger.click(); } });
    document.addEventListener('pointerdown', e => { if (!menu.hidden && !wrap.contains(e.target)) close(); });
    new MutationObserver(() => { if (menu.children.length !== buttons().length) build(); else paint(); }).observe(tabs, { attributes: true, subtree: true, childList: true, attributeFilter: ['class', 'aria-selected'] });
    wrap.append(trigger, menu, tabs);
    build();
    return wrap;
  }

  /* Pantalla de episodios de una serie */
  function seriesItemsFor(name) {
    return catalog().filter(m => m.seriesName && ((m.seriesTitle || m.seriesName) === name || m.seriesName === name));
  }
  function transformEpisodes(dlg) {
    const head = dlg.querySelector(':scope > .noctra-series-dialog-head');
    if (!head || dlg.dataset.hboBuilt === '1' && dlg.querySelector('.hbo-page')) return;
    const name = head.querySelector('h2')?.textContent?.trim() || '';
    const items = seriesItemsFor(name);
    const featured = items.find(m => m.backdrop) || items.find(m => m.poster) || {};
    const src = safeImg(featured.backdrop, 'w1280') || safeImg(featured.poster, 'w780');
    const overview = dlg.querySelector(':scope > .noctra-series-overview');
    const metaP = overview?.querySelector('.noctra-series-meta');
    const descP = overview ? [...overview.querySelectorAll('p')].find(p => !p.classList.contains('noctra-series-meta')) : null;
    const tabs = dlg.querySelector(':scope > .noctra-season-tabs');
    const list = dlg.querySelector(':scope > .episode-list');
    const closeOrig = head.querySelector('.close');
    const h2 = head.querySelector('h2');
    const seasons = tabs ? tabs.children.length : 0;
    const play = el('button', 'primary hbo-series-play', ICON.play + '<span>Reproducir</span>');
    play.type = 'button';
    play.addEventListener('click', () => {
      const entries = [...dlg.querySelectorAll('.noctra-episode-play')];
      const started = entries.find(b => b.querySelector('.noctra-episode-progress > span'));
      (started || entries[0])?.click();
    });
    const rating = Number(featured.rating) > 0 ? '★ ' + Number(featured.rating).toFixed(1) : '';
    const copy = [h2, chips([featured.year && String(featured.year), rating && { text: rating, cls: 'is-rating' }, seasons ? seasons + (seasons === 1 ? ' temporada' : ' temporadas') : '', items.length ? items.length + ' episodios' : '', featured.genre && featured.genre !== 'Otros' ? featured.genre : ''])];
    if (descP) { descP.classList.add('hbo-clamp'); copy.push(descP); }
    copy.push(el('div', 'button-row')); copy[copy.length - 1].append(play);
    if (items.length) {
      const first = items[0];
      const saveSeries = el('button', 'secondary hbo-round');
      saveSeries.type = 'button';
      const paintSaved = () => {
        saveSeries.innerHTML = (first.saved ? ICON.check : ICON.plus) + '<span class="hbo-sr">Mi lista</span>';
        saveSeries.setAttribute('aria-label', first.saved ? 'Quitar de Mi lista' : 'Añadir a Mi lista');
        saveSeries.classList.toggle('is-on', Boolean(first.saved));
      };
      paintSaved();
      saveSeries.addEventListener('click', () => { cloud()?.saveFavorite?.(first); paintSaved(); scheduleRails(); });
      copy[copy.length - 1].append(saveSeries);
    }
    const hero = pageHero(src, copy);
    const page = el('div', 'hbo-page hbo-page--series');
    const body = el('div', 'hbo-page-body');
    const bar = el('div', 'hbo-episodes-bar');
    bar.append(el('h3', null, 'Episodios'));
    if (tabs) bar.append(seasonPicker(tabs));
    if (cloud()?.setWatched) {
      const markSeason = el('button', 'secondary hbo-mark-season');
      markSeason.type = 'button';
      const rows = () => [...dlg.querySelectorAll('.noctra-episode-entry[data-file-id]')];
      const paintMark = () => {
        const all = rows().length > 0 && rows().every(r => r.classList.contains('is-watched'));
        markSeason.textContent = all ? 'Marcar temporada como pendiente' : 'Marcar temporada como vista';
        markSeason.hidden = rows().length === 0;
      };
      markSeason.addEventListener('click', () => {
        const all = rows().every(r => r.classList.contains('is-watched'));
        const ids = new Set(rows().map(r => r.dataset.fileId));
        cloud().setWatched(catalog().filter(m => ids.has(String(m.fileId))), !all);
      });
      document.addEventListener('noctra:watched-changed', paintMark);
      if (list) new MutationObserver(paintMark).observe(list, { childList: true });
      setTimeout(paintMark, 0);
      bar.append(markSeason);
    }
    body.append(bar);
    if (list) body.append(list);
    page.append(hero, body, pageClose(dlg, closeOrig));
    dlg.replaceChildren(page);
    dlg.dataset.hboBuilt = '1';
    // El resto de nodos originales (eyebrow, encabezados duplicados) ya no se usan.
  }
  function watchEpisodes() {
    const dlg = document.getElementById('episodes-dialog');
    if (!dlg) return false;
    dlg.classList.add('hbo-fullpage');
    new MutationObserver(() => {
      if (dlg.querySelector(':scope > .noctra-series-dialog-head')) { try { transformEpisodes(dlg); } catch (e) { console.warn('ANTOO PELIS episodios:', e); } }
    }).observe(dlg, { childList: true });
    return true;
  }
  if (!watchEpisodes()) {
    const wait = new MutationObserver(() => { if (watchEpisodes()) wait.disconnect(); });
    wait.observe(body, { childList: true });
  }
  detailDlg?.classList.add('hbo-fullpage');

  /* ───────── Navegación: Inicio · Películas · Series · Mi lista ───────── */
  const headerNav = $('#noctra-app > header nav');
  const navLibrary = headerNav?.querySelector('[data-page="library"]');
  let navSeries = null;
  if (navLibrary) {
    navLibrary.innerHTML = 'Películas<span id="count" hidden></span>';
    navSeries = document.createElement('button');
    navSeries.type = 'button';
    navSeries.className = 'nav hbo-nav-series';
    navSeries.dataset.page = 'library';
    navSeries.textContent = 'Series';
    navLibrary.after(navSeries);
    navSeries.addEventListener('click', () => setTimeout(() => document.querySelector('.media-tabs [data-kind="series"]')?.click(), 0));
  }
  // Móvil: «Series» ocupa el lugar de «Actualizar» (que pasa al perfil).
  const refreshBtn = $('#antoo-refresh');
  let mobileSeries = null;
  if (refreshBtn) {
    mobileSeries = document.createElement('button');
    mobileSeries.type = 'button';
    mobileSeries.className = 'noctra-mobile-link hbo-mobile-series';
    mobileSeries.innerHTML = '<span aria-hidden="true" class="noctra-mobile-icon">' + ICON.tv + '</span><span>Series</span>';
    const libMobile = $('[data-mobile-page="library"]');
    refreshBtn.replaceWith(mobileSeries);
    if (libMobile) libMobile.after(mobileSeries);
    mobileSeries.addEventListener('click', () => {
      document.querySelector('header nav [data-page="library"]')?.click();
      setTimeout(() => document.querySelector('.media-tabs [data-kind="series"]')?.click(), 0);
    });
  }
  function syncNav() {
    const home = body.classList.contains('antoo-home-page');
    const seriesView = !home && window.noctraMediaCategory === 'series';
    const listView = !home && headerNav?.querySelector('[data-page="list"]')?.classList.contains('active');
    if (navLibrary && navSeries) {
      const libActive = !home && !listView && !seriesView;
      navLibrary.classList.toggle('active', libActive);
      navSeries.classList.toggle('active', !home && !listView && seriesView);
    }
    if (mobileSeries) {
      mobileSeries.classList.toggle('active', !home && !listView && seriesView);
      const lib = $('[data-mobile-page="library"]');
      if (lib && seriesView) { lib.classList.remove('active'); lib.removeAttribute('aria-current'); }
    }
    body.classList.toggle('hbo-view-list', Boolean(listView));
    body.classList.toggle('hbo-view-series', Boolean(seriesView));
  }
  if (headerNav) new MutationObserver(syncNav).observe(headerNav, { attributes: true, subtree: true, attributeFilter: ['class'] });
  new MutationObserver(syncNav).observe(body, { attributes: true, attributeFilter: ['class'] });
  if (grid) new MutationObserver(syncNav).observe(grid, { childList: true });

  /* Al abrir una pantalla o diálogo, el fondo no debe desplazarse */
  const lockRoot = document.documentElement;
  const syncLock = () => lockRoot.classList.toggle('hbo-lock', Boolean(document.querySelector('dialog[open]')));
  new MutationObserver(syncLock).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['open'] });
  syncLock();

  /* Géneros: solo los que existen en la sección actual */
  function syncGenres() {
    const series = window.noctraMediaCategory === 'series';
    const pool = catalog().filter(m => (series ? m.seriesName : !m.seriesName));
    const present = new Set(pool.map(m => (m.genre || 'Otros').trim() || 'Otros'));
    $$('#filters [data-genre]').forEach(c => {
      const g = c.dataset.genre;
      c.hidden = g !== 'Todas' && !present.has(g);
    });
    const f = $('#filters');
    if (f) f.hidden = present.size < 2;
  }
  if (grid) new MutationObserver(syncGenres).observe(grid, { childList: true });

  /* Perfil: acciones (en móvil es el único sitio de Salir y Administrar) */
  function enhanceProfile(modal) {
    if (!modal || modal.querySelector('.hbo-profile-actions')) return;
    const user = cloud()?.user;
    if (!user) return;
    const head = modal.querySelector('.antoo-profile-head');
    if (head) {
      head.append(el('p', 'hbo-profile-role', (cloud()?.profile ? user.username + ' · ' : '') + (user.role === 'admin' ? 'Administrador' : 'Miembro')));
      const saved = catalog().filter(m => m.saved && !m.seriesName).length;
      const going = progressList().length;
      const stats = el('div', 'hbo-profile-stats');
      stats.innerHTML = '<div><strong>' + saved + '</strong><span>En Mi lista</span></div><div><strong>' + going + '</strong><span>En progreso</span></div>';
      head.append(stats);
    }
    const actions = el('div', 'hbo-profile-actions');
    const add = (label, fn, cls) => { const b = el('button', cls || 'secondary', label); b.type = 'button'; b.addEventListener('click', fn); actions.append(b); };
    if (window.noctraProfiles?.enabled) {
      add('Cambiar de perfil', () => window.noctraProfiles.switchProfile());
      add('Administrar perfiles', () => window.noctraProfiles.manageProfiles());
    }
    if (user.role === 'admin') add('Administrar', () => { modal.close(); [...document.querySelectorAll('.noctra-userbar button')].find(b => /Administrar/i.test(b.textContent))?.click(); });
    add('Sugerir un título', () => { modal.close(); $('#suggest-open')?.click(); });
    add('Cambiar contraseña', () => { modal.close(); cloud()?.changePassword?.(); });
    add('Actualizar página', () => location.reload());
    add('Cerrar sesión', () => cloud()?.logout?.(), 'primary hbo-logout');
    modal.append(actions);
  }
  const bodyWatch = new MutationObserver(() => {
    const modal = document.getElementById('antoo-profile-dialog');
    if (!modal || modal.dataset.hboWatch) return;
    modal.dataset.hboWatch = '1';
    new MutationObserver(() => enhanceProfile(modal)).observe(modal, { childList: true });
    enhanceProfile(modal);
  });
  bodyWatch.observe(body, { childList: true });

  /* Invitación a sugerir títulos al final del inicio */
  const strip = el('div', 'hbo-suggest-strip', '<p>¿No encuentras algo que quieres ver?</p>');
  const stripBtn = el('button', 'secondary', ICON.plus + '<span>Sugerir un título</span>');
  stripBtn.type = 'button';
  stripBtn.addEventListener('click', () => $('#suggest-open')?.click());
  strip.append(stripBtn);
  rails.after(strip);
  new MutationObserver(() => { strip.hidden = rails.hidden; }).observe(rails, { attributes: true, attributeFilter: ['hidden'] });
  strip.hidden = true;

  /* Formulario de sugerencias: tipo como selector visual y contador de comentario */
  (() => {
    const form = $('#suggestion-form');
    if (!form || form.dataset.hbo) return;
    form.dataset.hbo = '1';
    const select = form.elements.type;
    if (select) {
      const seg = el('div', 'hbo-seg');
      seg.setAttribute('role', 'radiogroup');
      seg.setAttribute('aria-label', 'Tipo de título');
      [['movie', 'Película', ICON.film], ['tv', 'Serie', ICON.tv]].forEach(([value, label, icon]) => {
        const b = el('button', null, icon + '<span>' + label + '</span>');
        b.type = 'button'; b.dataset.value = value; b.setAttribute('role', 'radio');
        b.addEventListener('click', () => { select.value = value; paint(); });
        seg.append(b);
      });
      const paint = () => seg.querySelectorAll('button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.value === select.value)));
      select.closest('label').classList.add('hbo-seg-source');
      (select.closest('.form-row') || select.closest('label')).before(seg);
      form.addEventListener('reset', () => setTimeout(paint));
      paint();
    }
    const note = form.elements.note;
    if (note) {
      const count = el('small', 'hbo-count', '0 / ' + (note.maxLength || 500));
      note.closest('label').append(count);
      const upd = () => { count.textContent = note.value.length + ' / ' + (note.maxLength || 500); };
      note.addEventListener('input', upd);
      form.addEventListener('reset', () => setTimeout(upd));
    }
  })();

  syncNav(); syncGenres();

  // Cierra el menú del buscador al pulsar fuera en móvil.
  document.addEventListener('pointerdown', e => {
    if (searchBox && !searchBox.contains(e.target) && document.activeElement === searchInput && !searchInput.value) searchInput.blur();
  });
})();
