// Detección de títulos: limpieza de nombres de archivo/carpeta, similitud difusa
// y decisión de coincidencia con TMDB. Funciones puras, sin dependencias.

const ROMAN = { ii: '2', iii: '3', iv: '4', v: '5', vi: '6', vii: '7', viii: '8', ix: '9', x: '10' };
const ARTICLES = new Set([
  'the',
  'a',
  'an',
  'el',
  'la',
  'los',
  'las',
  'un',
  'una',
  'le',
  'les',
  'l',
  'il',
  'der',
  'die',
  'das'
]);

// Palabras que marcan el inicio de la "basura" de una release: todo lo que va después se descarta.
// FUERTES: nunca forman parte de un título. IDIOMA: solo si van seguidas de más basura, un año o el final.
// DÉBILES: palabras que también son comunes en títulos reales ("Mad Max", "Charlotte's Web"): solo cuentan
// cuando les sigue una marca fuerte ("Web DL", "Blu Ray", "HD Rip").
const wordSet = s => new Set(s.split(/\s+/).filter(Boolean));
const STRONG = wordSet(
  '144p 240p 360p 480p 576p 720p 1080p 1440p 2160p 4320p 480i 576i 720i 1080i 4k 8k uhd fhd qhd ' +
    'webdl webrip webdlrip dl rip ray bluray bdrip brrip bdremux brremux dvdrip dvdscr hdtv hdrip hdcam camrip telesync screener remux ' +
    'amzn nf dsnp hmax atvp aptv pmtp ' +
    'x264 x265 h264 h265 264 265 hevc avc xvid divx av1 vp9 10bit 8bit 12bit ' +
    'aac aac2 ac3 eac3 ddp ddp5 dd5 dd2 dts dtshd dtsx atmos truehd flac mp3 opus lpcm ' +
    'hdr hdr10 hdr10plus hlg sdr repack rerip readnfo ' +
    'dualaudio yify yts rarbg ettv eztv ntb ntg fgt galaxyrg tigole qxr psa memento evo etrg cmrg ion10 ' +
    'mkv mp4 avi mov webm m4v'
);
const LANGS = wordSet(
  'multi dual latino lat castellano espanol spanish esp spa eng english ingles subs sub subtitulado subtitulada subtitulos ' +
    'vose vosi vos esub hardsub softsub'
);
const WEAK = wordSet(
  'web blu bd hd sd cam ts tc dd dv h max scr dvd vision dolby proper internal limited sample nfo imax cast vo hulu'
);
const isStrong = c =>
  STRONG.has(c) || /^\d{3,4}p$/.test(c) || /^s\d{1,2}e\d{1,3}$/.test(c) || /^\d{1,2}x\d{1,3}$/.test(c);
const isJunkAny = c => isStrong(c) || LANGS.has(c) || WEAK.has(c);

// Marcas que NO inician la basura pero se quitan si están al final ("Extended Cut", "Completa"...).
const TRAIL = new Set(
  (
    'extended edicion director directors cut unrated uncut remastered remasterizado completa completo complete ' +
    'serie series miniserie coleccion collection pack trilogia saga integral version final'
  )
    .split(/\s+/)
    .filter(Boolean)
);

const YEAR_RE = /^(?:19|20)\d{2}$/;
const EXT_RE = /\.(mkv|mp4|avi|mov|webm|m4v|ts|wmv|flv|mpg|mpeg|srt|ass)$/i;

export function normTitle(s) {
  let t = String(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
  t = t
    .replace(/&/g, ' and ')
    .replace(/['’`´]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  let words = t.split(' ').filter(Boolean);
  // «L J» o «La 2» no se quedan en una sola letra.
  while (ARTICLES.has(words[0]) && words.slice(1).join('').length > 1) words.shift();
  words = words.map((w, i) => (i > 0 && ROMAN[w]) || w);
  // "y"/"and"/"et" no deben separar títulos iguales ("Tom y Jerry" == "Tom and Jerry").
  words = words.map(w => (w === 'y' || w === 'et' || w === 'e' ? 'and' : w));
  return words.join(' ');
}

function stripBrackets(s, alts) {
  // [grupo], {x}, y (…) que no sean un año: lo que haya dentro se guarda como nombre alternativo si parece título.
  return s.replace(/\[[^\]]*\]|\{[^}]*\}/g, ' ').replace(/\(([^)]*)\)/g, (m, inner) => {
    const txt = inner.trim();
    if (/^(?:19|20)\d{2}$/.test(txt)) return ' ' + txt + ' ';
    const words = txt.split(/[\s._-]+/).filter(Boolean);
    const looksTitle =
      words.length >= 1 &&
      words.length <= 8 &&
      /\p{L}{3}/u.test(txt) &&
      !txt
        .split(/[\s._-]+/)
        .filter(Boolean)
        .some(w => isJunkAny(w.toLowerCase().replace(/[^a-z0-9]/g, '')) || YEAR_RE.test(w));
    if (looksTitle) alts.push(txt);
    return ' ';
  });
}

