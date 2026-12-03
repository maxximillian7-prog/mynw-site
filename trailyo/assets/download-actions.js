(()=> {
  function available(raw){
    if(typeof raw!=="string")return null;
    try{
      const u=new URL(raw);
      return u.protocol==="https:"?u.href:null;
    }catch{return null;}
  }
  const translations={
    en:{title:"Get Trailyo",soon:"Coming soon",ios:"App Store",android:"Google Play"},
    ru:{title:"Скачать Trailyo",soon:"Скоро",ios:"App Store",android:"Google Play"},
    pt:{title:"Descarregar Trailyo",soon:"Em breve",ios:"App Store",android:"Google Play"},
  };
  document.addEventListener("DOMContentLoaded",()=>{
    const links=window.TRAILYO_STORE_LINKS||{};
    for(const container of document.querySelectorAll(".trailyo-downloads")){
      const raw=container.getAttribute("data-lang")||document.documentElement.lang||"en";
      const lang=raw.startsWith("ru")?"ru":raw.startsWith("pt")?"pt":"en";
      const words=translations[lang];
      const heading=document.createElement("div");
      heading.className="trailyo-download-title";
      heading.textContent=words.title;
      container.appendChild(heading);
      const row=document.createElement("div");
      row.className="trailyo-store-row";
      for(const platform of ["ios","android"]){
        const href=available(links[platform]);
        const item=document.createElement(href?"a":"span");
        item.className="trailyo-store-link"+(href?"":" disabled");
        if(href){
          item.classList.add("trailyo-store-ios");
          const mark=document.createElement("img");
          mark.src=platform==="ios"?"/trailyo/assets/apple-white.svg":"/trailyo/assets/google-play.svg";
          mark.alt="";mark.width=21;mark.height=21;
          const text=document.createElement("span");
          const prefix={en:"Download · ",ru:"Скачать · ",pt:"Descarregar · "}[lang];
          text.textContent=prefix+words[platform];
          item.append(mark,text);
        }else{
          item.textContent=words[platform]+" · "+words.soon;
        }
        if(href){
          item.href=href;
          item.target="_blank";
          item.rel="noopener noreferrer";
        }else{
          item.setAttribute("aria-disabled","true");
          item.title=words.soon;
        }
        row.appendChild(item);
      }
      container.appendChild(row);
      const qrRow=document.createElement("div");
      qrRow.className="trailyo-download-qr-row";
      for(const platform of ["ios","android"]){
        const href=available(links[platform]);
        if(!href||typeof window.MyNowStoreQR!=="function")continue;
        const qr=document.createElement("a");
        qr.className="trailyo-download-qr";
        qr.href=href;qr.target="_blank";qr.rel="noopener noreferrer";
        qr.setAttribute("aria-label",words.title+" — "+words[platform]+" QR");
        qr.innerHTML=window.MyNowStoreQR(platform==="ios"?"trailyo":"trailyo-android","","Trailyo "+words[platform]+" QR");
        const caption=document.createElement("span");
        caption.className="trailyo-download-qr-caption";caption.textContent=words[platform];
        qr.appendChild(caption);qrRow.appendChild(qr);
      }
      container.appendChild(qrRow);
    }
  });
})();
