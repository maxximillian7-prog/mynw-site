// Self-contained Neon HTTP SQL driver for the editorial function.
const neon=(conn)=>({query:async(query,params=[])=>{
 const response=await fetch("https://"+new URL(conn).hostname+"/sql",{
  method:"POST",headers:{"content-type":"application/json","Neon-Connection-String":conn},
  body:JSON.stringify({query,params}),signal:AbortSignal.timeout(16000)
 });
 const result=await response.json().catch(()=>({}));
 if(!response.ok){const reason=typeof result?.message==="string"?result.message:typeof result?.error==="string"?result.error:"Не удалось выполнить запрос";throw Error("SQL "+response.status+": "+String(reason).replace(/[\r\n]+/g," ").slice(0,180))}
 return result.rows??result;
}});
const db=neon(process.env.DATABASE_URL),sql=(s,p=[])=>db.query(s,p);
const studio="https://npsfaymjckcqhtyiafms.supabase.co",pub="sb_publishable_-HPESNuXtfZQo-gLREwi2Q_1_aAoxee";
const hosts=new Set(["https://mynw.app","https://www.mynw.app"]);
const uuid=s=>/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(s||"");
const cut=(s,n)=>String(s??"").trim().slice(0,n);
const json=(x,status=200,origin="")=>new Response(JSON.stringify(x),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store","vary":"Origin",...(origin?{"access-control-allow-origin":origin}:{})}});
const err=(m,status=400)=>Object.assign(new Error(m),{status});
async function identity(req){
 const h=req.headers.get("authorization")||"";if(!h.startsWith("Bearer ")||h.length>3200)throw err("Войдите в Journal Studio",401);
 const headers={"apikey":pub,"authorization":h};
 const [r1,r2]=await Promise.all([fetch(studio+"/auth/v1/user",{headers,signal:AbortSignal.timeout(12000)}),fetch(studio+"/functions/v1/studio-api/projects",{headers,signal:AbortSignal.timeout(12000)})]);
 if(!r1.ok||!r2.ok)throw err("Сессия Journal Studio недействительна",401);
 const user=await r1.json(),j=await r2.json();
 const membership=(j.projects||[]).find(x=>x.slug==="nowgreen"&&["owner","chief_editor","editor","reviewer"].includes(x.role));
 if(!uuid(user.id)||!membership)throw err("Нет редакционных прав",403);
 return{id:user.id,role:membership.role,edit:["owner","chief_editor","editor"].includes(membership.role),approve:["owner","chief_editor"].includes(membership.role)};
}
function access(user,chief=false){if(chief?!user.approve:!user.edit)throw err("Недостаточно прав",403)}
async function input(req){const raw=await req.text();if(raw.length>28000)throw err("Слишком большой запрос",413);try{return JSON.parse(raw||"{}")}catch{throw err("Неверный JSON")}}
async function audit(id,u,action,note="",before={},after={}){await sql("INSERT INTO pr_editorial_revisions(item_id,actor_user_id,action,note,before_state,after_state) VALUES($1::uuid,$2::uuid,$3,$4,$5::jsonb,$6::jsonb)",[id,u.id,action,cut(note,1000),JSON.stringify(before),JSON.stringify(after)])}
async function detail(id){
 const rows=await sql("SELECT i.*,s.name AS source_name,s.code AS source_code,s.verification_status,s.rights_policy,d.id AS draft_id,d.status AS editorial_status,d.style,d.headline_ru,d.hook_ru,d.lead_ru,d.story_ru,d.why_matters_ru,d.context_verified,d.needs_more_facts,d.image_needed,d.image_choice,d.image_exception_reason,d.target_subcategory,d.editorial_note,d.updated_at AS draft_updated_at,d.source_context_used,q.ready AS intake_ready,q.issues AS intake_issues,q.value_score AS editorial_value_score,pr_telegram_hashtag(i.primary_category) AS category_hashtag,(SELECT row_to_json(ev) FROM public.pr_trailyo_event_details ev WHERE ev.item_id=i.id) AS trailyo_event,pr_build_telegram_post(i.id) AS telegram_text,pr_build_telegram_caption(i.id) AS telegram_caption,public.pr_prepare_instagram_caption(i.id) AS instagram_caption,g.allowed AS publication_allowed,g.reason AS publication_block_reason, (SELECT EXISTS(SELECT 1 FROM pr_media_assets m WHERE m.item_id=i.id AND m.public_url=i.photo_url AND m.status IN ('approved','candidate') AND m.media_type IN ('licensed_original','owned_original','generated_illustration','brand_generic') AND (m.rights_verified OR public.pr_editor_accepted_unverified_photo(i.id,m.public_url) OR (m.media_type='brand_generic' AND m.generation_model='trailyo_existing_image_reference' AND m.approved_by IS NOT NULL AND s.code='trailyo_events')) AND (m.media_type<>'generated_illustration' OR (m.illustration_label_required AND m.storage_bucket='pr-editorial-media' AND m.storage_key IS NOT NULL)) )) AS photo_delivery_ready FROM pr_items i JOIN pr_sources s ON s.id=i.source_id LEFT JOIN pr_story_drafts d ON d.item_id=i.id CROSS JOIN LATERAL pr_intake_check(i.id) q LEFT JOIN LATERAL pr_item_publication_check(i.id) g ON true WHERE i.id=$1::uuid",[id]);
 if(!rows.length)throw err("Статья не найдена",404);
 const [media,evidence,comments,revisions,publications]=await Promise.all([
  sql("SELECT id,media_type,status,public_url,rights_verified,illustration_label_required,attribution,license_details,storage_bucket,storage_key,generation_model,generation_prompt,created_at FROM pr_media_assets WHERE item_id=$1::uuid ORDER BY CASE WHEN media_type='brand_generic' THEN 1 ELSE 0 END,created_at DESC",[id]),
  sql("SELECT evidence_url,evidence_type,claim_summary,verified_at FROM pr_item_evidence WHERE item_id=$1::uuid ORDER BY id DESC LIMIT 15",[id]),
  sql("SELECT id,actor_role,body,created_at FROM pr_editorial_comments WHERE item_id=$1::uuid ORDER BY id DESC LIMIT 30",[id]),
  sql("SELECT id,action,note,created_at FROM pr_editorial_revisions WHERE item_id=$1::uuid ORDER BY id DESC LIMIT 30",[id]),
  sql("SELECT id,destination_code,status,scheduled_for,sent_at,last_error,telegram_message_id,attempts FROM pr_posts WHERE item_id=$1::uuid ORDER BY created_at DESC LIMIT 10",[id])]);
 return {article:rows[0],media,evidence,comments,revisions,publications};
}
async function save(u,p){
 access(u);const id=p.item_id;if(!uuid(id))throw err("Неверный ID");
 const {article:i}=await detail(id);
 if(i.status==="approved"||i.status==="rejected")throw err("Сначала верните статью в редактирование",409);
 const f=p.fields||{},style=["short","standard","rich"].includes(f.style)?f.style:"short";
 const name=cut(f.headline_ru??i.headline_ru??i.title_ru,250),hook=cut(f.hook_ru??i.hook_ru,600),lead=cut(f.lead_ru??i.lead_ru,1100),story=cut(f.story_ru??i.story_ru,7000),why=cut(f.why_matters_ru??i.why_matters_ru,1000);
 const needs=!!f.needs_more_facts,image=!!f.image_needed,choice=["no_image","licensed_original","owned_original","generated_illustration","generic_illustration"].includes(f.image_choice)?f.image_choice:"no_image",reason=cut(f.image_exception_reason,750),category=cut(f.target_subcategory,100);
 if(name.length<5)throw err("Заголовок слишком короткий");
 if(category){const valid=await sql("SELECT code FROM pr_categories WHERE code=$1 AND parent_code=$2",[category,i.primary_category]);if(!valid.length)throw err("Подрубрика не соответствует категории")}
 const prev={headline_ru:i.headline_ru,lead_ru:i.lead_ru,story_ru:i.story_ru,status:i.editorial_status};
 await sql("INSERT INTO pr_story_drafts(item_id,style,headline_ru,source_url,status,needs_more_facts) VALUES($1::uuid,$2,$3,$4,'draft',true) ON CONFLICT(item_id) DO NOTHING",[id,style,name,i.canonical_url]);
 await sql("UPDATE pr_story_drafts SET style=$2,headline_ru=$3,hook_ru=$4,lead_ru=$5,story_ru=$6,why_matters_ru=$7,target_subcategory=$8,needs_more_facts=$9,image_needed=$10,image_choice=$11,image_exception_reason=$12,status=CASE WHEN $9 THEN 'needs_facts' ELSE 'draft' END,updated_at=now() WHERE item_id=$1::uuid",[id,style,name,hook,lead,story,why,category||null,needs,image,choice,reason]);
 await audit(id,u,"save","",prev,{headline_ru:name,lead_ru:lead,story_ru:story,style,needs_more_facts:needs,image_choice:choice});
 return{ok:true,saved:true};
}

async function dispatchTelegramNow(postId){
 // Dispatch is attempted immediately, and the existing scheduled publisher is the fallback.
 // Never claim success before querying the saved delivery state.
 try{
  const response=await fetch("https://br-young-paper-b972wmgd-prpublish.compute.c-7.eu-central-1.aws.neon.tech/run",{method:"POST",signal:AbortSignal.timeout(55000)});
  if(!response.ok)console.error("Immediate Telegram dispatch returned HTTP",response.status);
 }catch(e){console.error("Immediate Telegram dispatch unavailable",String(e.message||e).slice(0,120))}
 const rows=await sql("SELECT status,last_error,sent_at FROM public.pr_posts WHERE id=$1::uuid",[postId]);
 const r=rows[0]||{};
 return {sent:r.status==="sent",queued:["queued","scheduled","sending"].includes(r.status),
  telegram_status:r.status||"unknown",
  ...(r.status==="failed"?{warning:"Telegram: "+String(r.last_error||"отправка завершилась ошибкой").slice(0,160)}:{})};
}

// Shared validation for manual Lisbon date/time converted to an ISO timestamp by the editor.
function parseRequestedPublishTime(value, nowMs=Date.now()){
 if(typeof value!=="string"||!/^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]{1,3})?(?:Z|[+-][0-9]{2}:[0-9]{2})$/.test(value))
  throw err("Укажите корректные дату и время публикации",400);
 const when=new Date(value);
 if(!Number.isFinite(when.getTime())||when.getTime()<nowMs+60000)
  throw err("Выберите будущее время (не меньше минуты)",400);
 return when.toISOString();
}
async function action(u,p){
 const id=p.item_id,a=p.action,note=cut(p.note,1500);
 if(!uuid(id))throw err("Неверный ID");
 const {article:i,media,evidence}=await detail(id);
 if(a==="comment"){
  if(note.length<2)throw err("Введите комментарий");
  await sql("INSERT INTO pr_editorial_comments(item_id,actor_user_id,actor_role,body) VALUES($1::uuid,$2::uuid,$3,$4)",[id,u.id,u.role,note]);await audit(id,u,a,note);return{ok:true};
 }
 access(u,["approve","reject","reopen","queue","confirm_value","approve_and_queue"].includes(a));
 if(a==="verify_facts"){
  const url=cut(p.evidence_url,1200);let valid=false;try{valid=new URL(url).protocol==="https:"}catch{}
  if(!i.draft_id||!valid||note.length<12)throw err("Нужна HTTPS-ссылка на источник и пояснение (12+ символов)");
  await sql("INSERT INTO pr_item_evidence(item_id,evidence_url,evidence_type,claim_summary,verified_at) VALUES($1::uuid,$2,'primary_official',$3,now()) ON CONFLICT(item_id,evidence_url) DO UPDATE SET claim_summary=EXCLUDED.claim_summary,verified_at=now()",[id,url,note]);
  await sql("UPDATE pr_items SET source_fact_checked=true,source_confidence='primary_verified',last_source_checked_at=now(),updated_at=now() WHERE id=$1::uuid",[id]);
  await sql("UPDATE pr_story_drafts SET context_verified=true,updated_at=now() WHERE item_id=$1::uuid",[id]);
  await audit(id,u,a,note,{}, {evidence_url:url});return{ok:true,verified:true};
 }
 if(a==="approve_media"||a==="reject_media"){
  const m=media.find(x=>x.id===p.media_id);if(!m)throw err("Изображение не найдено",404);
  if(a==="approve_media"){
   const authorizedAI=m.media_type==="generated_illustration"&&m.illustration_label_required===true&&m.storage_bucket==="pr-editorial-media"&&!!m.storage_key&&["neon-gpt5-image-medium","openai-gpt-image-2.5-flare-medium","trailyo_original_ai_import","editor_uploaded_ai_v1","pt_ryadom_instagram_typography_v1"].includes(m.generation_model);
   const trailyoImage=i.source_code==="trailyo_events"&&i.primary_category==="events"&&m.media_type==="brand_generic"&&m.generation_model==="trailyo_existing_image_reference"&&m.public_url?.startsWith("https://");
   const licensed=(m.rights_verified===true&&(["licensed_original","owned_original"].includes(m.media_type)||authorizedAI));
   if(!m.public_url||m.status!=="candidate"||(!licensed&&!trailyoImage)||m.media_type==="licensed_original"&&(!m.attribution||!m.license_details))throw err("Для других материалов нужна проверенная лицензия; изображение Trailyo допускается после ручного просмотра",409);
   await sql("UPDATE pr_media_assets SET status='approved',approved_by=$2,approved_at=now() WHERE id=$1::uuid",[m.id,u.id]);
  }else{
   if(note.length<10)throw err("Укажите причину отказа");
   await sql("UPDATE pr_media_assets SET status='rejected',failure_reason=$2,approved_by=NULL,approved_at=NULL WHERE id=$1::uuid",[m.id,note]);
  }
  await audit(id,u,a,note,{}, {media_id:m.id});return{ok:true};
 }
 if(a==="request_changes"||a==="reject"||a==="reopen"){
  // One-click reject needs no author note. Require detail only for a revision request.
  if(a==="request_changes"&&note.length<10)throw err("Нужно пояснение для доработки");
  const ds=a==="request_changes"?"needs_facts":a==="reject"?"rejected":"draft";
  const isRejected=a==="reject";
  await sql("UPDATE pr_story_drafts SET status=$2,needs_more_facts=CASE WHEN $2='needs_facts' THEN true ELSE needs_more_facts END,editorial_note=$3,reviewer=NULL,reviewed_at=NULL,updated_at=now() WHERE item_id=$1::uuid",[id,ds,note]);
  await sql("UPDATE pr_items SET status=$2,reviewed_by=NULL,reviewed_at=NULL,updated_at=now() WHERE id=$1::uuid",[id,isRejected?"rejected":"candidate"]);
  await sql("UPDATE pr_posts SET status='cancelled' WHERE item_id=$1::uuid AND status='queued'",[id]);
  if(isRejected)await sql("INSERT INTO pr_editorial_reviews(item_id,reviewer,decision,rationale) VALUES($1::uuid,$2,'reject',$3)",[id,u.id,note]);
  await audit(id,u,a,note);return{ok:true};
 }
 if(a==="approve_and_queue"){
  if(u.role!=="owner")throw err("Окончательное утверждение с исключениями доступно только владельцу",403);
  const mode=p.schedule_mode??"default";
  if(!["default","delay","manual","now"].includes(mode))throw err("Неверный режим времени",400);
  let delay=null,publishAt=null;
  if(mode==="now")delay=0;
  if(mode==="delay"){
   delay=Number(p.delay_minutes??p.schedule_delay_minutes);
   if(!Number.isInteger(delay)||delay<1||delay>525600)throw err("Неверная задержка",400);
  }
  if(mode==="manual")publishAt=parseRequestedPublishTime(p.publish_at??p.scheduled_for);
  const rows=await sql("SELECT * FROM public.pr_owner_approve_and_queue($1::uuid,$2::uuid,$3::text,$4::integer,$5::timestamptz)",[id,u.id,note,delay,publishAt]);
  if(!rows.length)throw err("Не удалось выполнить утверждение",500);
  if(mode==="now"&&rows[0].post_id&&rows[0].queued){
   const delivery=await dispatchTelegramNow(rows[0].post_id);
   return {ok:true,...rows[0],...delivery};
  }
  return {ok:true,...rows[0]};
 }
 if(a==="confirm_value"){
  if(p.confirm_value!==true)throw err("Необходимо явное подтверждение редактора",400);
  if(i.status!=="candidate"||!i.draft_id)throw err("Подтверждение доступно только для неутверждённого материала",409);
  const valueIssue="Полезность и интерес для читателей не подтверждены";
  const others=(i.intake_issues||[]).filter(x=>x!==valueIssue);
  if(others.length)throw err("Сначала исправьте другие проблемы: "+others.join("; ").slice(0,210),409);
  const reason=cut(p.reason,600);
  if(reason.length<18)throw err("Укажите причину редакторского подтверждения (от 18 символов)",400);
  const reviewed=await sql("UPDATE public.pr_editorial_value_reviews SET decision='keep',reviewer_kind='editor',reason_ru=$2,reviewed_at=now(),updated_at=now() WHERE item_id=$1::uuid RETURNING value_score",[id,reason]);
  if(!reviewed.length)throw err("Редакционная оценка отсутствует, требуется пересмотр материала",409);
  await audit(id,u,"confirm_value",reason,{value_score:reviewed[0].value_score},{editor_confirmed:true});
  return {ok:true,confirmed:true,value_score:reviewed[0].value_score};
 }
 if(a==="approve"){
  if(!i.intake_ready)throw err("Материал ещё не прошёл полную подготовку: "+(i.intake_issues||[]).join("; ").slice(0,250),409);
  if(!i.draft_id||!i.lead_ru||!i.story_ru||!i.headline_ru)throw err("Нет полноценного текста",409);
  if(!i.context_verified||i.needs_more_facts||!i.source_fact_checked||!evidence.length)throw err("Сначала подтвердите факты и доработайте материал",409);
  const verifiedPhoto=media.some(m=>m.status==="approved"&&m.rights_verified&&m.public_url===i.photo_url&&(["licensed_original","owned_original"].includes(m.media_type)||(m.media_type==="generated_illustration"&&m.illustration_label_required&&m.storage_bucket==="pr-editorial-media"&&!!m.storage_key)));
  const trailyoManuallyApproved=media.some(m=>m.status==="approved"&&m.approved_by&&m.public_url===i.photo_url&&m.media_type==="brand_generic"&&m.generation_model==="trailyo_existing_image_reference"&&i.source_code==="trailyo_events"&&i.primary_category==="events");
  const good=verifiedPhoto||trailyoManuallyApproved;
  if(i.image_needed&&i.image_choice!=="no_image"&&!good)throw err("Утвердите изображение",409);
  if(i.image_needed&&i.image_choice==="no_image"&&String(i.image_exception_reason||"").length<12)throw err("Для выпуска без картинки нужна причина",409);
  await sql("UPDATE pr_story_drafts SET status='approved',reviewer=$2,reviewed_at=now(),updated_at=now() WHERE item_id=$1::uuid",[id,u.id]);
  await sql("UPDATE pr_items SET status='approved',reviewed_by=$2,reviewed_at=now(),updated_at=now() WHERE id=$1::uuid",[id,u.id]);
  await sql("INSERT INTO pr_editorial_reviews(item_id,reviewer,decision,rationale,claim_verified,rights_verified) VALUES($1::uuid,$2,'approve',$3,true,$4)",[id,u.id,note,verifiedPhoto||!i.image_needed||i.image_choice==="no_image"]);
  await audit(id,u,a,note);return{ok:true,approved:true};
 }
 if(a==="queue"){
  if(i.status!=="approved"||i.editorial_status!=="approved")throw err("Сначала утвердите статью",409);
  const [gate]=await sql("SELECT allowed,reason FROM pr_item_publication_check($1::uuid)",[id]);if(!gate?.allowed)throw err("Публикация заблокирована: "+gate?.reason,409);
  // Editorial routing follows the topic, not a manually editable destination.
  // All events belong in Afisha; news and articles go to Main.
  const destination=i.source_code==="trailyo_events"?"afisha":"main";
  if(destination==="afisha"){
   if(i.source_code!=="trailyo_events")throw err("Афиша принимает только опубликованные события из Trailyo",409);
   const [details]=await sql("SELECT source_type FROM pr_trailyo_event_details WHERE item_id=$1::uuid",[id]);
   if(!details?.source_type||details.source_type==="partner")throw err("Партнёрские и неподтверждённые по типу источника события исключены из Афиши",409);
  }
  const mode=p.schedule_mode??"default";
  if(!["default","delay","manual","now"].includes(mode))throw err("Неизвестный режим публикации",400);
  let delay=null,publishAt=null;
  if(mode==="delay"){
   delay=Number(p.delay_minutes??p.schedule_delay_minutes);
   if(!Number.isInteger(delay)||delay<1||delay>525600)throw err("Неверная задержка публикации",400);
  }
  if(mode==="manual")publishAt=parseRequestedPublishTime(p.publish_at??p.scheduled_for);
  const [reservation]=await sql("SELECT post_id,scheduled_for FROM public.pr_schedule_publication($1::uuid,$2::text,$3::integer,$4::timestamptz)",[id,destination,delay,publishAt]);
  if(!reservation?.scheduled_for)throw err("Не удалось зарезервировать время публикации",503);
  await audit(id,u,a,note,{}, {destination,scheduled_for:reservation.scheduled_for,schedule_mode:mode,requested_at:publishAt,delay_minutes:delay});
  if(mode==="now"){
   const delivery=await dispatchTelegramNow(reservation.post_id);
   return {ok:true,destination,post_id:reservation.post_id,scheduled_for:reservation.scheduled_for,...delivery};
  }
  return{ok:true,queued:true,sent:false,destination,post_id:reservation.post_id,scheduled_for:reservation.scheduled_for};
 }
 throw err("Неизвестная операция");
}
export default {async fetch(req){
 const origin=req.headers.get("origin")||"",allowed=hosts.has(origin),u=new URL(req.url);
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:{"access-control-allow-origin":allowed?origin:"null","access-control-allow-methods":"GET,POST,OPTIONS","access-control-allow-headers":"authorization,content-type","access-control-max-age":"600","vary":"Origin"}});
 if(u.pathname==="/health")return json({ok:true,service:"portugal-editor",telegram_sending:false,manual_upload_ai_approval:true},200,allowed?origin:"");
 if(!allowed)return json({error:"Источник запроса не разрешён"},403);
 try{
  const user=await identity(req),route=u.pathname;
  if(req.method==="GET"&&route==="/api/me")return json({user},200,origin);
  if(req.method==="GET"&&route==="/api/categories"){
   const categories=await sql("SELECT code,parent_code,name_ru,icon,sort_order,CASE WHEN parent_code IS NULL THEN telegram_hashtag ELSE pr_telegram_hashtag(code) END AS telegram_hashtag FROM pr_categories WHERE is_active=true ORDER BY sort_order,name_ru");return json({categories},200,origin);
  }
  if(req.method==="GET"&&route==="/api/summary"){
   const channel=u.searchParams.get("channel")==="afisha"?"afisha":"main";
   const isAfisha="(EXISTS(SELECT 1 FROM pr_sources sx WHERE sx.id=i.source_id AND sx.code='trailyo_events')) = ($1='afisha')";
   const [summary]=await sql(`SELECT
    (SELECT count(*) FROM pr_editorial_intake_dashboard q JOIN pr_items i ON i.id=q.item_id WHERE q.ready=true AND i.status='candidate' AND NOT EXISTS(SELECT 1 FROM pr_sources sx WHERE sx.id=i.source_id AND sx.code='trailyo_events')) AS incoming_main,
    (SELECT count(*) FROM pr_editorial_intake_dashboard q JOIN pr_items i ON i.id=q.item_id WHERE q.ready=true AND i.status='candidate' AND EXISTS(SELECT 1 FROM pr_sources sx WHERE sx.id=i.source_id AND sx.code='trailyo_events')) AS incoming_afisha,
    (SELECT count(*) FROM pr_items i WHERE i.duplicate_of IS NULL AND i.status IN ('candidate','approved') AND NOT EXISTS(SELECT 1 FROM pr_sources sx WHERE sx.id=i.source_id AND sx.code='trailyo_events')) AS total_main,
    (SELECT count(*) FROM pr_items i WHERE i.duplicate_of IS NULL AND i.status IN ('candidate','approved') AND EXISTS(SELECT 1 FROM pr_sources sx WHERE sx.id=i.source_id AND sx.code='trailyo_events')) AS total_afisha,
    (SELECT count(*) FROM pr_story_drafts d JOIN pr_items i ON i.id=d.item_id WHERE d.status='needs_facts' AND ${isAfisha}) AS needs_facts,
    (SELECT count(*) FROM pr_story_drafts d JOIN pr_items i ON i.id=d.item_id WHERE (d.status='draft' OR (d.status='approved' AND i.status<>'approved')) AND ${isAfisha}) AS drafts,
    (SELECT count(*) FROM pr_story_drafts d JOIN pr_items i ON i.id=d.item_id WHERE d.status='approved' AND i.status='approved' AND ${isAfisha}) AS approved,
    (SELECT count(*) FROM pr_posts p JOIN pr_items i ON i.id=p.item_id WHERE p.status IN ('queued','scheduled') AND ${isAfisha}) AS queued,
    (SELECT count(*) FROM pr_posts p JOIN pr_items i ON i.id=p.item_id WHERE p.status='sent' AND ${isAfisha}) AS sent
   `,[channel]);
   summary.incoming=channel==="afisha"?summary.incoming_afisha:summary.incoming_main;
   return json({summary},200,origin);
  }
  if(req.method==="GET"&&route==="/api/articles"){
   const status=["all","incoming","preparing","needs_facts","draft","approved","rejected","queued"].includes(u.searchParams.get("status"))?u.searchParams.get("status"):"all",cat=cut(u.searchParams.get("category")||"all",80),search=cut(u.searchParams.get("q")||"",90),channel=u.searchParams.get("channel")==="afisha"?"afisha":"main";
   const articles=await sql(`WITH matches AS (
 SELECT i.id,i.title_original,i.title_ru,i.primary_category,
 q.category_hashtag,q.ready AS intake_ready,q.issues AS intake_issues,q.value_score,
 td.is_free,td.price_known,td.price,td.source_type AS trailyo_source_type,td.event_category,
 i.location_city,i.status AS item_status,i.source_published_at,i.discovered_at,s.name AS source_name,
 d.status AS editorial_status,d.style,d.headline_ru,d.needs_more_facts,d.image_needed,
 LEFT(COALESCE(NULLIF(d.lead_ru,''),NULLIF(i.summary_ru,''),NULLIF(i.body_original,''),''),180) AS article_excerpt,
 (SELECT m.status FROM pr_media_assets m WHERE m.item_id=i.id
 ORDER BY CASE WHEN m.public_url IS NOT NULL THEN 0 ELSE 1 END, CASE WHEN m.media_type='brand_generic' THEN 1 ELSE 0 END,m.created_at DESC LIMIT 1) AS media_status,
 q.preview_image_url AS media_preview_url,
 (SELECT count(*) FROM pr_posts p WHERE p.item_id=i.id AND p.status IN ('queued','scheduled')) AS queued_count,
 ROW_NUMBER() OVER(PARTITION BY i.primary_category ORDER BY q.value_score DESC,i.discovered_at DESC) AS category_rank,
 ROW_NUMBER() OVER(PARTITION BY CASE WHEN td.is_free IS TRUE AND td.price_known IS TRUE THEN 0 ELSE 1 END ORDER BY q.value_score DESC,i.discovered_at DESC) AS afisha_band_rank,
 CASE WHEN td.is_free IS TRUE AND td.price_known IS TRUE THEN 0 ELSE 1 END AS afisha_band
 FROM pr_items i
 JOIN pr_sources s ON s.id=i.source_id
 LEFT JOIN pr_trailyo_event_details td ON td.item_id=i.id
 LEFT JOIN pr_story_drafts d ON d.item_id=i.id
 CROSS JOIN LATERAL pr_intake_check(i.id) q
 WHERE i.duplicate_of IS NULL
 AND ((s.code='trailyo_events')=($4='afisha'))
 AND ($4<>'afisha' OR td.source_type IS NULL OR td.source_type<>'partner')
 -- Keep ongoing multi-day events available in the editorial intake.
 -- Single-day announcements starting in 1..6 days stay in All Materials.
 AND ($4<>'afisha' OR $1 NOT IN ('incoming','preparing')
       OR i.status<>'candidate' OR public.pr_afisha_advance_notice_ok(i.id))
 AND ($1='all' OR ($1='incoming' AND q.ready=true AND i.status='candidate')
 OR ($1='preparing' AND q.ready=false AND i.status='candidate')
 OR ($1='queued' AND EXISTS(SELECT 1 FROM pr_posts p WHERE p.item_id=i.id AND p.status IN ('queued','scheduled')))
 OR ($1='approved' AND i.status='approved' AND d.status='approved') OR ($1='draft' AND (d.status='draft' OR (d.status='approved' AND i.status='candidate'))) OR ($1 IN ('needs_facts','rejected') AND d.status=$1))
 AND ($2='all' OR i.primary_category=$2)
 AND ($3='' OR COALESCE(d.headline_ru,i.title_ru,i.title_original) ILIKE '%'||$3||'%' OR s.name ILIKE '%'||$3||'%')
)
SELECT * FROM matches WHERE ($1<>'incoming' OR $4='afisha' OR category_rank<=5)
ORDER BY CASE WHEN intake_ready THEN 0 ELSE 1 END,
 CASE WHEN $4='afisha' THEN
  CASE WHEN afisha_band=0 THEN floor((afisha_band_rank-1)::numeric/4)*5 + mod((afisha_band_rank-1)::numeric,4)
       ELSE (afisha_band_rank-1)*5 + 4 END
  ELSE CASE WHEN $1='incoming' THEN category_rank ELSE 0 END END ASC,
 value_score DESC,discovered_at DESC LIMIT 80`,[status,cat,search,channel]);
   return json({articles},200,origin);
  }
  if(req.method==="GET"&&route==="/api/article"){const id=u.searchParams.get("id");if(!uuid(id))throw err("Неверный ID");return json(await detail(id),200,origin)}
  if(req.method==="POST"&&route==="/api/save")return json(await save(user,await input(req)),200,origin);
  if(req.method==="POST"&&route==="/api/action")return json(await action(user,await input(req)),200,origin);
  return json({error:"Маршрут не найден"},404,origin);
 }catch(e){return json({error:cut(e.message,250)},e.status||500,origin)}
}};
export { parseRequestedPublishTime };
