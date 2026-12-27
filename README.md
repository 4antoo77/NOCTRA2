# ANTOO

Sitio web de **ANTOO** (`https://antooserver.win/`) y su plataforma privada de películas y series **ANTOO** (`/antoopelis/`).

- **Frontend**: archivos estáticos (HTML, CSS y JavaScript sin framework) publicados con GitHub Pages detrás de Cloudflare.
- **Backend**: un Cloudflare Worker (`backend/`) con base de datos D1. Gestiona usuarios, sesiones, catálogo compartido, metadatos de TMDB, progreso de reproducción y el proxy de video desde Google Drive.
- **Reproductor**: ANTOO Universal Player, con tres motores con respaldo automático (nativo → Movi → AVPlayer/WASM).

> **Lo que NO es:** no es DRM ni protege contra copias. Los enlaces de reproducción duran 4 h y se pueden compartir hasta caducar. Úsalo solo con contenido que tengas derecho a compartir.

## Estructura

| Ruta | Qué es |
| --- | --- |
| `index.html`, `assets/` | Página principal de ANTOO (+ fuentes locales, íconos, `sw-register.js`) |
| `antoopelis/index.html` | Aplicación ANTOO (se activa tras iniciar sesión; `auth.js` carga el resto) |
| `antoo-ui.css`, `antoo-ui.js` | Base de la interfaz: colores, tamaños, íconos, botones y páginas a pantalla completa |
| `antoo-admin.css` | Estilos del panel de administración |
| `auth.js`, `app.js`, `drive.js`, `hbo-ui.js`, `watch-state.js`… | Lógica de la aplicación |
| `profiles.js`, `ux.js` | Perfiles («¿Quién está viendo?»), búsqueda, vista previa y tamaño de letra |
| `antoo-universal-player.*`, `antoo-player-core.js`, `avplayer-*` | Reproductor y motores |
| `sw.js` | Service Worker (PWA, caché sin conexión) |
| `backend/src/index.js` | Router del Worker |
| `backend/src/lib/` | Módulos: `auth`, `users`, `profiles` (perfiles, Mi lista y vistos), `suggestions`, `watch`, `catalog`, `metadata` (TMDB), `stream` (Drive), `ops` (salud y copias) |
| `backend/migrations/` | Esquema de D1 |
| `scripts/` | `check`, `stamp`, `build`, `e2e`, `restore-backup` |
| `tests/` | Pruebas (`node --test`) |
| `.github/workflows/` | CI y publicación opcional minificada |

## Desarrollo

Requiere Node.js 22+.

```bash
npm install
npm run dev          # sitio en http://localhost:3000
npm test             # pruebas del Worker (con SQLite real) y del frontend
npm run lint         # sintaxis, JSON, CSS, referencias de archivos y ESLint
npm run stamp        # actualiza los ?v=… de los recursos según su contenido
npm run build        # genera dist/ minificado
npm run e2e          # navegador real + Worker real (necesita Playwright/Chromium)
```

`npm run stamp` reemplaza el versionado manual (`?v=20261013-algo`): cada recurso lleva un hash de su contenido, así el navegador descarga solo lo que cambió. La CI falla si olvidas ejecutarlo (`npm run stamp:check`).

`npm run e2e` abre Chromium, inicia sesión contra el Worker real (sobre SQLite), fuerza el cambio de contraseña corta, comprueba el catálogo, filtros, móvil, panel de administración, CSP, service worker, accesibilidad (axe-core) y la **sesión por cookie**.

## Publicar el frontend

**Opción A — la actual (sin cambios):** GitHub Pages con *Deploy from a branch* (`main`, `/ (root)`). Se publica el contenido tal cual. El dominio está en `CNAME`.

**Opción B — minificado (opcional):** en GitHub → *Settings → Pages → Source = GitHub Actions* y ejecuta el workflow **Publicar sitio (minificado)** desde la pestaña *Actions*. Publica `dist/` (JS/CSS minificados, ~25 % menos). No actives la opción B sin cambiar el *Source*, o el workflow fallará.

## Backend (Cloudflare Worker + D1)

Desde `backend/` (PowerShell o terminal):

```bash
npm install
npx wrangler login
npx wrangler d1 migrations apply noctra2-db --remote
npx wrangler deploy
```

`backend/wrangler.toml` ya trae el `database_id` y `PAGES_ORIGIN = "https://antooserver.win"` (origen exacto del sitio, sin barra final). La URL del Worker va en `config.js` (`API_BASE`).

