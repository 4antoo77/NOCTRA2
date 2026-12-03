// NOCTRA2 API — Cloudflare Worker + D1. Configura BOOTSTRAP_SECRET (una sola vez)
// y STREAM_SIGNING_KEY como secretos; nunca publiques tokens de Google en GitHub.
import {parseMediaName,normTitle,rankCandidates,decideMatch,topSuggestions} from './titles.js';
const enc = new TextEncoder();
const dec = new TextDecoder();
const now = () => Math.floor(Date.now() / 1000);
const DAY = 86400;
const makeToken = () => { const a = crypto.getRandomValues(new Uint8Array(32)); return b64url(a); };
const b64url = data => btoa(String.fromCharCode(...data)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const hex = data => [...new Uint8Array(data)].map(x=>x.toString(16).padStart(2,'0')).join('');
const sha256 = async s => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
function loginPassValid(p){return typeof p==='string' && p.length>=4 && p.length<=128;}
function passValid(p){return typeof p==='string' && p.length>=8 && p.length<=128;}
function userValid(u){return typeof u==='string' && /^[a-zA-Z][a-zA-Z0-9_-]{2,31}$/.test(u);}
function timingSafeEqualStr(a,b){
  const sa=String(a??''),sb=String(b??'');
  const len=Math.max(sa.length,sb.length);
  let diff=sa.length^sb.length;
  for(let i=0;i<len;i++)diff|=(sa.charCodeAt(i)||0)^(sb.charCodeAt(i)||0);
  return diff===0;
}
class HttpError extends Error{constructor(status,message){super(message);this.status=status;}}
function safeDecodeParam(raw){
  try{return decodeURIComponent(raw);}
  catch{throw new HttpError(400,'Parámetro de ruta inválido.');}
}
async function hashPassword(password, salt){
  const key=await crypto.subtle.importKey('raw',enc.encode(password),'PBKDF2',false,['deriveBits']);
  const bits=await crypto.subtle.deriveBits({name:'PBKDF2',salt:enc.encode(salt),iterations:100000,hash:'SHA-256'},key,256);
  return hex(bits);
}
async function createPassword(p){const salt=makeToken();return {salt,hash:await hashPassword(p,salt)};}
async function verifyPassword(p,u){
  const computed=await hashPassword(p,u?.salt||'unmatched-password-salt');
  const actual=u?.password_hash||'0'.repeat(64);
  return timingSafeEqualStr(computed,actual) && !!u;
}
const json=(body,status=200,headers={})=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...headers}});
const fail=(s,code=400)=>json({error:s},code);
async function input(req){
  const l=Number(req.headers.get('content-length')||0);
  if(l>1e6)throw new HttpError(413,'Solicitud demasiado grande');
  const s=await req.text();
  if(s.length>1e6)throw new HttpError(413,'Solicitud demasiado grande');
  if(!s)return {};
  try{
    const parsed=JSON.parse(s);
    if(parsed===null||typeof parsed!=='object')throw new HttpError(400,'Formato JSON inválido.');
    return parsed;
  }catch(e){
    if(e instanceof HttpError)throw e;
    throw new HttpError(400,'Formato JSON inválido.');
  }
}
let avatarColumnChecked=false;
async function ensureUserAvatarColumn(db){
  if(avatarColumnChecked)return;
  try{
    const cols=(await db.prepare('PRAGMA table_info(users)').all()).results||[];
    if(!cols.some(c=>c.name==='avatar_url')){
      await db.prepare("ALTER TABLE users ADD COLUMN avatar_url TEXT NOT NULL DEFAULT ''").run();
    }
    avatarColumnChecked=true;
  }catch(e){console.warn('No se pudo comprobar users.avatar_url:',e);}
}
async function getUser(req,db){
  await ensureUserAvatarColumn(db);
  const header=req.headers.get('Authorization')||'';
  const token=header.startsWith('Bearer ')?header.slice(7):'';
  if(!/^[A-Za-z0-9_-]{40,50}$/.test(token))return null;
  const tokenHash=await sha256(token);
  return db.prepare('SELECT u.id,u.username,u.role,u.disabled,u.avatar_url AS avatarUrl,s.token_hash,s.expires_at FROM sessions s JOIN users u ON s.user_id=u.id WHERE s.token_hash = ? AND s.expires_at > ? AND u.disabled=0').bind(tokenHash,now()).first();
}
const publicUser=u=>({id:u.id,username:u.username,role:u.role,avatarUrl:u.avatarUrl||u.avatar_url||''});
function checkOrigin(req,env){const o=req.headers.get('Origin');return !o || o===env.PAGES_ORIGIN;}
function cors(req,env,headers={}){const origin=req.headers.get('Origin');if(origin && origin===env.PAGES_ORIGIN){headers['Access-Control-Allow-Origin']=origin;headers['Vary']='Origin';headers['Access-Control-Allow-Methods']='GET,POST,PUT,PATCH,DELETE,OPTIONS';headers['Access-Control-Allow-Headers']='Content-Type, Authorization, Range';headers['Access-Control-Expose-Headers']='Content-Length, Content-Range, Accept-Ranges, Content-Type, ETag';headers['Access-Control-Max-Age']='600';}return headers;}
async function limiter(db,key){const t=now();const x=await db.prepare('SELECT failures,window_start FROM attempts WHERE attempt_key=?').bind(key).first();if(x&&x.failures>=6 && t-x.window_start<900)return false;if(x && t-x.window_start>=900)await db.prepare('DELETE FROM attempts WHERE attempt_key=?').bind(key).run();return true;}
async function penalize(db,key){const t=now();await db.prepare('INSERT INTO attempts(attempt_key,failures,window_start) VALUES(?,1,?) ON CONFLICT(attempt_key) DO UPDATE SET failures=CASE WHEN ?-window_start>900 THEN 1 ELSE failures+1 END,window_start=CASE WHEN ?-window_start>900 THEN ? ELSE window_start END').bind(key,t,t,t,t).run();}
async function login(db,req){
  await ensureUserAvatarColumn(db);
  const {username,password,remember}=await input(req);
  if(!userValid(username)||!loginPassValid(password))return fail('Credenciales incorrectas',401);
  const key=await sha256((req.headers.get('CF-Connecting-IP')||'unknown')+':'+username.toLowerCase());
  if(!await limiter(db,key))return fail('Demasiados intentos. Vuelve a intentarlo en 15 minutos.',429);
  const u=await db.prepare('SELECT * FROM users WHERE username=?').bind(username).first();
  if(!await verifyPassword(password,u) || u.disabled){await penalize(db,key);return fail('Credenciales incorrectas',401);}
  await db.prepare('DELETE FROM attempts WHERE attempt_key=?').bind(key).run();
  await db.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(now()).run();
  const token=makeToken(), th=await sha256(token), lifetime=remember===true?30*24*3600:12*3600, exp=now()+lifetime;
  await db.prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)').bind(th,u.id,exp).run();
  return json({token,user:publicUser(u),expiresAt:exp});
}
async function setup(db,req,env){
  const exists=await db.prepare("SELECT 1 FROM users WHERE role='admin' LIMIT 1").first();
  if(exists)return fail('El administrador ya está configurado.',409);
  const key=await sha256('setup:'+(req.headers.get('CF-Connecting-IP')||'unknown'));
  if(!await limiter(db,key))return fail('Demasiados intentos. Vuelve a intentarlo en 15 minutos.',429);
  const v=await input(req);
  if(!env.BOOTSTRAP_SECRET || typeof v.bootstrapSecret!=='string' || !timingSafeEqualStr(v.bootstrapSecret,env.BOOTSTRAP_SECRET)){
    await penalize(db,key);
    return fail('Código de inicialización incorrecto.',403);
  }
  if(!userValid(v.username)||!passValid(v.password))return fail('Usuario de 3–32 caracteres y contraseña de entre 8 y 128 caracteres.',400);
  await db.prepare('DELETE FROM attempts WHERE attempt_key=?').bind(key).run();
  const p=await createPassword(v.password);
  await db.prepare("INSERT INTO users(username,password_hash,salt,role,created_at) VALUES(?,?,?,'admin',?)").bind(v.username,p.hash,p.salt,now()).run();
  return json({ok:true,message:'Administrador creado. Inicia sesión.'},201);
}
async function users(db){await ensureUserAvatarColumn(db);const r=await db.prepare('SELECT id,username,role,disabled,avatar_url AS avatarUrl,created_at FROM users ORDER BY id').all();return json({users:r.results||[]});}
async function ensureSuggestionTable(db){
  await db.prepare("CREATE TABLE IF NOT EXISTS title_suggestions (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, title TEXT NOT NULL, media_type TEXT NOT NULL CHECK(media_type IN ('movie','tv')), year TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','added','declined')), created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)").run();
  await db.prepare("CREATE INDEX IF NOT EXISTS idx_title_suggestions_status_created ON title_suggestions(status,created_at DESC)").run();
  await db.prepare("CREATE INDEX IF NOT EXISTS idx_title_suggestions_user_created ON title_suggestions(user_id,created_at DESC)").run();
}
async function submitSuggestion(db,req,me){
  const v=await input(req),title=String(v.title||'').trim(),type=String(v.type||''),year=String(v.year||'').trim(),note=String(v.note||'').trim();
  if(title.length<2||title.length>120)return fail('El título debe tener entre 2 y 120 caracteres.',400);
  if(!['movie','tv'].includes(type))return fail('Selecciona película o serie.',400);
  if(year&&!/^\d{4}$/.test(year))return fail('El año debe tener cuatro dígitos.',400);
  if(note.length>500)return fail('La nota puede tener máximo 500 caracteres.',400);
  const recent=await db.prepare('SELECT COUNT(*) AS total FROM title_suggestions WHERE user_id=? AND created_at>?').bind(me.id,now()-DAY).first();
  if(Number(recent?.total||0)>=10)return fail('Puedes enviar hasta 10 sugerencias cada 24 horas.',429);
  const result=await db.prepare("INSERT INTO title_suggestions(user_id,title,media_type,year,note,status,created_at,updated_at) VALUES(?,?,?,?,?,'pending',?,?)").bind(me.id,title,type,year,note,now(),now()).run();
  return json({ok:true,id:result.meta?.last_row_id||null},201);
}
async function ownSuggestions(db,me){
  const rows=await db.prepare('SELECT id,title,media_type AS type,year,note,status,created_at AS createdAt FROM title_suggestions WHERE user_id=? ORDER BY created_at DESC LIMIT 50').bind(me.id).all();
  return json({suggestions:rows.results||[]});
}
async function listSuggestions(db){
  const rows=await db.prepare('SELECT s.id,s.title,s.media_type AS type,s.year,s.note,s.status,s.created_at AS createdAt,u.username FROM title_suggestions s JOIN users u ON u.id=s.user_id ORDER BY CASE s.status WHEN \'pending\' THEN 0 WHEN \'added\' THEN 1 ELSE 2 END,s.created_at DESC LIMIT 500').all();
  return json({suggestions:rows.results||[]});
}
async function updateSuggestion(db,req,id){
  const v=await input(req),status=String(v.status||'');
  if(!Number.isInteger(id)||id<1||!['pending','added','declined'].includes(status))return fail('Estado de sugerencia inválido.',400);
  const result=await db.prepare('UPDATE title_suggestions SET status=?,updated_at=? WHERE id=?').bind(status,now(),id).run();
  if(!result.meta?.changes)return fail('La sugerencia no existe.',404);
  return json({ok:true});
}
async function ensureWatchTables(db){
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS watch_progress (user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, media_id TEXT NOT NULL, position REAL NOT NULL DEFAULT 0, duration REAL NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL, PRIMARY KEY(user_id,media_id))"),
    db.prepare("CREATE TABLE IF NOT EXISTS watch_events (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, media_id TEXT NOT NULL, event_type TEXT NOT NULL CHECK(event_type IN ('play','complete','error')), error_code TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL)"),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_watch_progress_updated ON watch_progress(user_id,updated_at DESC)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_watch_events_created ON watch_events(created_at DESC)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_watch_events_user ON watch_events(user_id,created_at DESC)')
  ]);
}
const validMediaId=s=>typeof s==='string'&&/^gdrive-[A-Za-z0-9_-]{10,150}$/.test(s);
async function watchProgress(db,req,me){
  if(req.method==='GET'){
    const rows=await db.prepare('SELECT c.file_id AS fileId,p.position,p.duration,p.updated_at AS updated FROM watch_progress p JOIN catalog c ON c.id=p.media_id WHERE p.user_id=? ORDER BY p.updated_at DESC LIMIT 100').bind(me.id).all();
    return json({progress:(rows.results||[]).map(x=>({...x,updated:Number(x.updated)*1000}))});
  }
  const v=await input(req),mediaId=v.mediaId,position=Number(v.position),duration=Number(v.duration);
  if(!validMediaId(mediaId)||!Number.isFinite(position)||position<0||position>172800||!Number.isFinite(duration)||duration<0||duration>172800)return fail('Progreso de reproducción inválido.',400);
  const exists=await db.prepare('SELECT id FROM catalog WHERE id=?').bind(mediaId).first();if(!exists)return fail('Película inexistente.',404);
  if(v.completed===true||duration>0&&position/duration>=.96){await db.prepare('DELETE FROM watch_progress WHERE user_id=? AND media_id=?').bind(me.id,mediaId).run();return json({ok:true,completed:true});}
  if(position<1)return json({ok:true});
  await db.prepare('INSERT INTO watch_progress(user_id,media_id,position,duration,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(user_id,media_id) DO UPDATE SET position=excluded.position,duration=excluded.duration,updated_at=excluded.updated_at').bind(me.id,mediaId,Math.round(position),Math.round(duration),now()).run();
  return json({ok:true});
}
async function recordWatchEvent(db,req,me){
  const v=await input(req),mediaId=v.mediaId,type=v.type;
  if(!validMediaId(mediaId)||!['play','complete','error'].includes(type))return fail('Evento de reproducción inválido.',400);
  const exists=await db.prepare('SELECT id FROM catalog WHERE id=?').bind(mediaId).first();if(!exists)return fail('Película inexistente.',404);
  const allowedErrors=['PLAYBACK_START','MEDIA_DECODE','MEDIA_FORMAT','NETWORK','PLAYER_ERROR'];
  const errorCode=type==='error'?(allowedErrors.includes(v.errorCode)?v.errorCode:'PLAYER_ERROR'):'';
  const throttle=type==='play'?600:type==='error'?60:0;
  if(throttle){const prev=await db.prepare('SELECT created_at FROM watch_events WHERE user_id=? AND media_id=? AND event_type=? AND error_code=? ORDER BY created_at DESC LIMIT 1').bind(me.id,mediaId,type,errorCode).first();if(prev&&now()-prev.created_at<throttle)return json({ok:true,duplicate:true});}
  await db.prepare('INSERT INTO watch_events(user_id,media_id,event_type,error_code,created_at) VALUES(?,?,?,?,?)').bind(me.id,mediaId,type,errorCode,now()).run();
  return json({ok:true});
}
async function adminActivity(db,req){
  const days=Math.max(1,Math.min(90,Number(new URL(req.url).searchParams.get('days'))||30)),since=now()-days*DAY;
  await db.prepare('DELETE FROM watch_events WHERE created_at<?').bind(now()-90*DAY).run();
  const [summary,recentErrors,topTitles,topUsers]=await Promise.all([
    db.prepare("SELECT event_type,COUNT(*) AS total,COUNT(DISTINCT user_id) AS users FROM watch_events WHERE created_at>=? GROUP BY event_type").bind(since).all(),
    db.prepare("SELECT e.created_at AS createdAt,u.username,c.title,e.error_code AS errorCode FROM watch_events e JOIN users u ON u.id=e.user_id JOIN catalog c ON c.id=e.media_id WHERE e.event_type='error' AND e.created_at>=? ORDER BY e.created_at DESC LIMIT 30").bind(since).all(),
    db.prepare("SELECT c.title,COUNT(*) AS plays,COUNT(DISTINCT e.user_id) AS viewers FROM watch_events e JOIN catalog c ON c.id=e.media_id WHERE e.event_type='play' AND e.created_at>=? GROUP BY c.id ORDER BY plays DESC LIMIT 10").bind(since).all(),
    db.prepare("SELECT u.username,COUNT(*) AS plays FROM watch_events e JOIN users u ON u.id=e.user_id WHERE e.event_type='play' AND e.created_at>=? GROUP BY u.id ORDER BY plays DESC LIMIT 10").bind(since).all()
  ]);
  return json({days,summary:summary.results||[],recentErrors:recentErrors.results||[],topTitles:topTitles.results||[],topUsers:topUsers.results||[]});
}
async function createUser(db,req){const v=await input(req);if(!userValid(v.username)||!passValid(v.password))return fail('Usuario inválido o contraseña de menos de 8 caracteres.',400);const p=await createPassword(v.password);try{const r=await db.prepare("INSERT INTO users(username,password_hash,salt,role,created_at) VALUES(?,?,?,'viewer',?)").bind(v.username,p.hash,p.salt,now()).run();return json({id:r.meta.last_row_id,username:v.username},201);}catch(e){return fail('El usuario ya existe o no se pudo crear.',409);}}
async function deleteUser(db,me,id){
  await ensureUserAvatarColumn(db);
  const u=await db.prepare('SELECT id,username,role FROM users WHERE id=?').bind(id).first();
  if(!u)return fail('Usuario inexistente.',404);
  if(u.role==='admin')return fail('No se puede eliminar al administrador.',403);
  if(Number(u.id)===Number(me.id))return fail('No puedes eliminar tu propia cuenta.',403);
  await ensureSuggestionTable(db);await ensureWatchTables(db);
  await db.batch([
    db.prepare('DELETE FROM sessions WHERE user_id=?').bind(id),
    db.prepare('DELETE FROM watch_progress WHERE user_id=?').bind(id),
    db.prepare('DELETE FROM watch_events WHERE user_id=?').bind(id),
    db.prepare('DELETE FROM title_suggestions WHERE user_id=?').bind(id),
    db.prepare('DELETE FROM users WHERE id=?').bind(id)
  ]);
  return json({ok:true,deleted:u.username});
}
async function updateUser(db,req,me,id){await ensureUserAvatarColumn(db);const v=await input(req);const u=await db.prepare('SELECT * FROM users WHERE id=?').bind(id).first();if(!u)return fail('Usuario inexistente.',404);if(u.role==='admin' && v.disabled===true)return fail('No se puede desactivar el administrador.',403);if(typeof v.disabled==='boolean'){
  await db.prepare('UPDATE users SET disabled=? WHERE id=?').bind(v.disabled?1:0,id).run();if(v.disabled)await db.prepare('DELETE FROM sessions WHERE user_id=?').bind(id).run();
}
if(v.avatarUrl!==undefined){if(typeof v.avatarUrl!=='string'||v.avatarUrl.length>1000)return fail('La imagen debe ser una URL HTTPS válida.',400);const avatarUrl=v.avatarUrl.trim();if(avatarUrl){let parsed;try{parsed=new URL(avatarUrl);}catch{return fail('La imagen debe ser una URL HTTPS válida.',400);}if(parsed.protocol!=='https:'||!parsed.hostname||parsed.username||parsed.password)return fail('La imagen debe ser una URL HTTPS válida.',400);}await db.prepare('UPDATE users SET avatar_url=? WHERE id=?').bind(avatarUrl,id).run();}if(v.password!==undefined){if(!passValid(v.password))return fail('La contraseña debe tener entre 8 y 128 caracteres.',400);const p=await createPassword(v.password);await db.prepare('UPDATE users SET password_hash=?,salt=? WHERE id=?').bind(p.hash,p.salt,id).run();await db.prepare('DELETE FROM sessions WHERE user_id=?').bind(id).run();}return json({ok:true});}
const itemId=(u)=>{const m=/\/file\/d\/([A-Za-z0-9_-]{10,})/.exec(u);const o=/[?&]id=([A-Za-z0-9_-]{10,})/.exec(u);return m?.[1]||o?.[1]||'';};
function validateMovie(x){if(!x ||typeof x.title!=='string'||x.title.length<1||x.title.length>150)return null;const f=x.fileId||x.file_id||itemId(x.drive||'');if(!/^[a-zA-Z0-9_-]{10,150}$/.test(f))return null;const obj={id:'gdrive-'+f,title:x.title.trim(),genre:String(x.genre||'Otros').slice(0,50),year:String(x.year||'').slice(0,8),description:String(x.description||'').slice(0,750),poster:String(x.poster||'').slice(0,1000),fileId:f,seriesName:String(x.seriesName||x.series_name||'').slice(0,180),path:String(x.path||'').slice(0,500),height:Number(x.height)||0,size:Number(x.size)||0};if(obj.poster&&!/^https:\/\//i.test(obj.poster))obj.poster='';return obj;}
const metadataKey=m=>m.seriesName?'tv:'+m.seriesName.toLocaleLowerCase('es').trim():'movie:'+m.fileId;
const METADATA_MATCH_VERSION=4;
// Review items found by an older matcher can automatically be retried once
// after an improved matching algorithm is deployed.
function staleMetadataReview(row){
  if(row?.status!=='review')return false;
  try{return Number(JSON.parse(row.payload_json||'{}').matchRev||0)<METADATA_MATCH_VERSION;}catch{return true;}
}
async function metadataTable(db){
  // Created automatically on first admin metadata request; no manual migration.
  await db.prepare("CREATE TABLE IF NOT EXISTS metadata_match (item_key TEXT PRIMARY KEY, status TEXT NOT NULL, tmdb_id INTEGER, payload_json TEXT NOT NULL DEFAULT '{}', checked_at INTEGER NOT NULL)").run();
}
async function metadataRows(db){
  try{return (await db.prepare('SELECT item_key,status,tmdb_id,payload_json,checked_at FROM metadata_match').all()).results||[];}catch{return [];}
}
async function getCatalog(db){
  const [r,metadata,episodes]=await Promise.all([
    db.prepare('SELECT id,title,genre,year,description,poster,file_id AS fileId,series_name AS seriesName,path,height,size FROM catalog ORDER BY updated_at DESC').all(),
    metadataRows(db),episodeMetadataRows(db)
  ]);
  const episodeMap=new Map(episodes.map(x=>[x.fileId,x]));
  const statuses=new Map(metadata.map(x=>[x.item_key,x]));
  return json({movies:(r.results||[]).map(m=>{
    const meta=statuses.get(metadataKey(m));let extra={};
    if(meta){try{const payload=JSON.parse(meta.payload_json);extra={rating:payload.rating||0,duration:payload.duration||0,backdrop:payload.backdrop||'',tmdbId:meta.tmdb_id||null,metadataStatus:meta.status,...(m.seriesName&&payload.title?{seriesTitle:payload.title}:{})};}catch{}}
    return {...m,drive:'https://drive.google.com/file/d/'+m.fileId+'/view',variants:[],added:0,connected:true,cloud:true,...extra,...(episodeMap.get(m.fileId)||{})};
  })});
}
async function saveCatalog(db,req){
  const v=await input(req),list=Array.isArray(v)?v:v.movies;
  if(!Array.isArray(list)||list.length>2500)return fail('Se admite un máximo de 1000 películas y episodios.',400);
  const objs=list.map(validateMovie);if(objs.some(x=>!x))return fail('Hay archivos o enlaces de Drive inválidos.',400);
  const distinct=[],seen=new Set();
  for(const m of objs){if(!seen.has(m.id)){seen.add(m.id);distinct.push(m);}}
  if(distinct.length>1000)return fail('Se admite un máximo de 1000 películas y episodios.',400);
  if(!distinct.length&&v.allowEmpty!==true)return fail('No se puede publicar un catálogo vacío.',400);
  // Re-synchronizing Drive must NEVER erase TMDB matches or manual corrections.
  const previous=(await db.prepare('SELECT id,title,genre,year,description,poster,file_id AS fileId,series_name AS seriesName,path,height,size FROM catalog').all()).results||[];
  const existing=new Map(previous.map(m=>[m.id,m]));
  const matches=new Map((await metadataRows(db)).filter(x=>x.status==='auto'||x.status==='manual').map(x=>[x.item_key,x]));
  const merged=distinct.map(m=>{
    const match=matches.get(metadataKey(m)),old=existing.get(m.id);
    if(!match)return m;
    let payload={};try{payload=JSON.parse(match.payload_json||'{}');}catch{}
    return {...m,
      title:m.seriesName?m.title:(payload.title||old?.title||m.title),
      genre:payload.genre||old?.genre||m.genre,
      year:payload.year||old?.year||m.year,
      description:payload.description||old?.description||m.description,
      poster:payload.poster||old?.poster||m.poster
    };
  });
  const stmts=[db.prepare('DELETE FROM catalog')];
  for(const m of merged)stmts.push(db.prepare('INSERT INTO catalog(id,title,genre,year,description,poster,file_id,series_name,path,height,size,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').bind(m.id,m.title,m.genre,m.year,m.description,m.poster,m.fileId,m.seriesName,m.path,m.height,m.size,now()));
  await db.batch(stmts);
  return json({ok:true,count:merged.length});
}
// TMDB metadata lookup: admin-only, token stays in Worker secrets.
const TMDB_IMAGE='https://image.tmdb.org/t/p/w500';
const TMDB_BACKDROP='https://image.tmdb.org/t/p/original';
const TMDB_STILL='https://image.tmdb.org/t/p/w780';
const safeTmdbBackdrop=p=>typeof p==='string'&&/^\/[A-Za-z0-9_.-]{4,250}$/.test(p)?TMDB_BACKDROP+p:'';
const TMDB_GENRES={'Action':'Acción','Adventure':'Acción','Animation':'Animación','Comedy':'Comedia','Crime':'Suspenso','Documentary':'Documental','Drama':'Drama','Family':'Animación','Fantasy':'Ciencia ficción','History':'Drama','Horror':'Terror','Music':'Otros','Mystery':'Suspenso','Romance':'Drama','Science Fiction':'Ciencia ficción','Sci-Fi & Fantasy':'Ciencia ficción','Thriller':'Suspenso','War':'Acción','Western':'Acción','Kids':'Animación'};
// TMDB returns localized genre labels when language=es-ES.
Object.assign(TMDB_GENRES,{
 'Acción':'Acción','Aventura':'Acción','Animación':'Animación',
 'Comedia':'Comedia','Crimen':'Suspenso','Documental':'Documental',
 'Drama':'Drama','Familia':'Animación','Fantasía':'Ciencia ficción',
 'Historia':'Drama','Terror':'Terror','Música':'Otros',
 'Misterio':'Suspenso','Romance':'Drama','Ciencia ficción':'Ciencia ficción',
 'Suspense':'Suspenso','Thriller':'Suspenso','Bélica':'Acción',
 'Western':'Acción','Kids':'Animación','Sci-Fi & Fantasy':'Ciencia ficción'
});
const safeTmdbImage=p=>typeof p==='string'&&/^\/[A-Za-z0-9_.-]{4,250}$/.test(p)?TMDB_IMAGE+p:'';
async function tmdbGet(env,endpoint,params={}){
  const apiToken=env.TMDB_READ_ACCESS_TOKEN;
  if(!apiToken)return fail('Configura TMDB_READ_ACCESS_TOKEN como secreto del Worker para usar la búsqueda automática.',503);
  const url=new URL('https://api.themoviedb.org/3/'+endpoint);
  url.searchParams.set('language','es-ES');
  for(const [k,v] of Object.entries(params))url.searchParams.set(k,String(v));
  let response;try{response=await fetch(url.toString(),{headers:{Authorization:'Bearer '+apiToken,Accept:'application/json'},signal:AbortSignal.timeout(9000)});}catch{return fail('No se pudo conectar con TMDB.',502);}
  if(!response.ok)return fail('TMDB no respondió correctamente ('+response.status+').',502);
  return response.json();
}
async function searchMetadata(req,env){
  const url=new URL(req.url),raw=(url.searchParams.get('q')||'').trim(),type=url.searchParams.get('type')==='tv'?'tv':'movie';
  if(raw.length<2||raw.length>180)return fail('Escribe un título o pega un enlace de TMDB.',400);
  const direct=/^(?:https?:\/\/(?:www\.)?themoviedb\.org\/(?:es(?:-[A-Z]{2})?\/)?(?:movie|tv)\/)?(\d{1,12})(?:[-/?#].*)?$/i.exec(raw);
  if(direct){
    const id=Number(direct[1]);if(!Number.isSafeInteger(id)||id<=0)return fail('ID incorrecto.',400);
    const info=await tmdbGet(env,type+'/'+id);if(info instanceof Response)return info;
    return json({results:[{
      id:info.id,title:(type==='tv'?info.name:info.title)||'',
      year:((type==='tv'?info.first_air_date:info.release_date)||'').slice(0,4),
      description:info.overview||'',poster:safeTmdbImage(info.poster_path),
      rating:Math.round((Number(info.vote_average)||0)*10)/10,type
    }]});
  }
  // Misma detección que el barrido automático: nombre limpio, varias consultas y puntuación difusa.
  const parsed=parseMediaName(raw,{series:type==='tv'});
  const found=await tmdbCandidates(env,type,parsed,{exhaustive:true});
  if(found instanceof Response)return found;
  return json({parsed:{name:parsed.name,year:parsed.year},results:found.ranked.slice(0,24).map(c=>({
    id:c.id,title:(type==='tv'?c.item.name:c.item.title)||'',
    year:c.release,description:c.item.overview||'',poster:safeTmdbImage(c.item.poster_path),
    rating:Math.round((Number(c.item.vote_average)||0)*10)/10,type,match:Math.round(Math.min(1,Math.max(0,c.sim))*100)
  }))});
}
async function metadataDetails(req,env){
  const url=new URL(req.url),type=url.searchParams.get('type')==='tv'?'tv':'movie';
  const id=Number(url.searchParams.get('id'));
  if(!Number.isSafeInteger(id)||id<=0)return fail('ID de TMDB inválido.',400);
  const r=await tmdbGet(env,type+'/'+id);
  if(r instanceof Response)return r;
  return json({metadata:{
    title:(type==='tv'?r.name:r.title)||'',year:((type==='tv'?r.first_air_date:r.release_date)||'').slice(0,4),
    description:String(r.overview||'').slice(0,750),poster:safeTmdbImage(r.poster_path),backdrop:safeTmdbBackdrop(r.backdrop_path),
    genre:TMDB_GENRES[r.genres?.[0]?.name]||'Otros',
    duration:Number(type==='tv'?r.episode_run_time?.[0]:r.runtime)||0,
    rating:Math.round(Number(r.vote_average||0)*10)/10,
    tmdbId:r.id,type
  }});
}
// Backfill TMDB metadata in small durable batches, without per-movie admin clicks.
const METADATA_TV_ALIASES=new Map([
  ['invencible',['invincible']],
  ['invincible',['invencible']]
]);
// Busca en TMDB con varias variantes del nombre y en español + inglés a la vez.
// Devuelve los candidatos ordenados y, si es seguro, la decisión de coincidencia.
async function tmdbCandidates(env,type,parsed,{exhaustive=false}={}){
  const pool=new Map();let ok=0,failed=0,firstRelevantId=null,lastError=null;
  const yearKey=type==='tv'?'first_air_date_year':'year';
  const run=async(query,language,extra={})=>{
    const r=await tmdbGet(env,'search/'+type,{query,language,include_adult:'false',page:1,...extra});
    if(r instanceof Response){failed++;lastError=r;return null;}
    ok++;
    for(const x of r.results||[]){
      if(x.adult||!Number.isSafeInteger(Number(x.id)))continue;
      const names=[type==='tv'?x.name:x.title,type==='tv'?x.original_name:x.original_title];
      const e=pool.get(x.id);
      if(!e)pool.set(x.id,{item:x,names,lang:language});
      else{e.names.push(...names);if(language==='es-ES'&&e.lang!=='es-ES'){e.item=x;e.lang=language;}}
    }
    return r;
  };
  if(type==='tv'){
    for(const alias of METADATA_TV_ALIASES.get(normTitle(parsed.name))||[]){
      if(!parsed.queries.some(q=>q.norm===normTitle(alias)))parsed.queries.push({q:alias,norm:normTitle(alias),weight:1});
    }
  }
  const evaluate=()=>{
    const ranked=rankCandidates(parsed,type,[...pool.values()]);
    return {ranked,decision:decideMatch(parsed,ranked,{yearFiltered:!!parsed.year,firstRelevantId})};
  };
  const q0=parsed.queries[0].q;
  if(parsed.year){
    const [es]=await Promise.all([run(q0,'es-ES',{[yearKey]:parsed.year}),run(q0,'en-US',{[yearKey]:parsed.year}),run(q0,'es-ES')]);
    firstRelevantId=es?.results?.[0]?.id??null;
  }else await Promise.all([run(q0,'es-ES'),run(q0,'en-US')]);
  let result=evaluate();
  if(exhaustive||!result.decision.match){
    // Variantes: sin subtítulo, título alternativo entre paréntesis, con el año como parte del nombre…
    const extras=parsed.queries.slice(1,exhaustive?4:3);
    for(const q of extras)await Promise.all([run(q.q,'es-ES'),run(q.q,'en-US')]);
    if(extras.length)result=evaluate();
  }
  if(!ok)return lastError||fail('TMDB no respondió.',502);
  return {...result,calls:ok+failed};
}
function metadataPayloadFromTmdb(r,type){
  const name=type==='tv'?r.name:r.title;
  return {
    title:String(name||'').slice(0,150),
    genre:TMDB_GENRES[r.genres?.[0]?.name]||'Otros',
    year:((type==='tv'?r.first_air_date:r.release_date)||'').slice(0,4),
    description:String(r.overview||'').slice(0,750),
    poster:safeTmdbImage(r.poster_path),backdrop:safeTmdbBackdrop(r.backdrop_path),
    rating:Math.round((Number(r.vote_average)||0)*10)/10,
    duration:Number(type==='tv'?r.episode_run_time?.[0]:r.runtime)||0
  };
}
function metadataTargets(rows){
  const map=new Map();
  for(const x of rows){
    const key=metadataKey(x);
    if(!map.has(key))map.set(key,{key,type:x.seriesName?'tv':'movie',name:x.seriesName||x.title,year:x.year||'',path:x.path||'',fileId:x.fileId,seriesName:x.seriesName});
  }
  return [...map.values()];
}
async function metadataApply(db,target,payload){
  const genre=payload.genre||'Otros',year=payload.year||'',description=payload.description||'',poster=payload.poster||'';
  if(target.type==='tv'){
    return db.prepare('UPDATE catalog SET genre=?,year=?,description=?,poster=? WHERE LOWER(TRIM(series_name))=LOWER(TRIM(?))').bind(genre,year,description,poster,target.seriesName).run();
  }
  return db.prepare('UPDATE catalog SET title=?,genre=?,year=?,description=?,poster=? WHERE file_id=? AND series_name=?')
    .bind(payload.title||target.name,genre,year,description,poster,target.fileId,'').run();
}
async function metadataStatus(db,env){
  await metadataTable(db);
  const all=(await db.prepare('SELECT file_id AS fileId,series_name AS seriesName,title,year,path FROM catalog').all()).results||[];
  const statuses=await metadataRows(db),targets=metadataTargets(all);
  const counts={total:targets.length,completed:0,manual:0,skipped:0,review:0,pending:0,working:0};
  const metadataMap=new Map(statuses.map(x=>[x.item_key,x]));
  const currentTs=now();
  for(const item of targets){
    const m=metadataMap.get(item.key);
    if(!m){counts.pending++;continue;}
    if(m.status==='auto')counts.completed++;
    else if(m.status==='manual')counts.manual++;
    else if(m.status==='skipped')counts.skipped++;
    else if(m.status==='review'&&!staleMetadataReview(m))counts.review++;
    else if(staleMetadataReview(m))counts.pending++;
    else if((m.status==='retry'&&m.checked_at<currentTs-600)||(m.status==='working'&&m.checked_at<currentTs-240))counts.pending++;
    else if(m.status==='retry'||m.status==='working')counts.working++;
    else counts.pending++;
  }
  let backgroundsPending=0;
  for(const x of targets){
    const state=metadataMap.get(x.key);
    if(!state?.tmdb_id)continue;
    let payload={};try{payload=JSON.parse(state.payload_json||'{}');}catch{}
    if(!payload.backdrop&&!payload.backdropChecked)backgroundsPending++;
  }
  const episodeRows=(await db.prepare("SELECT file_id AS fileId,series_name AS seriesName,title,path FROM catalog WHERE series_name!=''").all()).results||[];
  const savedEps=new Map((await episodeMetadataRows(db)).map(x=>[x.fileId,x]));
  let episodesPending=0;
  for(const m of episodeRows){
    const match=metadataMap.get(metadataKey(m)),saved=savedEps.get(m.fileId);
    if(match?.tmdb_id&&episodeNumbers(m)&&(!saved||!saved.episodeTitle))episodesPending++;
  }
  return {configured:!!env.TMDB_READ_ACCESS_TOKEN,...counts,backgroundsPending,episodesPending};
}
// Resumen compacto de un candidato de TMDB para mostrarlo en la cola de revisión.
function metadataSuggestion(c,type){
  return {
    id:c.id,title:String((type==='tv'?c.item.name:c.item.title)||'').slice(0,150),year:c.release||'',
    poster:safeTmdbImage(c.item.poster_path),sim:Math.round(Math.min(1,Math.max(0,c.sim))*100),
    description:String(c.item.overview||'').slice(0,160)
  };
}
async function metadataSweep(db,env,limit=5){
  if(!env.TMDB_READ_ACCESS_TOKEN)return {configured:false,processed:0,...await metadataStatus(db,env)};
  await metadataTable(db);
  const all=(await db.prepare('SELECT file_id AS fileId,series_name AS seriesName,title,year,path FROM catalog ORDER BY updated_at DESC').all()).results||[];
  const statuses=new Map((await metadataRows(db)).map(x=>[x.item_key,x]));
  const pending=metadataTargets(all).filter(item=>{
    const row=statuses.get(item.key);
    if(!row)return true;
    if(staleMetadataReview(row))return true;
    return (row.status==='retry'&&row.checked_at<now()-600)||
      (row.status==='working'&&row.checked_at<now()-240);
  });
  let processed=0,completed=0,review=0,errors=0;
  for(const item of pending.slice(0,Math.max(1,Math.min(6,limit)))){
    const claimed=await db.prepare(
      "INSERT INTO metadata_match(item_key,status,checked_at) VALUES(?,'working',?) ON CONFLICT(item_key) DO UPDATE SET status='working',checked_at=excluded.checked_at WHERE (metadata_match.status IN ('working','retry') AND metadata_match.checked_at < ?) OR metadata_match.status='review'"
    ).bind(item.key,now(),now()-240).run();
    if(!claimed.meta?.changes)continue;
    let state='review',payload={},tmdbId=null;
    try{
      const parsed=parseMediaName(item.name,{series:item.type==='tv',path:item.path});
      // El año del nombre manda; el del catálogo solo se usa si el nombre no trae ninguno.
      if(!parsed.year&&/^(?:19|20)\d{2}$/.test(String(item.year||'')))parsed.year=String(item.year);
      const found=await tmdbCandidates(env,item.type,parsed);
      if(found instanceof Response)throw Error('TMDB unavailable');
      const result=found.decision.match;
      if(result){
        const data=await tmdbGet(env,item.type+'/'+result.id);
        if(data instanceof Response)throw Error('TMDB details unavailable');
        payload=metadataPayloadFromTmdb(data,item.type);tmdbId=data.id;
        // TMDB a veces no tiene sinopsis en español: se completa con la versión internacional.
        if(!payload.description){
          const intl=await tmdbGet(env,item.type+'/'+result.id,{language:'en-US'});
          if(!(intl instanceof Response))payload.description=String(intl.overview||'').slice(0,750);
        }
        payload.matchedBy=found.decision.reason;
        // Respect meaningful pre-existing editorial data. Automatic matching
        // fills missing fields; it doesn't silently replace custom artwork.
        const old=item.type==='tv'
          ?await db.prepare('SELECT title,genre,year,description,poster FROM catalog WHERE series_name=? LIMIT 1').bind(item.seriesName).first()
          :await db.prepare("SELECT title,genre,year,description,poster FROM catalog WHERE file_id=? AND series_name='' LIMIT 1").bind(item.fileId).first();
        if(old){
          if(old.genre&&old.genre!=='Otros')payload.genre=old.genre;
          if(old.year)payload.year=old.year;
          if(old.description)payload.description=old.description;
          if(old.poster)payload.poster=old.poster;
          if(item.type==='movie'&&(old.poster||old.description))payload.title=old.title;
        }
        await metadataApply(db,item,payload);
        state='auto';completed++;
      }else{
        // Sin coincidencia segura: se guardan los mejores candidatos para elegir con un clic.
        const suggestions=topSuggestions(found.ranked,5).map(c=>metadataSuggestion({...c,id:c.id,item:c.item},item.type));
        payload={matchRev:METADATA_MATCH_VERSION,query:parsed.name,year:parsed.year,suggestions};
        review++;
      }
    }catch{state='retry';errors++;}
    await db.prepare('UPDATE metadata_match SET status=?,tmdb_id=?,payload_json=?,checked_at=? WHERE item_key=? AND status=?')
      .bind(state,tmdbId,JSON.stringify(payload),now(),item.key,'working').run();
    processed++;
  }
  return {...await metadataStatus(db,env),processed,matched:completed,needsReview:review,errors};
}
// Cola de revisión: todos los títulos sin coincidencia segura, con sugerencias listas para aceptar.
async function metadataReviewList(db){
  await metadataTable(db);
  const [all,rows]=await Promise.all([
    db.prepare('SELECT file_id AS fileId,series_name AS seriesName,title,year,path FROM catalog ORDER BY title').all().then(r=>r.results||[]),
    metadataRows(db)
  ]);
  const byKey=new Map(rows.map(x=>[x.item_key,x]));
  const counts=new Map();
  for(const x of all)counts.set(metadataKey(x),(counts.get(metadataKey(x))||0)+1);
  const items=[];let searching=0;
  for(const t of metadataTargets(all)){
    const row=byKey.get(t.key);
    if(!row||['working','retry'].includes(row.status)||staleMetadataReview(row)){searching++;continue;}
    if(row.status!=='review')continue;
    let payload={};try{payload=JSON.parse(row.payload_json||'{}');}catch{}
    const parsed=parseMediaName(t.name,{series:t.type==='tv',path:t.path});
    items.push({
      key:t.key,type:t.type,name:t.name,seriesName:t.seriesName||'',
      detected:parsed.display,query:payload.query||parsed.name,year:payload.year||parsed.year||'',
      files:counts.get(t.key)||1,path:t.path||'',
      suggestions:Array.isArray(payload.suggestions)?payload.suggestions.slice(0,5):[]
    });
  }
  items.sort((a,b)=>(b.suggestions[0]?.sim||0)-(a.suggestions[0]?.sim||0)||a.name.localeCompare(b.name,'es'));
  return json({items,searching});
}
// Acepta una ficha de TMDB para un título (un clic desde la cola de revisión o desde la búsqueda).
async function metadataAccept(db,env,req){
  const x=await input(req),itemKey=String(x.key||''),tmdbId=Number(x.tmdbId);
  if(!/^(movie:[A-Za-z0-9_-]{10,150}|tv:.{1,180})$/.test(itemKey))return fail('Selecciona una película o serie válida.',400);
  if(!Number.isSafeInteger(tmdbId)||tmdbId<=0)return fail('Ficha de TMDB inválida.',400);
  await metadataTable(db);
  const isTv=itemKey.startsWith('tv:');
  const found=isTv
    ?await db.prepare('SELECT title,series_name AS seriesName,file_id AS fileId FROM catalog WHERE LOWER(TRIM(series_name))=LOWER(TRIM(?)) LIMIT 1').bind(String(x.seriesName||itemKey.slice(3))).first()
    :await db.prepare("SELECT title,series_name AS seriesName,file_id AS fileId FROM catalog WHERE file_id=? AND series_name='' LIMIT 1").bind(itemKey.slice(6)).first();
  if(!found||metadataKey(found)!==itemKey)return fail('La película o serie ya no existe.',404);
  const type=isTv?'tv':'movie';
  const data=await tmdbGet(env,type+'/'+tmdbId);
  if(data instanceof Response)return data;
  const payload=metadataPayloadFromTmdb(data,type);
  if(!payload.description){
    const intl=await tmdbGet(env,type+'/'+tmdbId,{language:'en-US'});
    if(!(intl instanceof Response))payload.description=String(intl.overview||'').slice(0,750);
  }
  payload.matchedBy='manual';
  await metadataApply(db,{type,fileId:found.fileId,seriesName:found.seriesName,name:found.title},payload);
  await db.prepare(
    "INSERT INTO metadata_match(item_key,status,tmdb_id,payload_json,checked_at) VALUES(?,'manual',?,?,?) ON CONFLICT(item_key) DO UPDATE SET status='manual',tmdb_id=excluded.tmdb_id,payload_json=excluded.payload_json,checked_at=excluded.checked_at"
  ).bind(itemKey,tmdbId,JSON.stringify(payload),now()).run();
  return json({ok:true,title:payload.title});
}
// Marca un título como "sin ficha en TMDB" (videos caseros, contenido propio): sale de la cola de revisión.
async function metadataDismiss(db,req){
  const x=await input(req),itemKey=String(x.key||'');
  if(!/^(movie:[A-Za-z0-9_-]{10,150}|tv:.{1,180})$/.test(itemKey))return fail('Elemento no válido.',400);
  await metadataTable(db);
  await db.prepare(
    "INSERT INTO metadata_match(item_key,status,tmdb_id,payload_json,checked_at) VALUES(?,'skipped',NULL,'{}',?) ON CONFLICT(item_key) DO UPDATE SET status='skipped',tmdb_id=NULL,payload_json='{}',checked_at=excluded.checked_at"
  ).bind(itemKey,now()).run();
  return json({ok:true});
}
async function metadataSaveManual(db,req){
  const x=await input(req),itemKey=String(x.key||'');
  if(!/^(movie:[A-Za-z0-9_-]{10,150}|tv:.{1,180})$/.test(itemKey))return fail('Selecciona una película o serie válida.',400);
  await metadataTable(db);
  const isTv=itemKey.startsWith('tv:');
  const group=isTv?String(x.seriesName||''):null;
  const fileId=isTv?null:itemKey.slice(6);
  const found=isTv
    ?await db.prepare('SELECT title,series_name AS seriesName,file_id AS fileId FROM catalog WHERE LOWER(TRIM(series_name))=LOWER(TRIM(?)) LIMIT 1').bind(group).first()
    :await db.prepare("SELECT title,series_name AS seriesName,file_id AS fileId FROM catalog WHERE file_id=? AND series_name='' LIMIT 1").bind(fileId).first();
  if(!found||Boolean(found.seriesName)!==isTv||metadataKey(found)!==itemKey)return fail('La película o serie ya no existe.',404);
  const validGenres=['Acción','Ciencia ficción','Drama','Suspenso','Documental','Animación','Comedia','Terror','Otros'];
  if(!validGenres.includes(x.genre))return fail('Género no válido.',400);
  if(x.year&&!/^\d{4}$/.test(x.year))return fail('Año no válido.',400);
  if(typeof x.description!=='string'||x.description.length>750)return fail('Sinopsis demasiado larga.',400);
  if(typeof x.poster!=='string'||x.poster.length>1000||(x.poster&&!/^https:\/\//i.test(x.poster)))return fail('Portada HTTPS inválida.',400);
  if(typeof x.title!=='string'||!x.title.trim()||x.title.length>150)return fail('Título inválido.',400);
  const payload={
    title:String(x.title||'').trim()|| (isTv?found.seriesName:found.title),genre:x.genre,
    year:String(x.year||''),description:x.description,poster:x.poster,backdrop:typeof x.backdrop==='string'&&x.backdrop.startsWith('https://')?x.backdrop.slice(0,1000):'',
    rating:Math.max(0,Math.min(10,Number(x.rating)||0)),duration:Math.max(0,Math.min(600,Number(x.duration)||0))
  };
  await metadataApply(db,{type:isTv?'tv':'movie',fileId,seriesName:found.seriesName,name:found.title},payload);
  await db.prepare(
    "INSERT INTO metadata_match(item_key,status,tmdb_id,payload_json,checked_at) VALUES(?,'manual',?,?,?) ON CONFLICT(item_key) DO UPDATE SET status='manual',tmdb_id=excluded.tmdb_id,payload_json=excluded.payload_json,checked_at=excluded.checked_at"
  ).bind(itemKey,Number.isSafeInteger(x.tmdbId)&&x.tmdbId>0?x.tmdbId:null,JSON.stringify(payload),now()).run();
  return json({ok:true,affected:isTv?'series':'movie'});
}

// Series episode metadata is stored independently from Google Drive filenames.
async function episodeTable(db){
  await db.prepare("CREATE TABLE IF NOT EXISTS episode_metadata (file_id TEXT PRIMARY KEY, series_id INTEGER, season_no INTEGER NOT NULL, episode_no INTEGER NOT NULL, title TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '', still TEXT NOT NULL DEFAULT '', manual INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL)").run();
}
function episodeNumbers(m){
  const filename=String(m.title||''),path=String(m.path||'');
  const txt=(path+' / '+filename).replace(/[._-]/g,' ');
  // e.g. S01E02 / T1E02 / 1x02, including compound two-episode packs.
  let found=/(?:^|[^\p{L}\p{N}])(?:S|T)\s*(\d{1,2})\s*E\s*(\d{1,3})(?!\d)/iu.exec(txt)||
    /(?:^|[^\d])(\d{1,2})\s*x\s*(\d{1,3})(?!\d)/i.exec(txt);
  if(found)return {season:Number(found[1]),episode:Number(found[2])};
  const folder=/(?:temporada|season|temp|seas|s)\s*0*(\d{1,2})(?!\d)/i.exec(path);
  const episode=/(?:episodio|episode|capitulo|capítulo|cap|ep)\s*0*(\d{1,3})(?!\d)/i.exec(filename);
  if(folder&&episode)return {season:Number(folder[1]),episode:Number(episode[1])};
  // Pure sequential numeric filenames under an explicitly named season folder.
  const numeric=/^\s*0*(\d{1,3})(?:\s|$)/.exec(filename);
  if(folder&&numeric)return {season:Number(folder[1]),episode:Number(numeric[1])};
  return null;
}
async function episodeMetadataRows(db){
  try{return (await db.prepare('SELECT file_id AS fileId,series_id AS seriesId,season_no AS season,episode_no AS episode,title AS episodeTitle,description AS episodeDescription,still AS episodeStill,manual FROM episode_metadata').all()).results||[];}
  catch{return [];}
}
async function syncEpisodeMetadata(db,env,limit=2){
  if(!env.TMDB_READ_ACCESS_TOKEN)return {synced:0,pending:0};
  await episodeTable(db);
  const [rows,matches,existing]=await Promise.all([
    db.prepare("SELECT file_id AS fileId,series_name AS seriesName,title,path FROM catalog WHERE series_name!=''").all(),
    metadataRows(db),episodeMetadataRows(db)
  ]);
  const ids=new Map(matches.filter(x=>x.tmdb_id&&(x.status==='auto'||x.status==='manual')).map(x=>[x.item_key,Number(x.tmdb_id)]));
  const saved=new Map(existing.map(x=>[x.fileId,x]));
  const batches=new Map();
  for(const m of rows.results||[]){
    const tvId=ids.get(metadataKey(m));if(!tvId)continue;
    const parts=episodeNumbers(m);
    if(!parts||parts.episode<1||parts.episode>500||parts.season<0||parts.season>80)continue;
    const previous=saved.get(m.fileId);
    if(previous?.manual||previous?.episodeTitle)continue;
    const key=tvId+':'+parts.season;
    if(!batches.has(key))batches.set(key,{tvId,season:parts.season,files:[]});
    batches.get(key).files.push({...m,...parts});
  }
  let synced=0,errors=0;
  for(const batch of [...batches.values()].slice(0,Math.max(1,Math.min(limit,3)))){
    const data=await tmdbGet(env,'tv/'+batch.tvId+'/season/'+batch.season);
    if(data instanceof Response){errors++;continue;}
    // TMDB sometimes has no Spanish translation for a specific episode.
    // Fall back to original/English metadata rather than inventing a synopsis.
    let international=null;
    if(!(data.episodes||[]).length||(data.episodes||[]).some(x=>!x.overview||!x.name)){
      const alternate=await tmdbGet(env,'tv/'+batch.tvId+'/season/'+batch.season,{language:'en-US'});
      if(!(alternate instanceof Response))international=new Map((alternate.episodes||[]).map(x=>[Number(x.episode_number),x]));
    }
    const episodes=new Map((data.episodes||[]).map(x=>[Number(x.episode_number),x]));
    const stmts=[];
    for(const file of batch.files){
      const localized=episodes.get(file.episode);
      const other=international?.get(file.episode);
      const ep=localized||other;
      if(!ep)continue; // No TMDB entry: retain original filename and retry later.
      stmts.push(db.prepare(
        "INSERT INTO episode_metadata(file_id,series_id,season_no,episode_no,title,description,still,manual,updated_at) VALUES(?,?,?,?,?,?,?,0,?) ON CONFLICT(file_id) DO UPDATE SET series_id=excluded.series_id,season_no=excluded.season_no,episode_no=excluded.episode_no,title=excluded.title,description=excluded.description,still=excluded.still,updated_at=excluded.updated_at WHERE episode_metadata.manual=0 AND episode_metadata.title=''"
      ).bind(file.fileId,batch.tvId,file.season,file.episode,
        String(ep.name||other?.name||'').slice(0,150),
        String(ep.overview||other?.overview||'').slice(0,1200),
        typeof ep.still_path==='string'&&/^\/[a-zA-Z0-9_.-]+$/.test(ep.still_path)?TMDB_STILL+ep.still_path:
          typeof other?.still_path==='string'&&/^\/[a-zA-Z0-9_.-]+$/.test(other.still_path)?TMDB_STILL+other.still_path:'',
        now()));
    }
    if(stmts.length){await db.batch(stmts);synced+=stmts.length;}
  }
  return {synced,pending:batches.size,errors};
}
async function saveEpisodeMetadata(db,req){
  const x=await input(req);
  const fileId=String(x.fileId||'');
  if(!/^[A-Za-z0-9_-]{10,150}$/.test(fileId))return fail('Archivo incorrecto.',400);
  const found=await db.prepare("SELECT file_id,series_name FROM catalog WHERE file_id=? AND series_name!='' LIMIT 1").bind(fileId).first();
  if(!found)return fail('Este episodio no existe en tu catálogo.',404);
  const title=String(x.title||'').trim(),description=String(x.description||'').trim();
  if(!title||title.length>150||description.length>1200)return fail('Revisa el nombre o la sinopsis.',400);
  await episodeTable(db);
  const existing=await db.prepare('SELECT season_no,episode_no,series_id,still FROM episode_metadata WHERE file_id=?').bind(fileId).first();
  const parts=existing?{season:existing.season_no,episode:existing.episode_no}:episodeNumbers({title:x.filename||'',path:x.path||''})||{season:0,episode:0};
  await db.prepare(
    "INSERT INTO episode_metadata(file_id,series_id,season_no,episode_no,title,description,still,manual,updated_at) VALUES(?,?,?,?,?,?,?,1,?) ON CONFLICT(file_id) DO UPDATE SET title=excluded.title,description=excluded.description,manual=1,updated_at=excluded.updated_at"
  ).bind(fileId,existing?.series_id||null,parts.season,parts.episode,title,description,existing?.still||'',now()).run();
  return json({ok:true});
}
async function refreshBackdropMetadata(db,env,limit=3){
  if(!env.TMDB_READ_ACCESS_TOKEN)return {updated:0};
  const rows=(await metadataRows(db)).filter(x=>x.tmdb_id&&(x.status==='auto'||x.status==='manual'));
  let updated=0;
  for(const row of rows){
    let data={};try{data=JSON.parse(row.payload_json||'{}');}catch{}
    if(data.backdrop||data.backdropChecked)continue;
    const type=row.item_key.startsWith('tv:')?'tv':'movie';
    const r=await tmdbGet(env,type+'/'+row.tmdb_id);
    if(r instanceof Response)continue;
    data.backdrop=safeTmdbBackdrop(r.backdrop_path);
    data.backdropChecked=true;
    await db.prepare('UPDATE metadata_match SET payload_json=? WHERE item_key=? AND tmdb_id=?').bind(JSON.stringify(data),row.item_key,row.tmdb_id).run();
    updated++;
    if(updated>=limit)break;
  }
  return {updated};
}
async function metadataRetry(db,req){
  const body=await input(req),key=String(body.key||'');
  await metadataTable(db);
  // Reintentar todos los títulos pendientes de revisión (no toca fichas aceptadas ni manuales).
  if(body.all===true){await db.prepare("DELETE FROM metadata_match WHERE status IN ('review','skipped')").run();return json({ok:true});}
  if(!/^(movie:[A-Za-z0-9_-]{10,150}|tv:.{1,180})$/.test(key))return fail('Elemento no válido.',400);
  await db.prepare('DELETE FROM metadata_match WHERE item_key=?').bind(key).run();
  return json({ok:true});
}
async function hmac(env,s){const k=await crypto.subtle.importKey('raw',enc.encode(env.STREAM_SIGNING_KEY),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);return b64url(new Uint8Array(await crypto.subtle.sign('HMAC',k,enc.encode(s))));}
async function signStream(db,env,id,url){if(!env.GOOGLE_CLIENT_ID||!env.GOOGLE_CLIENT_SECRET||!env.GOOGLE_REFRESH_TOKEN||!env.STREAM_SIGNING_KEY)return fail('El administrador aún no ha configurado la reproducción privada.',503);const m=await db.prepare('SELECT id FROM catalog WHERE id=?').bind(id).first();if(!m)return fail('Película no encontrada',404);const expires=now()+4*3600;const signature=await hmac(env,`${id}:${expires}`);return json({url:`${url.origin}/api/media/${encodeURIComponent(id)}?expires=${expires}&signature=${signature}`,expiresAt:expires});}
let cachedDriveToken={accessToken:'',expiresAt:0,key:''};
let pendingDriveToken=null;
async function getDriveAccessToken(env){
  const cacheKey=env.GOOGLE_CLIENT_ID+':'+env.GOOGLE_REFRESH_TOKEN.slice(-12);
  if(cachedDriveToken.accessToken&&cachedDriveToken.key===cacheKey&&cachedDriveToken.expiresAt>now()+60){
    return cachedDriveToken.accessToken;
  }
  if(pendingDriveToken)return pendingDriveToken;
  pendingDriveToken=(async()=>{
    const body=new URLSearchParams({client_id:env.GOOGLE_CLIENT_ID,client_secret:env.GOOGLE_CLIENT_SECRET,refresh_token:env.GOOGLE_REFRESH_TOKEN,grant_type:'refresh_token'});
    const r=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body});
    if(!r.ok)throw new HttpError(502,'No se pudo renovar el acceso privado a Google Drive.');
    const t=await r.json();
    if(!t.access_token)throw new HttpError(502,'Google no autorizó el acceso.');
    const ttl=Math.max(120,Math.min(3600,Number(t.expires_in)||3500));
    cachedDriveToken={accessToken:t.access_token,expiresAt:now()+ttl,key:cacheKey};
    return t.access_token;
  })().finally(()=>{pendingDriveToken=null;});
  return pendingDriveToken;
}
async function playMedia(req,env,db,id,url){
  if(!env.GOOGLE_CLIENT_ID||!env.GOOGLE_CLIENT_SECRET||!env.GOOGLE_REFRESH_TOKEN||!env.STREAM_SIGNING_KEY)return fail('Servidor de reproducción no configurado.',503);
  const exp=Number(url.searchParams.get('expires'));
  const sig=url.searchParams.get('signature')||'';
  if(!Number.isInteger(exp)||exp<now()||exp>now()+4*3600+60||sig.length<40)return fail('Enlace de reproducción no válido o caducado.',403);
  const expected=await hmac(env,`${id}:${exp}`);
  if(!timingSafeEqualStr(expected,sig))return fail('Firma inválida.',403);
  const m=await db.prepare('SELECT file_id FROM catalog WHERE id=?').bind(id).first();
  if(!m)return fail('Película inexistente.',404);
  let accessToken=await getDriveAccessToken(env);
  const mediaUrl=`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(m.file_id)}?alt=media`;
  const range=req.headers.get('Range');
  const fetchUpstream=tok=>{const gh=new Headers({Authorization:'Bearer '+tok});if(range)gh.set('Range',range);return fetch(mediaUrl,{headers:gh,method:req.method});};
  let upstream=await fetchUpstream(accessToken);
  if(upstream.status===401){
    cachedDriveToken={accessToken:'',expiresAt:0,key:''};
    accessToken=await getDriveAccessToken(env);
    upstream=await fetchUpstream(accessToken);
  }
  if(!upstream.ok && upstream.status!==206)return fail(`Google Drive no pudo enviar este archivo (${upstream.status}).`,upstream.status===403?403:502);
  const outgoing=new Headers({'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Vary':'Origin','Access-Control-Allow-Origin':env.PAGES_ORIGIN,'Access-Control-Expose-Headers':'Content-Length, Content-Range, Accept-Ranges, Content-Type, ETag'});
  for(const h of ['content-length','content-range','content-type','accept-ranges','etag']){const v=upstream.headers.get(h);if(v)outgoing.set(h,v);}
  outgoing.set('Content-Disposition','inline');
  return new Response(req.method==='HEAD'?null:upstream.body,{status:upstream.status,headers:outgoing});
}
export {loginPassValid,passValid,userValid,timingSafeEqualStr,cors,saveCatalog,metadataStatus,metadataKey,getDriveAccessToken,metadataSweep,metadataReviewList};
export default {async fetch(request,env,ctx){
  const url=new URL(request.url), path=url.pathname;
  if(request.method==='OPTIONS'){if(!checkOrigin(request,env))return fail('Origen no autorizado',403);return new Response(null,{status:204,headers:cors(request,env)});}
  if(!checkOrigin(request,env))return fail('Origen no autorizado',403);
  if(!env.DB)return fail('Base de datos sin configurar.',503);
  try {
    let response;
    if(path==='/api/status' && request.method==='GET'){const a=await env.DB.prepare("SELECT 1 FROM users WHERE role='admin'").first();response=json({ready:!!a,streamingReady:!!(env.GOOGLE_REFRESH_TOKEN&&env.GOOGLE_CLIENT_ID&&env.GOOGLE_CLIENT_SECRET&&env.STREAM_SIGNING_KEY)});}
    else if(path==='/api/setup' && request.method==='POST')response=await setup(env.DB,request,env);
    else if(path==='/api/login' && request.method==='POST')response=await login(env.DB,request);
    else if(path.startsWith('/api/media/') && ['GET','HEAD'].includes(request.method))response=await playMedia(request,env,env.DB,safeDecodeParam(path.slice('/api/media/'.length)),url);
    else {
      const me=await getUser(request,env.DB);
      if(!me)response=fail('Inicia sesión.',401);
      else if(path==='/api/me' && request.method==='GET')response=json({user:publicUser(me)});
      else if(path==='/api/logout' && request.method==='POST'){await env.DB.prepare('DELETE FROM sessions WHERE token_hash=?').bind(me.token_hash).run();response=json({ok:true});}
      else if(path==='/api/catalog' && request.method==='GET')response=await getCatalog(env.DB);
      else if(path==='/api/suggestions' && request.method==='GET'){await ensureSuggestionTable(env.DB);response=await ownSuggestions(env.DB,me);}
      else if(path==='/api/suggestions' && request.method==='POST'){await ensureSuggestionTable(env.DB);response=await submitSuggestion(env.DB,request,me);}
      else if(path==='/api/watch/progress' && ['GET','POST'].includes(request.method)){await ensureWatchTables(env.DB);response=await watchProgress(env.DB,request,me);}
      else if(path==='/api/watch/event' && request.method==='POST'){await ensureWatchTables(env.DB);response=await recordWatchEvent(env.DB,request,me);}
      else if(path.startsWith('/api/play/') && request.method==='POST')response=await signStream(env.DB,env,safeDecodeParam(path.slice('/api/play/'.length)),url);
      else if(me.role!=='admin')response=fail('Solo para el administrador.',403);
      else if(path==='/api/admin/suggestions' && request.method==='GET'){await ensureSuggestionTable(env.DB);response=await listSuggestions(env.DB);}
      else if(/^\/api\/admin\/suggestions\/\d+$/.test(path)&&request.method==='PATCH'){await ensureSuggestionTable(env.DB);response=await updateSuggestion(env.DB,request,Number(path.split('/').pop()));}
      else if(path==='/api/admin/activity' && request.method==='GET'){await ensureWatchTables(env.DB);response=await adminActivity(env.DB,request);}
      else if(path==='/api/admin/metadata/search' && request.method==='GET')response=await searchMetadata(request,env);
      else if(path==='/api/admin/metadata/details' && request.method==='GET')response=await metadataDetails(request,env);
      else if(path==='/api/admin/users' && request.method==='GET')response=await users(env.DB);
      else if(path==='/api/admin/users' && request.method==='POST')response=await createUser(env.DB,request);
      else if(/^\/api\/admin\/users\/\d+$/.test(path)&&request.method==='DELETE')response=await deleteUser(env.DB,me,Number(path.split('/').pop()));
      else if(/^\/api\/admin\/users\/\d+$/.test(path)&&request.method==='PATCH')response=await updateUser(env.DB,request,me,Number(path.split('/').pop()));
      else if(path==='/api/admin/metadata/status' && request.method==='GET')response=json(await metadataStatus(env.DB,env));
      else if(path==='/api/admin/metadata/sync' && request.method==='POST'){
        const summary=await metadataSweep(env.DB,env,5);
        const episodes=await syncEpisodeMetadata(env.DB,env,1);
        const backdrops=await refreshBackdropMetadata(env.DB,env,2);
        response=json({...summary,episodes,backdrops});
      }
      else if(path==='/api/admin/metadata/item' && request.method==='PATCH'){
        response=await metadataSaveManual(env.DB,request);
        if(response.ok&&env.TMDB_READ_ACCESS_TOKEN)ctx.waitUntil((async()=>{
          await syncEpisodeMetadata(env.DB,env,1);
          await refreshBackdropMetadata(env.DB,env,1);
        })().catch(e=>console.error('Episode metadata after manual match:',e)));
      }
      else if(path==='/api/admin/metadata/episode' && request.method==='PATCH')response=await saveEpisodeMetadata(env.DB,request);
      else if(path==='/api/admin/metadata/retry' && request.method==='POST')response=await metadataRetry(env.DB,request);
      else if(path==='/api/admin/metadata/review' && request.method==='GET')response=await metadataReviewList(env.DB);
      else if(path==='/api/admin/metadata/accept' && request.method==='POST'){
        response=await metadataAccept(env.DB,env,request);
        if(response.ok&&env.TMDB_READ_ACCESS_TOKEN)ctx.waitUntil((async()=>{
          await syncEpisodeMetadata(env.DB,env,1);
          await refreshBackdropMetadata(env.DB,env,1);
        })().catch(e=>console.error('Episode metadata after accept:',e)));
      }
      else if(path==='/api/admin/metadata/dismiss' && request.method==='POST')response=await metadataDismiss(env.DB,request);
      else if(path==='/api/admin/catalog' && request.method==='PUT'){
        response=await saveCatalog(env.DB,request);
        if(response.ok&&env.TMDB_READ_ACCESS_TOKEN)ctx.waitUntil((async()=>{
          await metadataSweep(env.DB,env,4);
          await syncEpisodeMetadata(env.DB,env,1);
          await refreshBackdropMetadata(env.DB,env,2);
        })().catch(e=>console.error('TMDB sweep:',e)));
      }
      else response=fail('Ruta no encontrada',404);
    }
    const headers=new Headers(response.headers);for(const [k,v] of Object.entries(cors(request,env)))headers.set(k,v);
    return new Response(response.body,{status:response.status,headers});
  } catch(e) {
    if(e instanceof HttpError)return json({error:e.message},e.status,cors(request,env));
    console.error('NOCTRA2 request error at '+path+':',e);
    return json({error:'No se pudo completar la solicitud.'},500,cors(request,env));
  }
},
async scheduled(event,env,ctx){
  if(!env.DB)return;
  ctx.waitUntil((async()=>{
    await env.DB.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(now()).run();
    if(!env.TMDB_READ_ACCESS_TOKEN)return;
    await metadataSweep(env.DB,env,5);
    await syncEpisodeMetadata(env.DB,env,2);
    await refreshBackdropMetadata(env.DB,env,3);
  })().catch(e=>console.error('Metadata scheduled sweep:',e)));
}};
