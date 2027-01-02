(() => {
  'use strict';
  // Apariencia elegida en este dispositivo (tema y tamaño de letra), antes de pintar nada más.
  try{const fs=localStorage.getItem('noctra2.ui.font');if(fs)document.documentElement.dataset.font=fs;localStorage.removeItem('noctra2.ui.theme');}catch{}
  const cfg=window.NOCTRA2_CONFIG||{};
  const root=String(cfg.API_BASE||'').replace(/\/+$/,'');
  const validApi=/^https:\/\/[a-z\d.-]+(?::\d+)?$/i.test(root)&&!root.includes('TU-WORKER');
  const form=document.getElementById('noctra-login-form'),setup=document.getElementById('noctra-setup');
  const error=document.getElementById('login-error');
  const $=id=>document.getElementById(id);
  const {el,icon,plural,ago}=window.antooUI;
  const rememberedKey='noctra2.remembered-token';
  const rememberInput=$('login-remember');
  const readStorage=(store,key)=>{try{return store.getItem(key)||'';}catch{return '';}};
  const clearSession=()=>{try{sessionStorage.removeItem('noctra2.token');localStorage.removeItem(rememberedKey);}catch{}};
  // Sesión por cookie HttpOnly: se activa sola cuando la API está bajo el mismo sitio (p. ej. api.antooserver.win)
  // y se puede forzar con COOKIE_SESSIONS en config.js. Así el token nunca queda al alcance del JavaScript.
  const PUBLIC_SUFFIXES=new Set(['workers.dev','github.io','pages.dev','netlify.app','vercel.app']);
  function sameSiteApi(){
    try{
      const site=h=>h.split('.').slice(-2).join('.');
      const a=site(new URL(root).hostname),b=site(location.hostname);
      return a===b&&a.includes('.')&&!PUBLIC_SUFFIXES.has(a);
    }catch{return false;}
  }
  const cookieMode=cfg.COOKIE_SESSIONS===true||(cfg.COOKIE_SESSIONS!==false&&validApi&&sameSiteApi());
  let token=cookieMode?'':readStorage(sessionStorage,'noctra2.token')||readStorage(localStorage,rememberedKey),me=null,loaded=false,catalogReady=false,cloud=[];
  // Perfil activo (cabecera X-Profile) y sus listas: «Mi lista» y títulos vistos viven en el servidor por perfil.
  let profileId=0,profileInfo=null,serverLists=false,favSet=new Set(),watchedSet=new Set();
  const itemKey=m=>m?.seriesName?'tv:'+m.seriesName:String(m?.fileId||'');
  if(cookieMode){
    // Elimina tokens guardados por versiones anteriores: ya no hacen falta y un XSS podría robarlos.
    try{sessionStorage.removeItem('noctra2.token');}catch{}
  }
  if(rememberInput)rememberInput.checked=!!readStorage(localStorage,rememberedKey);
  function saveSession(value,remember){
    clearSession();token=cookieMode?'':value;
    if(cookieMode){try{if(remember)localStorage.setItem(rememberedKey,'1');}catch{}return;}
    try{(remember?localStorage:sessionStorage).setItem(remember?rememberedKey:'noctra2.token',value);}catch{
      // Browsers in private mode may forbid persistent storage.
      try{sessionStorage.setItem('noctra2.token',value);}catch{}
    }
  }
  // Si no hay nada que enseñar ocupa la pantalla; si ya había títulos, es una línea encima de ellos.
  function catalogNotice(title='',text=''){
    $('noctra-catalog-notice')?.remove();
    document.body.classList.toggle('sin-catalogo',Boolean(title)&&!cloud.length);
    if(!title)return;
    const retry=el('button',{class:cloud.length?'secondary':'primary',type:'button',text:'Volver a cargar',onclick:async()=>{
      retry.disabled=true;
      try{await cloudApi.reloadCatalog();}catch{/* el propio aviso ya lo cuenta */}
      finally{retry.disabled=false;}
    }});
    $('catalog').querySelector('.section-heading').after(el('div',{id:'noctra-catalog-notice',role:'status'},
      el('div',{},el('strong',{text:title}),el('p',{text})),retry));
  }
  function catalogFailed(detail){
    catalogNotice('No se pudo cargar el catálogo',me?.role==='admin'?'Tus archivos de Drive siguen ahí. '+detail
      :navigator.onLine?'El servidor no responde. Prueba otra vez en un momento.':'No hay conexión a internet. Prueba otra vez cuando vuelva.');
  }

  let moviLoader=null,activePlayer=null,playRequest=0;
  async function loadMovi(){
    if(customElements.get('movi-player'))return;
    if(!moviLoader)moviLoader=import('https://cdn.jsdelivr.net/npm/movi-player/dist/element.js').catch(e=>{moviLoader=null;throw e;});
    await moviLoader;
    if(!customElements.get('movi-player'))throw Error('El componente Movi Player no está disponible.');
  }
  document.getElementById('player').addEventListener('close',async()=>{
    const closeRequest=++playRequest;
    const frame=$('frame-container');
    window.noctraWatchState?.detach?.();
    silenceMedia(activePlayer);silenceMedia(activePlayer?.player);
    for(const node of frame?.querySelectorAll('audio,video')||[])silenceMedia(node);
    for(const node of activePlayer?.shadowRoot?.querySelectorAll('audio,video')||[])silenceMedia(node);
    try{await window.antooUniversalPlayer?.stop?.();}catch(e){console.warn('ANTOO: cierre del reproductor universal:',e);}
    try{await window.antooAVPlayerMain?.stop?.();}catch(e){console.warn('ANTOO: cierre del reproductor:',e);}
    if(closeRequest!==playRequest)return;
    const qualityRow=$('quality')?.closest('label');
    if(qualityRow)qualityRow.hidden=false;
    if(activePlayer){
      try{activePlayer.pause();activePlayer.removeAttribute('src');}catch{}
      activePlayer.remove();activePlayer=null;
    }
    $('frame-container').replaceChildren();
    $('player').classList.remove('aup-window');
  });
  function silenceMedia(node){if(!node)return;try{node.muted=true;node.volume=0;node.setVolume?.(0);node.pause?.();node.stop?.();}catch{}}
  window.addEventListener('pagehide',()=>{
    const frame=$('frame-container');
    silenceMedia(activePlayer);silenceMedia(activePlayer?.player);
    try{window.antooUniversalPlayer?.stop?.();}catch{}
    try{window.antooAVPlayerMain?.stop?.();}catch{}
    for(const node of frame?.querySelectorAll('audio,video')||[])silenceMedia(node);
    for(const node of activePlayer?.shadowRoot?.querySelectorAll('audio,video')||[])silenceMedia(node);
  },{capture:true});
  function msg(s){error.textContent=s;}
  async function request(path,opts={}){
    if(!validApi)throw Error('Falta configurar la URL del Worker en config.js.');
    const headers={'Content-Type':'application/json',...(opts.headers||{})};
    if(token)headers.Authorization='Bearer '+token;
    if(profileId)headers['X-Profile']=String(profileId);
    let response;
    try{response=await fetch(root+path,{method:opts.method||'GET',headers,body:opts.body===undefined?undefined:JSON.stringify(opts.body),cache:'no-store',mode:'cors',credentials:cookieMode?'include':'omit',keepalive:Boolean(opts.keepalive)});}
    catch{throw Error(navigator.onLine===false?'No hay conexión a internet.':'No se pudo conectar con ANTOO. Revisa tu conexión y vuelve a intentarlo.');}
    let data={};try{data=await response.json();}catch{}
    if(!response.ok)throw Object.assign(Error(data.error||'Error de conexión ('+response.status+').'),{status:response.status});
    return data;
  }
  function titleFamily(value){
    return String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
      .replace(/\b(?:19|20)\d{2}\b/g,' ')
      .replace(/\b(?:2160p?|1440p?|1080p?|720p?|480p?|360p?|4k|uhd|hdr|bluray|web-dl|webrip|hdtv)\b/g,' ')
      .replace(/\b(?:parte|part|pt|volumen|volume|vol|capitulo|chapter)\s*(?:n(?:um(?:ero)?)?\s*)?(?:[ivxlcdm]+|\d+)\b/g,' ')
      .replace(/\s+(?:[ivxlcdm]+|\d{1,2})$/,' ')
      .replace(/[^a-z0-9]+/g,' ').trim().replace(/\s+/g,' ');
  }
  function recommendationNormalize(value){
    return String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('es')
      .replace(/\bspider[\s-]*man\b/g,'spiderman')
      .replace(/\b(?:19|20)\d{2}\b/g,' ')
      .replace(/[^a-z0-9]+/g,' ').trim().replace(/\s+/g,' ');
  }
  function recommendationScore(current,item){
    const currentId=String(current?.fileId||'');
    if(!item||String(item.fileId||'')===currentId)return 0;
    const series=String(current?.seriesName||'').trim().toLocaleLowerCase('es');
    const itemSeries=String(item.seriesName||'').trim().toLocaleLowerCase('es');
    if(series&&itemSeries===series)return 100;
    const family=recommendationNormalize(titleFamily(current?.title));
    const itemFamily=recommendationNormalize(titleFamily(item.title));
    if(family&&family===itemFamily)return 90;
    const title=recommendationNormalize(item.title);
    const searchable=recommendationNormalize([
      item.title,item.originalTitle,item.seriesName,item.seriesTitle,
      item.description,item.episodeTitle,item.episodeDescription
    ].filter(Boolean).join(' '));
    const currentWords=recommendationNormalize(current?.title).split(' ');
    if(currentWords.includes('spiderman')&&searchable.includes('spiderman'))
      return title.includes('spiderman')?72:58;
    const stop=new Set(['the','and','for','with','from','part','movie','film']);
    const words=[...new Set(currentWords.filter(word=>word.length>=4&&!stop.has(word)))];
    const titleWords=new Set(title.split(' '));
    const shared=words.filter(word=>titleWords.has(word));
    if(shared.length>=2)return 40+Math.min(shared.length,5);
    // Mismo género: antes las de una época parecida y mejor valoradas.
    const genre=recommendationNormalize(current?.genre);
    if(!genre||genre==='otros'||itemSeries||recommendationNormalize(item.genre)!==genre)return 0;
    const years=Math.abs((Number(current.year)||0)-(Number(item.year)||0));
    return 10+Math.max(0,8-years/4)+Math.min(10,Number(item.rating)||0);
  }
  function recommendationPosterURL(value){
    try{const url=new URL(String(value||''));if(url.protocol!=='https:')return '';
      const parts=url.pathname.split('/');
      if(parts[1]==='t'&&parts[2]==='p'&&['w','h'].includes(parts[3]?.[0])&&Number.isFinite(Number(parts[3].slice(1))))parts[3]='w780';
      url.pathname=parts.join('/');return url.href;
    }catch{return '';}
  }
  // Otras partes, versiones y títulos parecidos a una película, los más cercanos primero.
  function relatedTitles(current,limit=24){
    if(current?.seriesName)return [];
    const all=cloud;
    const scored=all.map(item=>({item,score:recommendationScore(current,item)})).filter(x=>x.score>0)
      .sort((x,y)=>y.score-x.score||String(x.item.title||'').localeCompare(String(y.item.title||''),'es'));
    const related=scored.map(x=>x.score>=40?{...x.item,isPart:true}:x.item);
    for(const variant of current?.variants||[]){
      const id=typeof driveId==='function'?driveId(variant.url):null,found=id&&all.find(item=>String(item.fileId||'')===String(id));
      if(found&&!related.some(item=>item.isPart&&String(item.fileId)===String(found.fileId)))related.unshift({...found,isPart:true,recommendationLabel:variant.label||'Otra versión'});
    }
    const unique=[],seen=new Set();
    for(const item of related){const id=String(item.fileId||'');if(!id||seen.has(id))continue;seen.add(id);unique.push(item);}
    return unique.slice(0,limit);
  }
  function renderRelatedRecommendations(current,section,onSelect,actionText){
    if(!section)return;
    const unique=relatedTitles(current);
    section.replaceChildren();if(!unique.length){section.hidden=true;return;}section.hidden=false;
    const heading=document.createElement('h3');heading.textContent='Más títulos relacionados';
    const carousel=document.createElement('div');carousel.className='player-rec-carousel';
    const row=document.createElement('div');row.className='player-rec-list';
    const arrow=(direction,label)=>{const button=document.createElement('button');button.type='button';button.className='player-rec-arrow';button.setAttribute('aria-label',label);button.innerHTML=icon(direction<0?'left':'right');button.addEventListener('click',()=>row.scrollBy({left:direction*Math.max(240,row.clientWidth*.8),behavior:'smooth'}));return button;};
    for(const item of unique){
      const button=document.createElement('button');button.type='button';button.className='player-rec-item';
      const poster=recommendationPosterURL(item.poster);if(poster){const img=document.createElement('img');img.src=poster;img.alt='';img.loading='lazy';button.append(img);}
      const label=document.createElement('span');label.textContent=String(item.recommendationLabel||item.episodeTitle||item.title||'Ver título');
      const year=document.createElement('small');year.textContent=item.year?String(item.year):'';
      const action=document.createElement('small');action.textContent=actionText;
      button.append(label);if(year.textContent)button.append(year);button.append(action);
      button.addEventListener('click',()=>onSelect(item));row.append(button);
    }
    carousel.append(arrow(-1,'Ver títulos anteriores'),row,arrow(1,'Ver más títulos'));section.append(heading,carousel);
  }
  function renderPlayerRecommendations(current){
    const section=$('player-recommendations');
    if(current?.seriesName){
      section?.replaceChildren();
      if(section)section.hidden=true;
      return;
    }
    renderRelatedRecommendations(current,section,item=>cloudApi.play(item),'Reproducir');
  }
  const cloudApi={
    get user(){return me},get movies(){return cloud},get token(){return token},
    request,
    related:relatedTitles,
    findTitle:inCatalog,
    avatarNode,setAvatar,
    // Ya llegó un catálogo del servidor (aunque esté vacío).
    get catalogReady(){return catalogReady},
    async reloadCatalog({before}={}){
      let data;
      try{data=await request('/api/catalog');}
      catch(e){catalogFailed(e.message);throw e;}
      if(!Array.isArray(data.movies)){
        const e=Error('Respuesta de catálogo incorrecta.');
        catalogFailed(e.message);
        throw e;
      }
      if(!serverLists){try{favSet=new Set(JSON.parse(localStorage.getItem('noctra2.favorites')||'[]'));}catch{favSet=new Set();}}
      cloud=data.movies.map(m=>({...m,variants:Array.isArray(m.variants)?m.variants:[],saved:favSet.has(itemKey(m)),watched:watchedSet.has(String(m.fileId))}));
      catalogReady=true;
      // Se dibuja una sola vez, ya con el avance de cada título.
      await before;
      render();
      if(cloud.length)catalogNotice();
      else if(me?.role==='admin')catalogNotice('El catálogo está vacío','Abre Administrar y pulsa «Actualizar ahora» para traer los vídeos de tu carpeta.');
      else catalogNotice('Todavía no hay títulos','Aparecerán aquí en cuanto se añadan');
      window.antooRoutes?.onCatalogReady?.();
      return cloud;
    },
    async play(m,playOptions={}){
      const fileId=m.fileId||(typeof driveId==='function'?driveId(m.drive):null)||
        (typeof m.id==='string'&&m.id.startsWith('gdrive-')?m.id.slice(7):null);
      if(!fileId){if(typeof toast==='function')toast('No se encontró el archivo de Google Drive.');return;}
      const explicitResume=Number(playOptions.resumeAt)||0;
      const resumePoint=()=>playOptions.fromStart?0:explicitResume>0?explicitResume:(Number(window.noctraWatchState?.getResumeAt?.(m))||0);
      let resumeAt=resumePoint();
      const playId=++playRequest;
      const isMobilePlayback=/iPhone|iPad|iPod|Android/i.test(navigator.userAgent)
        ||(navigator.maxTouchPoints>1&&matchMedia('(pointer:coarse)').matches);
      // Esperar a que la sesión anterior quede detenida evita dos motores activos
      // durante la carga de la siguiente película o episodio.
      // El enlace firmado se pide ya, mientras se detiene la sesión anterior: antes iba después y sumaba su espera.
      const universal=window.antooUniversalPlayer;
      universal?.preload?.(m,{gesture:true});
      const sign=()=>request('/api/play/'+encodeURIComponent('gdrive-'+fileId),{method:'POST'});
      const signing=sign();
      signing.catch(()=>{});
      await Promise.all([
        Promise.resolve().then(()=>universal?.stop?.({keepFullscreen:true})).catch(e=>console.warn('ANTOO: no se pudo detener el reproductor universal:',e)),
        Promise.resolve().then(()=>window.antooAVPlayerMain?.stop?.()).catch(e=>console.warn('ANTOO: no se pudo detener AVPlayer antes de reproducir:',e))
      ]);
      if(playId!==playRequest)return;
      const dialog=$('player'),hint=dialog.querySelector('.hint');
      if(universal?.play){
        let related=null; // Se calculan solo si se piden: recorrer un catálogo grande tarda.
        const getRelated=()=>related||=relatedTitles(m).map(item=>({
          media:item,title:item.title,poster:item.poster,part:item.isPart===true,
          note:[item.recommendationLabel,item.year].filter(Boolean).join(' · ')
        }));
        const setup={
          container:$('frame-container'),dialog,media:m,
          ...(m.seriesName?window.noctraSeries?.forPlayer?.(m):{getRelated,onPlayRelated:item=>cloudApi.play(item)}),
          onClose:()=>{if(dialog.open)dialog.close();}
        };
        dialog.classList.add('aup-window');
        universal.boot(setup);
        if(!dialog.open)dialog.showModal();
        try{
          // Recién abierta la página, el avance guardado puede estar aún en camino.
          const [signed]=await Promise.all([signing,window.noctraWatchState?.ready?.(1500)]);
          if(playId!==playRequest||!dialog.open)return;
          resumeAt=resumePoint();
          await universal.play({...setup,url:signed.url,resumeAt,onRefreshUrl:async()=>(await sign()).url});
        }catch(e){
          if(playId!==playRequest||!dialog.open)return;
          window.noctraWatchState?.reportError?.(m,'PLAYBACK_START');
          universal.fail({...setup,
            message:/Película no encontrada/i.test(e.message)?'Este archivo ya no está publicado en el catálogo.':e.message,
            onRetry:()=>cloudApi.play(m,playOptions)});
        }
        return;
      }
      // Solo si el reproductor universal no se pudo cargar: Movi con sus propios controles.
      $('player-title').textContent=m.title;
      renderPlayerRecommendations(m);
      $('drive-open').href=m.drive||'https://drive.google.com/file/d/'+encodeURIComponent(fileId)+'/view';
      const row=$('quality').closest('label');
      if(row)row.hidden=true;
      hint.textContent='';
      hint.hidden=true;
      $('frame-container').textContent='Cargando reproductor…';
      if(!dialog.open)dialog.showModal();
      $('retry').onclick=()=>cloudApi.play(m);
      try{
        const signed=await signing;
        if(playId!==playRequest||!dialog.open)return;
        await loadMovi();
        if(playId!==playRequest)return;
        if(activePlayer){
          try{activePlayer.pause?.();activePlayer.removeAttribute('src');}catch{}
          activePlayer.remove();activePlayer=null;
        }
        const el=document.createElement('movi-player');
        let lastAudibleVolume=1,previousMuted=null;
        const moviApi=()=>el.player||el;
        const getMoviVolume=()=>{try{return Number(moviApi().getVolume?.()??el.volume??1);}catch{return 1;}};
        const getMoviMuted=()=>{try{return Boolean(moviApi().getMuted?.()??el.muted);}catch{return Boolean(el.muted);}};
        const restoreMoviAudio=()=>{
          const api=moviApi();
          try{api.setMuted?.(false);}catch{}
          try{el.muted=false;el.removeAttribute('muted');}catch{}
          if(getMoviVolume()<=0){
            try{api.setVolume?.(lastAudibleVolume||1);}catch{}
            try{el.volume=lastAudibleVolume||1;}catch{}
          }
        };
        el.addEventListener('volumechange',event=>{
          const api=moviApi(),detail=event.detail||{};
          const volume=Number(detail.volume??getMoviVolume());
          const muted=Boolean(detail.muted??getMoviMuted());
          if(volume>0&&!muted)lastAudibleVolume=volume;
          if(previousMuted===true&&!muted&&volume<=0)queueMicrotask(restoreMoviAudio);
          previousMuted=muted;
        });
        el.addEventListener('click',event=>{
          const path=event.composedPath?.()||[];
          const volumeTap=path.some(node=>{
            if(!(node instanceof Element))return false;
            const marker=[node.getAttribute('aria-label'),node.getAttribute('title'),
              node.getAttribute('data-testid'),String(node.className||'')].join(' ');
            return /volume|mute|audio|sonido|silencio|volumen/i.test(marker);
          });
          if(volumeTap&&(getMoviMuted()||getMoviVolume()<=0))setTimeout(restoreMoviAudio,0);
        },true);

        const moviAttrs=['controls','autoplay','playsinline','fastseek','subtitlepicker'];
        if(!window.noctraWatchState)moviAttrs.push('resume');
        moviAttrs.forEach(a=>el.setAttribute(a,''));
        el.setAttribute('spinnerdelay','0');
        // Recupera la configuración original de Movi usada para el MKV.
        // No forzar primero "native": puede limitar el acceso a las pistas muxed.
        el.setAttribute('sw','auto');
        if(isMobilePlayback)el.setAttribute('renderer','canvas');
        el.setAttribute('theme','dark');
        el.setAttribute('persist','speed audiolang subtitlelang');
        el.setAttribute('persistkey','noctra2-cine');
        if(!window.noctraWatchState)el.setAttribute('resumekey','noctra2-'+fileId);
        el.setAttribute('title',m.title||'ANTOO');
        el.setAttribute('showtitle','');el.setAttribute('titlemode','both back');
        el.style.cssText='display:block;width:100%;height:100%;min-height:230px;background:#000';
        el.addEventListener('loadedmetadata',async()=>{
          if(playId!==playRequest)return;
          const mediaPlayer=el.player||el;
          const initialVolume=Number(mediaPlayer.getVolume?.()??el.volume??1);
          if(initialVolume>0)lastAudibleVolume=initialVolume;
          if(mediaPlayer.getMuted?.()||initialVolume<=0)restoreMoviAudio();
          if(resumeAt>0){
            try{
              if(typeof mediaPlayer.seek==='function')await mediaPlayer.seek(resumeAt);
              else el.currentTime=resumeAt;
            }catch(e){console.warn('ANTOO: no se pudo reanudar con el reproductor alternativo.',e);}
            if(playId!==playRequest)return;
          }
          window.noctraWatchState?.attach?.(mediaPlayer,{media:m,resumeAt,timeScale:1});
          hint.textContent='';hint.hidden=true;
        });
        el.addEventListener('trackschange',()=>{
          if(playId!==playRequest)return;
        });
        // Aviso sencillo durante la preparación inicial o nuevas esperas.
        // No representa el progreso de descarga ni altera el motor Movi.
        const notice=document.createElement('div');
        notice.className='noctra-loading-notice';
        notice.setAttribute('role','status');
        const noticeHeading=document.createElement('strong');
        noticeHeading.textContent='La película se está preparando';
        const noticeText=document.createElement('span');
        noticeText.textContent='Algunas películas tardan un poco en iniciar. Es normal, espera unos momentos.';
        notice.append(noticeHeading,noticeText);
        el.addEventListener('waiting',()=>{
          if(playId!==playRequest)return;
          notice.hidden=false;
        });
        el.addEventListener('playing',()=>{
          if(playId!==playRequest)return;
          notice.hidden=true;
          hint.textContent='';hint.hidden=true;
        });
        el.addEventListener('error',async()=>{
          if(playId!==playRequest)return;
          notice.hidden=true;
          // Si el servidor explica el motivo (cuota de Drive, archivo borrado…), lo mostramos tal cual.
          let why='';
          try{const r=await fetch(signed.url,{headers:{Range:'bytes=0-0'},cache:'no-store'});if(!r.ok){const d=await r.json().catch(()=>null);why=d&&typeof d.error==='string'?d.error:'';}}catch{}
          if(playId!==playRequest)return;
          window.noctraWatchState?.reportError?.(m,why?'NETWORK':'MEDIA_FORMAT');
          hint.textContent=why||'No se pudo abrir este archivo. Comprueba el formato y la conexión.';
          hint.hidden=false;
        });
        activePlayer=el;
        $('frame-container').replaceChildren(el,notice);
        // Movi Player keeps its own original fullscreen button.
        // iPhone Safari receives a video-only fallback without rotating UI.
        window.noctraPlayerFullscreen?.attach?.(el);
        el.src=signed.url;

        // Movi Player es el único reproductor. La preparación de este MKV
        // puede tardar; la interfaz indica el estado sin superponer otro player.
        if(typeof el.play==='function')Promise.resolve(el.play()).catch(()=>{
          if(playId===playRequest&&dialog.open){
            hint.textContent='Toca ▶ en el reproductor para iniciar el video con audio.';
            hint.hidden=false;
          }
        });

      }catch(e){
        if(playId!==playRequest)return;
        window.noctraWatchState?.reportError?.(m,'PLAYBACK_START');
        const message=/Película no encontrada/i.test(e.message)
          ?'Este título ya no está en el catálogo.'
          :e.message;
        hint.textContent='Error al iniciar el reproductor: '+message;
        hint.hidden=false;
        $('frame-container').textContent=message;
        if(typeof toast==='function')toast(message);
      }
    },
    get profile(){return profileInfo},
    get scope(){return profileInfo?.scope||String(me?.id||'anonymous')},
    setProfile(p){profileId=Number(p?.id)||0;profileInfo=p||null;},
    setProfileData(data){
      serverLists=true;
      favSet=new Set(Array.isArray(data?.favorites)?data.favorites:[]);
      watchedSet=new Set(Array.isArray(data?.watched)?data.watched.map(String):[]);
    },
    get hasServerLists(){return serverLists},
    isWatched(m){return Boolean(m?.fileId)&&watchedSet.has(String(m.fileId))},
    // Copia local del estado «visto» (el servidor ya lo sabe por el progreso que envía el reproductor).
    markWatchedLocal(fileId,value=true){
      const id=String(fileId||'');if(!id)return;
      value?watchedSet.add(id):watchedSet.delete(id);
      for(const item of cloud)if(String(item.fileId)===id)item.watched=value;
      for(const item of window.serverMovies||[])if(String(item.fileId)===id)item.watched=value;
    },
    // Marca como visto o pendiente uno o varios títulos (episodios, películas).
    async setWatched(items,value=true){
      const list=(Array.isArray(items)?items:[items]).filter(m=>m?.fileId);
      if(!list.length)return;
      const before=list.map(m=>[m.fileId,watchedSet.has(String(m.fileId))]);
      for(const m of list)cloudApi.markWatchedLocal(m.fileId,value);
      if(value)for(const m of list)window.noctraWatchState?.clearProgress?.(m.fileId);
      try{
        if(serverLists)await request('/api/profile/watched',{method:'POST',body:{fileIds:list.map(m=>String(m.fileId)),value}});
      }catch(e){
        for(const [id,was] of before)cloudApi.markWatchedLocal(id,was);
        if(typeof toast==='function')toast('No se pudo guardar: '+e.message);
      }
      render();
      document.dispatchEvent(new CustomEvent('noctra:watched-changed'));
    },
    saveFavorite(m){
      const nextSaved=!m.saved;
      const key=itemKey(m);
      const apply=value=>{
        m.saved=value;
        value?favSet.add(key):favSet.delete(key);
        const same=item=>itemKey(item)===key;
        for(const item of cloud)if(same(item))item.saved=value;
        for(const item of window.serverMovies||[])if(same(item))item.saved=value;
      };
      apply(nextSaved);
      if(serverLists){
        void request('/api/profile/favorites',{method:'POST',body:{keys:[key],value:nextSaved}}).catch(e=>{
          apply(!nextSaved);
          if(typeof toast==='function')toast('No se pudo guardar en tu lista: '+e.message);
          render();
        });
      }else{
        try{localStorage.setItem('noctra2.favorites',JSON.stringify([...favSet]));}catch{}
      }
      render();
      document.dispatchEvent(new CustomEvent('noctra:favorites-changed'));
    },
    async logout(){try{await request('/api/logout',{method:'POST'});}catch{}clearSession();token='';location.reload();}
  };
  window.noctraCloud=cloudApi;
  cloudApi.changePassword=()=>openPasswordDialog(false);
  // Diálogo de cambio de contraseña. En modo `forced` (cuenta con contraseña corta) no se puede cerrar sin cambiarla.
  function openPasswordDialog(forced){
    $('noctra-password-dialog')?.remove();
    const field=(label,id,auto)=>el('label',{},label,el('input',{type:'password',id,required:true,autocomplete:auto,minlength:id==='pw-current'?1:8,maxlength:128}));
    const err=el('p',{class:'admin-error',role:'alert'});
    const ok=el('button',{type:'submit',class:'primary',text:'Guardar'});
    const f=el('form',{},
      el('div',{class:'dialog-top'},el('h2',{text:forced?'Actualiza tu contraseña':'Cambiar contraseña'}),
        !forced&&el('button',{class:'close',type:'button','aria-label':'Cerrar',html:icon('close'),onclick:()=>d.close()})),
      el('p',{class:'admin-note',text:forced?'Tu contraseña actual es demasiado corta. Elige una nueva de al menos 8 caracteres para seguir usando ANTOO.':'Debe tener al menos 8 caracteres. Se cerrarán tus otras sesiones abiertas.'}),
      field('Contraseña actual','pw-current','current-password'),
      field('Contraseña nueva','pw-next','new-password'),
      field('Repite la contraseña nueva','pw-repeat','new-password'),
      err,el('div',{class:'button-row'},ok,!forced&&el('button',{type:'button',class:'secondary',text:'Cancelar',onclick:()=>d.close()})));
    const d=el('dialog',{id:'noctra-password-dialog',class:'noctra-pw-dialog'},f),[cur,nxt,rep]=f.querySelectorAll('input');
    f.addEventListener('submit',async e=>{
      e.preventDefault();err.textContent='';
      if(nxt.value!==rep.value){err.textContent='Las contraseñas nuevas no coinciden.';return;}
      ok.disabled=true;
      try{await request('/api/me/password',{method:'POST',body:{current:cur.value,next:nxt.value}});d.close();toast('Contraseña actualizada');}
      catch(e2){err.textContent=e2.message;}finally{ok.disabled=false;}
    });
    if(forced)d.addEventListener('cancel',e=>e.preventDefault());
    d.addEventListener('close',()=>d.remove());
    document.body.append(d);d.showModal();cur.focus();
  }
  // Avatar URLs are stored on each account by the API.
  let avatarUrls=Object.create(null);
  function avatarFor(username){const url=avatarUrls[username]||'';return typeof url==='string'&&/^https:\/\//i.test(url)?url:'';}
  function setAvatar(username,url){
    if(avatarFor(username)===(url||''))return;
    avatarUrls[username]=url||'';
    if(me?.username!==username)return;
    // La foto propia también sale en la cabecera (salvo que mande la del perfil).
    me.avatarUrl=url||'';
    if(!cloudApi.profile)document.querySelector('.antoo-profile-trigger')?.replaceChildren(avatarNode(username));
  }
  function avatarNode(username,large=false){
    const photo=document.createElement('span');photo.className='antoo-profile-avatar'+(large?' antoo-avatar-large':'');
    const url=avatarFor(username);
    if(url){const img=document.createElement('img');img.alt='Foto del perfil';img.src=url;img.referrerPolicy='no-referrer';img.onerror=()=>{photo.textContent=username.slice(0,1).toUpperCase();img.remove();};photo.append(img);}
    else photo.textContent=username.slice(0,1).toUpperCase();
    return photo;
  }
  function openProfile(){
    if(!me)return;
    let modal=$('antoo-profile-dialog');
    if(!modal){modal=el('dialog',{id:'antoo-profile-dialog','aria-labelledby':'antoo-profile-name'});document.body.append(modal);}
    const prof=cloudApi.profile,name=prof?prof.name:me.username;
    const saved=window.antooCatalog.entries().filter(e=>window.antooCatalog.info(e).saved).length;
    const started=window.noctraWatchState.entries().filter(e=>cloud.some(m=>String(m.fileId)===String(e.fileId))).length;
    const row=(sign,text,run,cls='')=>el('button',{class:('hbo-profile-row '+cls).trim(),type:'button',html:icon(sign)+'<span>'+text+'</span>',onclick:run});
    const leave=run=>()=>{modal.close();run();};
    modal.replaceChildren(
      el('button',{class:'close antoo-profile-close',type:'button','aria-label':'Cerrar',html:icon('close'),onclick:()=>modal.close()}),
      el('div',{class:'antoo-profile-head'},
        prof&&window.noctraProfiles?window.noctraProfiles.avatarNode(prof,'lg'):avatarNode(me.username,true),
        el('h2',{id:'antoo-profile-name',text:name}),
        el('p',{text:[name!==me.username&&'Cuenta de '+me.username,me.role==='admin'&&'Administrador'].filter(Boolean).join(' · ')||'Tu cuenta'}),
        el('p',{class:'hbo-profile-stats',text:plural(saved,'título','títulos')+' en Mi lista · '+started+' a medias'})),
      el('div',{class:'hbo-profile-actions'},
        window.noctraProfiles?.enabled&&row('users','Cambiar de perfil',()=>window.noctraProfiles.manageProfiles()),
        me.role==='admin'&&row('shield','Administrar',leave(()=>window.antooAdmin.open())),
        row('message','Sugerir un título',leave(()=>$('suggest-open').click())),
        row('key','Cambiar contraseña',leave(()=>openPasswordDialog(false))),
        row('refresh','Actualizar la página',()=>location.reload())),
      window.antooTextSize?.()||'',
      row('logout','Cerrar sesión',cloudApi.logout,'hbo-logout'),
      el('p',{class:'tmdb-credit'},'Datos e imágenes de ',el('a',{href:'https://www.themoviedb.org/',target:'_blank',rel:'noopener',text:'TMDB'}),'. This product uses the TMDB API but is not endorsed or certified by TMDB.'));
    modal.showModal();
  }
  const norm=t=>String(t||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
  function inCatalog(title){const k=norm(title);if(!k)return null;return cloud.find(m=>norm(m.seriesTitle||m.seriesName||m.title)===k)||null;}
  function setupSuggestionUI(){
    const dialog=$('suggestion-dialog'),form=$('suggestion-form'),open=$('suggest-open'),history=$('my-suggestions'),status=$('suggestion-status');
    if(!dialog||!form||!open)return;
    const labels={pending:'En revisión',added:'Ya está en el catálogo',declined:'No se agregará por ahora'};
    async function refreshMine(){
      if(!history)return;
      history.textContent='Cargando…';
      try{
        const data=await request('/api/suggestions');
        const rows=data.suggestions||[];
        if(!rows.length){history.textContent='Todavía no has enviado ninguna';return;}
        history.replaceChildren();
        for(const item of rows){
          const row=document.createElement('article');row.className='suggestion-history-row';
          const title=document.createElement('strong');title.textContent=item.title+(item.year?' ('+item.year+')':'');
          const meta=document.createElement('span');meta.className='suggestion-status-tag is-'+(item.status||'pending');meta.textContent=labels[item.status]||'En revisión';
          const date=document.createElement('small');date.textContent=[item.type==='tv'?'Serie':'Película',ago(item.createdAt)].filter(Boolean).join(' · ');
          row.append(title,meta,date);history.append(row);
        }
      }catch(e){history.textContent='No se pudieron cargar tus sugerencias: '+e.message;}
    }
    const already=dup=>'«'+(dup.seriesTitle||dup.title)+'» ya está en el catálogo';
    form.elements.title?.addEventListener('input',()=>{const dup=inCatalog(form.elements.title.value);status.textContent=dup?already(dup):'';});
    const note=form.elements.note,count=el('small',{class:'hbo-count'}),tally=()=>{count.textContent=note.value.length+' / '+note.maxLength;};
    note.after(count);note.addEventListener('input',tally);form.addEventListener('reset',()=>setTimeout(tally));tally();
    open.onclick=async()=>{if(!dialog.open)dialog.showModal();status.textContent='';await refreshMine();};
    $('suggest-close')?.addEventListener('click',()=>dialog.close());
    form.onsubmit=async event=>{
      event.preventDefault();status.textContent='';
      const dup=inCatalog(String(new FormData(form).get('title')||''));
      if(dup){status.textContent=already(dup);return;}
      const submit=form.querySelector('[type="submit"]');submit.disabled=true;
      const data=new FormData(form);
      try{
        await request('/api/suggestions',{method:'POST',body:{
          title:String(data.get('title')||'').trim(),type:String(data.get('type')||'movie'),
          year:String(data.get('year')||'').trim(),note:String(data.get('note')||'').trim()
        }});
        form.reset();status.textContent='Enviada. Aquí abajo verás cuando esté en el catálogo.';
        await refreshMine();
      }catch(e){status.textContent=e.message;}
      finally{submit.disabled=false;}
    };
  }
  // Mientras llega el catálogo: la silueta de dos filas de portadas.
  function catalogSkeleton(show){
    $('noctra-skeleton')?.remove();
    if(!show)return;
    const row=()=>el('div',{class:'sk-row'},el('div',{class:'sk-title'}),el('div',{class:'sk-rail'},Array.from({length:8},()=>el('div',{class:'sk-card'}))));
    $('hero').after(el('div',{id:'noctra-skeleton',role:'status','aria-label':'Cargando catálogo'},row(),row()));
  }
  function userbar(){
    const prof=cloudApi.profile,name=prof?prof.name:me.username;
    document.querySelector('.header-right').append(el('div',{class:'noctra-userbar'},
      me.role==='admin'&&el('button',{class:'text-button',type:'button',text:'Administrar',onclick:()=>window.antooAdmin.open()}),
      el('button',{class:'antoo-profile-trigger',type:'button',title:name,'aria-label':'Perfil de '+name,onclick:openProfile},
        prof&&window.noctraProfiles?window.noctraProfiles.avatarNode(prof):avatarNode(me.username))));
  }
  async function activate(user){
    me=user;setAvatar(me.username,me.avatarUrl||'');form.reset();
    $('noctra-login').hidden=true;$('auth-loading').hidden=true;document.body.classList.remove('auth-locked');
    if(loaded)return;
    // Los guiones se descargan a la vez y se ejecutan en orden: el perfil se elige antes de cargar el resto.
    const load=file=>new Promise((resolve,reject)=>{document.body.append(el('script',{src:file,onload:resolve,onerror:()=>reject(Error('No se pudo cargar '+file))}));});
    const script=file=>{document.head.append(el('link',{rel:'preload',as:'script',href:file}));return ()=>load(file);};
    const steps=[
      script('profiles.js?v=5bb52d7b'),()=>window.noctraProfiles.init(cloudApi),
      script('app.js?v=82c7bd28'),script('drive.js?v=b50b7434'),script('watch-state.js?v=09a3adb9'),script('ux.js?v=864b418d')
    ];
    if(me.role==='admin')steps.push(script('antoo-admin.js?v=e1c92186'));
    for(const step of steps)await step();
    loaded=true;userbar();
    catalogSkeleton(true);
    try{await cloudApi.reloadCatalog({before:window.noctraWatchState.ready(1200)});}
    catch(e){console.warn('ANTOO catalog read failed:',e);}
    finally{catalogSkeleton(false);}
  }
  async function init(){try{if(!validApi){msg('Configura primero Cloudflare: abre config.js y reemplaza TU-WORKER.');return;}const s=await request('/api/status');setup.hidden=!!s.ready;form.hidden=!s.ready;if((token||cookieMode)&&s.ready){try{const v=await request('/api/me');await activate(v.user);}catch(e){if(/401|403|caduc|expir|inválid|invalid|autorizad|sesión/i.test(e.message)){const hadToken=!!token;clearSession();token='';if(hadToken)msg('Tu sesión terminó. Inicia sesión de nuevo.');}else throw e;}}}catch(e){msg(e.message);if(me)catalogFailed(e.message);}finally{document.body.classList.remove('auth-checking');$('auth-loading').hidden=true;if(document.body.classList.contains('auth-locked'))$('noctra-login').hidden=false;}}
  $('login-reveal').onclick=()=>{
    const button=$('login-reveal'),input=$('login-password'),shown=input.type==='password';
    input.type=shown?'text':'password';
    button.innerHTML=icon(shown?'eyeOff':'eye');
    button.setAttribute('aria-pressed',String(shown));
    button.setAttribute('aria-label',shown?'Ocultar la contraseña':'Mostrar la contraseña');
    input.focus();
  };
  form.addEventListener('submit',async e=>{e.preventDefault();msg('');$('login-submit').disabled=true;try{const d=await request('/api/login',{method:'POST',body:{username:$('login-username').value.trim(),password:$('login-password').value,remember:!!rememberInput?.checked,cookie:cookieMode}});saveSession(d.token||'',!!rememberInput?.checked);await activate(d.user);if(d.passwordWeak)openPasswordDialog(true);}catch(e){msg(e.message);}finally{$('login-submit').disabled=false;}});
  setup.addEventListener('submit',async e=>{e.preventDefault();msg('');$('setup-submit').disabled=true;try{await request('/api/setup',{method:'POST',body:{bootstrapSecret:$('setup-secret').value,username:$('setup-username').value.trim(),password:$('setup-password').value}});$('setup-secret').value='';$('setup-password').value='';setup.hidden=true;form.hidden=false;msg('Administrador creado. Inicia sesión.');}catch(e){msg(e.message);}finally{$('setup-submit').disabled=false;}});
  setupSuggestionUI();
  init();
})();
