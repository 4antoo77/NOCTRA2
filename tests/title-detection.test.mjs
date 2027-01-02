import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMediaName, normTitle, similarity, rankCandidates, decideMatch } from '../backend/src/titles.js';

const parse = (name, opts) => parseMediaName(name, opts);

test('parseMediaName limpia nombres de release típicos', () => {
  const cases = [
    ['The.Matrix.1999.1080p.BluRay.x264-YIFY.mkv', 'The Matrix', '1999'],
    ['Blade Runner 2049 (2017) [1080p] [YTS.MX].mp4', 'Blade Runner 2049', '2017'],
    ['2012 (2009) Latino.mkv', '2012', '2009'],
    ['Wonder Woman 1984 (2020) 1080p Dual.mkv', 'Wonder Woman 1984', '2020'],
    ['Spider-Man No Way Home 2021 WEB-DL 2160p HDR Latino', 'Spider-Man No Way Home', '2021'],
    ['01 - Volver al futuro (1985) L', 'Volver al futuro', '1985'],
    ['Mad Max Fury Road 2015 Extended Cut 1080p', 'Mad Max Fury Road', '2015'],
    ["Charlotte's Web 2006 720p", "Charlotte's Web", '2006'],
    ['Interstellar', 'Interstellar', ''],
    ['1917 (2019)', '1917', '2019'],
    [
      'Harry Potter y la piedra filosofal (2001) [Dual 5.1] DD5.1',
      'Harry Potter y la piedra filosofal',
      '2001'
    ]
  ];
  for (const [input, name, year] of cases) {
    const p = parse(input);
    assert.equal(p.name, name, input);
    assert.equal(p.year, year, input);
  }
});

test('parseMediaName en carpetas de series quita temporadas y marcas', () => {
  assert.equal(parse('Breaking Bad (2008) Temporada 1-5 Completa', { series: true }).name, 'Breaking Bad');
  assert.equal(parse('Game.of.Thrones.S01.1080p', { series: true }).name, 'Game of Thrones');
  assert.equal(parse('Los Simpson Temporada 3', { series: true }).name, 'Los Simpson');
});

test('parseMediaName usa la carpeta cuando el archivo es genérico', () => {
  const p = parse('video.mkv', { path: 'Peliculas / Toy Story 3 (2010)' });
  assert.equal(p.name, 'Toy Story 3');
  assert.equal(p.year, '2010');
});

test('parseMediaName guarda títulos alternativos entre paréntesis y sin subtítulo', () => {
  const p = parse("Amélie (Le Fabuleux Destin d'Amélie Poulain) 2001.mkv");
  assert.ok(p.queries.some(q => normTitle(q.q) === normTitle("Le Fabuleux Destin d'Amélie Poulain")));
  const sw = parse('Star Wars: Episode IV - A New Hope (1977)');
  assert.ok(sw.queries.some(q => q.q === 'Star Wars'));
});

test('similarity tolera guiones, números romanos y no confunde secuelas', () => {
  assert.ok(similarity(normTitle('Spiderman No Way Home'), normTitle('Spider-Man: No Way Home')) >= 0.97);
  assert.equal(similarity(normTitle('Rocky II'), normTitle('Rocky 2')), 1);
  assert.ok(similarity(normTitle('Toy Story 3'), normTitle('Toy Story 2')) < 0.8);
  assert.ok(similarity(normTitle('Blade Runner'), normTitle('Blade Runner 2049')) < 0.8);
  assert.ok(similarity(normTitle('Tom y Jerry'), normTitle('Tom and Jerry')) >= 0.97);
  assert.ok(similarity(normTitle('Pirates of the Carribean'), normTitle('Pirates of the Caribbean')) >= 0.9);
});

const movie = (id, title, original, date, votes = 1000) => ({
  item: { id, title, original_title: original, release_date: date, vote_count: votes },
  names: [title, original]
});

function decide(file, pool, type = 'movie', opts = {}) {
  const parsed = parse(file, { series: type === 'tv' });
  const ranked = rankCandidates(parsed, type, pool);
  return { parsed, ranked, decision: decideMatch(parsed, ranked, opts) };
}