/**
 * Extrae título limpio, año y consultas de búsqueda de un nombre de archivo o carpeta.
 * opts.series: el nombre viene de una carpeta de serie (se quitan "Temporada N", "S01"…).
 * opts.path: ruta de carpetas, se usa solo si el nombre del archivo es demasiado genérico.
 */
export function parseMediaName(raw, opts = {}) {
  let source = String(raw || '')
    .replace(EXT_RE, '')
    .normalize('NFC');
  const alts = [];
  const generic = s => {
    const n = normTitle(s);
    return (
      n.length < 3 ||
      /^(movie|video|film|pelicula|peli|cd ?\d|part ?\d|disc ?\d|sample|untitled|new video|sin titulo|\d+)$/.test(
        n
      )
    );
  };
  let usedPath = false;
  if (opts.path && !opts.series) {
    const probe = parseMediaName(source, {});
    if (generic(probe.name)) {
      const parts = String(opts.path)
        .split(/\s\/\s|[\\/]/)
        .map(x => x.trim())
        .filter(Boolean);
      for (let i = parts.length - 1; i >= 0; i--) {
        if (/^(peliculas?|movies?|films?|cine|videos?|series?|descargas|downloads?)$/i.test(parts[i]))
          continue;
        const p = parseMediaName(parts[i], {});
        if (!generic(p.name)) {
          source = parts[i];
          usedPath = true;
          break;
        }
      }
    }
  }

  let s = stripBrackets(source, alts)
    // Separadores de release: puntos, guiones bajos y signos "+" entre palabras.
    .replace(/(?<=[\p{L}\p{N}])[._+](?=[\p{L}\p{N}])/gu, ' ')
    .replace(/[_+]/g, ' ')
    // Numeración al principio: "01 - Título", "003. Título".
    .replace(/^\s*\d{1,3}\s*[-.)]\s+(?=\p{L})/u, '')
    .replace(/\s+/g, ' ')
    .trim();

  // "Título - GRUPO" al final tras una release: se cortará por JUNK, nada que hacer aquí.
  const tokens = s.split(/\s+/).filter(Boolean);
  const clean = w =>
    w
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]/g, '');

  // Posición de la primera marca de basura (se ignora el índice 0: el título no empieza con basura).
  const cl = tokens.map(clean);
  let cut = tokens.length;
  for (let i = 1; i < tokens.length; i++) {
    const c = cl[i],
      next = cl[i + 1];
    const nextIsJunkOrEnd = next === undefined || isJunkAny(next) || YEAR_RE.test(next);
    if (isStrong(c)) {
      cut = i;
      break;
    }
    if (LANGS.has(c) && nextIsJunkOrEnd) {
      cut = i;
      break;
    }
    if (WEAK.has(c) && next !== undefined && isStrong(next)) {
      cut = i;
      break;
    }
    if (
      opts.series &&
      /^(temporada|temp|season|seasons|temporadas)$/.test(c) &&
      (next === undefined || /^\d/.test(next))
    ) {
      cut = i;
      break;
    }
    if (opts.series && /^s\d{1,2}$/.test(c)) {
      cut = i;
      break;
    }
  }
  let head = tokens.slice(0, cut);

  // Año: el último token de año que no esté en la primera posición.
  let year = '';
  let yearIdx = -1;
  for (let i = head.length - 1; i >= 1; i--) {
    if (
      YEAR_RE.test(head[i].replace(/[^\d]/g, '')) &&
      head[i].replace(/[^\d]/g, '').length === 4 &&
      /^\D*\d{4}\D*$/.test(head[i])
    ) {
      yearIdx = i;
      break;
    }
  }
  // Un año justo tras la basura también cuenta ("Titulo 1080p 2019"): se busca en el resto si no hay.
  if (yearIdx < 0) {
    for (let i = cut; i < tokens.length; i++) {
      const d = tokens[i].replace(/[^\d]/g, '');
      if (/^\D*\d{4}\D*$/.test(tokens[i]) && YEAR_RE.test(d)) {
        year = d;
        break;
      }
    }
  } else {
    year = head[yearIdx].replace(/[^\d]/g, '');
  }
  let titleTokens = yearIdx >= 0 ? head.slice(0, yearIdx) : head;
  const withYearTokens = yearIdx >= 0 ? head.slice(0, yearIdx + 1) : null;

  // Marcas finales sueltas.
  const dropTrail = arr => {
    const out = arr.slice();
    while (out.length > 1) {
      const last = out[out.length - 1],
        c = clean(last);
      if (
        TRAIL.has(c) ||
        /^[-–—:,;|]+$/.test(last) ||
        /^(?:cd|disc|part|pt)\d*$/.test(c) ||
        (/^[a-z]$/i.test(last) && out.length > 2 && last === last.toUpperCase())
      )
        out.pop();
      else break;
    }
    // Temporada al final en nombres de serie: "Serie Temporada 2" ya cortado arriba; "Serie 2ª temporada".
    return out;
  };
  titleTokens = dropTrail(titleTokens);
  // Puntuación sobrante en los extremos (guiones de grupo, dos puntos finales).
  const tidy = arr =>
    arr
      .join(' ')
      .replace(/^[\s\-–—:,.;|]+|[\s\-–—:,.;|]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  let name = tidy(titleTokens);
  // "Título -GRUPO": quita el sufijo de grupo "-XYZ" pegado a la última palabra sin espacios.
  name = name.replace(/\s[-–—]\s*[A-Za-z0-9]{2,12}$/, m => (/^\s[-–—]\s*[A-Z0-9]+$/.test(m) ? '' : m));
  if (!name) name = tidy(tokens) || String(raw || '').trim();

  const nameWithYear = withYearTokens ? tidy(withYearTokens) : '';

  // Variantes de búsqueda ordenadas por fiabilidad.
  const queries = [];
  const seen = new Set();
  const add = (q, weight, extra = {}) => {
    q = String(q || '').trim();
    const n = normTitle(q);
    // El nombre se busca siempre, aunque sea «X» o esté en otro alfabeto; una variante tan corta solo traería ruido.
    if ((n.length < 2 && queries.length) || seen.has(n)) return;
    seen.add(n);
    queries.push({ q, norm: n, weight, ...extra });
  };
  add(name, 1);
  if (year && nameWithYear) add(nameWithYear, 1, { includesYear: true }); // "Wonder Woman 1984", "Blade Runner 2049"
  for (const a of alts) add(a, 0.97);
  // Subtítulo: "Título: Subtítulo", "Título - Subtítulo".
  const parts = name
    .split(/\s*[:–—]\s+|\s+-\s+/)
    .map(x => x.trim())
    .filter(Boolean);
  if (parts.length >= 2) {
    add(parts[0], 0.88);
    add(parts[parts.length - 1], 0.82);
    add(parts.join(' '), 1);
  }
  // Sin paréntesis finales o artículo inicial: lo cubre normTitle; aquí solo recortes largos.
  const words = name.split(' ');
  if (words.length >= 5)
    add(
      words
        .slice(0, Math.ceil(words.length * 0.6))
        .join(' ')
        .replace(/[\s\-–—:,]+$/, ''),
      0.78
    );
  if (words.length >= 3 && /^(la|el|los|las|the)$/i.test(words[0])) add(words.slice(1).join(' '), 0.98);

  return {
    name,
    year,
    display: name + (year ? ' (' + year + ')' : ''),
    queries,
    alts,
    usedPath,
    nameWithYear
  };
}

