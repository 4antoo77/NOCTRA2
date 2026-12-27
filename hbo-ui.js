/* ANTOO · El inicio: filas de títulos, lo que acompaña a la portada y el estado de la cabecera. */
(() => {
  'use strict';
  const { el, icon, image, plural, timeLeft, toggle } = window.antooUI;
  const $ = (selector) => document.querySelector(selector);
  const body = document.body, hero = $('#hero'), search = $('#search'), player = $('#player');
  const cloud = () => window.noctraCloud, progress = () => window.noctraWatchState;

  // ── Cabecera y fondo ──
  const onScroll = () => body.classList.toggle('hbo-scrolled', window.scrollY > 24);
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();
  // Con un diálogo abierto, la página de detrás no se desplaza.
  new MutationObserver(() => {
    document.documentElement.classList.toggle('hbo-lock', Boolean($('dialog[open]')));
    document.documentElement.classList.toggle('hbo-cover', Boolean($('.hbo-fullpage[open], #player[open]')));
  }).observe(body, { subtree: true, attributes: true, attributeFilter: ['open'] });
  $('.skip-link').addEventListener('click', (event) => {
    event.preventDefault();
    $('#contenido').focus();
  });
  // Barra inferior del móvil: las mismas secciones que la cabecera, y el buscador.
  for (const button of document.querySelectorAll('[data-mobile-page]')) {
    button.addEventListener('click', () => {
      if (button.dataset.mobilePage !== 'search') return window.antooOpenSection(button.dataset.mobilePage);
      // Dentro del mismo toque: si no, el móvil no abre el teclado.
      search.focus({ preventScroll: true });
      search.select();
    });
  }
  // Los dibujos propios que falten no dejan un icono roto.
  document.addEventListener('error', ({ target }) => {
    if (target?.tagName === 'IMG' && target.getAttribute('src')?.includes('/assets/')) target.style.opacity = '0';
  }, true);
  // Tocar fuera cierra el teclado si no se llegó a escribir nada.
  document.addEventListener('pointerdown', (event) => {
    if (document.activeElement === search && !search.value && !event.target.closest('.noctra-global-search')) search.blur();
  });

  // ── Fichas de las filas ──
  // Una entrada es { movie } o { series, name }. En «Continuar viendo», { movie, resume } es algo a medias
  // y { movie, next } el episodio que sigue al último visto.
  const keyOf = (entry) => (entry.series ? 's:' + entry.name : 'm:' + (entry.movie.fileId || entry.movie.id));
  const clock = (seconds) => {
    const h = Math.floor(seconds / 3600), rest = Math.floor(seconds % 3600);
    const pad = (n) => String(n).padStart(2, '0');
    return (h ? h + ':' + pad(Math.floor(rest / 60)) : Math.floor(rest / 60)) + ':' + pad(rest % 60);
  };

  function picture(info, wide, name) {
    const src = wide ? image(info.backdrop, 'w780') || image(info.poster, 'w780') : image(info.poster, 'w500');
    const fallback = () => el('span', { class: 'hbo-art-fallback', text: name });
    if (!src) return fallback();
    const base = wide && image(info.backdrop) ? info.backdrop : info.poster;
    return el('img', {
      src, alt: '', loading: 'lazy', decoding: 'async',
      // Cada pantalla descarga solo el tamaño que necesita.
      srcset: /^https:\/\/image\.tmdb\.org\//.test(src) && (wide ? [300, 780, 1280] : [342, 500, 780]).map((w) => image(base, 'w' + w) + ' ' + w + 'w').join(', '),
      sizes: wide ? '(max-width: 700px) 232px, 23vw' : '(max-width: 700px) 132px, 13.4vw',
      onerror: (event) => event.target.replaceWith(fallback())
    });
  }

  function tile(entry) {
    const { movie, series } = entry, info = window.antooCatalog.info(entry);
    const wide = Boolean(entry.resume || entry.next), episode = wide && movie.seriesName;
    const name = episode ? movie.seriesTitle || movie.seriesName : info.title;
    const openPage = () => (episode ? window.noctraOpenEpisodes(movie.seriesName, window.noctraSeries.items(movie.seriesName)) : window.antooCatalog.open(entry));
    const play = () => {
      if (series) return window.noctraSeries.play(window.noctraSeries.resumePoint(entry.name).media, { from: 'series' });
      if (entry.resume) return progress().resume(movie);
      if (entry.next) return window.noctraSeries.play(movie);
      window.noctraPlayerFullscreen?.setReturnInfo?.(openPage);
      return cloud().play(movie);
    };
    const mini = (kind, sign, label, onclick) => el('button', {
      class: 'hbo-mini hbo-mini--' + kind, type: 'button', title: label, 'aria-label': label + ': ' + name, html: icon(sign), onclick
    });

    const art = el('span', { class: 'hbo-art' }, picture(info, wide, name));
    const note = el('small'), marks = el('span', { class: 'hbo-marks', 'aria-hidden': 'true' });
    const main = el('button', {
      class: 'hbo-tile-main', type: 'button', dataset: movie?.fileId ? { fileId: movie.fileId } : {},
      onclick: () => (wide ? play() : openPage())
    }, art, el('span', { class: 'hbo-tile-info' }, el('strong', { text: name }), ' ', note));
    art.append(marks);
    // Al apuntar a un título se prepara el reproductor, así arranca antes.
    if (movie) {
      const warm = () => window.antooUniversalPlayer?.preload?.(movie);
      main.addEventListener('pointerenter', warm, { once: true });
      main.addEventListener('focus', warm, { once: true });
    }

    const save = !wide && toggle({
      name: 'Mi lista: ' + name, compact: true, read: () => (movie || series[0]).saved, change: () => cloud().saveFavorite(movie || series[0]),
      off: { icon: 'plus', hint: 'Añadir a Mi lista' }, on: { icon: 'check', hint: 'Quitar de Mi lista' }
    });
    if (save) save.className = 'hbo-mini hbo-mini--save';
    const actions = wide
      ? [mini('info', 'info', 'Más información', openPage), mini('drop', 'close', 'Quitar de Continuar viendo', () => drop(entry))]
      : [mini('play', 'play', 'Reproducir', play), save];

    const node = el('div', { class: 'hbo-tile' + (wide ? ' hbo-tile--wide hbo-tile--resume' : ''), role: 'listitem', dataset: { key: keyOf(entry) } },
      main, el('div', { class: 'hbo-tile-actions' }, actions));
    node.preview = () => {
      const next = series && window.noctraSeries.resumePoint(entry.name);
      const started = next ? next.mode === 'resume' : Boolean(progress()?.entry(movie));
      return { entry, openPage, play, playText: started ? 'Reanudar' : 'Reproducir' };
    };
    node.kind = wide ? (entry.resume ? 'resume' : 'next') : 'title';
    node.repaint = () => {
      const saved = movie && progress()?.entry(movie), now = window.antooCatalog.info(entry);
      const code = episode ? window.noctraSeries.code(movie) || movie.episodeTitle : '';
      const text = entry.next ? 'Siguiente ' + (code || 'episodio')
        : entry.resume ? [code, timeLeft(saved)].filter(Boolean).join(' · ') || 'A medias'
          : series ? 'Serie · ' + plural(series.length, 'episodio', 'episodios')
            : [now.year, now.genre !== 'Otros' && now.genre].filter(Boolean).join(' · ');
      note.textContent = text;
      const badge = entry.resume && saved ? 'Reanudar · ' + clock(saved.position) : entry.next ? 'Reproducir' : '';
      marks.replaceChildren(...[
        badge && el('span', { class: 'hbo-resume-badge', dataset: { text: badge }, html: icon('play') }),
        !wide && now.watched && el('span', { class: 'hbo-seen', dataset: { text: 'Visto' }, html: icon('check') })
      ].filter(Boolean));
      art.querySelector('.noctra-card-progress')?.remove();
      const bar = movie && progress()?.progressElement(movie, 'noctra-card-progress');
      if (bar) art.append(bar);
      main.setAttribute('aria-label', [name, text, badge, !wide && now.watched && 'visto'].filter(Boolean).join(', '));
      if (save) save.paint();
    };
    node.repaint();
    return node;
  }

  // ── Filas ──
  // Coloca los nodos en orden tocando solo lo que cambia: así no se pierden el foco ni la posición de cada fila.
  function place(parent, nodes) {
    for (const child of [...parent.children]) if (!nodes.includes(child)) child.remove();
    nodes.forEach((node, i) => {
      if (parent.children[i] !== node) parent.insertBefore(node, parent.children[i] || null);
    });
  }

  function rail(name, entries, { more = null, limit = 24, heading = 'h2' } = {}) {
    const track = el('div', { class: 'hbo-rail-track', role: 'list' });
    const arrow = (step) => el('button', {
      class: 'hbo-rail-arrow hbo-rail-arrow--' + (step < 0 ? 'prev' : 'next'), type: 'button', tabindex: '-1',
      'aria-label': step < 0 ? 'Anteriores' : 'Siguientes', html: icon(step < 0 ? 'left' : 'right'),
      onclick: () => track.scrollBy({ left: step * Math.max(240, track.clientWidth * 0.85), behavior: 'smooth' })
    });
    const wrap = el('div', { class: 'hbo-rail-wrap at-start' }, arrow(-1), track, arrow(1));
    const edges = () => {
      wrap.classList.toggle('at-start', track.scrollLeft <= 2);
      wrap.classList.toggle('at-end', track.scrollLeft >= track.scrollWidth - track.clientWidth - 2);
    };
    track.addEventListener('scroll', edges, { passive: true });
    wrap.addEventListener('pointerenter', edges);

    const all = el('button', { class: 'hbo-tile-all', type: 'button', onclick: () => more() });
    const allTile = el('div', { class: 'hbo-tile hbo-tile--all', role: 'listitem' }, all);
    const node = el('section', { class: 'hbo-rail', 'aria-label': name },
      el('div', { class: 'hbo-rail-head' },
        el(heading, { class: 'hbo-rail-title', text: name }),
        more && el('button', { class: 'hbo-rail-more', type: 'button', 'aria-label': 'Ver todo: ' + name, html: '<span>Ver todo</span>' + icon('right'), onclick: () => more() })),
      wrap);
    node.fill = (list) => {
      wrap.classList.toggle('hbo-rail-wrap--wide', Boolean(list[0]?.resume || list[0]?.next));
      const old = new Map([...track.children].map((child) => [child.dataset.key, child]));
      const tiles = list.slice(0, limit).map((entry) => {
        const kept = old.get(keyOf(entry)), kind = entry.resume ? 'resume' : entry.next ? 'next' : 'title';
        if (kept?.kind !== kind) return tile(entry);
        kept.repaint();
        return kept;
      });
      all.textContent = 'Ver los ' + list.length;
      if (more && list.length > limit) tiles.push(allTile);
      place(track, tiles);
    };
    node.fill(entries);
    return node;
  }
  window.antooRails = { rail };

  // ── Continuar viendo ──
  // El siguiente episodio de cada serie se apunta aquí para saber cuándo tocó y si se quitó de la fila.
  const nextKey = () => 'noctra2.next-up.' + (cloud()?.scope || 'x');
  const readNext = () => {
    try { return JSON.parse(localStorage.getItem(nextKey())); } catch { return null; }
  };
  const writeNext = (value) => {
    try { localStorage.setItem(nextKey(), JSON.stringify(value)); } catch { /* sin almacenamiento solo se pierde el orden */ }
  };
  function drop(entry) {
    if (entry.resume) {
      progress().clearProgress(entry.movie.fileId, { remote: true });
    } else {
      const known = readNext() || {};
      known[entry.movie.seriesName] = { id: String(entry.movie.fileId), at: 0, hidden: true };
      writeNext(known);
    }
    refresh();
  }
  function continueWatching(series) {
    const byId = new Map(window.antooCatalog.items().map((m) => [String(m.fileId), m])), busy = new Set(), list = [];
    for (const saved of progress()?.entries() || []) {
      const movie = byId.get(String(saved.fileId));
      // De cada serie, solo lo último que se estaba viendo.
      if (!movie || (movie.seriesName && busy.has(movie.seriesName))) continue;
      if (movie.seriesName) busy.add(movie.seriesName);
      list.push({ movie, resume: true, at: Number(saved.updated) || 0 });
    }
    const stored = readNext(), known = stored || {};
    let changed = false;
    for (const { name, series: items } of series) {
      if (busy.has(name) || !items.some((m) => cloud().isWatched(m))) continue;
      const point = window.noctraSeries?.resumePoint(name);
      if (point?.mode !== 'next') continue;
      const id = String(point.media.fileId);
      if (known[name]?.id !== id) {
        // La primera vez no se sabe cuándo se vieron: van detrás de lo que está a medias.
        known[name] = { id, at: stored ? Date.now() : 0 };
        changed = true;
      }
      if (!known[name].hidden) list.push({ movie: point.media, next: true, at: known[name].at });
    }
    if (changed || !stored) writeNext(known);
    return list.sort((a, b) => b.at - a.at).slice(0, 20);
  }

  // ── Inicio ──
  const rails = el('div', { id: 'hbo-rails', hidden: true });
  const strip = el('div', { class: 'hbo-suggest-strip', hidden: true },
    el('p', { text: '¿No encuentras algo que quieres ver?' }),
    el('button', { class: 'secondary', type: 'button', html: icon('plus') + '<span>Sugerir un título</span>', onclick: () => $('#suggest-open').click() }));
  hero.after(rails, strip);

  const rows = new Map();
  function row(name, entries, more, options) {
    if (!entries.length) return null;
    if (rows.has(name)) rows.get(name).fill(entries);
    else rows.set(name, rail(name, entries, { more, ...options }));
    return rows.get(name);
  }
  function build(entries) {
    const { info } = window.antooCatalog;
    const films = entries.filter((e) => e.movie), series = entries.filter((e) => e.series), genres = new Map();
    for (const entry of films) {
      const { genre } = info(entry);
      genres.set(genre, [...(genres.get(genre) || []), entry]);
    }
    place(rails, [
      row('Continuar viendo', continueWatching(series)),
      row('Mi lista', entries.filter((e) => info(e).saved), () => window.antooOpenSection('list')),
      row('Series', series, () => window.antooOpenSection('series')),
      ...[...genres].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0], 'es'))
        .map(([genre, list]) => row(genre, list, () => window.antooOpenGenre(genre)))
    ].filter(Boolean));
  }

  let pending = 0;
  function refresh() {
    cancelAnimationFrame(pending);
    pending = 0;
    // Mientras se ve algo no se toca nada: se pone al día al cerrar el reproductor.
    if (!window.antooCatalog || player.open) return;
    const searching = Boolean(search.value.trim()), entries = window.antooCatalog.entries();
    const home = body.classList.contains('antoo-home-page') && !searching && entries.length > 0;
    body.classList.toggle('hbo-rails-on', home);
    body.classList.toggle('hbo-searching', searching);
    rails.hidden = strip.hidden = !home;
    if (home) {
      build(entries);
      heroSave.paint();
    }
  }
  const schedule = () => {
    pending ||= requestAnimationFrame(refresh);
  };
  window.antooHboRefresh = schedule;
  document.addEventListener('antoo:rendered', refresh);
  document.addEventListener('noctra:progress-changed', schedule);
  document.addEventListener('noctra:watched-changed', schedule);
  window.addEventListener('storage', schedule);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) schedule();
  });
  player.addEventListener('close', () => {
    schedule();
    window.antooSpotlight?.refresh();
  });

  // ── Portada: guardar y paginador ──
  const featured = () => window.antooSpotlight?.current();
  const heroSave = toggle({
    id: 'hero-feature-save', name: 'Mi lista', compact: true, read: () => featured()?.saved, change: () => cloud().saveFavorite(featured()),
    off: { icon: 'plus', hint: 'Añadir a Mi lista' }, on: { icon: 'check', hint: 'Quitar de Mi lista' }
  });
  heroSave.hidden = true;
  $('#hero-feature-save').replaceWith(heroSave);
  const pager = $('#hero-pager');
  hero.addEventListener('antoo:spotlight', ({ detail: { index, total, movie } }) => {
    heroSave.hidden = !movie;
    heroSave.paint();
    pager.hidden = total < 2;
    if (pager.children.length !== total) {
      pager.replaceChildren(...Array.from({ length: total }, (_, i) =>
        el('button', { type: 'button', 'aria-label': 'Destacado ' + (i + 1) + ' de ' + total, html: '<i></i>', onclick: () => window.antooSpotlight.show(i) })));
    }
    [...pager.children].forEach((button, i) => {
      button.classList.toggle('active', i === index);
      if (i === index) button.setAttribute('aria-current', 'true');
      else button.removeAttribute('aria-current');
    });
    // Vuelve a empezar la línea que marca el tiempo de cada película.
    pager.classList.remove('tick');
    void pager.offsetWidth;
    pager.classList.add('tick');
  });
})();