test('acepta títulos con diferencias de formato', () => {
  const pool = [
    movie(634649, 'Spider-Man: No Way Home', 'Spider-Man: No Way Home', '2021-12-15', 20000),
    movie(429617, 'Spider-Man: Lejos de casa', 'Spider-Man: Far From Home', '2019-06-28', 15000)
  ];
  const { decision } = decide('Spiderman No Way Home 2021 1080p', pool);
  assert.equal(decision.match?.id, 634649);
});

test('encuentra por título original o internacional aunque el localizado difiera', () => {
  const pool = [movie(129, 'El viaje de Chihiro', '千と千尋の神隠し', '2001-07-20', 15000)];
  pool[0].names.push('Spirited Away');
  assert.equal(decide('Spirited.Away.2001.1080p.BluRay', pool).decision.match?.id, 129);
});

test('desambigua remakes por año', () => {
  const pool = [movie(1, 'Dune', 'Dune', '1984-12-14', 2500), movie(2, 'Dune', 'Dune', '2021-09-15', 12000)];
  assert.equal(decide('Dune (1984)', pool).decision.match?.id, 1);
  assert.equal(decide('Dune (2021)', pool).decision.match?.id, 2);
});

test('mismo nombre sin año y popularidad parecida va a revisión', () => {
  const pool = [
    movie(1, 'Halloween', 'Halloween', '1978-10-25', 3000),
    movie(2, 'Halloween', 'Halloween', '2018-10-18', 3500)
  ];
  assert.equal(decide('Halloween', pool).decision.match, null);
});

test('no confunde secuelas ni acepta el año equivocado', () => {
  const pool = [
    movie(1, 'Toy Story 2', 'Toy Story 2', '1999-11-24', 9000),
    movie(2, 'Toy Story 3', 'Toy Story 3', '2010-06-16', 9000)
  ];
  assert.equal(decide('Toy Story 3 (2010)', pool).decision.match?.id, 2);
  assert.equal(decide('Toy Story 4 (2019)', pool).decision.match, null);
  const wrongYear = [movie(5, 'Avatar', 'Avatar', '2009-12-18', 30000)];
  assert.equal(decide('Avatar (2022)', wrongYear).decision.match, null);
});

test('un número en el título no se toma por año ("Blade Runner 2049", "Wonder Woman 1984")', () => {
  const br = [
    movie(335984, 'Blade Runner 2049', 'Blade Runner 2049', '2017-10-04', 12000),
    movie(78, 'Blade Runner', 'Blade Runner', '1982-06-25', 13000)
  ];
  assert.equal(decide('Blade Runner 2049 2017 1080p', br).decision.match?.id, 335984);
  const ww = [
    movie(464052, 'Wonder Woman 1984', 'Wonder Woman 1984', '2020-12-16', 7000),
    movie(297762, 'Wonder Woman', 'Wonder Woman', '2017-05-30', 17000)
  ];
  assert.equal(decide('Wonder Woman 1984.mkv', ww).decision.match?.id, 464052);
});

test('cualquier nombre se puede buscar: una letra, una cifra u otro alfabeto', () => {
  for (const name of ['X', 'L J', 'L.J.mkv', 'A B C', '9', '8½', 'La 2', 'Ñ', '¿?', 'Мастер', '千と千尋'])
    assert.ok(parse(name).queries[0]?.q, name);
  assert.equal(parse('X (2022) 1080p.mkv').queries[0].q, 'X');
  assert.deepEqual(
    parse('M - El vampiro').queries.map(q => q.q),
    ['M - El vampiro', 'El vampiro']
  );
});

test('un título de una letra sale en la lista, pero sin su año no se elige solo', () => {
  const pool = [
    movie(1, 'X', 'X', '2022-03-17', 3000),
    movie(2, 'X', 'X', '2011-11-11', 20),
    movie(3, '千と千尋', '千と千尋', '2001-07-20', 900)
  ];
  const alone = decide('X', pool);
  assert.deepEqual(
    alone.ranked.map(c => c.id),
    [1, 2, 3]
  );
  assert.equal(alone.decision.match, null);
  assert.equal(decide('X (2022)', pool).decision.match?.id, 1);
  assert.equal(decide('L J', [movie(4, 'J', 'J', '2012-01-01', 3000)]).decision.match, null);
});

