'use strict';
/* ANTOO · Catálogo: secciones, búsqueda, filtros, portada del inicio y ficha de cada película.
 * Es un guion clásico: sus funciones y variables son globales y las usan drive.js, ux.js y routes.js. */
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const KEY='noctra.catalog.v1';
let movies=[],page='home',editing=null,active=null,storageOK=true;
function esc(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function driveId(s){try{const u=new URL(s);if(u.protocol!=='https:'||u.hostname!=='drive.google.com')return null;const id=u.pathname.match(/^\/file\/d\/([\w-]+)(?:\/|$)/)?.[1]||(u.pathname==='/open'?u.searchParams.get('id'):null);return id&&/^[\w-]{10,}$/.test(id)?id:null;}catch{return null;}}
// Búsqueda: ignora tildes y mayúsculas; cada palabra debe aparecer en el título, género, año o (si tiene 4+ letras) la sinopsis.
function searchNorm(s){return String(s??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('es');}
const searchWords=term=>searchNorm(term).split(/\s+/).filter(Boolean);
// El texto de cada título se prepara una vez, y se rehace solo si cambian sus datos: así escribir va fluido con miles de títulos.
const searchable=new WeakMap();
function matchesWords(m,words){
 if(!words.length)return true;
 const title=[m.title,m.seriesTitle,m.seriesName,m.episodeTitle,m.genre,m.year].filter(Boolean).join(' '),plot=m.description||'';
 let text=searchable.get(m);
 if(!text||text.title!==title||text.plot!==plot){
  const head=searchNorm(title);
  searchable.set(m,text={title,plot,head,full:head+' '+searchNorm(plot)});
 }
 return words.every(w=>(w.length>=4?text.full:text.head).includes(w));
}
window.antooMatch=(m,term)=>matchesWords(m,searchWords(term));
function posterURL(s){if(!s)return '';try{const u=new URL(s);if(u.protocol!=='https:')return '';if(u.hostname==='image.tmdb.org'){const p=u.pathname.split('/');if(p[1]==='t'&&p[2]==='p'&&['w','h'].includes(p[3]?.[0])&&Number.isFinite(Number(p[3].slice(1))))p[3]='w780';u.pathname=p.join('/');}return u.href;}catch{return '';}}
window.antooPosterHD=posterURL;
function validMovie(m){return m&&typeof m.id==='string'&&typeof m.title==='string'&&m.title.trim()&&m.title.length<=100&&driveId(m.drive)&&Array.isArray(m.variants)&&m.variants.length<=8&&m.variants.every(v=>v&&typeof v.label==='string'&&v.label.length<=40&&driveId(v.url));}
try{const data=JSON.parse(localStorage.getItem(KEY)||'[]');if(!Array.isArray(data)||!data.every(validMovie))throw Error('catalog');movies=data;}catch{storageOK=false;setTimeout(()=>toast('No se pudo leer el catálogo guardado en este navegador'),100);}
function persist(){try{localStorage.setItem(KEY,JSON.stringify(movies));storageOK=true;return true;}catch{toast('El navegador no permite guardar. Exporta una copia del catálogo');return false;}}
// En la capa superior del navegador, para que se lea también con una ficha abierta.
function toast(s){
 const box=$('#toast');
 try{box.popover='manual';if(box.matches(':popover-open'))box.hidePopover();box.showPopover();void box.offsetWidth;}catch{}
 box.textContent=s;box.classList.add('show');
 clearTimeout(toast.timer);
 toast.timer=setTimeout(()=>{box.classList.remove('show');toast.timer=setTimeout(()=>{try{box.hidePopover();}catch{}},250);},4000);
}
function dialog(s){$(s).showModal();}
$$('dialog').forEach(d=>{d.addEventListener('click',e=>{if(e.target===d){const r=d.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)d.close();}});});
$$('.close').forEach(b=>b.onclick=()=>b.closest('dialog').close());

/* ───────── Fichas ─────────
 * Una ficha es una película {movie} o una serie entera {series:[episodios], name}. */

// Todo lo que se puede ver: lo publicado y, para quien administra, lo añadido a mano y lo leído de Drive.
function catalogItems(){
 const admin=window.noctraCloud?.user?.role==='admin',seen=new Set();
 return [...(window.noctraCloud?.movies||[]),...(admin?window.noctraScanLibrary||[]:[]),...(admin?movies:[])].filter(m=>{
  const key=m.fileId||driveId(m.drive)||m.id;
  return m.title&&!seen.has(key)&&seen.add(key);
 });
}
function catalogEntries(){
 const list=[],groups=new Map();
 for(const m of catalogItems()){
  if(!m.seriesName){list.push({movie:m});continue;}
  if(!groups.has(m.seriesName)){groups.set(m.seriesName,{series:[],name:m.seriesName});list.push(groups.get(m.seriesName));}
  groups.get(m.seriesName).series.push(m);
 }
 return list;
}
function entryInfo(entry){
 if(entry.movie){
  const m=entry.movie;
  return {key:'m:'+(m.fileId||m.id),title:m.title,year:m.year,rating:Number(m.rating)||0,duration:m.duration,genre:(m.genre||'Otros').trim()||'Otros',
   added:Number(m.added)||0,poster:m.poster,backdrop:m.backdrop,description:m.description,saved:Boolean(m.saved),watched:Boolean(m.watched)};
 }
 const items=entry.series,first=read=>items.map(read).find(Boolean);
 return {key:'s:'+entry.name,title:first(m=>m.seriesTitle)||entry.name,year:first(m=>m.year),rating:Number(first(m=>Number(m.rating)>0&&m.rating))||0,
  duration:first(m=>m.duration),genre:first(m=>m.genre&&m.genre!=='Otros'&&m.genre)||'Otros',added:Math.max(0,...items.map(m=>Number(m.added)||0)),
  poster:first(m=>m.poster),backdrop:first(m=>m.backdrop),description:first(m=>m.description),
  saved:items.some(m=>m.saved),watched:items.every(m=>m.watched)};
}
function openEntry(entry){
 if(entry.series)window.noctraOpenEpisodes?.(entry.name||entry.series[0].seriesName,entry.series);
 else openDetail(entry.movie);
}
window.antooCatalog={items:catalogItems,entries:catalogEntries,info:entryInfo,open:openEntry};

/* ───────── Secciones: Inicio, Películas, Series y Mi lista ───────── */
window.noctraMediaCategory='movies';
const currentSection=()=>page!=='library'?page:window.noctraMediaCategory;
window.noctraSetCategory=kind=>{window.noctraMediaCategory=kind==='series'?'series':'movies';};
function paintNav(){
 const here=currentSection();
 for(const b of $$('.nav, .noctra-mobile-link')){
  const target=b.dataset.mobilePage||b.dataset.kind||b.dataset.page,on=target===here;
  b.classList.toggle('active',on);
  on?b.setAttribute('aria-current','page'):b.removeAttribute('aria-current');
 }
 document.body.classList.toggle('hbo-view-list',here==='list');
 document.body.classList.toggle('hbo-view-series',here==='series');
}
function setPage(next){
 page=next;
 document.body.classList.toggle('library-mode',page!=='home');
 document.body.classList.toggle('antoo-home-page',page==='home');
 document.body.classList.toggle('antoo-section-page',page!=='home');
 render();
 window.scrollTo(0,0);
 window.antooRoutes?.section?.();
}
function openSection(target){
 const searching=Boolean($('#search').value);
 // Pulsar la sección en la que ya estás te lleva arriba.
 if(target===currentSection()&&!searching){window.scrollTo({top:0,behavior:'smooth'});return;}
 const library=target==='movies'||target==='series';
 if(library)window.noctraSetCategory?.(target);
 setSearch('');
 setPage(library?'library':target);
}
window.antooOpenSection=openSection;
$$('.nav').forEach(b=>b.onclick=()=>openSection(b.dataset.kind||b.dataset.page));
$$('.brand').forEach(a=>a.onclick=e=>{e.preventDefault();openSection('home');});

/* ───────── Búsqueda ───────── */
function setSearch(value){
 const input=$('#search');
 if(input.value===value)return;
 input.value=value;
 input.dispatchEvent(new Event('input',{bubbles:true}));
}
window.antooSetSearch=setSearch;
$('#search').addEventListener('input',()=>{
 $('#search-clear').hidden=!$('#search').value;
 render();
 window.scrollTo(0,0);
});
$('#search').addEventListener('keydown',e=>{
 if(e.key==='Enter'){e.preventDefault();if($('#search').value.trim())$('#search').blur();}
 if(e.key==='Escape')$('#search').value?setSearch(''):$('#search').blur();
});
$('#search-clear').onclick=e=>{e.preventDefault();setSearch('');$('#search').focus();};

/* ───────── Películas, Series, Mi lista y resultados ───────── */
// Género, orden y año se recuerdan por perfil, y por separado en Películas y en Series.
let remembered=null;
const filtersKey=()=>'noctra2.ui.'+(window.noctraCloud?.scope||'x');
function filters(){
 if(!remembered){
  try{remembered=JSON.parse(localStorage.getItem(filtersKey())||'{}')||{};}catch{remembered={};}
  // Formato antiguo: un solo juego de filtros, el de Películas.
  if(!remembered.movies&&!remembered.series)remembered={movies:remembered};
 }
 const kind=window.noctraMediaCategory;
 return remembered[kind]={genre:'Todas',sort:'new',year:'',...remembered[kind]};
}
function saveFilter(patch){
 Object.assign(filters(),patch);
 try{localStorage.setItem(filtersKey(),JSON.stringify(remembered));}catch{}
}
function setFilter(patch){saveFilter(patch);render();}
window.antooOpenGenre=name=>{window.noctraSetCategory('movies');saveFilter({genre:name,year:''});openSection('movies');};
$('#sort').onchange=e=>setFilter({sort:e.target.value});
$('#year-filter').onchange=e=>setFilter({year:e.target.value});
$$('#filters [data-genre]').forEach(b=>b.addEventListener('click',()=>setFilter({genre:b.dataset.genre})));

// Pinta los filtros de la sección, solo con los años y géneros que existen en ella, y dice cuáles se aplican.
function syncFilters(pool){
 const wanted=filters(),sel=$('#year-filter');
 const years=[...new Set(pool.map(x=>String(x.info.year||'')).filter(y=>/^\d{4}$/.test(y)))].sort((a,b)=>b-a),key=years.join(',');
 if(sel.dataset.years!==key){sel.dataset.years=key;sel.replaceChildren(new Option('Todos los años',''),...years.map(y=>new Option(y,y)));}
 const present=new Set(pool.map(x=>x.info.genre));
 const genre=present.has(wanted.genre)?wanted.genre:'Todas',year=years.includes(wanted.year)?wanted.year:'',sort=SORTS[wanted.sort]?wanted.sort:'new';
 sel.value=year;sel.hidden=years.length<2;$('#sort').value=sort;
 $$('#filters [data-genre]').forEach(c=>{
  const on=c.dataset.genre===genre;
  c.hidden=c.dataset.genre!=='Todas'&&!present.has(c.dataset.genre);
  c.classList.toggle('selected',on);c.setAttribute('aria-pressed',String(on));
 });
 $('#filters').hidden=present.size<2;
 return {genre,year,sort};
}
const alphabet=new Intl.Collator('es',{numeric:true}),byTitle=(a,b)=>alphabet.compare(a.info.title,b.info.title);
const SORTS={
 az:byTitle,
 rating:(a,b)=>b.info.rating-a.info.rating||byTitle(a,b),
 year:(a,b)=>(Number(b.info.year)||0)-(Number(a.info.year)||0)||byTitle(a,b),
 new:(a,b)=>b.info.added-a.info.added
};
// Al buscar mandan los títulos: primero los que empiezan igual, luego los que lo contienen y al final género, año o sinopsis.
function relevance(title,phrase){
 const name=searchNorm(title);
 if(name===phrase)return 4;
 if(name.startsWith(phrase))return 3;
 if((' '+name).includes(' '+phrase))return 2;
 return name.includes(phrase)?1:0;
}
function searchEntries(term){
 const words=searchWords(term),phrase=searchNorm(term).trim();
 return catalogEntries().filter(e=>(e.series||[e.movie]).some(m=>matchesWords(m,words)))
  .map(entry=>{const info=entryInfo(entry);return {entry,info,rank:relevance(info.title,phrase)};})
  .sort((a,b)=>b.rank-a.rank||b.info.rating-a.info.rating||byTitle(a,b));
}
window.antooSearch=term=>searchEntries(term).map(x=>x.entry);

function movieCard({entry,info},mixed){
 const {el,image}=window.antooUI,m=entry.movie,cover=image(info.poster,'w500');
 const fallback=()=>el('span',{class:'poster-text',text:info.title});
 const meta=[info.year,entry.series?window.antooUI.plural(entry.series.length,'episodio','episodios'):info.genre!=='Otros'&&info.genre].filter(Boolean).join(' · ');
 return el('button',{class:'movie-card',type:'button','aria-label':(entry.series?'Serie ':'')+info.title,onclick:()=>openEntry(entry),
  dataset:{key:info.key,sig:[info.title,info.poster,meta,mixed].join('|'),...(m?{id:m.id,fileId:m.fileId||''}:{series:entry.name})}},
  el('span',{class:'poster'},
   cover?el('img',{src:cover,alt:'',loading:'lazy',decoding:'async',sizes:'(max-width: 700px) 31vw, 240px',
    srcset:/image\.tmdb\.org/.test(cover)?[342,500,780].map(w=>image(info.poster,'w'+w)+' '+w+'w').join(', '):null,
    onerror:e=>e.target.replaceWith(fallback())}):fallback(),
   mixed&&entry.series?el('span',{class:'card-tag',text:'Serie'}):null),
  el('span',{class:'card-info'},el('strong',{text:info.title}),el('small',{text:meta})));
}
function emptyState(reason,term){
 const home=['Ir al inicio',()=>openSection('home')];
 const [symbol,title,text,action]={
  list:['bookmark','Tu lista está vacía','Pulsa Mi lista en una película o serie para guardarla aquí',home],
  search:['search','Sin resultados para «'+term+'»','Revisa cómo está escrito o prueba con un género o un año',['Borrar la búsqueda',()=>{setSearch('');$('#search').focus();}]],
  filters:['film','No hay títulos con estos filtros','Prueba con otro género u otro año',['Quitar filtros',()=>setFilter({genre:'Todas',year:''})]],
  catalog:['film','Todavía no hay títulos','Aparecerán aquí en cuanto se publiquen',null]
 }[reason];
 const box=$('#empty'),button=box.querySelector('.ux-empty-action'),picture=box.querySelector('.empty-symbol');
 picture.dataset.kind=symbol;picture.innerHTML=window.antooUI.icon(symbol);
 box.querySelector('h2').textContent=title;box.querySelector('p').textContent=text;
 button.hidden=!action;button.textContent=action?.[0]||'';button.onclick=action?.[1]||null;
}
function render(){
 const term=$('#search').value.trim(),section=currentSection(),mixed=Boolean(term)||section==='list';
 paintNav();
 // Un fallo en la portada no debe esconder el catálogo.
 try{noctraSpotlight.update();}catch(e){console.warn('ANTOO portada:',e);}
 let list;
 if(term)list=searchEntries(term);
 else{
  const series=window.noctraMediaCategory==='series';
  list=catalogEntries().filter(e=>mixed||Boolean(e.series)===series).map(entry=>({entry,info:entryInfo(entry)}));
  if(mixed)list=list.filter(x=>x.info.saved).sort(SORTS.new);
  else{
   const {genre,year,sort}=syncFilters(list);
   list=list.filter(x=>(genre==='Todas'||x.info.genre===genre)&&(!year||String(x.info.year)===year)).sort(SORTS[sort]);
  }
 }
 // Lo que está en pantalla (auth.js mantiene al día sus marcas de «Mi lista» y «Visto»).
 window.serverMovies=list.flatMap(x=>x.entry.series||[x.entry.movie]);
 const grid=$('#real-grid'),previous=new Map([...grid.children].map(c=>[c.dataset.key,c]));
 // En el inicio mandan las filas de hbo-ui.js: la cuadrícula no se ve y no hace falta dibujarla.
 grid.replaceChildren(...(section==='home'&&!term?[]:list).map(x=>{
  const next=movieCard(x,mixed),old=previous.get(x.info.key);
  if(!old||old.dataset.sig!==next.dataset.sig)return next;
  // La misma ficha se conserva: así su portada no parpadea al volver a dibujar.
  next.querySelector('.poster').replaceWith(old.querySelector('.poster'));return next;
 }));
 $('#section-title').textContent=term?'Resultados para «'+term+'»':{list:'Mi lista',series:'Series'}[section]||'Películas';
 $('#section-count').textContent=list.length?window.antooUI.plural(list.length,'título','títulos'):'';
 $('#empty').hidden=list.length>0;
 if(!list.length)emptyState(term?'search':section==='list'?'list':window.noctraMediaCategory==='series'||!catalogItems().length?'catalog':'filters',term);
 window.noctraWatchState?.decorateCards?.();
 document.dispatchEvent(new CustomEvent('antoo:rendered'));
}

/* ───────── Portada: seis películas por día ─────────
 * Son las mismas para todos durante ese día y cambian solas cada seis segundos. Solo esperan cuando
 * el ratón o el foco están sobre los botones, para no abrir la película que acaba de entrar. */
const noctraSpotlight=(()=>{
 const DELAY=6000,COUNT=6;
 const hero=$('#hero'),title=$('#hero-feature-title'),meta=$('#hero-feature-eyebrow'),copy=$('#hero-feature-description');
 const play=$('#hero-feature-play'),info=$('#hero-feature-info'),actions=hero.querySelector('.hero-actions');
 let picture=$('#hero-feature-backdrop'),chosen=[],index=0,dayKey='',signature='',timer=0,dueAt=0,left=DELAY,held=false,run=0;
 const keyOf=m=>String(m.fileId||m.id||m.title);
 const hash=str=>{let h=2166136261;for(let i=0;i<str.length;i++){h^=str.charCodeAt(i);h=Math.imul(h,16777619);}return h>>>0;};
 const seededShuffle=(arr,seed)=>{
  const a=[...arr];let state=(seed>>>0)||123456789;
  for(let i=a.length-1;i>0;i--){
   state^=state<<13;state^=state>>>17;state^=state<<5;
   const j=(state>>>0)%(i+1);
   [a[i],a[j]]=[a[j],a[i]];
  }
  return a;
 };
 const today=()=>{const d=new Date();return {key:[d.getFullYear(),d.getMonth()+1,d.getDate()].join('-'),number:Math.floor(Date.UTC(d.getFullYear(),d.getMonth(),d.getDate())/86400000)};};
 const current=()=>chosen[index]||null;
 // La imagen nueva entra por encima de la anterior cuando ya está lista, sin dejar la pantalla en negro.
 async function paint(m){
  const url=window.antooUI.wideImage(m),mine=++run;
  if(!url){picture.hidden=true;picture.removeAttribute('src');return;}
  if(!picture.hidden&&picture.src===url)return;
  const next=picture.cloneNode(false);
  next.classList.toggle('is-poster',!posterURL(m.backdrop));
  next.hidden=false;next.src=url;
  try{await next.decode();}catch{if(mine===run)picture.hidden=true;return;}
  if(mine!==run)return;
  const old=picture;picture=next;old.removeAttribute('id');old.after(next);
  setTimeout(()=>old.remove(),700);
 }
 function preload(m){const url=m&&window.antooUI.wideImage(m);if(url)new Image().src=url;}
 function schedule(ms=DELAY){
  clearTimeout(timer);left=ms;
  if(chosen.length<2||held||document.hidden)return;
  dueAt=performance.now()+ms;timer=setTimeout(advance,ms);
 }
 function advance(){
  // Con otra pantalla delante no hace falta cambiar (ni descargar) nada.
  if(!hero.offsetParent||document.querySelector('dialog[open]'))return schedule(1000);
  if(today().key!==dayKey){signature='';update();return;}
  show(index+1);
 }
 function hold(on){
  if(on===held)return;
  held=on;hero.classList.toggle('is-held',on);
  if(on){clearTimeout(timer);left=Math.max(500,dueAt-performance.now());}else schedule(left);
 }
 function show(next){
  if(!chosen.length)return;
  index=(next+chosen.length)%chosen.length;
  const m=current(),entry=window.noctraWatchState?.entry?.(m);
  title.textContent=m.title;
  title.classList.toggle('is-long',m.title.length>window.antooUI.LONG_TITLE);
  meta.replaceChildren(...window.antooUI.facts(m,window.antooUI.length(m.duration)));
  copy.textContent=m.description?.trim()||'';
  copy.hidden=!copy.textContent;
  play.querySelector('span').textContent=entry?'Reanudar':'Reproducir';
  void paint(m);schedule();
  hero.dispatchEvent(new CustomEvent('antoo:spotlight',{detail:{index,total:chosen.length,movie:m}}));
  setTimeout(()=>preload(chosen[(index+1)%chosen.length]),1500);
 }
 function update(){
  const day=today(),seen=new Set();
  const pool=(window.noctraCloud?.movies||[]).filter(m=>m&&!m.seriesName&&m.title&&!seen.has(keyOf(m))&&seen.add(keyOf(m)))
   .sort((a,b)=>keyOf(a).localeCompare(keyOf(b)));
  // Mejor con portada y, sobre todo, con imagen panorámica.
  const withArt=pool.filter(m=>posterURL(m.poster)||posterURL(m.backdrop)),eligible=withArt.length>=COUNT?withArt:pool;
  const mark=day.key+'|'+eligible.map(m=>[keyOf(m),m.title,m.poster,m.backdrop,m.description].join('~')).join('|');
  if(mark===signature)return;
  // Mientras llega el catálogo no se anuncia que está vacío.
  if(!eligible.length&&!window.noctraCloud?.catalogReady)return;
  signature=mark;dayKey=day.key;clearTimeout(timer);
  hero.classList.add('is-ready');
  play.hidden=info.hidden=!eligible.length;
  if(!eligible.length){
   chosen=[];picture.hidden=true;title.textContent='ANTOO';meta.replaceChildren();
   copy.hidden=false;copy.textContent='Las películas aparecerán aquí en cuanto se publiquen';
   hero.dispatchEvent(new CustomEvent('antoo:spotlight',{detail:{index:0,total:0,movie:null}}));
   return;
  }
  const pick=(list,count,salt)=>{
   if(!count||!list.length)return [];
   const shuffled=seededShuffle(list,hash('noctra|'+salt+'|'+list.map(keyOf).join('|')));
   const offset=shuffled.length>count?(day.number*count)%shuffled.length:0;
   return Array.from({length:count},(_,i)=>shuffled[(offset+i)%shuffled.length]);
  };
  const wide=eligible.filter(m=>posterURL(m.backdrop)),rest=eligible.filter(m=>!posterURL(m.backdrop));
  const total=Math.min(COUNT,eligible.length),wideCount=Math.min(total,wide.length);
  chosen=seededShuffle([...pick(wide,wideCount,'backdrops'),...pick(rest,total-wideCount,'posters')],hash('noctra-day|'+day.key));
  show(0);
 }
 play.onclick=()=>{
  const m=current();if(!m)return;
  const entry=window.noctraWatchState?.entry?.(m);
  window.noctraPlayerFullscreen?.setReturnInfo?.(()=>openDetail(m));
  void window.noctraCloud?.play(m,entry?{resumeAt:entry.position}:{});
 };
 info.onclick=()=>{const m=current();if(m)openDetail(m);};
 actions.addEventListener('pointerenter',e=>{if(e.pointerType==='mouse')hold(true);});
 actions.addEventListener('pointerleave',()=>hold(false));
 actions.addEventListener('focusin',e=>{if(e.target.matches(':focus-visible'))hold(true);});
 actions.addEventListener('focusout',()=>hold(false));
 document.addEventListener('visibilitychange',()=>{if(document.hidden)clearTimeout(timer);else if(chosen.length)show(index);});
 return {update,show,current,refresh(){if(chosen.length)show(index);}};
})();
window.antooSpotlight=noctraSpotlight;

/* ───────── Ficha de una película ───────── */
function openDetail(m){
 if(!m)return;
 active=m;
 window.antooRoutes?.detail?.(m);
 $('#detail-content').replaceChildren(titlePage(m));
 if(!$('#details').open)dialog('#details');
 $('#play-movie').focus({preventScroll:true});
 $('#details').scrollTop=0;
}
function toggleSaved(m){
 if(m.cloud)return window.noctraCloud.saveFavorite(m);
 m.saved=!m.saved;
 if(m.connected)window.noctraSaveScanned?.();else persist();
 render();
}
function titlePage(m){
 const {el,icon,facts,length,timeLeft,toggle,page:build}=window.antooUI,cloud=window.noctraCloud;
 const entry=window.noctraWatchState?.entry?.(m),admin=cloud?.user?.role==='admin';
 const start=options=>{
  window.noctraPlayerFullscreen?.setReturnInfo?.(()=>openDetail(m));
  $('#details').close();
  if(m.cloud)void cloud.play(m,options);else playMovie(m);
 };
 const button=(id,cls,name,text,onclick)=>el('button',{id,class:cls,type:'button',html:icon(name)+'<span>'+text+'</span>',onclick});
 const related=(cloud?.related?.(m)||[]).slice(0,24),parts=related.filter(x=>x.isPart),alike=related.filter(x=>!x.isPart);
 const shelf=(name,list)=>window.antooRails?.rail(name,list.map(movie=>({movie})),{heading:'h3'});
 const progress=entry&&window.noctraWatchState.progressElement(m,'ui-progress');
 return build({
  title:m.title,
  movie:m,
  onBack:()=>window.antooRoutes?.back?.($('#details')),
  copy:[
   el('div',{class:'ui-facts'},facts(m,length(m.duration))),
   m.description&&el('p',{class:'hbo-page-text',text:m.description}),
   progress&&el('div',{class:'hbo-page-progress'},progress,el('span',{text:timeLeft(entry)})),
   el('div',{class:'button-row'},
    button('play-movie','primary','play',entry?'Reanudar':'Reproducir',()=>start(entry?{resumeAt:entry.position}:{})),
    entry&&button('restart-movie','secondary','restart','Desde el inicio',()=>start({fromStart:true})),
    toggle({id:'save-movie',name:'Mi lista',read:()=>m.saved,change:()=>toggleSaved(m),
     off:{icon:'plus',text:'Mi lista',hint:'Añadir a Mi lista'},on:{icon:'check',text:'En mi lista',hint:'Quitar de Mi lista'}}),
    m.cloud&&cloud?.setWatched&&toggle({id:'seen-movie',name:'Visto',read:()=>cloud.isWatched(m),change:value=>cloud.setWatched(m,value),
     off:{icon:'eye',text:'Marcar visto',hint:'Marcar como visto'},on:{icon:'check',text:'Visto',hint:'Marcar como pendiente'}}))
  ],
  body:[
   el('section',{class:'detail-recommendations',id:'detail-recommendations','aria-label':'Títulos relacionados',hidden:!related.length},
    parts.length>0&&shelf('Otras partes y versiones',parts),
    alike.length>0&&shelf('Más como esta',alike)),
   m.connected&&!m.cloud&&el('p',{class:'hint',text:[m.path,m.height&&m.height+'p',(Number(m.size||0)/1e9).toFixed(2)+' GB'].filter(Boolean).join(' · ')}),
   admin&&!m.cloud&&!m.connected&&el('div',{class:'detail-bottom'},
    button('edit-movie','text-button','edit','Editar',()=>{$('#details').close();openEditor(m);}),
    button('delete-movie','text-button danger','trash','Eliminar de mi catálogo',()=>{
     if(!confirm('¿Eliminar esta película de tu catálogo? El archivo de Drive no se modifica.'))return;
     movies=movies.filter(x=>x.id!==m.id);persist();$('#details').close();render();toast('Película eliminada del catálogo');
    }))
  ]
 });
}
function playMovie(m){
 const id=m.fileId||driveId(m.drive),cloud=window.noctraCloud?.movies?.find(x=>x.fileId===id);
 if(cloud)return window.noctraCloud.play({...cloud,variants:Array.isArray(m.variants)?m.variants:[]});
 toast('Publica primero esta película en Administrar');
}

/* ───────── Películas añadidas a mano (solo administración) ───────── */
function openEditor(m=null){
 if(window.noctraCloud?.user?.role!=='admin')return;
 editing=m?.id||null;
 $('#movie-form').reset();$('#variants').replaceChildren();$('#form-error').textContent='';
 $('#edit-title').textContent=m?'Editar película':'Añadir película';
 if(m){
  for(const key of ['title','genre','year','description','poster','drive'])$('#movie-form').elements[key].value=m[key]||'';
  (m.variants||[]).forEach(v=>addVariant(v));
 }
 dialog('#editor');
}
$$('[data-add]').forEach(b=>b.onclick=()=>openEditor());
function addVariant(v={label:'1080p',url:''}){
 if($('#variants').children.length>=8)return;
 const row=document.createElement('div');row.className='variant';
 row.innerHTML=`<select aria-label="Calidad">${['360p','480p','720p','1080p','1440p','2160p','Original'].map(q=>`<option ${q===v.label?'selected':''}>${q}</option>`).join('')}</select><input type="url" placeholder="Enlace de esta versión en Drive" aria-label="Enlace de la versión" required value="${esc(v.url)}"><button type="button" class="secondary hbo-round" aria-label="Eliminar versión">${window.antooUI.icon('trash')}</button>`;
 row.querySelector('button').onclick=()=>row.remove();
 $('#variants').append(row);
}
$('#add-variant').onclick=()=>addVariant();
$('#movie-form').onsubmit=e=>{
 e.preventDefault();
 const f=e.target.elements,drive=f.drive.value.trim(),fail=text=>{$('#form-error').textContent=text;};
 const variants=[...$('#variants').children].map(r=>({label:r.querySelector('select').value,url:r.querySelector('input').value.trim()}));
 if(!driveId(drive)||variants.some(v=>!driveId(v.url)))return fail('Usa enlaces de archivos: drive.google.com/file/d/…/view. Los de carpetas no sirven.');
 if(f.poster.value&&!posterURL(f.poster.value))return fail('La portada debe usar una dirección HTTPS.');
 const existing=movies.find(m=>m.id===editing);
 if(movies.some(m=>m.id!==editing&&driveId(m.drive)===driveId(drive)))return fail('Esa película ya está en tu catálogo. Puedes editarla desde su ficha.');
 const m={id:editing||crypto.randomUUID(),title:f.title.value.trim(),genre:f.genre.value,year:f.year.value,description:f.description.value.trim(),poster:posterURL(f.poster.value),drive,variants,saved:existing?.saved||false,added:existing?.added||Date.now()};
 if(!m.title)return;
 if(editing)movies=movies.map(x=>x.id===editing?m:x);else movies.push(m);
 const ok=persist();$('#editor').close();render();
 if(ok)toast('Película guardada');
};
$('#export').onclick=()=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify({version:1,movies},null,2)],{type:'application/json'}));a.download='noctra-catalogo.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);toast('Copia del catálogo exportada');};
$('#import').onclick=()=>$('#import-file').click();
$('#import-file').onchange=async e=>{const f=e.target.files[0];if(!f)return;try{if(f.size>5e6)throw Error();const d=JSON.parse(await f.text());if(d.version!==1||!Array.isArray(d.movies)||d.movies.length>2000||!d.movies.every(validMovie))throw Error();let n=0;for(const m of d.movies){if(!movies.some(x=>driveId(x.drive)===driveId(m.drive))){movies.push({...m,id:crypto.randomUUID(),poster:posterURL(m.poster)});n++;}}const ok=persist();render();if(ok)toast(window.antooUI.plural(n,'película importada','películas importadas'));}catch{toast('Archivo no válido. Elige una copia JSON exportada por ANTOO');}finally{e.target.value='';}};

document.body.classList.toggle('antoo-home-page',page==='home');
render();
