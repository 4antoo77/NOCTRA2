/* ANTOO PELIS · mejoras de interfaz: búsqueda con sugerencias, vista previa al pasar el mouse,
 * filtros recordados, apariencia (tema y tamaño de letra), instalación como app, estados vacíos,
 * aviso de conexión y navegación con teclado/control remoto. Se carga tras iniciar sesión.
 */
(() => {
  'use strict';
  const $ = s => document.querySelector(s);
  const $$ = s => [...document.querySelectorAll(s)];
  const cloud = () => window.noctraCloud;
  const catalog = () => (cloud()?.movies || []).filter(m => m && (m.fileId || m.id) && m.title);
  const mk = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };
  const get = key => {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  };
  const set = (key, value) => {
    try {
      value == null ? localStorage.removeItem(key) : localStorage.setItem(key, value);
    } catch {
      /* sin almacenamiento: la preferencia vale solo para esta visita */
    }
  };
  const tmdb = (url, size) =>
    String(url || '').replace(/^(https:\/\/image\.tmdb\.org\/t\/p\/)(?:w\d+|h\d+|original)\//, '$1' + size + '/');
  const img = (url, size) => {
    const clean = typeof window.antooPosterHD === 'function' ? window.antooPosterHD(url) : '';
    return clean ? tmdb(clean, size) : '';
  };
  const SVG = {
    search:
      '<svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="28" cy="28" r="16" fill="none" stroke="currentColor" stroke-width="3.5"/><path d="M40 40l16 16" stroke="currentColor" stroke-width="3.5" stroke-linecap="round"/><path d="M21 28h14" stroke="currentColor" stroke-width="3" stroke-linecap="round" opacity=".5"/></svg>',
    heart:
      '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M32 54S8 40 8 23a12 12 0 0 1 24-4 12 12 0 0 1 24 4c0 17-24 31-24 31z" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linejoin="round"/></svg>',
    film: '<svg viewBox="0 0 64 64" aria-hidden="true"><rect x="9" y="12" width="46" height="40" rx="5" fill="none" stroke="currentColor" stroke-width="3.5"/><path d="M21 12v40M43 12v40M9 26h12M9 38h12M43 26h12M43 38h12" fill="none" stroke="currentColor" stroke-width="3"/></svg>',
    offline:
      '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M14 44a12 12 0 0 1 3-23 16 16 0 0 1 30 4 10 10 0 0 1 1 19z" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linejoin="round"/><path d="M12 12l40 40" stroke="currentColor" stroke-width="3.5" stroke-linecap="round"/></svg>'
  };

  /* ───────── Búsqueda con sugerencias y atajo «/» ───────── */
  const input = $('#search');
  const box = $('.noctra-global-search');
  if (input && box) {
    const panel = mk('div', 'ux-suggest');
    panel.id = 'ux-suggest';
    panel.setAttribute('role', 'listbox');
    panel.setAttribute('aria-label', 'Sugerencias de búsqueda');
    panel.hidden = true;
    // Se cuelga del body (posición fija) para que la cabecera no lo recorte.
    document.body.append(panel);
    const anchor = () => {
      const r = box.getBoundingClientRect();
      const w = Math.min(380, innerWidth - 16);
      panel.style.width = w + 'px';
      panel.style.top = r.bottom + 8 + 'px';
      panel.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.right - w)) + 'px';
    };
    window.addEventListener('resize', anchor);
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-expanded', 'false');
    input.setAttribute('aria-controls', 'ux-suggest');
    input.setAttribute('aria-autocomplete', 'list');
    let results = [],
      at = -1,
      timer = 0;
    const close = () => {
      panel.hidden = true;
      input.setAttribute('aria-expanded', 'false');
      input.removeAttribute('aria-activedescendant');
      at = -1;
    };
    const open = entry => {
      close();
      input.blur();
      if (entry.series) window.noctraOpenEpisodes?.(entry.series[0].seriesName, entry.series);
      else if (typeof openDetail === 'function') openDetail(entry.movie);
    };
    const rank = (m, words) => {
      const title = (window.antooMatch ? m.seriesTitle || m.seriesName || m.title : m.title) || '';
      const t = String(title).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
      return words.every(w => t.startsWith(w)) ? 0 : words.every(w => t.includes(w)) ? 1 : 2;
    };
    function compute(term) {
      const words = String(term).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().split(/\s+/).filter(Boolean);
      if (!words.length || !window.antooMatch) return [];
      const seen = new Set(),
        out = [];
      for (const m of catalog()) {
        if (!window.antooMatch(m, term)) continue;
        const key = m.seriesName ? 's:' + m.seriesName : 'm:' + (m.fileId || m.id);
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ key, m, score: rank(m, words) });
      }
      out.sort((a, b) => a.score - b.score || String(a.m.title).localeCompare(String(b.m.title), 'es'));
      return out.slice(0, 7).map(({ m }) => {
        if (!m.seriesName) return { movie: m };
        return { series: catalog().filter(x => x.seriesName === m.seriesName) };
      });
    }
    function paint() {
      const term = input.value.trim();
      results = term.length >= 2 ? compute(term) : [];
      panel.replaceChildren();
      at = -1;
      if (!term || term.length < 2) return close();
      if (!results.length) {
        panel.append(mk('p', 'ux-suggest-empty', 'Sin resultados para «' + term + '».'));
      }
      results.forEach((entry, i) => {
        const m = entry.series ? entry.series.find(x => x.poster) || entry.series[0] : entry.movie;
        const name = entry.series ? m.seriesTitle || m.seriesName : m.title;
        const row = mk('button', 'ux-suggest-item');
        row.type = 'button';
        row.id = 'ux-suggest-' + i;
        row.setAttribute('role', 'option');
        const src = img(m.poster, 'w92');
        const thumb = mk('span', 'ux-suggest-thumb');
        if (src) {
          const im = document.createElement('img');
          im.alt = '';
          im.loading = 'lazy';
          im.src = src;
          im.addEventListener('error', () => im.remove());
          thumb.append(im);
        }
        const text = mk('span', 'ux-suggest-text');
        text.append(
          mk('strong', null, name),
          mk('small', null, entry.series ? 'Serie · ' + entry.series.length + ' episodios' : [m.year, m.genre].filter(Boolean).join(' · '))
        );
        row.append(thumb, text);
        row.addEventListener('mousedown', e => e.preventDefault());
        row.addEventListener('click', () => open(entry));
        panel.append(row);
      });
      anchor();
      panel.hidden = false;
      input.setAttribute('aria-expanded', 'true');
    }
    const mark = () => {
      [...panel.querySelectorAll('.ux-suggest-item')].forEach((r, i) => {
        r.classList.toggle('is-active', i === at);
        r.setAttribute('aria-selected', String(i === at));
        if (i === at) {
          input.setAttribute('aria-activedescendant', r.id);
          r.scrollIntoView({ block: 'nearest' });
        }
      });
    };
    input.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(paint, 120);
    });
    input.addEventListener('focus', () => {
      if (input.value.trim().length >= 2) paint();
    });
    input.addEventListener('keydown', e => {
      if (panel.hidden && e.key !== 'ArrowDown') return;
      if (e.key === 'ArrowDown') {
        if (panel.hidden) return paint();
        e.preventDefault();
        at = Math.min(results.length - 1, at + 1);
        mark();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        at = Math.max(0, at - 1);
        mark();
      } else if (e.key === 'Enter' && at >= 0 && results[at]) {
        e.preventDefault();
        e.stopImmediatePropagation();
        open(results[at]);
      } else if (e.key === 'Escape') close();
    }, true);
    document.addEventListener('pointerdown', e => {
      if (!box.contains(e.target) && !panel.contains(e.target)) close();
    });
    // «/» enfoca el buscador desde cualquier parte (como en otras plataformas).
    document.addEventListener('keydown', e => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target?.closest?.('input,textarea,select,[contenteditable="true"]') || document.querySelector('dialog[open]')) return;
      e.preventDefault();
      box.classList.add('is-open');
      input.focus();
      input.select();
    });
  }

  /* ───────── Vista previa al pasar el mouse (solo con ratón) ───────── */
  if (matchMedia('(hover: hover) and (pointer: fine)').matches) {
    const card = mk('div', 'ux-preview');
    card.hidden = true;
    card.setAttribute('role', 'tooltip');
    document.body.append(card);
    let showTimer = 0,
      hideTimer = 0,
      current = null;
    const hide = () => {
      clearTimeout(showTimer);
      card.hidden = true;
      current = null;
    };
    const resolve = key => {
      if (!key) return null;
      if (key.startsWith('s:')) {
        const list = catalog().filter(m => m.seriesName === key.slice(2));
        return list.length ? { series: list, m: list.find(x => x.backdrop || x.poster) || list[0] } : null;
      }
      const id = key.slice(2);
      const m = catalog().find(x => String(x.fileId || x.id) === id);
      return m ? { movie: m, m } : null;
    };
    const duration = v => {
      const n = Math.round(Number(v));
      return n > 0 ? (n >= 60 ? Math.floor(n / 60) + ' h ' + (n % 60 ? (n % 60) + ' min' : '') : n + ' min').trim() : '';
    };
    function build(entry, resuming) {
      const { m } = entry;
      const name = entry.series ? m.seriesTitle || m.seriesName : m.title;
      card.replaceChildren();
      const src = img(m.backdrop, 'w780') || img(m.poster, 'w500');
      const art = mk('div', 'ux-preview-art');
      if (src) {
        const im = document.createElement('img');
        im.alt = '';
        im.src = src;
        im.addEventListener('error', () => im.remove());
        art.append(im);
      }
      const body = mk('div', 'ux-preview-body');
      const actions = mk('div', 'ux-preview-actions');
      const play = mk('button', 'ux-preview-play', '▶ ' + (entry.series ? 'Ver episodios' : resuming ? 'Reanudar' : 'Reproducir'));
      play.type = 'button';
      play.addEventListener('click', () => {
        hide();
        if (entry.series) window.noctraOpenEpisodes?.(m.seriesName, entry.series);
        else if (resuming && window.noctraWatchState?.resume) window.noctraWatchState.resume(m);
        else {
          window.noctraPlayerFullscreen?.setReturnInfo?.(() => (typeof openDetail === 'function' ? openDetail(m) : null));
          cloud()?.play(m);
        }
      });
      const first = entry.series ? entry.series[0] : m;
      const save = mk('button', 'ux-preview-icon');
      save.type = 'button';
      const paintSave = () => {
        save.textContent = first.saved ? '✓' : '+';
        save.setAttribute('aria-label', first.saved ? 'Quitar de Mi lista' : 'Añadir a Mi lista');
        save.title = save.getAttribute('aria-label');
      };
      paintSave();
      save.addEventListener('click', () => {
        cloud()?.saveFavorite?.(first);
        paintSave();
        window.antooHboRefresh?.();
      });
      const info = mk('button', 'ux-preview-icon', 'ⓘ');
      info.type = 'button';
      info.setAttribute('aria-label', 'Más información');
      info.title = 'Más información';
      info.addEventListener('click', () => {
        hide();
        if (entry.series) window.noctraOpenEpisodes?.(m.seriesName, entry.series);
        else if (typeof openDetail === 'function') openDetail(m);
      });
      actions.append(play, save, info);
      const chips = mk('div', 'ux-preview-chips');
      [
        m.year && String(m.year),
        Number(m.rating) > 0 ? '★ ' + Number(m.rating).toFixed(1) : '',
        duration(m.duration),
        entry.series ? entry.series.length + ' episodios' : '',
        m.genre && m.genre !== 'Otros' ? m.genre : ''
      ]
        .filter(Boolean)
        .forEach(c => chips.append(mk('span', null, c)));
      body.append(actions, mk('strong', 'ux-preview-title', name), chips, mk('p', 'ux-preview-desc', m.description || 'Sin sinopsis disponible por ahora.'));
      card.append(art, body);
    }
    function place(tile) {
      const r = tile.getBoundingClientRect();
      const w = Math.min(320, innerWidth - 24);
      card.style.width = w + 'px';
      card.hidden = false;
      const h = card.offsetHeight;
      let left = r.left + r.width / 2 - w / 2;
      left = Math.max(12, Math.min(innerWidth - w - 12, left));
      let top = r.top + r.height / 2 - h / 2;
      top = Math.max(76, Math.min(innerHeight - h - 12, top));
      card.style.left = left + 'px';
      card.style.top = top + 'px';
    }
    document.addEventListener('pointerover', e => {
      const tile = e.target.closest?.('.hbo-tile');
      if (!tile) return;
      if (card.contains(e.target) || tile === current) return;
      clearTimeout(hideTimer);
      clearTimeout(showTimer);
      showTimer = setTimeout(() => {
        const entry = resolve(tile.dataset.key);
        if (!entry || document.querySelector('dialog[open]')) return;
        current = tile;
        build(entry, tile.classList.contains('hbo-tile--resume'));
        place(tile);
      }, 650);
    });
    document.addEventListener('pointerout', e => {
      const to = e.relatedTarget;
      if (card.contains(to) || to?.closest?.('.hbo-tile') === current) return;
      clearTimeout(showTimer);
      hideTimer = setTimeout(hide, 220);
    });
    card.addEventListener('pointerenter', () => clearTimeout(hideTimer));
    card.addEventListener('pointerleave', () => {
      hideTimer = setTimeout(hide, 180);
    });
    window.addEventListener('scroll', hide, { passive: true });
    // Si las filas se redibujan, la ficha sobre la que se estaba ya no existe.
    const railsHost = $('#hbo-rails');
    if (railsHost) new MutationObserver(hide).observe(railsHost, { childList: true });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') hide();
    });
  }

  /* ───────── Filtros y orden recordados (por perfil y por tipo: películas / series) ───────── */
  // Antes el género elegido en Películas se aplicaba también a Series y, tras recargar, aparecía «No hay títulos en esta sección».
  const uiKey = () => 'noctra2.ui.' + (cloud()?.scope || 'x');
  const kind = () => (window.noctraMediaCategory === 'series' ? 'series' : 'movies');
  const readUi = () => {
    try {
      const all = JSON.parse(get(uiKey()) || '{}') || {};
      // Formato anterior: {sort, genre, year} sin separar por tipo (era de Películas).
      return all.movies || all.series ? all : { movies: { sort: all.sort, genre: all.genre, year: all.year } };
    } catch {
      return {};
    }
  };
  const writeUi = patch => {
    const all = readUi();
    const k = kind();
    all[k] = { ...(all[k] || {}), ...patch };
    set(uiKey(), JSON.stringify(all));
  };
  const sortSel = $('#sort'),
    yearSel = $('#year-filter');
  sortSel?.addEventListener('change', () => writeUi({ sort: sortSel.value }));
  yearSel?.addEventListener('change', () => writeUi({ year: yearSel.value }));
  $$('#filters [data-genre]').forEach(b => b.addEventListener('click', () => writeUi({ genre: b.dataset.genre })));
  let restored = false;
  function applyFilters() {
    const ui = readUi()[kind()] || {};
    const chips = $$('#filters [data-genre]');
    const wanted = ui.genre && ui.genre !== 'Todas' ? chips.find(c => c.dataset.genre === ui.genre && !c.hidden) : null;
    // Sin género guardado para este tipo (o ya no existe) se vuelve a «Todas»: nunca se arrastra el de la otra sección.
    (wanted || chips.find(c => c.dataset.genre === 'Todas'))?.click();
    if (sortSel) {
      const sort = ui.sort && [...sortSel.options].some(o => o.value === ui.sort) ? ui.sort : sortSel.options[0]?.value;
      if (sort != null && sortSel.value !== sort) sortSel.value = sort;
      sortSel.dispatchEvent(new Event('change'));
    }
    if (yearSel) {
      const year = ui.year && [...yearSel.options].some(o => o.value === ui.year) ? ui.year : '';
      if (yearSel.value !== year) yearSel.value = year;
      yearSel.dispatchEvent(new Event('change'));
    }
  }
  function restoreUi() {
    if (restored) return;
    restored = true;
    applyFilters();
  }
  // Al cambiar entre Películas y Series se aplican los filtros de ese tipo (y no los del otro).
  $$('.media-tabs button').forEach(b => b.addEventListener('click', () => setTimeout(applyFilters, 0)));
  if (cloud()?.reloadCatalog) {
    const base = cloud().reloadCatalog.bind(cloud());
    cloud().reloadCatalog = async (...args) => {
      const r = await base(...args);
      restoreUi();
      return r;
    };
  }
  if (catalog().length) restoreUi();

  /* ───────── Apariencia: tamaño de letra (en el perfil) ───────── */
  const root = document.documentElement;
  function applyLook({ font } = {}) {
    if (font) {
      root.dataset.font = font;
      set('noctra2.ui.font', font);
    }
  }
  function appearanceBlock() {
    const wrap = mk('section', 'ux-appearance');
    wrap.append(mk('h3', null, 'Apariencia'));
    const group = (label, key, options, current) => {
      const row = mk('div', 'ux-seg-row');
      row.append(mk('span', 'ux-seg-label', label));
      const seg = mk('div', 'ux-seg');
      seg.setAttribute('role', 'radiogroup');
      seg.setAttribute('aria-label', label);
      for (const [value, text, aria] of options) {
        const b = mk('button', null, text);
        b.type = 'button';
        b.setAttribute('role', 'radio');
        b.setAttribute('aria-label', aria || text);
        b.dataset.value = value;
        b.addEventListener('click', () => {
          applyLook({ [key]: value });
          paint();
        });
        seg.append(b);
      }
      const paint = () =>
        seg.querySelectorAll('button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.value === (root.dataset[key] || current))));
      paint();
      row.append(seg);
      return row;
    };
    wrap.append(
      group('Tamaño de letra', 'font', [['sm', 'A−', 'Letra pequeña'], ['md', 'A', 'Letra normal'], ['lg', 'A+', 'Letra grande'], ['xl', 'A++', 'Letra muy grande']], 'md')
    );
    return wrap;
  }
  const seenProfile = new WeakSet();
  new MutationObserver(() => {
    const modal = document.getElementById('antoo-profile-dialog');
    if (!modal) return;
    if (!seenProfile.has(modal)) {
      seenProfile.add(modal);
      new MutationObserver(() => inject(modal)).observe(modal, { childList: true });
    }
    inject(modal);
  }).observe(document.body, { childList: true });
  function inject(modal) {
    if (modal.querySelector('.ux-appearance')) return;
    const actions = modal.querySelector('.hbo-profile-actions');
    if (actions) actions.before(appearanceBlock());
  }

  /* ───────── Instalar como app ───────── */
  const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const installSeen = () => Number(get('noctra2.install.dismissed') || 0) > Date.now() - 14 * 864e5;
  const isIos = /iPhone|iPad|iPod/i.test(navigator.userAgent) && !/CriOS|FxiOS/i.test(navigator.userAgent);
  function installBanner() {
    if (standalone() || installSeen() || $('#ux-install')) return;
    const canPrompt = Boolean(window.__antooInstallEvent);
    if (!canPrompt && !isIos) return;
    const bar = mk('div', 'ux-install');
    bar.id = 'ux-install';
    bar.setAttribute('role', 'region');
    bar.setAttribute('aria-label', 'Instalar ANTOO PELIS');
    const text = mk('div', 'ux-install-text');
    text.append(
      mk('strong', null, 'Instala ANTOO PELIS'),
      mk('span', null, canPrompt ? 'Ábrela como una app, sin la barra del navegador.' : 'Toca Compartir y luego «Añadir a pantalla de inicio».')
    );
    const dismiss = mk('button', 'ux-install-x', '×');
    dismiss.type = 'button';
    dismiss.setAttribute('aria-label', 'Ahora no');
    dismiss.addEventListener('click', () => {
      set('noctra2.install.dismissed', String(Date.now()));
      bar.remove();
    });
    bar.append(text);
    if (canPrompt) {
      const go = mk('button', 'primary ux-install-go', 'Instalar');
      go.type = 'button';
      go.addEventListener('click', async () => {
        const ev = window.__antooInstallEvent;
        bar.remove();
        if (!ev) return;
        ev.prompt();
        try {
          await ev.userChoice;
        } catch {
          /* cerrado sin elegir */
        }
        window.__antooInstallEvent = null;
        set('noctra2.install.dismissed', String(Date.now()));
      });
      bar.append(go);
    }
    bar.append(dismiss);
    document.body.append(bar);
  }
  // Se ofrece tras unos segundos de uso, nunca nada más entrar.
  setTimeout(installBanner, 25000);
  document.addEventListener('antoo:install-ready', () => setTimeout(installBanner, 25000));
  document.addEventListener('antoo:installed', () => $('#ux-install')?.remove());

  /* ───────── Aviso de conexión ───────── */
  const offline = mk('div', 'ux-offline');
  offline.setAttribute('role', 'status');
  offline.innerHTML = SVG.offline + '<span>Sin conexión. Algunas cosas no se cargarán hasta que vuelva internet.</span>';
  offline.hidden = navigator.onLine;
  document.body.append(offline);
  window.addEventListener('offline', () => {
    offline.hidden = false;
  });
  window.addEventListener('online', () => {
    offline.hidden = true;
    cloud()?.reloadCatalog?.().catch(() => {});
  });

  /* ───────── Estados vacíos con ilustración y acción ───────── */
  const empty = $('#empty');
  if (empty) {
    const symbol = empty.querySelector('.empty-symbol');
    const action = mk('button', 'secondary ux-empty-action');
    action.type = 'button';
    action.hidden = true;
    empty.querySelector('div:not(.empty-symbol)')?.append(action);
    const watch = () => obs.observe(empty, { attributes: true, childList: true, subtree: true, characterData: true });
    const paintEmpty = () => {
      if (empty.hidden) return;
      obs.disconnect(); // lo que se cambia aquí no debe volver a disparar este mismo observador
      const text = (empty.querySelector('h3')?.textContent || '').toLowerCase();
      let kind = 'film',
        label = '',
        run = null;
      if (text.includes('búsqueda')) {
        kind = 'search';
        label = 'Limpiar búsqueda';
        run = () => {
          input.value = '';
          input.dispatchEvent(new Event('input', { bubbles: true }));
          input.focus();
        };
      } else if (text.includes('lista') || text.includes('no te quieres perder')) {
        kind = 'heart';
        label = 'Explorar el catálogo';
        run = () => document.querySelector('header nav [data-page="home"]')?.click();
      } else if (text.includes('no hay') || text.includes('vacío')) {
        label = 'Volver al inicio';
        run = () => document.querySelector('header nav [data-page="home"]')?.click();
      }
      if (symbol && symbol.dataset.kind !== kind) {
        symbol.dataset.kind = kind;
        symbol.innerHTML = SVG[kind];
      }
      action.hidden = !run;
      action.textContent = label;
      action.onclick = run;
      watch();
    };
    const obs = new MutationObserver(paintEmpty);
    watch();
    paintEmpty();
  }

  /* ───────── Teclado y control remoto en las filas ───────── */
  document.addEventListener('keydown', e => {
    if (document.body.classList.contains('noctra-tv')) return; // el modo TV ya trae su propia navegación
    if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    const main = e.target?.closest?.('.hbo-tile-main');
    if (!main) return;
    const tile = main.closest('.hbo-tile');
    const track = tile?.parentElement;
    if (!track) return;
    const tiles = [...track.children];
    const i = tiles.indexOf(tile);
    let target = null;
    if (e.key === 'ArrowRight') target = tiles[i + 1];
    else if (e.key === 'ArrowLeft') target = tiles[i - 1];
    else {
      const rails = $$('.hbo-rail-track');
      const r = rails.indexOf(track) + (e.key === 'ArrowDown' ? 1 : -1);
      const other = rails[r];
      if (other) target = other.children[Math.min(i, other.children.length - 1)];
    }
    const next = target?.querySelector?.('.hbo-tile-main');
    if (!next) return;
    e.preventDefault();
    next.focus({ preventScroll: true });
    next.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
  });
})();