function lev(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

/** Similitud 0..1 entre dos títulos ya normalizados con normTitle. */
export function similarity(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const ta = a.split(' '),
    tb = b.split(' ');
  if (ta.length === tb.length && [...ta].sort().join(' ') === [...tb].sort().join(' ')) return 0.97;
  // Mismo título sin espacios ("spider man" / "spiderman").
  if (a.replace(/ /g, '') === b.replace(/ /g, '')) return 0.98;
  let best = 0;
  // Si los números no coinciden ("Toy Story 2" / "Toy Story 3", "Blade Runner" / "Blade Runner 2049") son obras distintas.
  const nums = t => new Set(t.filter(w => /^\d+$/.test(w)));
  const na = nums(ta),
    nb = nums(tb);
  const numbersDiffer = [...na].some(n => !nb.has(n)) || [...nb].some(n => !na.has(n));
  const max = Math.max(a.length, b.length);
  if (max >= 4) best = Math.max(best, 1 - lev(a, b) / max);
  const sa = new Set(ta),
    sb = new Set(tb);
  let common = 0;
  for (const w of sa) if (sb.has(w)) common++;
  const dice = (2 * common) / (sa.size + sb.size);
  best = Math.max(best, dice * 0.9);
  // Uno es prefijo (por palabras) del otro: título + subtítulo.
  const [short, long] = ta.length <= tb.length ? [ta, tb] : [tb, ta];
  if (short.length < long.length && short.every((w, i) => long[i] === w) && short.join(' ').length >= 6) {
    best = Math.max(best, 0.7 + 0.2 * (short.join(' ').length / long.join(' ').length));
  }
  return Math.min(best, numbersDiffer ? 0.75 : 0.96);
}

const releaseYear = (x, type) =>
  String((type === 'tv' ? x.first_air_date : x.release_date) || '').slice(0, 4);

/**
 * Ordena los candidatos de TMDB para un nombre analizado.
 * pool: [{item, names:[...]}] donde names son todos los títulos conocidos (localizados + original).
 */
export function rankCandidates(parsed, type, pool) {
  const out = [];
  for (const entry of pool) {
    const x = entry.item;
    if (!x || x.adult || !Number.isSafeInteger(Number(x.id))) continue;
    const names = [...new Set((entry.names || []).map(normTitle).filter(Boolean))];
    const release = releaseYear(x, type);
    const wanted = Number(parsed.year) || 0;
    let sim = 0,
      usedYearInTitle = false,
      via = '';
    for (const q of parsed.queries) {
      for (const n of names) {
        const s = similarity(q.norm, n) * q.weight;
        if (s > sim) {
          sim = s;
          usedYearInTitle = !!q.includesYear;
          via = q.q;
        }
      }
    }
    let yearDiff = null;
    if (wanted && release) yearDiff = Math.abs(wanted - Number(release));
    let yearAdj = 0;
    if (yearDiff === 0) yearAdj = 0.12;
    else if (yearDiff === 1) yearAdj = 0.05;
    else if (yearDiff !== null && !usedYearInTitle) yearAdj = -0.4;
    const votes = Number(x.vote_count) || 0;
    const popAdj = Math.min(0.04, Math.log10(1 + votes) / 100);
    out.push({
      id: x.id,
      item: x,
      sim,
      yearDiff,
      release,
      votes,
      via,
      usedYearInTitle,
      score: sim + yearAdj + popAdj
    });
  }
  out.sort((a, b) => b.score - a.score || b.votes - a.votes);
  return out;
}

/**
 * Decide si hay una coincidencia lo bastante segura para aplicarla sola.
 * Devuelve {match, reason} o {match:null}. Nunca adivina entre rivales equivalentes.
 */
export function decideMatch(parsed, ranked, opts = {}) {
  if (!ranked.length) return { match: null };
  // «X» o «9» sin año coinciden con demasiadas películas.
  if (!parsed.year && normTitle(parsed.name).length < 2) return { match: null };
  const best = ranked[0];
  const second = ranked[1];
  const yearKnown = Boolean(parsed.year) && Boolean(best.release);
  const yearExact = best.yearDiff === 0;
  const yearNear = best.yearDiff !== null && best.yearDiff <= 1;
  const yearBad = yearKnown && !yearNear && !best.usedYearInTitle;
  if (yearBad) return { match: null };

  // Rival con nombre igual de bueno y año igual de bueno: solo se resuelve si uno domina claramente.
  const rival = second && second.sim >= best.sim - 0.04 && second.score >= best.score - 0.08 ? second : null;
  const dominates = !rival || (best.votes >= 200 && best.votes >= rival.votes * 6);

  if (best.sim >= 0.97) {
    if (dominates || (yearExact && rival && rival.yearDiff !== 0))
      return { match: best.item, reason: 'exacto' };
    return { match: null };
  }
  if (best.sim >= 0.86 && yearExact && (!rival || best.score - rival.score >= 0.08))
    return { match: best.item, reason: 'parecido+año' };
  if (best.sim >= 0.92 && yearNear && (!rival || best.score - rival.score >= 0.08))
    return { match: best.item, reason: 'parecido+año±1' };
  if (!parsed.year && best.sim >= 0.92 && best.votes >= 30 && (!second || second.sim <= best.sim - 0.12))
    return { match: best.item, reason: 'parecido' };
  // Búsqueda de TMDB con año: el primer resultado por relevancia con el año exacto y poca competencia.
  if (
    opts.yearFiltered &&
    yearExact &&
    best.sim >= 0.6 &&
    best.id === opts.firstRelevantId &&
    (!second || second.sim <= best.sim - 0.15)
  ) {
    return { match: best.item, reason: 'relevancia+año' };
  }
  return { match: null };
}

/** Sugerencias legibles para la cola de revisión. */
export function topSuggestions(ranked, limit = 5) {
  return ranked
    .slice(0, limit)
    .filter(c => c.sim >= 0.35 || c.votes >= 50)
    .map(c => ({
      id: c.id,
      sim: Math.round(Math.min(1, Math.max(0, c.sim)) * 100),
      release: c.release,
      item: c.item
    }));
}
