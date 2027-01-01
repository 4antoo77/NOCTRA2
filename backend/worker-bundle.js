// src/lib/util.js
var enc = new TextEncoder();
var dec = new TextDecoder();
var now = () => Math.floor(Date.now() / 1e3);
var DAY = 86400;
var makeToken = () => {
  const a = crypto.getRandomValues(new Uint8Array(32));
  return b64url(a);
};
var b64url = (data) => btoa(String.fromCharCode(...data)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
var hex = (data) => [...new Uint8Array(data)].map((x) => x.toString(16).padStart(2, "0")).join("");
var sha256 = async (s) => hex(await crypto.subtle.digest("SHA-256", enc.encode(s)));
function loginPassValid(p) {
  return typeof p === "string" && p.length >= 4 && p.length <= 128;
}
function passValid(p) {
  return typeof p === "string" && p.length >= 8 && p.length <= 128;
}
function userValid(u) {
  return typeof u === "string" && /^[a-zA-Z][a-zA-Z0-9_-]{2,31}$/.test(u);
}
function timingSafeEqualStr(a, b) {
  const sa = String(a ?? ""), sb = String(b ?? "");
  const len = Math.max(sa.length, sb.length);
  let diff = sa.length ^ sb.length;
  for (let i = 0; i < len; i++) diff |= (sa.charCodeAt(i) || 0) ^ (sb.charCodeAt(i) || 0);
  return diff === 0;
}
var HttpError = class extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
};
function safeDecodeParam(raw) {
  try {
    return decodeURIComponent(raw);
  } catch {
    throw new HttpError(400, "Par\xE1metro de ruta inv\xE1lido.");
  }
}
async function hashPassword(password, salt) {
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: enc.encode(salt), iterations: 1e5, hash: "SHA-256" },
    key,
    256
  );
  return hex(bits);
}
async function createPassword(p) {
  const salt = makeToken();
  return { salt, hash: await hashPassword(p, salt) };
}
async function verifyPassword(p, u) {
  const computed = await hashPassword(p, u?.salt || "unmatched-password-salt");
  const actual = u?.password_hash || "0".repeat(64);
  return timingSafeEqualStr(computed, actual) && !!u;
}
var json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), {
  status,
  headers: {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    ...headers
  }
});
var fail = (s, code = 400, extra = {}) => json({ error: s, ...extra }, code);
var SESSION_COOKIE = "antoo_session";
function parseCookies(header) {
  const out = /* @__PURE__ */ Object.create(null);
  for (const part of String(header || "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}
function sessionCookie(token, maxAge, env = {}) {
  const parts = [
    `${SESSION_COOKIE}=${token}`,
    "Path=/",
    `Max-Age=${maxAge}`,
    "HttpOnly",
    "Secure",
    "SameSite=Lax"
  ];
  if (env.COOKIE_DOMAIN) parts.push(`Domain=${env.COOKIE_DOMAIN}`);
  return parts.join("; ");
}
async function input(req) {
  const l = Number(req.headers.get("content-length") || 0);
  if (l > 1e6) throw new HttpError(413, "Solicitud demasiado grande");
  const s = await req.text();
  if (s.length > 1e6) throw new HttpError(413, "Solicitud demasiado grande");
  if (!s) return {};
  try {
    const parsed = JSON.parse(s);
    if (parsed === null || typeof parsed !== "object") throw new HttpError(400, "Formato JSON inv\xE1lido.");
    return parsed;
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(400, "Formato JSON inv\xE1lido.");
  }
}

// src/lib/auth.js
var avatarColumnChecked = false;
async function ensureUserAvatarColumn(db) {
  if (avatarColumnChecked) return;
  try {
    const cols = (await db.prepare("PRAGMA table_info(users)").all()).results || [];
    if (!cols.some((c) => c.name === "avatar_url")) {
      await db.prepare("ALTER TABLE users ADD COLUMN avatar_url TEXT NOT NULL DEFAULT ''").run();
    }
    avatarColumnChecked = true;
  } catch (e) {
    console.warn("No se pudo comprobar users.avatar_url:", e);
  }
}
async function getUser(req, db) {
  await ensureUserAvatarColumn(db);
  const header = req.headers.get("Authorization") || "";
  let token = header.startsWith("Bearer ") ? header.slice(7) : "";
  let viaCookie = false;
  if (!token) {
    token = parseCookies(req.headers.get("Cookie"))[SESSION_COOKIE] || "";
    viaCookie = !!token;
  }
  if (!/^[A-Za-z0-9_-]{40,50}$/.test(token)) return null;
  const tokenHash = await sha256(token);
  const user = await db.prepare(
    "SELECT u.id,u.username,u.role,u.disabled,u.avatar_url AS avatarUrl,s.token_hash,s.expires_at FROM sessions s JOIN users u ON s.user_id=u.id WHERE s.token_hash = ? AND s.expires_at > ? AND u.disabled=0"
  ).bind(tokenHash, now()).first();
  return user ? { ...user, viaCookie } : null;
}
function csrfBlocked(req, env, me) {
  if (!me?.viaCookie) return false;
  if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") return false;
  return req.headers.get("Origin") !== env.PAGES_ORIGIN;
}
var publicUser = (u) => ({
  id: u.id,
  username: u.username,
  role: u.role,
  avatarUrl: u.avatarUrl || u.avatar_url || ""
});
function checkOrigin(req, env) {
  const o = req.headers.get("Origin");
  return !o || o === env.PAGES_ORIGIN;
}
function cors(req, env, headers = {}) {
  const origin = req.headers.get("Origin");
  if (origin && origin === env.PAGES_ORIGIN) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Access-Control-Allow-Credentials"] = "true";
    headers["Vary"] = "Origin";
    headers["Access-Control-Allow-Methods"] = "GET,POST,PUT,PATCH,DELETE,OPTIONS";
    headers["Access-Control-Allow-Headers"] = "Content-Type, Authorization, Range, X-Profile";
    headers["Access-Control-Expose-Headers"] = "Content-Length, Content-Range, Accept-Ranges, Content-Type, ETag";
    headers["Access-Control-Max-Age"] = "600";
  }
  return headers;
}
async function limiter(db, key, max = 6) {
  const t = now();
  const x = await db.prepare("SELECT failures,window_start FROM attempts WHERE attempt_key=?").bind(key).first();
  if (x && x.failures >= max && t - x.window_start < 900) return false;
  if (x && t - x.window_start >= 900)
    await db.prepare("DELETE FROM attempts WHERE attempt_key=?").bind(key).run();
  return true;
}
async function penalize(db, key) {
  const t = now();
  await db.prepare(
    "INSERT INTO attempts(attempt_key,failures,window_start) VALUES(?,1,?) ON CONFLICT(attempt_key) DO UPDATE SET failures=CASE WHEN ?-window_start>900 THEN 1 ELSE failures+1 END,window_start=CASE WHEN ?-window_start>900 THEN ? ELSE window_start END"
  ).bind(key, t, t, t, t).run();
}
var LOGIN_LIMITS = [6, 30, 20];
async function loginKeys(req, username) {
  const ip = req.headers.get("CF-Connecting-IP") || "unknown";
  const name = username.toLowerCase();
  return [await sha256(ip + ":" + name), await sha256("ip:" + ip), await sha256("user:" + name)];
}
async function login(db, req, env = {}) {
  await ensureUserAvatarColumn(db);
  const { username, password, remember, cookie } = await input(req);
  if (!userValid(username) || !loginPassValid(password)) return fail("Credenciales incorrectas", 401);
  const keys = await loginKeys(req, username);
  for (let i = 0; i < keys.length; i++) {
    if (!await limiter(db, keys[i], LOGIN_LIMITS[i]))
      return fail("Demasiados intentos. Vuelve a intentarlo en 15 minutos.", 429);
  }
  const u = await db.prepare("SELECT * FROM users WHERE username=?").bind(username).first();
  if (!await verifyPassword(password, u) || u.disabled) {
    for (const k of keys) await penalize(db, k);
    return fail("Credenciales incorrectas", 401);
  }
  await db.prepare("DELETE FROM attempts WHERE attempt_key=?").bind(keys[0]).run();
  await db.prepare("DELETE FROM sessions WHERE expires_at <= ?").bind(now()).run();
  const token = makeToken(), th = await sha256(token), lifetime = remember === true ? 30 * 24 * 3600 : 12 * 3600, exp = now() + lifetime;
  await db.prepare("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)").bind(th, u.id, exp).run();
  const body = { user: publicUser(u), expiresAt: exp, passwordWeak: !passValid(password) };
  if (cookie === true) {
    return json(body, 200, { "Set-Cookie": sessionCookie(token, lifetime, env) });
  }
  return json({ token, ...body });
}
function logoutCookie(env = {}) {
  return sessionCookie("", 0, env);
}
async function changePassword(db, req, me) {
  const v = await input(req);
  if (!loginPassValid(v.current)) return fail("La contrase\xF1a actual es incorrecta.", 403);
  if (!passValid(v.next)) return fail("La nueva contrase\xF1a debe tener entre 8 y 128 caracteres.", 400);
  if (v.next === v.current) return fail("La nueva contrase\xF1a debe ser distinta de la actual.", 400);
  const key = await sha256("pw:" + me.id);
  if (!await limiter(db, key)) return fail("Demasiados intentos. Vuelve a intentarlo en 15 minutos.", 429);
  const u = await db.prepare("SELECT * FROM users WHERE id=?").bind(me.id).first();
  if (!await verifyPassword(v.current, u)) {
    await penalize(db, key);
    return fail("La contrase\xF1a actual es incorrecta.", 403);
  }
  const p = await createPassword(v.next);
  await db.batch([
    db.prepare("UPDATE users SET password_hash=?,salt=? WHERE id=?").bind(p.hash, p.salt, me.id),
    db.prepare("DELETE FROM sessions WHERE user_id=? AND token_hash<>?").bind(me.id, me.token_hash),
    db.prepare("DELETE FROM attempts WHERE attempt_key=?").bind(key)
  ]);
  return json({ ok: true });
}
async function setup(db, req, env) {
  const exists = await db.prepare("SELECT 1 FROM users WHERE role='admin' LIMIT 1").first();
  if (exists) return fail("El administrador ya est\xE1 configurado.", 409);
  const key = await sha256("setup:" + (req.headers.get("CF-Connecting-IP") || "unknown"));
  if (!await limiter(db, key)) return fail("Demasiados intentos. Vuelve a intentarlo en 15 minutos.", 429);
  const v = await input(req);
  if (!env.BOOTSTRAP_SECRET || typeof v.bootstrapSecret !== "string" || !timingSafeEqualStr(v.bootstrapSecret, env.BOOTSTRAP_SECRET)) {
    await penalize(db, key);
    return fail("C\xF3digo de inicializaci\xF3n incorrecto.", 403);
  }
  if (!userValid(v.username) || !passValid(v.password))
    return fail("Usuario de 3\u201332 caracteres y contrase\xF1a de entre 8 y 128 caracteres.", 400);
  await db.prepare("DELETE FROM attempts WHERE attempt_key=?").bind(key).run();
  const p = await createPassword(v.password);
  await db.prepare("INSERT INTO users(username,password_hash,salt,role,created_at) VALUES(?,?,?,'admin',?)").bind(v.username, p.hash, p.salt, now()).run();
  return json({ ok: true, message: "Administrador creado. Inicia sesi\xF3n." }, 201);
}

// src/titles.js
var ROMAN = { ii: "2", iii: "3", iv: "4", v: "5", vi: "6", vii: "7", viii: "8", ix: "9", x: "10" };
var ARTICLES = /* @__PURE__ */ new Set([
  "the",
  "a",
  "an",
  "el",
  "la",
  "los",
  "las",
  "un",
  "una",
  "le",
  "les",
  "l",
  "il",
  "der",
  "die",
  "das"
]);
var wordSet = (s) => new Set(s.split(/\s+/).filter(Boolean));
var STRONG = wordSet(
  "144p 240p 360p 480p 576p 720p 1080p 1440p 2160p 4320p 480i 576i 720i 1080i 4k 8k uhd fhd qhd webdl webrip webdlrip dl rip ray bluray bdrip brrip bdremux brremux dvdrip dvdscr hdtv hdrip hdcam camrip telesync screener remux amzn nf dsnp hmax atvp aptv pmtp x264 x265 h264 h265 264 265 hevc avc xvid divx av1 vp9 10bit 8bit 12bit aac aac2 ac3 eac3 ddp ddp5 dd5 dd2 dts dtshd dtsx atmos truehd flac mp3 opus lpcm hdr hdr10 hdr10plus hlg sdr repack rerip readnfo dualaudio yify yts rarbg ettv eztv ntb ntg fgt galaxyrg tigole qxr psa memento evo etrg cmrg ion10 mkv mp4 avi mov webm m4v"
);
var LANGS = wordSet(
  "multi dual latino lat castellano espanol spanish esp spa eng english ingles subs sub subtitulado subtitulada subtitulos vose vosi vos esub hardsub softsub"
);
var WEAK = wordSet(
  "web blu bd hd sd cam ts tc dd dv h max scr dvd vision dolby proper internal limited sample nfo imax cast vo hulu"
);
var isStrong = (c) => STRONG.has(c) || /^\d{3,4}p$/.test(c) || /^s\d{1,2}e\d{1,3}$/.test(c) || /^\d{1,2}x\d{1,3}$/.test(c);
var isJunkAny = (c) => isStrong(c) || LANGS.has(c) || WEAK.has(c);
var TRAIL = new Set(
  "extended edicion director directors cut unrated uncut remastered remasterizado completa completo complete serie series miniserie coleccion collection pack trilogia saga integral version final".split(/\s+/).filter(Boolean)
);
var YEAR_RE = /^(?:19|20)\d{2}$/;
var EXT_RE = /\.(mkv|mp4|avi|mov|webm|m4v|ts|wmv|flv|mpg|mpeg|srt|ass)$/i;
function normTitle(s) {
  let t = String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  t = t.replace(/&/g, " and ").replace(/['’`´]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  let words = t.split(" ").filter(Boolean);
  while (words.length > 1 && ARTICLES.has(words[0])) words.shift();
  words = words.map((w, i) => i > 0 && ROMAN[w] || w);
  words = words.map((w) => w === "y" || w === "et" || w === "e" ? "and" : w);
  return words.join(" ");
}
function stripBrackets(s, alts) {
  return s.replace(/\[[^\]]*\]|\{[^}]*\}/g, " ").replace(/\(([^)]*)\)/g, (m, inner) => {
    const txt = inner.trim();
    if (/^(?:19|20)\d{2}$/.test(txt)) return " " + txt + " ";
    const words = txt.split(/[\s._-]+/).filter(Boolean);
    const looksTitle = words.length >= 1 && words.length <= 8 && /\p{L}{3}/u.test(txt) && !txt.split(/[\s._-]+/).filter(Boolean).some((w) => isJunkAny(w.toLowerCase().replace(/[^a-z0-9]/g, "")) || YEAR_RE.test(w));
    if (looksTitle) alts.push(txt);
    return " ";
  });
}
function parseMediaName(raw, opts = {}) {
  let source = String(raw || "").replace(EXT_RE, "").normalize("NFC");
  const alts = [];
  const generic = (s2) => {
    const n = normTitle(s2);
    return n.length < 3 || /^(movie|video|film|pelicula|peli|cd ?\d|part ?\d|disc ?\d|sample|untitled|new video|sin titulo|\d+)$/.test(
      n
    );
  };
  let usedPath = false;
  if (opts.path && !opts.series) {
    const probe = parseMediaName(source, {});
    if (generic(probe.name)) {
      const parts2 = String(opts.path).split(/\s\/\s|[\\/]/).map((x) => x.trim()).filter(Boolean);
      for (let i = parts2.length - 1; i >= 0; i--) {
        if (/^(peliculas?|movies?|films?|cine|videos?|series?|descargas|downloads?)$/i.test(parts2[i]))
          continue;
        const p = parseMediaName(parts2[i], {});
        if (!generic(p.name)) {
          source = parts2[i];
          usedPath = true;
          break;
        }
      }
    }
  }
  let s = stripBrackets(source, alts).replace(/(?<=[\p{L}\p{N}])[._+](?=[\p{L}\p{N}])/gu, " ").replace(/[_+]/g, " ").replace(/^\s*\d{1,3}\s*[-.)]\s+(?=\p{L})/u, "").replace(/\s+/g, " ").trim();
  const tokens = s.split(/\s+/).filter(Boolean);
  const clean = (w) => w.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]/g, "");
  const cl = tokens.map(clean);
  let cut = tokens.length;
  for (let i = 1; i < tokens.length; i++) {
    const c = cl[i], next = cl[i + 1];
    const nextIsJunkOrEnd = next === void 0 || isJunkAny(next) || YEAR_RE.test(next);
    if (isStrong(c)) {
      cut = i;
      break;
    }
    if (LANGS.has(c) && nextIsJunkOrEnd) {
      cut = i;
      break;
    }
    if (WEAK.has(c) && next !== void 0 && isStrong(next)) {
      cut = i;
      break;
    }
    if (opts.series && /^(temporada|temp|season|seasons|temporadas)$/.test(c) && (next === void 0 || /^\d/.test(next))) {
      cut = i;
      break;
    }
    if (opts.series && /^s\d{1,2}$/.test(c)) {
      cut = i;
      break;
    }
  }
  let head = tokens.slice(0, cut);
  let year = "";
  let yearIdx = -1;
  for (let i = head.length - 1; i >= 1; i--) {
    if (YEAR_RE.test(head[i].replace(/[^\d]/g, "")) && head[i].replace(/[^\d]/g, "").length === 4 && /^\D*\d{4}\D*$/.test(head[i])) {
      yearIdx = i;
      break;
    }
  }
  if (yearIdx < 0) {
    for (let i = cut; i < tokens.length; i++) {
      const d = tokens[i].replace(/[^\d]/g, "");
      if (/^\D*\d{4}\D*$/.test(tokens[i]) && YEAR_RE.test(d)) {
        year = d;
        break;
      }
    }
  } else {
    year = head[yearIdx].replace(/[^\d]/g, "");
  }
  let titleTokens = yearIdx >= 0 ? head.slice(0, yearIdx) : head;
  const withYearTokens = yearIdx >= 0 ? head.slice(0, yearIdx + 1) : null;
  const dropTrail = (arr) => {
    const out = arr.slice();
    while (out.length > 1) {
      const last = out[out.length - 1], c = clean(last);
      if (TRAIL.has(c) || /^[-–—:,;|]+$/.test(last) || /^(?:cd|disc|part|pt)\d*$/.test(c) || /^[a-z]$/i.test(last) && out.length > 2 && last === last.toUpperCase())
        out.pop();
      else break;
    }
    return out;
  };
  titleTokens = dropTrail(titleTokens);
  const tidy = (arr) => arr.join(" ").replace(/^[\s\-–—:,.;|]+|[\s\-–—:,.;|]+$/g, "").replace(/\s+/g, " ").trim();
  let name = tidy(titleTokens);
  name = name.replace(/\s[-–—]\s*[A-Za-z0-9]{2,12}$/, (m) => /^\s[-–—]\s*[A-Z0-9]+$/.test(m) ? "" : m);
  if (!name) name = tidy(tokens) || String(raw || "").trim();
  const nameWithYear = withYearTokens ? tidy(withYearTokens) : "";
  const queries = [];
  const seen = /* @__PURE__ */ new Set();
  const add = (q, weight, extra = {}) => {
    q = String(q || "").trim();
    const n = normTitle(q);
    if (n.length < 2 || seen.has(n)) return;
    seen.add(n);
    queries.push({ q, norm: n, weight, ...extra });
  };
  add(name, 1);
  if (year && nameWithYear) add(nameWithYear, 1, { includesYear: true });
  for (const a of alts) add(a, 0.97);
  const parts = name.split(/\s*[:–—]\s+|\s+-\s+/).map((x) => x.trim()).filter(Boolean);
  if (parts.length >= 2) {
    add(parts[0], 0.88);
    add(parts[parts.length - 1], 0.82);
    add(parts.join(" "), 1);
  }
  const words = name.split(" ");
  if (words.length >= 5)
    add(
      words.slice(0, Math.ceil(words.length * 0.6)).join(" ").replace(/[\s\-–—:,]+$/, ""),
      0.78
    );
  if (words.length >= 3 && /^(la|el|los|las|the)$/i.test(words[0])) add(words.slice(1).join(" "), 0.98);
  return {
    name,
    year,
    display: name + (year ? " (" + year + ")" : ""),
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
function similarity(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const ta = a.split(" "), tb = b.split(" ");
  if (ta.length === tb.length && [...ta].sort().join(" ") === [...tb].sort().join(" ")) return 0.97;
  if (a.replace(/ /g, "") === b.replace(/ /g, "")) return 0.98;
  let best = 0;
  const nums = (t) => new Set(t.filter((w) => /^\d+$/.test(w)));
  const na = nums(ta), nb = nums(tb);
  const numbersDiffer = [...na].some((n) => !nb.has(n)) || [...nb].some((n) => !na.has(n));
  const max = Math.max(a.length, b.length);
  if (max >= 4) best = Math.max(best, 1 - lev(a, b) / max);
  const sa = new Set(ta), sb = new Set(tb);
  let common = 0;
  for (const w of sa) if (sb.has(w)) common++;
  const dice = 2 * common / (sa.size + sb.size);
  best = Math.max(best, dice * 0.9);
  const [short, long] = ta.length <= tb.length ? [ta, tb] : [tb, ta];
  if (short.length < long.length && short.every((w, i) => long[i] === w) && short.join(" ").length >= 6) {
    best = Math.max(best, 0.7 + 0.2 * (short.join(" ").length / long.join(" ").length));
  }
  return Math.min(best, numbersDiffer ? 0.75 : 0.96);
}
var releaseYear = (x, type) => String((type === "tv" ? x.first_air_date : x.release_date) || "").slice(0, 4);
function rankCandidates(parsed, type, pool) {
  const out = [];
  for (const entry of pool) {
    const x = entry.item;
    if (!x || x.adult || !Number.isSafeInteger(Number(x.id))) continue;
    const names = [...new Set((entry.names || []).map(normTitle).filter((n) => n.length >= 2))];
    if (!names.length) continue;
    const release = releaseYear(x, type);
    const wanted = Number(parsed.year) || 0;
    let sim = 0, usedYearInTitle = false, via = "";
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
function decideMatch(parsed, ranked, opts = {}) {
  if (!ranked.length) return { match: null };
  const best = ranked[0];
  const second = ranked[1];
  const yearKnown = Boolean(parsed.year) && Boolean(best.release);
  const yearExact = best.yearDiff === 0;
  const yearNear = best.yearDiff !== null && best.yearDiff <= 1;
  const yearBad = yearKnown && !yearNear && !best.usedYearInTitle;
  if (yearBad) return { match: null };
  const rival = second && second.sim >= best.sim - 0.04 && second.score >= best.score - 0.08 ? second : null;
  const dominates = !rival || best.votes >= 200 && best.votes >= rival.votes * 6;
  if (best.sim >= 0.97) {
    if (dominates || yearExact && rival && rival.yearDiff !== 0)
      return { match: best.item, reason: "exacto" };
    return { match: null };
  }
  if (best.sim >= 0.86 && yearExact && (!rival || best.score - rival.score >= 0.08))
    return { match: best.item, reason: "parecido+a\xF1o" };
  if (best.sim >= 0.92 && yearNear && (!rival || best.score - rival.score >= 0.08))
    return { match: best.item, reason: "parecido+a\xF1o\xB11" };
  if (!parsed.year && best.sim >= 0.92 && best.votes >= 30 && (!second || second.sim <= best.sim - 0.12))
    return { match: best.item, reason: "parecido" };
  if (opts.yearFiltered && yearExact && best.sim >= 0.6 && best.id === opts.firstRelevantId && (!second || second.sim <= best.sim - 0.15)) {
    return { match: best.item, reason: "relevancia+a\xF1o" };
  }
  return { match: null };
}
function topSuggestions(ranked, limit = 5) {
  return ranked.slice(0, limit).filter((c) => c.sim >= 0.35 || c.votes >= 50).map((c) => ({
    id: c.id,
    sim: Math.round(Math.min(1, Math.max(0, c.sim)) * 100),
    release: c.release,
    item: c.item
  }));
}

// src/lib/metadata.js
var TMDB_IMAGE = "https://image.tmdb.org/t/p/w500";
var TMDB_BACKDROP = "https://image.tmdb.org/t/p/original";
var TMDB_STILL = "https://image.tmdb.org/t/p/w780";
var safeTmdbBackdrop = (p) => typeof p === "string" && /^\/[A-Za-z0-9_.-]{4,250}$/.test(p) ? TMDB_BACKDROP + p : "";
var TMDB_GENRES = {
  Action: "Acci\xF3n",
  Adventure: "Acci\xF3n",
  Animation: "Animaci\xF3n",
  Comedy: "Comedia",
  Crime: "Suspenso",
  Documentary: "Documental",
  Drama: "Drama",
  Family: "Animaci\xF3n",
  Fantasy: "Ciencia ficci\xF3n",
  History: "Drama",
  Horror: "Terror",
  Music: "Otros",
  Mystery: "Suspenso",
  Romance: "Drama",
  "Science Fiction": "Ciencia ficci\xF3n",
  "Sci-Fi & Fantasy": "Ciencia ficci\xF3n",
  Thriller: "Suspenso",
  War: "Acci\xF3n",
  Western: "Acci\xF3n",
  Kids: "Animaci\xF3n"
};
Object.assign(TMDB_GENRES, {
  Acci\u00F3n: "Acci\xF3n",
  Aventura: "Acci\xF3n",
  Animaci\u00F3n: "Animaci\xF3n",
  Comedia: "Comedia",
  Crimen: "Suspenso",
  Documental: "Documental",
  Drama: "Drama",
  Familia: "Animaci\xF3n",
  Fantas\u00EDa: "Ciencia ficci\xF3n",
  Historia: "Drama",
  Terror: "Terror",
  M\u00FAsica: "Otros",
  Misterio: "Suspenso",
  Romance: "Drama",
  "Ciencia ficci\xF3n": "Ciencia ficci\xF3n",
  Suspense: "Suspenso",
  Thriller: "Suspenso",
  B\u00E9lica: "Acci\xF3n",
  Western: "Acci\xF3n",
  Kids: "Animaci\xF3n",
  "Sci-Fi & Fantasy": "Ciencia ficci\xF3n"
});
var safeTmdbImage = (p) => typeof p === "string" && /^\/[A-Za-z0-9_.-]{4,250}$/.test(p) ? TMDB_IMAGE + p : "";
async function tmdbGet(env, endpoint, params = {}) {
  const apiToken = env.TMDB_READ_ACCESS_TOKEN;
  if (!apiToken)
    return fail(
      "Configura TMDB_READ_ACCESS_TOKEN como secreto del Worker para usar la b\xFAsqueda autom\xE1tica.",
      503
    );
  const url = new URL("https://api.themoviedb.org/3/" + endpoint);
  url.searchParams.set("language", "es-ES");
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
  let response;
  try {
    response = await fetch(url.toString(), {
      headers: { Authorization: "Bearer " + apiToken, Accept: "application/json" },
      signal: AbortSignal.timeout(9e3)
    });
  } catch {
    return fail("No se pudo conectar con TMDB.", 502);
  }
  if (!response.ok) return fail("TMDB no respondi\xF3 correctamente (" + response.status + ").", 502);
  return response.json();
}
async function searchMetadata(req, env) {
  const url = new URL(req.url), raw = (url.searchParams.get("q") || "").trim(), type = url.searchParams.get("type") === "tv" ? "tv" : "movie";
  if (raw.length < 2 || raw.length > 180) return fail("Escribe un t\xEDtulo o pega un enlace de TMDB.", 400);
  const direct = /^(?:https?:\/\/(?:www\.)?themoviedb\.org\/(?:es(?:-[A-Z]{2})?\/)?(?:movie|tv)\/)?(\d{1,12})(?:[-/?#].*)?$/i.exec(
    raw
  );
  if (direct) {
    const id = Number(direct[1]);
    if (!Number.isSafeInteger(id) || id <= 0) return fail("ID incorrecto.", 400);
    const info = await tmdbGet(env, type + "/" + id);
    if (info instanceof Response) return info;
    return json({
      results: [
        {
          id: info.id,
          title: (type === "tv" ? info.name : info.title) || "",
          year: ((type === "tv" ? info.first_air_date : info.release_date) || "").slice(0, 4),
          description: info.overview || "",
          poster: safeTmdbImage(info.poster_path),
          rating: Math.round((Number(info.vote_average) || 0) * 10) / 10,
          type
        }
      ]
    });
  }
  const parsed = parseMediaName(raw, { series: type === "tv" });
  const found = await tmdbCandidates(env, type, parsed, { exhaustive: true });
  if (found instanceof Response) return found;
  return json({
    parsed: { name: parsed.name, year: parsed.year },
    results: found.ranked.slice(0, 24).map((c) => ({
      id: c.id,
      title: (type === "tv" ? c.item.name : c.item.title) || "",
      year: c.release,
      description: c.item.overview || "",
      poster: safeTmdbImage(c.item.poster_path),
      rating: Math.round((Number(c.item.vote_average) || 0) * 10) / 10,
      type,
      match: Math.round(Math.min(1, Math.max(0, c.sim)) * 100)
    }))
  });
}
async function metadataDetails(req, env) {
  const url = new URL(req.url), type = url.searchParams.get("type") === "tv" ? "tv" : "movie";
  const id = Number(url.searchParams.get("id"));
  if (!Number.isSafeInteger(id) || id <= 0) return fail("ID de TMDB inv\xE1lido.", 400);
  const r = await tmdbGet(env, type + "/" + id);
  if (r instanceof Response) return r;
  return json({
    metadata: {
      title: (type === "tv" ? r.name : r.title) || "",
      year: ((type === "tv" ? r.first_air_date : r.release_date) || "").slice(0, 4),
      description: String(r.overview || "").slice(0, 750),
      poster: safeTmdbImage(r.poster_path),
      backdrop: safeTmdbBackdrop(r.backdrop_path),
      genre: TMDB_GENRES[r.genres?.[0]?.name] || "Otros",
      duration: Number(type === "tv" ? r.episode_run_time?.[0] : r.runtime) || 0,
      rating: Math.round(Number(r.vote_average || 0) * 10) / 10,
      tmdbId: r.id,
      type
    }
  });
}
var METADATA_TV_ALIASES = /* @__PURE__ */ new Map([
  ["invencible", ["invincible"]],
  ["invincible", ["invencible"]]
]);
async function tmdbCandidates(env, type, parsed, { exhaustive = false } = {}) {
  const pool = /* @__PURE__ */ new Map();
  let ok = 0, failed = 0, firstRelevantId = null, lastError = null;
  const yearKey = type === "tv" ? "first_air_date_year" : "year";
  const run = async (query, language, extra = {}) => {
    const r = await tmdbGet(env, "search/" + type, {
      query,
      language,
      include_adult: "false",
      page: 1,
      ...extra
    });
    if (r instanceof Response) {
      failed++;
      lastError = r;
      return null;
    }
    ok++;
    for (const x of r.results || []) {
      if (x.adult || !Number.isSafeInteger(Number(x.id))) continue;
      const names = [type === "tv" ? x.name : x.title, type === "tv" ? x.original_name : x.original_title];
      const e = pool.get(x.id);
      if (!e) pool.set(x.id, { item: x, names, lang: language });
      else {
        e.names.push(...names);
        if (language === "es-ES" && e.lang !== "es-ES") {
          e.item = x;
          e.lang = language;
        }
      }
    }
    return r;
  };
  if (type === "tv") {
    for (const alias of METADATA_TV_ALIASES.get(normTitle(parsed.name)) || []) {
      if (!parsed.queries.some((q) => q.norm === normTitle(alias)))
        parsed.queries.push({ q: alias, norm: normTitle(alias), weight: 1 });
    }
  }
  const evaluate = () => {
    const ranked = rankCandidates(parsed, type, [...pool.values()]);
    return {
      ranked,
      decision: decideMatch(parsed, ranked, { yearFiltered: !!parsed.year, firstRelevantId })
    };
  };
  const q0 = parsed.queries[0].q;
  if (parsed.year) {
    const [es] = await Promise.all([
      run(q0, "es-ES", { [yearKey]: parsed.year }),
      run(q0, "en-US", { [yearKey]: parsed.year }),
      run(q0, "es-ES")
    ]);
    firstRelevantId = es?.results?.[0]?.id ?? null;
  } else await Promise.all([run(q0, "es-ES"), run(q0, "en-US")]);
  let result = evaluate();
  if (exhaustive || !result.decision.match) {
    const extras = parsed.queries.slice(1, exhaustive ? 4 : 3);
    for (const q of extras) await Promise.all([run(q.q, "es-ES"), run(q.q, "en-US")]);
    if (extras.length) result = evaluate();
  }
  if (!ok) return lastError || fail("TMDB no respondi\xF3.", 502);
  return { ...result, calls: ok + failed };
}
function metadataPayloadFromTmdb(r, type) {
  const name = type === "tv" ? r.name : r.title;
  return {
    title: String(name || "").slice(0, 150),
    genre: TMDB_GENRES[r.genres?.[0]?.name] || "Otros",
    year: ((type === "tv" ? r.first_air_date : r.release_date) || "").slice(0, 4),
    description: String(r.overview || "").slice(0, 750),
    poster: safeTmdbImage(r.poster_path),
    backdrop: safeTmdbBackdrop(r.backdrop_path),
    rating: Math.round((Number(r.vote_average) || 0) * 10) / 10,
    duration: Number(type === "tv" ? r.episode_run_time?.[0] : r.runtime) || 0
  };
}
function metadataTargets(rows) {
  const map = /* @__PURE__ */ new Map();
  for (const x of rows) {
    const key = metadataKey(x);
    if (!map.has(key))
      map.set(key, {
        key,
        type: x.seriesName ? "tv" : "movie",
        name: x.seriesName || x.title,
        year: x.year || "",
        path: x.path || "",
        fileId: x.fileId,
        seriesName: x.seriesName
      });
  }
  return [...map.values()];
}
async function metadataApply(db, target, payload) {
  const genre = payload.genre || "Otros", year = payload.year || "", description = payload.description || "", poster = payload.poster || "";
  if (target.type === "tv") {
    return db.prepare(
      "UPDATE catalog SET genre=?,year=?,description=?,poster=? WHERE LOWER(TRIM(series_name))=LOWER(TRIM(?))"
    ).bind(genre, year, description, poster, target.seriesName).run();
  }
  return db.prepare(
    "UPDATE catalog SET title=?,genre=?,year=?,description=?,poster=? WHERE file_id=? AND series_name=?"
  ).bind(payload.title || target.name, genre, year, description, poster, target.fileId, "").run();
}
async function metadataStatus(db, env) {
  await metadataTable(db);
  const all = (await db.prepare("SELECT file_id AS fileId,series_name AS seriesName,title,year,path FROM catalog").all()).results || [];
  const statuses = await metadataRows(db), targets = metadataTargets(all);
  const counts = {
    total: targets.length,
    completed: 0,
    manual: 0,
    skipped: 0,
    review: 0,
    pending: 0,
    working: 0
  };
  const metadataMap = new Map(statuses.map((x) => [x.item_key, x]));
  const currentTs = now();
  for (const item of targets) {
    const m = metadataMap.get(item.key);
    if (!m) {
      counts.pending++;
      continue;
    }
    if (m.status === "auto") counts.completed++;
    else if (m.status === "manual") counts.manual++;
    else if (m.status === "skipped") counts.skipped++;
    else if (m.status === "review" && !staleMetadataReview(m)) counts.review++;
    else if (staleMetadataReview(m)) counts.pending++;
    else if (m.status === "retry" && m.checked_at < currentTs - 600 || m.status === "working" && m.checked_at < currentTs - 240)
      counts.pending++;
    else if (m.status === "retry" || m.status === "working") counts.working++;
    else counts.pending++;
  }
  let backgroundsPending = 0;
  for (const x of targets) {
    const state = metadataMap.get(x.key);
    if (!state?.tmdb_id) continue;
    let payload = {};
    try {
      payload = JSON.parse(state.payload_json || "{}");
    } catch {
    }
    if (!payload.backdrop && !payload.backdropChecked) backgroundsPending++;
  }
  const episodeRows = (await db.prepare(
    "SELECT file_id AS fileId,series_name AS seriesName,title,path FROM catalog WHERE series_name!=''"
  ).all()).results || [];
  const savedEps = new Map((await episodeMetadataRows(db)).map((x) => [x.fileId, x]));
  let episodesPending = 0;
  for (const m of episodeRows) {
    const match = metadataMap.get(metadataKey(m)), saved = savedEps.get(m.fileId);
    if (match?.tmdb_id && episodeNumbers(m) && (!saved || !saved.episodeTitle)) episodesPending++;
  }
  return { configured: !!env.TMDB_READ_ACCESS_TOKEN, ...counts, backgroundsPending, episodesPending };
}
function metadataSuggestion(c, type) {
  return {
    id: c.id,
    title: String((type === "tv" ? c.item.name : c.item.title) || "").slice(0, 150),
    year: c.release || "",
    poster: safeTmdbImage(c.item.poster_path),
    sim: Math.round(Math.min(1, Math.max(0, c.sim)) * 100),
    description: String(c.item.overview || "").slice(0, 160)
  };
}
async function metadataSweep(db, env, limit = 5) {
  if (!env.TMDB_READ_ACCESS_TOKEN)
    return { configured: false, processed: 0, ...await metadataStatus(db, env) };
  await metadataTable(db);
  const all = (await db.prepare(
    "SELECT file_id AS fileId,series_name AS seriesName,title,year,path FROM catalog ORDER BY updated_at DESC"
  ).all()).results || [];
  const statuses = new Map((await metadataRows(db)).map((x) => [x.item_key, x]));
  const pending = metadataTargets(all).filter((item) => {
    const row = statuses.get(item.key);
    if (!row) return true;
    if (staleMetadataReview(row)) return true;
    return row.status === "retry" && row.checked_at < now() - 600 || row.status === "working" && row.checked_at < now() - 240;
  });
  let processed = 0, completed = 0, review = 0, errors = 0;
  for (const item of pending.slice(0, Math.max(1, Math.min(6, limit)))) {
    const claimed = await db.prepare(
      "INSERT INTO metadata_match(item_key,status,checked_at) VALUES(?,'working',?) ON CONFLICT(item_key) DO UPDATE SET status='working',checked_at=excluded.checked_at WHERE (metadata_match.status IN ('working','retry') AND metadata_match.checked_at < ?) OR metadata_match.status='review'"
    ).bind(item.key, now(), now() - 240).run();
    if (!claimed.meta?.changes) continue;
    let state = "review", payload = {}, tmdbId = null;
    try {
      const parsed = parseMediaName(item.name, { series: item.type === "tv", path: item.path });
      if (!parsed.year && /^(?:19|20)\d{2}$/.test(String(item.year || ""))) parsed.year = String(item.year);
      const found = await tmdbCandidates(env, item.type, parsed);
      if (found instanceof Response) throw Error("TMDB unavailable");
      const result = found.decision.match;
      if (result) {
        const data = await tmdbGet(env, item.type + "/" + result.id);
        if (data instanceof Response) throw Error("TMDB details unavailable");
        payload = metadataPayloadFromTmdb(data, item.type);
        tmdbId = data.id;
        if (!payload.description) {
          const intl = await tmdbGet(env, item.type + "/" + result.id, { language: "en-US" });
          if (!(intl instanceof Response)) payload.description = String(intl.overview || "").slice(0, 750);
        }
        payload.matchedBy = found.decision.reason;
        const old = item.type === "tv" ? await db.prepare(
          "SELECT title,genre,year,description,poster FROM catalog WHERE series_name=? LIMIT 1"
        ).bind(item.seriesName).first() : await db.prepare(
          "SELECT title,genre,year,description,poster FROM catalog WHERE file_id=? AND series_name='' LIMIT 1"
        ).bind(item.fileId).first();
        if (old) {
          if (old.genre && old.genre !== "Otros") payload.genre = old.genre;
          if (old.year) payload.year = old.year;
          if (old.description) payload.description = old.description;
          if (old.poster) payload.poster = old.poster;
          if (item.type === "movie" && (old.poster || old.description)) payload.title = old.title;
        }
        await metadataApply(db, item, payload);
        state = "auto";
        completed++;
      } else {
        const suggestions = topSuggestions(found.ranked, 5).map(
          (c) => metadataSuggestion({ ...c, id: c.id, item: c.item }, item.type)
        );
        payload = { matchRev: METADATA_MATCH_VERSION, query: parsed.name, year: parsed.year, suggestions };
        review++;
      }
    } catch {
      state = "retry";
      errors++;
    }
    await db.prepare(
      "UPDATE metadata_match SET status=?,tmdb_id=?,payload_json=?,checked_at=? WHERE item_key=? AND status=?"
    ).bind(state, tmdbId, JSON.stringify(payload), now(), item.key, "working").run();
    processed++;
  }
  return { ...await metadataStatus(db, env), processed, matched: completed, needsReview: review, errors };
}
async function metadataReviewList(db) {
  await metadataTable(db);
  const [all, rows] = await Promise.all([
    db.prepare(
      "SELECT file_id AS fileId,series_name AS seriesName,title,year,path FROM catalog ORDER BY title"
    ).all().then((r) => r.results || []),
    metadataRows(db)
  ]);
  const byKey = new Map(rows.map((x) => [x.item_key, x]));
  const counts = /* @__PURE__ */ new Map();
  for (const x of all) counts.set(metadataKey(x), (counts.get(metadataKey(x)) || 0) + 1);
  const items = [];
  let searching = 0;
  for (const t of metadataTargets(all)) {
    const row = byKey.get(t.key);
    if (!row || ["working", "retry"].includes(row.status) || staleMetadataReview(row)) {
      searching++;
      continue;
    }
    if (row.status !== "review") continue;
    let payload = {};
    try {
      payload = JSON.parse(row.payload_json || "{}");
    } catch {
    }
    const parsed = parseMediaName(t.name, { series: t.type === "tv", path: t.path });
    items.push({
      key: t.key,
      type: t.type,
      name: t.name,
      seriesName: t.seriesName || "",
      detected: parsed.display,
      query: payload.query || parsed.name,
      year: payload.year || parsed.year || "",
      files: counts.get(t.key) || 1,
      path: t.path || "",
      suggestions: Array.isArray(payload.suggestions) ? payload.suggestions.slice(0, 5) : []
    });
  }
  items.sort(
    (a, b) => (b.suggestions[0]?.sim || 0) - (a.suggestions[0]?.sim || 0) || a.name.localeCompare(b.name, "es")
  );
  return json({ items, searching });
}
async function metadataAccept(db, env, req) {
  const x = await input(req), itemKey = String(x.key || ""), tmdbId = Number(x.tmdbId);
  if (!METADATA_KEY.test(itemKey)) return fail("Selecciona una pel\xEDcula o serie v\xE1lida.", 400);
  if (!Number.isSafeInteger(tmdbId) || tmdbId <= 0) return fail("Ficha de TMDB inv\xE1lida.", 400);
  await metadataTable(db);
  const isTv = itemKey.startsWith("tv:");
  const found = isTv ? await db.prepare(
    "SELECT title,series_name AS seriesName,file_id AS fileId FROM catalog WHERE LOWER(TRIM(series_name))=LOWER(TRIM(?)) LIMIT 1"
  ).bind(String(x.seriesName || itemKey.slice(3))).first() : await db.prepare(
    "SELECT title,series_name AS seriesName,file_id AS fileId FROM catalog WHERE file_id=? AND series_name='' LIMIT 1"
  ).bind(itemKey.slice(6)).first();
  if (!found || metadataKey(found) !== itemKey) return fail("La pel\xEDcula o serie ya no existe.", 404);
  const type = isTv ? "tv" : "movie";
  const data = await tmdbGet(env, type + "/" + tmdbId);
  if (data instanceof Response) return data;
  const payload = metadataPayloadFromTmdb(data, type);
  if (!payload.description) {
    const intl = await tmdbGet(env, type + "/" + tmdbId, { language: "en-US" });
    if (!(intl instanceof Response)) payload.description = String(intl.overview || "").slice(0, 750);
  }
  payload.matchedBy = "manual";
  await metadataApply(
    db,
    { type, fileId: found.fileId, seriesName: found.seriesName, name: found.title },
    payload
  );
  await db.prepare(
    "INSERT INTO metadata_match(item_key,status,tmdb_id,payload_json,checked_at) VALUES(?,'manual',?,?,?) ON CONFLICT(item_key) DO UPDATE SET status='manual',tmdb_id=excluded.tmdb_id,payload_json=excluded.payload_json,checked_at=excluded.checked_at"
  ).bind(itemKey, tmdbId, JSON.stringify(payload), now()).run();
  return json({ ok: true, title: payload.title });
}
async function metadataDismiss(db, req) {
  const x = await input(req), itemKey = String(x.key || "");
  if (!METADATA_KEY.test(itemKey)) return fail("Elemento no v\xE1lido.", 400);
  await metadataTable(db);
  await db.prepare(
    "INSERT INTO metadata_match(item_key,status,tmdb_id,payload_json,checked_at) VALUES(?,'skipped',NULL,'{}',?) ON CONFLICT(item_key) DO UPDATE SET status='skipped',tmdb_id=NULL,payload_json='{}',checked_at=excluded.checked_at"
  ).bind(itemKey, now()).run();
  return json({ ok: true });
}
async function metadataSaveManual(db, req) {
  const x = await input(req), itemKey = String(x.key || "");
  if (!METADATA_KEY.test(itemKey)) return fail("Selecciona una pel\xEDcula o serie v\xE1lida.", 400);
  await metadataTable(db);
  const isTv = itemKey.startsWith("tv:");
  const group = isTv ? String(x.seriesName || "") : null;
  const fileId = isTv ? null : itemKey.slice(6);
  const found = isTv ? await db.prepare(
    "SELECT title,series_name AS seriesName,file_id AS fileId FROM catalog WHERE LOWER(TRIM(series_name))=LOWER(TRIM(?)) LIMIT 1"
  ).bind(group).first() : await db.prepare(
    "SELECT title,series_name AS seriesName,file_id AS fileId FROM catalog WHERE file_id=? AND series_name='' LIMIT 1"
  ).bind(fileId).first();
  if (!found || Boolean(found.seriesName) !== isTv || metadataKey(found) !== itemKey)
    return fail("La pel\xEDcula o serie ya no existe.", 404);
  const validGenres = [
    "Acci\xF3n",
    "Ciencia ficci\xF3n",
    "Drama",
    "Suspenso",
    "Documental",
    "Animaci\xF3n",
    "Comedia",
    "Terror",
    "Otros"
  ];
  if (!validGenres.includes(x.genre)) return fail("G\xE9nero no v\xE1lido.", 400);
  if (x.year && !/^\d{4}$/.test(x.year)) return fail("A\xF1o no v\xE1lido.", 400);
  if (typeof x.description !== "string" || x.description.length > 750)
    return fail("Sinopsis demasiado larga.", 400);
  if (typeof x.poster !== "string" || x.poster.length > 1e3 || x.poster && !/^https:\/\//i.test(x.poster))
    return fail("Portada HTTPS inv\xE1lida.", 400);
  if (typeof x.title !== "string" || !x.title.trim() || x.title.length > 150)
    return fail("T\xEDtulo inv\xE1lido.", 400);
  const payload = {
    title: String(x.title || "").trim() || (isTv ? found.seriesName : found.title),
    genre: x.genre,
    year: String(x.year || ""),
    description: x.description,
    poster: x.poster,
    backdrop: typeof x.backdrop === "string" && x.backdrop.startsWith("https://") ? x.backdrop.slice(0, 1e3) : "",
    rating: Math.max(0, Math.min(10, Number(x.rating) || 0)),
    duration: Math.max(0, Math.min(600, Number(x.duration) || 0))
  };
  await metadataApply(
    db,
    { type: isTv ? "tv" : "movie", fileId, seriesName: found.seriesName, name: found.title },
    payload
  );
  await db.prepare(
    "INSERT INTO metadata_match(item_key,status,tmdb_id,payload_json,checked_at) VALUES(?,'manual',?,?,?) ON CONFLICT(item_key) DO UPDATE SET status='manual',tmdb_id=excluded.tmdb_id,payload_json=excluded.payload_json,checked_at=excluded.checked_at"
  ).bind(
    itemKey,
    Number.isSafeInteger(x.tmdbId) && x.tmdbId > 0 ? x.tmdbId : null,
    JSON.stringify(payload),
    now()
  ).run();
  return json({ ok: true, affected: isTv ? "series" : "movie" });
}
async function episodeTable(db) {
  await db.prepare(
    "CREATE TABLE IF NOT EXISTS episode_metadata (file_id TEXT PRIMARY KEY, series_id INTEGER, season_no INTEGER NOT NULL, episode_no INTEGER NOT NULL, title TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '', still TEXT NOT NULL DEFAULT '', manual INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL)"
  ).run();
}
function episodeNumbers(m) {
  const filename = String(m.title || ""), path = String(m.path || "");
  const txt = (path + " / " + filename).replace(/[._-]/g, " ");
  let found = /(?:^|[^\p{L}\p{N}])(?:S|T)\s*(\d{1,2})\s*E\s*(\d{1,3})(?!\d)/iu.exec(txt) || /(?:^|[^\d])(\d{1,2})\s*x\s*(\d{1,3})(?!\d)/i.exec(txt);
  if (found) return { season: Number(found[1]), episode: Number(found[2]) };
  const folder = /(?:temporada|season|temp|seas|s)\s*0*(\d{1,2})(?!\d)/i.exec(path);
  const episode = /(?:episodio|episode|capitulo|capítulo|cap|ep)\s*0*(\d{1,3})(?!\d)/i.exec(filename);
  if (folder && episode) return { season: Number(folder[1]), episode: Number(episode[1]) };
  const numeric = /^\s*0*(\d{1,3})(?:\s|$)/.exec(filename);
  if (folder && numeric) return { season: Number(folder[1]), episode: Number(numeric[1]) };
  return null;
}
async function episodeMetadataRows(db) {
  try {
    return (await db.prepare(
      "SELECT file_id AS fileId,series_id AS seriesId,season_no AS season,episode_no AS episode,title AS episodeTitle,description AS episodeDescription,still AS episodeStill,manual FROM episode_metadata"
    ).all()).results || [];
  } catch {
    return [];
  }
}
async function syncEpisodeMetadata(db, env, limit = 2) {
  if (!env.TMDB_READ_ACCESS_TOKEN) return { synced: 0, pending: 0 };
  await episodeTable(db);
  const [rows, matches, existing] = await Promise.all([
    db.prepare(
      "SELECT file_id AS fileId,series_name AS seriesName,title,path FROM catalog WHERE series_name!=''"
    ).all(),
    metadataRows(db),
    episodeMetadataRows(db)
  ]);
  const ids = new Map(
    matches.filter((x) => x.tmdb_id && (x.status === "auto" || x.status === "manual")).map((x) => [x.item_key, Number(x.tmdb_id)])
  );
  const saved = new Map(existing.map((x) => [x.fileId, x]));
  const batches = /* @__PURE__ */ new Map();
  for (const m of rows.results || []) {
    const tvId = ids.get(metadataKey(m));
    if (!tvId) continue;
    const parts = episodeNumbers(m);
    if (!parts || parts.episode < 1 || parts.episode > 500 || parts.season < 0 || parts.season > 80) continue;
    const previous = saved.get(m.fileId);
    if (previous?.manual || previous?.episodeTitle) continue;
    const key = tvId + ":" + parts.season;
    if (!batches.has(key)) batches.set(key, { tvId, season: parts.season, files: [] });
    batches.get(key).files.push({ ...m, ...parts });
  }
  let synced = 0, errors = 0;
  for (const batch of [...batches.values()].slice(0, Math.max(1, Math.min(limit, 3)))) {
    const data = await tmdbGet(env, "tv/" + batch.tvId + "/season/" + batch.season);
    if (data instanceof Response) {
      errors++;
      continue;
    }
    let international = null;
    if (!(data.episodes || []).length || (data.episodes || []).some((x) => !x.overview || !x.name)) {
      const alternate = await tmdbGet(env, "tv/" + batch.tvId + "/season/" + batch.season, {
        language: "en-US"
      });
      if (!(alternate instanceof Response))
        international = new Map((alternate.episodes || []).map((x) => [Number(x.episode_number), x]));
    }
    const episodes = new Map((data.episodes || []).map((x) => [Number(x.episode_number), x]));
    const stmts = [];
    for (const file of batch.files) {
      const localized = episodes.get(file.episode);
      const other = international?.get(file.episode);
      const ep = localized || other;
      if (!ep) continue;
      stmts.push(
        db.prepare(
          "INSERT INTO episode_metadata(file_id,series_id,season_no,episode_no,title,description,still,manual,updated_at) VALUES(?,?,?,?,?,?,?,0,?) ON CONFLICT(file_id) DO UPDATE SET series_id=excluded.series_id,season_no=excluded.season_no,episode_no=excluded.episode_no,title=excluded.title,description=excluded.description,still=excluded.still,updated_at=excluded.updated_at WHERE episode_metadata.manual=0 AND episode_metadata.title=''"
        ).bind(
          file.fileId,
          batch.tvId,
          file.season,
          file.episode,
          String(ep.name || other?.name || "").slice(0, 150),
          String(ep.overview || other?.overview || "").slice(0, 1200),
          typeof ep.still_path === "string" && /^\/[a-zA-Z0-9_.-]+$/.test(ep.still_path) ? TMDB_STILL + ep.still_path : typeof other?.still_path === "string" && /^\/[a-zA-Z0-9_.-]+$/.test(other.still_path) ? TMDB_STILL + other.still_path : "",
          now()
        )
      );
    }
    if (stmts.length) {
      await db.batch(stmts);
      synced += stmts.length;
    }
  }
  return { synced, pending: batches.size, errors };
}
async function saveEpisodeMetadata(db, req) {
  const x = await input(req);
  const fileId = String(x.fileId || "");
  if (!/^[A-Za-z0-9_-]{10,150}$/.test(fileId)) return fail("Archivo incorrecto.", 400);
  const found = await db.prepare("SELECT file_id,series_name FROM catalog WHERE file_id=? AND series_name!='' LIMIT 1").bind(fileId).first();
  if (!found) return fail("Este episodio no existe en tu cat\xE1logo.", 404);
  const title = String(x.title || "").trim(), description = String(x.description || "").trim();
  if (!title || title.length > 150 || description.length > 1200)
    return fail("Revisa el nombre o la sinopsis.", 400);
  await episodeTable(db);
  const existing = await db.prepare("SELECT season_no,episode_no,series_id,still FROM episode_metadata WHERE file_id=?").bind(fileId).first();
  const parts = existing ? { season: existing.season_no, episode: existing.episode_no } : episodeNumbers({ title: x.filename || "", path: x.path || "" }) || { season: 0, episode: 0 };
  await db.prepare(
    "INSERT INTO episode_metadata(file_id,series_id,season_no,episode_no,title,description,still,manual,updated_at) VALUES(?,?,?,?,?,?,?,1,?) ON CONFLICT(file_id) DO UPDATE SET title=excluded.title,description=excluded.description,manual=1,updated_at=excluded.updated_at"
  ).bind(
    fileId,
    existing?.series_id || null,
    parts.season,
    parts.episode,
    title,
    description,
    existing?.still || "",
    now()
  ).run();
  return json({ ok: true });
}
async function refreshBackdropMetadata(db, env, limit = 3) {
  if (!env.TMDB_READ_ACCESS_TOKEN) return { updated: 0 };
  const rows = (await metadataRows(db)).filter(
    (x) => x.tmdb_id && (x.status === "auto" || x.status === "manual")
  );
  let updated = 0;
  for (const row of rows) {
    let data = {};
    try {
      data = JSON.parse(row.payload_json || "{}");
    } catch {
    }
    if (data.backdrop || data.backdropChecked) continue;
    const type = row.item_key.startsWith("tv:") ? "tv" : "movie";
    const r = await tmdbGet(env, type + "/" + row.tmdb_id);
    if (r instanceof Response) continue;
    data.backdrop = safeTmdbBackdrop(r.backdrop_path);
    data.backdropChecked = true;
    await db.prepare("UPDATE metadata_match SET payload_json=? WHERE item_key=? AND tmdb_id=?").bind(JSON.stringify(data), row.item_key, row.tmdb_id).run();
    updated++;
    if (updated >= limit) break;
  }
  return { updated };
}
async function metadataRetry(db, req) {
  const body = await input(req), key = String(body.key || "");
  await metadataTable(db);
  if (body.all === true) {
    await db.prepare("DELETE FROM metadata_match WHERE status IN ('review','skipped')").run();
    return json({ ok: true });
  }
  if (!METADATA_KEY.test(key)) return fail("Elemento no v\xE1lido.", 400);
  await db.prepare("DELETE FROM metadata_match WHERE item_key=?").bind(key).run();
  return json({ ok: true });
}

// src/lib/catalog.js
var itemId = (u) => {
  const m = /\/file\/d\/([A-Za-z0-9_-]{10,})/.exec(u);
  const o = /[?&]id=([A-Za-z0-9_-]{10,})/.exec(u);
  return m?.[1] || o?.[1] || "";
};
function validateMovie(x) {
  if (!x || typeof x.title !== "string" || x.title.length < 1 || x.title.length > 150) return null;
  const f = x.fileId || x.file_id || itemId(x.drive || "");
  if (!/^[a-zA-Z0-9_-]{10,150}$/.test(f)) return null;
  const obj = {
    id: "gdrive-" + f,
    title: x.title.trim(),
    genre: String(x.genre || "Otros").slice(0, 50),
    year: String(x.year || "").slice(0, 8),
    description: String(x.description || "").slice(0, 750),
    poster: String(x.poster || "").slice(0, 1e3),
    fileId: f,
    seriesName: String(x.seriesName || x.series_name || "").slice(0, 180),
    path: String(x.path || "").slice(0, 500),
    height: Number(x.height) || 0,
    size: Number(x.size) || 0
  };
  if (obj.poster && !/^https:\/\//i.test(obj.poster)) obj.poster = "";
  return obj;
}
var metadataKey = (m) => m.seriesName ? "tv:" + m.seriesName.toLocaleLowerCase("es").trim() : "movie:" + m.fileId;
var METADATA_KEY = /^(movie:[A-Za-z0-9_-]{10,150}|tv:.{1,180})$/;
var METADATA_MATCH_VERSION = 4;
function staleMetadataReview(row) {
  if (row?.status !== "review") return false;
  try {
    return Number(JSON.parse(row.payload_json || "{}").matchRev || 0) < METADATA_MATCH_VERSION;
  } catch {
    return true;
  }
}
async function metadataTable(db) {
  await db.prepare(
    "CREATE TABLE IF NOT EXISTS metadata_match (item_key TEXT PRIMARY KEY, status TEXT NOT NULL, tmdb_id INTEGER, payload_json TEXT NOT NULL DEFAULT '{}', checked_at INTEGER NOT NULL)"
  ).run();
}
async function metadataRows(db) {
  try {
    return (await db.prepare("SELECT item_key,status,tmdb_id,payload_json,checked_at FROM metadata_match").all()).results || [];
  } catch {
    return [];
  }
}
async function ensureHiddenTable(db) {
  await db.prepare(
    "CREATE TABLE IF NOT EXISTS catalog_hidden (item_key TEXT PRIMARY KEY, created_at INTEGER NOT NULL)"
  ).run();
}
async function hiddenKeys(db) {
  try {
    const r = await db.prepare("SELECT item_key FROM catalog_hidden").all();
    return new Set((r.results || []).map((x) => x.item_key));
  } catch {
    return /* @__PURE__ */ new Set();
  }
}
async function getCatalog(db) {
  const [r, metadata, episodes, hidden] = await Promise.all([
    db.prepare(
      "SELECT id,title,genre,year,description,poster,file_id AS fileId,series_name AS seriesName,path,height,size,updated_at AS addedAt FROM catalog ORDER BY updated_at DESC"
    ).all(),
    metadataRows(db),
    episodeMetadataRows(db),
    hiddenKeys(db)
  ]);
  const episodeMap = new Map(episodes.map((x) => [x.fileId, x]));
  const statuses = new Map(metadata.map((x) => [x.item_key, x]));
  const visible = (r.results || []).filter((m) => !hidden.has(metadataKey(m)));
  return json({
    movies: visible.map((m) => {
      const meta = statuses.get(metadataKey(m));
      let extra = {};
      if (meta) {
        try {
          const payload = JSON.parse(meta.payload_json);
          extra = {
            rating: payload.rating || 0,
            duration: payload.duration || 0,
            backdrop: payload.backdrop || "",
            tmdbId: meta.tmdb_id || null,
            metadataStatus: meta.status,
            ...m.seriesName && payload.title ? { seriesTitle: payload.title } : {}
          };
        } catch {
        }
      }
      return {
        ...m,
        drive: "https://drive.google.com/file/d/" + m.fileId + "/view",
        variants: [],
        added: Number(m.addedAt) * 1e3 || 0,
        connected: true,
        cloud: true,
        ...extra,
        ...episodeMap.get(m.fileId) || {}
      };
    })
  });
}
async function saveCatalog(db, req) {
  const v = await input(req), list = Array.isArray(v) ? v : v.movies;
  if (!Array.isArray(list) || list.length > 2500)
    return fail("Se admite un m\xE1ximo de 1000 pel\xEDculas y episodios.", 400);
  const objs = list.map(validateMovie);
  if (objs.some((x) => !x)) return fail("Hay archivos o enlaces de Drive inv\xE1lidos.", 400);
  const distinct = [], seen = /* @__PURE__ */ new Set();
  for (const m of objs) {
    if (!seen.has(m.id)) {
      seen.add(m.id);
      distinct.push(m);
    }
  }
  if (distinct.length > 1e3) return fail("Se admite un m\xE1ximo de 1000 pel\xEDculas y episodios.", 400);
  if (!distinct.length && v.allowEmpty !== true) return fail("No se puede publicar un cat\xE1logo vac\xEDo.", 400);
  const previous = (await db.prepare(
    "SELECT id,title,genre,year,description,poster,file_id AS fileId,series_name AS seriesName,path,height,size,updated_at AS addedAt FROM catalog"
  ).all()).results || [];
  const existing = new Map(previous.map((m) => [m.id, m]));
  const matches = new Map(
    (await metadataRows(db)).filter((x) => x.status === "auto" || x.status === "manual").map((x) => [x.item_key, x])
  );
  const merged = distinct.map((m) => {
    const match = matches.get(metadataKey(m)), old = existing.get(m.id);
    if (!match) return m;
    let payload = {};
    try {
      payload = JSON.parse(match.payload_json || "{}");
    } catch {
    }
    return {
      ...m,
      title: m.seriesName ? m.title : payload.title || old?.title || m.title,
      genre: payload.genre || old?.genre || m.genre,
      year: payload.year || old?.year || m.year,
      description: payload.description || old?.description || m.description,
      poster: payload.poster || old?.poster || m.poster
    };
  });
  const stmts = [db.prepare("DELETE FROM catalog")];
  for (const m of merged)
    stmts.push(
      db.prepare(
        "INSERT INTO catalog(id,title,genre,year,description,poster,file_id,series_name,path,height,size,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)"
      ).bind(
        m.id,
        m.title,
        m.genre,
        m.year,
        m.description,
        m.poster,
        m.fileId,
        m.seriesName,
        m.path,
        m.height,
        m.size,
        // Conserva la fecha en que se añadió cada título para poder ordenar por «Últimas añadidas».
        Number(existing.get(m.id)?.addedAt) || now()
      )
    );
  await db.batch(stmts);
  return json({ ok: true, count: merged.length });
}

// src/lib/stream.js
async function hmac(env, s) {
  const k = await crypto.subtle.importKey(
    "raw",
    enc.encode(env.STREAM_SIGNING_KEY),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
  return b64url(new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(s))));
}
async function signStream(db, env, id, url, me) {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET || !env.GOOGLE_REFRESH_TOKEN || !env.STREAM_SIGNING_KEY)
    return fail("El administrador a\xFAn no ha configurado la reproducci\xF3n privada.", 503);
  const m = await db.prepare("SELECT file_id AS fileId,series_name AS seriesName FROM catalog WHERE id=?").bind(id).first();
  if (!m || me?.role !== "admin" && (await hiddenKeys(db)).has(metadataKey(m)))
    return fail("Pel\xEDcula no encontrada", 404);
  const expires = now() + 4 * 3600;
  const signature = await hmac(env, `${id}:${expires}`);
  return json({
    url: `${url.origin}/api/media/${encodeURIComponent(id)}?expires=${expires}&signature=${signature}`,
    expiresAt: expires
  });
}
var cachedDriveToken = { accessToken: "", expiresAt: 0, key: "" };
var pendingDriveToken = null;
function resetDriveToken() {
  cachedDriveToken = { accessToken: "", expiresAt: 0, key: "" };
}
async function getDriveAccessToken(env) {
  const cacheKey = env.GOOGLE_CLIENT_ID + ":" + env.GOOGLE_REFRESH_TOKEN.slice(-12);
  if (cachedDriveToken.accessToken && cachedDriveToken.key === cacheKey && cachedDriveToken.expiresAt > now() + 60) {
    return cachedDriveToken.accessToken;
  }
  if (pendingDriveToken) return pendingDriveToken;
  pendingDriveToken = (async () => {
    const body = new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      refresh_token: env.GOOGLE_REFRESH_TOKEN,
      grant_type: "refresh_token"
    });
    const r = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body
    });
    if (!r.ok) throw new HttpError(502, "No se pudo renovar el acceso privado a Google Drive.");
    const t = await r.json();
    if (!t.access_token) throw new HttpError(502, "Google no autoriz\xF3 el acceso.");
    const ttl = Math.max(120, Math.min(3600, Number(t.expires_in) || 3500));
    cachedDriveToken = { accessToken: t.access_token, expiresAt: now() + ttl, key: cacheKey };
    return t.access_token;
  })().finally(() => {
    pendingDriveToken = null;
  });
  return pendingDriveToken;
}
async function driveError(upstream) {
  let reason = "";
  try {
    const body = await upstream.json();
    reason = body?.error?.errors?.[0]?.reason || body?.error?.status || "";
  } catch {
  }
  const quota = /quota|ratelimit|dailylimit/i.test(reason);
  if (upstream.status === 404)
    return fail("El archivo ya no est\xE1 disponible en Google Drive.", 404, { code: "DRIVE_NOT_FOUND" });
  if (quota || upstream.status === 429)
    return fail(
      "Google Drive alcanz\xF3 su l\xEDmite de descargas para este archivo. Int\xE9ntalo de nuevo en unas horas.",
      429,
      { code: "DRIVE_QUOTA" }
    );
  if (upstream.status === 403)
    return fail("Google Drive no permite leer este archivo. Avisa al administrador.", 403, {
      code: "DRIVE_FORBIDDEN"
    });
  return fail(`Google Drive no pudo enviar este archivo (${upstream.status}).`, 502, { code: "DRIVE_ERROR" });
}
async function playMedia(req, env, db, id, url) {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET || !env.GOOGLE_REFRESH_TOKEN || !env.STREAM_SIGNING_KEY)
    return fail("Servidor de reproducci\xF3n no configurado.", 503);
  const exp = Number(url.searchParams.get("expires"));
  const sig = url.searchParams.get("signature") || "";
  if (!Number.isInteger(exp) || exp < now() || exp > now() + 4 * 3600 + 60 || sig.length < 40)
    return fail("Enlace de reproducci\xF3n no v\xE1lido o caducado.", 403);
  const expected = await hmac(env, `${id}:${exp}`);
  if (!timingSafeEqualStr(expected, sig)) return fail("Firma inv\xE1lida.", 403);
  const m = await db.prepare("SELECT file_id FROM catalog WHERE id=?").bind(id).first();
  if (!m) return fail("Pel\xEDcula inexistente.", 404);
  let accessToken;
  try {
    accessToken = await getDriveAccessToken(env);
  } catch (e) {
    console.error("[ALERT] No se pudo obtener el acceso a Google Drive:", e?.message);
    return fail(
      "La reproducci\xF3n no est\xE1 disponible por un problema de acceso con Google Drive. Avisa al administrador.",
      503,
      {
        code: "DRIVE_AUTH"
      }
    );
  }
  const mediaUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(m.file_id)}?alt=media`;
  const range = req.headers.get("Range");
  const fetchUpstream = (tok) => {
    const gh = new Headers({ Authorization: "Bearer " + tok });
    if (range) gh.set("Range", range);
    return fetch(mediaUrl, { headers: gh, method: req.method });
  };
  let upstream = await fetchUpstream(accessToken);
  if (upstream.status === 401) {
    resetDriveToken();
    accessToken = await getDriveAccessToken(env);
    upstream = await fetchUpstream(accessToken);
  }
  if (!upstream.ok && upstream.status !== 206) return driveError(upstream);
  const outgoing = new Headers({
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    Vary: "Origin",
    "Access-Control-Allow-Origin": env.PAGES_ORIGIN,
    "Access-Control-Expose-Headers": "Content-Length, Content-Range, Accept-Ranges, Content-Type, ETag"
  });
  for (const h of ["content-length", "content-range", "content-type", "accept-ranges", "etag"]) {
    const v = upstream.headers.get(h);
    if (v) outgoing.set(h, v);
  }
  outgoing.set("Content-Disposition", "inline");
  return new Response(req.method === "HEAD" ? null : upstream.body, {
    status: upstream.status,
    headers: outgoing
  });
}

// src/lib/ops.js
var BACKUP_PREFIX = "backups/";
var BACKUP_KEEP = 30;
var BACKUP_TABLES = [
  "users",
  "catalog",
  "catalog_hidden",
  "drive_files",
  "metadata_match",
  "episode_metadata",
  "title_suggestions",
  "watch_progress",
  "profiles",
  "profile_progress",
  "profile_favorites",
  "profile_watched",
  "profile_photos"
];
async function ensureAppState(db) {
  await db.prepare(
    "CREATE TABLE IF NOT EXISTS app_state (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL)"
  ).run();
}
async function getState(db, key) {
  await ensureAppState(db);
  const row = await db.prepare("SELECT value,updated_at FROM app_state WHERE key=?").bind(key).first();
  if (!row) return null;
  try {
    return { ...JSON.parse(row.value), updatedAt: row.updated_at };
  } catch {
    return null;
  }
}
async function setState(db, key, value) {
  await ensureAppState(db);
  await db.prepare(
    "INSERT INTO app_state(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at"
  ).bind(key, JSON.stringify(value), now()).run();
}
function driveConfigured(env) {
  return !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.GOOGLE_REFRESH_TOKEN);
}
async function checkDriveHealth(env) {
  if (!driveConfigured(env))
    return { configured: false, ok: false, error: "Google Drive no est\xE1 configurado." };
  try {
    const token = await getDriveAccessToken(env);
    const r = await fetch(
      "https://www.googleapis.com/drive/v3/about?fields=user(emailAddress),storageQuota(limit,usage)",
      {
        headers: { Authorization: "Bearer " + token }
      }
    );
    if (!r.ok) return { configured: true, ok: false, error: `Google Drive respondi\xF3 ${r.status}.` };
    const about = await r.json().catch(() => ({}));
    const q = about.storageQuota || {};
    return { configured: true, ok: true, usage: Number(q.usage) || 0, limit: Number(q.limit) || 0 };
  } catch (e) {
    return {
      configured: true,
      ok: false,
      error: e instanceof HttpError ? e.message : "No se pudo contactar con Google."
    };
  }
}
async function sendAlert(env, text) {
  console.error("[ALERT] " + text);
  if (!env.ALERT_WEBHOOK_URL || !/^https:\/\//.test(env.ALERT_WEBHOOK_URL)) return false;
  try {
    const r = await fetch(env.ALERT_WEBHOOK_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: text, text })
    });
    return r.ok;
  } catch (e) {
    console.error("No se pudo enviar la alerta:", e);
    return false;
  }
}
async function runHealthCheck(db, env) {
  const previous = await getState(db, "drive_health");
  const result = { ...await checkDriveHealth(env), checkedAt: now() };
  await setState(db, "drive_health", result);
  if (result.configured && !result.ok && (!previous || previous.ok !== false)) {
    await sendAlert(
      env,
      `ANTOO: Google Drive dej\xF3 de funcionar. ${result.error} Revisa GOOGLE_REFRESH_TOKEN.`
    );
  } else if (result.ok && previous && previous.ok === false) {
    await sendAlert(env, "ANTOO: Google Drive volvi\xF3 a funcionar.");
  }
  return result;
}
async function healthReport(db, env, refresh = false) {
  const drive = refresh ? await runHealthCheck(db, env) : await getState(db, "drive_health");
  const backup = await getState(db, "last_backup");
  return json({
    drive: drive || { configured: driveConfigured(env), ok: null, error: "A\xFAn sin comprobar." },
    backup: {
      configured: !!env.BACKUPS,
      last: backup,
      okAt: lastGoodBackup(backup)
    },
    alerts: !!env.ALERT_WEBHOOK_URL
  });
}
var backupKey = (time) => `${BACKUP_PREFIX}${time.toISOString().slice(0, 10)}.json`;
var lastGoodBackup = (state) => state?.okAt || (state?.ok ? state.updatedAt : 0);
async function backupDue(db, env, time = /* @__PURE__ */ new Date()) {
  if (!env.BACKUPS || time.getUTCHours() < 7) return false;
  const last = await getState(db, "last_backup");
  return !(last?.ok && last.key === backupKey(time));
}
async function backupDatabase(db, env) {
  if (!env.BACKUPS)
    throw new HttpError(503, "Copias de seguridad sin configurar: falta el bucket R2 BACKUPS.");
  const data = { version: 1, createdAt: now(), tables: {} };
  let rows = 0;
  for (const table of BACKUP_TABLES) {
    try {
      const r = await db.prepare(`SELECT * FROM ${table}`).all();
      data.tables[table] = r.results || [];
      rows += data.tables[table].length;
    } catch {
    }
  }
  const key = backupKey(/* @__PURE__ */ new Date());
  await env.BACKUPS.put(key, JSON.stringify(data), { httpMetadata: { contentType: "application/json" } });
  const listed = await env.BACKUPS.list({ prefix: BACKUP_PREFIX });
  const old = (listed.objects || []).map((o) => o.key).sort().slice(0, -BACKUP_KEEP);
  if (old.length) await env.BACKUPS.delete(old);
  const info = { key, rows, tables: Object.keys(data.tables).length, ok: true, okAt: now() };
  await setState(db, "last_backup", info);
  return info;
}
async function runBackup(db, env) {
  const previous = await getState(db, "last_backup");
  try {
    return await backupDatabase(db, env);
  } catch (e) {
    const message = e instanceof HttpError ? e.message : "Error inesperado al crear la copia.";
    await setState(db, "last_backup", {
      ok: false,
      error: message,
      key: previous?.key || "",
      okAt: lastGoodBackup(previous)
    });
    if (previous?.ok !== false) await sendAlert(env, "ANTOO: fall\xF3 la copia de seguridad diaria. " + message);
    throw e;
  }
}
async function backupEndpoint(db, env) {
  try {
    return json(await runBackup(db, env));
  } catch (e) {
    if (e instanceof HttpError) return fail(e.message, e.status);
    throw e;
  }
}

// src/lib/suggestions.js
async function ensureSuggestionTable(db) {
  await db.prepare(
    "CREATE TABLE IF NOT EXISTS title_suggestions (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, title TEXT NOT NULL, media_type TEXT NOT NULL CHECK(media_type IN ('movie','tv')), year TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','added','declined')), created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)"
  ).run();
  await db.prepare(
    "CREATE INDEX IF NOT EXISTS idx_title_suggestions_status_created ON title_suggestions(status,created_at DESC)"
  ).run();
  await db.prepare(
    "CREATE INDEX IF NOT EXISTS idx_title_suggestions_user_created ON title_suggestions(user_id,created_at DESC)"
  ).run();
}
async function submitSuggestion(db, req, me) {
  const v = await input(req), title = String(v.title || "").trim(), type = String(v.type || ""), year = String(v.year || "").trim(), note = String(v.note || "").trim();
  if (title.length < 2 || title.length > 120)
    return fail("El t\xEDtulo debe tener entre 2 y 120 caracteres.", 400);
  if (!["movie", "tv"].includes(type)) return fail("Selecciona pel\xEDcula o serie.", 400);
  if (year && !/^\d{4}$/.test(year)) return fail("El a\xF1o debe tener cuatro d\xEDgitos.", 400);
  if (note.length > 500) return fail("La nota puede tener m\xE1ximo 500 caracteres.", 400);
  const recent = await db.prepare("SELECT COUNT(*) AS total FROM title_suggestions WHERE user_id=? AND created_at>?").bind(me.id, now() - DAY).first();
  if (Number(recent?.total || 0) >= 10) return fail("Puedes enviar hasta 10 sugerencias cada 24 horas.", 429);
  const result = await db.prepare(
    "INSERT INTO title_suggestions(user_id,title,media_type,year,note,status,created_at,updated_at) VALUES(?,?,?,?,?,'pending',?,?)"
  ).bind(me.id, title, type, year, note, now(), now()).run();
  return json({ ok: true, id: result.meta?.last_row_id || null }, 201);
}
async function ownSuggestions(db, me) {
  const rows = await db.prepare(
    "SELECT id,title,media_type AS type,year,note,status,created_at AS createdAt FROM title_suggestions WHERE user_id=? ORDER BY created_at DESC LIMIT 50"
  ).bind(me.id).all();
  return json({ suggestions: rows.results || [] });
}
async function listSuggestions(db) {
  const rows = await db.prepare(
    "SELECT s.id,s.title,s.media_type AS type,s.year,s.note,s.status,s.created_at AS createdAt,u.username FROM title_suggestions s JOIN users u ON u.id=s.user_id ORDER BY CASE s.status WHEN 'pending' THEN 0 WHEN 'added' THEN 1 ELSE 2 END,s.created_at DESC LIMIT 500"
  ).all();
  return json({ suggestions: rows.results || [] });
}
async function updateSuggestion(db, req, id) {
  const v = await input(req), status = String(v.status || "");
  if (!Number.isInteger(id) || id < 1 || !["pending", "added", "declined"].includes(status))
    return fail("Estado de sugerencia inv\xE1lido.", 400);
  const result = await db.prepare("UPDATE title_suggestions SET status=?,updated_at=? WHERE id=?").bind(status, now(), id).run();
  if (!result.meta?.changes) return fail("La sugerencia no existe.", 404);
  return json({ ok: true });
}

// src/lib/profiles.js
var MAX_PROFILES = 5;
var MAX_FAVORITES = 1e3;
var AVATARS = [
  "a1",
  "a2",
  "a3",
  "a4",
  "a5",
  "a6",
  "a7",
  "a8",
  "a9",
  "a10",
  "a11",
  "a12",
  "user",
  "photo"
];
var MAX_PHOTO_CHARS = 16e4;
var PHOTO_RE = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
var FILE_KEY = /^[A-Za-z0-9_-]{10,150}$/;
var SERIES_KEY = /^tv:.{1,180}$/s;
async function ensureProfileTables(db) {
  await db.batch([
    db.prepare(
      "CREATE TABLE IF NOT EXISTS profiles (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, name TEXT NOT NULL, avatar TEXT NOT NULL DEFAULT 'a1', created_at INTEGER NOT NULL)"
    ),
    db.prepare("CREATE INDEX IF NOT EXISTS idx_profiles_user ON profiles(user_id,id)"),
    db.prepare(
      "CREATE TABLE IF NOT EXISTS profile_progress (profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE, media_id TEXT NOT NULL, position REAL NOT NULL DEFAULT 0, duration REAL NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL, PRIMARY KEY(profile_id,media_id))"
    ),
    db.prepare(
      "CREATE INDEX IF NOT EXISTS idx_profile_progress_updated ON profile_progress(profile_id,updated_at DESC)"
    ),
    db.prepare(
      "CREATE TABLE IF NOT EXISTS profile_favorites (profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE, item_key TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY(profile_id,item_key))"
    ),
    db.prepare(
      "CREATE TABLE IF NOT EXISTS profile_photos (profile_id INTEGER PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE, photo TEXT NOT NULL, updated_at INTEGER NOT NULL)"
    ),
    db.prepare(
      "CREATE TABLE IF NOT EXISTS profile_watched (profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE, media_id TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY(profile_id,media_id))"
    )
  ]);
}
var cleanName = (v) => typeof v === "string" ? v.normalize("NFC").replace(/[\u0000-\u001f\u007f<>]/g, "").replace(/\s+/g, " ").trim() : "";
var publicProfile = (p) => {
  const out = { id: Number(p.id), name: p.name, avatar: p.avatar };
  if (p.photo) out.photo = p.photo;
  return out;
};
var sameName = (a, b) => a.toLocaleLowerCase("es") === b.toLocaleLowerCase("es");
async function listProfiles(db, me) {
  await ensureProfileTables(db);
  const select = () => db.prepare(
    "SELECT p.id,p.name,p.avatar,f.photo AS photo FROM profiles p LEFT JOIN profile_photos f ON f.profile_id=p.id WHERE p.user_id=? ORDER BY p.id"
  ).bind(me.id).all().then((r) => r.results || []);
  let rows = await select();
  if (!rows.length) {
    const r = await db.prepare("INSERT INTO profiles(user_id,name,avatar,created_at) VALUES(?,?,'user',?)").bind(me.id, cleanName(me.username).slice(0, 24) || "Perfil", now()).run();
    try {
      await db.prepare(
        "INSERT OR IGNORE INTO profile_progress(profile_id,media_id,position,duration,updated_at) SELECT ?,media_id,position,duration,updated_at FROM watch_progress WHERE user_id=?"
      ).bind(r.meta.last_row_id, me.id).run();
    } catch {
    }
    rows = await select();
  }
  return rows;
}
async function resolveProfile(db, request, me) {
  const rows = await listProfiles(db, me);
  const wanted = Number(request.headers.get("X-Profile"));
  return rows.find((p) => Number(p.id) === wanted) || rows[0];
}
async function profilesIndex(db, me) {
  const rows = await listProfiles(db, me);
  return json({ profiles: rows.map(publicProfile), max: MAX_PROFILES, avatars: AVATARS });
}
async function createProfile(db, request, me) {
  const rows = await listProfiles(db, me);
  if (rows.length >= MAX_PROFILES)
    return fail("Cada cuenta admite hasta " + MAX_PROFILES + " perfiles.", 400);
  const v = await input(request);
  const name = cleanName(v.name).slice(0, 24);
  if (name.length < 1) return fail("Escribe un nombre para el perfil.", 400);
  if (rows.some((p) => sameName(p.name, name))) return fail("Ya tienes un perfil con ese nombre.", 409);
  const avatar = AVATARS.includes(v.avatar) && v.avatar !== "user" && v.avatar !== "photo" ? v.avatar : "a" + (1 + rows.length % 12);
  const r = await db.prepare("INSERT INTO profiles(user_id,name,avatar,created_at) VALUES(?,?,?,?)").bind(me.id, name, avatar, now()).run();
  return json({ profile: { id: r.meta.last_row_id, name, avatar } }, 201);
}
async function updateProfile(db, request, me, id) {
  const rows = await listProfiles(db, me);
  const p = rows.find((x) => Number(x.id) === id);
  if (!p) return fail("Perfil inexistente.", 404);
  const v = await input(request);
  let name = p.name, avatar = p.avatar;
  if (v.name !== void 0) {
    name = cleanName(v.name).slice(0, 24);
    if (name.length < 1) return fail("Escribe un nombre para el perfil.", 400);
    if (rows.some((x) => Number(x.id) !== id && sameName(x.name, name)))
      return fail("Ya tienes un perfil con ese nombre.", 409);
  }
  if (v.avatar !== void 0) {
    if (!AVATARS.includes(v.avatar)) return fail("Avatar inv\xE1lido.", 400);
    if (v.avatar === "photo" && !p.photo) return fail("Sube primero una foto para este perfil.", 400);
    avatar = v.avatar;
  }
  await db.prepare("UPDATE profiles SET name=?,avatar=? WHERE id=? AND user_id=?").bind(name, avatar, id, me.id).run();
  return json({ profile: publicProfile({ id, name, avatar, photo: p.photo }) });
}
async function setProfilePhoto(db, request, me, id) {
  const rows = await listProfiles(db, me);
  if (!rows.some((x) => Number(x.id) === id)) return fail("Perfil inexistente.", 404);
  const v = await input(request);
  const photo = typeof v.photo === "string" ? v.photo.trim() : "";
  if (!photo || photo.length > MAX_PHOTO_CHARS || !PHOTO_RE.test(photo))
    return fail("La foto debe ser una imagen JPG, PNG o WebP de hasta 120 KB.", 400);
  await db.batch([
    db.prepare(
      "INSERT INTO profile_photos(profile_id,photo,updated_at) VALUES(?,?,?) ON CONFLICT(profile_id) DO UPDATE SET photo=excluded.photo,updated_at=excluded.updated_at"
    ).bind(id, photo, now()),
    db.prepare("UPDATE profiles SET avatar='photo' WHERE id=? AND user_id=?").bind(id, me.id)
  ]);
  return json({ profile: publicProfile({ ...rows.find((x) => Number(x.id) === id), avatar: "photo", photo }) });
}
async function deleteProfilePhoto(db, me, id) {
  const rows = await listProfiles(db, me);
  const p = rows.find((x) => Number(x.id) === id);
  if (!p) return fail("Perfil inexistente.", 404);
  const avatar = p.avatar === "photo" ? "a" + (1 + id % 12) : p.avatar;
  await db.batch([
    db.prepare("DELETE FROM profile_photos WHERE profile_id=?").bind(id),
    db.prepare("UPDATE profiles SET avatar=? WHERE id=? AND user_id=?").bind(avatar, id, me.id)
  ]);
  return json({ profile: publicProfile({ ...p, avatar, photo: "" }) });
}
async function deleteProfile(db, me, id) {
  const rows = await listProfiles(db, me);
  if (rows.length < 2) return fail("La cuenta necesita al menos un perfil.", 400);
  if (!rows.some((x) => Number(x.id) === id)) return fail("Perfil inexistente.", 404);
  await db.batch([
    db.prepare("DELETE FROM profile_progress WHERE profile_id=?").bind(id),
    db.prepare("DELETE FROM profile_favorites WHERE profile_id=?").bind(id),
    db.prepare("DELETE FROM profile_watched WHERE profile_id=?").bind(id),
    db.prepare("DELETE FROM profile_photos WHERE profile_id=?").bind(id),
    db.prepare("DELETE FROM profiles WHERE id=? AND user_id=?").bind(id, me.id)
  ]);
  return json({ ok: true });
}
async function purgeUserProfiles(db, userId) {
  await ensureProfileTables(db);
  const ids = "SELECT id FROM profiles WHERE user_id=?";
  await db.batch([
    db.prepare("DELETE FROM profile_progress WHERE profile_id IN (" + ids + ")").bind(userId),
    db.prepare("DELETE FROM profile_favorites WHERE profile_id IN (" + ids + ")").bind(userId),
    db.prepare("DELETE FROM profile_watched WHERE profile_id IN (" + ids + ")").bind(userId),
    db.prepare("DELETE FROM profile_photos WHERE profile_id IN (" + ids + ")").bind(userId),
    db.prepare("DELETE FROM profiles WHERE user_id=?").bind(userId)
  ]);
}
async function profileData(db, request, me) {
  const p = await resolveProfile(db, request, me);
  const [fav, watched] = await Promise.all([
    db.prepare("SELECT item_key FROM profile_favorites WHERE profile_id=? ORDER BY created_at DESC").bind(p.id).all(),
    db.prepare(
      "SELECT c.file_id AS fileId FROM profile_watched w JOIN catalog c ON c.id=w.media_id WHERE w.profile_id=?"
    ).bind(p.id).all()
  ]);
  return json({
    profile: publicProfile(p),
    favorites: (fav.results || []).map((x) => x.item_key),
    watched: (watched.results || []).map((x) => x.fileId)
  });
}
async function setFavorites(db, request, me) {
  const p = await resolveProfile(db, request, me);
  const v = await input(request);
  const keys = [...new Set(Array.isArray(v.keys) ? v.keys : [])].slice(0, 300);
  if (!keys.length || !keys.every((k) => typeof k === "string" && (FILE_KEY.test(k) || SERIES_KEY.test(k))))
    return fail("Lista de favoritos inv\xE1lida.", 400);
  if (v.value === false) {
    await db.batch(
      keys.map(
        (k) => db.prepare("DELETE FROM profile_favorites WHERE profile_id=? AND item_key=?").bind(p.id, k)
      )
    );
    return json({ ok: true });
  }
  const { n } = await db.prepare("SELECT COUNT(*) AS n FROM profile_favorites WHERE profile_id=?").bind(p.id).first();
  if (Number(n) + keys.length > MAX_FAVORITES) return fail("Tu lista est\xE1 llena.", 400);
  const t = now();
  await db.batch(
    keys.map(
      (k) => db.prepare("INSERT OR IGNORE INTO profile_favorites(profile_id,item_key,created_at) VALUES(?,?,?)").bind(p.id, k, t)
    )
  );
  return json({ ok: true });
}
async function setWatched(db, request, me) {
  const p = await resolveProfile(db, request, me);
  const v = await input(request);
  const ids = [...new Set(Array.isArray(v.fileIds) ? v.fileIds : [])].slice(0, 300);
  if (!ids.length || !ids.every((k) => typeof k === "string" && FILE_KEY.test(k)))
    return fail("Lista de t\xEDtulos inv\xE1lida.", 400);
  const media = ids.map((k) => "gdrive-" + k);
  if (v.value === false) {
    await db.batch(
      media.map(
        (m) => db.prepare("DELETE FROM profile_watched WHERE profile_id=? AND media_id=?").bind(p.id, m)
      )
    );
    return json({ ok: true });
  }
  const t = now();
  await db.batch([
    ...media.map(
      (m) => db.prepare("INSERT OR IGNORE INTO profile_watched(profile_id,media_id,created_at) VALUES(?,?,?)").bind(p.id, m, t)
    ),
    // Un título marcado como visto deja de aparecer en «Continuar viendo».
    ...media.map(
      (m) => db.prepare("DELETE FROM profile_progress WHERE profile_id=? AND media_id=?").bind(p.id, m)
    )
  ]);
  return json({ ok: true });
}

// src/lib/watch.js
async function ensureWatchTables(db) {
  await db.batch([
    db.prepare(
      "CREATE TABLE IF NOT EXISTS watch_progress (user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, media_id TEXT NOT NULL, position REAL NOT NULL DEFAULT 0, duration REAL NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL, PRIMARY KEY(user_id,media_id))"
    ),
    db.prepare(
      "CREATE TABLE IF NOT EXISTS watch_events (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, media_id TEXT NOT NULL, event_type TEXT NOT NULL CHECK(event_type IN ('play','complete','error')), error_code TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL)"
    ),
    db.prepare(
      "CREATE INDEX IF NOT EXISTS idx_watch_progress_updated ON watch_progress(user_id,updated_at DESC)"
    ),
    db.prepare("CREATE INDEX IF NOT EXISTS idx_watch_events_created ON watch_events(created_at DESC)"),
    db.prepare("CREATE INDEX IF NOT EXISTS idx_watch_events_user ON watch_events(user_id,created_at DESC)")
  ]);
}
var validMediaId = (s) => typeof s === "string" && /^gdrive-[A-Za-z0-9_-]{10,150}$/.test(s);
async function watchProgress(db, req, me) {
  const profile = await resolveProfile(db, req, me);
  if (req.method === "GET") {
    const rows = await db.prepare(
      "SELECT c.file_id AS fileId,p.position,p.duration,p.updated_at AS updated FROM profile_progress p JOIN catalog c ON c.id=p.media_id WHERE p.profile_id=? ORDER BY p.updated_at DESC LIMIT 100"
    ).bind(profile.id).all();
    return json({ progress: (rows.results || []).map((x) => ({ ...x, updated: Number(x.updated) * 1e3 })) });
  }
  const v = await input(req), mediaId = v.mediaId, position = Number(v.position), duration = Number(v.duration);
  if (v.remove === true) {
    if (!validMediaId(mediaId)) return fail("Progreso de reproducci\xF3n inv\xE1lido.", 400);
    await db.prepare("DELETE FROM profile_progress WHERE profile_id=? AND media_id=?").bind(profile.id, mediaId).run();
    return json({ ok: true, removed: true });
  }
  if (!validMediaId(mediaId) || !Number.isFinite(position) || position < 0 || position > 172800 || !Number.isFinite(duration) || duration < 0 || duration > 172800)
    return fail("Progreso de reproducci\xF3n inv\xE1lido.", 400);
  const exists = await db.prepare("SELECT id FROM catalog WHERE id=?").bind(mediaId).first();
  if (!exists) return fail("Pel\xEDcula inexistente.", 404);
  if (v.completed === true || duration > 0 && position / duration >= 0.96) {
    await db.batch([
      db.prepare("DELETE FROM profile_progress WHERE profile_id=? AND media_id=?").bind(profile.id, mediaId),
      db.prepare("INSERT OR IGNORE INTO profile_watched(profile_id,media_id,created_at) VALUES(?,?,?)").bind(profile.id, mediaId, now())
    ]);
    return json({ ok: true, completed: true });
  }
  if (position < 1) return json({ ok: true });
  await db.prepare(
    "INSERT INTO profile_progress(profile_id,media_id,position,duration,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(profile_id,media_id) DO UPDATE SET position=excluded.position,duration=excluded.duration,updated_at=excluded.updated_at"
  ).bind(profile.id, mediaId, Math.round(position), Math.round(duration), now()).run();
  await db.prepare("DELETE FROM profile_watched WHERE profile_id=? AND media_id=?").bind(profile.id, mediaId).run();
  return json({ ok: true });
}
async function recordWatchEvent(db, req, me) {
  const v = await input(req), mediaId = v.mediaId, type = v.type;
  if (!validMediaId(mediaId) || !["play", "complete", "error"].includes(type))
    return fail("Evento de reproducci\xF3n inv\xE1lido.", 400);
  const exists = await db.prepare("SELECT id FROM catalog WHERE id=?").bind(mediaId).first();
  if (!exists) return fail("Pel\xEDcula inexistente.", 404);
  const allowedErrors = ["PLAYBACK_START", "MEDIA_DECODE", "MEDIA_FORMAT", "NETWORK", "PLAYER_ERROR"];
  const errorCode = type === "error" ? allowedErrors.includes(v.errorCode) ? v.errorCode : "PLAYER_ERROR" : "";
  const throttle = type === "play" ? 600 : type === "error" ? 60 : 0;
  if (throttle) {
    const prev = await db.prepare(
      "SELECT created_at FROM watch_events WHERE user_id=? AND media_id=? AND event_type=? AND error_code=? ORDER BY created_at DESC LIMIT 1"
    ).bind(me.id, mediaId, type, errorCode).first();
    if (prev && now() - prev.created_at < throttle) return json({ ok: true, duplicate: true });
  }
  await db.prepare("INSERT INTO watch_events(user_id,media_id,event_type,error_code,created_at) VALUES(?,?,?,?,?)").bind(me.id, mediaId, type, errorCode, now()).run();
  return json({ ok: true });
}
async function titleReader(db) {
  const series = /* @__PURE__ */ new Map();
  for (const row of await metadataRows(db)) {
    if (!row.item_key.startsWith("tv:") || !["auto", "manual"].includes(row.status)) continue;
    try {
      const title = JSON.parse(row.payload_json || "{}").title;
      if (title) series.set(row.item_key, title);
    } catch {
    }
  }
  return ({ title, seriesName, path }, { episode = false } = {}) => {
    if (!seriesName) return title;
    const name = series.get(metadataKey({ seriesName })) || seriesName, number = episode && episodeNumbers({ title, path });
    return number ? `${name} \xB7 T${number.season} E${number.episode}` : name;
  };
}
async function adminActivity(db, req) {
  const days = Math.max(1, Math.min(90, Number(new URL(req.url).searchParams.get("days")) || 30)), since = now() - days * DAY;
  await db.prepare("DELETE FROM watch_events WHERE created_at<?").bind(now() - 90 * DAY).run();
  const [summary, recentErrors, topTitles, topUsers, nameOf] = await Promise.all([
    db.prepare(
      "SELECT event_type,COUNT(*) AS total,COUNT(DISTINCT user_id) AS users FROM watch_events WHERE created_at>=? GROUP BY event_type"
    ).bind(since).all(),
    db.prepare(
      "SELECT e.created_at AS createdAt,u.username,c.title,c.series_name AS seriesName,c.path,e.error_code AS errorCode FROM watch_events e JOIN users u ON u.id=e.user_id JOIN catalog c ON c.id=e.media_id WHERE e.event_type='error' AND e.created_at>=? ORDER BY e.created_at DESC LIMIT 30"
    ).bind(since).all(),
    db.prepare(
      "SELECT c.title,c.series_name AS seriesName,c.poster,COUNT(*) AS plays,COUNT(DISTINCT e.user_id) AS viewers FROM watch_events e JOIN catalog c ON c.id=e.media_id WHERE e.event_type='play' AND e.created_at>=? GROUP BY CASE WHEN c.series_name!='' THEN 'tv:'||LOWER(TRIM(c.series_name)) ELSE c.id END ORDER BY plays DESC LIMIT 10"
    ).bind(since).all(),
    db.prepare(
      "SELECT u.username,COUNT(*) AS plays FROM watch_events e JOIN users u ON u.id=e.user_id WHERE e.event_type='play' AND e.created_at>=? GROUP BY u.id ORDER BY plays DESC LIMIT 10"
    ).bind(since).all(),
    titleReader(db)
  ]);
  return json({
    days,
    summary: summary.results || [],
    recentErrors: (recentErrors.results || []).map(({ createdAt, username, errorCode, ...row }) => ({
      createdAt,
      username,
      errorCode,
      title: nameOf(row, { episode: true })
    })),
    topTitles: (topTitles.results || []).map(({ poster, plays, viewers, ...row }) => ({
      title: nameOf(row),
      type: row.seriesName ? "tv" : "movie",
      poster,
      plays,
      viewers
    })),
    topUsers: topUsers.results || []
  });
}

// src/lib/users.js
async function isImageUrl(url) {
  try {
    const res = await fetch(url, {
      method: "GET",
      redirect: "follow",
      headers: { Range: "bytes=0-0", Accept: "image/*" },
      signal: AbortSignal.timeout(6e3)
    });
    const type = String(res.headers.get("content-type") || "").toLowerCase();
    res.body?.cancel?.().catch(() => {
    });
    return res.ok && /^image\/(jpeg|png|webp|gif|avif)/.test(type);
  } catch {
    return false;
  }
}
async function users(db) {
  await Promise.all([ensureUserAvatarColumn(db), ensureProfileTables(db), ensureWatchTables(db)]);
  const r = await db.prepare(
    `SELECT u.id,u.username,u.role,u.disabled,u.avatar_url AS avatarUrl,u.created_at,
        (SELECT COUNT(*) FROM profiles p WHERE p.user_id=u.id) AS profiles,
        MAX(
          COALESCE((SELECT MAX(g.updated_at) FROM profile_progress g JOIN profiles p ON p.id=g.profile_id WHERE p.user_id=u.id),0),
          COALESCE((SELECT MAX(e.created_at) FROM watch_events e WHERE e.user_id=u.id),0)
        ) AS lastPlay
      FROM users u ORDER BY u.id`
  ).all();
  return json({ users: r.results || [] });
}
async function createUser(db, req) {
  const v = await input(req);
  if (!userValid(v.username) || !passValid(v.password))
    return fail("Usuario inv\xE1lido o contrase\xF1a de menos de 8 caracteres.", 400);
  const p = await createPassword(v.password);
  try {
    const r = await db.prepare("INSERT INTO users(username,password_hash,salt,role,created_at) VALUES(?,?,?,'viewer',?)").bind(v.username, p.hash, p.salt, now()).run();
    return json({ id: r.meta.last_row_id, username: v.username }, 201);
  } catch {
    return fail("El usuario ya existe o no se pudo crear.", 409);
  }
}
async function deleteUser(db, me, id) {
  await ensureUserAvatarColumn(db);
  const u = await db.prepare("SELECT id,username,role FROM users WHERE id=?").bind(id).first();
  if (!u) return fail("Usuario inexistente.", 404);
  if (u.role === "admin") return fail("No se puede eliminar al administrador.", 403);
  if (Number(u.id) === Number(me.id)) return fail("No puedes eliminar tu propia cuenta.", 403);
  await ensureSuggestionTable(db);
  await ensureWatchTables(db);
  await purgeUserProfiles(db, id);
  await db.batch([
    db.prepare("DELETE FROM sessions WHERE user_id=?").bind(id),
    db.prepare("DELETE FROM watch_progress WHERE user_id=?").bind(id),
    db.prepare("DELETE FROM watch_events WHERE user_id=?").bind(id),
    db.prepare("DELETE FROM title_suggestions WHERE user_id=?").bind(id),
    db.prepare("DELETE FROM users WHERE id=?").bind(id)
  ]);
  return json({ ok: true, deleted: u.username });
}
async function updateUser(db, req, me, id) {
  await ensureUserAvatarColumn(db);
  const v = await input(req);
  const u = await db.prepare("SELECT * FROM users WHERE id=?").bind(id).first();
  if (!u) return fail("Usuario inexistente.", 404);
  if (u.role === "admin" && v.disabled === true) return fail("No se puede desactivar el administrador.", 403);
  if (typeof v.disabled === "boolean") {
    await db.prepare("UPDATE users SET disabled=? WHERE id=?").bind(v.disabled ? 1 : 0, id).run();
    if (v.disabled) await db.prepare("DELETE FROM sessions WHERE user_id=?").bind(id).run();
  }
  if (v.avatarUrl !== void 0) {
    if (typeof v.avatarUrl !== "string" || v.avatarUrl.length > 1e3)
      return fail("La imagen debe ser una URL HTTPS v\xE1lida.", 400);
    const avatarUrl = v.avatarUrl.trim();
    if (avatarUrl) {
      let parsed;
      try {
        parsed = new URL(avatarUrl);
      } catch {
        return fail("La imagen debe ser una URL HTTPS v\xE1lida.", 400);
      }
      if (parsed.protocol !== "https:" || !parsed.hostname || parsed.username || parsed.password)
        return fail("La imagen debe ser una URL HTTPS v\xE1lida.", 400);
      if (!await isImageUrl(avatarUrl))
        return fail(
          "Ese enlace no es una imagen: los perfiles de Instagram o Facebook son p\xE1ginas web. Tambi\xE9n se puede subir una foto al editar el perfil.",
          400
        );
    }
    await db.prepare("UPDATE users SET avatar_url=? WHERE id=?").bind(avatarUrl, id).run();
  }
  if (v.password !== void 0) {
    if (!passValid(v.password)) return fail("La contrase\xF1a debe tener entre 8 y 128 caracteres.", 400);
    const p = await createPassword(v.password);
    await db.prepare("UPDATE users SET password_hash=?,salt=? WHERE id=?").bind(p.hash, p.salt, id).run();
    await db.prepare("DELETE FROM sessions WHERE user_id=?").bind(id).run();
  }
  return json({ ok: true });
}

// src/lib/drive.js
var API = "https://www.googleapis.com/drive/v3/";
var FOLDER = "application/vnd.google-apps.folder";
var SHORTCUT = "application/vnd.google-apps.shortcut";
var VIDEO_NAME = /\.(mkv|mp4|webm|avi|mov|m4v|ts)$/i;
var FILE_ID = /^[A-Za-z0-9_-]{10,150}$/;
var LIST_FIELDS = "nextPageToken,files(id,name,mimeType,size,parents,createdTime,videoMediaMetadata(width,height),shortcutDetails(targetId,targetMimeType))";
var MAX_REQUESTS = 44;
var FOLDERS_PER_QUERY = 40;
var MAX_DEPTH = 12;
var LARGE_FILE = 100 * 1024 * 1024;
var driveRetry = { delays: [400, 1200] };
var wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
var errorReason = async (response) => {
  const body = await response.json().catch(() => null);
  return body?.error?.errors?.[0]?.reason || body?.error?.status || "";
};
function driveSession(env) {
  let used = 0;
  async function get(endpoint, params = {}) {
    const url = new URL(API + endpoint);
    url.searchParams.set("supportsAllDrives", "true");
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
    let renewed = false;
    for (let attempt = 0; ; ) {
      if (used >= MAX_REQUESTS)
        throw new HttpError(
          502,
          "La carpeta de Google Drive tiene demasiadas subcarpetas para leerla de una vez."
        );
      used++;
      const token = await getDriveAccessToken(env);
      let response = null;
      try {
        response = await fetch(url.toString(), {
          headers: { Authorization: "Bearer " + token },
          signal: AbortSignal.timeout(15e3)
        });
      } catch {
      }
      if (response?.ok) return response.json();
      if (response?.status === 404) return null;
      if (response?.status === 401 && !renewed) {
        renewed = true;
        resetDriveToken();
        continue;
      }
      const reason = response ? await errorReason(response) : "";
      const temporary = !response || response.status === 429 || response.status >= 500 || /ratelimit|backenderror/i.test(reason);
      if (temporary && attempt < driveRetry.delays.length) {
        await wait(driveRetry.delays[attempt++]);
        continue;
      }
      if (!response)
        throw new HttpError(502, "No se pudo conectar con Google Drive. Int\xE9ntalo otra vez en un momento.");
      if (temporary)
        throw new HttpError(
          502,
          "Google Drive est\xE1 saturado ahora mismo. Int\xE9ntalo otra vez en unos minutos."
        );
      throw new HttpError(
        502,
        response.status === 401 || response.status === 403 ? "Google Drive no deja leer la carpeta: hay que renovar el acceso del servidor." : `Google Drive respondi\xF3 con un error (${response.status}).`
      );
    }
  }
  return { get, left: () => MAX_REQUESTS - used };
}
function folderIdFrom(text) {
  const raw = String(text || "").trim();
  const id = /\/folders\/([A-Za-z0-9_-]{10,150})/.exec(raw)?.[1] || /[?&]id=([A-Za-z0-9_-]{10,150})/.exec(raw)?.[1] || raw;
  return FILE_ID.test(id) ? id : "";
}
async function readFolder(drive, id) {
  const folder = await drive.get("files/" + id, { fields: "id,name,mimeType,trashed,parents" });
  return folder && folder.mimeType === FOLDER && !folder.trashed ? folder : null;
}
function cleanTitle(name) {
  const base = name.replace(VIDEO_NAME, "");
  const clean = base.replace(/[._]/g, " ").replace(/\b(?:2160p|1080p|720p|480p|web[- ]?dl|bdrip|bluray|full hd)\b/gi, "").replace(/\s+/g, " ").trim();
  return (clean || base.trim() || "Sin t\xEDtulo").slice(0, 150).trim();
}
function seriesFrom(path) {
  const at = path.findIndex((part) => /^series?$/i.test(part.trim()));
  return at < 0 ? "" : (path[at + 1] || "Series").trim().slice(0, 180);
}
async function listChildren(drive, folders) {
  const byId = new Map(folders.map((folder) => [folder.id, folder]));
  const query = {
    q: `trashed=false and (${folders.map((folder) => `'${folder.id}' in parents`).join(" or ")})`,
    fields: LIST_FIELDS,
    pageSize: "1000",
    includeItemsFromAllDrives: "true"
  };
  const found = [];
  let complete = true, pageToken = "";
  do {
    const page = await drive.get("files", pageToken ? { ...query, pageToken } : query);
    if (!page) {
      complete = false;
      break;
    }
    for (const file of page.files || []) {
      const folder = folders.length === 1 ? folders[0] : byId.get((file.parents || []).find((id) => byId.has(id)));
      if (folder) found.push({ folder, file });
      else complete = false;
    }
    pageToken = page.nextPageToken || "";
  } while (pageToken);
  if (folders.length === 1) return { found, missing: complete ? [] : folders };
  if (complete && found.length) return { found, missing: [] };
  const each = { found: [], missing: [] };
  for (const folder of folders) {
    const one = await listChildren(drive, [folder]);
    each.found.push(...one.found);
    each.missing.push(...one.missing);
  }
  return each;
}
async function scanFolder(drive, rootId) {
  const videos = /* @__PURE__ */ new Map(), folders = /* @__PURE__ */ new Set([rootId]), skipped = [];
  let level = [{ id: rootId, path: [] }];
  for (let depth = 0; level.length && depth < MAX_DEPTH; depth++) {
    const next = [];
    for (let i = 0; i < level.length; i += FOLDERS_PER_QUERY) {
      const { found, missing } = await listChildren(drive, level.slice(i, i + FOLDERS_PER_QUERY));
      for (const folder of missing) {
        if (folder.id === rootId)
          throw new HttpError(
            409,
            "No encuentro tu carpeta de Google Drive. Elige otra vez la carpeta de las pel\xEDculas."
          );
        skipped.push({ name: folder.path.at(-1), reason: "No tengo acceso a esta carpeta" });
      }
      for (const { folder, file } of found) {
        const link = file.mimeType === SHORTCUT ? file.shortcutDetails || {} : null;
        const id = link ? link.targetId : file.id, type = String((link ? link.targetMimeType : file.mimeType) || "");
        if (!FILE_ID.test(id || "")) continue;
        if (type === FOLDER) {
          if (folders.has(id)) continue;
          folders.add(id);
          next.push({ id, path: [...folder.path, file.name] });
        } else if (type.startsWith("video/") || VIDEO_NAME.test(file.name)) {
          if (videos.has(id)) continue;
          videos.set(id, {
            id: "gdrive-" + id,
            fileId: id,
            name: file.name,
            title: cleanTitle(file.name),
            seriesName: seriesFrom(folder.path),
            path: folder.path.join(" / ").slice(0, 500),
            height: Number(file.videoMediaMetadata?.height) || 0,
            size: Number(file.size) || 0,
            createdTime: String(file.createdTime || "")
          });
        } else if (Number(file.size) > LARGE_FILE)
          skipped.push({ name: file.name, reason: "No es un v\xEDdeo" });
      }
    }
    level = next;
  }
  return { videos: [...videos.values()], folders, skipped };
}
async function findRoot(drive, row) {
  const parts = String(row.path || "").split(" / ").filter(Boolean);
  let current = await drive.get("files/" + row.fileId, { fields: "id,parents" });
  for (const name of parts.reverse()) {
    const parent = current?.parents?.[0];
    if (!parent) return null;
    current = await readFolder(drive, parent);
    if (!current || current.name !== name) return null;
  }
  const root = current?.parents?.[0];
  return root ? readFolder(drive, root) : null;
}

// src/lib/library.js
var SETTINGS = "library";
var LAST = "library_last";
var HISTORY = "library_history";
var LOCK = "library_lock";
var LOCK_SECONDS = 120;
var HISTORY_KEEP = 12;
var CHECK_MISSING = 25;
var CHECK_AT_ONCE = 5;
var ROWS_PER_STATEMENT = 300;
async function ensureDriveFilesTable(db) {
  await db.prepare("CREATE TABLE IF NOT EXISTS drive_files (file_id TEXT PRIMARY KEY, name TEXT NOT NULL)").run();
}
var readRows = async (statement) => (await statement.all()).results || [];
var catalogRows = (db) => readRows(
  db.prepare(
    "SELECT id,title,genre,year,description,poster,file_id AS fileId,series_name AS seriesName,path,height,size,updated_at AS addedAt FROM catalog ORDER BY updated_at DESC"
  )
);
var driveNames = async (db) => new Map((await readRows(db.prepare("SELECT file_id,name FROM drive_files"))).map((x) => [x.file_id, x.name]));
var parsePayload = (card) => {
  try {
    return JSON.parse(card?.payload_json || "{}");
  } catch {
    return {};
  }
};
function cardReader(cards) {
  const byKey = new Map(cards.map((card) => [card.item_key, card]));
  return (key) => {
    const card = byKey.get(key);
    return card && (card.status === "auto" || card.status === "manual") ? parsePayload(card) : null;
  };
}
var cardFields = (video, card) => ({
  title: video.seriesName ? video.title : card?.title || video.title,
  genre: card?.genre || "Otros",
  year: card?.year || "",
  description: card?.description || "",
  poster: card?.poster || ""
});
async function librarySettings(db) {
  const saved = await getState(db, SETTINGS);
  return { root: saved?.root || "", rootName: saved?.rootName || "", auto: saved?.auto === true };
}
async function resolveSettings(db, drive, rows) {
  const settings = await librarySettings(db);
  if (settings.root) return settings;
  const placed = rows.filter((row) => row.path), tops = /* @__PURE__ */ new Set(), first = [], rest = [];
  for (const row of placed) {
    const top = row.path.split(" / ")[0];
    (tops.has(top) ? rest : first).push(row);
    tops.add(top);
  }
  const votes = /* @__PURE__ */ new Map();
  for (const row of [...first, ...rest].slice(0, 5)) {
    const root = await findRoot(drive, row);
    if (!root) continue;
    const count = (votes.get(root.id) || 0) + 1;
    votes.set(root.id, count);
    if (count < Math.min(2, placed.length)) continue;
    Object.assign(settings, { root: root.id, rootName: root.name });
    await setState(db, SETTINGS, settings);
    return settings;
  }
  throw new HttpError(409, "Elige la carpeta de Google Drive donde guardas las pel\xEDculas y las series.");
}
async function confirmMissing(drive, missing, folders, names) {
  const gone = [];
  for (let i = 0; i < missing.length; i += CHECK_AT_ONCE) {
    const group = missing.slice(i, i + CHECK_AT_ONCE);
    if (drive.left() < group.length * 2) break;
    const files = await Promise.all(
      group.map((row) => drive.get("files/" + row.fileId, { fields: "id,trashed,parents" }))
    );
    files.forEach((file, n) => {
      const row = group[n], inFolder = (file?.parents || []).some((id) => folders.has(id)), cameFromFolder = names.has(row.fileId) || !!row.path;
      if (!file || file.trashed || !inFolder && cameFromFolder) gone.push(row);
    });
  }
  return gone;
}
async function compare(db, env) {
  if (!driveConfigured(env)) throw new HttpError(503, "El servidor todav\xEDa no tiene acceso a Google Drive.");
  await Promise.all([ensureDriveFilesTable(db), metadataTable(db)]);
  const [rows, cards, names] = await Promise.all([catalogRows(db), metadataRows(db), driveNames(db)]);
  const drive = driveSession(env), settings = await resolveSettings(db, drive, rows), scan = await scanFolder(drive, settings.root);
  if (!scan.videos.length)
    throw new HttpError(409, `No encontr\xE9 ning\xFAn v\xEDdeo en la carpeta \xAB${settings.rootName || "elegida"}\xBB.`);
  const cardOf = cardReader(cards), saved = new Map(rows.map((row) => [row.id, row])), found = new Set(scan.videos.map((video) => video.id)), seriesNow = new Set(scan.videos.map((video) => video.seriesName));
  const renamed = /* @__PURE__ */ new Map();
  for (const video of scan.videos) {
    const before = saved.get(video.id)?.seriesName;
    if (before && video.seriesName && before !== video.seriesName && !seriesNow.has(before))
      renamed.set(
        before,
        renamed.has(before) && renamed.get(before) !== video.seriesName ? "" : video.seriesName
      );
  }
  for (const [before, after] of renamed) if (!after) renamed.delete(before);
  const added = [], changed = [];
  for (const video of scan.videos) {
    const row = saved.get(video.id), key = metadataKey(video);
    if (!row) {
      added.push({ ...video, ...cardFields(video, cardOf(key)) });
      continue;
    }
    const next = {
      ...row,
      seriesName: video.seriesName,
      path: video.path,
      // Google tarda en medir un vídeo recién subido: un dato que falta no borra el que ya había.
      height: video.height || row.height || 0,
      size: video.size || row.size || 0
    };
    const otherTitle = metadataKey(row) !== key && renamed.get(row.seriesName) !== video.seriesName;
    if (otherTitle) Object.assign(next, cardFields(video, cardOf(key)));
    else if (video.seriesName || !cardOf(key)) next.title = video.title;
    const moved = next.title !== row.title || next.seriesName !== row.seriesName || next.path !== row.path || otherTitle;
    if (moved || next.height !== (row.height || 0) || next.size !== (row.size || 0))
      changed.push({ row, next, moved, otherTitle });
  }
  const missing = rows.filter((row) => !found.has(row.id)), checked = missing.length <= CHECK_MISSING, removed = checked ? await confirmMissing(drive, missing, scan.folders, names) : missing;
  return {
    settings,
    scan,
    names,
    cardOf,
    added,
    changed,
    renamed,
    removed,
    needsConfirm: !checked || removed.length > Math.max(10, rows.length * 0.25)
  };
}
function groupTitles(list, cardOf) {
  const groups = /* @__PURE__ */ new Map();
  for (const item of list) {
    const key = metadataKey(item), group = groups.get(key);
    if (group) group.files++;
    else
      groups.set(key, {
        key,
        type: item.seriesName ? "tv" : "movie",
        title: item.seriesName ? cardOf(key)?.title || item.seriesName : item.title,
        files: 1
      });
  }
  return [...groups.values()];
}
var report = (plan) => {
  const added = groupTitles(plan.added, plan.cardOf), removed = groupTitles(plan.removed, plan.cardOf), moved = groupTitles(
    plan.changed.filter((change) => change.moved).map((change) => change.next),
    plan.cardOf
  );
  return {
    found: plan.scan.videos.length,
    added,
    removed,
    moved,
    skipped: plan.scan.skipped.slice(0, 20),
    needsConfirm: plan.needsConfirm,
    upToDate: !added.length && !removed.length && !moved.length
  };
};
var COLUMNS = {
  id: "id",
  title: "title",
  genre: "genre",
  year: "year",
  description: "description",
  poster: "poster",
  fileId: "file_id",
  seriesName: "series_name",
  path: "path",
  height: "height",
  size: "size",
  addedAt: "updated_at"
};
function saveRows(db, rows, update = []) {
  const keys = Object.keys(COLUMNS), statements = [];
  const sql = `INSERT INTO catalog(${keys.map((key) => COLUMNS[key]).join(",")}) SELECT ${keys.map((key) => `json_extract(value,'$.${key}')`).join(",")} FROM json_each(?) WHERE true ON CONFLICT(id) DO ` + (update.length ? "UPDATE SET " + update.map((key) => `${COLUMNS[key]}=excluded.${COLUMNS[key]}`).join(",") : "NOTHING");
  for (let i = 0; i < rows.length; i += ROWS_PER_STATEMENT) {
    const part = rows.slice(i, i + ROWS_PER_STATEMENT).map((row) => Object.fromEntries(keys.map((key) => [key, row[key]])));
    statements.push(db.prepare(sql).bind(JSON.stringify(part)));
  }
  return statements;
}
var inList = "IN (SELECT value FROM json_each(?))";
async function applyPlan(db, plan, { remove }) {
  const { scan, names, cardOf, changed, renamed } = plan, statements = [];
  const added = [...plan.added].sort(
    (a, b) => a.createdTime.localeCompare(b.createdTime) || a.title.localeCompare(b.title, "es", { numeric: true })
  ), start = now() - added.length + 1;
  statements.push(
    ...saveRows(
      db,
      added.map((row, i) => ({ ...row, addedAt: start + i }))
    )
  );
  const place = ["seriesName", "path", "height", "size"], titled = (change) => change.next.title !== change.row.title, nextOf = (list) => list.map((change) => change.next);
  statements.push(
    ...saveRows(db, nextOf(changed.filter((c) => c.otherTitle)), [
      ...place,
      "title",
      "genre",
      "year",
      "description",
      "poster"
    ]),
    ...saveRows(db, nextOf(changed.filter((c) => !c.otherTitle && titled(c))), [...place, "title"]),
    ...saveRows(db, nextOf(changed.filter((c) => !c.otherTitle && !titled(c))), place)
  );
  const again = changed.filter((c) => !c.next.seriesName && titled(c)).map((c) => metadataKey(c.next));
  if (again.length)
    statements.push(
      db.prepare(`DELETE FROM metadata_match WHERE status IN ('review','skipped') AND item_key ${inList}`).bind(JSON.stringify(again))
    );
  if (renamed.size) await Promise.all([ensureProfileTables(db), ensureHiddenTable(db)]);
  for (const [before, after] of renamed) {
    const oldKey = metadataKey({ seriesName: before }), newKey = metadataKey({ seriesName: after });
    if (oldKey !== newKey) {
      if (cardOf(oldKey) && !cardOf(newKey))
        statements.push(
          db.prepare("DELETE FROM metadata_match WHERE item_key=?").bind(newKey),
          db.prepare("UPDATE metadata_match SET item_key=? WHERE item_key=?").bind(newKey, oldKey)
        );
      statements.push(
        db.prepare("UPDATE OR IGNORE catalog_hidden SET item_key=? WHERE item_key=?").bind(newKey, oldKey)
      );
    }
    statements.push(
      db.prepare("UPDATE OR IGNORE profile_favorites SET item_key=? WHERE item_key=?").bind("tv:" + after, "tv:" + before)
    );
  }
  const filenames = scan.videos.filter((video) => names.get(video.fileId) !== video.name).map((video) => ({ id: video.fileId, name: video.name }));
  for (let i = 0; i < filenames.length; i += ROWS_PER_STATEMENT)
    statements.push(
      db.prepare(
        "INSERT INTO drive_files(file_id,name) SELECT json_extract(value,'$.id'),json_extract(value,'$.name') FROM json_each(?) WHERE true ON CONFLICT(file_id) DO UPDATE SET name=excluded.name"
      ).bind(JSON.stringify(filenames.slice(i, i + ROWS_PER_STATEMENT)))
    );
  if (remove && plan.removed.length)
    statements.push(
      db.prepare(`DELETE FROM catalog WHERE id ${inList}`).bind(JSON.stringify(plan.removed.map((row) => row.id))),
      db.prepare(`DELETE FROM drive_files WHERE file_id ${inList}`).bind(JSON.stringify(plan.removed.map((row) => row.fileId)))
    );
  if (statements.length) await db.batch(statements);
}
async function withLock(db, task) {
  await ensureAppState(db);
  const owner = crypto.randomUUID(), time = now();
  const taken = await db.prepare(
    "INSERT INTO app_state(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at WHERE app_state.updated_at<?"
  ).bind(LOCK, owner, time, time - LOCK_SECONDS).run();
  if (!taken.meta?.changes)
    throw new HttpError(423, "El cat\xE1logo ya se est\xE1 actualizando. Espera unos segundos y vuelve a mirar.");
  try {
    return await task();
  } finally {
    await db.prepare("DELETE FROM app_state WHERE key=? AND value=?").bind(LOCK, owner).run();
  }
}
var messageOf = (e) => e instanceof HttpError ? e.message : "No se pudo actualizar el cat\xE1logo.";
var brief = (groups) => ({
  total: groups.length,
  titles: groups.slice(0, 12).map(({ title, type, files }) => ({ title, type, files }))
});
async function previewLibrary(db, env) {
  return report(await compare(db, env));
}
async function syncLibrary(db, env, { confirm = 0, auto = false } = {}) {
  return withLock(db, async () => {
    const before = await getState(db, LAST);
    try {
      const plan = await compare(db, env), result = report(plan), waiting = plan.needsConfirm && plan.removed.length > confirm;
      await applyPlan(db, plan, { remove: !waiting });
      const done = { ...result, auto, needsConfirm: waiting, waiting: waiting ? result.removed : [] };
      if (waiting) done.removed = [];
      await setState(db, LAST, {
        ok: true,
        okAt: now(),
        auto,
        found: done.found,
        skipped: done.skipped,
        waiting: brief(done.waiting)
      });
      if (done.added.length || done.removed.length) {
        const history = (await getState(db, HISTORY))?.entries || [];
        history.unshift({ at: now(), auto, added: brief(done.added), removed: brief(done.removed) });
        await setState(db, HISTORY, { entries: history.slice(0, HISTORY_KEEP) });
      }
      return done;
    } catch (e) {
      await setState(db, LAST, { ok: false, okAt: before?.okAt || 0, auto, error: messageOf(e) });
      throw e;
    }
  });
}
async function autoSync(db, env) {
  if (!driveConfigured(env) || !(await librarySettings(db)).auto) return null;
  const before = await getState(db, LAST);
  try {
    return await syncLibrary(db, env, { auto: true });
  } catch (e) {
    if (e.status === 423) return null;
    console.error("Actualizaci\xF3n autom\xE1tica del cat\xE1logo:", e);
    if (before?.ok !== false)
      await sendAlert(env, "ANTOO: no se pudo actualizar el cat\xE1logo desde Google Drive. " + messageOf(e));
    return null;
  }
}
var cardStatus = (card) => !card || card.status === "working" || card.status === "retry" || staleMetadataReview(card) ? "searching" : card.status;
async function libraryReport(db, env) {
  await Promise.all([
    ensureDriveFilesTable(db),
    ensureHiddenTable(db),
    metadataTable(db),
    ensureAppState(db)
  ]);
  const [settings, last, history, running, rows, cards, names, hidden, metadata] = await Promise.all([
    librarySettings(db),
    getState(db, LAST),
    getState(db, HISTORY),
    db.prepare("SELECT 1 AS busy FROM app_state WHERE key=? AND updated_at>=?").bind(LOCK, now() - LOCK_SECONDS).first(),
    catalogRows(db),
    metadataRows(db),
    driveNames(db),
    hiddenKeys(db),
    metadataStatus(db, env)
  ]);
  const byKey = new Map(cards.map((card) => [card.item_key, card])), titles = /* @__PURE__ */ new Map();
  for (const row of rows) {
    const key = metadataKey(row);
    let title = titles.get(key);
    if (!title) {
      const card = byKey.get(key), payload = parsePayload(card), status = cardStatus(card), accepted = status === "auto" || status === "manual";
      title = {
        key,
        type: row.seriesName ? "tv" : "movie",
        title: row.seriesName ? accepted && payload.title || row.seriesName : row.title,
        seriesName: row.seriesName,
        genre: row.genre,
        year: row.year,
        description: row.description,
        poster: row.poster,
        backdrop: accepted && payload.backdrop || "",
        rating: accepted && payload.rating || 0,
        duration: accepted && payload.duration || 0,
        tmdbId: card?.tmdb_id || null,
        status,
        hidden: hidden.has(key),
        addedAt: 0,
        files: []
      };
      if (status === "review") {
        const parsed = parseMediaName(row.seriesName || row.title, {
          series: !!row.seriesName,
          path: row.path
        });
        title.query = payload.query || parsed.name;
        title.suggestions = Array.isArray(payload.suggestions) ? payload.suggestions.slice(0, 5) : [];
      }
      titles.set(key, title);
    }
    title.addedAt = Math.max(title.addedAt, Number(row.addedAt) || 0);
    title.files.push({
      fileId: row.fileId,
      name: names.get(row.fileId) || row.title,
      path: row.path,
      size: row.size || 0,
      height: row.height || 0
    });
  }
  return json({
    settings: { ...settings, configured: driveConfigured(env) },
    last,
    history: history?.entries || [],
    running: !!running,
    metadata,
    titles: [...titles.values()]
  });
}
async function updateLibrary(db, env, req) {
  const v = await input(req), settings = await librarySettings(db);
  if (v.auto !== void 0) {
    if (typeof v.auto !== "boolean") return fail("Valor no v\xE1lido.", 400);
    settings.auto = v.auto;
  }
  if (v.folder !== void 0) {
    const id = folderIdFrom(v.folder);
    if (!id) return fail("Pega el enlace de la carpeta de Google Drive.", 400);
    if (!driveConfigured(env)) return fail("El servidor todav\xEDa no tiene acceso a Google Drive.", 503);
    const folder = await readFolder(driveSession(env), id);
    if (!folder)
      return fail(
        "No puedo abrir esa carpeta. Comprueba que el enlace sea de una carpeta y no de un archivo.",
        400
      );
    Object.assign(settings, { root: folder.id, rootName: folder.name });
  }
  await setState(db, SETTINGS, settings);
  return json({ ok: true, settings: { ...settings, configured: driveConfigured(env) } });
}
async function hideTitle(db, req) {
  const v = await input(req), key = String(v.key || "");
  if (!METADATA_KEY.test(key) || typeof v.hidden !== "boolean") return fail("Elemento no v\xE1lido.", 400);
  await ensureHiddenTable(db);
  await (v.hidden ? db.prepare("INSERT OR IGNORE INTO catalog_hidden(item_key,created_at) VALUES(?,?)").bind(key, now()) : db.prepare("DELETE FROM catalog_hidden WHERE item_key=?").bind(key)).run();
  return json({ ok: true, hidden: v.hidden });
}

// src/index.js
async function maintenance(db, env, time) {
  const turn = Math.floor(time.getUTCMinutes() / 5), t = now();
  await db.batch([
    db.prepare("DELETE FROM sessions WHERE expires_at <= ?").bind(t),
    db.prepare("DELETE FROM attempts WHERE window_start < ?").bind(t - 900)
  ]);
  if (turn === 0) await runHealthCheck(db, env).catch((e) => console.error("Health check:", e));
  if (turn === 6 && await backupDue(db, env, time)) {
    await runBackup(db, env);
    return;
  }
  const synced = turn % 3 === 2 ? await autoSync(db, env) : null;
  if (!env.TMDB_READ_ACCESS_TOKEN) return;
  await metadataSweep(db, env, synced ? 2 : 5);
  await syncEpisodeMetadata(db, env, synced ? 1 : 2);
  if (!synced) await refreshBackdropMetadata(db, env, 3);
}
var index_default = {
  async fetch(request, env, ctx) {
    const url = new URL(request.url), path = url.pathname;
    if (request.method === "OPTIONS") {
      if (!checkOrigin(request, env)) return fail("Origen no autorizado", 403);
      return new Response(null, { status: 204, headers: cors(request, env) });
    }
    if (!checkOrigin(request, env)) return fail("Origen no autorizado", 403);
    if (!env.DB) return fail("Base de datos sin configurar.", 503);
    try {
      let response;
      if (path === "/api/status" && request.method === "GET") {
        const a = await env.DB.prepare("SELECT 1 FROM users WHERE role='admin'").first();
        response = json({
          ready: !!a,
          streamingReady: !!(env.GOOGLE_REFRESH_TOKEN && env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.STREAM_SIGNING_KEY)
        });
      } else if (path === "/api/setup" && request.method === "POST")
        response = await setup(env.DB, request, env);
      else if (path === "/api/login" && request.method === "POST")
        response = await login(env.DB, request, env);
      else if (path.startsWith("/api/media/") && ["GET", "HEAD"].includes(request.method))
        response = await playMedia(
          request,
          env,
          env.DB,
          safeDecodeParam(path.slice("/api/media/".length)),
          url
        );
      else {
        const me = await getUser(request, env.DB);
        if (!me) response = fail("Inicia sesi\xF3n.", 401);
        else if (csrfBlocked(request, env, me)) response = fail("Origen no autorizado", 403);
        else if (path === "/api/me" && request.method === "GET") response = json({ user: publicUser(me) });
        else if (path === "/api/me/password" && request.method === "POST")
          response = await changePassword(env.DB, request, me);
        else if (path === "/api/logout" && request.method === "POST") {
          await env.DB.prepare("DELETE FROM sessions WHERE token_hash=?").bind(me.token_hash).run();
          response = json({ ok: true }, 200, me.viaCookie ? { "Set-Cookie": logoutCookie(env) } : {});
        } else if (path === "/api/catalog" && request.method === "GET") response = await getCatalog(env.DB);
        else if (path === "/api/suggestions" && request.method === "GET") {
          await ensureSuggestionTable(env.DB);
          response = await ownSuggestions(env.DB, me);
        } else if (path === "/api/suggestions" && request.method === "POST") {
          await ensureSuggestionTable(env.DB);
          response = await submitSuggestion(env.DB, request, me);
        } else if (path === "/api/watch/progress" && ["GET", "POST"].includes(request.method)) {
          await ensureWatchTables(env.DB);
          response = await watchProgress(env.DB, request, me);
        } else if (path === "/api/profiles" && request.method === "GET") {
          response = await profilesIndex(env.DB, me);
        } else if (path === "/api/profiles" && request.method === "POST") {
          response = await createProfile(env.DB, request, me);
        } else if (/^\/api\/profiles\/\d+$/.test(path) && request.method === "PATCH") {
          response = await updateProfile(env.DB, request, me, Number(path.split("/").pop()));
        } else if (/^\/api\/profiles\/\d+$/.test(path) && request.method === "DELETE") {
          response = await deleteProfile(env.DB, me, Number(path.split("/").pop()));
        } else if (/^\/api\/profiles\/\d+\/photo$/.test(path) && request.method === "PUT") {
          response = await setProfilePhoto(env.DB, request, me, Number(path.split("/")[3]));
        } else if (/^\/api\/profiles\/\d+\/photo$/.test(path) && request.method === "DELETE") {
          response = await deleteProfilePhoto(env.DB, me, Number(path.split("/")[3]));
        } else if (path === "/api/profile/data" && request.method === "GET") {
          response = await profileData(env.DB, request, me);
        } else if (path === "/api/profile/favorites" && request.method === "POST") {
          response = await setFavorites(env.DB, request, me);
        } else if (path === "/api/profile/watched" && request.method === "POST") {
          response = await setWatched(env.DB, request, me);
        } else if (path === "/api/watch/event" && request.method === "POST") {
          await ensureWatchTables(env.DB);
          response = await recordWatchEvent(env.DB, request, me);
        } else if (path.startsWith("/api/play/") && request.method === "POST")
          response = await signStream(env.DB, env, safeDecodeParam(path.slice("/api/play/".length)), url, me);
        else if (me.role !== "admin") response = fail("Solo para el administrador.", 403);
        else if (path === "/api/admin/suggestions" && request.method === "GET") {
          await ensureSuggestionTable(env.DB);
          response = await listSuggestions(env.DB);
        } else if (/^\/api\/admin\/suggestions\/\d+$/.test(path) && request.method === "PATCH") {
          await ensureSuggestionTable(env.DB);
          response = await updateSuggestion(env.DB, request, Number(path.split("/").pop()));
        } else if (path === "/api/admin/health" && request.method === "GET") {
          response = await healthReport(env.DB, env, url.searchParams.get("refresh") === "1");
        } else if (path === "/api/admin/backup" && request.method === "POST") {
          response = await backupEndpoint(env.DB, env);
        } else if (path === "/api/admin/activity" && request.method === "GET") {
          await ensureWatchTables(env.DB);
          response = await adminActivity(env.DB, request);
        } else if (path === "/api/admin/library" && request.method === "GET")
          response = await libraryReport(env.DB, env);
        else if (path === "/api/admin/library" && request.method === "PATCH")
          response = await updateLibrary(env.DB, env, request);
        else if (path === "/api/admin/library/check" && request.method === "POST")
          response = json(await previewLibrary(env.DB, env));
        else if (path === "/api/admin/library/sync" && request.method === "POST") {
          const { confirm } = await input(request);
          response = json(
            await syncLibrary(env.DB, env, { confirm: Number.isInteger(confirm) ? confirm : 0 })
          );
        } else if (path === "/api/admin/library/hide" && request.method === "POST")
          response = await hideTitle(env.DB, request);
        else if (path === "/api/admin/metadata/search" && request.method === "GET")
          response = await searchMetadata(request, env);
        else if (path === "/api/admin/metadata/details" && request.method === "GET")
          response = await metadataDetails(request, env);
        else if (path === "/api/admin/users" && request.method === "GET") response = await users(env.DB);
        else if (path === "/api/admin/users" && request.method === "POST")
          response = await createUser(env.DB, request);
        else if (/^\/api\/admin\/users\/\d+$/.test(path) && request.method === "DELETE")
          response = await deleteUser(env.DB, me, Number(path.split("/").pop()));
        else if (/^\/api\/admin\/users\/\d+$/.test(path) && request.method === "PATCH")
          response = await updateUser(env.DB, request, me, Number(path.split("/").pop()));
        else if (path === "/api/admin/metadata/status" && request.method === "GET")
          response = json(await metadataStatus(env.DB, env));
        else if (path === "/api/admin/metadata/sync" && request.method === "POST") {
          const summary = await metadataSweep(env.DB, env, 5);
          const episodes = await syncEpisodeMetadata(env.DB, env, 1);
          const backdrops = await refreshBackdropMetadata(env.DB, env, 2);
          response = json({ ...summary, episodes, backdrops });
        } else if (path === "/api/admin/metadata/item" && request.method === "PATCH") {
          response = await metadataSaveManual(env.DB, request);
          if (response.ok && env.TMDB_READ_ACCESS_TOKEN)
            ctx.waitUntil(
              (async () => {
                await syncEpisodeMetadata(env.DB, env, 1);
                await refreshBackdropMetadata(env.DB, env, 1);
              })().catch((e) => console.error("Episode metadata after manual match:", e))
            );
        } else if (path === "/api/admin/metadata/episode" && request.method === "PATCH")
          response = await saveEpisodeMetadata(env.DB, request);
        else if (path === "/api/admin/metadata/retry" && request.method === "POST")
          response = await metadataRetry(env.DB, request);
        else if (path === "/api/admin/metadata/review" && request.method === "GET")
          response = await metadataReviewList(env.DB);
        else if (path === "/api/admin/metadata/accept" && request.method === "POST") {
          response = await metadataAccept(env.DB, env, request);
          if (response.ok && env.TMDB_READ_ACCESS_TOKEN)
            ctx.waitUntil(
              (async () => {
                await syncEpisodeMetadata(env.DB, env, 1);
                await refreshBackdropMetadata(env.DB, env, 1);
              })().catch((e) => console.error("Episode metadata after accept:", e))
            );
        } else if (path === "/api/admin/metadata/dismiss" && request.method === "POST")
          response = await metadataDismiss(env.DB, request);
        else if (path === "/api/admin/catalog" && request.method === "PUT") {
          response = await saveCatalog(env.DB, request);
          if (response.ok && env.TMDB_READ_ACCESS_TOKEN)
            ctx.waitUntil(
              (async () => {
                await metadataSweep(env.DB, env, 4);
                await syncEpisodeMetadata(env.DB, env, 1);
                await refreshBackdropMetadata(env.DB, env, 2);
              })().catch((e) => console.error("TMDB sweep:", e))
            );
        } else response = fail("Ruta no encontrada", 404);
      }
      const headers = new Headers(response.headers);
      for (const [k, v] of Object.entries(cors(request, env))) headers.set(k, v);
      return new Response(response.body, { status: response.status, headers });
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, e.status, cors(request, env));
      console.error("NOCTRA2 request error at " + path + ":", e);
      return json({ error: "No se pudo completar la solicitud." }, 500, cors(request, env));
    }
  },
  async scheduled(event, env, ctx) {
    if (!env.DB) return;
    ctx.waitUntil(
      maintenance(env.DB, env, new Date(event.scheduledTime || Date.now())).catch(
        (e) => console.error("Scheduled maintenance:", e)
      )
    );
  }
};
export {
  cors,
  index_default as default,
  getDriveAccessToken,
  loginPassValid,
  metadataKey,
  metadataReviewList,
  metadataStatus,
  metadataSweep,
  passValid,
  saveCatalog,
  timingSafeEqualStr,
  userValid
};
