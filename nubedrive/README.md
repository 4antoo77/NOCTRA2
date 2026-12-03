# NubeDrive — motor «enlace → Google Drive»

Pega enlaces de **MediaFire**, **Mega** o enlaces **directos**; el motor los descarga, **descomprime** (ZIP, RAR, 7z, TAR/GZ, partes `.part1.rar`, `.7z.001`, `.z01`…), **prueba contraseñas** y sube el resultado a tu **Google Drive**. Si un archivo pide contraseña, la página te la pide y, si quieres, la **recuerda** (cifrada) para los siguientes.

La página es `drive/index.html`. El motor (`nubedrive/`) es un servidor Python que hace el trabajo pesado.

> **Windows en casa:** sigue [INSTALAR-WINDOWS.md](INSTALAR-WINDOWS.md) (incluye instalador).

## ¿Por qué hace falta un servidor?
GitHub Pages y los Workers de Cloudflare no pueden descargar archivos de varios GB, descomprimir RAR ni ejecutar `megatools`. Necesitas **una máquina con Docker y disco** (un VPS, Oracle Cloud «Always Free», una PC en casa con Cloudflare Tunnel, Fly.io/Railway con volumen…). Calcula espacio para el archivo + su contenido descomprimido.

## Puesta en marcha
1. **Google Cloud** → crea un *ID de cliente OAuth* tipo **Aplicación web**, activa **Google Drive API**. En *URI de redireccionamiento autorizados* pon `https://TU-MOTOR/api/google/callback`. Si la app está en modo «Prueba», añade tu cuenta como usuario de prueba. Solo se pide el permiso `drive.file` (el motor únicamente ve lo que él sube).
2. `cp nubedrive/.env.example nubedrive/.env` y rellénalo (`NUBEDRIVE_API_KEY`, `NUBEDRIVE_SECRET`, `PUBLIC_URL`, `GOOGLE_CLIENT_ID/SECRET`, `NUBEDRIVE_ALLOWED_ORIGINS`).
3. Desde la raíz del repo:
   ```bash
   docker compose -f nubedrive/docker-compose.yml --env-file nubedrive/.env up -d --build
   ```
4. Pon HTTPS delante (Caddy, Cloudflare Tunnel, el proxy de tu hosting…). **No** expongas el puerto 8080 sin HTTPS: la clave viaja en cada petición.
5. Abre `https://TU-MOTOR/` (el motor sirve la página) **o** `/drive/` del sitio, escribe la dirección del motor + tu clave, pulsa **Conectar Google Drive** y autoriza.

Sin Docker: `pip install -r nubedrive/requirements.txt`, instala `7zip` y `megatools`, y `python -m nd` dentro de `nubedrive/`.

## Variables
| Variable | Para qué |
|---|---|
| `NUBEDRIVE_API_KEY` | Clave que pide la página. Si falta, se genera y se muestra en el log. |
| `NUBEDRIVE_SECRET` | Cifra contraseñas y el token de Google en disco. Si falta se usa un archivo `secret.key` en `/data`. |
| `PUBLIC_URL` | URL pública del motor (para el retorno de Google). |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Credenciales OAuth. |
| `NUBEDRIVE_ALLOWED_ORIGINS` | Orígenes de la página si está alojada aparte (CORS), separados por comas. |
| `NUBEDRIVE_WORKERS` (2), `NUBEDRIVE_UPLOAD_THREADS` (4), `NUBEDRIVE_MAX_EXTRACT_GB` (200) | Ajustes de rendimiento y protección contra zip‑bombs. |

## Cómo funciona
- **Enlaces**: MediaFire (archivo y carpeta) se resuelve al enlace directo; Mega usa `megatools`; el resto se descarga por HTTP con reanudación. Se bloquean direcciones internas (anti‑SSRF).
- **Contraseñas**: para cada comprimido prueba *sin contraseña → la del envío → las recordadas* (primero las del mismo sitio o con nombre parecido). Si ninguna sirve el trabajo queda en **«Falta contraseña»** conservando lo descargado; al escribirla continúa sin volver a descargar. Solo se guardan las que **funcionaron** y marcaste «Recordar».
- **Drive**: reproduce la estructura de carpetas, usa subida reanudable por trozos y **omite** archivos que ya existen con el mismo tamaño (reintentar no duplica).
- Al terminar se borran los archivos temporales.

## Límites conocidos
- **MediaFire** está detrás de Cloudflare, que le muestra un desafío «Just a moment…» a los programas que no son un navegador. El motor no intenta saltarse esa protección: descarga el archivo en tu navegador y súbelo con **«sube archivos que ya descargaste en tu PC»** (usa `http://localhost:8080`; por el túnel de Cloudflare el límite es ~100 MB por subida).
- Mega limita la transferencia diaria por IP; si se agota, el trabajo falla con ese aviso. MediaFire con captcha o contraseña de descarga, Google Drive/Dropbox y enlaces con sesión no están soportados.
- No hay carpetas anidadas en MediaFire más allá de 4 niveles ni más de 500 archivos por carpeta.
- Los enlaces `.rar` con *recovery record* dañado o formatos no soportados por 7‑Zip fallarán con el mensaje de 7‑Zip.
- Usa solo contenido que tengas derecho a descargar y almacenar.

## Pruebas
```bash
cd nubedrive && pip install pytest httpx && python -m pytest tests
```
Las pruebas usan un Google/Drive falso y un servidor de archivos local; no tocan Internet.
