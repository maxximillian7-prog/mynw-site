// Portugal Ryadom: Telegram Rich Message publisher, approved content only.
// Single photo + full article in one message. No new AI image generation.
// The editor must approve an article, photo, sources, then enqueue it.
const dbConn=process.env.DATABASE_URL, token=process.env.TELEGRAM_BOT_TOKEN;
const safe=s=>String(s||"").replace(/[\x00-\x1f\x7f]/g," ").slice(0,280);
const json=(x,status=200)=>Response.json(x,{status,headers:{"cache-control":"no-store"}});
async function query(q,params=[]){
 if(!dbConn)throw Error("Database credentials missing");
 const host=new URL(dbConn).hostname;
 const response=await fetch("https://"+host+"/sql",{
  method:"POST",
  headers:{"content-type":"application/json","Neon-Connection-String":dbConn},
  body:JSON.stringify({query:q,params}),signal:AbortSignal.timeout(18000)
 });
 const data=await response.json().catch(()=>({}));
 if(!response.ok)throw Error("Database request failed "+response.status+": "+safe(JSON.stringify(data)));
 return data.rows??data;
}
const TRAILYO_APP_URL="https://apps.apple.com/us/app/trailyo-events-in-portugal/id6832330654";
const TRAILYO_GOOGLE_PLAY_URL="https://play.google.com/store/apps/details?id=app.trailyo.trailyo";
// PT_FULL_WIDTH_NAV_V1: one native Telegram button per full-width row.
// Font size is controlled by Telegram; uppercase labels increase prominence.
export const MAIN_NAV_MARKUP={inline_keyboard:[
 [{text:"🎭 АФИША",url:"https://t.me/pt_afisha"}],
 [{text:"💬 ЧАТ",url:"https://t.me/pt_ryadom_chat"}]
]};
// PT_ARTICLE_SHARE_V2: the permanent public post URL is known only after send.
const SHARE_SINCE="2026-12-10T18:55:00Z",SHARE_LAYOUT="article_share_v2";
export function articleShareMarkup(destinationCode,messageId){
 const handle=destinationCode==="main"?"pt_ryadom":destinationCode==="afisha"?"pt_afisha":null;
 if(!handle||!Number.isSafeInteger(Number(messageId))||Number(messageId)<=0)throw Error("Invalid article share destination or message ID");
 const permalink="https://t.me/"+handle+"/"+Number(messageId);
 const share=[{text:"↗ Поделиться статьёй",url:"https://t.me/share/url?url="+encodeURIComponent(permalink)}];
 return {inline_keyboard:[...(destinationCode==="main"?MAIN_NAV_MARKUP.inline_keyboard:[]),share]};
}
async function editWideNavigation(chatId,messageId,markup=MAIN_NAV_MARKUP){
 if(!token||!chatId||!Number.isSafeInteger(Number(messageId))||Number(messageId)<=0)throw Error("Missing Telegram navigation credentials or message");
 const resp=await fetch("https://api.telegram.org/bot"+token+"/editMessageReplyMarkup",{
  method:"POST",headers:{"content-type":"application/json"},
  body:JSON.stringify({chat_id:String(chatId),message_id:Number(messageId),reply_markup:markup}),
  signal:AbortSignal.timeout(12000)
 });
 const data=await resp.json().catch(()=>({}));
 if(data.ok===true||/message is not modified/i.test(String(data.description||"")))return;
 throw Error("Telegram navigation "+resp.status+": "+safe(data.description||"unknown error"));
}
async function recordWideNavigation(postId,status,reason=null,layout="full_width_v1"){
 await query("INSERT INTO public.pr_post_nav_wide_sync(post_id,status,attempts,applied_at,last_error,updated_at,layout_version) VALUES($1::uuid,$2,1,now(),$3,now(),$4) ON CONFLICT(post_id) DO UPDATE SET status=EXCLUDED.status,attempts=CASE WHEN pr_post_nav_wide_sync.layout_version=EXCLUDED.layout_version THEN pr_post_nav_wide_sync.attempts+1 ELSE 1 END,layout_version=EXCLUDED.layout_version,applied_at=CASE WHEN EXCLUDED.status='done' THEN now() ELSE public.pr_post_nav_wide_sync.applied_at END,last_error=EXCLUDED.last_error,updated_at=now()",[postId,status,reason,layout]);
}
async function applyWideNavigation(postId,chatId,messageId,destinationCode="main",withShare=false){
 const layout=withShare?SHARE_LAYOUT:"full_width_v1";
 try{
  await editWideNavigation(chatId,messageId,withShare?articleShareMarkup(destinationCode,messageId):MAIN_NAV_MARKUP);
  // Upsert the existing ptnav state to prevent the legacy keyboard worker
  // from overwriting this new one-row-per-button markup.
  if(destinationCode==="main")await query("INSERT INTO public.pr_post_nav_sync(post_id,status,attempts,last_error,updated_at) VALUES($1::uuid,'done',1,NULL,now()) ON CONFLICT(post_id) DO UPDATE SET status='done',last_error=NULL,updated_at=now()",[postId]);
  await recordWideNavigation(postId,"done",null,layout);
  return {ok:true};
 }catch(e){
  const error=safe(e?.message||e);
  try{await recordWideNavigation(postId,"failed",error,layout)}catch{}
  return {ok:false,error};
 }
}
async function reconcileWideNavigation(){
 // Existing sent posts are edited IN PLACE, without resending messages.
 // Retry occasional failures, skip permanent errors and preserve queue order.
 const rows=await query("SELECT p.id AS post_id,p.telegram_message_id AS message_id,d.telegram_chat_id AS chat_id FROM public.pr_posts p JOIN public.pr_destinations d ON d.code=p.destination_code JOIN public.pr_post_nav_sync n ON n.post_id=p.id AND n.status='done' LEFT JOIN public.pr_post_nav_wide_sync w ON w.post_id=p.id WHERE p.destination_code='main' AND p.status='sent' AND p.sent_at>now()-interval '30 days' AND p.sent_at<$1::timestamptz AND p.telegram_message_id IS NOT NULL AND d.telegram_chat_id IS NOT NULL AND (w.post_id IS NULL OR (w.status='failed' AND w.attempts<3 AND w.updated_at<now()-interval '20 minutes')) ORDER BY p.sent_at DESC LIMIT 2",[SHARE_SINCE]);
 const report={checked:rows.length,updated:0,failed:0};
 for(const p of rows){
  const nav=await applyWideNavigation(p.post_id,p.chat_id,p.message_id);
  if(nav.ok)report.updated++;else {report.failed++;if(/\b429\b|Too Many Requests/i.test(nav.error||"")){report.rate_limited=true;break;}}
 }
 return report;
}

