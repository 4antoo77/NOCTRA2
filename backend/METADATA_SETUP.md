# Metadatos automáticos para todas las películas y series — ANTOO

## Funcionamiento

**No es necesario buscar película por película.** Al configurar TMDB, ANTOO recorre el catálogo y completa automáticamente, de forma progresiva:

- Portada, sinopsis, género, año y título de película.
- Título visible, portada, sinopsis, género y año de series (sin modificar carpetas ni nombres de episodios).
- Puntuación y duración cuando TMDB disponga de esos datos.

Empieza al pulsar **Actualizar ahora** en *Administrar → Catálogo*, y se ve cuántos títulos faltan. Si cierras la página, el Worker sigue por su cuenta con unos pocos títulos cada 5 minutos.

**Cómo detecta los títulos:**
- Limpia el nombre del archivo o la carpeta: quita calidad, códecs, idioma, grupos de release, corchetes y temporadas (`The.Matrix.1999.1080p.BluRay.x264-YIFY` → *The Matrix*, 1999). Sabe distinguir un año del título (*Blade Runner 2049*, *Wonder Woman 1984*) y usa la carpeta si el archivo se llama `video.mkv`.
- Busca en TMDB en español e inglés, con y sin año, y prueba variantes (sin subtítulo, título alternativo entre paréntesis).
- Compara de forma difusa (guiones, mayúsculas, acentos, `II` = `2`, `y` = `and`, `Spiderman` = `Spider-Man`) pero nunca confunde secuelas (*Toy Story 2* ≠ *Toy Story 3*) ni acepta un año que no cuadra.
- Si hay dos fichas igual de probables (por ejemplo *Dune* sin año), **no adivina**: lo envía a la cola de revisión.

## Única configuración necesaria

1. Obtén el **API Read Access Token** de [TMDB](https://www.themoviedb.org/settings/api).
2. Ve al panel Cloudflare → Workers & Pages → **noctra2-api** → Settings → Variables and Secrets.
3. Crea un secreto, no una variable de texto ordinaria, con nombre exacto `TMDB_READ_ACCESS_TOKEN` y valor igual al token. No publiques ni compartas este valor.
4. **Despliega una vez el Worker actualizado del repositorio**, para que se activen la búsqueda automática y el cron. Desde la carpeta `backend`:

```powershell
npm install
npx wrangler login
npx wrangler deploy
```

*Si ya habías desplegado el código actualizado, no necesitas repetir el despliegue al cambiar únicamente el secreto.*

No hay que ejecutar migraciones D1 separadas: el Worker crea automáticamente la tabla de seguimiento `metadata_match` al iniciar el proceso.

## Por revisar: los títulos sin ficha segura

1. Entra con la cuenta administradora y abre **Administrar → Catálogo**. El número junto a «Catálogo» dice cuántos hay.
2. En **Por revisar** sale cada título con el nombre de su archivo y las fichas más parecidas.
3. **Toca la ficha correcta**: se guarda para todos y no se vuelve a cambiar sola.
4. Si ninguna es la correcta, escribe otro nombre en la misma tarjeta. Puede ser el original en inglés o un enlace de TMDB, por ejemplo `https://www.themoviedb.org/movie/603`.
5. **Dejar sin ficha** (videos caseros, contenido propio) lo quita de la lista y conserva el nombre del archivo.
6. **Volver a buscarlas** repite la búsqueda automática de todos los pendientes.

Al actualizar el Worker, los títulos que estaban «Por revisar» con el detector anterior se vuelven a evaluar solos con el nuevo.

## Corregir cualquier título

En **Administrar → Catálogo → Títulos**, búscalo (por su título o por el nombre del archivo) y ábrelo:

- **Datos:** cambia a mano el título, el género, el año, la sinopsis, la portada o la imagen de fondo.
- **Buscar ficha:** elige otra ficha de TMDB. **Buscarla automáticamente** deshace la elección manual.
- **Archivos:** de qué archivos de Drive sale.

Actualizar el catálogo conserva las fichas y todo lo que hayas elegido o escrito a mano.

## TMDB

Metadatos de [The Movie Database](https://www.themoviedb.org). This product uses the TMDB API but is not endorsed or certified by TMDB. Respeta las condiciones y requisitos de atribución de TMDB.

## Imágenes nítidas y episodios

La pantalla principal utiliza los fondos panorámicos de TMDB en tamaño original cuando están disponibles y selecciona imágenes de menor tamaño para móviles mediante `srcset`. Las imágenes verticales de las miniaturas del carrusel utilizan mayor resolución, pero **no se amplía una portada de 500 píxeles para llenar la pantalla**. Las películas sin imagen panorámica utilizan su portada como imagen vertical proporcionada, sin estirarla sobre toda la pantalla.

En las series, ANTOO detecta el número de temporada y capítulo a partir de formatos habituales como `S01E02`, `T1E2`, `1x02` y `Temporada 1 / Capítulo 2`. Cuando encuentra una ficha de la serie y un número de episodio válido, consulta TMDB para completar nombre, sinopsis y fotograma. Si TMDB no tiene la traducción española, intenta la información en inglés. Si no puede determinar el episodio de forma fiable, conserva el nombre del archivo. Un administrador puede abrir una serie en la página y pulsar **Editar** junto a cualquier episodio; el cambio se conserva aunque actualices el catálogo.

## Publicar los cambios del Worker

**Después de actualizar el Worker en GitHub, es necesario publicarlo nuevamente** desde la carpeta `backend` con `npx wrangler deploy --keep-vars`. Así se conservan las variables y secretos configurados desde Cloudflare. Los cambios solo del sitio web se publican a través del hosting web habitual.
