const assert=require('node:assert/strict');
const test=require('node:test');
const pricing=require('../travel-pricing.js');
const route=require('../travel-route.js');
const fs=require('node:fs'),vm=require('node:vm');
test('le trajet aller-retour est facturé 0,15 €/km, sans part horaire, arrondi au centime',()=>{
 // 200 km aller-retour (100 km aller) : 200 x 0,15 = 30 €, les 180 minutes ne comptent pas.
 assert.equal(pricing.calculate(200,180).total,30);
 assert.equal(pricing.calculate(0,0).total,0);
 assert.throws(()=>pricing.calculate(-1,0));assert.throws(()=>pricing.calculate(1,NaN));
});
test('route uses both directions and lodging strictly above four hours outbound',async()=>{
 for(const outbound of [239,240,241]){
  const calls=[];const trip=await route.roundTrip([4.74,49.77],[4.03,49.25],async url=>{
   calls.push(new URL(url));return {ok:true,json:async()=>({distance:calls.length===1?300:310,duration:calls.length===1?outbound:260,distanceUnit:'kilometer',timeUnit:'minute'})};
  });
  assert.equal(trip.roundTripKm,610);assert.equal(trip.roundTripMinutes,outbound+260);
  assert.equal(trip.lodgingRequired,outbound>240);
  assert.equal(calls[0].searchParams.get('start'),calls[1].searchParams.get('end'));
 }
});
test('API failure or wrong units never become free travel',async()=>{
 await assert.rejects(route.roundTrip([4,49],[3,48],async()=>({ok:false})));
 await assert.rejects(route.roundTrip([4,49],[3,48],async()=>({ok:true,json:async()=>({distance:10,duration:20,distanceUnit:'meter',timeUnit:'second'})})));
});
test('devis sur plusieurs jours : trajet et personnalisations comptés une seule fois, centimes conservés',()=>{
 const html=fs.readFileSync('devis-instantane.html','utf8');
 const fn=html.match(/function calcNormalPrice\(\) \{[\s\S]*?\n  \}/)[0];
 const ctx={A:{guests:50,hrs:1.5,days:3},window:{eywaTravel:{total:92.57}},persoTotal:()=>100,supplementUrgence:()=>0};
 vm.createContext(ctx);vm.runInContext(fn+';result=calcNormalPrice()',ctx);
 // Base 300 € x 3 jours + 100 € de personnalisation (une seule fois par événement) + 92,57 € de trajet.
 assert.equal(ctx.result,1092.57);
 // Le supplément d'impression des gobelets est dû une seule fois, pas par jour.
 const rush={A:{guests:50,hrs:1.5,days:3},window:{eywaTravel:{total:92.57}},persoTotal:()=>100,supplementUrgence:()=>50};
 vm.createContext(rush);vm.runInContext(fn+';result=calcNormalPrice()',rush);
 assert.equal(rush.result,1142.57);
});

test('20 km gratuits ; au-delà, trajet complet, y compris les 20 premiers km',()=>{assert.equal(pricing.calculate(40,60,20).total,0);assert.equal(pricing.calculate(50,60,25).total,7.5);assert.equal(pricing.calculate(45,60,25).total,6.75);assert.equal(pricing.calculate(41,60,20.01).total,6.15);assert.throws(()=>pricing.calculate(50,60,NaN));});

