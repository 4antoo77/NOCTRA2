/* ANTOO · Comodidades de la interfaz: sugerencias al buscar, vista previa con el ratón, tamaño de letra,
 * instalación como app, aviso de conexión y flechas del teclado en las filas. Se carga tras iniciar sesión. */
(() => {
  'use strict';
  const { el, icon, image, plural, length, facts, toggle, timeLeft } = window.antooUI;
  const $ = (selector) => document.querySelector(selector);
  const cloud = () => window.noctraCloud, catalog = window.antooCatalog;
  const read = (key) => {
    try { return localStorage.getItem(key); } catch { return null; }
  };
  const write = (key, value) => {
    try { localStorage.setItem(key, value); } catch { /* sin almacenamiento, vale solo para esta visita */ }
  };

  // ── Búsqueda: sugerencias mientras se escribe y búsquedas recientes ──
  const input = $('#search'), box = $('.noctra-global-search'), narrow = matchMedia('(max-width: 900px)');
  const list = el('div', { id: 'ux-suggest-list', role: 'listbox', 'aria-label': 'Sugerencias' });
  const heading = el('div', { class: 'ux-suggest-head' }, el('span', { text: 'Búsquedas recientes' }),
    el('button', { class: 'text-button', type: 'button', text: 'Borrar', onclick: () => {
      write(recentKey(), '[]');
      close();
    } }));
  // Va colgado del body: dentro de la cabecera quedaría recortado. Pulsar en él no quita el foco del buscador.
  const panel = el('div', { class: 'ux-suggest', id: 'ux-suggest', hidden: true, onmousedown: (event) => event.preventDefault() }, heading, list);
  document.body.append(panel);
  for (const [name, value] of Object.entries({ role: 'combobox', 'aria-expanded': 'false', 'aria-controls': 'ux-suggest-list', 'aria-autocomplete': 'list' })) input.setAttribute(name, value);

  const recentKey = () => 'noctra2.ui.recent-search.' + (cloud()?.scope || 'x');
  function recent() {
    try {
      const saved = JSON.parse(read(recentKey()) || '[]');
      return Array.isArray(saved) ? saved.filter((x) => typeof x === 'string').slice(0, 6) : [];
    } catch {
      return [];
    }
  }
  function remember() {
    const term = input.value.trim();
    if (term.length < 2) return;
    write(recentKey(), JSON.stringify([term, ...recent().filter((x) => x.toLowerCase() !== term.toLowerCase())].slice(0, 6)));
  }

  let choices = [], at = -1, timer = 0;
  function close() {
    clearTimeout(timer);
    panel.hidden = true;
    at = -1;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
  }
  function show(rows, recents = false) {
    if (!rows.length) return close();
    choices = rows;
    at = -1;
    heading.hidden = !recents;
    list.replaceChildren(...rows.map(({ node }, i) => {
      node.id = 'ux-suggest-' + i;
      return node;
    }));
    const edge = box.getBoundingClientRect(), width = narrow.matches ? innerWidth : Math.min(380, innerWidth - 16);
    panel.style.width = width + 'px';
    panel.style.top = edge.bottom + 8 + 'px';
    panel.style.left = (narrow.matches ? 0 : Math.max(8, edge.right - width)) + 'px';
    panel.hidden = false;
    input.setAttribute('aria-expanded', 'true');
  }
  const option = (className, run, ...children) => ({
    run, node: el('button', { class: className, type: 'button', role: 'option', tabindex: '-1', 'aria-selected': 'false', onclick: run }, children)
  });
  function suggest() {
    const term = input.value.trim();
    if (!term) {
      return show(recent().map((text) => option('ux-suggest-recent', () => {
        window.antooSetSearch(text);
        close();
        input.blur();
      }, el('span', { class: 'ux-suggest-icon', html: icon('history') }), el('span', { text }))), true);
    }
    // En el móvil los resultados ya salen justo debajo y el panel los taparía.
    if (term.length < 2 || narrow.matches) return close();
    show(window.antooSearch(term).slice(0, 7).map((entry) => {
      const info = catalog.info(entry), cover = image(info.poster, 'w154');
      return option('ux-suggest-item', () => {
        remember();
        close();
        input.blur();
        catalog.open(entry);
      },
      el('span', { class: 'ux-suggest-thumb' }, cover && el('img', { src: cover, alt: '', loading: 'lazy', onerror: (event) => event.target.remove() })),
      el('span', { class: 'ux-suggest-text' }, el('strong', { text: info.title }),
        el('small', { text: entry.series ? 'Serie · ' + plural(entry.series.length, 'episodio', 'episodios') : [info.year, info.genre !== 'Otros' && info.genre].filter(Boolean).join(' · ') })));
    }));
  }
  function mark(next) {
    at = Math.max(0, Math.min(choices.length - 1, next));
    choices.forEach(({ node }, i) => {
      node.classList.toggle('is-active', i === at);
      node.setAttribute('aria-selected', String(i === at));
    });
    input.setAttribute('aria-activedescendant', choices[at].node.id);
    choices[at].node.scrollIntoView({ block: 'nearest' });
  }
  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(suggest, input.value.trim() ? 120 : 0);
  });
  input.addEventListener('focus', suggest);
  input.addEventListener('blur', close);
  // En captura: con una sugerencia marcada, Intro la abre y no llega al buscador.
  input.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (panel.hidden) suggest();
      if (panel.hidden) return;
      event.preventDefault();
      mark(at + (event.key === 'ArrowDown' ? 1 : -1));
    } else if (event.key === 'Enter' && !panel.hidden && at >= 0) {
      event.preventDefault();
      event.stopImmediatePropagation();
      choices[at].run();
    } else if (event.key === 'Enter') {
      remember();
      close();
    } else if (event.key === 'Escape') close();
  }, true);
  // Abrir un resultado de la cuadrícula también cuenta como búsqueda hecha.
  $('#real-grid').addEventListener('click', remember, true);
  // «/» lleva al buscador desde cualquier parte.
  document.addEventListener('keydown', (event) => {
    if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.target?.closest?.('input,textarea,select,[contenteditable="true"]') || $('dialog[open]')) return;
    event.preventDefault();
    input.focus();
    input.select();
  });

  // ── Vista previa al dejar el ratón sobre un título del inicio ──
  if (matchMedia('(hover: hover) and (pointer: fine)').matches) {
    const card = el('div', { class: 'ux-preview', hidden: true });
    document.body.append(card);
    let showing = 0, hiding = 0, current = null;
    const hide = () => {
      clearTimeout(showing);
      clearTimeout(hiding);
      card.hidden = true;
      current = null;
    };
    const visible = (node) => node.isConnected && node.getClientRects().length > 0;
    const act = (run) => () => {
      hide();
      run();
    };
    function build({ entry, openPage, play, playText }) {
      const { movie, series } = entry, info = catalog.info(entry), saved = movie && window.noctraWatchState?.entry(movie);
      const art = image(info.backdrop, 'w780') || image(info.poster, 'w780'), target = movie || series[0];
      const plot = movie?.episodeDescription || info.description;
      card.replaceChildren(
        el('div', { class: 'ux-preview-art' }, art && el('img', { src: art, alt: '', onerror: (event) => event.target.remove() })),
        el('div', { class: 'ux-preview-body' },
          el('strong', { class: 'ux-preview-title', text: movie?.seriesName ? movie.seriesTitle || movie.seriesName : info.title }),
          el('div', { class: 'ui-facts' }, facts(info, movie?.seriesName && window.noctraSeries.code(movie),
            saved ? timeLeft(saved) : series ? plural(series.length, 'episodio', 'episodios') : length(info.duration))),
          plot && el('p', { class: 'ux-preview-desc', text: plot }),
          el('div', { class: 'ux-preview-actions' },
            el('button', { class: 'primary ux-preview-play', type: 'button', html: icon('play') + '<span>' + playText + '</span>', onclick: act(play) }),
            toggle({
              name: 'Mi lista', compact: true, read: () => target.saved, change: () => cloud().saveFavorite(target),
              off: { icon: 'plus', hint: 'Añadir a Mi lista' }, on: { icon: 'check', hint: 'Quitar de Mi lista' }
            }),
            el('button', { class: 'secondary hbo-round', type: 'button', title: 'Más información', 'aria-label': 'Más información', html: icon('info'), onclick: act(openPage) }))));
    }
    function place(tile) {
      const spot = tile.getBoundingClientRect(), width = Math.min(340, innerWidth - 24);
      const within = (value, from, to) => Math.max(from, Math.min(to, value));
      card.style.width = width + 'px';
      card.hidden = false;
      card.style.left = within(spot.left + spot.width / 2 - width / 2, 12, innerWidth - width - 12) + 'px';
      card.style.top = within(spot.top + spot.height / 2 - card.offsetHeight / 2, 76, innerHeight - card.offsetHeight - 12) + 'px';
    }
    document.addEventListener('pointerover', (event) => {
      const tile = event.target.closest?.('#hbo-rails .hbo-tile');
      if (!tile?.preview || tile === current) return;
      clearTimeout(hiding);
      clearTimeout(showing);
      showing = setTimeout(() => {
        // En este rato la fila pudo cambiar, moverse o quedar tapada por otra pantalla.
        if (!visible(tile) || !tile.matches(':hover') || $('dialog[open]')) return;
        current = tile;
        build(tile.preview());
        place(tile);
      }, 650);
    });
    document.addEventListener('pointerout', (event) => {
      const to = event.relatedTarget;
      if (card.contains(to) || (current && to?.closest?.('.hbo-tile') === current)) return;
      clearTimeout(showing);
      clearTimeout(hiding);
      hiding = setTimeout(hide, 200);
    });
    card.addEventListener('pointerenter', () => clearTimeout(hiding));
    // Cualquier otra acción manda sobre la vista previa.
    document.addEventListener('pointerdown', (event) => {
      if (!card.contains(event.target)) hide();
    }, true);
    window.addEventListener('scroll', hide, { passive: true });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' || !card.contains(event.target)) hide();
    });
    document.addEventListener('antoo:rendered', () => {
      if (current && !visible(current)) hide();
    });
  }

  // ── Tamaño de letra (se elige en el perfil) ──
  const root = document.documentElement;
  window.antooTextSize = () => {
    const sizes = [['sm', 'Pequeña'], ['md', 'Normal'], ['lg', 'Grande'], ['xl', 'Muy grande']];
    const group = el('div', { class: 'ux-seg', role: 'radiogroup', 'aria-label': 'Tamaño de letra' }, sizes.map(([value, name]) =>
      el('button', {
        type: 'button', role: 'radio', dataset: { value }, title: name, 'aria-label': name, text: 'A',
        onclick: () => {
          root.dataset.font = value;
          write('noctra2.ui.font', value);
          paint();
        }
      })));
    const paint = () => {
      for (const button of group.children) button.setAttribute('aria-checked', String(button.dataset.value === (root.dataset.font || 'md')));
    };
    paint();
    return el('div', { class: 'ux-appearance' }, el('span', { class: 'ux-seg-label', text: 'Tamaño de letra' }), group);
  };

  // ── Instalar como app ──
  const DISMISSED = 'noctra2.install.dismissed', LATER = 25000;
  const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const ios = /iPhone|iPad|iPod/i.test(navigator.userAgent) && !/CriOS|FxiOS/i.test(navigator.userAgent);
  function offerInstall() {
    const canPrompt = Boolean(window.__antooInstallEvent);
    if (installed() || $('#ux-install') || (!canPrompt && !ios) || Number(read(DISMISSED) || 0) > Date.now() - 14 * 864e5) return;
    // Nunca encima de una película ni de otra pantalla.
    if ($('dialog[open]')) return void setTimeout(offerInstall, LATER);
    const answered = () => {
      write(DISMISSED, String(Date.now()));
      bar.remove();
    };
    const bar = el('div', { class: 'ux-install', id: 'ux-install', role: 'region', 'aria-label': 'Instalar ANTOO' },
      el('div', { class: 'ux-install-text' }, el('strong', { text: 'Instala ANTOO' }),
        el('span', { text: canPrompt ? 'Se abre como una app, sin la barra del navegador' : 'Toca Compartir y luego «Añadir a pantalla de inicio»' })),
      canPrompt && el('button', {
        class: 'primary ux-install-go', type: 'button', text: 'Instalar',
        onclick: async () => {
          const event = window.__antooInstallEvent;
          window.__antooInstallEvent = null;
          answered();
          try { await event?.prompt(); } catch { /* cerrado sin elegir */ }
        }
      }),
      el('button', { class: 'secondary hbo-round ux-install-x', type: 'button', 'aria-label': 'Ahora no', html: icon('close'), onclick: answered }));
    document.body.append(bar);
  }
  // Se ofrece tras un rato de uso, nunca nada más entrar.
  setTimeout(offerInstall, LATER);
  document.addEventListener('antoo:install-ready', () => setTimeout(offerInstall, LATER));
  document.addEventListener('antoo:installed', () => $('#ux-install')?.remove());

  // ── Aviso de conexión ──
  const offline = el('div', { class: 'ux-offline', role: 'status', hidden: navigator.onLine, html: icon('offline') + '<span>Sin conexión. Algunas cosas no cargarán hasta que vuelva internet.</span>' });
  document.body.append(offline);
  // El aviso breve (toast) sube un poco mientras este esté a la vista.
  const showOffline = (on) => { offline.hidden = !on; document.documentElement.classList.toggle('ux-is-offline', on); };
  showOffline(!navigator.onLine);
  window.addEventListener('offline', () => showOffline(true));
  window.addEventListener('online', () => {
    showOffline(false);
    cloud()?.reloadCatalog?.().catch(() => {});
  });

  // ── Flechas del teclado en las filas (el modo TV trae su propia navegación) ──
  const TILE = '.hbo-tile-main, .hbo-tile-all';
  document.addEventListener('keydown', (event) => {
    if (document.body.classList.contains('noctra-tv') || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key];
    const tile = step && event.target?.closest?.(TILE)?.closest('.hbo-tile');
    if (!tile) return;
    const track = tile.parentElement, index = [...track.children].indexOf(tile);
    let target = track.children[index + step];
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      const tracks = [...(track.closest('dialog') || document).querySelectorAll('.hbo-rail-track')];
      const other = tracks[tracks.indexOf(track) + step];
      target = other?.children[Math.min(index, other.children.length - 1)];
    }
    const next = target?.querySelector(TILE);
    if (!next) return;
    event.preventDefault();
    next.focus({ preventScroll: true });
    next.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
  });
})();
