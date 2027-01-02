/* ANTOO · Administrar: catálogo, personas, sugerencias, actividad y sistema.
 * Solo se descarga cuando entra quien administra; los permisos los comprueba siempre el servidor.
 *
 * El catálogo sale de la carpeta de Google Drive. Al abrir el panel se compara la carpeta con la página y se
 * enseña qué cambiaría, pero nada cambia hasta pulsar «Actualizar ahora» (o encender la actualización automática).
 */
(() => {
  'use strict';
  const { el, icon, image, plural, length, ago } = window.antooUI;
  const cloud = window.noctraCloud, { request } = cloud;
  const send = (path, method, body) => request('/api/admin/' + path, { method, body });
  const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  // ── Textos ──
  const norm = (text) => String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const number = (value, digits = 0) => Number(value).toLocaleString('es-HN', { maximumFractionDigits: digits });
  function size(bytes) {
    const units = ['MB', 'GB', 'TB'];
    let value = Number(bytes) / 1048576, unit = 0;
    if (!(value > 0)) return '';
    while (value >= 1000 && unit < units.length - 1) { value /= 1024; unit++; }
    return number(value, value < 10 ? 1 : 0) + ' ' + units[unit];
  }
  const dots = (...parts) => parts.filter(Boolean).join(' · ');
  // «2 películas y 3 episodios», a partir de grupos { type, files }.
  function tally(groups) {
    const films = groups.filter((group) => group.type === 'movie').length;
    const episodes = groups.reduce((sum, group) => sum + (group.type === 'tv' ? group.files : 0), 0);
    return [films && plural(films, 'película', 'películas'), episodes && plural(episodes, 'episodio', 'episodios')].filter(Boolean).join(' y ');
  }

  // ── Piezas ──
  // Botón que no se puede pulsar dos veces mientras trabaja. Si algo falla, lo cuenta en un aviso.
  function button(text, run, { sign, kind = 'secondary', label, ...props } = {}) {
    const node = el('button', { type: 'button', class: kind, html: sign && icon(sign), 'aria-label': label, title: text ? null : label, ...props }, text && el('span', { text }));
    node.addEventListener('click', async () => {
      if (node.hasAttribute('aria-disabled')) return;
      node.setAttribute('aria-disabled', 'true');
      try { await run(node); } catch (error) { toast(error.message); } finally { node.removeAttribute('aria-disabled'); }
    });
    return node;
  }
  // Al redibujar una zona, el foco vuelve al mismo control, o a la zona si ese control ya no está.
  function redraw(zone, ...children) {
    const active = document.activeElement, inside = zone.contains(active), name = active?.dataset?.focus;
    zone.replaceChildren(...children.flat(Infinity).filter(Boolean));
    if (!inside) return;
    const same = zone.contains(active) ? active : control(zone, name);
    if (!same) zone.tabIndex = -1;
    (same || zone).focus({ preventScroll: true });
  }
  const control = (zone, name) => name && [...zone.querySelectorAll('[data-focus]')].find((node) => node.dataset.focus === name);
  const empty = (title, text) => el('div', { class: 'admin-empty' }, el('strong', { text: title }), text && el('p', { text }));
  const failed = (error, retry) => el('div', { class: 'admin-empty' },
    el('strong', { text: 'No se pudo cargar' }), el('p', { text: error.message }), button('Volver a intentar', retry, { sign: 'refresh' }));
  const loading = () => el('p', { class: 'admin-wait', text: 'Cargando…' });
  function poster(url, type = 'movie') {
    const blank = () => el('span', { class: 'admin-poster is-blank', html: icon(type === 'tv' ? 'tv' : 'film') });
    const src = image(url, 'w185');
    return src ? el('img', { class: 'admin-poster', src, alt: '', loading: 'lazy', decoding: 'async', onerror: (event) => event.target.replaceWith(blank()) }) : blank();
  }
  const bar = (share) => el('span', { class: 'ui-progress', 'aria-hidden': 'true' }, el('span', { style: 'width:' + Math.max(2, Math.min(100, share * 100)) + '%' }));
  // Filtro de una sola opción: [valor, texto, cuántos].
  function chips(name, options, value, choose) {
    return el('div', { class: 'admin-chips', role: 'group', 'aria-label': name }, options.map(([key, text, count]) =>
      el('button', { class: 'chip' + (key === value ? ' selected' : ''), type: 'button', 'aria-pressed': String(key === value), dataset: { focus: key }, onclick: () => choose(key) },
        text, count !== undefined && el('span', { class: 'admin-chip-count', text: count }))));
  }
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); toast('Copiado'); } catch { toast('Este navegador no deja copiar. Selecciona el texto y cópialo a mano'); }
  }

  // Ventana encima del panel: se cierra con Escape, con la X o tocando fuera (si no hay nada a medio escribir).
  let sheets = 0;
  function sheet(title, kind = '') {
    const id = 'admin-sheet-' + ++sheets, heading = el('h2', { id, text: title }), content = el('div', { class: 'admin-sheet-content' });
    const close = () => node.close();
    const node = el('dialog', { class: ('admin-sheet ' + kind).trim(), 'aria-labelledby': id },
      el('div', { class: 'dialog-top' }, heading, el('button', { class: 'close', type: 'button', 'aria-label': 'Cerrar', html: icon('close'), onclick: close })),
      content);
    const origin = document.activeElement?.dataset?.focus;
    let typed = false, pressed = false;
    const outside = (event) => {
      const box = node.getBoundingClientRect();
      return event.target === node && (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom);
    };
    node.addEventListener('input', () => { typed = true; });
    node.addEventListener('pointerdown', (event) => { pressed = outside(event); });
    node.addEventListener('click', (event) => { if (pressed && !typed && outside(event)) close(); });
    node.addEventListener('close', () => {
      node.remove();
      panel.removeEventListener('close', close);
      // La lista pudo volver a dibujarse mientras tanto: el foco se devuelve al mismo sitio.
      if (!panel.contains(document.activeElement)) control(panel, origin)?.focus({ preventScroll: true });
    });
    panel.addEventListener('close', close);
    document.body.append(node);
    node.showModal();
    return { node, heading, close, fill: (...children) => redraw(content, ...children) };
  }
  // Pregunta con botones. Devuelve la opción elegida, o null si se cierra sin elegir.
  function ask(title, text, options) {
    return new Promise((resolve) => {
      const box = sheet(title);
      let answer = null;
      box.node.addEventListener('close', () => resolve(answer));
      box.fill(el('p', { class: 'admin-sheet-text', text }), el('div', { class: 'button-row' }, options.map(([value, label, kind = 'secondary']) =>
        el('button', { type: 'button', class: kind, text: label, onclick: () => { answer = value; box.close(); } }))));
    });
  }
  // Formulario de una ventana: los errores salen encima del botón y lo escrito se conserva.
  function form(fields, submit, save, { more, danger } = {}) {
    const error = el('p', { class: 'error', role: 'alert' });
    const ok = el('button', { class: 'primary' + (danger ? ' is-danger' : ''), type: 'submit', text: submit });
    return el('form', { class: 'admin-form', onsubmit: async (event) => {
      event.preventDefault();
      if (ok.hasAttribute('aria-disabled')) return;
      ok.setAttribute('aria-disabled', 'true'); error.textContent = '';
      try { await save(event.target.elements); } catch (problem) { error.textContent = problem.message; } finally { ok.removeAttribute('aria-disabled'); }
    } }, fields, el('div', { class: 'admin-form-end' }, error, el('div', { class: 'button-row' }, ok, more)));
  }

  /* ───────── Catálogo ───────── */
  const GENRES = ['Acción', 'Ciencia ficción', 'Drama', 'Suspenso', 'Documental', 'Animación', 'Comedia', 'Terror', 'Otros'];
  const STATUS = { searching: 'Buscando su ficha', review: 'Por revisar', skipped: 'Sin ficha', manual: 'Ficha elegida a mano', auto: '' };
  const SHOWN = 60; // títulos que se dibujan de una vez
  const LISTED = 8; // novedades a la vista antes de «Ver los…»
  const REVIEWED = 5; // y fichas por revisar

  const catalog = (() => {
    // plan: lo que cambiaría. done: lo que cambió en la última actualización hecha desde aquí.
    let data = null, plan = null, done = null, failure = null, busy = '', filling = false, checkedAt = 0;
    const filter = { text: '', kind: 'all', sort: 'new', limit: SHOWN };

    const lead = el('p', { class: 'admin-lead' });
    const folder = el('div', { class: 'admin-tray-folder' });
    const state = el('div', { class: 'admin-tray-state', role: 'status', tabindex: '-1' });
    const buttons = el('div', { class: 'button-row admin-tray-buttons' });
    const sweep = el('span', { class: 'admin-sweep', hidden: true, 'aria-hidden': 'true' });
    const diff = el('div', { class: 'admin-diff' });
    const cards = el('div', { class: 'admin-tray-cards', hidden: true });
    const foot = el('div', { class: 'admin-tray-foot' });
    const review = el('section', { class: 'admin-block', hidden: true });
    const search = el('input', { type: 'search', placeholder: 'Título o nombre de archivo', 'aria-label': 'Buscar en el catálogo', autocomplete: 'off', enterkeyhint: 'search', oninput: () => { filter.text = search.value; filter.limit = SHOWN; paintTitles(); } });
    const order = el('select', { 'aria-label': 'Ordenar', onchange: () => { filter.sort = order.value; paintTitles(); } },
      [['new', 'Últimos añadidos'], ['az', 'De la A a la Z'], ['size', 'Los que más ocupan']].map(([value, text]) => el('option', { value, text })));
    const tools = el('div', { class: 'admin-tools', hidden: true }, search, order), kinds = el('div'), titles = el('div', { class: 'admin-titles-zone' });
    const node = el('div', { class: 'admin-section' },
      el('div', { class: 'admin-head' }, el('div', {}, el('h3', { text: 'Catálogo' }), lead)),
      el('section', { class: 'admin-tray', 'aria-label': 'Carpeta de Google Drive' }, sweep, folder, el('div', { class: 'admin-tray-main' }, state, buttons), diff, cards, foot),
      review,
      el('section', { class: 'admin-block' },
        el('div', { class: 'admin-block-head' }, el('h4', { text: 'Títulos' }), tools),
        kinds, titles));

    const find = (key) => data?.titles.find((item) => item.key === key);
    const change = (plan) => plan.added.length + plan.removed.length + plan.moved.length;
    const doubtful = () => data.titles.filter((item) => item.status === 'review').length;
    const weight = (item) => item.files.reduce((sum, file) => sum + (Number(file.size) || 0), 0);

    // ── Datos ──
    async function load() {
      data = await request('/api/admin/library');
      paint();
      setBadge('catalog', doubtful(), 'por revisar');
    }
    const refresh = () => Promise.all([load(), cloud.reloadCatalog()]).catch((error) => toast(error.message));
    // Compara la carpeta con la página. No cambia nada.
    async function check() {
      if (busy) return;
      busy = 'check'; failure = null; done = null;
      paintTray();
      try {
        plan = await send('library/check', 'POST');
        checkedAt = Date.now();
        // La primera vez el servidor averigua solo cuál es la carpeta.
        if (!data?.settings.root) data.settings = (await request('/api/admin/library')).settings;
      } catch (error) { plan = null; failure = error; }
      busy = '';
      paintTray();
    }
    async function update(removeAll = false) {
      if (busy) return;
      // Se confirma lo que se ve: si al llegar faltan más archivos, el servidor no quita ninguno y vuelve a preguntar.
      const files = (groups) => groups.reduce((sum, group) => sum + group.files, 0);
      let confirm = removeAll ? files(done.waiting) : 0;
      if (plan?.needsConfirm && !removeAll) {
        const answer = await ask('¿Quitar ' + tally(plan.removed) + '?',
          'Ya no están en la carpeta. Tus archivos de Drive no se tocan, y si vuelven a la carpeta recuperan su ficha.',
          [['all', plan.added.length ? 'Añadir lo nuevo y quitarlos' : 'Quitarlos', 'primary'], plan.added.length && ['add', 'Solo añadir lo nuevo'], [null, 'Cancelar']].filter(Boolean));
        if (!answer) return;
        confirm = answer === 'all' ? files(plan.removed) : 0;
      }
      busy = 'sync'; failure = null;
      paintTray();
      try {
        done = await send('library/sync', 'POST', { confirm });
        plan = null;
        checkedAt = Date.now();
        await refresh();
      } catch (error) { failure = error; }
      busy = '';
      paintTray();
      if (!panel.contains(document.activeElement)) state.focus({ preventScroll: true });
      if (done) void fill(true);
    }
    // Portadas, sinopsis y nombres de episodios que falten. Si se cierra la página, el servidor sigue por su cuenta.
    const missing = (status) => (status.pending || 0) + (status.episodesPending || 0) + (status.backgroundsPending || 0);
    async function fill(now = false) {
      if (filling || !data?.metadata.configured || !missing(data.metadata)) return;
      filling = true;
      let status = data.metadata, total = missing(status), moved = false;
      const show = (left) => {
        cards.hidden = false;
        redraw(cards, el('span', { text: 'Buscando portadas y sinopsis' }), bar((total - left) / total), el('span', { class: 'admin-count', text: number(total - left) + ' de ' + number(total) }));
      };
      if (now) show(total);
      for (let pass = 1; pass <= 220 && missing(status); pass++) {
        try { status = await send('metadata/sync', 'POST'); } catch { break; }
        if (!status.processed && !status.episodes?.synced && !status.backdrops?.updated) break;
        moved = true;
        total = Math.max(total, missing(status));
        show(missing(status));
        if (pass % 6 === 0) await refresh();
        await pause(1100);
      }
      cards.hidden = true; filling = false;
      if (moved) await refresh();
      if (now && doubtful()) toast(plural(doubtful(), 'título necesita', 'títulos necesitan') + ' que elijas su ficha');
    }

    // ── La bandeja: qué hay en la carpeta que no está en la página, y al revés ──
    function column(title, sign, groups, limit = LISTED) {
      if (!groups.length) return null;
      const box = el('section', { class: 'admin-diff-column is-' + sign });
      const draw = (count) => redraw(box,
        el('h5', {}, title, el('small', { text: tally(groups) })),
        el('ul', {}, groups.slice(0, count).map((group) => el('li', { html: icon(sign === 'in' ? 'plus' : sign === 'out' ? 'minus' : 'edit') },
          el('span', { text: group.title }), el('small', { text: group.type === 'tv' ? plural(group.files, 'episodio', 'episodios') : 'Película' })))),
        groups.length > count && el('button', { class: 'text-button', type: 'button', text: 'Ver los ' + groups.length, onclick: () => draw(groups.length) }));
      draw(limit);
      return box;
    }
    function trayText() {
      const root = data?.settings.root;
      if (busy === 'sync') return ['Actualizando el catálogo', 'Tarda unos segundos'];
      if (busy === 'check' || !data) return ['Mirando tu carpeta', 'Comparo los vídeos de Google Drive con los de la página'];
      if (failure) {
        if (failure.status === 409 && !root) return ['Elige tu carpeta', 'Pega el enlace de la carpeta de Google Drive donde guardas las películas y las series'];
        return [failure.status === 423 ? 'Ya se está actualizando' : 'No pude mirar la carpeta', failure.message, failure.status !== 423];
      }
      if (done) {
        const verbs = (groups, one, many) => groups.length > 0 && (groups.length === 1 && groups[0].files === 1 ? one : many) + ' ' + tally(groups);
        const parts = [verbs(done.added, 'Entró', 'Entraron'), verbs(done.removed, 'Salió', 'Salieron'), verbs(done.moved, 'Cambió', 'Cambiaron')].filter(Boolean);
        return ['Catálogo actualizado', done.waiting.length ? 'Siguen en la página ' + tally(done.waiting) + ' que ya no están en la carpeta' : parts.join(' · ') || 'No había nada que cambiar'];
      }
      if (plan && change(plan)) return ['Hay cambios en tu carpeta', 'La página sigue igual hasta que pulses «Actualizar ahora»'];
      if (plan) return ['El catálogo está al día', number(plan.found) + ' vídeos en la carpeta, todos en la página'];
      return ['Catálogo', ''];
    }
    function paintTray() {
      const settings = data?.settings || {}, [title, text, bad] = trayText(), needsFolder = failure?.status === 409 && !settings.root;
      sweep.hidden = !busy;
      redraw(folder, el('span', { class: 'admin-folder-name', html: icon('folder') }, el('span', { text: settings.rootName || 'Google Drive' })),
        settings.root && el('a', { class: 'text-button', href: 'https://drive.google.com/drive/folders/' + encodeURIComponent(settings.root), target: '_blank', rel: 'noopener', html: icon('external') }, 'Abrir en Drive'),
        data && !needsFolder && el('button', { class: 'text-button', type: 'button', text: 'Cambiar carpeta', dataset: { focus: 'folder' }, onclick: changeFolder }));
      state.replaceChildren(el('h4', { text: title }), el('p', { class: bad ? 'is-bad' : null, text }));
      redraw(buttons, !busy && data && (needsFolder
        ? folderForm()
        : [button(failure ? 'Volver a intentar' : 'Volver a mirar', check, { sign: 'refresh', dataset: { focus: 'check' } }),
          plan && change(plan) > 0 && button('Actualizar ahora', () => update(), { kind: 'primary', dataset: { focus: 'update' } }),
          done?.waiting.length > 0 && button('Quitar ' + tally(done.waiting), () => update(true), { kind: 'primary' })]));
      const shown = !busy && !failure && (plan || done);
      redraw(diff, shown && [
        column(done ? 'Entraron' : 'Entran', 'in', shown.added),
        column(done ? 'Salieron' : 'Salen', 'out', shown.removed),
        column(done ? 'Cambiaron de nombre o de sitio' : 'Cambian de nombre o de sitio', 'move', shown.moved)]);
      diff.hidden = !diff.childElementCount;
      paintFoot(settings, shown?.skipped || data?.last?.skipped || []);
    }
    function paintFoot(settings, skipped) {
      if (!data) return redraw(foot);
      const last = data.last, box = el('input', { type: 'checkbox', role: 'switch', checked: settings.auto, dataset: { focus: 'auto' }, onchange: async () => {
        try {
          data.settings = (await send('library', 'PATCH', { auto: box.checked })).settings;
          toast(data.settings.auto ? 'Actualización automática encendida' : 'Actualización automática apagada');
        } catch (error) { toast(error.message); }
        paintTray();
      } });
      const history = data.history.map((entry) => el('li', {},
        el('span', { text: dots(entry.added.total > 0 && 'Entró: ' + names(entry.added), entry.removed.total > 0 && 'Salió: ' + names(entry.removed)) }),
        el('small', { text: dots(ago(entry.at), entry.auto && 'automática') })));
      redraw(foot,
        settings.root && el('label', { class: 'admin-switch' }, box, el('span', {}, el('strong', { text: 'Actualización automática' }),
          el('small', { text: settings.auto ? 'Encendida. Lo nuevo de la carpeta entra solo cada 15 minutos' : 'Apagada. El catálogo solo cambia cuando pulsas «Actualizar ahora»' }))),
        el('p', { class: 'admin-last' + (last?.ok === false ? ' is-bad' : ''), text: !last ? 'Todavía no lo has actualizado desde aquí'
          : last.ok === false && !failure ? 'La última vez falló, ' + ago(last.updatedAt) + '. ' + last.error
            : last.okAt ? 'Actualizado ' + ago(last.okAt) + (last.ok && last.auto ? ', de forma automática' : '') : '' }),
        skipped.length > 0 && el('details', {}, el('summary', { text: plural(skipped.length, 'archivo no se puede mostrar', 'archivos no se pueden mostrar') }),
          el('ul', { class: 'admin-lines' }, skipped.map((file) => el('li', {}, el('span', { text: file.name }), el('small', { text: file.reason }))))),
        history.length > 0 && el('details', {}, el('summary', { text: 'Últimos cambios' }), el('ul', { class: 'admin-lines' }, history)));
    }
    const names = ({ total, titles }) => titles.map((group) => group.title + (group.type === 'tv' ? ' (' + plural(group.files, 'episodio', 'episodios') + ')' : '')).join(', ')
      + (total > titles.length ? ' y ' + (total - titles.length) + ' más' : '');

    // ── Carpeta ──
    const saveFolder = async (fields) => {
      data.settings = (await send('library', 'PATCH', { folder: fields.folder.value.trim() })).settings;
      failure = null;
      void check();
    };
    const folderInput = () => el('input', { name: 'folder', required: true, placeholder: 'https://drive.google.com/drive/folders/…', 'aria-label': 'Enlace de la carpeta', autocomplete: 'off', inputmode: 'url' });
    const folderForm = () => form(folderInput(), 'Usar esta carpeta', saveFolder);
    function changeFolder() {
      const box = sheet('Cambiar la carpeta');
      box.fill(form([
        el('p', { class: 'admin-sheet-text', text: 'En Google Drive abre la carpeta que contiene tus películas y tus series, y copia la dirección de arriba.' }),
        el('label', {}, 'Enlace de la carpeta', folderInput()),
        el('p', { class: 'hint', text: 'Después verás qué cambiaría. Nada cambia en la página hasta que pulses «Actualizar ahora».' })
      ], 'Usar esta carpeta', async (fields) => { await saveFolder(fields); box.close(); }));
    }

    // ── Elegir la ficha de un título: sugerencias, búsqueda y «sin ficha» ──
    function matcher(item, saved) {
      const note = el('p', { class: 'hint', role: 'status' }), list = el('div', { class: 'admin-matches' });
      const input = el('input', { type: 'search', value: item.query || item.title, maxlength: 180, enterkeyhint: 'search', 'aria-label': 'Nombre o enlace de TMDB', placeholder: 'Nombre original o enlace de TMDB' });
      let working = false;
      const apply = async (path, body, message) => {
        if (working) return;
        working = true; list.classList.add('is-busy');
        try {
          await send(path, 'POST', { key: item.key, ...body });
          toast(message);
          await saved();
        } catch (error) { note.textContent = error.message; } finally { working = false; list.classList.remove('is-busy'); }
      };
      const show = (matches) => list.replaceChildren(...matches.map((match) => el('button', { class: 'admin-match', type: 'button', title: match.description || match.title,
        onclick: () => apply('metadata/accept', { tmdbId: match.id, seriesName: item.seriesName || undefined }, 'Ficha guardada: ' + match.title) },
      poster(match.poster, item.type), el('strong', { text: match.title }), el('small', { text: match.year || 'Sin año' }))));
      const search = async () => {
        const text = input.value.trim();
        if (!text) { note.textContent = 'Escribe un título'; return; }
        note.textContent = 'Buscando…';
        const { results } = await request('/api/admin/metadata/search?type=' + item.type + '&q=' + encodeURIComponent(text));
        show(results.slice(0, 12));
        note.textContent = results.length ? 'Toca la ficha correcta' : 'Sin resultados. Prueba con el nombre original o pega el enlace de TMDB';
      };
      if (item.suggestions?.length) { show(item.suggestions); note.textContent = 'Toca la ficha correcta, o busca con otro nombre'; }
      else note.textContent = item.status === 'review' ? 'No encontré nada parecido. Busca con otro nombre' : 'Busca la película o la serie correcta y tócala';
      const go = button('Buscar', search, { sign: 'search' });
      return el('div', { class: 'admin-matcher' }, note, list,
        el('form', { class: 'admin-search', onsubmit: (event) => { event.preventDefault(); go.click(); } }, input, go),
        el('div', { class: 'admin-matcher-more' },
          item.status !== 'skipped' && button('Dejar sin ficha', () => apply('metadata/dismiss', {}, 'Se queda con el nombre del archivo'), { kind: 'text-button' }),
          ['manual', 'skipped'].includes(item.status) && button('Buscarla automáticamente', () => apply('metadata/retry', {}, 'Buscando su ficha'), { kind: 'text-button' })));
    }
    let reviewed = '', reviewing = REVIEWED;
    function paintReview() {
      const items = data.titles.filter((item) => item.status === 'review'), shown = items.slice(0, reviewing);
      const keys = [items.length, ...shown.map((item) => item.key)].join('|');
      review.hidden = !items.length;
      // Lo que ya estaba a la vista se queda como está: puede tener una búsqueda a medias.
      if (keys === reviewed) return;
      reviewed = keys;
      const before = new Map([...review.querySelectorAll('.admin-review')].map((card) => [card.dataset.key, card]));
      redraw(review,
        el('div', { class: 'admin-block-head' }, el('div', {}, el('h4', { text: 'Por revisar' }), el('p', { text: 'No sé qué ficha les toca. Mientras tanto se ven con el nombre del archivo' })),
          items.length > 1 && button('Volver a buscarlas', async () => { await send('metadata/retry', 'POST', { all: true }); await load(); await fill(true); }, { sign: 'refresh', kind: 'secondary small' })),
        shown.map((item) => before.get(item.key) || el('article', { class: 'admin-review', dataset: { key: item.key } },
          el('div', { class: 'admin-review-name' }, el('strong', { text: item.query || item.title }), el('small', { text: fileLine(item) })),
          matcher(item, async () => { await refresh(); void fill(); }))),
        items.length > shown.length && el('button', { class: 'secondary admin-more', type: 'button', text: 'Ver los ' + items.length, onclick: () => { reviewing = Infinity; paintReview(); } }));
    }

    // ── Títulos ──
    // El nombre del archivo original va siempre debajo: así se sabe qué es cada cosa en Drive.
    const source = (item) => (item.type === 'tv' ? plural(item.files.length, 'episodio', 'episodios') : item.files[0]?.name);
    const fileLine = (item) => dots(source(item), size(weight(item)));
    const mark = (item) => {
      const text = item.hidden ? 'Oculto' : STATUS[item.status];
      return text && el('span', { class: 'admin-mark is-' + (item.hidden ? 'hidden' : item.status), text });
    };
    function titleCard(item) {
      return el('li', { class: 'admin-title' + (item.hidden ? ' is-hidden' : ''), dataset: { key: item.key } },
        el('button', { class: 'admin-title-main', type: 'button', dataset: { focus: item.key }, onclick: () => openTitle(item.key) },
          poster(item.poster, item.type),
          el('span', { class: 'admin-title-text' },
            el('strong', {}, item.title, item.year && el('small', { text: item.year })),
            el('span', { class: 'admin-file' }, el('span', { text: source(item) }), el('span', { text: size(weight(item)) })), mark(item))),
        button('', () => hide(item, !item.hidden), { kind: 'admin-icon', sign: item.hidden ? 'eyeOff' : 'eye', label: (item.hidden ? 'Volver a mostrar ' : 'Ocultar ') + item.title, dataset: { focus: 'hide ' + item.key } }));
    }
    async function hide(item, hidden) {
      await send('library/hide', 'POST', { key: item.key, hidden });
      const current = find(item.key);
      if (current) current.hidden = hidden;
      item.hidden = hidden;
      paintTitles();
      toast('«' + item.title + '» ' + (hidden ? 'ya no se ve en la página' : 'vuelve a verse en la página'));
      void cloud.reloadCatalog().catch(() => {});
    }
    const KINDS = [
      ['all', 'Todos', () => true], ['movie', 'Películas', (item) => item.type === 'movie'], ['tv', 'Series', (item) => item.type === 'tv'],
      ['review', 'Por revisar', (item) => item.status === 'review'], ['skipped', 'Sin ficha', (item) => item.status === 'skipped'], ['hidden', 'Ocultos', (item) => item.hidden]
    ];
    const ORDER = {
      new: (a, b) => b.addedAt - a.addedAt,
      az: (a, b) => a.title.localeCompare(b.title, 'es', { numeric: true }),
      size: (a, b) => weight(b) - weight(a)
    };
    function paintTitles() {
      const options = KINDS.map(([key, text, test]) => [key, text, data.titles.filter(test).length]).filter(([key, , count]) => count || key === 'all');
      if (!options.some(([key]) => key === filter.kind)) filter.kind = 'all';
      redraw(kinds, options.length > 1 && chips('Filtrar títulos', options, filter.kind, (kind) => { filter.kind = kind; filter.limit = SHOWN; paintTitles(); }));
      const words = norm(filter.text).split(/\s+/).filter(Boolean), test = KINDS.find(([key]) => key === filter.kind)[2];
      const found = data.titles.filter((item) => {
        if (!test(item)) return false;
        const text = words.length && norm([item.title, item.seriesName, item.year, item.genre, ...item.files.map((file) => file.name)].join(' '));
        return words.every((word) => text.includes(word));
      }).sort(ORDER[filter.sort]);
      if (!found.length) return redraw(titles, data.titles.length ? empty('Ningún título coincide', 'Prueba con otra palabra o con otro filtro') : empty('El catálogo está vacío', data.settings.root ? 'Pulsa «Actualizar ahora» para traer los vídeos de tu carpeta' : 'Primero elige tu carpeta de Google Drive'));
      redraw(titles, el('ul', { class: 'admin-titles' }, found.slice(0, filter.limit).map(titleCard)),
        found.length > filter.limit && el('button', { class: 'secondary admin-more', type: 'button', text: 'Ver más títulos', dataset: { focus: 'more' }, onclick: () => { filter.limit += SHOWN; paintTitles(); } }));
    }

    // ── Ventana de un título: sus datos, buscar otra ficha y sus archivos ──
    function openTitle(key, tab) {
      const item = find(key);
      if (!item) return;
      const box = sheet(item.title, 'admin-sheet--title');
      const saved = async () => { await refresh(); box.close(); void fill(); };
      let view = tab || (['review', 'searching', 'skipped'].includes(item.status) ? 'search' : 'data');
      const place = (file) => file.path + ' / ' + file.name;
      const entry = () => window.antooCatalog.entries().find((x) => (x.series ? 'tv:' + x.name.toLocaleLowerCase('es').trim() : 'movie:' + x.movie.fileId) === key);
      const panels = {
        data: () => form([
          el('label', {}, 'Título', el('input', { name: 'title', value: item.title, maxlength: 150, required: true })),
          el('div', { class: 'form-row' },
            el('label', {}, 'Género', el('select', { name: 'genre' }, GENRES.map((name) => el('option', { value: name, text: name, selected: name === (GENRES.includes(item.genre) ? item.genre : 'Otros') })))),
            el('label', {}, 'Año', el('input', { name: 'year', value: item.year, inputmode: 'numeric', maxlength: 4, pattern: '[0-9]{4}', placeholder: '2026' }))),
          el('label', {}, 'Sinopsis', el('textarea', { name: 'description', rows: 4, maxlength: 750, text: item.description })),
          el('div', { class: 'form-row' },
            el('label', {}, 'Portada', el('input', { name: 'poster', type: 'url', value: item.poster, maxlength: 1000, pattern: 'https://.*', placeholder: 'https://…' })),
            el('label', {}, 'Imagen de fondo', el('input', { name: 'backdrop', type: 'url', value: item.backdrop, maxlength: 1000, pattern: 'https://.*', placeholder: 'https://…' }))),
          item.type === 'tv' && el('p', { class: 'hint', text: 'Vale para toda la serie. El nombre de cada episodio se cambia en su página' })
        ], 'Guardar', async (fields) => {
          await send('metadata/item', 'PATCH', {
            key, title: fields.title.value.trim(), genre: fields.genre.value, year: fields.year.value.trim(), description: fields.description.value.trim(),
            poster: fields.poster.value.trim(), backdrop: fields.backdrop.value.trim(), rating: item.rating, duration: item.duration,
            tmdbId: item.tmdbId, seriesName: item.seriesName || undefined
          });
          toast('Cambios guardados');
          await saved();
        }),
        search: () => matcher(item, saved),
        files: () => el('ul', { class: 'admin-files' }, [...item.files].sort((a, b) => place(a).localeCompare(place(b), 'es', { numeric: true })).map((file) => el('li', {},
          el('span', {}, el('span', { class: 'admin-file', text: file.name }), el('small', { text: dots(file.path, file.height > 0 && file.height + 'p', size(file.size)) })),
          el('a', { class: 'admin-icon', href: 'https://drive.google.com/file/d/' + encodeURIComponent(file.fileId) + '/view', target: '_blank', rel: 'noopener', html: icon('external'), 'aria-label': 'Abrir en Drive ' + file.name, title: 'Abrir en Drive' }))))
      };
      const built = {};
      const draw = () => box.fill(
        el('div', { class: 'admin-title-head' }, poster(item.poster, item.type),
          el('div', { class: 'admin-title-about' },
            el('p', { class: 'admin-title-facts', text: dots(item.type === 'tv' ? 'Serie' : 'Película', item.year, item.genre !== 'Otros' && item.genre, length(item.duration), item.rating > 0 && 'Nota ' + item.rating.toFixed(1)) }),
            el('p', { class: 'admin-file', text: fileLine(item) }), mark(item)),
          el('div', { class: 'button-row' },
            !item.hidden && entry() && button('Ver en la página', () => leaveTo(() => window.antooCatalog.open(entry())), { kind: 'secondary small', sign: 'play' }),
            button(item.hidden ? 'Volver a mostrar' : 'Ocultar', async () => { await hide(item, !item.hidden); draw(); }, { kind: 'secondary small', sign: item.hidden ? 'eye' : 'eyeOff', dataset: { focus: 'hide' } }))),
        chips('Qué quieres ver', [['data', 'Datos'], ['search', 'Buscar ficha'], ['files', item.files.length > 1 ? 'Archivos' : 'Archivo', item.files.length > 1 ? item.files.length : undefined]], view, (next) => { view = next; draw(); }),
        built[view] ||= panels[view]());
      draw();
    }

    function paint() {
      const films = data.titles.filter((item) => item.type === 'movie').length, series = data.titles.filter((item) => item.type === 'tv');
      tools.hidden = !data.titles.length;
      lead.textContent = data.titles.length ? dots(plural(films, 'película', 'películas'), series.length > 0 && plural(series.length, 'serie', 'series'),
        series.length > 0 && plural(series.reduce((sum, item) => sum + item.files.length, 0), 'episodio', 'episodios'), size(data.titles.reduce((sum, item) => sum + weight(item), 0))) : 'Todavía sin títulos';
      paintTray();
      paintReview();
      paintTitles();
    }
    return {
      node,
      async open() {
        if (!data) { paintTray(); titles.replaceChildren(loading()); }
        try { await load(); } catch (error) {
          if (data) return toast(error.message);
          state.replaceChildren();
          return redraw(titles, failed(error, this.open.bind(this)));
        }
        // Se vuelve a mirar la carpeta al entrar, salvo que se acabe de hacer.
        if (!busy && !(Date.now() - checkedAt < 60000 && (plan || done))) void check();
        void fill();
      }
    };
  })();

  /* ───────── Personas ───────── */
  const people = (() => {
    let users = null, text = '';
    const lead = el('p', { class: 'admin-lead' }), list = el('div');
    const search = el('input', { type: 'search', placeholder: 'Buscar por nombre', 'aria-label': 'Buscar persona', autocomplete: 'off', hidden: true, oninput: () => { text = search.value; paint(); } });
    const node = el('div', { class: 'admin-section' },
      el('div', { class: 'admin-head' }, el('div', {}, el('h3', { text: 'Personas' }), lead),
        el('div', { class: 'admin-tools' }, search, el('button', { class: 'primary', type: 'button', html: icon('plus'), onclick: create }, el('span', { text: 'Añadir persona' })))),
      list);
    const seen = (user) => (user.lastPlay ? 'Vio algo ' + ago(user.lastPlay) : 'Todavía no ha visto nada');
    const tags = (user) => [user.role === 'admin' && 'Administrador', user.username === cloud.user?.username && 'Tú'].filter(Boolean);

    async function load() {
      users = (await request('/api/admin/users')).users;
      for (const user of users) cloud.setAvatar(user.username, user.avatarUrl);
      paint();
    }
    function paint() {
      const active = users.filter((user) => !user.disabled).length;
      lead.textContent = dots(plural(users.length, 'cuenta', 'cuentas'), active < users.length && plural(users.length - active, 'desactivada', 'desactivadas'));
      search.hidden = users.length < 8;
      const found = users.filter((user) => norm(user.username).includes(norm(text).trim()))
        .sort((a, b) => a.disabled - b.disabled || (b.role === 'admin') - (a.role === 'admin') || a.username.localeCompare(b.username, 'es'));
      redraw(list, found.length ? el('ul', { class: 'admin-people' }, found.map((user) => el('li', {},
        el('button', { class: 'admin-person' + (user.disabled ? ' is-off' : ''), type: 'button', dataset: { focus: user.id }, onclick: () => open(user) },
          cloud.avatarNode(user.username),
          el('span', { class: 'admin-person-text' }, el('strong', {}, user.username, tags(user).map((tag) => el('small', { text: tag }))),
            el('small', { text: dots(user.disabled ? 'Desactivada' : seen(user), user.profiles > 1 && plural(user.profiles, 'perfil', 'perfiles')) })),
          el('span', { class: 'admin-person-go', html: icon('right') }))))) : empty('Nadie coincide con la búsqueda'));
    }

    // Fácil de dictar y de escribir: sin letras que se confundan (l, 1, o, 0).
    function password() {
      const letters = 'abcdefghjkmnpqrstuvwxyz23456789', out = [];
      while (out.length < 12) for (const byte of crypto.getRandomValues(new Uint8Array(16))) if (byte < 248 && out.length < 12) out.push(letters[byte % letters.length]);
      return out.join('').replace(/(.{4})(?=.)/g, '$1-');
    }
    function passwordField() {
      const input = el('input', { name: 'password', value: password(), minlength: 8, maxlength: 128, required: true, autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false' });
      return el('div', { class: 'admin-password' }, el('label', {}, 'Contraseña', input), button('Otra', () => { input.value = password(); }, { sign: 'refresh', label: 'Generar otra contraseña' }));
    }
    // Los datos para entrar solo se ven aquí: el servidor guarda la contraseña cifrada.
    function access(box, title, username, secret) {
      const lines = [['Página', location.origin + '/antoopelis/'], ['Usuario', username], ['Contraseña', secret]];
      box.heading.textContent = title;
      box.fill(el('p', { class: 'admin-sheet-text', text: 'Cópialo ahora y envíaselo: la contraseña no se vuelve a mostrar.' }),
        el('dl', { class: 'admin-access' }, lines.map(([name, value]) => [el('dt', { text: name }), el('dd', { text: value })])),
        el('div', { class: 'button-row' }, button('Copiar los datos', () => copy('ANTOO\n' + lines.map((line) => line.join(': ')).join('\n')), { kind: 'primary', sign: 'copy' }), button('Listo', box.close)));
    }
    function create() {
      const box = sheet('Añadir persona');
      box.fill(form([
        el('label', {}, 'Nombre de usuario', el('input', { name: 'username', required: true, minlength: 3, maxlength: 32, pattern: '[A-Za-z][A-Za-z0-9_\\-]{2,31}', title: 'Entre 3 y 32 letras o números, sin espacios ni tildes', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false' }),
          el('small', { text: 'Letras y números, sin espacios ni tildes' })),
        passwordField()
      ], 'Crear la cuenta', async (fields) => {
        const username = fields.username.value.trim(), secret = fields.password.value;
        await send('users', 'POST', { username, password: secret });
        access(box, 'Cuenta creada', username, secret);
        void load().catch(() => {});
      }));
    }

    function open(user) {
      const box = sheet(user.username), own = user.username === cloud.user?.username, admin = user.role === 'admin';
      const row = (sign, text, run, kind = '') => button(text, run, { kind: ('hbo-profile-row ' + kind).trim(), sign });
      const change = async (body) => { await send('users/' + user.id, 'PATCH', body); await load(); };
      const back = () => el('button', { class: 'secondary', type: 'button', text: 'Cancelar', onclick: menu });
      function menu() {
        box.heading.textContent = user.username;
        box.fill(
          el('div', { class: 'admin-person-head' }, cloud.avatarNode(user.username, true),
            el('p', { text: dots(...tags(user), user.disabled && 'Desactivada', user.profiles > 0 && plural(user.profiles, 'perfil', 'perfiles')) || 'Cuenta activa' }),
            el('p', { text: dots(seen(user), user.created_at > 1e9 && 'creada ' + ago(user.created_at)) })),
          el('div', { class: 'admin-person-actions' },
            own ? row('key', 'Cambiar mi contraseña', () => { box.close(); cloud.changePassword(); }) : !admin && row('key', 'Poner otra contraseña', reset),
            row('camera', 'Cambiar la foto', photo),
            !admin && row(user.disabled ? 'unlock' : 'lock', user.disabled ? 'Volver a activar la cuenta' : 'Desactivar la cuenta', async () => {
              await change({ disabled: !user.disabled });
              user.disabled = user.disabled ? 0 : 1;
              toast(user.disabled ? user.username + ' ya no puede entrar' : user.username + ' puede entrar otra vez');
              menu();
            }),
            !admin && row('trash', 'Eliminar la cuenta', remove, 'is-danger')));
      }
      function reset() {
        box.heading.textContent = 'Otra contraseña para ' + user.username;
        box.fill(form([el('p', { class: 'admin-sheet-text', text: 'Se cerrará su sesión en todos sus dispositivos.' }), passwordField()], 'Cambiarla', async (fields) => {
          const secret = fields.password.value;
          await change({ password: secret });
          access(box, 'Contraseña cambiada', user.username, secret);
        }, { more: back() }));
      }
      function photo() {
        box.heading.textContent = 'Foto de ' + user.username;
        box.fill(form([
          el('label', {}, 'Dirección de la imagen', el('input', { name: 'photo', type: 'url', value: user.avatarUrl || '', maxlength: 1000, pattern: 'https://.*', placeholder: 'https://…' }),
            el('small', { text: 'Déjalo vacío para quitar la foto' }))
        ], 'Guardar', async (fields) => {
          const url = fields.photo.value.trim();
          await change({ avatarUrl: url });
          user.avatarUrl = url;
          toast(url ? 'Foto guardada' : 'Foto quitada');
          menu();
        }, { more: back() }));
      }
      function remove() {
        box.heading.textContent = 'Eliminar a ' + user.username;
        box.fill(form([
          el('p', { class: 'admin-sheet-text', text: 'Se borran su cuenta, sus perfiles, lo que tenía a medias y sus sugerencias. No se puede deshacer.' }),
          el('label', {}, 'Escribe ' + user.username + ' para confirmar', el('input', { name: 'confirm', required: true, autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false' }))
        ], 'Eliminar la cuenta', async (fields) => {
          if (norm(fields.confirm.value).trim() !== norm(user.username)) throw Error('El nombre no coincide');
          await send('users/' + user.id, 'DELETE');
          toast('Cuenta de ' + user.username + ' eliminada');
          box.close();
          await load();
          void suggestions.load().catch(() => {});
        }, { more: back(), danger: true }));
      }
      menu();
    }
    return { node, async open() { if (!users) list.replaceChildren(loading()); try { await load(); } catch (error) { redraw(list, failed(error, this.open.bind(this))); } } };
  })();

  /* ───────── Sugerencias ───────── */
  const suggestions = (() => {
    const LABELS = { pending: ['Pendientes', 'Pendiente'], added: ['Añadidas', 'Añadida'], declined: ['Descartadas', 'Descartada'] };
    let rows = null, view = 'pending';
    const lead = el('p', { class: 'admin-lead' }), filters = el('div'), list = el('div');
    const node = el('div', { class: 'admin-section' }, el('div', { class: 'admin-head' }, el('div', {}, el('h3', { text: 'Sugerencias' }), lead)), filters, list);
    const count = (status) => rows.filter((row) => row.status === status).length;

    async function load() {
      rows = (await request('/api/admin/suggestions')).suggestions;
      setBadge('suggestions', count('pending'), 'pendientes');
      paint();
    }
    async function move(row, status) {
      await send('suggestions/' + row.id, 'PATCH', { status });
      row.status = status;
      setBadge('suggestions', count('pending'), 'pendientes');
      paint();
    }
    function paint() {
      lead.textContent = count('pending') ? 'Lo que piden ver las personas' : 'No hay ninguna pendiente';
      redraw(filters, chips('Filtrar sugerencias', Object.entries(LABELS).map(([key, [text]]) => [key, text, count(key)]), view, (next) => { view = next; paint(); }));
      const found = rows.filter((row) => row.status === view);
      if (!found.length) return redraw(list, view === 'pending' ? empty('Nada pendiente', 'Cuando alguien pida un título aparecerá aquí') : empty('Nada por aquí'));
      redraw(list, el('ul', { class: 'admin-suggestions' }, found.map((row) => {
        const have = row.status !== 'added' && cloud.findTitle(row.title), name = row.title + (row.year ? ' (' + row.year + ')' : '');
        return el('li', { class: 'admin-suggestion' },
          el('div', { class: 'admin-suggestion-text' },
            el('strong', { text: name }),
            el('small', { text: dots(row.type === 'tv' ? 'Serie' : 'Película', row.username, ago(row.createdAt)) }),
            row.note && el('p', { text: row.note }),
            have && el('p', { class: 'admin-have', html: icon('check') }, 'Ya está en el catálogo: ' + (have.seriesTitle || have.title))),
          el('div', { class: 'button-row' },
            row.status === 'pending' && button(have ? 'Marcar como añadida' : 'Ya la añadí', () => move(row, 'added'), { kind: (have ? 'primary' : 'secondary') + ' small' }),
            row.status === 'pending' && button('Descartar', () => move(row, 'declined'), { kind: 'secondary small' }),
            row.status !== 'pending' && button('Volver a pendientes', () => move(row, 'pending'), { kind: 'secondary small' }),
            button('', () => copy(name), { kind: 'admin-icon', sign: 'copy', label: 'Copiar ' + name })));
      })));
    }
    return { node, load, async open() { if (!rows) list.replaceChildren(loading()); try { await load(); } catch (error) { redraw(list, failed(error, this.open.bind(this))); } } };
  })();

  /* ───────── Actividad ───────── */
  const activity = (() => {
    const FAILURES = {
      PLAYBACK_START: 'No llegó a empezar', MEDIA_DECODE: 'El dispositivo no pudo leer el vídeo', MEDIA_FORMAT: 'El dispositivo no admite ese formato',
      NETWORK: 'Falló la conexión o Google Drive', PLAYER_ERROR: 'Falló el reproductor'
    };
    let days = 30, shown = 0;
    const filters = el('div'), body = el('div', { class: 'admin-activity' });
    const node = el('div', { class: 'admin-section' }, el('div', { class: 'admin-head' }, el('h3', { text: 'Actividad' }), filters), body);

    const ranked = (title, rows, none, draw) => el('section', { class: 'admin-card' }, el('h4', { text: title }),
      rows.length ? el('ol', { class: 'admin-rank' }, rows.map((row) => el('li', {}, draw(row, row.plays / rows[0].plays)))) : el('p', { class: 'admin-none', text: none }));
    // El mismo fallo del mismo título se cuenta una vez, con cuántas veces pasó y a quién.
    function grouped(errors) {
      const groups = new Map();
      for (const row of errors) {
        const key = row.title + '|' + row.errorCode, group = groups.get(key) || { ...row, times: 0, people: new Set() };
        group.times++; group.people.add(row.username);
        groups.set(key, group);
      }
      return [...groups.values()];
    }
    function paint(data) {
      const totals = Object.fromEntries(data.summary.map((row) => [row.event_type, row])), total = (type) => totals[type]?.total || 0;
      const figure = (label, value, kind) => el('div', { class: 'admin-figure' + (kind ? ' is-' + kind : '') }, el('dt', { text: label }), el('dd', { text: number(value) }));
      const failures = grouped(data.recentErrors);
      redraw(body,
        el('dl', { class: 'admin-figures' }, figure('Reproducciones', total('play')), figure('Vistas hasta el final', total('complete')), figure('Personas activas', totals.play?.users || 0), figure('Fallos al reproducir', total('error'), total('error') > 0 && 'bad')),
        el('div', { class: 'admin-columns' },
          ranked('Lo más visto', data.topTitles, 'Nadie ha visto nada en estos días', (row, share) => [poster(row.poster, row.type),
            el('div', { class: 'admin-rank-text' }, el('strong', { text: row.title }), el('small', { text: dots(plural(row.plays, 'vez', 'veces'), plural(row.viewers, 'persona', 'personas')) }), bar(share))]),
          ranked('Quién ve más', data.topUsers, 'Nadie ha visto nada en estos días', (row, share) => [cloud.avatarNode(row.username),
            el('div', { class: 'admin-rank-text' }, el('strong', { text: row.username }), el('small', { text: plural(row.plays, 'reproducción', 'reproducciones') }), bar(share))])),
        el('section', { class: 'admin-card' }, el('h4', { text: 'Fallos recientes' }),
          failures.length ? el('ul', { class: 'admin-lines' }, failures.map((row) => el('li', {}, el('span', { text: row.title }),
            el('small', { text: dots(FAILURES[row.errorCode] || 'No se pudo reproducir', [...row.people].join(', '), row.times > 1 && row.times + ' veces', ago(row.createdAt)) }))))
            : el('p', { class: 'admin-none', text: 'Sin fallos en estos días' })));
    }
    async function load() {
      const turn = ++shown;
      redraw(filters, chips('Periodo', [[7, '7 días'], [30, '30 días'], [90, '90 días']], days, (next) => { days = next; void open(); }));
      const data = await request('/api/admin/activity?days=' + days);
      if (turn === shown) paint(data);
    }
    async function open() {
      if (!body.childElementCount) body.replaceChildren(loading());
      try { await load(); } catch (error) { redraw(body, failed(error, open)); }
    }
    return { node, open };
  })();

  /* ───────── Sistema ───────── */
  const system = (() => {
    const list = el('div', { class: 'admin-health' });
    const node = el('div', { class: 'admin-section' }, el('div', { class: 'admin-head' }, el('h3', { text: 'Sistema' })), list);
    // Una copia de hace más de dos días cuenta como fallo aunque nadie haya avisado.
    const stale = (backup) => !backup.okAt || Date.now() / 1000 - backup.okAt > 172800;
    async function load(path = 'health') {
      const [health, cards] = await Promise.all([request('/api/admin/' + path), request('/api/admin/metadata/status').catch(() => null)]);
      const { drive, backup } = health, unsought = cards ? cards.pending + cards.working : 0;
      const bad = drive.ok === false || (backup.configured && stale(backup)) || cards?.configured === false;
      setBadge('system', bad ? '!' : 0, 'algo necesita tu atención');
      const row = (ok, name, text, detail, action) => el('li', { class: 'admin-check is-' + (ok === null ? 'unknown' : ok ? 'good' : 'bad'), html: icon(ok === null ? 'info' : ok ? 'check' : 'warning') },
        el('div', { class: 'admin-check-text' }, el('strong', { text: name }), el('p', { text }), detail), action);
      redraw(list, el('ul', { class: 'admin-checks' },
        row(drive.configured === false ? false : drive.ok, 'Google Drive',
          drive.configured === false ? 'El servidor no tiene acceso: no se puede reproducir ni actualizar el catálogo'
            : drive.ok ? dots('Conectado', drive.limit > 0 ? size(drive.usage) + ' de ' + size(drive.limit) + ' ocupados' : size(drive.usage) && size(drive.usage) + ' ocupados', drive.checkedAt && 'comprobado ' + ago(drive.checkedAt))
              : drive.ok === false ? (drive.error || 'Sin acceso') + ' Hay que renovar GOOGLE_REFRESH_TOKEN en Cloudflare' : 'Todavía sin comprobar',
          drive.ok && drive.limit > 0 && bar(drive.usage / drive.limit),
          button('Comprobar ahora', () => load('health?refresh=1'), { kind: 'secondary small', dataset: { focus: 'drive' } })),
        row(backup.configured ? !stale(backup) : false, 'Copias de seguridad',
          !backup.configured ? 'Sin configurar: falta el almacén de copias en Cloudflare'
            : dots(backup.okAt ? 'Última copia ' + ago(backup.okAt) : 'Todavía no hay ninguna copia', backup.last?.ok === false && 'el último intento falló: ' + backup.last.error),
          el('small', { text: 'Cada día se guardan las cuentas, las fichas y lo que cada persona va viendo. Los vídeos siguen en Drive' }),
          backup.configured && button('Hacer una copia ahora', async () => { await send('backup', 'POST'); toast('Copia guardada'); await load(); }, { kind: 'secondary small', dataset: { focus: 'backup' } })),
        cards && row(cards.configured, 'Portadas y sinopsis',
          !cards.configured ? 'Sin conectar con TMDB: falta TMDB_READ_ACCESS_TOKEN en Cloudflare'
            : dots('Conectado con TMDB', unsought ? plural(unsought, 'título', 'títulos') + ' por buscar' : 'todo buscado')),
        row(health.alerts ? true : null, 'Avisos', health.alerts ? 'Encendidos: si algo falla, te llega un aviso' : 'Apagados: si algo falla, solo lo verás aquí')));
    }
    return { node, load, async open() { if (!list.childElementCount) list.replaceChildren(loading()); try { await load(); } catch (error) { redraw(list, failed(error, this.open.bind(this))); } } };
  })();

  /* ───────── El panel ───────── */
  const SECTIONS = [
    { id: 'catalog', sign: 'film', name: 'Catálogo', part: catalog }, { id: 'people', sign: 'users', name: 'Personas', part: people },
    { id: 'suggestions', sign: 'message', name: 'Sugerencias', part: suggestions }, { id: 'activity', sign: 'activity', name: 'Actividad', part: activity },
    { id: 'system', sign: 'server', name: 'Sistema', part: system }
  ];
  let current = 'catalog';
  for (const section of SECTIONS) {
    section.badge = el('span', { class: 'admin-badge', hidden: true });
    section.tab = el('button', { type: 'button', html: icon(section.sign), dataset: { section: section.id }, onclick: () => show(section.id) }, el('span', { text: section.name }), section.badge);
    section.part.node.hidden = true;
  }
  const panel = el('dialog', { id: 'noctra-admin-dialog', class: 'hbo-fullpage', 'aria-labelledby': 'admin-heading' },
    el('div', { class: 'admin-side' },
      el('button', { class: 'admin-exit', type: 'button', html: icon('back'), 'aria-label': 'Volver a ANTOO', onclick: () => panel.close() }, el('span', { text: 'Volver' })),
      el('h2', { id: 'admin-heading', text: 'Administrar' }),
      el('nav', { class: 'admin-nav', 'aria-label': 'Secciones de administración' }, SECTIONS.map((section) => section.tab))),
    el('div', { class: 'admin-main' }, SECTIONS.map((section) => section.part.node)));
  document.body.append(panel);
  // «Atrás» en el móvil cierra primero la ventana que haya encima y luego el panel.
  window.antooRoutes?.step?.(panel, 'admin', () => {
    const top = [...document.querySelectorAll('.admin-sheet[open]')].at(-1);
    top?.close();
    return Boolean(top);
  });

  function setBadge(id, value, meaning) {
    const { badge } = SECTIONS.find((section) => section.id === id);
    badge.hidden = !value;
    badge.classList.toggle('is-alert', value === '!');
    badge.replaceChildren(el('span', { 'aria-hidden': 'true', text: value }), el('span', { class: 'hbo-sr', text: value ? ', ' + (value === '!' ? '' : value + ' ') + meaning : '' }));
  }
  function show(id) {
    const changed = id !== current;
    current = id;
    for (const section of SECTIONS) {
      const active = section.id === id;
      section.part.node.hidden = !active;
      active ? section.tab.setAttribute('aria-current', 'true') : section.tab.removeAttribute('aria-current');
      if (active) section.tab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
    if (changed) panel.scrollTop = 0;
    void SECTIONS.find((section) => section.id === id).part.open();
  }
  // Cerrar el panel también retira su paso del historial: hay que esperar a eso antes de ir a otra página.
  function leaveTo(run) {
    for (const node of document.querySelectorAll('.admin-sheet[open]')) node.close();
    if (!history.state?.admin) { panel.close(); return run(); }
    window.addEventListener('popstate', () => setTimeout(run), { once: true });
    panel.close();
  }
  function open(section = current) {
    if (cloud.user?.role !== 'admin') return;
    if (!panel.open) panel.showModal();
    show(section);
    // Los avisos de las demás secciones, para saber dónde hace falta mirar.
    if (section !== 'suggestions') void suggestions.load().catch(() => {});
    if (section !== 'system') void system.load().catch(() => {});
  }
  window.antooAdmin = Object.freeze({ open });
})();