test('Place de la Gare à Charleville : lieu conservé, gratuit sans aucune requête routière',async()=>{
 let calls=0;const destination=[4.72503,49.76786];
 const trip=await route.eventTrip([4.740663,49.778496],destination,'FR',async()=>{calls++;throw Error('Routing unavailable')});
 assert.equal(calls,0);assert.equal(trip.localFree,true);
 assert(trip.localDistanceKm>1&&trip.localDistanceKm<2);
 assert.equal(pricing.calculate(trip.roundTripKm,trip.roundTripMinutes,trip.outwardKm).total,0);
 assert.deepEqual(destination,[4.72503,49.76786]);
});
test('rayon gratuit de 20 km inclus ; juste au-delà, calcul complet et erreur sans gratuité de repli',async()=>{
 const origin=[4.740663,49.778496],point=km=>[origin[0],origin[1]+km/6371.0088*180/Math.PI];
 let calls=0;const fetcher=async()=>{calls++;return {ok:true,json:async()=>({distance:25,duration:30,distanceUnit:'kilometer',timeUnit:'minute'})}};
 assert.equal((await route.eventTrip(origin,point(20),'FR',fetcher)).localFree,true);assert.equal(calls,0);
 const outside=await route.eventTrip(origin,point(20.001),'FR',fetcher);assert.equal(calls,2);
 assert.equal(pricing.calculate(outside.roundTripKm,outside.roundTripMinutes,outside.outwardKm).total,7.5);
 await assert.rejects(route.eventTrip(origin,point(25),'FR',async()=>{throw Error('Routing unavailable')}));
 await assert.rejects(route.eventTrip(origin,[NaN,49.77],'FR',fetcher));
});

/* Formulaire du lieu (Louis, 01/12/2026) : on cherche d'abord vraiment le lieu ;
   « lieu à confirmer » seulement si la recherche bloque, est trop lente ou ne
   trouve toujours rien après deux essais. */
