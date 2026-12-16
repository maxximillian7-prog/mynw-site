/* Shared store carousel. Keeps original store URLs, QR assets and translated links. */
(()=>{
  'use strict';
  const labels={
    en:['Previous store','Next store','Store download'],
    ru:['Предыдущий магазин','Следующий магазин','Загрузка приложения'],
    pt:['Loja anterior','Próxima loja','Descarregar aplicação'],
    uk:['Попередній магазин','Наступний магазин','Завантаження застосунку'],
    fr:['Boutique précédente','Boutique suivante','Télécharger l’application'],
    es:['Tienda anterior','Tienda siguiente','Descargar aplicación'],
    de:['Vorheriger Store','Nächster Store','App herunterladen'],
    it:['Store precedente','Store successivo','Scarica l’app']
  };
  const css=document.createElement('style');
  css.textContent='.mynw-store-carousel{--qr-size:158px;box-sizing:border-box;display:grid;grid-template-columns:32px minmax(0,1fr) 32px;align-items:center;gap:7px;width:min(100%,330px);margin:18px 0 0;min-width:0;max-width:100%;isolation:isolate}'+
  '.mynw-store-carousel *, .mynw-store-carousel *:before,.mynw-store-carousel *:after{box-sizing:border-box}'+
  '.mynw-store-carousel .mynw-store-stage{min-width:0;touch-action:pan-y}'+
  '.mynw-store-carousel .mynw-store-card{display:flex;flex-direction:column;align-items:center;gap:9px;min-width:0;animation:mynw-store-in .24s ease-out}'+
  '.mynw-store-carousel .mynw-store-card[hidden]{display:none!important}'+
  '.mynw-store-carousel .mynw-store-card>a:first-child{width:100%!important;min-width:0!important;max-width:100%!important;white-space:normal!important;display:flex!important;justify-content:center;align-items:center;text-align:center;margin:0!important;gap:8px;line-height:1.25}'+
  '.mynw-store-carousel .mynw-store-qr{display:flex!important;flex-direction:column;align-items:center;gap:4px;padding:8px;background:#fff;border:1px solid #d5e5dd;border-radius:15px;box-shadow:0 6px 20px #0001;width:min(100%,calc(var(--qr-size) + 18px));max-width:100%;height:auto;margin:0;text-decoration:none;color:#183d34!important}'+
  '.mynw-store-carousel .mynw-store-qr .eco-qr-composite,.mynw-store-carousel .mynw-store-qr .trailyo-qr-slot,.mynw-store-carousel .mynw-store-qr>img{display:block;width:100%!important;height:auto!important;max-width:var(--qr-size);aspect-ratio:1;object-fit:contain;position:relative}'+
  '.mynw-store-carousel .mynw-store-qr .eco-qr-composite>img,.mynw-store-carousel .mynw-store-qr .trailyo-qr-slot>img,.mynw-store-carousel .mynw-store-qr svg{display:block;width:100%!important;height:auto!important;aspect-ratio:1}'+
  '.mynw-store-carousel .mynw-store-qr .mynw-store-caption{font:700 11px/1.3 system-ui,sans-serif;color:#314b43}'+
  '.mynw-store-carousel button.mynw-store-arrow{display:grid;place-items:center;appearance:none;border:1px solid #9aaca9;background:#fff;color:#174639;border-radius:50%;width:32px;height:32px;font:700 23px/1 system-ui,sans-serif;padding:0;cursor:pointer;box-shadow:0 3px 12px #0001}'+
  '.mynw-store-carousel button.mynw-store-arrow:hover{background:#e8f4ec}'+
  '.mynw-store-carousel button:focus-visible,.mynw-store-carousel a:focus-visible{outline:3px solid #e6b968;outline-offset:3px}'+
  '.mynw-store-carousel .mynw-store-indicator{grid-column:1/-1;text-align:center;font:700 11px/1.3 system-ui,sans-serif;letter-spacing:.03em;color:inherit;opacity:.8}'+
  '.mynw-store-carousel.mynw-store-compact{--qr-size:112px;width:min(100%,290px);margin-top:10px}'+
  '.download .mynw-store-carousel{margin:24px auto}.eco-download-note.mynw-store-single-column{grid-template-columns:minmax(0,1fr)!important}.eco-download-note.mynw-store-single-column .mynw-store-carousel{margin-left:auto;margin-right:auto}'+
  '@keyframes mynw-store-in{from{opacity:.55;transform:translateX(var(--store-shift,5px))}to{opacity:1;transform:translateX(0)}}'+
  '@media(prefers-reduced-motion:reduce){.mynw-store-carousel .mynw-store-card{animation:none}}'+
  '@media(max-width:400px){.mynw-store-carousel{--qr-size:140px;gap:5px;grid-template-columns:29px minmax(0,1fr) 29px}.mynw-store-carousel button.mynw-store-arrow{width:29px;height:29px}}';
  document.head.append(css);
  const knownPlatform=a=>{try{const u=new URL(a.href);return u.hostname==='apps.apple.com'?'ios':u.hostname==='play.google.com'?'android':null}catch{return null}};
  const platformName=p=>p==='ios'?'App Store':'Google Play';
  const lang=()=>labels[(document.documentElement.lang||'en').slice(0,2)]||labels.en;
  function makeQR(button,p,app,existing){
    const a=existing||document.createElement('a');
    a.className='mynw-store-qr';a.href=button.href;a.target='_blank';a.rel='noopener noreferrer';
    a.setAttribute('aria-label',app+' '+platformName(p)+' QR');
    if(!existing){
      if(app==='Trailyo'&&typeof window.MyNowStoreQR==='function'){
        a.innerHTML=window.MyNowStoreQR(p==='ios'?'trailyo':'trailyo-android','',app+' '+platformName(p)+' QR');
      }else{
        const img=document.createElement('img');
        img.src=app==='NowGreen'?(p==='ios'?'/assets/nowgreen-appstore-qr.svg':'/assets/nowgreen-google-play-qr.svg'):(p==='ios'?'/assets/trailyo-appstore-qr.svg':'/assets/trailyo-google-play-qr.svg');
        img.alt=app+' '+platformName(p)+' QR';img.width=170;img.height=170;img.loading='lazy';img.decoding='async';a.append(img);
      }
    }
    let caption=a.querySelector('.trailyo-side-caption,.trailyo-download-qr-caption,.mynw-store-caption');
    if(!caption){caption=document.createElement('span');a.append(caption)}
    caption.className='mynw-store-caption';caption.textContent=platformName(p);
    return a;
  }
  function mount(row,{qrRoot=null,layout=null,app='Trailyo',compact=false}={}){
    if(!row||row.dataset.mynwStoreMounted)return;
    const buttons=Array.from(row.children).filter(el=>el.matches('a[href]')&&knownPlatform(el));
    if(buttons.length!==2||new Set(buttons.map(knownPlatform)).size!==2)return;
    const parent=layout||row;
    if(!parent.parentNode)return;
    row.dataset.mynwStoreMounted='1';
    const oldQRs=qrRoot?Array.from(qrRoot.querySelectorAll('a[href]')).filter(a=>knownPlatform(a)&&a.matches('.eco-qr-link,.eco-trailyo-desktop-qr,.trailyo-download-qr,.trailyo-side-qr')):[];
    const box=document.createElement('div');box.className='mynw-store-carousel'+(compact?' mynw-store-compact':'');
    box.setAttribute('role','group');box.setAttribute('aria-label',lang()[2]);
    const prev=document.createElement('button'),next=document.createElement('button'),stage=document.createElement('div'),indicator=document.createElement('div');
    prev.type=next.type='button';prev.className=next.className='mynw-store-arrow';
    prev.textContent='‹';next.textContent='›';stage.className='mynw-store-stage';indicator.className='mynw-store-indicator';indicator.setAttribute('aria-live','polite');
    box.append(prev,stage,next,indicator);
    parent.before(box);
    const slides=buttons.map(button=>{
      const p=knownPlatform(button),card=document.createElement('div');card.className='mynw-store-card';
      const original=oldQRs.find(q=>knownPlatform(q)===p);
      card.append(button,makeQR(button,p,app,original));stage.append(card);
      return {p,card};
    });
    if(layout){layout.remove()}
    else{
      if(qrRoot&&qrRoot!==row&&qrRoot.matches('.eco-trailyo-desktop-stores,.trailyo-download-qr-row'))qrRoot.remove();
      if(!row.children.length)row.remove();
    }
    if(app==='NowGreen'){const note=box.closest('.eco-download-note');if(note)note.classList.add('mynw-store-single-column')}
    let index=0, lastWheel=0, startX=0,startY=0;
    function show(i,dir=1){
      index=(i+slides.length)%slides.length;
      slides.forEach(({card},n)=>{card.hidden=n!==index;card.style.setProperty('--store-shift',dir>0?'6px':'-6px')});
      const words=lang();box.setAttribute('aria-label',words[2]);prev.setAttribute('aria-label',words[0]);next.setAttribute('aria-label',words[1]);
      indicator.textContent=platformName(slides[index].p)+' · '+(index+1)+' / '+slides.length;
    }
    prev.addEventListener('click',()=>show(index-1,-1));next.addEventListener('click',()=>show(index+1,1));
    box.addEventListener('keydown',e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();const d=e.key==='ArrowRight'?1:-1;show(index+d,d)}});
    stage.addEventListener('wheel',e=>{if(Math.abs(e.deltaX)<=Math.abs(e.deltaY)&&!e.shiftKey)return;const d=e.deltaX||e.deltaY;if(Math.abs(d)<6)return;e.preventDefault();if(performance.now()-lastWheel<400)return;lastWheel=performance.now();show(index+(d>0?1:-1),d>0?1:-1)},{passive:false});
    stage.addEventListener('touchstart',e=>{startX=e.changedTouches[0].clientX;startY=e.changedTouches[0].clientY},{passive:true});
    stage.addEventListener('touchend',e=>{const x=e.changedTouches[0].clientX-startX,y=e.changedTouches[0].clientY-startY;if(Math.abs(x)>35&&Math.abs(x)>Math.abs(y)*1.3)show(index+(x<0?1:-1),x<0?1:-1)},{passive:true});
    show(0);
  }
  function scan(){
    document.querySelectorAll('.eco-trailyo-store-row').forEach(row=>mount(row,{qrRoot:row.parentElement.querySelector('.eco-trailyo-desktop-stores')}));
    document.querySelectorAll('.trailyo-downloads .trailyo-store-row').forEach(row=>{const q=row.parentElement.querySelector('.trailyo-download-qr-row');if(q)mount(row,{qrRoot:q})});
    document.querySelectorAll('.download-store-layout').forEach(layout=>mount(layout.querySelector('.trailyo-store-pair'),{layout,qrRoot:layout}));
    document.querySelectorAll('.hero-store-pair,.footer-store-pair').forEach(row=>mount(row,{compact:true}));
    document.querySelectorAll('.eco-app-nowgreen .eco-actions').forEach(row=>{
      const note=row.closest('.eco-download-note');const q=note&&note.querySelector('.eco-qr-link');
      mount(row,{app:'NowGreen',qrRoot:q?note:null,compact:!note});
    });
  }
  let pending=false;
  function schedule(){if(pending)return;pending=true;requestAnimationFrame(()=>{pending=false;scan()})}
  function init(){scan();new MutationObserver(schedule).observe(document.body,{childList:true,subtree:true});}
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();
