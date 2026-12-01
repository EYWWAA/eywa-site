// Stock et achats par événement (mémo « STOCK ET ACHATS »).
// Règle d'or : l'acompte paie les achats de l'événement ; le stock se met à jour aux courses et à l'inventaire de fin.
import {randomUUID} from 'node:crypto';

export const units={g:'g',ml:'ml',piece:'pièce'};
// Règles de service relevées le 01/12/2026 sur le calculateur public de Flashquotes (réglages Goodhart Coffee) :
// 1 boisson par invité, 50 boissons par barista et par heure, réserve de 20 % (événement animé) ou 30 % (calme).
export const stockDefaults={drinksPerBaristaHour:50,busyMarginPercent:20,quietMarginPercent:30,quietRate:40,smallRate:30,minDrinksPerBaristaHour:35,waterMlPerDrink:190,urssafPercent:12.3,treasuryPercent:80};
const fail=(s,status=400)=>{throw Object.assign(Error(s),{status});};
const text=(s,n)=>String(s??'').trim().slice(0,n);
const parse=s=>{try{return JSON.parse(s||'{}');}catch{return {};}};
// Les réservations d'un événement passé restent comptées tant que son inventaire n'est pas fait, au plus 14 jours.
const HOLD_MS=14*86400000;
function num(v,{min=0,max=1e7,int=false,optional=false}={}){
 if(optional&&(v===''||v===null||v===undefined))return null;
 const n=Number(String(v??'').replace(',','.'));
 if(!Number.isFinite(n)||n<min||n>max||(int&&!Number.isInteger(n)))fail('Vérifiez les nombres saisis.');
 return n;
}
const cents=(v,optional=true)=>{const n=num(v,{max:1e6,optional});return n===null?null:Math.round(n*100);};

// Boissons à emporter pour une journée de service.
// rythme = invités ÷ (heures × baristas). Au-dessus de 40 : +20 %. À 40 ou moins : +30 % (les gens reviennent).
// À 30 ou moins : au moins 35 boissons par barista et par heure. Trop d'invités pour l'équipe : capacité +20 % et alerte.
export function service(guests,hours,baristas,s=stockDefaults){
 const g=Math.max(0,Number(guests)||0),h=Math.max(0.5,Number(hours)||1.5),b=Math.max(1,Math.round(Number(baristas)||1));
 const capacity=s.drinksPerBaristaHour*h*b,rate=g/(h*b),over=g>capacity;
 const quiet=!over&&rate<=s.quietRate,marginPercent=quiet?s.quietMarginPercent:s.busyMarginPercent;
 let drinks=Math.ceil((over?capacity:g)*(1+marginPercent/100)-1e-9),minApplied=false;
 if(!over&&rate<=s.smallRate){const min=Math.ceil(s.minDrinksPerBaristaHour*h*b);if(min>drinks){drinks=min;minApplied=true;}}
 const short=over?{addBaristas:Math.ceil(g/(s.drinksPerBaristaHour*h)-1e-9)-b,hours:Math.ceil(g/(s.drinksPerBaristaHour*b)*2-1e-9)/2}:null;
 return {guests:g,hours:h,baristas:b,capacity,rate,quiet,marginPercent,minApplied,drinks,short};
}
// Baristas d'un événement : ceux du devis, sinon le minimum pour tenir 50 boissons par heure (comme sur le devis).
export const baristasFor=(q,s=stockDefaults)=>Number(q.staff)>0?Math.round(Number(q.staff)):Math.max(1,Math.ceil((Number(q.guests)||50)/((Number(q.hours)||1.5)*s.drinksPerBaristaHour)));
// Boissons prévues pour l'événement (réserve comprise), multipliées par le nombre de jours.
export function drinksFor(q,settings,override){
 if(Number.isInteger(override)&&override>=0)return override;
 if(!(Number(q.guests)>0))return 0;
 return service(q.guests,q.hours,baristasFor(q,settings),settings).drinks*Math.max(1,Number(q.days)||1);
}
// Consommation attendue pour ces boissons (la réserve est déjà dans le nombre de boissons).
export const usage=(item,drinks)=>drinks*(item.share_percent/100)*item.dose;
// Besoin à emporter, arrondi à l'unité.
export const needFor=(item,drinks)=>Math.ceil(usage(item,drinks)-1e-9);
export const unitPrice=item=>item.pack_size&&item.pack_price_cents!==null&&item.pack_price_cents!==undefined?item.pack_price_cents/item.pack_size:null;