### Secretos (`npx wrangler secret put NOMBRE`)

| Secreto | Para qué | Obligatorio |
| --- | --- | --- |
| `BOOTSTRAP_SECRET` | Código de un solo uso para crear al administrador (≥ 24 caracteres) | Solo al inicio |
| `STREAM_SIGNING_KEY` | Firma de los enlaces de video (≥ 32 caracteres, distinta de la anterior) | Sí |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN` | Acceso de lectura a tu Drive para reproducir | Sí, para ver video |
| `TMDB_READ_ACCESS_TOKEN` | Carátulas, sinopsis y fondos automáticos | Recomendado |
| `ALERT_WEBHOOK_URL` | URL `https://` de Discord/Slack/ntfy para avisos | Opcional |

Nunca pongas secretos en `config.js`, GitHub ni en chats. Las contraseñas se guardan con PBKDF2 + sal.

## Sesiones: token o cookie HttpOnly

Hoy `config.js` apunta a `*.workers.dev`, que es **otro sitio** que `antooserver.win`; por eso la sesión viaja como token (guardado en el navegador). Es lo más compatible, pero un XSS podría robarlo. La opción segura es servir la API bajo tu dominio para usar una **cookie HttpOnly** que el JavaScript no puede leer:

1. En `backend/wrangler.toml` quita el `#` de la línea `routes = [...]` (dominio `api.antooserver.win`; tu zona debe estar en Cloudflare).
2. `npx wrangler deploy`.
3. En `config.js` cambia `API_BASE` a `https://api.antooserver.win`.

No hay nada más que tocar: el sitio detecta que la API es del mismo sitio y activa la cookie automáticamente (se puede forzar con `COOKIE_SESSIONS: true/false` en `config.js`). Las escrituras con cookie exigen el `Origin` autorizado (protección CSRF) y los tokens antiguos guardados se eliminan solos.

## Reproducción privada desde Google Drive

Crea un cliente OAuth de Google con acceso `drive.readonly`, obtén un *refresh token* y guarda los tres secretos de Google. El Worker entrega enlaces temporales (4 h) y hace de proxy de los archivos originales sin exponer credenciales. Mejor compatibilidad: **MP4 H.264 + AAC**. No se transcodifica; MKV/AVI dependen del navegador (el motor AVPlayer/WASM ayuda).

Si Drive falla, el usuario ve un mensaje claro: cuota diaria agotada, archivo eliminado, sin permiso, o problema de acceso del servidor.

## Operación

**Estado del sistema.** *Administrar → Resumen → Estado del sistema* muestra si Google Drive responde (y cuánto espacio usa), cuándo fue la última copia de seguridad y si hay alertas. Una comprobación automática corre cada hora y **avisa solo cuando el estado cambia** (cayó / se recuperó) mediante `ALERT_WEBHOOK_URL`; sin webhook, queda en los registros.

**Registros.** `[observability]` está activo en `wrangler.toml`: Cloudflare → Workers → *noctra2-api* → Observability. Las alertas empiezan con `[ALERT]`.

**Copias de seguridad de D1 (opcional, recomendado).**

```bash
npx wrangler r2 bucket create noctra2-backups
```

El binding `[[r2_buckets]]` ya está en `wrangler.toml`; basta desplegar. Cada día a las 07:00 UTC se guarda `backups/AAAA-MM-DD.json` (usuarios, catálogo, metadatos, sugerencias y progreso) y se conservan las últimas 30. También hay un botón *Crear copia ahora* en el panel. Contienen hashes de contraseñas: no hagas público el bucket.

**Restaurar:**

```bash
npx wrangler r2 object get noctra2-backups/backups/2026-12-05.json --file copia.json --remote
node scripts/restore-backup.mjs copia.json > restore.sql
cd backend && npx wrangler d1 execute noctra2-db --remote --file ../restore.sql
```

Usa `INSERT OR REPLACE`: recupera o actualiza filas, no borra nada.

## Seguridad

- **Contraseñas:** mínimo 8 caracteres al crearlas. Las cuentas antiguas con 4–7 caracteres pueden entrar, pero **se les obliga a cambiarla** al iniciar sesión (también en *Perfil → Cambiar contraseña*). Al cambiarla se cierran las demás sesiones.
- **Intentos fallidos:** máx. 6 por IP+usuario, 30 por IP y 20 por usuario cada 15 min.
- **CSP:** ambas páginas llevan una `Content-Security-Policy` (sin scripts en línea, solo `self`, jsDelivr para los reproductores y Google para conectar Drive).
- **XSS:** todo texto dinámico pasa por `esc()` o `textContent` antes de entrar al DOM.
- **CORS:** el Worker solo acepta el origen `PAGES_ORIGIN`.
- GitHub Pages es un servidor de archivos **públicos**: el código es visible. Lo privado (catálogo, sesiones, video) se valida en el Worker.

