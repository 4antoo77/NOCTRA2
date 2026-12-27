/* ANTOO · Series y episodios, y la lectura de Google Drive que usa la administración.
 * La autorización de Google vive solo en este navegador: aquí no hay credenciales. */
(() => {
 'use strict';
 const ROOT='', FOLDER='application/vnd.google-apps.folder';
 let token='',expires=0,scanning=false,aborter=null,client=null;
 const isAdmin=()=>window.noctraCloud?.user?.role==='admin';
 let library=[],lastScan='';
 const storeGet=k=>{try{return localStorage.getItem(k)||'';}catch{return '';}};
 const storeSet=(k,v)=>{try{localStorage.setItem(k,v);}catch{toast('No se pudo guardar la configuración en este navegador.');}};
 function storedJSON(k,fallback){try{return JSON.parse(storeGet(k)||'null')||fallback;}catch{return fallback;}}
 const config=storedJSON('noctra.drive.config',{clientId:'',root:ROOT});
 if(typeof config.clientId!=='string')config.clientId='';if(!validId(config.root))config.root=ROOT;
 window.noctraScanLibrary=[];
 function status(text){$('#drive-status').textContent=text;}
 function validId(v){return /^[A-Za-z0-9_-]{10,}$/.test(v);}
 function parseRoot(v){try{const u=new URL(v);return u.hostname==='drive.google.com'?u.pathname.match(/^\/drive\/folders\/([\w-]+)/)?.[1]||'':'';}catch{return validId(v)?v:'';}}
 function authorized(){return token&&Date.now()<expires;}
 const panel=document.createElement('section');panel.className='drive-panel';panel.innerHTML=`<div><h3>Google Drive</h3><p id="drive-status" role="status">Configura Google para leer tus carpetas desde esta página.</p></div><div class="button-row"><button class="primary" id="connect-drive" type="button">Conectar Google Drive</button><button class="secondary" id="sync-drive" type="button" disabled>Actualizar</button><button class="text-button" id="drive-options" type="button">Configurar</button></div>`;
 panel.hidden=true;
 document.body.append(panel); // Fuera del catálogo: solo Administrar lo muestra
 const setup=document.createElement('dialog');setup.id='drive-setup';setup.innerHTML=`<div class="dialog-top"><h2>Conectar tu videoteca</h2><button class="close" type="button" aria-label="Cerrar" data-icon="close"></button></div><p class="hint">Google exige registrar la página una vez para que puedas iniciar sesión.</p><label>Carpeta principal<input id="root-input" placeholder="Enlace de la carpeta principal"></label><label>ID de cliente web de Google<input id="client-input" placeholder="…apps.googleusercontent.com" autocomplete="off"><small>Es un identificador público. No pegues una contraseña ni una clave privada.</small></label><details><summary>Configuración inicial, una sola vez</summary><ol class="setup-steps"><li>En Google Cloud, crea o abre un proyecto y activa <b>Google Drive API</b>.</li><li>Configura Google Auth Platform (marca, audiencia y acceso a datos). Añade el permiso <b>drive.readonly</b>. Si está en prueba, añade tu cuenta como usuario de prueba.</li><li>Crea un cliente OAuth de tipo <b>Aplicación web</b>. En «Orígenes de JavaScript autorizados» añade <code>${esc(location.origin)}</code>.</li><li>Copia su <b>ID de cliente</b> aquí. Esta aplicación no utiliza un secreto de cliente.</li></ol><a class="text-button" href="https://console.cloud.google.com/auth/clients" target="_blank" rel="noopener">Abrir Google Cloud</a></details><div class="notice">Google solicitará permiso de lectura de Drive. ANTOO consulta la carpeta elegida y sus subcarpetas. La autorización se conserva solo durante esta sesión. Los invitados no deben conectar su cuenta: tú publicas las películas para ellos desde Administrar.</div><p class="error" id="setup-error" role="alert"></p><div class="button-row"><button class="primary" id="save-drive-config">Guardar configuración</button><button class="secondary" id="disconnect-drive">Desconectar</button></div>`;document.body.append(setup);window.antooUI.hydrate(setup);setup.querySelector('.close').onclick=()=>setup.close();
 function openSetup(){if(!isAdmin())return;$('#root-input').value='https://drive.google.com/drive/folders/'+config.root;$('#client-input').value=config.clientId;$('#setup-error').textContent='';setup.showModal();}
 $('#drive-options').onclick=openSetup;
 $('#save-drive-config').onclick=()=>{if(!isAdmin())return;const root=parseRoot($('#root-input').value.trim()),id=$('#client-input').value.trim();if(!validId(root)||!/^\d+-[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$/.test(id)){$('#setup-error').textContent='Introduce una carpeta válida y el ID de cliente OAuth de tipo aplicación web.';return;}config.root=root;config.clientId=id;storeSet('noctra.drive.config',JSON.stringify(config));client=null;setup.close();status('Configuración guardada. Pulsa «Conectar Google Drive».');};
 async function loadGoogle(){if(window.google?.accounts?.oauth2)return;await new Promise((resolve,reject)=>{const s=document.createElement('script');s.src='https://accounts.google.com/gsi/client';s.onload=resolve;s.onerror=()=>reject(Error('No se pudo cargar el inicio de sesión de Google. Comprueba tu conexión.'));document.head.append(s);});}
 // La API de Google se carga bajo demanda, solo para el administrador.
 $('#connect-drive').onclick=async()=>{if(!isAdmin())return;if(!config.clientId){openSetup();return;}try{await loadGoogle();}catch(e){status(e.message);return;}if(!client)client=google.accounts.oauth2.initTokenClient({client_id:config.clientId,scope:'https://www.googleapis.com/auth/drive.readonly',callback:r=>{if(r.error){status('Google no autorizó la conexión: '+r.error);return;}aborter?.abort();library=[];showLibrary();token=r.access_token;expires=Date.now()+Math.max(0,Number(r.expires_in)-60)*1000;$('#sync-drive').disabled=false;$('#connect-drive').textContent='Renovar acceso';scan();},error_callback:e=>status(e.type==='popup_closed'?'Se cerró la ventana de Google. Puedes volver a intentarlo.':'No se pudo abrir Google. Permite las ventanas emergentes para esta página.')});client.requestAccessToken({prompt:''});};
 $('#disconnect-drive').onclick=()=>{if(!isAdmin())return;if(token&&window.google?.accounts?.oauth2)google.accounts.oauth2.revoke(token,()=>{});token='';expires=0;aborter?.abort();library=[];showLibrary();$('#sync-drive').disabled=true;$('#connect-drive').textContent='Conectar Google Drive';status('Desconectado. El catálogo de Drive se eliminó de esta sesión.');setup.close();};
 async function api(path,params={},signal){if(!authorized())throw Error('Tu sesión de Google ha caducado. Pulsa «Conectar Google Drive» para renovarla.');const u=new URL('https://www.googleapis.com/drive/v3/'+path);Object.entries(params).forEach(([k,v])=>u.searchParams.set(k,v));const r=await fetch(u,{headers:{Authorization:'Bearer '+token},signal});if(!r.ok){if(r.status===401){token='';throw Error('La sesión de Google caducó. Renueva el acceso.');}if(r.status===403)throw Error('Google ha limitado la solicitud o tu cuenta no tiene permiso. Comprueba los permisos y vuelve a intentarlo más tarde.');if(r.status===404)throw Error('Google no encuentra la carpeta o el archivo para esta cuenta.');throw Error('Google Drive no respondió correctamente ('+r.status+').');}return r.json();}
 function cleanTitle(name){return name.replace(/\.(mkv|mp4|webm|avi|mov|m4v|ts)$/i,'').replace(/[._]/g,' ').replace(/\b(?:2160p|1080p|720p|480p|web[- ]?dl|bdrip|bluray|full hd)\b/gi,'').replace(/\s+/g,' ').trim();}
 function showLibrary(){window.noctraScanLibrary=isAdmin()?library:[];render();}
 window.noctraShowLibrary=showLibrary;
 window.noctraSaveScanned=()=>storeSet('noctra.drive.favorites',JSON.stringify(library.filter(x=>x.saved).map(x=>x.fileId)));
 const episodeDialog=document.createElement('dialog');episodeDialog.id='episodes-dialog';episodeDialog.className='hbo-fullpage';document.body.append(episodeDialog);
 const episodeEditDialog=document.createElement('dialog');
 episodeEditDialog.id='noctra-episode-edit';
 episodeEditDialog.innerHTML='<div class="dialog-top"><h2>Editar episodio</h2><button class="close" type="button" aria-label="Cerrar" data-icon="close"></button></div>'+
 '<form class="noctra-episode-edit-form"><label>Nombre<input name="title" maxlength="150" required></label><label>Sinopsis<textarea name="description" maxlength="1200" rows="5"></textarea></label><p class="hint">Se conserva aunque vuelvas a leer Google Drive.</p><p id="noctra-episode-edit-error" role="alert"></p><div class="button-row"><button class="primary" type="submit">Guardar</button><button type="button" class="secondary" id="noctra-episode-cancel">Cancelar</button></div></form>';
 document.body.append(episodeEditDialog);window.antooUI.hydrate(episodeEditDialog);
 episodeEditDialog.querySelector('.close').onclick=()=>episodeEditDialog.close();
 episodeEditDialog.querySelector('#noctra-episode-cancel').onclick=()=>episodeEditDialog.close();
 function editEpisode(m,seriesName,items,seasonKey=null){
   if(!isAdmin()||!m.cloud)return;
   const form=episodeEditDialog.querySelector('form');
   form.elements.title.value=m.episodeTitle||m.title;
   form.elements.description.value=m.episodeDescription||'';
   const error=episodeEditDialog.querySelector('#noctra-episode-edit-error');
   error.textContent='';
   form.onsubmit=async event=>{
     event.preventDefault();const button=form.querySelector('button[type="submit"]');
     button.disabled=true;error.textContent='Guardando…';
     try{
       await window.noctraCloud.request('/api/admin/metadata/episode',{method:'PATCH',body:{
         fileId:m.fileId,title:form.elements.title.value.trim(),
         description:form.elements.description.value.trim(),filename:m.title,path:m.path||''
       }});
       m.episodeTitle=form.elements.title.value.trim();
       m.episodeDescription=form.elements.description.value.trim();
       episodeEditDialog.close();
       await window.noctraCloud.reloadCatalog();
       const refreshed=(window.noctraCloud?.movies||[]).filter(x=>x.seriesName===seriesName);
       openEpisodes(seriesName,refreshed.length?refreshed:items,seasonKey);
     }catch(e){error.textContent=e.message;}
     finally{button.disabled=false;}
   };
   episodeEditDialog.showModal();
 }
 // Infer seasons for items that have not yet been enriched by the Worker.
 // Never confuse 1080p/years with episode numbers; ambiguous files remain separate.
 function seasonOf(m){
   const synced=Number(m.season);
   if(m.episode>0&&Number.isInteger(synced)&&synced>=0&&synced<=80)return synced;
   const title=String(m.title||'');
   const path=String(m.path||'');
   const joined=(path+' / '+title).replace(/[._-]/g,' ');
   const explicit=/(?:^|[^\p{L}\p{N}])(?:s|t)\s*0*(\d{1,2})\s*e\s*0*\d{1,3}(?!\d)/iu.exec(joined)||
     /(?:^|[^\d])(\d{1,2})\s*x\s*0*\d{1,3}(?!\d)/i.exec(joined);
   if(explicit)return Number(explicit[1]);
   const folder=/(?:^|[/\\ ])(?:temporada|season|temp|seas)\s*0*(\d{1,2})(?!\d)/i.exec(path);
   if(folder)return Number(folder[1]);
   return null;
 }
 function episodeOf(m){
   if(Number(m.episode)>0)return Number(m.episode);
   const title=String(m.title||'').replace(/[._-]/g,' ');
   const numbered=/(?:^|[^\p{L}\p{N}])(?:s|t)\s*\d{1,2}\s*e\s*0*(\d{1,3})(?!\d)/iu.exec(title)||
     /(?:^|[^\d])\d{1,2}\s*x\s*0*(\d{1,3})(?!\d)/i.exec(title)||
     /(?:episodio|episode|capitulo|capítulo|cap|ep)\s*0*(\d{1,3})(?!\d)/i.exec(title);
   if(numbered)return Number(numbered[1]);
   const folder=/(?:temporada|season|temp|seas)\s*\d{1,2}/i.test(String(m.path||''));
   const simple=folder?/^\s*0*(\d{1,3})(?:\s|$)/.exec(title):null;
   return simple?Number(simple[1]):null;
 }
 function uniqueSeasonItems(items){
   const unique=new Map(),unmatched=[];
   const quality=m=>(Number(Boolean(m.episodeTitle))*1e12)+(Number(m.height)||0)*1e6+(Number(m.size)||0);
   for(const m of items){
     const episode=episodeOf(m);
     if(episode===null){unmatched.push(m);continue;}
     const filename=String(m.title||'').replace(/\.(mkv|mp4|avi|mov|webm|m4v|ts)$/i,'')
       .replace(/[._-]+/g,' ').replace(/\s+/g,' ').trim().toLocaleLowerCase('es');
     const key=String(episode)+'|'+filename;
     const previous=unique.get(key);
     if(!previous||quality(m)>quality(previous))unique.set(key,m);
   }
   return [...unique.values(),...unmatched];
 }
 /* Orden de los episodios en un solo sitio: lo usan la ficha de la serie, el reproductor y «Continuar viendo». */
 const sameItem=(a,b)=>String(a?.fileId||a?.id)===String(b?.fileId||b?.id);
 const seasonLabel=key=>key==='unknown'?'Sin temporada':Number(key)===0?'Especiales':'Temporada '+Number(key);
 // Los especiales y lo que no tiene temporada van al final.
 const seasonRank=key=>key==='unknown'?1e6:Number(key)===0?1e5:Number(key);
 function compareEpisodes(a,b){
   const ea=episodeOf(a),eb=episodeOf(b);
   if(ea!==null&&eb!==null&&ea!==eb)return ea-eb;
   if(ea!==null&&eb===null)return -1;
   if(ea===null&&eb!==null)return 1;
   return String(a.path||'').localeCompare(String(b.path||''),'es',{numeric:true})||
     String(a.title||'').localeCompare(String(b.title||''),'es',{numeric:true});
 }
 function seasonsOf(items){
   const group=new Map();
   for(const m of items){
     const season=seasonOf(m),key=season===null?'unknown':String(season);
     if(!group.has(key))group.set(key,[]);
     group.get(key).push(m);
   }
   return [...group].sort((a,b)=>seasonRank(a[0])-seasonRank(b[0]))
     .map(([key,list])=>({key,label:seasonLabel(key),items:uniqueSeasonItems([...list].sort(compareEpisodes))}));
 }
 function seriesItems(name){
   const seen=new Set();
   return [...(window.noctraCloud?.movies||[]),...library].filter(m=>{
     const id=m.fileId||m.id;
     return m.seriesName===name&&!seen.has(id)&&seen.add(id);
   });
 }
 function locate(m){
   const seasons=seasonsOf(seriesItems(m?.seriesName)),number=episodeOf(m||{});
   const find=test=>{
     for(let season=0;season<seasons.length;season++){
       const index=seasons[season].items.findIndex(test);
       if(index>=0)return {seasons,season,index};
     }
     return null;
   };
   // Si es una copia repetida del mismo episodio, vale la que se muestra en la lista.
   return find(x=>sameItem(x,m))||(number===null?null:find(x=>seasonOf(x)===seasonOf(m)&&episodeOf(x)===number));
 }
 function neighbour(m,step){
   const at=locate(m);if(!at)return null;
   const {seasons,season,index}=at,number=episodeOf(m);
   for(let i=index+step;i>=0&&i<seasons[season].items.length;i+=step){
     const item=seasons[season].items[i];
     // Dos archivos del mismo episodio son dos versiones, no «el siguiente».
     if(number===null||episodeOf(item)!==number)return item;
   }
   // Solo se cambia de temporada entre las numeradas.
   const other=seasons[season+step];
   if(!other||!(Number(other.key)>0)||!(Number(seasons[season].key)>0))return null;
   return step>0?other.items[0]:other.items[other.items.length-1];
 }
 function episodeCode(m){
   const season=seasonOf(m),episode=episodeOf(m);
   if(episode===null)return '';
   return season===null?'Episodio '+episode:season===0?'Especial '+episode:'T'+season+':E'+episode;
 }
 // Nombre para mostrar: el del episodio o, si aún no tiene ficha, su número. El del archivo queda como último recurso.
 function episodeName(m,withNumber=false){
   const episode=episodeOf(m);
   if(m.episodeTitle)return withNumber&&episode!==null?episode+'. '+m.episodeTitle:m.episodeTitle;
   return episode===null?String(m.title||'Episodio'):'Episodio '+episode;
 }
 // Qué toca ver: lo último que quedó a medias, lo que sigue al último visto o el primero.
 function resumePoint(items){
   const seasons=seasonsOf(items),all=seasons.flatMap(s=>s.items);
   if(!all.length)return null;
   const started=all.map(m=>({m,entry:window.noctraWatchState?.entry?.(m)})).filter(x=>x.entry)
     .sort((a,b)=>Number(b.entry.updated)-Number(a.entry.updated))[0];
   if(started)return {media:started.m,mode:'resume'};
   const seen=m=>Boolean(window.noctraCloud?.isWatched?.(m));
   for(let i=all.length-1;i>=0;i--){
     if(!seen(all[i]))continue;
     const next=neighbour(all[i],1);
     if(next&&!seen(next))return {media:next,mode:'next'};
     break;
   }
   const pending=all.find(m=>!seen(m));
   return {media:pending||all[0],mode:pending&&pending!==all[0]?'next':'start'};
 }
 // Al cerrar el reproductor se vuelve a la ficha de la serie, en la temporada del último episodio que se vio.
 let backToSeries=false;
 function playEpisode(m,{from='',...options}={}){
   if(from!=='player')backToSeries=from==='series';
   const name=m.seriesName,at=locate(m),season=at?.seasons[at.season];
   if(season)window.noctraWatchState?.setQueue?.(season.items,season.items[at.index],name,season.key);
   if(backToSeries&&season){
     window.antooRoutes?.episode?.(m,name,seriesItems(name),season.key);
     window.noctraPlayerFullscreen?.setReturnInfo?.(()=>openEpisodes(name,seriesItems(name),season.key,m));
   }
   if(episodeDialog.open)episodeDialog.close();
   return m.cloud?window.noctraCloud.play(m,options):playMovie(m);
 }
 const minutesLeft=entry=>entry?.duration>0?Math.max(1,Math.round((entry.duration-entry.position)/60)):0;
 // Lo que el reproductor necesita saber de una serie: título, vecinos y lista de episodios.
 function forPlayer(m){
   const next=neighbour(m,1),previous=neighbour(m,-1),go=target=>playEpisode(target,{from:'player'});
   return {
     heading:{title:m.seriesTitle||m.seriesName,meta:[episodeCode(m),m.episodeTitle].filter(Boolean).join(' · ')||String(m.title||'')},
     nextEpisode:next?{code:episodeCode(next),title:next.episodeTitle||'',still:next.episodeStill||next.backdrop,poster:next.poster}:null,
     onNextEpisode:next?()=>go(next):null,
     onPreviousEpisode:previous?()=>go(previous):null,
     onPlayEpisode:go,
     getEpisodes:()=>({seasons:seasonsOf(seriesItems(m.seriesName)).map(s=>({key:s.key,label:s.label,items:s.items.map(item=>{
       const entry=window.noctraWatchState?.entry?.(item),left=minutesLeft(entry);
       return {id:String(item.fileId||item.id),media:item,number:episodeOf(item),title:episodeName(item,true),still:item.episodeStill,
         note:left?'Quedan '+left+' min':'',progress:entry?.duration>0?entry.position/entry.duration:0,
         watched:Boolean(window.noctraCloud?.isWatched?.(item)),current:sameItem(item,m)};
     })}))})
   };
 }
 window.noctraSeries={items:seriesItems,seasons:name=>seasonsOf(seriesItems(name)),code:episodeCode,name:episodeName,
   next:m=>neighbour(m,1),previous:m=>neighbour(m,-1),resumePoint:name=>resumePoint(seriesItems(name)),forPlayer,play:playEpisode};

 /* ───────── Página de una serie ───────── */
 let repaintSeries=null;
 document.addEventListener('noctra:watched-changed',()=>{if(episodeDialog.open)repaintSeries?.();});

 function episodeCard(m,name,items,season){
   const {el,icon,image,length,timeLeft,toggle}=window.antooUI,cloud=window.noctraCloud;
   const title=episodeName(m,true),still=image(m.episodeStill,'w780'),number=episodeOf(m);
   const entry=window.noctraWatchState?.entry?.(m),progress=window.noctraWatchState?.progressElement?.(m,'noctra-episode-progress');
   const blank=()=>el('span',{class:'noctra-episode-blank',text:number??''});
   const card=el('div',{class:'episode-item noctra-episode-entry',dataset:{fileId:String(m.fileId||'')}},
     el('button',{class:'noctra-episode-play',type:'button',dataset:{episodeRoute:window.antooRoutes?.episodePath?.(m,name,items,season)||''},onclick:()=>playEpisode(m,{from:'series'})},
       el('span',{class:'noctra-episode-thumb'},
         still?el('img',{class:'noctra-episode-still',src:still,alt:'',loading:'lazy',decoding:'async',onerror:e=>e.target.replaceWith(blank())}):blank(),
         el('span',{class:'noctra-episode-cue',html:icon('play'),'aria-hidden':'true'}),progress),
       el('span',{class:'noctra-episode-text'},
         el('strong',{text:title}),
         el('small',{text:[length(m.duration),entry&&timeLeft(entry)].filter(Boolean).join(' · ')}),
         m.episodeDescription&&el('span',{class:'noctra-episode-plot',text:m.episodeDescription}),
         isAdmin()&&el('small',{class:'noctra-episode-filename',text:m.filename||m.title}))));
   const tools=el('div',{class:'noctra-episode-tools'});
   if(isAdmin()&&m.cloud)tools.append(el('button',{class:'secondary hbo-round noctra-episode-edit',type:'button',title:'Editar','aria-label':'Editar '+title,html:icon('edit'),onclick:()=>editEpisode(m,name,items,season)}));
   if(cloud?.setWatched&&m.fileId){
     const seen=toggle({name:'Visto: '+title,compact:true,read:()=>cloud.isWatched(m),change:value=>cloud.setWatched(m,value),
       off:{icon:'eye',hint:'Marcar como visto'},on:{icon:'check',hint:'Visto. Pulsa para marcar como pendiente'}});
     seen.classList.add('noctra-episode-seen');tools.append(seen);
   }
   card.append(tools);
   card.repaint=()=>{card.classList.toggle('is-watched',Boolean(cloud?.isWatched?.(m)));card.querySelector('.noctra-episode-seen')?.paint();};
   card.repaint();
   return card;
 }

 function openEpisodes(name,items,preferredSeason=null,focusOn=null){
   const {el,icon,facts,plural,timeLeft,toggle,page:build}=window.antooUI,cloud=window.noctraCloud;
   const seasons=seasonsOf(items);if(!seasons.length)return;
   const about=window.antooCatalog.info({series:items,name}),count=seasons.reduce((n,s)=>n+s.items.length,0);
   const find=key=>seasons.find(s=>s.key===String(key));
   // Se abre en la temporada pedida o en la del episodio que toca ver.
   let current=(preferredSeason!==null&&find(preferredSeason))||seasons.find(s=>s.items.some(m=>sameItem(m,resumePoint(items)?.media)))||seasons[0];

   const play=el('button',{class:'primary hbo-series-play',type:'button',onclick:()=>{
     const next=resumePoint(items);if(next)playEpisode(next.media,{from:'series'});
   }});
   const upNext=el('div',{class:'hbo-page-progress'});
   const save=items[0].cloud&&cloud?.saveFavorite&&toggle({name:'Mi lista',read:()=>items.some(m=>m.saved),change:()=>cloud.saveFavorite(items[0]),
     off:{icon:'plus',text:'Mi lista',hint:'Añadir a Mi lista'},on:{icon:'check',text:'En mi lista',hint:'Quitar de Mi lista'}});

   const list=el('div',{class:'episode-list noctra-episode-catalog',id:'noctra-season-episode-list'});
   const tally=el('span',{class:'hbo-episodes-count',role:'status'});
   const picker=el('select',{class:'hbo-season-select','aria-label':'Temporada',hidden:seasons.length<2,onchange:()=>{
     current=find(picker.value);fill();window.antooRoutes?.season?.(name,items,current.key);
   }},seasons.map(s=>el('option',{value:s.key,text:s.label})));
   const whole=seasons.length>1?'temporada':'serie';
   const markAll=cloud?.setWatched&&toggle({name:'Marcar la '+whole+' como vista',read:()=>current.items.every(m=>cloud.isWatched(m)),change:value=>cloud.setWatched(current.items,value),
     off:{icon:'eye',text:'Marcar <span class="hbo-wide-only">'+whole+'</span> vista',hint:'Marcar todos sus episodios como vistos'},on:{icon:'check',text:'Vista entera',hint:'Marcar todos sus episodios como pendientes'}});
   markAll&&markAll.classList.add('hbo-mark-season');

   const paintNext=()=>{
     const next=resumePoint(items),code=episodeCode(next.media),entry=next.mode==='resume'&&window.noctraWatchState?.entry?.(next.media);
     play.innerHTML=icon('play')+'<span></span>';
     play.lastChild.textContent=(next.mode==='resume'?'Continuar':'Ver')+' '+(code||episodeName(next.media));
     const bar=entry&&window.noctraWatchState.progressElement(next.media,'ui-progress'),label=[next.media.episodeTitle,entry&&timeLeft(entry)].filter(Boolean).join(' · ');
     upNext.replaceChildren(...[bar,label&&el('span',{text:label})].filter(Boolean));
     upNext.hidden=!upNext.childElementCount;
   };
   const repaint=()=>{
     const seen=current.items.filter(m=>cloud?.isWatched?.(m)).length;
     tally.textContent=plural(current.items.length,'episodio','episodios')+(seen?' · '+plural(seen,'visto','vistos'):'');
     for(const card of list.children)card.repaint();
     markAll&&markAll.paint();paintNext();
   };
   function fill(){
     picker.value=current.key;
     list.replaceChildren(...current.items.map(m=>episodeCard(m,name,items,current.key)));
     repaint();
   }

   const others=window.antooCatalog.entries().filter(e=>e.series&&e.name!==name)
     .map(entry=>({entry,same:window.antooCatalog.info(entry).genre===about.genre})).sort((a,b)=>b.same-a.same).map(x=>x.entry);
   episodeDialog.replaceChildren(build({
     className:'hbo-page--series',
     title:about.title,
     movie:about,
     onBack:()=>window.antooRoutes?.back?.(episodeDialog),
     copy:[
       el('div',{class:'ui-facts'},facts(about,seasons.length>1?plural(seasons.length,'temporada','temporadas'):plural(count,'episodio','episodios'))),
       about.description&&el('p',{class:'hbo-page-text',text:about.description}),
       upNext,
       el('div',{class:'button-row'},play,save)
     ],
     body:[
       el('section',{class:'hbo-episodes','aria-label':'Episodios'},
         el('div',{class:'hbo-episodes-bar'},el('h3',{text:'Episodios'}),picker,tally,markAll),list),
       others.length>0&&window.antooRails?.rail('Otras series',others,{heading:'h3'})
     ]
   }));
   fill();
   repaintSeries=repaint;
   if(!episodeDialog.open)episodeDialog.showModal();
   play.focus({preventScroll:true});
   episodeDialog.scrollTop=0;
   if(focusOn)requestAnimationFrame(()=>{
     const card=[...list.children].find(x=>x.dataset.fileId===String(focusOn.fileId));
     card?.scrollIntoView({block:'center'});card?.querySelector('.noctra-episode-play')?.focus({preventScroll:true});
   });
   if(preferredSeason!==null)window.antooRoutes?.season?.(name,items,current.key);
   else window.antooRoutes?.series?.(name,items);
 }
 window.noctraOpenEpisodes=openEpisodes;

 async function scan(){if(!isAdmin())return;if(scanning)return;if(!authorized()){status('Conecta Google Drive para actualizar.');return;}scanning=true;$('#sync-drive').textContent='Cancelar';$('#sync-drive').disabled=false;aborter=new AbortController();const signal=aborter.signal,found=[],queue=[{id:config.root,path:[]}],visited=new Set();let scanned=0;
 try{await api('files/'+config.root,{fields:'id,name,mimeType',supportsAllDrives:'true'},signal);
 while(queue.length){const folder=queue.shift();if(visited.has(folder.id))continue;visited.add(folder.id);let next='';do{const data=await api('files',{q:`'${folder.id}' in parents and trashed = false`,fields:'nextPageToken,incompleteSearch,files(id,name,mimeType,size,videoMediaMetadata,shortcutDetails)',pageSize:'1000',pageToken:next,includeItemsFromAllDrives:'true',supportsAllDrives:'true'},signal);if(data.incompleteSearch)throw Error('Drive devolvió una búsqueda incompleta. Conservamos el catálogo anterior para evitar omisiones.');for(const f of data.files||[]){if(f.mimeType===FOLDER)queue.push({id:f.id,path:[...folder.path,f.name]});else if(f.mimeType?.startsWith('video/')||/\.(mkv|mp4|webm|avi|mov|m4v|ts)$/i.test(f.name)){const seriesAt=folder.path.findIndex(p=>/^series?$/i.test(p));const m={id:'gdrive-'+f.id,fileId:f.id,title:cleanTitle(f.name),filename:f.name,genre:'Otros',drive:`https://drive.google.com/file/d/${f.id}/view`,variants:[],saved:false,added:0,connected:true,poster:'',path:folder.path.join(' / '),seriesName:seriesAt>=0?folder.path[seriesAt+1]||'Series':'',width:f.videoMediaMetadata?.width||null,height:f.videoMediaMetadata?.height||null,size:Number(f.size||0)};found.push(m);}}next=data.nextPageToken||'';status(`Explorando ${folder.path.join(' / ')||'carpeta principal'} · ${found.length} videos encontrados`);}while(next);scanned++;}
 const favorites=new Set(storedJSON('noctra.drive.favorites',[]));library=found.map(m=>({...m,saved:favorites.has(m.fileId)}));lastScan=new Date().toLocaleTimeString('es');status(`${library.length} videos · ${scanned} carpetas · Actualizado a las ${lastScan}`);showLibrary();
 }catch(e){status(e.name==='AbortError'?'Exploración cancelada. Se conserva el catálogo anterior.':e.message);}finally{scanning=false;$('#sync-drive').textContent='Actualizar';}}
 $('#sync-drive').onclick=()=>{if(!isAdmin())return;scanning?aborter.abort():scan();};
 // Folder lists stay in memory: never publish a snapshot of private Drive contents.
 // El acceso solo se renueva cuando alguien pulsa el botón; el permiso de Google nunca se guarda.
 setInterval(()=>{if(token&&!authorized()){token='';status('La sesión de Google caducó. Renueva el acceso para seguir leyendo Drive.');}},30000);
 // Mover los controles Google al diálogo privado de administración.
 window.noctraDriveAdmin={
   mount(target){
     if(!isAdmin()||!target)return;
     target.append(panel);
     panel.hidden=false;
   },
   openSetup(){if(isAdmin())openSetup();}
 };
})();
