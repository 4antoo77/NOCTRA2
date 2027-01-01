/* ANTOO · Series y episodios: orden, temporadas, qué toca ver y la página de cada serie. */
(() => {
 'use strict';
 const isAdmin=()=>window.noctraCloud?.user?.role==='admin';
 const episodeDialog=document.createElement('dialog');episodeDialog.id='episodes-dialog';episodeDialog.className='hbo-fullpage';document.body.append(episodeDialog);
 const episodeEditDialog=document.createElement('dialog');
 episodeEditDialog.id='noctra-episode-edit';
 episodeEditDialog.innerHTML='<div class="dialog-top"><h2>Editar episodio</h2><button class="close" type="button" aria-label="Cerrar" data-icon="close"></button></div>'+
 '<form class="noctra-episode-edit-form"><label>Nombre<input name="title" maxlength="150" required></label><label>Sinopsis<textarea name="description" maxlength="1200" rows="5"></textarea></label><p class="hint">Se conserva aunque actualices el catálogo.</p><p id="noctra-episode-edit-error" role="alert"></p><div class="button-row"><button class="primary" type="submit">Guardar</button><button type="button" class="secondary" id="noctra-episode-cancel">Cancelar</button></div></form>';
 document.body.append(episodeEditDialog);window.antooUI.hydrate(episodeEditDialog);
 episodeEditDialog.querySelector('.close').onclick=()=>episodeEditDialog.close();
 episodeEditDialog.querySelector('#noctra-episode-cancel').onclick=()=>episodeEditDialog.close();
 function editEpisode(m,seriesName,items,seasonKey=null){
   if(!isAdmin())return;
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
 const seriesItems=name=>(window.noctraCloud?.movies||[]).filter(m=>m.seriesName===name);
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
   return window.noctraCloud.play(m,options);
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
   if(isAdmin())tools.append(el('button',{class:'secondary hbo-round noctra-episode-edit',type:'button',title:'Editar','aria-label':'Editar '+title,html:icon('edit'),onclick:()=>editEpisode(m,name,items,season)}));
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
   const save=cloud?.saveFavorite&&toggle({name:'Mi lista',read:()=>items.some(m=>m.saved),change:()=>cloud.saveFavorite(items[0]),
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
})();
