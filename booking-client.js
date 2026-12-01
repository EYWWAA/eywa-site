(function(root){
 'use strict';
 var api='https://eywa-booking.eywa-booking-cloudflare.workers.dev';
 async function availability(params){
  var response=await fetch(api+'/availability?'+new URLSearchParams(params),{cache:'no-store',signal:AbortSignal.timeout(10000)}),result=await response.json();
  if(!response.ok)throw Error(result.error||'Le calendrier est indisponible. Réessayez.');return result;
 }
 function phoneCountry(id){var select=document.getElementById(id+'-country');return select?select.value:'FR';}
 function phoneValue(id){return EywaPhone.normalize(document.getElementById(id).value,phoneCountry(id));}
 function phoneValid(id,show){var input=document.getElementById(id),valid=Boolean(phoneValue(id)),message=document.getElementById(id+'-error');input.setAttribute('aria-invalid',String(!valid&&Boolean(input.value)));if(message)message.hidden=valid||!show;return valid;}
 function mountPhone(id,onChange){
  var input=document.getElementById(id);if(!input)return;
  var wrap=document.createElement('div');wrap.className='phone-control';input.before(wrap);
  var select=document.createElement('select');select.id=id+'-country';select.setAttribute('aria-label','Pays et indicatif téléphonique');
  var names=new Intl.DisplayNames(['fr'],{type:'region'});
  var neighbors=['BE','DE','LU','CH','IT','MC','ES','AD','GB','NL'];
  var europe=['AL','AD','AT','BY','BE','BA','BG','HR','CY','CZ','DK','EE','FO','FI','FR','DE','GI','GR','GG','VA','HU','IS','IE','IM','IT','JE','XK','LV','LI','LT','LU','MT','MD','MC','ME','NL','MK','NO','PL','PT','RO','RU','SM','RS','SK','SI','ES','SJ','SE','CH','TR','UA','GB'];
  function groupFor(country){return country==='FR'?0:neighbors.includes(country)?1:europe.includes(country)?2:3;}
  var groups=['France','Pays voisins de la France','Autres pays d’Europe','Reste du monde'].map(function(label){var group=document.createElement('optgroup');group.label=label;select.append(group);return group;});
  EywaPhone.countries.slice().sort(function(a,b){return groupFor(a.country)-groupFor(b.country)||names.of(a.country).localeCompare(names.of(b.country),'fr');}).forEach(function(row){groups[groupFor(row.country)].append(new Option(names.of(row.country)+' +'+row.code,row.country));});
  select.value='FR';input.autocomplete='tel-national';input.inputMode='tel';input.enterKeyHint='done';input.placeholder='06 12 34 56 78';input.setAttribute('aria-describedby',id+'-error');var chip=document.createElement('div');chip.className='phone-cc';var shown=document.createElement('span');shown.setAttribute('aria-hidden','true');chip.append(shown,select);wrap.append(chip,input);
  function label(){var row=EywaPhone.countries.find(function(r){return r.country===select.value;});shown.textContent=String.fromCodePoint.apply(String,select.value.split('').map(function(c){return 127397+c.charCodeAt(0);}))+' +'+(row?row.code:'');}
  label();select.addEventListener('change',function(){label();input.placeholder=select.value==='FR'?'06 12 34 56 78':'Numéro';});
  // Numéro français : espaces ajoutés tout seuls pendant la saisie (uniquement quand on écrit à la fin).
  input.addEventListener('input',function(){var v=input.value;if(select.value!=='FR'||input.selectionStart!==v.length||!/^0[\d ]*$/.test(v))return;var d=v.replace(/ /g,'');if(d.length<=10){var f=d.replace(/(\d{2})(?=\d)/g,'$1 ');if(f!==v)input.value=f;}});
  var hint=document.createElement('p');hint.id=id+'-error';hint.className='field-error';hint.hidden=true;hint.textContent='Indiquez un numéro valide. Choisissez son pays ou saisissez-le avec son indicatif international.';wrap.after(hint);
  function changed(){phoneValid(id,Boolean(input.value));if(onChange)onChange();}
  input.addEventListener('input',changed);select.addEventListener('change',changed);input.addEventListener('blur',changed);
 }
 function fit(el){if(!el.offsetParent)return;el.style.setProperty('height','auto','important');el.style.setProperty('height',(el.scrollHeight+2)+'px','important');}
 function fitAll(){document.querySelectorAll('textarea.grow').forEach(fit);}
 document.addEventListener('input',function(e){if(e.target.matches('textarea.grow'))fit(e.target);});
 document.addEventListener('focusin',function(e){if(e.target.matches('textarea.grow'))fit(e.target);});
 document.addEventListener('click',function(){setTimeout(fitAll,60);});
 window.addEventListener('load',function(){setTimeout(fitAll,300);});
 // Questionnaire de devis sur téléphone : pendant la saisie, la barre de boutons arrête de flotter au-dessus du texte.
 var typed='input:not([type=radio]):not([type=checkbox]):not([type=file]):not([type=date]):not([type=time]):not([type=button]),textarea',away;
 document.addEventListener('focusin',function(e){if(!e.target.matches(typed)||!window.matchMedia('(max-width:680px)').matches)return;clearTimeout(away);document.body.classList.add('eywa-typing');
  setTimeout(function(){if(document.activeElement===e.target&&!document.body.classList.contains('booking-revised'))e.target.scrollIntoView({block:'center'});},350);});
 document.addEventListener('focusout',function(){clearTimeout(away);away=setTimeout(function(){var el=document.activeElement;if(!el||!el.matches||!el.matches(typed))document.body.classList.remove('eywa-typing');},200);});
 root.EywaBooking={api:api,availability:availability,mountPhone:mountPhone,phoneValue:phoneValue,phoneValid:phoneValid,phoneCountry:phoneCountry};
})(window);