## Perfiles, Mi lista y títulos vistos

Cada cuenta puede tener hasta **5 perfiles** (nombre + avatar). Cada perfil guarda por separado su **progreso**, su **Mi lista** (películas y series) y lo que ya **vio**. Con un solo perfil se entra directo; con varios aparece «¿Quién está viendo?». Se cambia o administra desde el perfil (arriba a la derecha).

- Todo se guarda **en el servidor** (tablas `profiles`, `profile_progress`, `profile_favorites`, `profile_watched`, creadas solas al primer uso, igual que la migración `0004_profiles.sql`). Mi lista ya no depende del navegador: se ve igual en el móvil y en la PC.
- La primera vez, el primer perfil de cada cuenta **hereda** el progreso que ya existía y sube la Mi lista guardada en ese navegador.
- Terminar un título (≥ 96 %) lo marca como visto; también se puede marcar a mano (película, episodio o temporada) y quitar de «Continuar viendo».
- Si el Worker no es la versión nueva, el sitio sigue funcionando como antes (sin perfiles).

## Interfaz

| Mejora | Dónde |
| --- | --- |
| Reanudar con tiempo restante y quitar de «Continuar viendo» | Inicio |
| Mi lista con películas y series | Fichas (+), páginas de título y serie, pestaña «Mi lista» |
| Visto / pendiente, temporada completa | Detalle, episodios |
| Búsqueda con sugerencias (título, serie, género, año, sinopsis). Atajo **/** | Cabecera |
| Vista previa al pasar el mouse (solo con ratón) | Fichas |
| Orden, género y año se recuerdan por perfil · «Últimas añadidas» usa la fecha real | Películas |
| Tamaño de letra | Perfil → Apariencia |
| Siguiente episodio automático (10 s, cancelable), **Saltar intro** (+85 s) y ayuda de atajos (`?`) | Reproductor |
| Instalar como app y aviso sin conexión · ilustraciones en estados vacíos | General |
| Flechas del teclado / control remoto entre fichas | Inicio |

Notas honestas: «Saltar intro» salta un tiempo fijo porque los archivos no traen marcas de intro; la búsqueda no incluye actores (no se guardan los reparto de TMDB).

## PWA

`sw.js` cachea el sitio para abrir sin conexión (HTML/JS/CSS con red primero; fuentes, íconos e imágenes de TMDB con caché primero). Nunca intercepta la API ni el video. Ambas páginas son instalables (manifest con íconos PNG 192/512 y *maskable*).

## Problemas habituales

- **«Falta configurar Cloudflare»:** `config.js` no tiene la URL real del Worker.
- **«Origen no autorizado» / CORS:** `PAGES_ORIGIN` no coincide con el dominio del sitio; corrige `wrangler.toml` y despliega.
- **«Base de datos sin configurar»:** revisa `database_id` y `wrangler d1 migrations apply`.
- **«La reproducción no está disponible por un problema de acceso con Google Drive»:** el `GOOGLE_REFRESH_TOKEN` caducó o se revocó; renuévalo (el panel de estado y el aviso por webhook lo detectan en menos de 1 h).
- **«Google Drive alcanzó su límite de descargas»:** cuota diaria de Drive para ese archivo; se libera en unas horas.
- **«Últimas añadidas» no cambia el orden:** las fechas se conservan desde la última publicación; los títulos que ya estaban publicados comparten fecha y solo los nuevos aparecen primero.
- **Sin películas:** como administrador, conecta Drive, sincroniza y *Publicar catálogo actual*.
- **Cambié algo y no se ve:** ejecuta `npm run stamp`, confirma y publica; el Service Worker usa red primero, así que basta recargar.
- **Dos reproductores en el repo:** `avplayer-main.js` y `avplayer-captions.js` **no son código viejo**: son el tercer motor (AVPlayer/WASM) que usa el reproductor universal como último respaldo para MKV y códecs difíciles. Los demás `avplayer-*` son los mandos antiguos de ese motor y ya no se cargan. `prueba-reproductor.html` es una página de pruebas del reproductor (no se incluye en `dist/`).