function formulaireLieu({search,eventTrip,inside=true}){
 const el=()=>{const e={value:'',textContent:'',disabled:false,children:[],classList:{toggle(){}},listeners:{},
  replaceChildren(){e.children=[];},append(...c){e.children.push(...c);},addEventListener(t,f){e.listeners[t]=f;}};return e;};
 const nodes={'lieu-input':el(),'travel-status':el(),'travel-results':el(),btn2:el()};
 const steps=[];let timers=[];
 const window={EywaTravelPlaces:{search},EywaServiceArea:{contains:()=>inside},EYWA_TRAVEL_ORIGIN:[4.74,49.77],
  EywaTravelRoute:{eventTrip},EywaTravelPricing:pricing,go:(a,b)=>steps.push(b)};
 Object.assign(window,{document:{getElementById:id=>nodes[id],createElement:()=>el()},AbortController,
  setTimeout:(f,ms)=>{timers.push(f);return timers.length;},clearTimeout(){}});window.window=window;
 vm.createContext(window);vm.runInContext(fs.readFileSync('travel-form.js','utf8'),window);
 return {nodes,steps,window,timers:()=>timers,expire:()=>{const t=timers;timers=[];t.forEach(f=>f());},type(v){nodes['lieu-input'].value=v;window.checkS2();}};
}
const lieu=(label,coords=[4.03,49.25])=>({geometry:{type:'Point',coordinates:coords},properties:{label,type:'municipality',countrycode:'FR'}});
const tick=()=>new Promise(r=>setImmediate(r));
test('lieu : le bouton Continuer lance la recherche au lieu de passer sans chercher',async()=>{
 const queries=[];const f=formulaireLieu({search:async q=>{queries.push(q);return [lieu('Reims 51100')];},eventTrip:async()=>({roundTripKm:300,roundTripMinutes:200,outwardKm:150,outwardMinutes:100,lodgingRequired:false,localFree:false})});
 f.type('Reimss');assert.equal(f.window.eywaTravel,null);
 f.window.continuerLieu();await tick();await tick();
 assert.deepEqual(queries,['Reimss']);assert.equal(f.steps.length,0);
 assert.equal(f.nodes['lieu-input'].value,'Reims 51100');assert.equal(f.window.eywaTravel.total,45);assert.equal(f.window.eywaTravel.pending,undefined);
 f.window.continuerLieu();assert.deepEqual(f.steps,['s3']);
});
test('lieu introuvable : on redemande une fois, puis on laisse passer en lieu à confirmer',async()=>{
 const f=formulaireLieu({search:async()=>[],eventTrip:async()=>{throw Error('x')}});
 f.type('zzzz');f.window.continuerLieu();await tick();
 assert.equal(f.window.eywaTravel,null);assert.match(f.nodes['travel-status'].textContent,/Vérifiez l’orthographe/);
 f.window.continuerLieu();await tick();
 assert.equal(f.window.eywaTravel.pending,true);f.window.continuerLieu();assert.deepEqual(f.steps,['s3']);
});
test('recherche ou trajet en panne ou trop lents : on laisse passer en lieu à confirmer',async()=>{
 const panne=formulaireLieu({search:async()=>{throw Error('down')},eventTrip:async()=>{throw Error('x')}});
 panne.type('Reims');panne.window.continuerLieu();await tick();assert.equal(panne.window.eywaTravel.pending,true);
 const trajet=formulaireLieu({search:async()=>[lieu('Reims')],eventTrip:async()=>{throw Error('Routing unavailable')}});
 trajet.type('Reims');trajet.window.continuerLieu();await tick();await tick();assert.equal(trajet.window.eywaTravel.pending,true);
 const lent=formulaireLieu({search:()=>new Promise(()=>{}),eventTrip:async()=>{throw Error('x')}});
 lent.type('Reims');lent.window.continuerLieu();await tick();assert.equal(lent.window.eywaTravel,null);
 lent.expire();assert.equal(lent.window.eywaTravel.pending,true);lent.window.continuerLieu();assert.deepEqual(lent.steps,['s3']);
});
test('lieu mal tapé : la ville française de notre zone passe avant une rue étrangère au nom proche',async()=>{
 const rue={geometry:{type:'Point',coordinates:[4.49,52.06]},properties:{label:'Reimsstraat, Zoetermeer, Pays-Bas',type:'place',kind:'street',countrycode:'NL'}};
 const ville={geometry:{type:'Point',coordinates:[4.03,49.25]},properties:{label:'Reims, 51100, France',type:'place',kind:'city',countrycode:'FR'}};
 const f=formulaireLieu({search:async()=>[rue,ville],eventTrip:async()=>({roundTripKm:300,roundTripMinutes:200,outwardKm:150,outwardMinutes:100,lodgingRequired:false,localFree:false})});
 f.type('Reimss');f.window.continuerLieu();await tick();await tick();
 assert.equal(f.nodes['lieu-input'].value,'Reims, 51100, France');
});
test('le délai d’une ancienne recherche ne fait pas passer une nouvelle recherche en lieu à confirmer',async()=>{
 let n=0;const f=formulaireLieu({search:()=>++n===1?Promise.resolve([lieu('Sedan')]):new Promise(()=>{}),eventTrip:async()=>({roundTripKm:20,roundTripMinutes:20,outwardKm:10,outwardMinutes:10,lodgingRequired:false,localFree:true})});
 f.type('Sedan');f.window.continuerLieu();await tick();await tick();assert.equal(f.window.eywaTravel.pending,undefined);
 const anciens=f.timers().slice();
 f.type('Reims');f.window.continuerLieu();await tick();
 anciens.forEach(t=>t());assert.equal(f.window.eywaTravel,null);
 f.expire();assert.equal(f.window.eywaTravel.pending,true);
});
test('mot sans sens : un résultat étranger hors zone compte comme introuvable',async()=>{
 const loin={geometry:{type:'Point',coordinates:[-100,31]},properties:{label:'XQZ Lake, États-Unis',type:'place',kind:'water',countrycode:'US'}};
 const f=formulaireLieu({search:async()=>[loin],eventTrip:async()=>{throw Error('x')},inside:false});
 f.type('xqzwvk');f.window.continuerLieu();await tick();
 assert.equal(f.nodes['lieu-input'].value,'xqzwvk');assert.match(f.nodes['travel-status'].textContent,/Vérifiez/);
 f.window.continuerLieu();await tick();assert.equal(f.window.eywaTravel.pending,true);
});
