// Prospection : fiches des personnes contactées et historique (saisi à la main ou retrouvé dans Gmail).
import {randomUUID} from 'node:crypto';
import policy from './booking-policy.cjs';
import {createMeetings,parisTime} from './crm-meetings.mjs';
export {parisTime};


export const SECTORS=['salon','retail','banque','immobilier','auto','tech','interne','agence','lieux','autres'];
export const statuses={'a-inviter':'À inviter',invitation:'Invitation en attente','a-contacter':'À contacter',contacte:'Contacté',repondu:'A répondu',rdv:'Rendez-vous',devis:'Devis envoyé',gagne:'Client',perdu:'Sans suite'};
export const sources={linkedin:'LinkedIn',mail:'E-mail',telephone:'Téléphone',salon:'Salon ou événement',recommandation:'Recommandation',autre:'Autre'};
export const kinds={linkedin:'Message LinkedIn',mail_out:'E-mail envoyé',mail_in:'E-mail reçu',call:'Appel',meeting:'Rendez-vous',note:'Note'};
const OWNER=/(?:^|[<\s])contact\.?eywa08@gmail\.com(?:$|[>\s])/i;
const fail=(s,status=400)=>{throw Object.assign(Error(s),{status});};
const text=(s,n)=>String(s??'').trim().slice(0,n);
function email(v){const s=text(v,254).toLowerCase();if(s&&!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(s))fail('Adresse e-mail invalide.');return s;}
function webLink(v){const s=text(v,800);if(!s)return '';let u;try{u=new URL(s);}catch{fail('Lien invalide : il doit commencer par https://');}if(u.protocol!=='https:')fail('Lien invalide : il doit commencer par https://');return u.href;}
function linkedin(v){const s=text(v,500);if(!s)return '';let u;try{u=new URL(s);}catch{fail('Lien LinkedIn invalide.');}if(u.protocol!=='https:'||!/(^|\.)linkedin\.com$/.test(u.hostname))fail('Indiquez un lien de profil LinkedIn.');return u.href;}
function phone(v){const s=text(v,40);if(s&&!/^[+\d][\d\s.()-]{5,}$/.test(s))fail('Numéro de téléphone invalide.');return s;}
function day(v){const s=text(v,10);if(!s)return null;if(!policy.validDate(s))fail('Date invalide.');return s;}

