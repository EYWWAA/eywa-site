/* Devis détaillé : données du formulaire, options et lien de réservation. */
(function () {
  'use strict';
  const p = new URLSearchParams(location.search || location.hash.replace(/^#/, '?'));
  const pdfLink=document.getElementById('quote-pdf-link');
  if(pdfLink&&/^[a-f0-9-]{36}$/.test(p.get('qid')||'')){pdfLink.href='https://eywa-booking.eywa-booking-cloudflare.workers.dev/quote-pdf?id='+encodeURIComponent(p.get('qid'));pdfLink.hidden=false;}

  const money = n => new Intl.NumberFormat('fr-FR', {style:'currency',currency:'EUR'}).format(n);
  const number = (key, fallback, max) => { const n = Number(p.get(key)); return Number.isFinite(n) && n > 0 ? Math.min(n, max) : fallback; };
  const guests = Math.round(number('g',50,2000)), hours = number('h',1.5,24), days = Math.round(number('dy',1,365));
  const staff = Math.max(1,Math.ceil(guests/(hours*50)));
  const options = [
    {id:'bar',name:'Habillage du bar',price:200,description:'Signalétique personnalisée et habillage du coffee bar avec votre logo, vos couleurs ou le visuel de votre campagne. Un élément visuel fort qui harmonise votre événement et rend votre marque immédiatement reconnaissable. Nous validons ensemble les fichiers graphiques et le rendu avant production.'},
    {id:'cups',name:'Gobelets sur mesure',price:200,description:'Votre logo, votre slogan ou un QR code sur les gobelets : nous nous chargeons de la personnalisation. Le type de gobelet, la finition, le design et la quantité sont définis avec vous. Transmettez votre fichier graphique au format vectoriel ou PDF haute définition. Les gobelets sont généralement commandés trois semaines avant l’événement. Après validation du visuel et lancement de la commande non annulable, le prix de cette option reste dû en cas d’annulation ; les gobelets restent à votre disposition. Les délais de production et tout ajustement de prix sont confirmés avant fabrication.'},
    {id:'stickers',name:'Gobelets avec stickers',price:100,description:'Des gobelets habillés d’un sticker personnalisé pour votre mariage ou votre événement privé. Le visuel est validé ensemble avant la préparation.'},
    {id:'logo',name:'Logo sur les boissons',price:150,description:'Transformez vos boissons en support de communication avec votre logo, un message ou un motif personnalisé sur la mousse. Une attention qui prolonge votre identité jusque dans la tasse et invite vos invités à partager leur expérience. Le visuel et les boissons compatibles sont validés avec vous avant l’événement.'}
  ].filter(o=>EywaPersonalizations.available(p.get('t'),o.name));
  let selected = [];
  try { selected = JSON.parse(p.get('options') || '[]'); } catch (_) {}
  if (!Array.isArray(selected)) selected = [];
  options.forEach(o => o.selected = selected.includes(o.name));
  const service = (30000 + Math.max(0,guests-50)*231 + Math.round(Math.max(0,hours-1.5)*6923) + (staff-1)*15000)*days/100;
  function joursAvantEvenement(iso) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || '')) return null;
    var parsed=new Date(iso+'T12:00:00Z');if(isNaN(parsed)||parsed.toISOString().slice(0,10)!==iso)return null;
    var parts=new Intl.DateTimeFormat('en',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
    var part=function(type){return parts.find(function(p){return p.type===type;}).value;};
    var today=part('year')+'-'+part('month')+'-'+part('day');
    return Math.round((Date.parse(iso+'T12:00:00Z')-Date.parse(today+'T12:00:00Z'))/86400000);
  }
  function rushCups() {
    var j=joursAvantEvenement(p.get('d'));
    return options.some(o=>o.id==='cups'&&o.selected) && j!==null && j>=0 && j<14 ? 50 : 0;
  }
  const km=Number(p.get('tk')), minutes=Number(p.get('tm'));
  const hasTravel=p.has('tk')&&p.has('tm')&&Number.isFinite(km)&&Number.isFinite(minutes)&&km>=0&&minutes>=0&&km<20000&&minutes<30000;
  const lodging=hasTravel&&Number(p.get('to'))>240;
  /* Lieu non calculé au moment du devis : le devis existe, mais le paiement en
     ligne exige un trajet chiffré. On finalise avec EYWA (Louis, 01/12/2026). */
  const travelPending=!p.get('lat')||!p.get('lng');
  const finalizeWithEywa=lodging||travelPending;
  const travel=hasTravel?EywaTravelPricing.calculate(km,minutes,p.has('tw')?Number(p.get('tw')):undefined).total:0;

  const text = (id,value) => document.getElementById(id).textContent=value;
  text('card-title',p.get('p') ? 'Organisons votre événement, '+p.get('p')+'.' : 'Organisons votre événement.');
  text('meta-lieu',p.get('l') || 'Lieu à préciser');
  let date = 'Date à préciser';
  if (/^\d{4}-\d{2}-\d{2}$/.test(p.get('d')||'')) { const d=new Date(p.get('d')+'T12:00:00'); if(!isNaN(d))date=d.toLocaleDateString('fr-FR',{weekday:'long',day:'numeric',month:'long',year:'numeric'}); }
  const duration = Math.floor(hours)+' h'+(hours%1 ? ' '+String(Math.round(hours%1*60)).padStart(2,'0') : '');
  text('meta-dt',date+(p.get('ti') ? ' · '+p.get('ti') : '')+' · '+duration+' de service');
  text('inc-guests','Service jusqu’à '+guests+' invités');
  text('inc-hrs',duration+' de service'+(days>1?' par jour · '+days+' jours':''));
  text('inc-staff',staff+' barista'+(staff>1?'s':'')+' professionnel'+(staff>1?'s':'')+' EYWA');
  const list=document.querySelector('.incl');
  const more=document.createElement('div');more.className='included-more';
  const moreList=document.createElement('ul');moreList.className='incl';moreList.id='included-more-list';moreList.hidden=true;
  Array.from(list.children).slice(3).forEach(li=>moreList.append(li));
  const moreToggle=document.createElement('button');moreToggle.type='button';moreToggle.className='included-more-toggle';
  moreToggle.textContent='Voir tout ce qui est inclus';moreToggle.setAttribute('aria-expanded','false');moreToggle.setAttribute('aria-controls',moreList.id);
  moreToggle.addEventListener('click',()=>{
    const expanded=moreToggle.getAttribute('aria-expanded')!=='true';
    moreList.hidden=!expanded;moreToggle.setAttribute('aria-expanded',String(expanded));
    moreToggle.textContent=expanded?'Voir moins':'Voir tout ce qui est inclus';
  });
  more.append(moreList,moreToggle);list.after(more);
  let disclosureId=0;
  const makeDescription=(description,title)=>{
    const wrapper=document.createElement('div');wrapper.className='quote-description';
    const copy=document.createElement('span');copy.className='quote-description-copy';copy.id='quote-description-'+(++disclosureId);copy.textContent=description;
    const button=document.createElement('button');button.type='button';button.className='quote-description-toggle';button.setAttribute('aria-expanded','false');button.setAttribute('aria-controls',copy.id);
    const hint=document.createElement('span');hint.className='quote-description-hint';hint.textContent='Voir le détail';
    button.append(copy,hint);
    button.addEventListener('click',()=>{const expanded=button.getAttribute('aria-expanded')!=='true';button.setAttribute('aria-expanded',String(expanded));wrapper.classList.toggle('expanded',expanded);hint.textContent=expanded?'Réduire':'Voir le détail';});
    wrapper.append(button);return wrapper;
  };
  let serviceTime='Horaire à préciser';
  if (/^([01]\d|2[0-3]):[0-5]\d$/.test(p.get('ti')||'')) {
    const [hh,mm]=p.get('ti').split(':').map(Number), end=hh*60+mm+Math.round(hours*60);
    const clock=n=>Math.floor((n%1440)/60)+'h'+String(n%60).padStart(2,'0');
    serviceTime=clock(hh*60+mm)+' – '+clock(end)+(end>=1440?' (le lendemain)':'');
  }
  const makeLine=(title,amount,description,schedule,protectedAmount)=>{
    const row=document.createElement('article');row.className='quote-line';
    const head=document.createElement('div');head.className='quote-line-head';const h=document.createElement('h3');h.textContent=title;const value=document.createElement('strong');value.innerHTML=window.EywaLaunchOffer&&typeof amount==='number'?EywaLaunchOffer.priceHTML(amount,protectedAmount):String(amount);head.append(h,value);row.append(head);
    if(schedule){const time=document.createElement('p');time.className='quote-line-time';time.textContent=schedule;row.append(time);}
    row.append(makeDescription(description,title));return row;
  };
  function render(){
    const lines=document.getElementById('line-items');lines.replaceChildren();
    /* Un prix pour la prestation (trajet fondu dedans, jamais mentionné : Louis, 26/11/2026), puis un prix par option (Louis, 20/11/2026). Jamais de détail par invité ou par heure. */
    const priced=(title,amount,note)=>{const row=document.createElement('article');row.className='quote-line';const head=document.createElement('div');head.className='quote-line-head';const h=document.createElement('h3');h.textContent=title;const value=document.createElement('strong');value.textContent=money(amount);head.append(h,value);row.append(head);if(note){const copy=document.createElement('p');copy.textContent=note;row.append(copy);}lines.append(row);};
    priced('Prestation de coffee catering EYWA',Math.round((service+travel)*100)/100,duration+' de service pour jusqu’à '+guests+' invités'+(days>1?' par jour · '+days+' jours':'')+'.');
    options.filter(o=>o.selected).forEach(o=>priced(o.name,o.price,days>1?'Une seule fois pour les '+days+' jours':''));
    if(rushCups())priced('Impression accélérée des gobelets',rushCups(),'Événement dans moins de 14 jours.');
    if(lodging)lines.append(makeLine('Hébergement du barista','À confirmer','Le trajet aller dépasse quatre heures. Un logement sur place est à prévoir pour le ou les baristas. Le nombre de nuits et le montant seront précisés avec vous avant réservation. Ce coût n’est pas inclus dans le total affiché.'));
    const protectedAmount=options.filter(o=>o.selected).reduce((n,o)=>n+o.price,0)+rushCups();
    const total=Math.round((service+travel+options.filter(o=>o.selected).reduce((n,o)=>n+o.price,0)+rushCups())*100)/100;
    if(travelPending)lines.append(makeLine('Lieu de l’événement','À confirmer','Nous confirmons le lieu avec vous avant la réservation.'));
    if(lodging)document.querySelector('.price-lbl').textContent='Prestation · hébergement éventuel non compris';
    document.getElementById('price-main').innerHTML=EywaLaunchOffer.priceHTML(total,protectedAmount);document.getElementById('dock-total').innerHTML=EywaLaunchOffer.priceHTML(total,protectedAmount);
    const next=new URLSearchParams(p);next.set('v','20261113-forfait-options');next.set('pr',total);next.set('options',JSON.stringify(options.filter(o=>o.selected).map(o=>o.name)));next.set('dy',days);
    history.replaceState(null,'',location.pathname+'?'+next.toString()+location.hash);
    ['main','bottom','dock'].forEach(id=>{const button=document.getElementById('btn-reserve-'+id);button.href=finalizeWithEywa?'contact.html':'reservation.html?'+next.toString();if(finalizeWithEywa)button.textContent='Finaliser avec EYWA';});
    if (window.EywaQuoteValidity) window.EywaQuoteValidity.applyToQuote(next);
  }
  options.forEach(o=>{
    const card=document.createElement('article');card.className='upsell-item'+(o.selected?' on':'');
    const info=document.createElement('div');info.className='upsell-info';const name=document.createElement('h3');name.className='upsell-name';name.textContent=o.name;
    info.append(name,makeDescription(o.description,o.name));
    const toggle=document.createElement('label');toggle.className='toggle';const input=document.createElement('input');input.type='checkbox';input.checked=o.selected;input.setAttribute('aria-label','Ajouter : '+o.name);const slider=document.createElement('span');slider.className='slider';toggle.append(input,slider);
    input.addEventListener('change',()=>{
      if(input.checked&&EywaPersonalizations.cupOptions.includes(o.name))options.filter(other=>other!==o&&EywaPersonalizations.cupOptions.includes(other.name)).forEach(other=>other.selected=false);
      o.selected=input.checked;
      document.querySelectorAll('#quote-options input').forEach((toggle,i)=>{toggle.checked=options[i].selected;toggle.closest('.upsell-item').classList.toggle('on',options[i].selected);});
      render();
    });card.append(info,toggle);document.getElementById('quote-options').append(card);
  });
  render();
  EywaLaunchOffer.onChange(render);
  if (window.EywaQuoteValidity) window.EywaQuoteValidity.watchQuote(p);
  window.addEventListener('pageshow',()=>{
    document.querySelectorAll('#quote-options input').forEach((input,i)=>{input.checked=options[i].selected;});
    render();
  });
})();



