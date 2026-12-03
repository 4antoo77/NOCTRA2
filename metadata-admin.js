/* Automatic TMDB metadata engine; administrator reviews unmatched titles and overrides wrong matches. */
(()=>{
'use strict';
const TYPES=['Acción','Ciencia ficción','Drama','Suspenso','Documental','Animación','Comedia','Terror','Otros'];
const el=(tag,cls,text)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(text)x.textContent=text;return x;};
const https=v=>{if(!v)return '';try{let u=new URL(v);return u.protocol==='https:'?u.href:'';}catch{return '';}};
const norm=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const clean=s=>String(s||'').replace(/\.(mkv|mp4|avi|mov|webm|m4v|ts)$/i,'').replace(/[._]/g,' ').replace(/[\[(]((?:19|20)\d{2})[\])]/g,' ').replace(/\b(?:19|20)\d{2}\b/g,' ').replace(/\b(1080p|2160p|720p|480p|webrip|web.?dl|bluray|x264|x265|hevc|brrip|hdr|dual|latino)\b/gi,' ').replace(/\s+[A-Z]\s*$/,'').replace(/\s{2,}/g,' ').trim();
function mount(target,api,request){
 if(!target||api?.user?.role!=='admin')return;
 if(target.firstChild){target.noctraRefresh?.();target.noctraQueue?.();return;}
 const box=el('div','noctra-meta-editor'),msg=el('p','admin-note','NOCTRA2 completa las fichas automáticamente. Selecciona una película únicamente si necesitas corregirla.');
 const progress=el('div','noctra-meta-progress','Comprobando metadatos automáticos…');
 const retryBtn=el('button','secondary','Reintentar detección');retryBtn.type='button';
 const syncBtn=el('button','secondary','Actualizar pendientes');syncBtn.type='button';
 const label=(text,child)=>{const node=el('label','',text);node.append(child);return node;};
 const picker=el('select');picker.id='metadata-item';picker.hidden=true;picker.tabIndex=-1;
 // Custom list instead of the Windows native popup, which rendered white-on-white.
 const pickerField=el('div','noctra-meta-field');
 const pickerCaption=el('span','noctra-meta-field-label','Selecciona una película o serie');
 const pickerUI=el('div','noctra-meta-picker');
 const pickerTrigger=el('button','noctra-meta-picker-trigger');
 pickerTrigger.type='button';
 pickerTrigger.setAttribute('aria-haspopup','listbox');
 pickerTrigger.setAttribute('aria-expanded','false');
 pickerTrigger.setAttribute('aria-label','Elegir película o serie');
 const pickerText=el('span','noctra-meta-picker-selected','Seleccionar título');
 const pickerArrow=el('span','noctra-meta-picker-chevron','⌄');pickerArrow.setAttribute('aria-hidden','true');
 pickerTrigger.append(pickerText,pickerArrow);
 const pickerOptions=el('div','noctra-meta-picker-options');
 pickerOptions.id='noctra-meta-options';pickerOptions.setAttribute('role','listbox');
 pickerOptions.setAttribute('aria-label','Películas y series del catálogo');pickerOptions.hidden=true;
 pickerTrigger.setAttribute('aria-controls',pickerOptions.id);
 pickerUI.append(picker,pickerTrigger,pickerOptions);
 pickerField.append(pickerCaption,pickerUI);
 let pickerOpen=false;
 function closePicker(focus=false){
   pickerOpen=false;pickerOptions.hidden=true;
   pickerTrigger.setAttribute('aria-expanded','false');
   pickerArrow.textContent='⌄';
   if(focus)pickerTrigger.focus();
 }
 function openPicker(){
   if(!picker.options.length||!picker.value)return;
   pickerOpen=true;pickerOptions.hidden=false;
   pickerTrigger.setAttribute('aria-expanded','true');
   pickerArrow.textContent='⌃';
   const selected=pickerOptions.querySelector('[aria-selected="true"]');
   selected?.scrollIntoView({block:'nearest'});
 }
 function syncPickerUI(){
   const selected=picker.options[picker.selectedIndex];
   pickerText.textContent=selected?.textContent||'No hay títulos disponibles';
   pickerTrigger.title=selected?.textContent||'';
   pickerTrigger.disabled=!picker.value;
   pickerOptions.replaceChildren();
   for(const opt of picker.options){
     if(!opt.value)continue;
     const button=el('button','noctra-meta-picker-option',opt.textContent);
     button.type='button';button.setAttribute('role','option');
     button.dataset.value=opt.value;
     const chosen=opt.value===picker.value;
     button.setAttribute('aria-selected',String(chosen));
     if(chosen)button.classList.add('is-selected');
     button.onclick=()=>{
       picker.value=opt.value;
       picker.dispatchEvent(new Event('change'));
       closePicker(true);
     };
     pickerOptions.append(button);
   }
   if(pickerOpen)closePicker();
 }
 pickerTrigger.onclick=()=>pickerOpen?closePicker():openPicker();
 pickerTrigger.onkeydown=e=>{
   if(e.key==='Escape'){e.preventDefault();closePicker();return;}
   if(e.key==='ArrowDown'||e.key==='ArrowUp'||e.key==='Enter'||e.key===' '){
     e.preventDefault();
     if(!pickerOpen)openPicker();
     const first=pickerOptions.querySelector('[aria-selected="true"]')||pickerOptions.firstElementChild;
     first?.focus();
   }
 };
 pickerOptions.onkeydown=e=>{
   const entries=[...pickerOptions.querySelectorAll('[role="option"]')];
   const index=entries.indexOf(document.activeElement);
   if(e.key==='Escape'){e.preventDefault();closePicker(true);}
   else if(e.key==='ArrowDown'||e.key==='ArrowUp'){
     e.preventDefault();entries[(Math.max(index,0)+(e.key==='ArrowDown'?1:entries.length-1))%entries.length]?.focus();
   }else if(e.key==='Home'){e.preventDefault();entries[0]?.focus();}
   else if(e.key==='End'){e.preventDefault();entries[entries.length-1]?.focus();}
 };
 document.addEventListener('pointerdown',e=>{if(pickerOpen&&!pickerUI.contains(e.target))closePicker();});
 const filter=el('input');filter.type='search';filter.placeholder='Buscar dentro de tu catálogo';
 const onlyReview=el('input');onlyReview.type='checkbox';onlyReview.style.width='auto';
 const reviewLabel=label('Mostrar solo títulos que necesitan revisión',onlyReview);
 reviewLabel.classList.add('noctra-meta-review-switch');
 const query=el('input');query.type='search';query.placeholder='Nombre original, otro idioma o enlace de TMDB';query.maxLength=180;
 const tools=el('div','button-row');
 const searchBtn=el('button','primary','Buscar en TMDB');
 const autoBtn=el('button','secondary','Autocompletar');
 for(const b of [searchBtn,autoBtn])b.type='button';
 tools.append(searchBtn,retryBtn,syncBtn);
 const results=el('div','noctra-meta-results');results.hidden=true;
 const form=el('form','noctra-meta-form');
 const title=el('input');title.maxLength=150;title.required=true;
 const year=el('input');year.maxLength=4;year.inputMode='numeric';year.placeholder='2026';
 const genre=el('select');for(const value of TYPES)genre.add(new Option(value,value));
 const description=el('textarea');description.rows=4;description.maxLength=750;
 const poster=el('input');poster.type='url';poster.placeholder='https://...';
 const save=el('button','primary','Guardar corrección manual');save.type='submit';
 const pic=el('img','noctra-meta-art');pic.alt='Vista previa';pic.hidden=true;
 pic.onerror=()=>pic.hidden=true;
 poster.addEventListener('input',()=>{const v=https(poster.value.trim());pic.hidden=!v;if(v)pic.src=window.antooPosterHD?.(v)||v;});
 const seriesNote=el('small','admin-note','Para una serie, la ficha se comparte entre episodios sin cambiar sus títulos.');
 form.append(label('Título',title),label('Género',genre),label('Año',year),label('Sinopsis',description),label('Portada (URL HTTPS)',poster),pic,seriesNote,save);
 const credit=el('p','admin-note','Metadatos de TMDB. This product uses the TMDB API but is not endorsed or certified by TMDB.');
 const tmdb=document.createElement('a');tmdb.href='https://www.themoviedb.org';tmdb.target='_blank';tmdb.rel='noopener';tmdb.textContent='The Movie Database';
 const logo=document.createElement('img');logo.alt='TMDB';logo.width=44;logo.style.cssText='width:44px;height:auto;vertical-align:middle;margin-right:8px';logo.src='https://www.themoviedb.org/assets/2/v4/logos/v2/blue_square_1-5bdc75aaebeb75dc7ae79426ddd9be3b2be1e342510f8202baf6bffa71d7f5c4.svg';
 credit.prepend(logo,tmdb,document.createTextNode(' — '));

 // ---- Cola de revisión: todos los títulos sin coincidencia segura, con sugerencias de un clic. ----
 const queue=el('section','noctra-meta-queue');
 const queueHead=el('div','noctra-meta-queue-head');
 const queueTitle=el('strong','','Títulos por revisar');
 const queueCount=el('span','noctra-meta-queue-count','');
 const queueAll=el('button','secondary','Reintentar todos');queueAll.type='button';
 queueHead.append(queueTitle,queueCount,queueAll);
 const queueList=el('div','noctra-meta-queue-list');
 queue.append(queueHead,queueList);queue.hidden=true;
 const queueTypeLabel=t=>t==='tv'?'Serie':'Película';
 function queueCard(item){
   const card=el('article','noctra-meta-queue-item');
   const head=el('div','noctra-meta-queue-item-head');
   const nameBox=el('div','noctra-meta-queue-name');
   nameBox.append(el('strong','',item.detected||item.name),
     el('small','',queueTypeLabel(item.type)+(item.type==='tv'&&item.files>1?' · '+item.files+' episodios':'')+(item.path?' · '+item.path:'')));
   const skip=el('button','secondary','No está en TMDB');skip.type='button';
   skip.title='Déjalo como está y quítalo de esta lista';
   head.append(nameBox,skip);
   const chips=el('div','noctra-meta-queue-chips');
   const note=el('small','noctra-meta-queue-note','');
   const search=el('form','noctra-meta-queue-search');
   const input=el('input');input.type='search';input.value=item.query||item.name;input.maxLength=180;
   input.placeholder='Otro nombre, título original o enlace de TMDB';
   const go=el('button','secondary','Buscar');go.type='submit';
   search.append(input,go);
   const found=el('div','noctra-meta-queue-chips');
   function chip(m,extra){
     const b=el('button','noctra-meta-queue-chip');b.type='button';
     if(m.poster){const i=el('img');i.alt='';i.loading='lazy';i.src=window.antooPosterHD?.(m.poster)||m.poster;b.append(i);}
     const info=el('span');
     info.append(el('strong','',m.title),el('small','',(m.year||'Sin año')+(m.sim||m.match?' · '+(m.sim||m.match)+'% parecido':'')));
     if(m.description)info.title=m.description;
     b.append(info);
     b.onclick=()=>accept(m);
     return b;
   }
   async function accept(m){
     card.classList.add('is-busy');note.textContent='Guardando «'+m.title+'»…';
     try{
       await request('/api/admin/metadata/accept',{method:'POST',body:{key:item.key,tmdbId:m.id,seriesName:item.seriesName||undefined}});
       card.remove();queueDone();
       await api.reloadCatalog();target.noctraRefresh?.();
       window.noctraMetadataAdmin?.refreshProgress?.(request);
     }catch(e){card.classList.remove('is-busy');note.textContent=e.message;}
   }
   skip.onclick=async()=>{
     if(!confirm('¿Dejar «'+(item.detected||item.name)+'» sin ficha de TMDB? Dejará de aparecer en la lista de revisión.'))return;
     card.classList.add('is-busy');
     try{
       await request('/api/admin/metadata/dismiss',{method:'POST',body:{key:item.key}});
       card.remove();queueDone();
       await api.reloadCatalog();target.noctraRefresh?.();
       window.noctraMetadataAdmin?.refreshProgress?.(request);
     }catch(e){card.classList.remove('is-busy');note.textContent=e.message;}
   };
   search.onsubmit=async ev=>{
     ev.preventDefault();const q=input.value.trim();
     if(q.length<2){note.textContent='Escribe al menos dos letras.';return;}
     go.disabled=true;note.textContent='Buscando en TMDB…';found.replaceChildren();
     try{
       const data=await request('/api/admin/metadata/search?type='+item.type+'&q='+encodeURIComponent(q));
       const list=(data.results||[]).slice(0,8);
       note.textContent=list.length?'Pulsa la ficha correcta para guardarla.':'Sin resultados. Prueba el nombre original en inglés o pega un enlace de TMDB.';
       for(const m of list)found.append(chip(m));
     }catch(e){note.textContent=e.message;}finally{go.disabled=false;}
   };
   if(item.suggestions?.length){
     note.textContent='Pulsa la ficha correcta, o busca con otro nombre:';
     for(const m of item.suggestions)chips.append(chip(m));
   }else note.textContent='TMDB no devolvió coincidencias parecidas. Busca con otro nombre (el original en inglés suele funcionar):';
   card.append(head,note,chips,search,found);
   return card;
 }
 function queueDone(){
   const left=queueList.children.length;
   queueCount.textContent=left?left+' pendiente'+(left===1?'':'s'):'';
   if(!left){queueList.append(el('p','admin-note','No quedan títulos por revisar. 🎉'));}
 }
 let queueLoading=false;
 async function loadQueue(){
   if(queueLoading)return;queueLoading=true;
   try{
     const data=await request('/api/admin/metadata/review');
     const list=data.items||[];
     queue.hidden=!list.length&&!data.searching;
     queueList.replaceChildren();
     queueCount.textContent=list.length?list.length+' pendiente'+(list.length===1?'':'s')+(data.searching?' · '+data.searching+' buscando':''):'';
     for(const item of list)queueList.append(queueCard(item));
     if(!list.length&&data.searching)queueList.append(el('p','admin-note','Buscando coincidencias automáticas… vuelve en unos minutos.'));
   }catch(e){
     if(!/Ruta no encontrada/.test(e.message)){queue.hidden=false;queueList.replaceChildren(el('p','admin-note',e.message));}
   }finally{queueLoading=false;}
 }
 queueAll.onclick=async()=>{
   if(!confirm('¿Volver a buscar automáticamente todos los títulos pendientes de revisión?'))return;
   queueAll.disabled=true;
   try{
     await request('/api/admin/metadata/retry',{method:'POST',body:{all:true}});
     queueList.replaceChildren(el('p','admin-note','Buscando de nuevo… las coincidencias seguras se aplican solas y el resto vuelve aquí.'));
     await window.noctraMetadataAdmin?.autoStart?.(api,request,true);
     await api.reloadCatalog();target.noctraRefresh?.();
     await loadQueue();
   }catch(e){status(e.message);}finally{queueAll.disabled=false;}
 };
 target.noctraQueue=loadQueue;
 const advanced=el('details','noctra-meta-advanced');
 const advancedTitle=el('summary','','Editar campos manualmente');
 advanced.append(advancedTitle,form);
 box.append(msg,progress,queue,label('Filtrar mis películas y series',filter),reviewLabel,pickerField,
   label('Buscar ficha por nombre o enlace de TMDB',query),tools,results,advanced,credit);
 target.append(box);
 let items=[],current=null,lastTmdb=null;
 function status(s){msg.textContent=s;}
 function refresh(){
   const previous=picker.value;items=[];let seen=new Set();
   for(const m of api.movies||[]){
     if(!m.fileId)continue;
     const group=String(m.seriesName||'').trim();
     const key=group?'tv:'+group.toLocaleLowerCase('es').trim():'movie:'+m.fileId;
     if(seen.has(key))continue;seen.add(key);
     items.push({key,name:group||m.title,type:group?'tv':'movie',movie:m});
   }
   items.sort((a,b)=>a.name.localeCompare(b.name,'es'));
   picker.replaceChildren();
   if(!items.length){picker.add(new Option('Publica primero tus películas',''));syncPickerUI();form.hidden=true;status('El catálogo está vacío.');return;}
   const term=norm(filter.value);
   const displayed=items.filter(x=>(!term||norm(x.name).includes(term))&&(!onlyReview.checked||x.movie.metadataStatus==='review'));
   if(!displayed.length){picker.add(new Option('No hay títulos con esos filtros',''));syncPickerUI();form.hidden=true;current=null;status('No hay títulos con esos filtros.');return;}
   for(const x of displayed){
     const flag=x.movie.metadataStatus==='auto'?'✓ ':x.movie.metadataStatus==='manual'?'✎ ':x.movie.metadataStatus==='review'?'⚠ ':'○ ';
     picker.add(new Option(flag+(x.type==='tv'?'Serie: ':'Película: ')+x.name,x.key));
   }
   picker.value=displayed.some(x=>x.key===previous)?previous:(displayed.find(x=>x.movie.metadataStatus==='review')||displayed[0]).key;
   syncPickerUI();
   changed();
 }
 function changed(){
   current=items.find(x=>x.key===picker.value);
   if(!current)return;
   const m=current.movie;lastTmdb={tmdbId:m.tmdbId||null,rating:m.rating||0,duration:m.duration||0,backdrop:m.backdrop||''};
   title.value=m.seriesTitle||current.name;title.readOnly=false;
   genre.value=TYPES.includes(m.genre)?m.genre:'Otros';
   year.value=m.year||'';description.value=m.description||'';poster.value=m.poster||'';
   poster.dispatchEvent(new Event('input'));
   query.value=clean(current.name);
   results.hidden=true;results.replaceChildren();form.hidden=false;
   status(m.metadataStatus==='review'?'No se encontró una coincidencia segura: busca y selecciona la ficha correcta.':m.metadataStatus==='auto'?'Metadatos automáticos: puedes corregirlos si no coinciden.':m.metadataStatus==='manual'?'Esta ficha se editó manualmente y no será reemplazada automáticamente.':'NOCTRA2 procesará este título automáticamente.');
 }
 picker.onchange=()=>{syncPickerUI();changed();};filter.oninput=refresh;onlyReview.onchange=refresh;
 target.noctraRefresh=refresh;
 async function lookup(){
   if(query.value.trim().length<2)throw Error('Introduce un título.');
   const data=await request('/api/admin/metadata/search?type='+current.type+'&q='+encodeURIComponent(query.value.trim()));
   return data.results||[];
 }
 async function pick(match){
   const key=current.key;status('Consultando la ficha…');
   try{
     const data=await request('/api/admin/metadata/details?type='+current.type+'&id='+match.id);
     if(current.key!==key)return;
     const m=data.metadata;lastTmdb={tmdbId:m.tmdbId||null,rating:m.rating||0,duration:m.duration||0,backdrop:m.backdrop||''};
     if(m.title)title.value=m.title;
     if(m.genre)genre.value=TYPES.includes(m.genre)?m.genre:'Otros';
     if(m.year)year.value=m.year;
     if(m.description)description.value=m.description;
     if(m.poster)poster.value=m.poster;
     poster.dispatchEvent(new Event('input'));
     results.hidden=true;status('Guardando la ficha seleccionada…');
     // Selecting a result is an explicit choice: apply it immediately.
     const body={
       key:current.key,title:title.value.trim(),genre:genre.value,year:year.value.trim(),
       description:description.value.trim(),poster:poster.value.trim(),
       ...lastTmdb
     };
     if(current.type==='tv')body.seriesName=current.name;
     await request('/api/admin/metadata/item',{method:'PATCH',body});
     await api.reloadCatalog();refresh();
     status('Ficha seleccionada y guardada para todos los usuarios. Puedes corregirla desde «Editar campos manualmente».');
     await window.noctraMetadataAdmin?.refreshProgress?.(request);
   }catch(e){status(e.message);}
 }
 function showMatches(matches){
   results.replaceChildren();results.hidden=!matches.length;
   for(const m of matches){
     const button=el('button','noctra-meta-result');button.type='button';
     if(m.poster){const image=el('img');image.alt='';image.loading='lazy';image.src=window.antooPosterHD?.(m.poster)||m.poster;button.append(image);}
     const detail=el('span');
     detail.append(el('strong','',m.title),el('small','',(m.year||'Sin año')+(m.match?' · '+m.match+'% parecido':'')+' · Elegir esta ficha'));
     button.append(detail);button.onclick=()=>pick(m);results.append(button);
   }
 }
 async function lookupClick(automatic){
   if(!current)return;
   const button=automatic?autoBtn:searchBtn;
   button.disabled=true;status('Buscando en TMDB…');
   try{
     const matches=await lookup();
     if(automatic){
       const exact=matches.filter(m=>norm(m.title)===norm(query.value)&&(!year.value||!m.year||m.year===year.value));
       if(exact.length===1){await pick(exact[0]);return;}
       status('Hay varias coincidencias o ninguna exacta: selecciona la correcta.');
     }else status(matches.length?'Pulsa la ficha correcta para guardarla automáticamente.':'No hay resultados. Prueba con el nombre original en inglés o pega un enlace de TMDB.');
     showMatches(matches);
   }catch(e){
     status(/Ruta no encontrada/.test(e.message)?'Búsqueda pendiente de activar en Cloudflare. La edición manual ya funciona.':e.message);
   }finally{button.disabled=false;}
 }
 searchBtn.onclick=()=>lookupClick(false);autoBtn.onclick=()=>lookupClick(true);
 query.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();lookupClick(false);}});
 retryBtn.onclick=async()=>{
   if(!current||!confirm('¿Volver a intentar los metadatos automáticos de '+current.name+'?'))return;
   retryBtn.disabled=true;
   try{
     await request('/api/admin/metadata/retry',{method:'POST',body:{key:current.key}});
     status('El título se volverá a comprobar automáticamente.');
     window.noctraMetadataAdmin?.autoStart?.(api,request,true);
   }catch(e){status(e.message);}finally{retryBtn.disabled=false;}
 };
 syncBtn.onclick=()=>window.noctraMetadataAdmin?.autoStart?.(api,request,true);
 form.onsubmit=async event=>{
   event.preventDefault();if(!current)return;
   const name=title.value.trim(),image=https(poster.value.trim());
   if(!name){status('Escribe un título.');return;}
   if(poster.value.trim()&&!image){status('La portada debe tener una URL HTTPS válida.');return;}
   if(year.value.trim()&&!/^\d{4}$/.test(year.value.trim())){status('Introduce un año de cuatro cifras.');return;}
   const data={title:name,genre:genre.value,year:year.value.trim(),description:description.value.trim(),poster:image};
   data.key=current.key;
   if(current.type==='tv')data.seriesName=current.name;
   if(lastTmdb)Object.assign(data,lastTmdb);
   save.disabled=true;status('Guardando corrección…');
   try{
     await request('/api/admin/metadata/item',{method:'PATCH',body:data});
     await api.reloadCatalog();refresh();
     status('Corrección guardada. Se conservará aunque vuelvas a sincronizar Google Drive.');
     window.noctraMetadataAdmin?.refreshProgress?.(request);
   }catch(e){status('No se pudo guardar: '+e.message);}finally{save.disabled=false;}
 };
 target.noctraProgress=progress;
 refresh();
 loadQueue();
 window.noctraMetadataAdmin?.refreshProgress?.(request);
}
let running=false;
let lastPromise=null;
async function refreshProgress(request){
 const p=document.querySelector('#admin-metadata-slot .noctra-meta-progress');
 try{
   const result=await request('/api/admin/metadata/status');
   if(p){
     p.textContent=!result.configured?'TMDB todavía no está configurado en Cloudflare.':
       'Películas y series: '+(result.completed+result.manual+(result.skipped||0))+' de '+result.total+' · '+result.review+' para revisar'+(result.pending?' · '+result.pending+' buscando':'')+(result.episodesPending?' · '+result.episodesPending+' episodios por completar':'')+(result.backgroundsPending?' · '+result.backgroundsPending+' fondos HD por cargar':'')+'.';
   }
   return result;
 }catch(e){
   if(p)p.textContent='La actualización automática requiere desplegar el Worker. '+e.message;
   return null;
 }
}
function autoStart(api,request,force=false){
 if(api?.user?.role!=='admin')return Promise.resolve();
 if(running)return lastPromise||Promise.resolve();
 running=true;
 lastPromise=(async()=>{
   let status=await refreshProgress(request);
   if(!status?.configured)return;
   // Each request is capped at five TMDB entries; an offline cron continues
   // remaining work automatically even when no browser is open.
   let changed=false;
   for(let pass=0;pass<220;pass++){
     if(status.pending===0&&!(status.episodesPending||status.backgroundsPending))break;
     try{
       const step=await request('/api/admin/metadata/sync',{method:'POST'});
       changed ||=step.processed>0;
       status=step;
       const p=document.querySelector('#admin-metadata-slot .noctra-meta-progress');
       if(p)p.textContent='Películas y series: '+(step.completed+step.manual+(step.skipped||0))+' de '+step.total+' · '+step.review+' para revisar'+(step.episodesPending?' · '+step.episodesPending+' episodios pendientes':'')+(step.backgroundsPending?' · '+step.backgroundsPending+' fondos HD pendientes':'')+'.';
       if(!step.processed&&!step.episodes?.synced&&!step.backdrops?.updated)break;
     }catch{break;}
     // Yield between batches to reduce TMDB rate pressure and keep UI responsive.
     await new Promise(resolve=>setTimeout(resolve,1100));
   }
   if(changed){
     try{await api.reloadCatalog();}catch{}
     document.querySelector('#admin-metadata-slot')?.noctraRefresh?.();
   }
   document.querySelector('#admin-metadata-slot')?.noctraQueue?.();
   await refreshProgress(request);
 })().finally(()=>{running=false;lastPromise=null;});
 return lastPromise;
}
window.noctraMetadataAdmin={mount,autoStart,refreshProgress};
})();
