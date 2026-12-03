# Instalar NubeDrive en tu PC con Windows (paso a paso)

Tiempo: ~30 min. Necesitas: Windows 10/11, tu cuenta de Google y tu cuenta de Cloudflare (donde ya está `antooserver.win`).
La PC debe estar **encendida y con Docker abierto** para que NubeDrive funcione.

## Paso 1 · Instala Docker Desktop
1. Descarga e instala https://www.docker.com/products/docker-desktop/ (acepta lo que pida; reinicia si lo pide).
2. Ábrelo y espera a que abajo a la izquierda diga **Running**.
3. En *Settings → General* marca **Start Docker Desktop when you sign in** (para que arranque solo).

## Paso 2 · Descarga el proyecto
Instala Git (https://git-scm.com/download/win) y en PowerShell:
```powershell
git clone -b claude/friendly-keller-lnyn7i https://github.com/4antoo77/noctra2.git
cd noctra2\nubedrive
```
(Si no quieres Git: en GitHub, botón verde **Code → Download ZIP** de esa rama, descomprime y entra a la carpeta `nubedrive`.)

## Paso 3 · Credenciales de Google (solo tú puedes hacerlo)
1. https://console.cloud.google.com → arriba, **Crear proyecto** (nombre: NubeDrive).
2. Menú ☰ → **APIs y servicios → Biblioteca** → busca **Google Drive API** → **Habilitar**.
3. **APIs y servicios → Pantalla de consentimiento de OAuth** (o *Google Auth Platform*):
   tipo **Externo**, nombre NubeDrive, tu correo. En **Usuarios de prueba** agrega **tu Gmail**.
4. **Credenciales → Crear credenciales → ID de cliente de OAuth** → tipo **Aplicación web**.
   - **URI de redireccionamiento autorizados:** `https://nubedrive.antooserver.win/api/google/callback`
   - Crea y copia el **ID de cliente** y el **Secreto**.

## Paso 4 · Túnel de Cloudflare (da HTTPS sin abrir puertos del router)
1. https://one.dash.cloudflare.com → **Networks → Tunnels → Create a tunnel** → tipo **Cloudflared** → nombre `nubedrive`.
2. En «Install and run», elige **Docker** y **copia solo el token** (el texto largo después de `--token`).
3. Pestaña **Public Hostname → Add**: subdominio `nubedrive`, dominio `antooserver.win`, servicio **HTTP** → `nubedrive:8080`. Guarda.

## Paso 5 · Ejecuta el instalador
En PowerShell, dentro de `nubedrive`:
```powershell
powershell -ExecutionPolicy Bypass -File .\instalar.ps1
```
Te pide: dirección (Enter), ID y secreto de Google (Paso 3), token del túnel (Paso 4). Genera solas las claves, construye y arranca todo.
Al final muestra tu **clave de acceso**: guárdala (también queda en el archivo `.env`, que es privado: no lo subas ni lo compartas).

## Paso 6 · Úsalo
1. Abre **https://nubedrive.antooserver.win**
2. Dirección del motor: déjala vacía. Clave: la del paso 5. **Guardar y comprobar**.
3. **Conectar Google Drive** → autoriza con tu Gmail (Google avisará «app no verificada»: *Avanzado → Continuar*, es tu propia app).
4. Prueba con un enlace pequeño de MediaFire/Mega.

## Problemas típicos
- *Docker apagado*: abre Docker Desktop y espera a **Running**.
- *Error redirect_uri_mismatch*: el URI del paso 3.4 debe ser idéntico a `PUBLIC_URL` + `/api/google/callback`.
- *502 al abrir la dirección*: en el túnel el servicio debe ser `http://nubedrive:8080` y el instalador debe haber recibido el token.
- *Ver qué pasa*: `docker compose logs -f`. Para actualizar: `git pull` y `docker compose up -d --build`.
