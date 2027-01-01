/* ANTOO · Piezas comunes de la interfaz.
 * Un solo juego de iconos (24×24, mismo grosor de línea), un creador de nodos y las piezas que se repiten:
 * datos de un título, botones de dos estados y páginas a pantalla completa.
 * Lo usan la aplicación y el reproductor; no depende de ningún otro archivo.
 */
(() => {
  'use strict';

  const FILL = 'fill="currentColor" stroke="none"';
  const SPEAKER = '<path d="M11 4.7a.7.7 0 0 0-1.2-.5L6.4 7.6a1.4 1.4 0 0 1-1 .4H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.4a1.4 1.4 0 0 1 1 .4l3.4 3.4a.7.7 0 0 0 1.2-.5z"/>';
  const TEN = `<text x="12.2" y="15.4" text-anchor="middle" font-size="8.4" font-weight="600" ${FILL}>10</text>`;

  const PATHS = {
    play: `<path d="M7 4.6v14.8a1 1 0 0 0 1.52.85l12-7.4a1 1 0 0 0 0-1.7l-12-7.4A1 1 0 0 0 7 4.6z" ${FILL}/>`,
    pause: `<rect x="5.5" y="4.5" width="4.5" height="15" rx="1.2" ${FILL}/><rect x="14" y="4.5" width="4.5" height="15" rx="1.2" ${FILL}/>`,
    back10: `<path d="M3.6 8.2A9 9 0 1 1 3 12"/><path d="M3 3.4v5h5"/>${TEN}`,
    forward10: `<path d="M20.4 8.2A9 9 0 1 0 21 12"/><path d="M21 3.4v5h-5"/>${TEN}`,
    skipNext: `<path d="M5 5v14a.6.6 0 0 0 .95.5L15.6 12.5a.6.6 0 0 0 0-1L5.95 4.5A.6.6 0 0 0 5 5z"/><path d="M19 5v14"/>`,
    skipPrevious: `<path d="M19 5v14a.6.6 0 0 1-.95.5L8.4 12.5a.6.6 0 0 1 0-1l9.65-7A.6.6 0 0 1 19 5z"/><path d="M5 5v14"/>`,
    volume: `${SPEAKER}<path d="M16 9a5 5 0 0 1 0 6"/><path d="M19.4 18.4a9 9 0 0 0 0-12.8"/>`,
    volumeLow: `${SPEAKER}<path d="M16 9a5 5 0 0 1 0 6"/>`,
    volumeOff: `${SPEAKER}<path d="m22 9-6 6"/><path d="m16 9 6 6"/>`,
    captions: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 15h4"/><path d="M15 15h2"/><path d="M7 11h2"/><path d="M13 11h4"/>',
    speed: '<path d="m12 14 4-4"/><path d="M3.34 19a10 10 0 1 1 17.32 0"/>',
    sliders: '<path d="M21 5h-7"/><path d="M10 5H3"/><path d="M21 12h-9"/><path d="M8 12H3"/><path d="M21 19h-5"/><path d="M12 19H3"/><path d="M14 3v4"/><path d="M8 10v4"/><path d="M16 17v4"/>',
    episodes: '<path d="M12 12H3"/><path d="M16 6H3"/><path d="M12 18H3"/><path d="m16 12 5 3-5 3z"/>',
    related: '<path d="M12.8 2.2a2 2 0 0 0-1.6 0L2.6 6.1a1 1 0 0 0 0 1.8l8.6 3.9a2 2 0 0 0 1.6 0l8.6-3.9a1 1 0 0 0 0-1.8z"/><path d="M2 12a1 1 0 0 0 .6.9l8.6 3.9a2 2 0 0 0 1.6 0l8.6-3.9A1 1 0 0 0 22 12"/><path d="M2 17a1 1 0 0 0 .6.9l8.6 3.9a2 2 0 0 0 1.6 0l8.6-3.9A1 1 0 0 0 22 17"/>',
    pip: '<path d="M21 9V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h4"/><rect x="12" y="13" width="10" height="7" rx="1.6"/>',
    fullscreen: '<path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M21 8V5a2 2 0 0 0-2-2h-3"/><path d="M3 16v3a2 2 0 0 0 2 2h3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/>',
    fullscreenExit: '<path d="M8 3v3a2 2 0 0 1-2 2H3"/><path d="M21 8h-3a2 2 0 0 1-2-2V3"/><path d="M3 16h3a2 2 0 0 1 2 2v3"/><path d="M16 21v-3a2 2 0 0 1 2-2h3"/>',
    lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
    unlock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/>',
    back: '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
    close: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 16.2v-4.6"/><path d="M12 8h.01"/>',
    left: '<path d="m15 18-6-6 6-6"/>',
    right: '<path d="m9 18 6-6-6-6"/>',
    down: '<path d="m6 9 6 6 6-6"/>',
    restart: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
    refresh: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
    upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m17 8-5-5-5 5"/><path d="M12 3v12"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.9 4.9 1.4 1.4"/><path d="m17.7 17.7 1.4 1.4"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.3 17.7-1.4 1.4"/><path d="m19.1 4.9-1.4 1.4"/>',
    timer: '<path d="M10 2h4"/><path d="m12 14 3-3"/><circle cx="12" cy="14" r="8"/>',
    keyboard: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M6 9h.01"/><path d="M10 9h.01"/><path d="M14 9h.01"/><path d="M18 9h.01"/><path d="M8 12h.01"/><path d="M12 12h.01"/><path d="M16 12h.01"/><path d="M8 15.5h8"/>',
    warning: '<path d="m21.7 18-8-14a2 2 0 0 0-3.4 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.7-3z"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
    aspect: '<rect x="2.5" y="5" width="19" height="14" rx="2"/><path d="M6.5 12V9h3"/><path d="M17.5 12v3h-3"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20.5 20.5-4.4-4.4"/>',
    home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"/>',
    film: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M8 4v16"/><path d="M16 4v16"/><path d="M3 9h5"/><path d="M3 15h5"/><path d="M16 9h5"/><path d="M16 15h5"/>',
    tv: '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8"/>',
    bookmark: '<path d="M18 21 12 16.8 6 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2z"/>',
    eye: '<path d="M2.1 12.3a1 1 0 0 1 0-.7 10.8 10.8 0 0 1 19.8 0 1 1 0 0 1 0 .7 10.8 10.8 0 0 1-19.8 0"/><circle cx="12" cy="12" r="3"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    user: '<circle cx="12" cy="8" r="4.2"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
    history: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/>',
    edit: '<path d="M21.17 6.81a1 1 0 0 0-3.99-3.99L3.84 16.17a2 2 0 0 0-.5.83l-1.32 4.35a.5.5 0 0 0 .62.62l4.35-1.32a2 2 0 0 0 .83-.5z"/><path d="m15 5 4 4"/>',
    trash: '<path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
    camera: '<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3z"/><circle cx="12" cy="13" r="3"/>',
    logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/>',
    key: '<circle cx="7.5" cy="15.5" r="5.5"/><path d="m21 2-9.6 9.6"/><path d="m15.5 7.5 3 3L22 7l-3-3"/>',
    message: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M12 7v6"/><path d="M9 10h6"/>',
    shield: '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/>',
    eyeOff: '<path d="M10.73 5.08a10.74 10.74 0 0 1 11.2 6.57 1 1 0 0 1 0 .7 10.75 10.75 0 0 1-1.44 2.49"/><path d="M14.08 14.16a3 3 0 0 1-4.24-4.24"/><path d="M17.48 17.5a10.75 10.75 0 0 1-15.42-5.15 1 1 0 0 1 0-.7 10.75 10.75 0 0 1 4.45-5.14"/><path d="m2 2 20 20"/>',
    offline: '<path d="M12 20h.01"/><path d="M8.5 16.43a5 5 0 0 1 7 0"/><path d="M5 12.86a10 10 0 0 1 5.17-2.69"/><path d="M19 12.86a10 10 0 0 0-2-1.52"/><path d="M2 8.82a15 15 0 0 1 4.18-2.64"/><path d="M22 8.82a15 15 0 0 0-11.29-3.76"/><path d="m2 2 20 20"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/>',
    folder: '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.7-.9l-.8-1.2A2 2 0 0 0 7.9 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2z"/>',
    external: '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
    copy: '<rect x="8" y="8" width="14" height="14" rx="2"/><path d="M4 16a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2"/>',
    minus: '<path d="M5 12h14"/>',
    activity: '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
    server: '<rect x="2" y="3" width="20" height="7" rx="2"/><rect x="2" y="14" width="20" height="7" rx="2"/><path d="M6 6.5h.01"/><path d="M6 17.5h.01"/>',
    star: `<path d="m12 2.8 2.8 5.8 6.4.9-4.6 4.5 1.1 6.3L12 17.3l-5.7 3 1.1-6.3-4.6-4.5 6.4-.9z" ${FILL}/>`
  };

  function icon(name, className = '') {
    return `<svg class="ui-icon${className ? ' ' + className : ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${PATHS[name] || ''}</svg>`;
  }

  // el('button', { class: 'aup-btn', type: 'button', 'aria-label': 'Volver', html: icon('back'), onclick }, hijo…)
  function el(tag, props = {}, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(props || {})) {
      if (value === undefined || value === null || value === false) continue;
      if (key === 'class') node.className = value;
      else if (key === 'text') node.textContent = value;
      else if (key === 'html') node.innerHTML = value;
      else if (key === 'hidden') node.hidden = Boolean(value);
      else if (key === 'dataset') Object.assign(node.dataset, value);
      else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2), value);
      else node.setAttribute(key, value === true ? '' : String(value));
    }
    for (const child of children.flat(Infinity)) {
      if (child === undefined || child === null || child === false || child === '') continue;
      node.append(child);
    }
    return node;
  }

  // En el HTML basta con data-icon="nombre": el dibujo se pone aquí.
  function hydrate(root = document) {
    for (const node of root.querySelectorAll('[data-icon]')) {
      if (node.firstElementChild?.classList.contains('ui-icon')) continue;
      node.insertAdjacentHTML('afterbegin', icon(node.dataset.icon));
    }
  }

  // ── Textos ──
  function length(minutes) {
    const total = Math.round(Number(minutes));
    if (!(total > 0)) return '';
    if (total < 60) return total + ' min';
    return Math.floor(total / 60) + ' h' + (total % 60 ? ' ' + (total % 60) + ' min' : '');
  }

  // «Quedan 12 min», a partir del avance guardado {position, duration}.
  function timeLeft(entry) {
    if (!(Number(entry?.duration) > 0)) return '';
    const left = Math.max(1, Math.round((entry.duration - entry.position) / 60));
    return (left === 1 ? 'Queda ' : 'Quedan ') + length(left);
  }

  const plural = (count, one, many) => count + ' ' + (count === 1 ? one : many);

  // «hace 5 min», y a partir de una semana la fecha. Acepta segundos o milisegundos.
  function ago(time) {
    const stamp = Number(time), date = new Date(stamp < 1e12 ? stamp * 1000 : stamp);
    if (!stamp || Number.isNaN(date.getTime())) return '';
    const seconds = (Date.now() - date.getTime()) / 1000;
    if (seconds < 60) return 'hace un momento';
    if (seconds < 3600) return 'hace ' + Math.floor(seconds / 60) + ' min';
    if (seconds < 86400) return 'hace ' + Math.floor(seconds / 3600) + ' h';
    if (seconds < 604800) return 'hace ' + plural(Math.floor(seconds / 86400), 'día', 'días');
    return 'el ' + date.toLocaleDateString('es-HN', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  // ── Imágenes ──
  // Solo direcciones HTTPS; las de TMDB se piden en el tamaño indicado (w500, w1280, original…).
  function image(url, size = '') {
    try {
      const u = new URL(url);
      if (u.protocol !== 'https:') return '';
      if (size && u.hostname === 'image.tmdb.org') u.pathname = u.pathname.replace(/^\/t\/p\/[^/]+\//, '/t/p/' + size + '/');
      return u.href;
    } catch {
      return '';
    }
  }

  // Fondo a todo lo ancho. El original pesa mucho: solo se pide cuando la pantalla lo aprovecha.
  function wideImage(movie) {
    const wide = innerWidth > 700 && innerWidth * (devicePixelRatio || 1) > 1500;
    return image(movie?.backdrop, wide ? 'original' : 'w1280') || image(movie?.poster, 'w780');
  }

  // ── Datos de un título: año, nota, duración, género… ──
  function facts(movie, ...extra) {
    const rating = Number(movie?.rating);
    const genre = movie?.genre && movie.genre !== 'Otros' ? movie.genre : '';
    return [
      movie?.year,
      rating > 0 && el('span', { class: 'is-rating', html: icon('star') + '<span class="hbo-sr">Nota </span>' + rating.toFixed(1) }),
      ...extra,
      genre
    ].filter(Boolean).map((item) => (item instanceof Node ? item : el('span', { text: item })));
  }

  // ── Botón de dos estados (Mi lista, Visto) ──
  // off y on: { icon, text, hint }. read() dice cómo está y change(nuevo) lo cambia.
  function toggle({ id, name, off, on, read, change, compact = false }) {
    const button = el('button', { id, type: 'button', class: 'secondary ui-toggle' + (compact ? ' hbo-round' : ''), 'aria-label': compact ? name : null }); // con texto a la vista, ese texto es su nombre
    button.paint = () => {
      const active = Boolean(read()), state = active ? on : off;
      button.innerHTML = icon(state.icon) + (compact ? '' : '<span>' + state.text + '</span>');
      button.title = state.hint;
      button.classList.toggle('is-on', active);
      button.setAttribute('aria-pressed', String(active));
    };
    button.addEventListener('click', async (event) => {
      event.stopPropagation();
      await change(!read());
      button.paint();
    });
    button.paint();
    return button;
  }

  // A partir de estas letras el nombre se escribe más pequeño, para que no ocupe media pantalla.
  const LONG_TITLE = 34;

  // ── Página a pantalla completa: barra con «Volver», fondo, datos del título y contenido debajo ──
  function page({ title, movie, copy, body, onBack, className = '' }) {
    const heading = el('h2', { class: title.length > LONG_TITLE ? 'is-long' : null, text: title });
    // Sin imagen panorámica se usa la portada, a un lado para que no quede ampliada detrás del texto.
    const art = wideImage(movie), poster = !image(movie?.backdrop);
    // El nombre pasa a la barra cuando el título grande ya quedó arriba.
    const bar = el('div', { class: 'hbo-page-bar' },
      el('button', { class: 'hbo-page-close', type: 'button', html: icon('back') + '<span>Volver</span>', onclick: onBack }),
      el('span', { class: 'hbo-page-bar-title', 'aria-hidden': 'true', text: title }));
    new IntersectionObserver(([entry]) => bar.classList.toggle('is-past', !entry.isIntersecting && entry.boundingClientRect.top < 100), { rootMargin: '-64px 0px 0px' }).observe(heading);
    return el('article', { class: ('hbo-page ' + className).trim() }, bar,
      el('div', { class: 'hbo-page-hero' },
        art && el('img', { class: 'hbo-page-backdrop' + (poster ? ' is-poster' : ''), src: art, alt: '', onerror: (event) => event.target.remove() }),
        el('div', { class: 'hbo-page-copy' }, heading, copy)),
      el('div', { class: 'hbo-page-body' }, body));
  }

  window.antooUI = Object.freeze({ icon, el, hydrate, length, timeLeft, plural, ago, image, wideImage, facts, toggle, page, LONG_TITLE });
  hydrate();
})();
