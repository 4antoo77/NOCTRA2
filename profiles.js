/* ANTOO · perfiles dentro de una cuenta («¿Quién está viendo?»).
 * Cada perfil tiene su propio progreso, «Mi lista» y títulos vistos (el servidor los separa por la cabecera X-Profile).
 * Se carga justo después de iniciar sesión, antes que el resto de la aplicación.
 */
(() => {
  'use strict';
  // Dibujo y color de fondo de cada avatar.
  const AVATARS = {
    a1: ['🦊', '#7d431f'],
    a2: ['🐼', '#4a5465'],
    a3: ['🦁', '#7a5a18'],
    a4: ['🐯', '#7f4b17'],
    a5: ['🐸', '#2f6340'],
    a6: ['🐙', '#7d385c'],
    a7: ['🦄', '#5a478f'],
    a8: ['🐧', '#2e5287'],
    a9: ['🦉', '#514180'],
    a10: ['🐺', '#4d525c'],
    a11: ['🐱', '#823b4c'],
    a12: ['🐶', '#6d4c2d']
  };
  const { icon } = window.antooUI;
  const mk = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };
  let cloud = null,
    profiles = [],
    maxProfiles = 5,
    current = null,
    dirty = false,
    enabled = false;

  const sessionKey = () => 'noctra2.profile.' + (cloud?.user?.id ?? 'x');
  const lastKey = () => 'noctra2.profile-last.' + (cloud?.user?.id ?? 'x');
  const introKey = () => 'noctra2.profile-intro.' + (cloud?.user?.id ?? 'x');
  const read = (store, key) => {
    try {
      return store.getItem(key) || '';
    } catch {
      return '';
    }
  };
  const write = (store, key, value) => {
    try {
      value == null ? store.removeItem(key) : store.setItem(key, value);
    } catch {
      /* modo privado: se pedirá de nuevo en la próxima sesión */
    }
  };

  function avatarNode(profile, size) {
    const node = mk('span', 'hp-avatar' + (size ? ' hp-avatar--' + size : ''));
    node.setAttribute('aria-hidden', 'true');
    const preset = AVATARS[profile?.avatar];
    if (preset) {
      node.style.background = preset[1];
      node.textContent = preset[0];
      return node;
    }
    const own = String(profile?.photo || '');
    const url = /^data:image\/(?:jpeg|png|webp);base64,/.test(own) ? own : String(cloud?.user?.avatarUrl || '');
    node.style.background = '#4a3f78';
    if (/^https:\/\//i.test(url) || url === own) {
      const img = document.createElement('img');
      img.alt = '';
      img.referrerPolicy = 'no-referrer';
      img.src = url;
      img.addEventListener('error', () => {
        img.remove();
        node.textContent = String(profile?.name || '?').slice(0, 1).toUpperCase();
      });
      node.append(img);
    } else node.textContent = String(profile?.name || '?').slice(0, 1).toUpperCase();
    return node;
  }

  // Reduce la foto elegida a un cuadrado de 256 px (JPEG) para que pese unos 20-40 KB y quepa en el servidor.
  async function resizePhoto(file) {
    if (!file || !/^image\//.test(file.type)) throw new Error('Elige un archivo de imagen.');
    const bmp = await createImageBitmap(file).catch(() => null);
    if (!bmp) throw new Error('No se pudo leer esa imagen. Prueba con un JPG o PNG.');
    const side = Math.min(bmp.width, bmp.height);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, 256, 256);
    ctx.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, 256, 256);
    bmp.close?.();
    for (const q of [0.88, 0.75, 0.6]) {
      const data = canvas.toDataURL('image/jpeg', q);
      if (data.length <= 150000) return data;
    }
    throw new Error('La imagen es demasiado pesada.');
  }

  function apply(profile) {
    current = profile;
    const first = profiles[0] && Number(profiles[0].id) === Number(profile.id);
    cloud.setProfile({ ...profile, scope: first ? String(cloud.user.id) : cloud.user.id + '.p' + profile.id });
    write(sessionStorage, sessionKey(), String(profile.id));
    write(localStorage, lastKey(), String(profile.id));
  }

  async function reload() {
    const data = await cloud.request('/api/profiles');
    profiles = data.profiles || [];
    maxProfiles = Number(data.max) || 5;
    return profiles;
  }

  /* ───────── Pantalla «¿Quién está viendo?» ───────── */
  function chooser({ closable = false } = {}) {
    return new Promise(resolve => {
      document.getElementById('noctra-profiles')?.remove();
      const root = mk('div', 'hp-screen');
      root.id = 'noctra-profiles';
      root.setAttribute('role', 'dialog');
      root.setAttribute('aria-modal', 'true');
      root.setAttribute('aria-labelledby', 'hp-title');
      const box = mk('div', 'hp-box');
      const title = mk('h1', 'hp-title', '¿Quién está viendo?');
      title.id = 'hp-title';
      const grid = mk('div', 'hp-grid');
      const actions = mk('div', 'hp-actions');
      const manage = mk('button', 'secondary hp-manage', 'Administrar perfiles');
      manage.type = 'button';
      let editing = false;
      const app = document.getElementById('noctra-app');
      const done = profile => {
        root.remove();
        app.inert = false;
        document.documentElement.classList.remove('hp-open');
        resolve(profile);
      };
      const message = mk('p', 'hp-error');
      message.setAttribute('role', 'alert');

      function paint() {
        title.textContent = editing ? 'Administrar perfiles' : '¿Quién está viendo?';
        manage.textContent = editing ? 'Listo' : 'Administrar perfiles';
        actions.hidden = false;
        grid.replaceChildren();
        for (const p of profiles) {
          const tile = mk('button', 'hp-tile');
          tile.type = 'button';
          const art = avatarNode(p, 'xl');
          if (editing) {
            const badge = mk('span', 'hp-edit-badge');
            badge.innerHTML = icon('edit');
            art.append(badge);
          }
          tile.append(art, mk('span', 'hp-name', p.name));
          tile.setAttribute('aria-label', (editing ? 'Editar perfil ' : 'Entrar como ') + p.name);
          if (Number(p.id) === Number(current?.id)) tile.classList.add('is-current');
          tile.addEventListener('click', () => (editing ? form(p) : done(p)));
          grid.append(tile);
        }
        if (profiles.length < maxProfiles) {
          const add = mk('button', 'hp-tile hp-tile--add');
          add.type = 'button';
          const plus = mk('span', 'hp-avatar hp-avatar--xl hp-avatar--add');
          plus.innerHTML = icon('plus');
          add.append(plus, mk('span', 'hp-name', 'Añadir perfil'));
          add.addEventListener('click', () => form(null));
          grid.append(add);
        }
        (grid.querySelector('.is-current') || grid.firstElementChild)?.focus?.();
      }

      function form(profile) {
        const isNew = !profile;
        actions.hidden = true; // el formulario trae sus propios botones
        grid.replaceChildren();
        title.textContent = isNew ? 'Nuevo perfil' : 'Editar perfil';
        const f = mk('form', 'hp-form');
        const label = mk('label', null, 'Nombre');
        const input = document.createElement('input');
        input.maxLength = 24;
        input.required = true;
        input.autocomplete = 'off';
        input.value = profile?.name || '';
        label.append(input);
        let chosen = profile?.avatar || 'a' + (1 + (profiles.length % 12));
        const picker = mk('div', 'hp-picker');
        picker.setAttribute('role', 'radiogroup');
        picker.setAttribute('aria-label', 'Avatar');
        const options = Object.keys(AVATARS);
        if (profile?.avatar === 'user') options.unshift('user');
        let photoData = profile?.photo || '',
          photoChanged = false;
        const paintPicker = () =>
          picker.querySelectorAll('button[data-key]').forEach(b => b.setAttribute('aria-checked', String(b.dataset.key === chosen)));
        for (const key of options) {
          const b = mk('button', 'hp-pick');
          b.type = 'button';
          b.dataset.key = key;
          b.setAttribute('role', 'radio');
          b.setAttribute('aria-label', 'Avatar ' + (AVATARS[key]?.[0] || 'de la cuenta'));
          b.append(avatarNode({ avatar: key, name: profile?.name }, 'md'));
          b.addEventListener('click', () => {
            chosen = key;
            paintPicker();
          });
          picker.append(b);
        }
        // Foto propia: se elige un archivo del dispositivo y se sube al guardar.
        const photoSlot = mk('span', 'hp-photo-slot');
        const file = document.createElement('input');
        file.type = 'file';
        file.accept = 'image/*';
        file.hidden = true;
        const upload = mk('button', 'hp-pick hp-pick--upload');
        upload.innerHTML = icon('camera');
        upload.type = 'button';
        upload.setAttribute('aria-label', 'Subir una foto');
        upload.title = 'Subir una foto';
        upload.addEventListener('click', () => file.click());
        const paintPhoto = () => {
          photoSlot.replaceChildren();
          if (photoData) {
            const b = mk('button', 'hp-pick');
            b.type = 'button';
            b.dataset.key = 'photo';
            b.setAttribute('role', 'radio');
            b.setAttribute('aria-label', 'Tu foto');
            b.append(avatarNode({ avatar: 'photo', photo: photoData, name: input.value }, 'md'));
            b.addEventListener('click', () => {
              chosen = 'photo';
              paintPicker();
            });
            photoSlot.append(b);
          }
          paintPicker();
        };
        file.addEventListener('change', async () => {
          const f = file.files && file.files[0];
          file.value = '';
          if (!f) return;
          message.textContent = '';
          try {
            photoData = await resizePhoto(f);
            photoChanged = true;
            chosen = 'photo';
            paintPhoto();
          } catch (err) {
            message.textContent = err.message;
          }
        });
        picker.prepend(photoSlot);
        picker.append(upload, file);
        paintPhoto();
        const row = mk('div', 'hp-row');
        const save = mk('button', 'primary', isNew ? 'Crear perfil' : 'Guardar');
        save.type = 'submit';
        const cancel = mk('button', 'secondary', 'Cancelar');
        cancel.type = 'button';
        cancel.addEventListener('click', paint);
        row.append(save, cancel);
        if (!isNew && profiles.length > 1) {
          const del = mk('button', 'secondary hp-delete', 'Eliminar perfil');
          del.type = 'button';
          del.addEventListener('click', async () => {
            if (!confirm('¿Eliminar el perfil «' + profile.name + '»? Se borran su Mi lista, su progreso y sus títulos vistos.')) return;
            try {
              await cloud.request('/api/profiles/' + profile.id, { method: 'DELETE' });
              dirty = true;
              if (Number(current?.id) === Number(profile.id)) write(sessionStorage, sessionKey(), null);
              await reload();
              message.textContent = '';
              paint();
            } catch (e) {
              message.textContent = e.message;
            }
          });
          row.append(del);
        }
        f.append(label, picker, row);
        f.addEventListener('submit', async e => {
          e.preventDefault();
          message.textContent = '';
          save.disabled = true;
          try {
            const name = input.value.trim();
            const emoji = chosen === 'photo' ? undefined : chosen;
            let id = profile?.id;
            if (isNew) id = (await cloud.request('/api/profiles', { method: 'POST', body: { name, avatar: emoji } })).profile.id;
            else await cloud.request('/api/profiles/' + profile.id, { method: 'PATCH', body: { name, ...(emoji ? { avatar: emoji } : {}) } });
            if (chosen === 'photo') {
              if (photoChanged) await cloud.request('/api/profiles/' + id + '/photo', { method: 'PUT', body: { photo: photoData } });
              else if (profile?.avatar !== 'photo')
                await cloud.request('/api/profiles/' + id, { method: 'PATCH', body: { avatar: 'photo' } });
            }
            dirty = true;
            await reload();
            if (current) current = profiles.find(p => Number(p.id) === Number(current.id)) || current;
            paint();
          } catch (err) {
            message.textContent = err.message;
            save.disabled = false;
          }
        });
        grid.append(f);
        input.focus();
      }

      manage.addEventListener('click', () => {
        editing = !editing;
        message.textContent = '';
        paint();
      });
      actions.append(manage);
      if (closable) {
        const close = mk('button', 'hp-close');
        close.innerHTML = icon('close');
        close.type = 'button';
        close.setAttribute('aria-label', 'Cerrar');
        close.addEventListener('click', () => done(null));
        root.addEventListener('keydown', e => {
          if (e.key === 'Escape') done(null);
        });
        root.append(close);
      }
      box.append(title, grid, message, actions);
      root.append(box);
      document.body.append(root);
      app.inert = true;
      document.documentElement.classList.add('hp-open');
      paint();
    });
  }

  /* ───────── Datos del perfil: Mi lista y vistos en el servidor ───────── */
  async function loadData() {
    const data = await cloud.request('/api/profile/data');
    // «Mi lista» antigua (guardada solo en este navegador): se sube una vez al primer perfil de la cuenta.
    const flag = 'noctra2.favorites.migrated.' + cloud.user.id;
    if (!read(localStorage, flag) && profiles[0] && Number(profiles[0].id) === Number(current.id)) {
      let local = [];
      try {
        local = JSON.parse(read(localStorage, 'noctra2.favorites') || '[]');
      } catch {
        local = [];
      }
      const keys = local.filter(k => typeof k === 'string' && /^[A-Za-z0-9_-]{10,150}$/.test(k) && !data.favorites.includes(k));
      try {
        for (let i = 0; i < keys.length; i += 300)
          await cloud.request('/api/profile/favorites', { method: 'POST', body: { keys: keys.slice(i, i + 300) } });
        data.favorites.push(...keys);
        write(localStorage, flag, '1');
      } catch (e) {
        console.warn('ANTOO: no se pudo mover Mi lista al servidor.', e);
      }
    }
    cloud.setProfileData(data);
  }

  async function init(api) {
    cloud = api;
    try {
      await reload();
      enabled = true;
    } catch (e) {
      // Worker sin la versión con perfiles: la aplicación sigue funcionando como antes.
      console.warn('ANTOO: perfiles no disponibles.', e);
      return;
    }
    const saved = Number(read(sessionStorage, sessionKey()));
    let pick = profiles.find(p => Number(p.id) === saved);
    // La primera vez que una cuenta entra en un navegador se muestra «¿Quién está viendo?» aunque solo tenga un perfil,
    // para que pueda crear más o administrarlos. Después, con un solo perfil se entra directo.
    const firstTime = !read(localStorage, introKey());
    if (!pick && profiles.length === 1 && !firstTime) pick = profiles[0];
    if (!pick) {
      const last = Number(read(localStorage, lastKey()));
      current = profiles.find(p => Number(p.id) === last) || null;
      pick = await chooser();
    }
    write(localStorage, introKey(), '1');
    apply(pick);
    await loadData();
  }

  // «Cambiar de perfil» abre «¿Quién está viendo?», que ya incluye «Administrar perfiles» (crear, renombrar, eliminar).
  async function manageProfiles() {
    if (!enabled) return;
    await reload();
    // El diálogo del perfil está en la capa superior del navegador: se cierra para que se vea la pantalla de perfiles.
    document.getElementById('antoo-profile-dialog')?.close();
    dirty = false;
    const picked = await chooser({ closable: true });
    // Elegir otro perfil, o editar/eliminar alguno, se refleja recargando la página.
    if (picked) write(sessionStorage, sessionKey(), String(picked.id));
    if (picked || dirty) location.reload();
  }

  window.noctraProfiles = {
    init,
    avatarNode,
    manageProfiles,
    get enabled() {
      return enabled;
    },
    get current() {
      return current;
    },
    get count() {
      return profiles.length;
    }
  };
})();
