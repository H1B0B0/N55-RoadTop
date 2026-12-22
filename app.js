(()=>{
'use strict';
const $=id=>document.getElementById(id);
const qa=q=>[...document.querySelectorAll(q)];
const native=!!window.N55Android;
const local=location.hostname==='127.0.0.1' && location.protocol==='http:';
const names={
 oil:['Huile moteur','°C',20,160,20],
 coolant:['Liquide de refroidissement','°C',20,140,20,'Refroidissement'],
 rpm:['Régime moteur','tr/min',0,8000,1000,'Régime'],
 iat:['Air admis','°C',-20,100,20,'Admission'],
 boost:['Suralimentation','bar',-1,2.5,.5,'Turbo'],
 gearbox:['Huile de boîte','°C',20,140,20,'Boîte'],
 speed:['Vitesse','km/h',0,280,40],
 map:['Collecteur absolu','bar',0,3,.5,'MAP abs.'],
 ambient:['Pression atmosphérique','bar',.6,1.2,.1,'Atmosphère'],
 relative:['Écart MAP − atmosphère','bar',-1,2,.5,'Δ collecteur']
};
const labels=Object.keys(names);
const short=k=>names[k][5]||names[k][0];
const ok=Number.isFinite;
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
const fmt=(x,k)=>!ok(x)?'—':x.toLocaleString('fr-FR',{minimumFractionDigits:names[k][1]==='bar'?2:0,maximumFractionDigits:names[k][1]==='bar'?2:0});
function clock(t){t=Math.floor(t);return String(Math.floor(t/60)).padStart(2,'0')+':'+String(t%60).padStart(2,'0')}
const face={left:'oil',right:'coolant',miniA:'rpm',miniB:'boost',lineA:'oil',lineB:'coolant'};
const icons={
 oil:'M3 9h15l4 4 9-6 2 3-10 8v3H8l-4-7H1V9h3M10 5h8m-4 0v4M33 15c-7 9 6 9 0 0Z',
 coolant:'M15 15V4a3 3 0 0 1 6 0v11a5 5 0 1 1-6 0ZM21 5h5m-5 4h4m-4 4h5M3 24q3-3 7 0t8 0q4-3 8 0t8 0',
 default:'M2 21a16 16 0 1 1 32 0 M18 21 28 9 M6 17l-3-1m6-4-2-2m11-2V5m11 12 4-2'
};

/*STATE*/
/*INSTRUMENTS*/
/*DEMO*/

function playerIcon(){
 $('play').setAttribute('aria-label',paused?'Lecture':'Pause');
 $('play').innerHTML=`<svg viewBox="0 0 24 24"><path d="${paused?'M6 3L21 12L6 21Z':'M5 3H10V21H5ZM14 3H19V21H14Z'}"/></svg>`;
}
function at(time){
 if(!data.length)return {};
 let lo=0,hi=data.length-1;
 while(lo<hi){const m=Math.ceil((lo+hi)/2);if(data[m].t<=time)lo=m;else hi=m-1}
 const row=data[lo];
 if((time-row.t)*1000>=EXPIRY_MS)return {};
 if(!row.captured)return row;
 const values={};
 for(let i=lo;i>=0&&(time-data[i].t)*1000<EXPIRY_MS;i--){
  const slice=data[i].captured;
  for(const k of labels)if(!ok(values[k])&&ok(slice[k]))values[k]=slice[k];
 }
 return derive(values);
}
/*COCKPIT*/
function session(){
 $('details').textContent=`${data.length.toLocaleString('fr-FR')} relevés · ${clock(duration)} · ${Object.keys(stats).length} mesures`;
 $('stats').innerHTML=labels.map(k=>`<tr><td>${short(k)} <small>${names[k][1]}</small></td><td>${fmt(current[k],k)}</td><td>${fmt(stats[k]?.[0],k)}</td><td>${fmt(stats[k]?.[1],k)}</td></tr>`).join('');
}
function draw(){
 if(live)current=liveSnapshot(performance.now());
 else current=source==='stopped'?{}:at(t);
 if(active==='dials')for(const id of ['left','right','miniA','miniB'])drawDial(id);
 if(active==='session')session();
 if(active==='perf')drawPerformance();
 if(active==='boost')drawBoost();
 checkHeat();
 if(active==='graphs'){drawDial('lineA');drawDial('lineB');plot('A','#fc4354');plot('B','#89c7fc')}
 if(live)updateConnectionStatus();
 else{$('time').textContent=clock(t);$('seek').value=t;$('seek').style.setProperty('--p',(duration?100*t/duration:0)+'%')}
}
function plot(lane,color){
 const canvas=$('plot'+lane),ctx=canvas.getContext('2d'),k=face['line'+lane],w=canvas.clientWidth,h=canvas.clientHeight;
 const d=Math.min(devicePixelRatio||1,2),W=w-8,H=h-26;
 if(W<1||H<1)return;
 if(canvas.width!==Math.round(w*d)||canvas.height!==Math.round(h*d)){
  canvas.width=Math.round(w*d);canvas.height=Math.round(h*d)
 }
 ctx.setTransform(d,0,0,d,0,0);ctx.clearRect(0,0,w,h);
 ctx.font=clamp(w/48,11,15)+'px Inter, sans-serif';ctx.fillStyle='#b8c2cd';ctx.textBaseline='middle';
 if(!stats[k]){ctx.fillText('Aucune mesure',5,h/2);return}
 const [lo,hi]=stats[k],range=hi-lo||1,left=clamp(.13*w,46,74);
 const x=v=>left+(W-left)*(v/(duration||1)),y=v=>13+(hi===lo?.5:(hi-v)/range)*H;
 for(const v of (hi===lo?[hi]:[lo,(lo+hi)/2,hi])){
   ctx.fillText(fmt(v,k),1,y(v));ctx.fillStyle='#ffffff18';ctx.fillRect(left,y(v),W-left,1);ctx.fillStyle='#b8c2cd'
 }
 const grad=ctx.createLinearGradient(0,0,0,h);grad.addColorStop(0,color+'42');grad.addColorStop(1,color+'00');
 ctx.lineWidth=2;ctx.strokeStyle=color;let prev=null,first;
 function finish(){
  if(!prev)return;
  ctx.stroke();ctx.lineTo(x(prev.t),h-4);ctx.lineTo(first,h-4);ctx.closePath();ctx.fillStyle=grad;ctx.fill();
  if(first===x(prev.t)){ctx.beginPath();ctx.arc(first,y(prev[k]),2.5,0,2*Math.PI);ctx.fillStyle=color;ctx.fill()}
  prev=null;
 }
 // Draw a bounded number of points for large logs, keeping extremes of each bucket.
 const step=Math.max(1,Math.floor(data.length/(2*W)));
 for(let i=0;i<data.length;i+=step){
  let low=null,high=null,broken=false;
  for(let j=i;j<Math.min(i+step,data.length);j++){
   const r=data[j];
   if(r.captured&&k!=='relative'&&!ok(r.captured[k]))continue;
   if(r.captured&&k==='relative'&&!ok(r.captured.map)&&!ok(r.captured.ambient))continue;
   if(!ok(r[k])){broken=true;continue}
   if(!low||r[k]<low[k])low=r;if(!high||r[k]>high[k])high=r;
  }
  if(broken)finish();if(!low)continue;
  const points=low===high?[low]:low.t<high.t?[low,high]:[high,low];
  for(const r of points){
   if(prev&&r.t-prev.t>5&&step===1)finish();
   if(prev)ctx.lineTo(x(r.t),y(r[k]));
   else{ctx.beginPath();first=x(r.t);ctx.moveTo(first,y(r[k]))}
   prev=r;
  }
 }
 finish();
 if(source!=='stopped'){
  ctx.fillStyle='#eeeeef88';ctx.fillRect(x(t),5,1,h-10);
  if(ok(current[k])){ctx.beginPath();ctx.arc(x(t),y(current[k]),4.5,0,Math.PI*2);ctx.fillStyle='white';ctx.fill();ctx.stroke()}
 }
}
function jump(pos){if(live||source==='stopped')return;paused=true;playerIcon();t=clamp(pos,0,duration);draw()}
for(const c of qa('canvas'))c.onclick=e=>{
 const b=c.getBoundingClientRect(), left=clamp(.13*b.width,46,74);jump(duration*(e.clientX-b.left-left)/(b.width-8-left));
};
$('play').onclick=()=>{if(t>=duration)t=0;paused=!paused;last=performance.now();playerIcon();draw()};
$('seek').oninput=e=>jump(Number(e.target.value));
$('rate').onclick=()=>{const speeds=[.5,1,2,4];rate=speeds[(speeds.indexOf(rate)+1)%speeds.length];$('rate').textContent='×'+String(rate).replace('.',',')};
let lastClockUpdate = -Infinity;
function tick(now){
 if(now - lastClockUpdate >= 1000){ updateClock(); lastClockUpdate = now; }
 const delta=Math.max(0,now-last)/1000;last=now;
 if(!live&&!paused){
   t+=delta*rate;if(t>=duration){if(source==='demo')t%=duration;else{t=duration;paused=true;playerIcon();draw()}}
 }
 if((!paused||live||t===duration&&lastRender<0)&&now-lastRender>90){lastRender=now;draw()}
 requestAnimationFrame(tick)
}
window.addEventListener('resize',draw);
function exportCSV(){
 const cols=['t','oil','coolant','boost','rpm','speed','gearbox','iat','map','ambient'];
 const csv=[cols.join(';'),...data.map(row=>{
  const r=row.captured||row;
  return cols.map(k=>ok(r[k])?Number(r[k].toFixed(5)):'').join(';')
 })].join('\r\n');
 const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'})),a=document.createElement('a');
 a.href=url;a.download='N55-'+(source==='demo'||meta.simulated?'SIMULATION-':data[0]?.captured?'OBD-':'CSV-')+new Date().toISOString().slice(0,19).replaceAll(':','-')+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),4000)
}
$('save').onclick=exportCSV;
$('open').onclick=()=>$('upload').click();
$('upload').onchange=async e=>{
 const file=e.target.files[0];e.target.value='';if(!file||live)return;
 try{
  if(file.size>16777216)throw Error('Fichier trop lourd. Limite de 16 Mio.');
  const result=LogReader.parse(await file.text());
  if(live)return;
  const simulated=/^N55-SIMULATION-/i.test(file.name);
  if(/^N55-OBD-/i.test(file.name)){
   // Our export holds one raw partial reading per row. Retain the original for future exports.
   const lastRead={},stamp={};
   if(result.samples.length>20000)throw Error('Journal OBD trop long pour une seule session.');
   result.samples=result.samples.map(r=>{
    const point={t:r.t,captured:r};
    for(const k of labels){
     if(ok(r[k])){stamp[k]=r.t;lastRead[k]=r[k]}
     if((r.t-stamp[k])*1000<EXPIRY_MS)point[k]=lastRead[k];
    }
    return point
   });
  }
  load(result.samples,'file',{title:file.name,warnings:result.warnings,simulated,format:result.format+(simulated?' · simulation':'')});
  tell(`${result.format} · ${result.fields.length} mesures. ${result.warnings.length?'Vérifie les remarques dans Session.':'Appuie sur Lecture.'}`)
 }catch(err){showPopup('Import impossible',err.message)}
};
/*CONTROLS*/
/*BOOST*/
function roadtop(){
 showPopup('Road Top · AutoLink','Sur Android, teste d’abord la démo en paysage, voiture stationnée. Sur le MMI, ouvre AutoLink et suis ses indications de recopie. Utilise le port USB du boîtier si la liaison est filaire.');
 note('Android Auto seul ne projette pas cette page. La navigation à la molette dépend du boîtier. En recopie, les notifications du téléphone peuvent aussi apparaître.');
 note('Sur le téléphone, touche un cadran pour changer la mesure. Sur ordinateur, les flèches gauche et droite changent de page. La touche Espace lance ou met en pause la lecture.');
 choose('Choisir la source','Retour',sources)
}
function sources(){
 showPopup('Source des données');
 if(live){
  choose('Déconnecter',live.label,()=>{close();stopLive()});
 }else{
  choose('Vgate iCar Pro',native?'Bluetooth classique':'Bluetooth LE',()=>connectDialog(native?'android':'ble')).classList.add('primary');
  if(!native)choose('Câble ENET',local?'Serveur local':'Sur Mac',()=>connectDialog('enet'));
  if(!native)choose('Importer un CSV','MHD · BimmerLink',()=>{close();$('upload').click()});
  choose('Démonstration','Données simulées',()=>{close();demo()});
 }
 choose('Clapets et MHD+','Fonctions externes',flapMenu);
 if(!native)choose('Photo de la voiture','Appareil local',personalize);
 choose('Affichage Road Top','AutoLink',roadtop);
 note('N55  v0.3  ·  Projet indépendant. La lecture en direct est expérimentale. Utilise les commandes à l’arrêt.');
}
$('source').onclick=sources;$('plug').onclick=sources;
function connectDialog(kind){
 showPopup(kind==='enet'?'ENET · Mac':'Vgate iCar Pro','Test à l’arrêt, contact mis. Ferme les autres applis de diagnostic. Lecture des capteurs uniquement, arrêt automatique après 15 minutes.');
 if(kind==='enet'){
  if(!local){note('Décompresse le projet sur ton Mac et lance Demarrer.command. Sélectionne ENET dans la page locale qui s’ouvre.');choose('Retour','',sources);return}
  note('Indique l’adresse de la passerelle BMW sur le câble ENET, telle qu’affichée par ton outil de diagnostic. Ne saisis pas celle du Mac.');
  const input=document.createElement('input');input.id='host';input.placeholder='169.254.x.x';input.autocomplete='off';input.setAttribute('aria-label','Adresse de la passerelle ENET');$('choices').append(input)
 }else if(kind==='ble'){
  note('Branche ton Vgate à la prise OBD. Dans le sélecteur BLE, cherche IOS-Vlink s’il apparaît. ANDROID-VLINK utilise généralement le Bluetooth classique.');
  if(!isSecureContext||!navigator.bluetooth?.requestDevice){
    note('Web Bluetooth est indisponible ici. Ouvre le fichier directement dans Chrome. Si besoin, utilise la page sur 127.0.0.1 avec le lanceur du projet ou la version native à compiler.');
    choose('Retour','',sources);return
  }
 }else note('Associe ANDROID-VLINK dans les réglages Bluetooth du téléphone avant de lancer la lecture.');
 note('La première mesure valide remplace la session affichée. Les mesures disponibles dépendent du moteur.');
 choose('Lancer la lecture','OBD · mode 01',()=>{
  const host=kind==='enet'?$('host').value.trim():undefined;
  if(kind==='enet'&&!/^169\.254\.\d{1,3}\.\d{1,3}$/.test(host)){$('host').focus();$('host').setCustomValidity('Adresse attendue au format 169.254.x.x');$('host').reportValidity();return}
  close();startLive(kind,host)
 }).classList.add('primary');choose('Retour','',sources);
}
/*TELEMETRY*/
$('expand').hidden=native||!document.fullscreenEnabled;
$('expand').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen()}catch{tell('Plein écran indisponible dans cette fenêtre.')}};
document.addEventListener('fullscreenchange',()=>{$('expand').setAttribute('aria-label',document.fullscreenElement?'Quitter le plein écran':'Plein écran')});
demo();requestAnimationFrame(tick);
})();