test('series: carpeta con año y temporada se resuelve por nombre', () => {
  const tv = [
    {
      item: {
        id: 1396,
        name: 'Breaking Bad',
        original_name: 'Breaking Bad',
        first_air_date: '2008-01-20',
        vote_count: 12000
      },
      names: ['Breaking Bad', 'Breaking Bad']
    },
    {
      item: {
        id: 9,
        name: 'Breaking Bad: El camino',
        original_name: 'El Camino',
        first_air_date: '2019-10-11',
        vote_count: 3000
      },
      names: ['Breaking Bad: El camino']
    }
  ];
  assert.equal(decide('Breaking Bad (2008) Temporada 1-5 Completa', tv, 'tv').decision.match?.id, 1396);
});

// ---- Búsqueda a mano y barrido completo con TMDB simulado ----
import { metadataSweep, metadataReviewList } from '../backend/src/index.js';
import { searchMetadata } from '../backend/src/lib/metadata.js';
import { createTmdb } from './helpers/tmdb.mjs';

test('buscar una ficha a mano admite cualquier texto, números y enlaces', async () => {
  const original = globalThis.fetch;
  const tmdb = createTmdb([
    { id: 300, type: 'movie', title: 'Un sueño raro', year: '2006' },
    { id: 1271, type: 'movie', title: '300', year: '2007' },
    { id: 9, type: 'movie', title: 'Domingo en agosto', year: '2004' },
    { id: 12244, type: 'movie', title: '9', year: '2009' },
    { id: 760104, type: 'movie', title: 'X', year: '2022' },
    { id: 9, type: 'tv', title: 'Otra serie', year: '2001' },
    { id: 75219, type: 'tv', title: '9-1-1', year: '2018' }
  ]);
  globalThis.fetch = input => tmdb.fetch(input);
  const search = async (q, type = 'movie') => {
    const response = await searchMetadata(
      new Request('https://api.test/?type=' + type + '&q=' + encodeURIComponent(q)),
      { TMDB_READ_ACCESS_TOKEN: 'x' }
    );
    return [response.status, (await response.json()).results?.map(r => r.title)];
  };
  try {
    // Esto daba error en vez de «sin resultados».
    for (const nothing of ['L J', '¿?', 'Мастер', '8½']) assert.deepEqual(await search(nothing), [200, []]);
    assert.deepEqual(await search('X'), [200, ['X']]);
    // Un número es antes un título que un ID de TMDB, pero se ofrecen los dos.
    assert.deepEqual(await search('300'), [200, ['300', 'Un sueño raro']]);
    assert.deepEqual(await search('9'), [200, ['9', 'Domingo en agosto']]);
    assert.deepEqual(await search('12244'), [200, ['9']]);
    assert.deepEqual(await search('9-1-1', 'tv'), [200, ['9-1-1']]);
    assert.deepEqual(await search('https://www.themoviedb.org/movie/300-un-sueno-raro?language=es'), [
      200,
      ['Un sueño raro']
    ]);
    assert.equal((await search('https://www.themoviedb.org/movie/77'))[0], 502);
    assert.equal((await search('  '))[0], 400);
  } finally {
    globalThis.fetch = original;
  }
});

function fakeDb(catalog) {
  const saved = new Map(); // item_key -> row
  const updates = [];
  const stmt = (sql, params = []) => ({
    bind: (...a) => stmt(sql, a),
    async first() {
      return null;
    },
    async all() {
      if (sql.includes('FROM metadata_match')) return { results: [...saved.values()] };
      if (sql.includes('FROM catalog')) return { results: catalog };
      return { results: [] };
    },
    async run() {
      if (sql.startsWith('INSERT INTO metadata_match') && sql.includes("'working'")) {
        saved.set(params[0], {
          item_key: params[0],
          status: 'working',
          tmdb_id: null,
          payload_json: '{}',
          checked_at: params[1]
        });
      } else if (sql.startsWith('UPDATE metadata_match')) {
        const [status, tmdbId, payload, at, key] = params;
        saved.set(key, { item_key: key, status, tmdb_id: tmdbId, payload_json: payload, checked_at: at });
      } else if (sql.startsWith('UPDATE catalog')) updates.push(params);
      return { meta: { changes: 1 } };
    }
  });
  return {
    saved,
    updates,
    prepare: sql => stmt(sql),
    async batch() {
      return [];
    }
  };
}

