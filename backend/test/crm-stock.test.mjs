import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {database} from './booking.test.mjs';
import {createCRM} from '../src/lib/crm.mjs';
import {createStock,drinksFor,needFor,service,baristasFor,shoppingList,profit,stockDefaults} from '../src/lib/crm-stock.mjs';
function setup(){const DB=database();for(const f of ['0003_transactional_email.sql','0004_automation.sql','0016_quote_expiry.sql','0006_balance_invoices.sql'])DB.raw.exec(fs.readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));return {DB};}
const s=stockDefaults,sample={name:'Client fictif',email:'fixture@example.invalid',time:'10:00',days:1,eventType:'Événement d’entreprise'};
const item=(o)=>({id:'x',name:'X',unit:'piece',stock:0,dose:1,share_percent:100,pack_size:50,pack_price_cents:500,supplier:'Metro',threshold:0,...o});

test('stock: le calcul de service retombe sur les chiffres du calculateur Flashquotes',()=>{
 // [invités, heures, baristas, boissons] relevés sur flashquotes.com/tools/coffee-catering-calculator le 01/12/2026.
 for(const [g,h,b,d] of [[25,2,1,70],[50,2,1,70],[75,2,1,98],[100,2,1,120],[100,3,1,130],[150,2,2,195],[150,3,1,180],[200,2,2,240],[200,5,1,260],[300,3,2,360],[80,2,1,104],[82,2,1,99],[160,4,1,208],[164,4,1,197],[300,2,1,120],[100,1,1,60],[500,2,2,240],[20,1,1,35],[300,8,1,390]])
  assert.equal(service(g,h,b,s).drinks,d,g+' invités, '+h+' h, '+b+' barista(s)');
 assert.deepEqual(service(300,2,1,s).short,{addBaristas:2,hours:6});
 assert.deepEqual(service(120,2,1,s).short,{addBaristas:1,hours:2.5});
 assert.equal(service(100,2,1,s).short,null);
 assert.equal(service(50,2,1,s).minApplied,true);
});
test('stock: boissons prévues d’un événement, baristas du devis sinon le minimum, et par jour',()=>{
 assert.equal(baristasFor({guests:200,hours:3},s),2);
 assert.equal(baristasFor({guests:200,hours:3,staff:3},s),3);
 assert.equal(drinksFor({guests:100,hours:3},s),130);
 assert.equal(drinksFor({guests:100,hours:2,days:2},s),240);
 assert.equal(drinksFor({guests:100,hours:3},s,120),120);
 assert.equal(drinksFor({},s),0);
 assert.equal(needFor(item({}),130),130);
 assert.equal(needFor(item({dose:18,share_percent:100}),120),2160);
});
test('stock: on achète par conditionnement entier ce qui manque, groupé par fournisseur, sans inventer de prix',()=>{
 const list=shoppingList([item({id:'cups',stock:500}),item({id:'milk',unit:'ml',dose:150,share_percent:70,pack_size:1000,pack_price_cents:null,supplier:'Metro'}),item({id:'coffee',unit:'g',dose:18,share_percent:90,pack_size:1000,pack_price_cents:2000,supplier:'Cafés Océ'})],150,{cups:400},s);
 const by=Object.fromEntries(list.lines.map(l=>[l.id,l]));
 assert.equal(by.cups.available,100);assert.equal(by.cups.missing,50);assert.equal(by.cups.packs,1);assert.equal(by.cups.buy,50);assert.equal(by.cups.costCents,500);
 assert.equal(by.milk.need,15750);assert.equal(by.milk.packs,16);assert.equal(by.milk.costCents,null);
 assert.equal(list.missingPrices,1);assert.equal(list.costCents,500+3*2000);
 assert.deepEqual(list.groups.map(g=>g.supplier).sort(),['Cafés Océ','Metro']);
});
test('stock: rentabilité, cotisations puis 80 % trésorerie et 20 % croissance',()=>{
 const p=profit(55000,{usedCents:5000,usedMissingPrices:0},2000,s);
 assert.equal(p.urssafCents,6765);assert.equal(p.marginCents,55000-5000-2000-6765);assert.equal(p.treasuryCents,Math.round(p.marginCents*0.8));assert.equal(p.treasuryCents+p.growthCents,p.marginCents);
 assert.equal(profit(0,{usedCents:0},null,s),null);
});
test('stock: le premier événement réserve son besoin, les courses et l’inventaire mettent le stock à jour',async()=>{
 const env=setup(),crm=createCRM(env),stock=createStock(env);try{
  const items=await stock.items();assert.equal(items.find(i=>i.id==='gobelets').stock,500);assert.equal(items.find(i=>i.id==='cafe-grains').pack_price_cents,null);
  const a=(await crm.mutate('manual-event',{...sample,date:'2027-06-10',guests:100,hours:3})).id,b=(await crm.mutate('manual-event',{...sample,date:'2027-06-20',guests:200,hours:3})).id,now=Date.parse('2027-06-01T10:00:00Z');
  let da=await stock.details(a,now),db=await stock.details(b,now);
  const cups=(d)=>d.shopping.lines.find(l=>l.id==='gobelets');
  assert.equal(da.drinks,130);assert.equal(da.service.baristas,1);assert.equal(cups(da).need,130);assert.equal(cups(da).missing,0);
  assert.equal(db.drinks,260);assert.equal(cups(db).reserved,130);assert.equal(cups(db).available,370);assert.equal(cups(db).need,260);assert.equal(cups(db).missing,0);
  await stock.mutate('stock-event',{eventId:b,drinks:'400',fuel:'12,50'},now);db=await stock.details(b,now);assert.equal(db.drinks,400);assert.equal(cups(db).missing,30);assert.equal(cups(db).buy,50);assert.equal(db.fuelCents,1250);
  await stock.mutate('stock-bought',{eventId:b,spent:'84,90'},now);
  assert.equal((await stock.items()).find(i=>i.id==='gobelets').stock,550);
  await assert.rejects(stock.mutate('stock-bought',{eventId:b,spent:'1'},now),/déjà notées/);
  db=await stock.details(b,now);assert.equal(cups(db).missing,0);assert.equal(db.spentCents,8490);
  await stock.mutate('stock-count',{eventId:a,counts:{gobelets:'340',couvercles:''}},now);
  const after=await stock.items();assert.equal(after.find(i=>i.id==='gobelets').stock,340);assert.equal(after.find(i=>i.id==='couvercles').stock,550);
  da=await stock.details(a,now);assert.equal(da.open,false);assert.deepEqual(da.counts,{gobelets:340});
  db=await stock.details(b,now);assert.equal(cups(db).reserved,0);
  await assert.rejects(stock.mutate('stock-count',{eventId:a,counts:{gobelets:'1'}},now),/déjà fait/);
  const o=await stock.overview(now);assert.deepEqual(o.events.map(e=>e.eventId),[b]);
 }finally{env.DB.raw.close();}
});
test('stock: fiches article et réglages validés',async()=>{
 const env=setup(),stock=createStock(env);try{
  const {id}=await stock.mutate('stock-item',{name:'Sirop pain d’épices',unit:'ml',stock:'700',dose:'15',sharePercent:'5',packSize:'700',packPrice:'8,49',supplier:'Metro',threshold:'200'});
  const it=(await stock.items()).find(i=>i.id===id);assert.equal(it.pack_price_cents,849);assert.equal(it.share_percent,5);
  await assert.rejects(stock.mutate('stock-item',{name:'X',unit:'kg',stock:1,dose:1,sharePercent:1,threshold:0}),/Unité/);
  await assert.rejects(stock.mutate('stock-item',{name:'X',unit:'g',stock:-1,dose:1,sharePercent:1,threshold:0}),/nombres/);
  await stock.mutate('stock-settings',{drinksPerBaristaHour:'45',busyMarginPercent:'20',quietMarginPercent:'30',quietRate:'40',smallRate:'30',minDrinksPerBaristaHour:'35',waterMlPerDrink:'190',urssafPercent:'12,3',treasuryPercent:'80'});
  assert.equal((await stock.settings()).drinksPerBaristaHour,45);
  await assert.rejects(stock.mutate('stock-settings',{drinksPerBaristaHour:'0',busyMarginPercent:'20',quietMarginPercent:'30',quietRate:'40',smallRate:'30',minDrinksPerBaristaHour:'35',waterMlPerDrink:'190',urssafPercent:'12',treasuryPercent:'80'}),/nombres/);
 }finally{env.DB.raw.close();}
});