// Retry only publications sent after activation. Previously published articles
// are not backfilled. A missing reply markup never causes a message resend.
async function reconcileArticleShare(){
 const rows=await query("SELECT p.id AS post_id,p.destination_code,p.telegram_message_id AS message_id,d.telegram_chat_id AS chat_id FROM public.pr_posts p JOIN public.pr_destinations d ON d.code=p.destination_code LEFT JOIN public.pr_post_nav_wide_sync w ON w.post_id=p.id WHERE p.destination_code IN ('main','afisha') AND p.status='sent' AND p.sent_at>=$1::timestamptz AND p.telegram_message_id IS NOT NULL AND d.telegram_chat_id IS NOT NULL AND (w.post_id IS NULL OR w.layout_version IS DISTINCT FROM $2 OR (w.status='failed' AND w.attempts<5 AND w.updated_at<now()-interval '20 minutes')) ORDER BY p.sent_at DESC LIMIT 4",[SHARE_SINCE,SHARE_LAYOUT]);
 const report={checked:rows.length,updated:0,failed:0};
 for(const p of rows){
  const nav=await applyWideNavigation(p.post_id,p.chat_id,p.message_id,p.destination_code,true);
  if(nav.ok)report.updated++;else {report.failed++;if(/\b429\b|Too Many Requests/i.test(nav.error||""))break;}
 }
 return report;
}
const richUrl=(word,url)=>({type:"url",text:word,url});
function publicHttps(source){
 try{
  const url=new URL(source);
  const hostname=url.hostname.toLowerCase();
  if(url.protocol!=="https:"||url.username||url.password||url.port||!hostname.includes(".")||
     /^(localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(hostname))return null;
  return url;
 }catch{return null}
}
/* PT_LABELED_LINKS_V1: explicit HTTPS links; never interpret arbitrary HTML. */
function articleLinkParts(value){
 const s=String(value||""),parts=[];
 const regex=/<a\s+href\s*=\s*(?:"(https:\/\/[^"\s<>]+)"|'(https:\/\/[^'\s<>]+)')\s*>([^<\r\n]{1,300})<\/a\s*>|\[([^\]\r\n]{1,300})\]\((https:\/\/[^\s<>()]+)\)|(https:\/\/[^\s<>"']+)/gi;
 let cursor=0,m;
 while((m=regex.exec(s))){
  if(m.index>cursor)parts.push({text:s.slice(cursor,m.index)});
  const explicit=!!(m[1]||m[2]||m[5]),label=m[3]||m[4];
  const raw=m[1]||m[2]||m[5]||m[6],url=explicit?raw:raw.replace(/[.,;!?]+$/,"");
  const prefix=s.slice(cursor,m.index);
  parts.push({text:explicit?label:/(?:файл|фото|изображение)\s*:\s*$/i.test(prefix)?"Фото":/(?:билет|бронирование)\s*:\s*$/i.test(prefix)?"Билеты":"Ссылка",url,original:m[0]});
  if(!explicit&&url.length<raw.length)parts.push({text:raw.slice(url.length)});
  cursor=regex.lastIndex;
 }
 if(cursor<s.length)parts.push({text:s.slice(cursor)});
 return parts;
}
export function embeddedLinks(value){
 const parts=articleLinkParts(value).map(part=>{
  if(!part.url)return part.text;
  const link=publicHttps(part.url);
  return link?richUrl(part.text,link.href):part.original;
 });
 return parts.length>1?parts:(parts[0]??"");
}
function footerLine(line,approvedPhotoUrl){
 const source=String(line||"").trim();
 const matches=[...source.matchAll(/https:\/\/[^\s<>"']+/g)].map(x=>x[0].replace(/[.,;!?]+$/,"")).filter(x=>publicHttps(x));
 if(/^Источник\s*:/i.test(source))return matches.length?richUrl("Источник",matches[0]):null;
 if(/^Фото\s*:/i.test(source)){
  // Media attribution, source notes, licences and long URL strings are
  // preserved in the editorial DB, never printed in the Telegram post.
  const photo=matches.find(x=>/(?:файл|оригинал)\s*:\s*$/i.test(source.slice(0,source.indexOf(x))))
   ||publicHttps(approvedPhotoUrl)?.href||matches[matches.length-1];
  return photo?richUrl("Фото",photo):null;
 }
 if(/^Наш канал в Инстаграмм:/i.test(source))return null; // always placed as the last footer below
 if(/^#/.test(source))return source;
 return embeddedLinks(source);
}
const richBold=text=>({type:"bold",text});
const dateOnly=value=>{const s=String(value||"").slice(0,10);return /^\d{4}-\d{2}-\d{2}$/.test(s)?s:null};
function eventDateLabel(event){
 const start=dateOnly(event?.starts_on),end=dateOnly(event?.ends_on);
 if(!start)return "📅 Дата уточняется";
 const fmt=d=>new Intl.DateTimeFormat("ru-RU",{timeZone:"UTC",day:"numeric",month:"long",year:"numeric"}).format(new Date(d+"T12:00:00Z"));
 return "📅 "+fmt(start)+(end&&end!==start?" — "+fmt(end):"");
}
function eventClock(event){
 if(event?.time_known!==true||!event.starts_at)return null;
 const start=new Date(event.starts_at);
 if(!Number.isFinite(start.getTime()))return null;
 const clock=new Intl.DateTimeFormat("ru-RU",{timeZone:"Europe/Lisbon",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(start);
 // Trailyo's old importer uses 23:59 as the default/placeholder
 // even for records with time_known=true. Never present it as an actual show time.
 if(clock==="23:59"&&!/23:59/.test(String(event.source_time_text||"")))return null;
 return clock;
}
function eventLocation(event){
 if(!event)return null;
 const venue=String(event.venue||"").trim().slice(0,230);
 const city=String(event.city||"").trim().slice(0,140);
 const named=venue&&city&&!venue.toLocaleLowerCase().includes(city.toLocaleLowerCase())?venue+", "+city:venue||city;
 if(!named)return null;
 const lat=event.latitude==null?NaN:Number(event.latitude),lon=event.longitude==null?NaN:Number(event.longitude);
 const valid=Number.isFinite(lat)&&Number.isFinite(lon)&&lat>=-90&&lat<=90&&lon>=-180&&lon<=180;
 const search=valid?lat.toFixed(6)+","+lon.toFixed(6):[venue,city,"Portugal"].filter(Boolean).join(", ");
 const link="https://www.google.com/maps/search/?api=1&query="+encodeURIComponent(search);
 return {label:"📍 "+named,url:link,has_exact_coordinates:valid};
}
function appendAfishaEventMetadata(blocks,event){
 if(!event)return;
 const clock=eventClock(event),timeLine=eventDateLabel(event)+" · 🕒 "+(clock?clock+" (Лиссабон)":"Время уточняется");
 blocks.push({type:"paragraph",text:richBold(timeLine)});
 const loc=eventLocation(event);
 if(loc)blocks.push({type:"paragraph",text:richBold(richUrl(loc.label,loc.url))});
}
async function loadAfishaMetadata(post){
 if(post.destination_code!=="afisha")return null;
 const rows=await query("SELECT city,venue,starts_on,ends_on,time_known,starts_at,ends_at,source_time_text,latitude,longitude FROM public.pr_trailyo_event_details WHERE item_id=$1::uuid",[post.item_id]);
 return rows[0]||null;
}
function richBlocks(preparedText,photoUrl,isAiGenerated=false,isAfisha=false,eventMetadata=null,ownerPhotoAccepted=false){
 const full=String(preparedText||"").trim();
 if(full.length<110||full.length>32000)throw Error("Full article length out of range");
 const url=publicHttps(photoUrl);
 if(!url)throw Error("Approved photograph URL missing or unsafe");
 const neonStore=process.env.AWS_ENDPOINT_URL_S3?new URL(process.env.AWS_ENDPOINT_URL_S3).hostname:"";
 const usualImage=["upload.wikimedia.org","thumb.wikimedia.org","images.pexels.com","images.unsplash.com","cdn.pixabay.com"].includes(url.hostname)
  ||(neonStore&&url.hostname===neonStore&&(url.pathname.startsWith("/pr-editorial-media/ai-covers/")||url.pathname.startsWith("/pr-editorial-media/manual-covers/")));
 // For Afisha, the database already requires a manually approved image
 // from a published Trailyo event. No licence assertion is added here.
 if(!usualImage&&!isAfisha&&!ownerPhotoAccepted)throw Error("Photo must be a licensed image or explicitly accepted by the owner");
 const paragraphs=full.split(/\n\s*\n/).map(x=>x.trim()).filter(Boolean),title=paragraphs.shift();
 if(!title||title.length>255)throw Error("Article title missing or too long");
 const blocks=[{type:"photo",photo:{type:"photo",media:url.href}},{type:"heading",size:2,text:title}];
 if(isAiGenerated)blocks.push({type:"paragraph",text:"📷 AI-изображение · не документальное фото."});
 if(isAfisha)appendAfishaEventMetadata(blocks,eventMetadata);
 // Large clickable Trailyo heading for Afisha, directly ABOVE the
 // existing Instagram heading. Both render as Telegram heading size 4.
 // The canonical category hashtag stays last in the stored post.
 let instagramPlaced=false;
 const addInstagramHeading=()=>{
  if(instagramPlaced)return;
  if(isAfisha)blocks.push({type:"heading",size:4,text:["Больше событий в Trailyo: ",richUrl("AppStore",TRAILYO_APP_URL)," · ",richUrl("Google Play",TRAILYO_GOOGLE_PLAY_URL)]});
  blocks.push({type:"heading",size:4,text:["Наш канал в ",richUrl("Инстаграмм","https://www.instagram.com/pt_ryadom/")]});
  instagramPlaced=true;
 };
 for(const section of paragraphs){
  if(isAfisha&&/^Больше событий (?:в приложении\s+Trailyo|в Trailyo)/i.test(section))continue; // discard old small CTA
  if(/^Наш канал в Инстаграмм:/i.test(section)){addInstagramHeading();continue;}
  if(section.startsWith("Источник:")){
   addInstagramHeading();
   for(const line of section.split("\n").map(s=>s.trim()).filter(Boolean)){
    const compact=footerLine(line,url.href);
    if(compact)blocks.push({type:"footer",text:compact});
   }
   continue;
  }
  const newline=section.indexOf("\n"),first=newline>=0?section.slice(0,newline).trim():"",rest=newline>=0?section.slice(newline+1).trim():"";
  if(first.length>=5&&first.length<=100&&/[.!?:»)]$/.test(first)&&rest.length>=20){
   blocks.push({type:"heading",size:5,text:embeddedLinks(first)},{type:"paragraph",text:embeddedLinks(rest)});
  }else blocks.push({type:"paragraph",text:embeddedLinks(section)});
 }
 // Backward compatibility: older queued posts lack either CTA.
 // Display each heading exactly once, always Trailyo above Instagram for Afisha.
 if(!instagramPlaced)addInstagramHeading();
 if(blocks.length>500)throw Error("Article has too many rich blocks");
 return blocks;
}
async function promote(){
 const sql=`WITH todo AS (
  SELECT p.id FROM public.pr_posts p
  JOIN public.pr_destinations dst ON dst.code=p.destination_code AND dst.is_enabled AND dst.telegram_chat_id IS NOT NULL
  JOIN LATERAL public.pr_item_publication_check(p.item_id) gate ON gate.allowed=true
  JOIN public.pr_story_drafts d ON d.item_id=p.item_id AND d.status='approved' AND ((d.context_verified AND d.needs_more_facts=false) OR public.pr_owner_override_active(p.item_id))
  WHERE p.status='queued' AND (p.scheduled_for IS NULL OR p.scheduled_for<=now())
  ORDER BY CASE WHEN p.schedule_mode='now' THEN 0 ELSE 1 END,p.created_at LIMIT 8 FOR UPDATE OF p SKIP LOCKED
 )
 UPDATE public.pr_posts p SET status='scheduled',scheduled_for=coalesce(p.scheduled_for,now())
 FROM todo WHERE p.id=todo.id RETURNING p.id`;
 return query(sql);
}
async function claim(){
 // Database serializes concurrent cron invocations.
 // MAIN: >=120 min since last actual Main send, no sends 00:00-08:00 Lisbon.
 // AFISHA: no scheduling interval and no quiet hours; still approval-gated.
 return (await query("SELECT * FROM public.pr_claim_due_telegram_post()"))[0]||null;
}
async function publish(post){
 if(!token)throw Error("Telegram bot token missing");
 const metadata=await loadAfishaMetadata(post);
 // Owner's single-click exception is explicitly audited in Neon. This only
 // extends the trusted photo-host gate; it never marks unknown rights verified.
 const manual=(post.destination_code==="main"?
   await query("SELECT public.pr_owner_override_active($1::uuid) AS allowed, EXISTS(SELECT 1 FROM public.pr_owner_approval_overrides a WHERE a.item_id=$1::uuid AND a.photo_url=$2::text) AS photo_matches",[post.item_id,post.approved_image_url]):
   []);
 const ownerPhotoAccepted=manual[0]?.allowed===true&&manual[0]?.photo_matches===true;
 const blocks=richBlocks(post.prepared_text,post.approved_image_url,post.is_ai_generated===true,post.destination_code==="afisha",metadata,ownerPhotoAccepted);
 const body={chat_id:String(post.telegram_chat_id),rich_message:{blocks}};
 if(post.telegram_thread_id)body.message_thread_id=Number(post.telegram_thread_id);
 const response=await fetch("https://api.telegram.org/bot"+token+"/sendRichMessage",{
  method:"POST",headers:{"content-type":"application/json"},
  body:JSON.stringify(body),signal:AbortSignal.timeout(45000)
 });
 const data=await response.json().catch(()=>({}));
 // Telegram HTTP 400 explicitly rejects the complete first message.
 // Preserve the already approved article and event details. If external
 // photo fetch fails, retry once without the photo block. Never auto-retry
 // a timeout or HTTP 5xx (posting outcome would be ambiguous).
 if(response.status===400&&/failed to get HTTP URL content/i.test(String(data.description||""))){
  const textBlocks=blocks.filter(b=>b.type!=="photo");
  if(textBlocks.length<2)throw Error("No approved text-only fallback");
  const retryBody={...body,rich_message:{blocks:textBlocks}};
  const fallback=await fetch("https://api.telegram.org/bot"+token+"/sendRichMessage",{
   method:"POST",headers:{"content-type":"application/json"},
   body:JSON.stringify(retryBody),signal:AbortSignal.timeout(45000)
  });
  const recovered=await fallback.json().catch(()=>({}));
  if(fallback.ok&&recovered.ok===true&&recovered.result?.message_id){
   console.log("PR_TELEGRAM_TEXT_ONLY_FALLBACK",post.post_id,post.destination_code);
   return recovered.result.message_id;
  }
  throw Error("Telegram text-only fallback "+fallback.status+": "+safe(recovered.description||"unknown error"));
 }
 if(!response.ok||data.ok!==true||!data.result?.message_id)
  throw Error("Telegram rich message "+response.status+": "+safe(data.description||"unknown error"));
 return data.result.message_id;
}
async function execute(){
 if(!dbConn||!token)throw Error("Publisher credentials missing");
 const promoted=await promote(),report={ok:true,format:"RichMessage",promoted:promoted.length,sent:0,failed:0,errors:[]};
 for(let i=0;i<4;i++){
  const post=await claim();if(!post)break;
  let messageId;
  try{messageId=await publish(post);}
  catch(e){
   report.failed++;const reason=safe(e?.message||e);
   report.errors.push({post_id:post.post_id,error:reason});
   try{
    await query("UPDATE public.pr_posts SET status='failed',last_error=$2 WHERE id=$1::uuid AND status='sending'",[post.post_id,reason]);
   }catch(dbError){report.errors.push({post_id:post.post_id,needs_manual_reconciliation:true,error:safe(dbError?.message||dbError)});}
   continue;
  }
  // The Telegram API has accepted the single Rich Message. Do not mark it
  // failed or resend on a subsequent DB error: reconcile its message_id.
  try{
   await query("UPDATE public.pr_posts SET status='sent',telegram_message_id=$2::bigint,telegram_photo_message_id=NULL,sent_at=now(),last_error=NULL WHERE id=$1::uuid AND status='sending'",[post.post_id,String(messageId)]);
   report.sent++;
   if(["main","afisha"].includes(post.destination_code)){
    const nav=await applyWideNavigation(post.post_id,post.telegram_chat_id,messageId,post.destination_code,true);
    if(!nav.ok)report.errors.push({post_id:post.post_id,navigation_only:true,error:nav.error});
   }
  }catch(e){
   report.errors.push({post_id:post.post_id,needs_manual_reconciliation:true,telegram_message_id:messageId,error:safe(e?.message||e)});
  }
 }
 try{report.navigation=await reconcileWideNavigation()}
 catch(e){report.errors.push({navigation_reconcile:true,error:safe(e?.message||e)})}
 try{report.article_share=await reconcileArticleShare()}
 catch(e){report.errors.push({article_share_reconcile:true,error:safe(e?.message||e)})}
 return report;
}
export default {async fetch(req){
 const path=new URL(req.url).pathname;
 if(path==="/health"){
  try{
   const rows=await query("SELECT destination_code,count(*) FILTER(WHERE status IN ('queued','scheduled')) AS pending,min(scheduled_for) FILTER(WHERE status IN ('queued','scheduled')) AS next_due_at,max(sent_at) FILTER(WHERE status='sent') AS last_sent_at FROM public.pr_posts WHERE destination_code IN ('main','afisha') GROUP BY destination_code");
   const channels=Object.fromEntries(rows.map(r=>[r.destination_code,{pending:Number(r.pending||0),next_due_at:r.next_due_at||null,last_sent_at:r.last_sent_at||null}]));
   return json({service:"portugalia-telegram-publisher",version:8,article_share:true,trailyo_store_links:2,full_width_main_navigation:true,event_details_bold:true,event_location_maps:true,delivery_format:"RichMessage",ready:!!token&&!!dbConn,channels,policy:{main:{min_interval_minutes:120,quiet_hours_lisbon:"00:00-08:00"},afisha:{min_interval_minutes:0,quiet_hours_lisbon:null}},cron_every_minutes:5,photo_and_article_in_one:true});
  }catch(e){return json({service:"portugalia-telegram-publisher",version:5,ready:false,error:safe(e.message)},503);}
 }
 if(path!=="/run"&&path!=="/")return json({error:"Route not found"},404);
 try{return json(await execute())}catch(e){return json({ok:false,error:safe(e?.message||e)},500)}
}};