function fakeTmdb(table) {
  const original = globalThis.fetch;
  globalThis.fetch = async url => {
    const u = new URL(url);
    const m = /\/3\/search\/(movie|tv)$/.exec(u.pathname);
    if (m) {
      const q = u.searchParams.get('query').toLowerCase();
      const year = u.searchParams.get('year') || u.searchParams.get('first_air_date_year');
      const hits = (table[m[1]] || []).filter(
        x =>
          (x._q || []).some(n => q.includes(n)) &&
          (!year || (x.release_date || x.first_air_date || '').startsWith(year))
      );
      return new Response(JSON.stringify({ results: hits }), { status: 200 });
    }
    const d = /\/3\/(movie|tv)\/(\d+)$/.exec(u.pathname);
    if (d) {
      const hit = (table[d[1]] || []).find(x => x.id === Number(d[2]));
      return new Response(
        JSON.stringify({ ...hit, overview: hit.overview || 'Sinopsis', genres: [{ name: 'Drama' }] }),
        { status: 200 }
      );
    }
    return new Response('{}', { status: 404 });
  };
  return () => {
    globalThis.fetch = original;
  };
}

test('metadataSweep aplica coincidencias y deja sugerencias para los dudosos', async () => {
  const restore = fakeTmdb({
    movie: [
      {
        id: 603,
        title: 'Matrix',
        original_title: 'The Matrix',
        release_date: '1999-03-30',
        vote_count: 20000,
        poster_path: '/matrix.jpg',
        _q: ['matrix']
      },
      {
        id: 604,
        title: 'Matrix Reloaded',
        original_title: 'The Matrix Reloaded',
        release_date: '2003-05-15',
        vote_count: 12000,
        _q: ['matrix']
      },
      {
        id: 10,
        title: 'Dune',
        original_title: 'Dune',
        release_date: '1984-12-14',
        vote_count: 2500,
        _q: ['dune']
      },
      {
        id: 11,
        title: 'Dune',
        original_title: 'Dune',
        release_date: '2021-09-15',
        vote_count: 12000,
        _q: ['dune']
      }
    ],
    tv: [
      {
        id: 1396,
        name: 'Breaking Bad',
        original_name: 'Breaking Bad',
        first_air_date: '2008-01-20',
        vote_count: 12000,
        poster_path: '/bb.jpg',
        _q: ['breaking bad']
      }
    ]
  });
  try {
    const db = fakeDb([
      {
        fileId: 'FILE_MATRIX_0001',
        seriesName: '',
        title: 'The.Matrix.1999.1080p.BluRay.x264-YIFY',
        year: '',
        path: 'Peliculas'
      },
      { fileId: 'FILE_DUNE_000001', seriesName: '', title: 'Dune', year: '', path: 'Peliculas' },
      {
        fileId: 'FILE_BB_0000001',
        seriesName: 'Breaking Bad (2008) Temporada 1-5 Completa',
        title: 'S01E01',
        year: '',
        path: 'Series / Breaking Bad (2008) Temporada 1-5 Completa'
      },
      {
        fileId: 'FILE_HOME_000001',
        seriesName: '',
        title: 'Vacaciones de verano 2019',
        year: '',
        path: 'Peliculas'
      },
      { fileId: 'FILE_LETTER_0001', seriesName: '', title: 'L J', year: '', path: 'Peliculas' }
    ]);
    const out = await metadataSweep(db, { TMDB_READ_ACCESS_TOKEN: 'x' }, 6);
    assert.equal(out.matched, 2);
    assert.equal(out.needsReview, 3);
    assert.equal(out.errors, 0);
    assert.equal(db.saved.get('movie:FILE_LETTER_0001').status, 'review');
    assert.equal(db.saved.get('movie:FILE_MATRIX_0001').status, 'auto');
    assert.equal(db.saved.get('movie:FILE_MATRIX_0001').tmdb_id, 603);
    assert.equal(db.saved.get('tv:breaking bad (2008) temporada 1-5 completa').tmdb_id, 1396);
    // Dune sin año: dos versiones con popularidad comparable → revisión con ambas sugerencias.
    const dune = db.saved.get('movie:FILE_DUNE_000001');
    assert.equal(dune.status, 'review');
    const sugg = JSON.parse(dune.payload_json)
      .suggestions.map(s => s.id)
      .sort();
    assert.deepEqual(sugg, [10, 11]);
    const queue = await (await metadataReviewList(db)).json();
    assert.equal(queue.items.length, 3);
    assert.ok(queue.items.find(i => i.name === 'Dune').suggestions.length === 2);
  } finally {
    restore();
  }
});
