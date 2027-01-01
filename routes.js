/* ANTOO | SPA routes with shareable movie, series and episode URLs.
 * Everything stays in the same application; private media remain authenticated.
 */
(()=>{
 'use strict';
 const PREFIX='/antoopelis';
 const addPrefix=path=>path==='/'?PREFIX+'/':PREFIX+path;
 const currentPath=()=>location.pathname.startsWith(PREFIX+'/')?location.pathname.slice(PREFIX.length)||'/':'/';
 const fallback=new URL(location.href).searchParams.get('__route');
 if(fallback){
   try{
     const dest=new URL(fallback,location.origin);
     if(dest.origin===location.origin&&dest.pathname.startsWith(PREFIX+'/'))
       history.replaceState(history.state,'',dest.pathname+dest.search+dest.hash);
   }catch{}
 }
 let ready=false,restoring=false;
 const hash=value=>{
   let result=2166136261;
   for(const c of String(value)){result^=c.charCodeAt(0);result=Math.imul(result,16777619);}
   return (result>>>0).toString(36);
 };
 const slug=value=>String(value||'titulo')
   .normalize('NFD').replace(/[\u0300-\u036f]/g,'')
   .toLowerCase().replace(/[^a-z0-9]+/g,'-')
   .replace(/^-|-$/g,'').slice(0,65).replace(/-$/,'')||'titulo';
 const seriesBase=(name,items=[])=>'/series/'+slug(items.find(x=>x.seriesTitle)?.seriesTitle||name)+'--'+hash(name);
 const movieBase=m=>'/peliculas/'+slug(m.title)+'--'+hash(m.fileId||m.id||m.title);
 const seasonPath=(name,items,key)=>seriesBase(name,items)+'/temporada/'+encodeURIComponent(String(key));
 const episodePath=(m,name,items,key)=>seasonPath(name,items,key)+
   '/episodio/'+slug(m.episodeTitle||m.title)+'--'+hash(m.fileId||m.id||m.title);
 const layer=path=>path.startsWith('/peliculas/')||path.startsWith('/series/');
 const sectionPath=()=>page==='list'?'/mi-lista':page!=='library'?'/':window.noctraMediaCategory==='series'?'/series':'/peliculas';
 // Abrir una ficha o una serie añade un paso al historial, así «Atrás» la cierra y deja la sección como estaba.
 function navigate(path,replace=false){
   if(restoring||!path||addPrefix(path)===location.pathname)return;
   const state=replace?history.state:{antoo:true,under:layer(path)};
   try{history[replace?'replaceState':'pushState'](state,'',addPrefix(path));}catch{}
 }
 function section(){navigate(sectionPath());}
 // Volver al paso anterior; quien llegó con un enlace directo no lo tiene y se queda en la sección.
 function back(dialog){
   if(layer(currentPath())&&history.state?.under)return history.back();
   if(dialog?.open)dialog.close();
   if(layer(currentPath()))navigate(sectionPath(),true);
 }
 // Lo que tapa la página (el reproductor, el panel de administrar) también es un paso: «Atrás» lo cierra sin salir
 // de donde estabas. «inner» cierra antes lo que haya abierto dentro; si cerró algo, el paso se queda.
 const player=document.getElementById('player'),steps=[];
 let retiring=false;
 function step(node,name,inner){
   steps.push({node,name,inner});
   new MutationObserver(()=>{
     if(node.open){if(!history.state?.[name])try{history.pushState({...history.state,[name]:true},'',location.href);}catch{}}
     else if(history.state?.[name]){retiring=true;history.back();}
   }).observe(node,{attributes:true,attributeFilter:['open']});
 }
 step(player,'player');
 // Al recargar con algo puesto, su paso ya no tiene sentido.
 if(history.state?.player||history.state?.admin){retiring=true;history.back();}
 const catalog=()=>window.noctraCloud?.movies||[];
 function groups(){
   const out=new Map();
   for(const m of catalog()){
     if(!m?.seriesName)continue;
     if(!out.has(m.seriesName))out.set(m.seriesName,[]);
     out.get(m.seriesName).push(m);
   }
   return out;
 }
 function closeDialogs(){
   // A history navigation should not reopen the previous title after closing playback.
   window.noctraPlayerFullscreen?.setReturnInfo?.(null);
   for(const id of ['player','details','episodes-dialog']){
     const node=document.getElementById(id);
     if(node?.open)node.close();
   }
 }
 function findHash(path,type){
   const suffix=path.split('/')[2]?.match(/--([a-z0-9]+)$/)?.[1];
   if(!suffix)return null;
   if(type==='movie')
     return catalog().find(m=>!m.seriesName&&hash(m.fileId||m.id||m.title)===suffix)||null;
   for(const [name,items] of groups())
     if(hash(name)===suffix)return {name,items};
   return null;
 }
 function markEpisode(path){
   const entries=document.querySelectorAll('#noctra-season-episode-list .noctra-episode-play');
   const target=[...entries].find(el=>el.dataset.episodeRoute===path);
   if(target){
     target.classList.add('antoo-episode-linked');
     target.setAttribute('aria-current','true');
     target.scrollIntoView({block:'nearest'});
   }
 }
 function safeDecodeURI(value){
   try{return decodeURI(value);}catch{return String(value||'/');}
 }
 function restore(first=false){
   if(!ready||restoring||document.body.classList.contains('auth-locked'))return;
   restoring=true;
   try{
     const path=safeDecodeURI(currentPath());
     const movieRoute=path.startsWith('/peliculas/');
     const seriesRoute=path.startsWith('/series/');
     closeDialogs();
     const mode=movieRoute?'movies':seriesRoute||path==='/series'?'series':'movies';
     const sectionName=path==='/mi-lista'?'list':path==='/'?'home':'library';
     // Una ficha se abre encima de la sección que ya se ve; solo un enlace directo elige cuál queda debajo.
     if(first||(!layer(path)&&addPrefix(path)!==addPrefix(sectionPath()))){
       window.noctraSetCategory?.(mode);
       setPage(sectionName);
     }
     if(movieRoute){
       const m=findHash(path,'movie');
       if(m)openDetail(m);
       else toast('Esa película no está disponible en tu catálogo');
     }else if(seriesRoute){
       const match=findHash(path,'series');
       if(match&&typeof window.noctraOpenEpisodes==='function'){
         const tail=path.replace(/^\/series\/[^/]+/,'');
         const season=tail.match(/^\/temporada\/([^/]+)/)?.[1]||null;
         window.noctraOpenEpisodes(match.name,match.items,season);
         if(tail.includes('/episodio/'))requestAnimationFrame(()=>markEpisode(addPrefix(path)));
       }else toast('Esa serie no está disponible en tu catálogo');
     }
   }catch(e){console.warn('ANTOO route:',e);}
   finally{restoring=false;}
 }
 const api={
   get isRestoring(){return restoring;},
   moviePath:m=>addPrefix(movieBase(m)),
   seriesPath:(name,items)=>addPrefix(seriesBase(name,items)),
   seasonPath:(name,items,key)=>addPrefix(seasonPath(name,items,key)),
   episodePath:(m,name,items,key)=>addPrefix(episodePath(m,name,items,key)),
   section,
   detail(m){if(m&&!m.seriesName)navigate(movieBase(m));},
   series(name,items){navigate(seriesBase(name,items));},
   // Cambiar de temporada o de episodio no suma pasos al historial.
   season(name,items,key){navigate(seasonPath(name,items,key),layer(currentPath()));},
   episode(m,name,items,key){navigate(episodePath(m,name,items,key),layer(currentPath()));},
   back,step,
   onCatalogReady(){installCloseHandlers();if(!ready){ready=true;restore(true);}},
   restore
 };
 window.antooRoutes=api;
 window.addEventListener('popstate',()=>{
   // Al cerrarse, retiró su propio paso: no hay nada que mover.
   if(retiring){retiring=false;return;}
   const covering=steps.find(x=>x.node.open&&!history.state?.[x.name]);
   if(!covering)return restore();
   if(covering.inner?.()){retiring=true;history.forward();}else covering.node.close();
 });
 // Details already exist at startup; the episodes dialog is created on login.
 function installCloseHandlers(){
 for(const id of ['details','episodes-dialog']){
   const dlg=document.getElementById(id);
   if(!dlg||dlg.dataset.antooRoutesCloseBound)continue;
   dlg.dataset.antooRoutesCloseBound='yes';
   // Escape hace lo mismo que el botón Volver.
   dlg.addEventListener('cancel',e=>{if(e.target===dlg){e.preventDefault();back(dlg);}});
   dlg.addEventListener('close',()=>setTimeout(()=>{
     if(!restoring&&!document.querySelector('#player[open],#details[open],#episodes-dialog[open]')&&layer(currentPath()))back();
   },80));
 }
 }
 installCloseHandlers();
})();
