/* ANTOO · progreso sincronizado, actividad y episodios. */
(()=>{
 'use strict';
 const $=id=>document.getElementById(id);
 let queue=null,active=null,timer=0,overlay=null,lastSaved=0,lastSync=0,syncing=null;
 const account=()=>String(window.noctraCloud?.scope||window.noctraCloud?.user?.id||'anonymous');
 const storageKey=()=>`noctra2.watch-progress.${account()}`;
 const read=()=>{try{const v=JSON.parse(localStorage.getItem(storageKey())||'[]');return Array.isArray(v)?v.filter(x=>x&&x.fileId&&Number(x.position)>0):[];}catch{return [];}};
 function write(items){try{localStorage.setItem(storageKey(),JSON.stringify(items.slice(0,100)));}catch(e){console.warn('ANTOO: no se pudo guardar el progreso.',e);}}
 const mediaId=m=>'gdrive-'+String(m?.fileId||'');
 function api(){return window.noctraCloud?.request;}
 function readPlayerMetrics(player,timeScale){
   let rawPos=0,rawDur=0,status=0,ended=false;
   try{
     rawPos=typeof player.getCurrentTime==='function'?Number(player.getCurrentTime()):Number(player.currentTime);
     rawDur=typeof player.getDuration==='function'?Number(player.getDuration()):Number(player.duration);
     status=Number(player.getStatus?.()??0);
     ended=Boolean(player.ended);
   }catch{}
   const scale=Number(timeScale)||1;
   const position=Number.isFinite(rawPos)?rawPos/scale:NaN;
   const duration=Number.isFinite(rawDur)&&rawDur>0?rawDur/scale:0;
   return {position,duration,status,ended};
 }
 function markSynced(fileId){
   const list=read();
   let changed=false;
   for(const item of list){
     if(String(item.fileId)===String(fileId)&&item.dirty){item.dirty=false;changed=true;}
   }
   if(changed)write(list);
 }
 async function syncFromServer(){
   if(!window.noctraCloud?.user||!api())return;
   if(syncing)return syncing;
   syncing=(async()=>{
     try{
       const data=await api()('/api/watch/progress');
       const remote=Array.isArray(data.progress)?data.progress:[],local=read(),byId=new Map(remote.map(x=>[String(x.fileId),{...x,dirty:false}]));
       for(const item of local){
         const id=String(item.fileId),server=byId.get(id);
         // Solo volver a subir al servidor si el registro existe en el servidor y el local es más reciente,
         // o si fue guardado offline (dirty) y nunca se confirmó en el servidor.
         // Si ya se había sincronizado y el servidor lo borró, significa que se completó en otro dispositivo.
         const shouldPush=server?(Number(item.updated||0)>Number(server.updated||0)):Boolean(item.dirty);
         if(shouldPush){
           await api()('/api/watch/progress',{method:'POST',body:{mediaId:'gdrive-'+id,position:Number(item.position)||0,duration:Number(item.duration)||0}});
           byId.set(id,{...item,dirty:false});
         }
       }
       const merged=[...byId.entries()].map(([fileId,x])=>({fileId,position:Math.round(Number(x.position)||0),duration:Math.round(Number(x.duration)||0),updated:Number(x.updated)||Date.now(),dirty:false})).filter(x=>x.position>0&&!(x.duration>0&&x.position/x.duration>=.96)).sort((a,b)=>b.updated-a.updated).slice(0,100);
       write(merged);lastSync=Date.now();render();
     }catch(e){console.warn('ANTOO: no se pudo sincronizar el progreso.',e);}
     finally{syncing=null;}
   })();return syncing;
 }
 // La primera vez espera (como mucho ms) a que llegue el avance guardado en el servidor.
 function ready(ms=1500){
   if(lastSync)return Promise.resolve();
   return Promise.race([syncFromServer(),new Promise(done=>setTimeout(done,ms))]);
 }
 function sendEvent(type,media,errorCode='',keepalive=false){
   const send=api();if(!send||!media?.fileId)return;
   void send('/api/watch/event',{method:'POST',keepalive,body:{type,mediaId:mediaId(media),...(type==='error'?{errorCode}:{})}}).catch(e=>console.warn('ANTOO: no se pudo registrar la actividad.',e));
 }
 function progressEntry(fileId){
   return read().find(x=>String(x.fileId)===String(fileId));
 }
 function getResumeAt(media){return Number(progressEntry(media?.fileId)?.position)||0;}
 // Avance guardado de un título: {position, duration, updated} o nada.
 const entry=media=>progressEntry(media?.fileId)||null;
 // Todo lo empezado, primero lo más reciente.
 const entries=()=>read().sort((a,b)=>Number(b.updated)-Number(a.updated));
 function progressElement(media,className='noctra-item-progress'){
   const entry=progressEntry(media?.fileId);
   if(!entry)return null;
   const duration=Number(entry.duration)||0,position=Number(entry.position)||0;
   const percent=duration>0?Math.max(1,Math.min(100,position/duration*100)):2;
   const track=document.createElement('span');track.className=className;
   track.setAttribute('role','progressbar');track.setAttribute('aria-valuemin','0');track.setAttribute('aria-valuemax','100');
   track.setAttribute('aria-valuenow',String(Math.round(percent)));
   track.setAttribute('aria-label',duration>0?'Progreso: '+Math.round(percent)+'%':'Progreso guardado');
   const fill=document.createElement('span');fill.style.width=percent+'%';track.append(fill);
   return track;
 }
 function decorateCards(){
   document.querySelectorAll('.movie-card[data-file-id]').forEach(card=>{
     card.querySelector('.noctra-card-progress')?.remove();
     const track=progressElement({fileId:card.dataset.fileId},'noctra-card-progress');
     if(track)card.querySelector('.poster')?.append(track);
     card.querySelector('.noctra-seen-badge')?.remove();
     if(window.noctraCloud?.isWatched?.({fileId:card.dataset.fileId})){
       const b=document.createElement('span');b.className='noctra-seen-badge';b.innerHTML=window.antooUI.icon('check')+'<span>Visto</span>';
       card.querySelector('.poster')?.append(b);
     }
   });
 }
 function render(){decorateCards();document.dispatchEvent(new CustomEvent('noctra:progress-changed'));}
 function setQueue(items,current,name,season){
   const index=items.findIndex(m=>String(m.fileId)===String(current?.fileId));
   queue=index<0?null:{items,index,name,season};
 }
 function clearOverlay(){overlay?.remove();overlay=null;}
 function next(){
   if(!queue||queue.index+1>=queue.items.length)return;
   const m=queue.items[queue.index+1];queue.index++;
   window.antooRoutes?.episode?.(m,queue.name,queue.items,String(queue.season));
   window.noctraCloud?.play(m);
 }
 function save(force=false){
   if(!active)return;
   const now=Date.now();if(!force&&now-lastSaved<9000)return;
   const {position,duration}=readPlayerMetrics(active.player,active.timeScale);
   if(!Number.isFinite(position)||position<1)return;
   lastSaved=now;
   const fileId=String(active.media.fileId);
   const list=read().filter(x=>String(x.fileId)!==fileId);
   if(duration>0&&position/duration>=.96){
     write(list);render();
     if(!active.completed){
       active.completed=true;
       window.noctraCloud?.markWatchedLocal?.(fileId,true);
       sendEvent('complete',active.media,'',force);
       void api()?.('/api/watch/progress',{method:'POST',keepalive:force,body:{mediaId:mediaId(active.media),position:Math.round(position),duration:Math.round(duration),completed:true}}).catch(()=>{});
     }
     return;
   }
   if(window.noctraCloud?.isWatched?.(active.media))window.noctraCloud.markWatchedLocal(fileId,false);
   list.unshift({fileId,position:Math.round(position),duration:Math.round(duration),updated:now,dirty:true});
   write(list);render();
   if(force||now-lastSync>15000){
     lastSync=now;
     const req=api()?.('/api/watch/progress',{method:'POST',keepalive:force,body:{mediaId:mediaId(active.media),position:Math.round(position),duration:Math.round(duration)}});
     if(req)void req.then(()=>markSynced(fileId)).catch(e=>console.warn('ANTOO: no se pudo guardar el progreso en el servidor.',e));
   }
 }
 function update(){
   if(!active)return;
   save();
   const {position,duration,status,ended}=readPlayerMetrics(active.player,active.timeScale);
   const hasNext=!!queue&&String(queue.items[queue.index]?.fileId)===String(active.media.fileId)&&queue.index+1<queue.items.length;
   if(!hasNext||!overlay)return;
   const remaining=duration>0?duration-position:NaN;
   // El reproductor universal ya trae su propia tarjeta «Siguiente episodio» con cuenta atrás.
   const shouldShow=!window.antooUniversalPlayer?.active&&(status===7||ended||(Number.isFinite(remaining)&&remaining>0&&remaining<=90));
   overlay.hidden=!shouldShow;
   if(shouldShow){
     const nextItem=queue.items[queue.index+1];
     overlay.querySelector('strong').textContent='Siguiente episodio · '+(nextItem.episodeTitle||nextItem.title);
   }
 }
 function attach(player,{media,resumeAt=0,timeScale=1000}={}){
   detach();if(!player||!media?.fileId)return;
   active={player,media,timeScale:Number(timeScale)||1000,completed:false};lastSaved=0;
   sendEvent('play',media);
   if(!queue||String(queue.items[queue.index]?.fileId)!==String(media.fileId))queue=null;
   overlay=document.createElement('button');overlay.type='button';overlay.className='noctra-next-episode';overlay.hidden=true;
   overlay.innerHTML='<span></span><strong>Siguiente episodio</strong><span aria-hidden="true">▶</span>';
   overlay.onclick=next;
   $('frame-container')?.append(overlay);
   timer=setInterval(update,1000);
 }
 function detach(player){
   if(player&&active?.player!==player)return;
   if(active){save(true);clearInterval(timer);timer=0;active=null;}
   clearOverlay();
 }
 function getNext(){
   if(!queue||queue.index+1>=queue.items.length)return null;
   return queue.items[queue.index+1]||null;
 }
 // Quita un título de «Continuar viendo» (en este dispositivo y, con remote, en el servidor).
 function clearProgress(fileId,{remote=false}={}){
   const id=String(fileId||'');if(!id)return;
   write(read().filter(x=>String(x.fileId)!==id));render();
   if(remote)void api()?.('/api/watch/progress',{method:'POST',body:{mediaId:'gdrive-'+id,remove:true}}).catch(e=>console.warn('ANTOO: no se pudo quitar el progreso.',e));
 }
 window.addEventListener('pagehide',()=>save(true));
 window.noctraWatchState={entry,entries,ready,render,decorateCards,clearProgress,progressElement,getResumeAt,getNext,playNext:next,setQueue,attach,detach,syncFromServer,readPlayerMetrics,reportError(media,code='PLAYER_ERROR'){sendEvent('error',media,code);},resume(media){
   if(!media)return;
   const options={resumeAt:getResumeAt(media)};
   if(media.seriesName&&window.noctraSeries)window.noctraSeries.play(media,options);
   else window.noctraCloud?.play(media,options);
 }};
 decorateCards();
})();
