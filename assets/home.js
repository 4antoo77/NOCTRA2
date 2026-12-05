/* ANTOO · Página de inicio: año del pie y descarga de ANTOO IPA. */
document.getElementById('copyright-year').textContent=new Date().getFullYear();
const downloadButton=document.getElementById('download-latest');
const downloadStatus=document.getElementById('download-status');
const originalDownloadHTML=downloadButton.innerHTML;
let downloading=false;
downloadButton.addEventListener('click',async(event)=>{
  event.preventDefault();
  if(downloading)return;
  downloading=true;
  if(downloadStatus){downloadStatus.hidden=true;downloadStatus.textContent='';}
  downloadButton.setAttribute('aria-busy','true');
  downloadButton.textContent='Buscando la versión actual…';
  let launched=false;
  try{
    const response=await fetch('/antoo-ipa/stable.json',{cache:'no-store'});
    if(!response.ok) throw new Error('No se pudo consultar la versión actual.');
    const envelope=await response.json();
    if(typeof envelope.payload!=='string') throw new Error('El manifiesto de versiones no es válido.');
    const binary=atob(envelope.payload);
    const bytes=Uint8Array.from(binary,char=>char.charCodeAt(0));
    const release=JSON.parse(new TextDecoder().decode(bytes));
    if(release.product!=='ANTOO IPA'||release.channel!=='stable') throw new Error('El manifiesto no corresponde a ANTOO IPA.');
    if(release.disabled) throw new Error(release.control_message||'La descarga está temporalmente deshabilitada.');
    const asset=release.assets?.find(item=>/^ANTOO-IPA-Setup-\d+\.\d+\.\d+-x64\.exe$/.test(item.name||''));
    if(!asset||typeof asset.browser_download_url!=='string') throw new Error('No se encontró el instalador publicado.');
    const target=new URL(asset.browser_download_url,location.origin);
    if(target.protocol!=='https:'||target.origin!==location.origin||!target.pathname.startsWith('/antoo-ipa/')) throw new Error('La dirección de descarga no es válida.');
    downloadButton.textContent='Abriendo descarga…';
    launched=true;
    location.assign(target.href);
  }catch(error){
    if(downloadStatus){
      downloadStatus.textContent=error.message||'No se pudo iniciar la descarga.';
      downloadStatus.hidden=false;
    }
  }finally{
    const restore=()=>{
      downloadButton.innerHTML=originalDownloadHTML;
      downloadButton.removeAttribute('aria-busy');
      downloading=false;
    };
    if(launched)setTimeout(restore,1800);
    else restore();
  }
});
