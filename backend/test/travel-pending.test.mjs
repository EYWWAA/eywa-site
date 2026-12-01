import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {randomUUID} from 'node:crypto';
import {createRequire as requireFrom} from 'node:module';
import {database,quote,request,context} from './booking.test.mjs';
import {handle} from '../src/worker.mjs';
const pricing=requireFrom(import.meta.url)('../src/lib/pricing.cjs');

/* Règle de Louis (01/12/2026) : si le lieu ou le trajet ne se calcule pas, le
   client doit quand même pouvoir envoyer sa demande de devis. Le paiement, lui,
   reste impossible tant que le trajet n'est pas chiffré. */
const sansLieu=(({lat,lng,...rest})=>rest)(quote);
const reims={...quote,lat:49.25,lng:4.03};
const routePanne=async()=>{throw Error('Routing unavailable');};
function setup(){const DB=database();for(const name of ['0003_transactional_email.sql','0004_automation.sql','0016_quote_expiry.sql'])DB.raw.exec(fs.readFileSync(new URL('../migrations/'+name,import.meta.url),'utf8'));return {DB,EYWA_AUTOMATION_ENABLED:'true',EYWA_MAIL_RELAY_URL:'https://script.google.com/macros/s/fixture/exec',EYWA_MAIL_RELAY_SECRET:'test-only'};}

test('lieu absent ou itinéraire en panne : prix de la prestation exact, déplacement à confirmer, paiement toujours refusé',async()=>{
 for(const [q,fetcher] of [[sansLieu,routePanne],[reims,routePanne]]){
  await assert.rejects(pricing.quote(q,fetcher));
  const c=await pricing.quote(q,fetcher,undefined,{allowPendingTravel:true});
  assert.equal(c.travelPending,true);assert.equal(c.travel.total,0);assert.equal(c.trip,null);
  assert.equal(c.normalCents,30000);
 }
 // Lieu calculable : rien ne change, même quand le secours est autorisé.
 const local=await pricing.quote(quote,routePanne,undefined,{allowPendingTravel:true});
 assert.equal(local.travelPending,false);assert.equal(local.trip.localFree,true);
});

test('envoi du devis sans lieu calculé : le devis part, EYWA sait que le trajet est à chiffrer',async()=>{
 const original=globalThis.fetch;
 for(const q of [sansLieu,reims]){
  const env=setup();
  // Le service d'itinéraire est en panne ; le relais des mails fonctionne.
  globalThis.fetch=async url=>{if(/geopf|osrm/.test(String(url)))throw Error('Routing unavailable');return Response.json({ok:true,id:'fixture-provider'});};
  try{
   const body={requestId:randomUUID(),followupConsent:true,quote:{...q,l:'Reims',t:'Entreprise'},contact:{email:'client@example.com',firstName:'Client',lastName:'Test',phone:'+33612345678'}},ctx=context();
   const res=await handle(request('send-quote','POST',body),env,ctx);await ctx.done();
   assert.equal(res.status,200,JSON.stringify(await res.clone().json()));
   const saved=JSON.parse(env.DB.raw.prepare('SELECT data_json FROM eywa_quotes').get().data_json);
   assert.equal(saved.travelPending,true);assert.equal(saved.normalCents,30000);
   assert.match(saved.lineItems.find(l=>/^Déplacement/.test(l.title)).description,/à confirmer/);
   const admin=env.DB.raw.prepare("SELECT payload_json FROM eywa_email_outbox WHERE recipient<>'client@example.com'").get();
   assert.match(admin.payload_json,/À chiffrer/);
   const client=env.DB.raw.prepare("SELECT payload_json FROM eywa_email_outbox WHERE recipient='client@example.com'").get();
   assert.doesNotMatch(client.payload_json,/À chiffrer/);assert.match(client.payload_json,/à confirmer avec EYWA/);
  }finally{globalThis.fetch=original;env.DB.raw.close();}
 }
});