// Relance automatique dix jours après le premier message ; elle s'annule dès que la personne n'est plus « Contacté ».
const followUp=now=>policy.today(new Date(now+10*86400000));
const NOT_YET=['a-inviter','invitation','a-contacter'];
export function createProspects(env,deps={}){
 const sql=(s,...v)=>env.DB.prepare(s).bind(...v);
 async function list(){
  return (await sql(`SELECT p.id,p.name,p.company,p.role,p.email,p.phone,p.linkedin_url,p.source,p.status,p.next_action_date,p.updated_at,p.created_at,p.first_name,p.last_name,p.address,p.photos_url,p.event_photos_url,p.event_name,p.event_date,p.event_guests,p.pitch,p.budget,p.sector,p.offer,
   (SELECT MAX(at) FROM eywa_crm_prospect_events e WHERE e.prospect_id=p.id AND e.kind<>'note') AS last_contact_at,
   (SELECT COUNT(*) FROM eywa_crm_prospect_events e WHERE e.prospect_id=p.id AND e.kind<>'note') AS exchanges,
   (SELECT COUNT(*) FROM eywa_crm_prospect_events e WHERE e.prospect_id=p.id AND e.kind IN ('linkedin','mail_out','call')) AS outbound,
   (SELECT e.kind FROM eywa_crm_prospect_events e WHERE e.prospect_id=p.id AND e.kind IN ('linkedin','mail_out','call') ORDER BY e.at ASC LIMIT 1) AS first_kind
   FROM eywa_crm_prospects p ORDER BY COALESCE(p.next_action_date,'9999-12-31'),p.updated_at DESC LIMIT 2000`).all()).results;
 }
 async function meetings(now=Date.now()){return (await sql("SELECT m.id,m.prospect_id,m.start_at,m.minutes,m.place,p.name,p.company,p.phone FROM eywa_crm_meetings m JOIN eywa_crm_prospects p ON p.id=m.prospect_id WHERE m.status='scheduled' AND m.start_at>? ORDER BY m.start_at LIMIT 50",now-86400000).all()).results;}
 async function activity(now=Date.now()){return (await sql("SELECT e.id,e.kind,e.at,e.prospect_id,p.name,p.company FROM eywa_crm_prospect_events e JOIN eywa_crm_prospects p ON p.id=e.prospect_id WHERE e.kind IN ('linkedin','mail_out','mail_in','call','meeting') AND e.at>=? ORDER BY e.at DESC LIMIT 4000",now-120*86400000).all()).results;}
 async function details(id){
  const p=await sql('SELECT * FROM eywa_crm_prospects WHERE id=?',text(id,100)).first();if(!p)fail('Prospect introuvable.',404);
  const events=(await sql('SELECT id,kind,at,summary,body FROM eywa_crm_prospect_events WHERE prospect_id=? ORDER BY at DESC LIMIT 300',p.id).all()).results;
  delete p.mail_page_token;return {...p,events};
 }
 async function mutate(action,b,now=Date.now()){
  if(action==='prospect'){
   const first=text(b.firstName,80),last=text(b.lastName,80),name=text(b.name,150)||[first,last].filter(Boolean).join(' ');if(!name)fail('Indiquez le nom de la personne.');
   const source=b.source in sources?b.source:fail('Canal invalide.'),status=b.status in statuses?b.status:fail('Statut invalide.');
   const row={name,company:text(b.company,150),role:text(b.role,150),email:email(b.email),phone:phone(b.phone),linkedin:linkedin(b.linkedinUrl),source,status,next:day(b.nextActionDate),notes:text(b.notes,4000),first,last,address:text(b.address,300),photos:webLink(b.photosUrl),eventPhotos:webLink(b.eventPhotosUrl),eventName:text(b.eventName,200),eventDate:text(b.eventDate,100),eventGuests:text(b.eventGuests,60),pitch:text(b.pitch,4000),about:text(b.companyAbout,4000),pastEvents:text(b.companyEvents,4000),caterers:text(b.companyCaterers,4000),nextEvent:text(b.companyNext,4000),idea:text(b.companyIdea,4000),budget:['A','B','C'].includes(b.budget)?b.budget:'',sector:SECTORS.includes(b.sector)?b.sector:'',offer:b.offer?1:0};
   if(row.email){const twin=await sql('SELECT id FROM eywa_crm_prospects WHERE email=? AND id<>?',row.email,text(b.id,100)).first();if(twin)fail('Cette adresse e-mail est déjà dans une autre fiche.',409);}
   if(b.id){
    const current=await sql('SELECT email,status,next_action_date FROM eywa_crm_prospects WHERE id=?',text(b.id,100)).first();if(!current)fail('Prospect introuvable.',404);
    if(row.status!==current.status){const untouched=!row.next||row.next===current.next_action_date;if(row.status==='contacte'&&untouched)row.next=followUp(now);else if((current.status==='contacte'||row.status==='repondu')&&untouched)row.next=null;}
    const reset=current.email!==row.email;
    await sql('UPDATE eywa_crm_prospects SET name=?,company=?,role=?,email=?,phone=?,linkedin_url=?,source=?,status=?,next_action_date=?,notes=?,first_name=?,last_name=?,address=?,photos_url=?,event_photos_url=?,event_name=?,event_date=?,event_guests=?,pitch=?,company_about=?,company_events=?,company_caterers=?,company_next=?,company_idea=?,budget=?,sector=?,offer=?,updated_at=?'+(reset?',mail_scanned_at=0,mail_page_token=NULL,mail_range_end=NULL':'')+' WHERE id=?',row.name,row.company,row.role,row.email,row.phone,row.linkedin,row.source,row.status,row.next,row.notes,row.first,row.last,row.address,row.photos,row.eventPhotos,row.eventName,row.eventDate,row.eventGuests,row.pitch,row.about,row.pastEvents,row.caterers,row.nextEvent,row.idea,row.budget,row.sector,row.offer,now,text(b.id,100)).run();
    return {ok:true,id:b.id};
   }
   if(row.status==='contacte'&&!row.next)row.next=followUp(now);
   const id=randomUUID();
   await sql('INSERT INTO eywa_crm_prospects(id,name,company,role,email,phone,linkedin_url,source,status,next_action_date,notes,first_name,last_name,address,photos_url,event_photos_url,event_name,event_date,event_guests,pitch,company_about,company_events,company_caterers,company_next,company_idea,budget,sector,offer,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',id,row.name,row.company,row.role,row.email,row.phone,row.linkedin,row.source,row.status,row.next,row.notes,row.first,row.last,row.address,row.photos,row.eventPhotos,row.eventName,row.eventDate,row.eventGuests,row.pitch,row.about,row.pastEvents,row.caterers,row.nextEvent,row.idea,row.budget,row.sector,row.offer,now,now).run();
   return {ok:true,id};
  }
  if(action==='prospect-log'){
   const p=await sql('SELECT id,status FROM eywa_crm_prospects WHERE id=?',text(b.prospectId,100)).first();if(!p)fail('Prospect introuvable.',404);
   if(!(b.kind in kinds)||b.kind==='mail_in')fail('Type d’échange invalide.');
   const when=day(b.date)||policy.today(new Date(now)),at=Date.parse(when+'T12:00:00Z'),summary=text(b.summary,2000);
   if(!summary)fail('Résumez l’échange en une phrase.');
   await env.DB.batch([sql('INSERT INTO eywa_crm_prospect_events(id,prospect_id,kind,at,summary,created_at) VALUES(?,?,?,?,?,?)',randomUUID(),p.id,b.kind,at,summary,now),
    sql("UPDATE eywa_crm_prospects SET status=CASE WHEN status IN ('a-inviter','a-contacter','invitation') THEN 'contacte' ELSE status END,next_action_date=COALESCE(?,CASE WHEN status IN ('a-inviter','a-contacter','invitation') THEN ? ELSE next_action_date END),updated_at=? WHERE id=?",day(b.nextActionDate),followUp(now),now,p.id)]);
   return {ok:true,id:p.id};
  }
  if(action==='prospect-status'){
   const status=b.status in statuses?b.status:fail('Statut invalide.'),ids=[...new Set((Array.isArray(b.ids)?b.ids:[b.id]).map(i=>text(i,100)).filter(Boolean))].slice(0,200);
   if(!ids.length)fail('Choisissez au moins un prospect.');
   const found=(await Promise.all(ids.map(id=>sql('SELECT id,status,source,next_action_date FROM eywa_crm_prospects WHERE id=?',id).first()))).filter(p=>p&&p.status!==status);
   // « Contacté » et « A répondu » comptent comme des échanges ; les autres changements ne sont que des notes.
   const channel=source=>status!=='contacte'&&status!=='repondu'?'note':source==='telephone'?'call':source==='mail'?(status==='contacte'?'mail_out':'mail_in'):'linkedin';
   const nextFor=p=>status==='contacte'?followUp(now):status==='repondu'||p.status==='contacte'?null:p.next_action_date;
   if(found.length)await env.DB.batch(found.flatMap(p=>[sql('UPDATE eywa_crm_prospects SET status=?,next_action_date=?,updated_at=? WHERE id=?',status,nextFor(p),now,p.id),sql('INSERT INTO eywa_crm_prospect_events(id,prospect_id,kind,at,summary,created_at) VALUES(?,?,?,?,?,?)',randomUUID(),p.id,channel(p.source),now,'Statut : '+statuses[status],now)]));
   return {ok:true,changed:found.length};
  }
  if(action==='prospect-rdv'){
   const p=await sql('SELECT id,status FROM eywa_crm_prospects WHERE id=?',text(b.prospectId,100)).first();if(!p)fail('Choisissez la personne.',404);
   const when=day(b.date),time=text(b.time,5),minutes=Number(b.minutes||60),place=text(b.place,300);
   if(!when||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))fail('Choisissez la date et l’heure.');
   if(![15,30,45,60,90,120].includes(minutes))fail('Durée invalide.');
   const startMs=parisTime(when,time),id='rdv-'+randomUUID();
   await env.DB.batch([sql("INSERT INTO eywa_crm_meetings(id,prospect_id,start_at,minutes,status,created_at,place) VALUES(?,?,?,?,'scheduled',?,?)",id,p.id,startMs,minutes,now,place),
    sql('INSERT INTO eywa_crm_prospect_events(id,prospect_id,kind,at,summary,created_at) VALUES(?,?,?,?,?,?)',id,p.id,'meeting',now,'Rendez-vous fixé le '+when.split('-').reverse().join('/')+' à '+time+(place?' · '+place:''),now),
    sql("UPDATE eywa_crm_prospects SET status=CASE WHEN status IN ('a-inviter','a-contacter','invitation','contacte','repondu') THEN 'rdv' ELSE status END,next_action_date=?,updated_at=? WHERE id=?",when,now,p.id)]);
   return {ok:true,id:p.id,meetingId:id};
  }
  if(action==='prospect-rdv-delete'){
   const m=await sql('SELECT id FROM eywa_crm_meetings WHERE id=?',text(b.id,200)).first();if(!m)fail('Rendez-vous introuvable.',404);
   await env.DB.batch([sql('DELETE FROM eywa_crm_meeting_requests WHERE meeting_id=?',m.id),sql('DELETE FROM eywa_crm_meetings WHERE id=?',m.id),sql('DELETE FROM eywa_crm_prospect_events WHERE id IN (?,?)',m.id,'meet:'+m.id)]);
   return {ok:true};
  }
  if(action==='prospect-meeting'){
   const p=await sql('SELECT id,name,email FROM eywa_crm_prospects WHERE id=?',text(b.prospectId,100)).first();if(!p)fail('Prospect introuvable.',404);
   if(!p.email)fail('Ajoutez l’e-mail de la personne dans sa fiche avant de l’inviter.');
   const when=day(b.date),time=text(b.time,5),minutes=Number(b.minutes);
   if(!when||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))fail('Choisissez la date et l’heure.');
   if(![15,30,45,60,90].includes(minutes))fail('Durée invalide.');
   const startMs=parisTime(when,time);if(startMs<now)fail('Cette heure est déjà passée.');
   return createMeetings(env,deps).schedule(p,startMs,minutes,{now});
  }
  if(action==='prospect-delete'){
   const id=text(b.id,100),p=await sql('SELECT id FROM eywa_crm_prospects WHERE id=?',id).first();if(!p)fail('Prospect introuvable.',404);
   await env.DB.batch([sql('DELETE FROM eywa_crm_meeting_requests WHERE meeting_id IN (SELECT id FROM eywa_crm_meetings WHERE prospect_id=?)',id),sql('DELETE FROM eywa_crm_meetings WHERE prospect_id=?',id),sql('DELETE FROM eywa_crm_prospect_events WHERE prospect_id=?',id),sql('DELETE FROM eywa_crm_prospects WHERE id=?',id)]);
   return {ok:true};
  }
  if(action==='prospect-log-delete'){
   const r=await sql("DELETE FROM eywa_crm_prospect_events WHERE id=? AND id NOT LIKE 'gmail:%' RETURNING prospect_id",text(b.id,100)).first();if(!r)fail('Échange introuvable.',404);return {ok:true,id:r.prospect_id};
  }
  fail('Action inconnue.',404);
 }
 // Retrouve dans la boîte EYWA les e-mails échangés avec chaque prospect (3 fiches par passage, reprise par curseur).
 async function syncMail(fetcher=fetch,now=Date.now()){
  if(env.EYWA_AUTOMATION_ENABLED!=='true'||env.EYWA_GMAIL_ARCHIVE_ENABLED!=='true'||!env.EYWA_MAIL_RELAY_URL)return 0;
  const rows=(await sql("SELECT id,email,mail_scanned_at,mail_page_token,mail_range_end FROM eywa_crm_prospects WHERE email<>'' AND status<>'perdu' AND mail_scanned_at<? ORDER BY mail_scanned_at LIMIT 3",now-30*60000).all()).results;
  let added=0;
  for(const p of rows){
   const end=p.mail_range_end||now;let data;
   try{const r=await fetcher(env.EYWA_MAIL_RELAY_URL,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({secret:env.EYWA_MAIL_RELAY_SECRET,action:'messages',email:p.email,after:Math.max(0,p.mail_scanned_at-120000),before:end,pageToken:p.mail_page_token||''}),redirect:'follow',signal:AbortSignal.timeout(25000)});data=await r.json();if(!r.ok||data.ok!==true)continue;}catch{continue;}
   const statements=[];
   for(const m of data.messages||[]){
    if(!/^[a-fA-F0-9]+$/.test(m.id||'')||!Number.isFinite(m.at)||m.at>end)continue;
    const out=OWNER.test(m.from||''),body=text(m.text,20000);
    statements.push(sql('INSERT INTO eywa_crm_prospect_events(id,prospect_id,kind,at,summary,body,created_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING','gmail:'+m.id+':'+p.id,p.id,out?'mail_out':'mail_in',m.at,text(m.subject||'(Sans objet)',250),body,now));
    if(!out)statements.push(sql("UPDATE eywa_crm_prospects SET next_action_date=CASE WHEN status IN ('a-inviter','a-contacter','invitation','contacte') THEN NULL ELSE next_action_date END,status=CASE WHEN status IN ('a-inviter','a-contacter','invitation','contacte') THEN 'repondu' ELSE status END WHERE id=?",p.id));
    added++;
   }
   statements.push(sql('UPDATE eywa_crm_prospects SET mail_scanned_at=?,mail_page_token=?,mail_range_end=? WHERE id=?',data.nextPageToken?p.mail_scanned_at:end,data.nextPageToken||null,data.nextPageToken?end:null,p.id));
   for(let i=0;i<statements.length;i+=60)await env.DB.batch(statements.slice(i,i+60));
  }
  return added;
 }
 return {list,details,meetings,activity,mutate,syncMail};
}
