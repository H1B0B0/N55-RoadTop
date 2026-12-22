const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('./display-fixture.js');
test('Démo locale • cadrans, pause, relecture et courbes',()=>{
 const {get,advance,tabs}=fixture();
 assert.equal(get('left').querySelector('.value').textContent,'88');
 advance(1000);assert.equal(get('time').textContent,'00:01');
 get('play').click();advance(2000);assert.equal(get('time').textContent,'00:01');
 tabs[3].click();assert.equal(get('graphs').hidden,false);
 get('seek').oninput({target:{value:'71.3'}});assert.equal(get('time').textContent,'01:11');
 get('rate').click();get('play').click();advance(1000);assert.equal(get('time').textContent,'01:13');
 tabs[4].click();assert.match(get('stats').innerHTML,/Huile moteur/);
});
test('Cadran personnalisable et permutation des mesures',()=>{
 const {get,choice}=fixture();
 get('left').click();choice(/Liquide/);
 assert.match(get('right').attributes['aria-label'],/Huile moteur/);
 assert.match(get('left').attributes['aria-label'],/Liquide/);
});
test('Import CSV • sélection des capteurs et gestion d’une coupure',async()=>{
 const {get}=fixture();
 const read=text=>get('upload').onchange({target:{files:[{name:'run.csv',text:async()=>text}]}});
 await read('Time,Coolant (*C),RPM (RPM)\n180,90,1200\n190,94,1520');
 assert.equal(get('left').querySelector('.value').textContent,'90');
 assert.match(get('right').attributes['aria-label'],/Régime/);
 get('seek').oninput({target:{value:'6.5'}});assert.equal(get('left').querySelector('.value').textContent,'—');
 get('flap').click();assert.match(get('choices').children[0].textContent,/position inconnue/);get('close').click();
 await read('bad data');assert.equal(get('heading').textContent,'Import impossible');
});
test('Android • aucun mélange avec la démo, mesures périmées, déconnexion et historique',()=>{
 const {get,ctx,advance,choice}=fixture({native:true});
 assert.equal(get('open').hidden,true);
 get('plug').click();choice(/Vgate/);choice(/Lancer/);
 assert.equal(ctx.N55Android.requests,1);
 const oil=()=>get('left').querySelector('.value').textContent;
 assert.equal(oil(),'—');
 ctx.receiveOBD({data:{oil:103}});assert.equal(oil(),'103');
 advance(900);ctx.receiveOBD({data:{ambient:1.04}});ctx.receiveOBD({data:{map:1.77}});
 assert.equal(get('miniB').querySelector('b').textContent,'0,73');
 advance(4500);assert.equal(oil(),'—');
 ctx.receiveOBD({error:'Erreur simulée'});assert.equal(ctx.N55Android.requests,0);
 assert.equal(get('miniB').querySelector('b').textContent,'—');
 ctx.receiveOBD({data:{oil:120}});assert.equal(oil(),'—');
 get('disconnect').click();assert.equal(oil(),'103');
 assert.equal(get('source').querySelector('span').textContent,'Historique');
});
test('Une tentative annulée préserve le relevé précédent, sur demande',async()=>{
 const {get,ctx,choice}=fixture();
 await get('upload').onchange({target:{files:[{name:'run.csv',text:async()=> 't;oil;coolant\n0;34;22\n1;36;41'}]}});
 ctx.isSecureContext=true;ctx.navigator.bluetooth={requestDevice(){return Promise.reject(Object.assign(Error('annulé'),{name:'NotFoundError'}))}};
 get('plug').click();choice(/Vgate/);choice(/Lancer/);
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(get('left').querySelector('.value').textContent,'—');
 assert.equal(get('disconnect').textContent,'Session précédente');
 get('disconnect').click();
 assert.equal(get('left').querySelector('.value').textContent,'34');
});
test('Relecture OBD • valeurs asynchrones, horodatage et péremption par capteur',async()=>{
 const {get}=fixture();
 await get('upload').onchange({target:{files:[{name:'N55-OBD-test.csv',text:async()=> 't;oil;coolant\n0;89;\n1;;52\n4;;53\n6;90;'}]}});
 get('seek').oninput({target:{value:'4.5'}});
 assert.equal(get('left').querySelector('.value').textContent,'89');
 get('seek').oninput({target:{value:'5.1'}});
 assert.equal(get('left').querySelector('.value').textContent,'—');
 assert.equal(get('right').querySelector('.value').textContent,'53');
});