// Liste d'achats d'un événement : besoin, stock disponible après les événements précédents, à acheter, par fournisseur.
export function shoppingList(items,drinks,reserved,settings){
 const lines=items.map(item=>{
  const need=needFor(item,drinks),held=reserved[item.id]||0,available=Math.max(0,item.stock-held),missing=Math.max(0,need-available);
  const packs=missing&&item.pack_size?Math.ceil(missing/item.pack_size-1e-9):0,buy=item.pack_size?packs*item.pack_size:missing;
  const cost=missing?(item.pack_price_cents===null||item.pack_price_cents===undefined||!item.pack_size?null:packs*item.pack_price_cents):0;
  const up=unitPrice(item),used=up===null?null:Math.round(usage(item,drinks)*up);
  return {id:item.id,name:item.name,unit:item.unit,supplier:item.supplier||'Sans fournisseur',need,stock:item.stock,reserved:held,available,missing,packs,buy,packSize:item.pack_size,costCents:cost,usedCents:used,low:item.stock-held-need<item.threshold};
 });
 const toBuy=lines.filter(l=>l.missing>0),groups={};
 for(const l of toBuy)(groups[l.supplier]??=[]).push(l);
 const known=toBuy.filter(l=>l.costCents!==null);
 return {drinks,lines,groups:Object.entries(groups).map(([supplier,rows])=>({supplier,rows,costCents:rows.reduce((n,r)=>n+(r.costCents||0),0)})),
  costCents:known.reduce((n,l)=>n+l.costCents,0),missingPrices:toBuy.length-known.length,
  usedCents:lines.reduce((n,l)=>n+(l.usedCents||0),0),usedMissingPrices:lines.filter(l=>l.usedCents===null&&l.need>0).length};
}
// Rentabilité : prix client, moins matière consommée, essence et cotisations ; la marge se répartit 80 / 20.
export function profit(totalCents,list,fuelCents,settings){
 if(!Number.isFinite(Number(totalCents))||totalCents<=0)return null;
 const urssaf=Math.round(totalCents*settings.urssafPercent/100),fuel=fuelCents||0,margin=totalCents-list.usedCents-fuel-urssaf;
 const treasury=Math.round(Math.max(0,margin)*settings.treasuryPercent/100);
 return {totalCents,usedCents:list.usedCents,fuelCents:fuel,fuelMissing:fuelCents===null||fuelCents===undefined,urssafCents:urssaf,marginCents:margin,treasuryCents:treasury,growthCents:Math.max(0,margin)-treasury,incomplete:list.usedMissingPrices>0};
}

