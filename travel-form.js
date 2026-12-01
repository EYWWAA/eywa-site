/* Recherche d’adresse et calcul du trajet avant de passer à la question suivante.
   Règle de Louis (01/12/2026) : le devis fait d’abord vraiment l’effort de trouver
   le lieu, y compris quand il est mal tapé. Il ne laisse passer en « lieu à
   confirmer » que si la recherche bloque, prend trop de temps, ou ne trouve
   toujours rien après une deuxième tentative. */
(function(){
  'use strict';
  var input=document.getElementById('lieu-input'), status=document.getElementById('travel-status'), results=document.getElementById('travel-results');
  var version=0, essaisIntrouvables=0, enCours=false, recherche=0;
  /* Au-delà de ce délai, recherche et calcul du trajet compris, le visiteur peut continuer. */
  var DELAI_MAX=12000;
  window.eywaTravel=null;

  function suivant(actif){
    var next=document.getElementById('btn2');
    if(!next)return;
    next.disabled=!actif;next.classList.toggle('disabled',!actif);
  }
  /* Déplacement non calculé : le devis reste possible, le trajet est chiffré
     ensuite avec Louis. C'est l'état par défaut dès que le champ est rempli. */
  function deplacementAConfirmer(){
    return {total:0,localFree:false,roundTripKm:0,roundTripMinutes:0,
      outwardKm:0,outwardMinutes:0,lodgingRequired:false,coordinates:null,
      country:'FR',label:input.value.trim(),approximate:true,pending:true};
  }
  /* Toute modification du lieu annule le calcul précédent. Le bouton reste
     actif dès trois caractères, mais il lance d’abord la recherche. */
  window.checkS2=function(){
    version++;enCours=false;results.replaceChildren();status.textContent='';
    window.eywaTravel=null;suivant(input.value.trim().length>=3);
  };
  /* Bouton « Continuer → » : si le lieu est déjà trouvé (ou accepté « à
     confirmer » après un échec), on avance ; sinon on cherche d’abord. */
  window.continuerLieu=function(){
    if(window.eywaTravel){window.go('s2','s3',2);return;}
    if(!enCours)window.findEventAddress();
  };
  input.addEventListener('keydown',function(e){if(e.key==='Enter'){e.preventDefault();window.continuerLieu();}});

  /* Si la recherche ou le trajet échouent, le devis ne doit pas être bloqué :
     on laisse continuer avec un déplacement « à confirmer », chiffré avec
     Louis plus tard. Le prix de la prestation, lui, reste exact. */
  function proposerSansDeplacement(message){
    version++;enCours=false;
    results.replaceChildren();
    window.eywaTravel=deplacementAConfirmer();
    status.textContent=message+' Vous pouvez continuer : nous validerons le lieu avec vous avant la réservation.';
    suivant(true);
  }

  /* Le service de recherche classe parfois en premier une rue étrangère au nom
     proche (« Reimss » donnait une Reimsstraat aux Pays-Bas avant Reims). On
     préfère donc, à pertinence égale : les lieux dans notre zone, en France,
     les villes plutôt que les rues. L’ordre du service départage le reste. */
  var VILLES=['city','town','village','municipality','locality','district','hamlet'];
  function classerLieux(features){
    return features.map(function(f,i){
      var p=f.properties||{},score=0;
      try{if(window.EywaServiceArea&&!EywaServiceArea.contains(f.geometry.coordinates))score+=4;}catch(e){}
      if(p.countrycode&&p.countrycode!=='FR')score+=2;
      if(p.kind&&VILLES.indexOf(p.kind)<0&&p.type!=='housenumber')score+=1;
      return {f:f,score:score,i:i};
    }).sort(function(a,b){return a.score-b.score||a.i-b.i;}).map(function(x){return x.f;});
  }

  /* Les autres résultats, repliés : on ne les montre que pour corriger. */
  function proposerAutresLieux(autres){
    var bloc=document.createElement('details');bloc.className='travel-others';
    var titre=document.createElement('summary');titre.textContent='Ce n’est pas le bon lieu ?';
    bloc.append(titre);
    autres.forEach(function(feature){
      var b=document.createElement('button');b.type='button';b.className='travel-result';
      b.textContent=feature.properties.label;
      b.addEventListener('click',function(){version++;selectAddress(feature,version);});
      bloc.append(b);
    });
    results.append(bloc);
  }
  window.findEventAddress=async function(){
    window.checkS2();var ticket=version,query=input.value.trim();
    if(query.length<3){status.textContent='Indiquez une adresse ou une ville pour rechercher le lieu.';return;}
    if(typeof EywaTravelPlaces==='undefined'){
      proposerSansDeplacement('La recherche de lieu n’a pas pu être chargée.');return;}
    enCours=true;suivant(false);var cetteRecherche=++recherche;
    status.textContent='Recherche de votre lieu…';
    /* Si la recherche et le calcul du trajet dépassent DELAI_MAX, on laisse passer.
       Le minuteur ne vaut que pour cette recherche-ci, pas pour une plus récente. */
    setTimeout(function(){if(cetteRecherche===recherche&&enCours&&!window.eywaTravel)proposerSansDeplacement('La recherche prend plus de temps que prévu.');},DELAI_MAX);
    var controller=new AbortController(),timeout=setTimeout(function(){controller.abort();},DELAI_MAX);
    try{
      var features=await EywaTravelPlaces.search(query,{signal:controller.signal});if(ticket!==version)return;
      /* Un résultat hors zone et hors de France pour un mot mal tapé (« xqzwvk »
         donnait un lac aux États-Unis) compte comme introuvable. */
      var utiles=features.filter(function(f){
        try{return EywaServiceArea.contains(f.geometry.coordinates)||(f.properties||{}).countrycode==='FR';}catch(e){return true;}
      });
      if(!utiles.length){
        essaisIntrouvables++;
        if(essaisIntrouvables>=2){proposerSansDeplacement('Lieu toujours introuvable.');return;}
        enCours=false;suivant(true);
        status.textContent='Nous ne trouvons pas « '+query+' ». Vérifiez l’orthographe, ou indiquez la ville ou le code postal, puis réessayez.';
        return;
      }
      essaisIntrouvables=0;
      features=classerLieux(utiles);
      /* Le lieu ne sert qu'à estimer le déplacement : l'adresse exacte est
         demandée à la réservation. On retient donc le premier résultat sans
         rien faire cliquer, et on laisse les autres accessibles au cas où la
         ville trouvée ne serait pas la bonne. */
      selectAddress(features[0],ticket);
      if(features.length>1)proposerAutresLieux(features.slice(1));
    }catch(e){if(ticket===version)proposerSansDeplacement('La recherche d’adresse est momentanément indisponible.');}
    finally{clearTimeout(timeout);}
  };
  async function selectAddress(feature,ticket){
    if(ticket!==version)return;ticket=++version;enCours=true;suivant(false);
    input.value=feature.properties.label;status.textContent='Vérification du lieu…';
    try{
      if(!window.EywaServiceArea)throw new Error();
      if(!EywaServiceArea.contains(feature.geometry.coordinates)){
        enCours=false;
        status.textContent='Votre lieu se situe au-delà de notre rayon de 300 km. Contactez-nous pour une demande spécifique.';
        return;
      }
    }catch(e){proposerSansDeplacement('Ce lieu n’a pas pu être vérifié.');return;}
    try{
      if(!window.EYWA_TRAVEL_ORIGIN)throw new Error();
      var trip=await EywaTravelRoute.eventTrip(window.EYWA_TRAVEL_ORIGIN,feature.geometry.coordinates,feature.properties.countrycode);
      if(ticket!==version)return;
      var cost=EywaTravelPricing.calculate(trip.roundTripKm,trip.roundTripMinutes,trip.outwardKm);
      window.eywaTravel=Object.assign(cost,{localFree:trip.localFree===true,coordinates:feature.geometry.coordinates,country:feature.properties.countrycode,outwardMinutes:trip.outwardMinutes,lodgingRequired:trip.lodgingRequired,label:input.value,approximate:feature.properties.type!=='housenumber'});
      enCours=false;
      status.textContent='Lieu trouvé : '+input.value+'.';
      suivant(true);
    }catch(e){if(ticket===version)proposerSansDeplacement('Le lieu est reconnu, mais le trajet n’a pas pu être calculé.');}
  }
  window.checkS2();
})();