test('Passage vers les applications externes sur demande explicite, sans faux état',()=>{
 const {get,ctx,choice}=fixture({native:true});
 get('plug').click();choice(/Vgate/);choice(/Lancer/);
 ctx.receiveOBD({data:{rpm:2500}});
 get('flap').click();
 assert.equal(ctx.N55Android.requests,1);
 assert.match(get('choices').children[0].textContent,/position inconnue/);
 assert.equal(ctx.N55Android.handoff.length,0);
 choice(/Ouvrir BimmerLink/);
 assert.deepEqual(ctx.N55Android.handoff,[['BimmerLink',0]]);
 assert.equal(get('source').querySelector('span').textContent,'Arrêt');
 ctx.receiveOBD({handoffError:'Non installé'});
 assert.match(get('heading').textContent,/indisponible/);
 choice(/Retour/);choice(/MHD/);choice(/Ouvrir MHD/);
 assert.deepEqual(ctx.N55Android.handoff.at(-1),['MHD',0]);
});
test('Diagnostic moteur • ne pas confondre absence de réponse et liste vide',()=>{
 const {get,ctx,choice}=fixture({native:true});
 get('codes').click();choice(/Lire les défauts/);
 ctx.receiveOBD({codesError:'Aucune réponse'});
 assert.match(get('heading').textContent,/impossible/);
 choice(/Retour/);choice(/Lire les défauts/);
 ctx.receiveOBD({codes:[]});assert.match(get('choices').children[0].textContent,/aucun défaut/);
 choice(/Retour/);choice(/Lire les défauts/);ctx.receiveOBD({codes:['P0100','P0302']});
 assert.equal(get('choices').children[2].textContent,'P0302');
 choice(/Retour/);choice(/Lire les défauts/);ctx.receiveOBD({codes:['?']});
 assert.match(get('heading').textContent,/impossible/);
});
test('Diagnostic ponctuel • arrêt explicite de la session et annulation',()=>{
 const {get,ctx,choice}=fixture({native:true});
 get('plug').click();choice(/Vgate/);choice(/Lancer/);
 get('codes').click();assert.throws(()=>choice(/Lire les défauts/));
 choice(/Terminer/);assert.equal(ctx.N55Android.requests,0);
 choice(/Lire les défauts/);assert.equal(ctx.N55Android.requests,1);choice(/Annuler/);
 assert.equal(ctx.N55Android.requests,0);ctx.receiveOBD({codes:['P0100']});assert.equal(get('modal').open,false);
});
test('Neuf jauges et performances • signal simulé puis passage en direct',()=>{
 const {get,ctx,tabs,choice}=fixture({native:true});
 tabs[1].click();assert.equal(get('boostGrid').children.length,9);
 assert.equal(get('boostGrid').children[0].querySelector('b').textContent,'88');
 tabs[2].click();get('seek').oninput({target:{value:'34'}});
 assert.match(get('sprint1').innerHTML,/5,00 s/);
 assert.match(get('sprint2').innerHTML,/15,00 s/);
 assert.match(get('timingNote').textContent,/Simulation/);
 get('warmOil').click();choice(/100 °C/);assert.match(get('warmOil').innerHTML,/repère 100 °C/);
 get('plug').click();choice(/Vgate/);choice(/Lancer/);tabs[2].click();
 assert.doesNotMatch(get('sprint1').innerHTML,/5,00 s/);
 assert.match(get('warmOil').innerHTML,/Indisponible/);
 ctx.receiveOBD({data:{oil:95}});assert.match(get('warmOil').innerHTML,/Encore 5 °C/);
});
test('Navigateur • accès explicatif, pas de fausse ouverture ni de lecture fictive',()=>{
 const {get}=fixture();
 get('flap').click();
 assert.match(get('choices').children.find(e=>e.tagName==='A').href,/io.sgsoftware.bimmerlink$/);
 get('close').click();get('codes').click();
 assert.ok(get('choices').children.some(e=>/ne propose pas Web Bluetooth/.test(e.textContent)));
});


test('Chronos • affichage en mph et liste des passages',()=>{
 const {get,tabs,choice}=fixture();
 tabs[2].click();get('seek').oninput({target:{value:'34'}});
 get('sprintMode').click();choice(/60–130/);
 assert.match(get('sprint2').innerHTML,/60–130 mph/);
 get('sprint2').click();
 assert.ok(get('choices').children.some(e=>/Passage 1/.test(e.textContent)));
});