export function createStock(env){
 const sql=(s,...v)=>env.DB.prepare(s).bind(...v);
 async function settings(){const all=parse((await sql('SELECT data_json FROM eywa_crm_settings WHERE id=1').first())?.data_json);return {...stockDefaults,...(all.stock||{})};}
 async function items(all=false){return (await sql('SELECT * FROM eywa_crm_stock_items'+(all?'':' WHERE active=1')+' ORDER BY position,name').all()).results;}
 // Tous les événements à venir (ou récents sans inventaire), dans l'ordre : chacun réserve son besoin sur le stock.
 async function plan(now=Date.now()){
  const [s,list,rows]=await Promise.all([settings(),items(),sql("SELECT e.id,e.data_json,e.starts_at,s.drinks,s.fuel_cents,s.spent_cents,s.bought_at,s.closed_at FROM eywa_crm_events e LEFT JOIN eywa_crm_event_stock s ON s.event_id=e.id WHERE e.deleted_at IS NULL AND e.status='confirmed' AND s.closed_at IS NULL AND e.ends_at>=? ORDER BY e.starts_at,e.id",now-HOLD_MS).all()]);
  const reserved={},out=[];
  for(const r of rows.results){
   const q=parse(r.data_json),drinks=drinksFor(q,s,r.drinks),shopping=shoppingList(list,drinks,reserved,s);
   for(const l of shopping.lines)reserved[l.id]=(reserved[l.id]||0)+l.need;
   out.push({eventId:r.id,name:q.name,company:q.company,date:q.date,guests:q.guests,hours:q.hours,days:q.days,baristas:baristasFor(q,s),startsAt:r.starts_at,drinksOverride:r.drinks,fuelCents:r.fuel_cents,spentCents:r.spent_cents||0,boughtAt:r.bought_at,shopping});
  }
  return {settings:s,items:list,events:out};
 }
 async function overview(now=Date.now()){const p=await plan(now);return {settings:p.settings,items:await items(true),events:p.events.map(e=>({eventId:e.eventId,name:e.name,company:e.company,date:e.date,guests:e.guests,hours:e.hours,days:e.days,baristas:e.baristas,drinksOverride:e.drinksOverride,drinks:e.shopping.drinks,toBuy:e.shopping.lines.filter(l=>l.missing>0).length,costCents:e.shopping.costCents,missingPrices:e.shopping.missingPrices,boughtAt:e.boughtAt}))};}
 async function details(eventId,now=Date.now()){
  const e=await sql('SELECT id,data_json,status FROM eywa_crm_events WHERE id=? AND deleted_at IS NULL',eventId).first();if(!e)return null;
  const p=await plan(now),row=await sql('SELECT * FROM eywa_crm_event_stock WHERE event_id=?',eventId).first(),found=p.events.find(x=>x.eventId===eventId);
  const q=parse(e.data_json);
  const svc=Number(q.guests)>0?service(q.guests,q.hours,baristasFor(q,p.settings),p.settings):null;
  if(found)return {open:true,service:svc,settings:p.settings,items:p.items,drinks:found.shopping.drinks,drinksOverride:row?.drinks??null,fuelCents:row?.fuel_cents??null,spentCents:row?.spent_cents||0,boughtAt:row?.bought_at||null,shopping:found.shopping,profit:profit(q.totalCents,found.shopping,row?.fuel_cents,p.settings)};
  // Événement clos (inventaire fait), annulé ou trop ancien : on montre ce qui a été noté, sans liste d'achats.
  const drinks=drinksFor(q,p.settings,row?.drinks??null),shopping=shoppingList(p.items,drinks,{},p.settings);
  return {open:false,service:svc,closedAt:row?.closed_at||null,status:e.status,settings:p.settings,items:p.items,drinks,drinksOverride:row?.drinks??null,fuelCents:row?.fuel_cents??null,spentCents:row?.spent_cents||0,boughtAt:row?.bought_at||null,counts:parse(row?.counts_json),profit:profit(q.totalCents,shopping,row?.fuel_cents,p.settings)};
 }
 async function eventRow(id){const e=await sql('SELECT id,status FROM eywa_crm_events WHERE id=? AND deleted_at IS NULL',text(id,200)).first();if(!e)fail('Événement introuvable.',404);await sql('INSERT INTO eywa_crm_event_stock(event_id) VALUES(?) ON CONFLICT(event_id) DO NOTHING',e.id).run();return {...e,stock:await sql('SELECT * FROM eywa_crm_event_stock WHERE event_id=?',e.id).first()};}
 async function mutate(action,b,now=Date.now()){
  if(action==='stock-item'){
   const name=text(b.name,120);if(!name)fail('Donnez un nom à l’article.');if(!(b.unit in units))fail('Unité invalide.');
   const row=[name,b.unit,num(b.stock),num(b.dose,{max:100000}),num(b.sharePercent,{max:100}),num(b.packSize,{min:0.001,optional:true}),cents(b.packPrice),text(b.supplier,120),num(b.threshold),text(b.notes,2000),b.active===false?0:1,now];
   if(b.id){const r=await sql('UPDATE eywa_crm_stock_items SET name=?,unit=?,stock=?,dose=?,share_percent=?,pack_size=?,pack_price_cents=?,supplier=?,threshold=?,notes=?,active=?,updated_at=? WHERE id=? RETURNING id',...row,text(b.id,100)).first();if(!r)fail('Article introuvable.',404);return {ok:true,id:r.id};}
   const id=randomUUID(),pos=(await sql('SELECT COALESCE(MAX(position),0)+1 AS p FROM eywa_crm_stock_items').first()).p;
   await sql('INSERT INTO eywa_crm_stock_items(name,unit,stock,dose,share_percent,pack_size,pack_price_cents,supplier,threshold,notes,active,updated_at,id,position) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)',...row,id,pos).run();
   return {ok:true,id};
  }
  if(action==='stock-settings'){
   const all=parse((await sql('SELECT data_json FROM eywa_crm_settings WHERE id=1').first())?.data_json);
   all.stock={drinksPerBaristaHour:num(b.drinksPerBaristaHour,{min:5,max:300}),busyMarginPercent:num(b.busyMarginPercent,{max:100}),quietMarginPercent:num(b.quietMarginPercent,{max:100}),quietRate:num(b.quietRate,{max:300}),smallRate:num(b.smallRate,{max:300}),minDrinksPerBaristaHour:num(b.minDrinksPerBaristaHour,{max:300}),waterMlPerDrink:num(b.waterMlPerDrink,{max:5000}),urssafPercent:num(b.urssafPercent,{max:60}),treasuryPercent:num(b.treasuryPercent,{max:100})};
   await sql('INSERT INTO eywa_crm_settings(id,data_json) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET data_json=excluded.data_json',JSON.stringify(all)).run();
   return {ok:true};
  }
  if(action==='stock-event'){
   const e=await eventRow(b.eventId);
   await sql('UPDATE eywa_crm_event_stock SET drinks=?,fuel_cents=?,updated_at=? WHERE event_id=?',num(b.drinks,{max:100000,int:true,optional:true}),cents(b.fuel),now,e.id).run();
   return {ok:true,id:e.id};
  }
  // Courses faites : ce qui manquait entre dans le stock, et le montant payé est noté sur l'événement.
  if(action==='stock-bought'){
   const e=await eventRow(b.eventId);if(e.stock.closed_at)fail('L’inventaire de cet événement est déjà fait.');if(e.stock.bought_at)fail('Les courses de cet événement sont déjà notées.');
   const spent=cents(b.spent,false),d=await details(e.id,now);if(!d?.open)fail('Cet événement n’a plus de liste d’achats.');
   const bought=Object.fromEntries(d.shopping.lines.filter(l=>l.missing>0).map(l=>[l.id,l.buy]));
   await env.DB.batch([...Object.entries(bought).map(([id,qty])=>sql('UPDATE eywa_crm_stock_items SET stock=stock+?,updated_at=? WHERE id=?',qty,now,id)),
    sql('UPDATE eywa_crm_event_stock SET spent_cents=?,bought_json=?,bought_at=?,updated_at=? WHERE event_id=?',spent,JSON.stringify(bought),now,now,e.id)]);
   return {ok:true,id:e.id};
  }
  // Inventaire de fin : on recompte, le stock prend les valeurs comptées et l'événement ne réserve plus rien.
  if(action==='stock-count'){
   const e=await eventRow(b.eventId);if(e.stock.closed_at)fail('L’inventaire de cet événement est déjà fait.');
   const list=await items(),counts={};
   for(const it of list){const v=b.counts?.[it.id];if(v===''||v===undefined||v===null)continue;counts[it.id]=num(v);}
   if(!Object.keys(counts).length)fail('Recomptez au moins un article.');
   await env.DB.batch([...Object.entries(counts).map(([id,qty])=>sql('UPDATE eywa_crm_stock_items SET stock=?,updated_at=? WHERE id=?',qty,now,id)),
    sql('UPDATE eywa_crm_event_stock SET counts_json=?,closed_at=?,updated_at=? WHERE event_id=?',JSON.stringify(counts),now,now,e.id)]);
   return {ok:true,id:e.id};
  }
  fail('Action inconnue.',404);
 }
 return {settings,items,plan,overview,details,mutate};
}
