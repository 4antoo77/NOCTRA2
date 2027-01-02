// TMDB de mentira: una lista fija de títulos que responde con el mismo formato que la API real.
//   { id, type: 'movie'|'tv', title, original?, year, overview?, genre?, rating?, runtime?, seasons?: { 1: [nombres] } }
const norm = text =>
  String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

export function createTmdb(titles) {
  const tmdb = {
    titles,
    calls: [],
    async fetch(input) {
      const url = new URL(String(input?.url || input));
      if (url.hostname !== 'api.themoviedb.org') return null;
      tmdb.calls.push(url.pathname + url.search);
      const [first, second, , season] = url.pathname.split('/').slice(2);
      if (first === 'search') {
        const words = norm(url.searchParams.get('query')).split(/\s+/).filter(Boolean),
          year = url.searchParams.get('year') || url.searchParams.get('first_air_date_year');
        const found = titles.filter(
          t =>
            t.type === second &&
            (!year || t.year === year) &&
            (norm(t.title) === words.join(' ') ||
              words.some(w => w.length > 2 && norm(t.title + ' ' + (t.original || '')).includes(w)))
        );
        return Response.json({ results: found.map(t => summary(t)) });
      }
      const title = titles.find(t => t.type === first && t.id === Number(second));
      if (!title) return Response.json({ status_message: 'No encontrado' }, { status: 404 });
      if (season)
        return Response.json({
          episodes: (title.seasons?.[season] || []).map((name, i) => ({
            episode_number: i + 1,
            name,
            overview: 'De qué va «' + name + '»',
            still_path: '/still-' + title.id + '-' + season + '-' + (i + 1) + '.jpg'
          }))
        });
      return Response.json({
        ...summary(title),
        genres: [{ name: title.genre || 'Drama' }],
        runtime: title.runtime || 105,
        episode_run_time: [title.runtime || 48]
      });
    }
  };
  const summary = t => ({
    id: t.id,
    ...(t.type === 'tv'
      ? { name: t.title, original_name: t.original || t.title, first_air_date: t.year + '-03-01' }
      : { title: t.title, original_title: t.original || t.title, release_date: t.year + '-03-01' }),
    overview: t.overview || 'Sinopsis de ' + t.title,
    vote_average: t.rating || 7.2,
    vote_count: 900,
    popularity: 20,
    poster_path: '/poster-' + t.id + '.jpg',
    backdrop_path: '/fondo-' + t.id + '.jpg'
  });
  return tmdb;
}
