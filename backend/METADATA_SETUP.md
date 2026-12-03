# Metadatos automáticos para todas las películas y series — ANTOO PELIS

## Funcionamiento

**No es necesario buscar película por película.** Al configurar TMDB, ANTOO PELIS recorrerá el catálogo publicado e intentará completar automáticamente, de forma progresiva:

- Portada, sinopsis, género, año y título de película.
- Título visible, portada, sinopsis, género y año de series (sin modificar carpetas ni nombres de episodios).
- Puntuación y duración cuando TMDB disponga de esos datos.

El proceso se inicia al abrir ANTOO PELIS como administrador y después de **Publicar catálogo**. El Worker también continúa procesando hasta **5 títulos únicos cada 5 minutos** mediante un cron, incluso con el navegador cerrado. Si hay muchos archivos, completarlos todos puede llevar tiempo.

**Cómo detecta los títulos:**
- Limpia el nombre del archivo o la carpeta: quita calidad, códecs, idioma, grupos de release, corchetes y temporadas (`The.Matrix.1999.1080p.BluRay.x264-YIFY` → *The Matrix*, 1999). Sabe distinguir un año del título (*Blade Runner 2049*, *Wonder Woman 1984*) y usa la carpeta si el archivo se llama `video.mkv`.
- Busca en TMDB en español e inglés, con y sin año, y prueba variantes (sin subtítulo, título alternativo entre paréntesis).
- Compara de forma difusa (guiones, mayúsculas, acentos, `II` = `2`, `y` = `and`, `Spiderman` = `Spider-Man`) pero nunca confunde secuelas (*Toy Story 2* ≠ *Toy Story 3*) ni acepta un año que no cuadra.
- Si hay dos fichas igual de probables (por ejemplo *Dune* sin año), **no adivina**: lo envía a la cola de revisión.

## Única configuración necesaria

1. Obtén el **API Read Access Token** de [TMDB](https://www.themoviedb.org/settings/api).
2. Ve al panel Cloudflare → Workers & Pages → **noctra2-api** → Settings → Variables and Secrets.
3. Crea un secreto, no una variable de texto ordinaria, con nombre exacto `TMDB_READ_ACCESS_TOKEN` y valor igual al token. No publiques ni compartas este valor.
4. **Despliega una vez el Worker actualizado del repositorio**, para que se activen los endpoints automáticos y el cron. Desde la carpeta `backend`:

```powershell
npm install
npx wrangler login
npx wrangler deploy
```

*Si ya habías desplegado el código actualizado, no necesitas repetir el despliegue al cambiar únicamente el secreto.*

No hay que ejecutar migraciones D1 separadas: el Worker crea automáticamente la tabla de seguimiento `metadata_match` al iniciar el proceso.

## Cola de revisión: ya no hay que buscar qué falta

1. Entra con la cuenta administradora y abre **Administrar → Metadatos de películas y series**.
2. Arriba aparece **Títulos por revisar**: todos los títulos sin coincidencia segura, con el nombre detectado y las **mejores sugerencias de TMDB** (portada, año y % de parecido).
3. **Un clic en la ficha correcta** la guarda para todos los usuarios (queda como manual y no se sobrescribe).
4. Si ninguna sugerencia es la correcta, escribe otro nombre (o pega un enlace de TMDB) en el buscador de esa misma tarjeta.
5. **No está en TMDB** (videos caseros, contenido propio) lo quita de la lista sin tocarlo.
6. **Reintentar todos** vuelve a buscar automáticamente todos los pendientes.

Al actualizar el Worker, los títulos que estaban «Por revisar» con el detector anterior se vuelven a evaluar solos con el nuevo.

También puedes usar el selector de abajo para corregir cualquier título (incluso uno ya completado): **Buscar y elegir**, o editar manualmente y pulsar **Guardar ficha**. **Volver a buscar este título** libera la elección para reintentar el proceso automático.

Al sincronizar Google Drive o republicar el catálogo, se mantienen los metadatos ya aplicados y las elecciones manuales. Las películas siguen reproduciéndose mediante Movi Player, sin alterar el contenido de Drive.

## TMDB

Metadatos de [The Movie Database](https://www.themoviedb.org). This product uses the TMDB API but is not endorsed or certified by TMDB. Respeta las condiciones y requisitos de atribución de TMDB.

## Imágenes nítidas y episodios

La pantalla principal utiliza los fondos panorámicos de TMDB en tamaño original cuando están disponibles y selecciona imágenes de menor tamaño para móviles mediante `srcset`. Las imágenes verticales de las miniaturas del carrusel utilizan mayor resolución, pero **no se amplía una portada de 500 píxeles para llenar la pantalla**. Las películas sin imagen panorámica utilizan su portada como imagen vertical proporcionada, sin estirarla sobre toda la pantalla.

En las series, ANTOO PELIS detecta el número de temporada y capítulo a partir de formatos habituales como `S01E02`, `T1E2`, `1x02` y `Temporada 1 / Capítulo 2`. Cuando encuentra una ficha de la serie y un número de episodio válido, consulta TMDB para completar nombre, sinopsis y fotograma. Si TMDB no tiene la traducción española, intenta la información en inglés. Si no puede determinar el episodio de forma fiable, conserva el nombre del archivo. Un administrador puede abrir una serie y pulsar **Editar** junto a cualquier episodio publicado; el ajuste queda protegido ante futuras sincronizaciones.

## Cómo corregir un título ahora

Abre **Administrar → Metadatos** y selecciona el título por nombre. Introduce un nombre que TMDB reconozca (puede ser el original en inglés) o pega una URL de su ficha, por ejemplo `https://www.themoviedb.org/movie/603`. Pulsa **Buscar en TMDB**. Al pulsar un resultado, ANTOO PELIS guarda la selección directamente. Para cambios particulares, expande **Editar campos manualmente**.

La búsqueda manual combina nombres en español e inglés. El proceso automático y las opciones de revisión continúan disponibles.

**Después de actualizar el Worker en GitHub, es necesario publicarlo nuevamente** desde la carpeta `backend` con `npx wrangler deploy --keep-vars`. Así se conservan las variables y secretos configurados desde Cloudflare. Los cambios solo del sitio web se publican a través del hosting web habitual.
