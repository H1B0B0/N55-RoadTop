const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const read = f=>fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const app = read('app.js'), boost = read('boost.js');
const refs = app.slice(app.indexOf('const names='),app.indexOf('function clock('));

function fixture(saved=null) {
  function elem(){
    const nodes={}, attrs={}, list={};
    return {nodes,attrs,children:[],list,style:{setProperty(k,v){this[k]=v}},
      setAttribute(k,v){attrs[k]=v},classList:{toggle(k,v){list[k]=v}},
      querySelector(k){return nodes[k] ||= elem()}, append(b){this.children.push(b)}};
  }
  const slots={}, menu=new Map(), tones=[];
  const get = k=>slots[k] ||= elem();
  const ctx = { $:get, document:{createElement:elem}, current:{}, source:'demo', live:null,
    localStorage:{getItem:()=>saved, setItem:(k,v)=>{saved=v}},
    showPopup(){menu.clear()},choose(n,s,f){menu.set(n,f)},note(){},close(){},
    AudioContext:class {
      constructor(){this.currentTime=0;this.state='running'}
      async resume(){}
      createGain(){return {connect(){},gain:{setValueAtTime(){},linearRampToValueAtTime(){}}}}
      createOscillator(){return {frequency:{},connect(){},start(){tones.push(1)},stop(){}}}
    }
  };
  ctx.window=ctx;
  vm.runInNewContext(refs+'\n'+boost+'\nwindow.update=()=>{drawBoost();checkHeat()}',ctx);
  function choose(...labels) {
    get('boostPrefs').onclick();
    for(const label of labels){
      assert.ok(menu.has(label),'Choix présent : '+label);
      menu.get(label)();
    }
  }
  return {ctx,get,choose,tones,menu,stored:()=>saved,
    gauges:get('boostGrid').children,warning:get('heatAlert')};
}

test('Neuf jauges, unités propres à la grille, valeurs manquantes et zéros',()=>{
  const {ctx,gauges,choose,get}=fixture();
  ctx.current={oil:100,coolant:0,boost:1.5,speed:160.9344,map:2.4};
  ctx.update();
  assert.equal(gauges.length,9);
  assert.equal(gauges[0].nodes.b.textContent,'100');
  assert.equal(gauges[1].nodes.b.textContent,'0');
  assert.equal(gauges[2].nodes.b.textContent,'—');
  assert.equal(gauges[6].nodes.b.textContent,'1,50');
  assert.equal(gauges[8].nodes.b.textContent,'—');
  choose('Présentation','Cercles');
  assert.equal(get('boostGrid').list.circles,true);
  choose('Température','°F');
  assert.equal(gauges[0].nodes.b.textContent,'212');
  assert.equal(gauges[1].nodes.b.textContent,'32');
  choose('Vitesse','mph');
  assert.equal(gauges[4].nodes.b.textContent,'100');
  choose('Pression','psi');
  assert.equal(gauges[6].nodes.b.textContent,'21,8');
  choose('Pression','kPa');
  assert.equal(gauges[6].nodes.b.textContent,'150');
  assert.equal(gauges[7].nodes.b.textContent,'240');
  assert.equal(ctx.current.boost,1.5);
});

test('Permutation, remplacement et mémoire locale des seules préférences',()=>{
  const {ctx,gauges,menu,stored,choose}=fixture();
  ctx.current={oil:103,coolant:87,ambient:1.034};
  ctx.update();
  gauges[0].onclick();menu.get('Liquide de refroidissement')();
  assert.equal(gauges[0].nodes.b.textContent,'87');
  assert.equal(gauges[1].nodes.b.textContent,'103');
  gauges[1].onclick();menu.get('Pression atmosphérique')();
  assert.equal(gauges[1].nodes.b.textContent,'1,03');
  choose('Pression','kPa');
  assert.equal(stored().includes('1.034'),false);
  const reopened=fixture(stored());
  reopened.ctx.current={ambient:1.01};
  reopened.ctx.update();
  assert.equal(reopened.gauges[1].nodes.b.textContent,'101');
  reopened.choose('Réinitialiser les jauges');
  assert.equal(reopened.gauges[0].nodes.small.textContent,'Huile moteur');
});

test('Import et démo restent muets, seuils locaux uniquement sur mesures fraîches',()=>{
  const {ctx,warning,choose}=fixture();
  ctx.current={oil:120,coolant:110};
  ctx.live={};ctx.source='live';ctx.update();
  assert.equal(warning.hidden,true);
  ctx.live=null;ctx.source='demo';
  choose('Alerte · huile moteur','120 °C');
  choose('Alerte · liquide','110 °C');
  for(const mode of ['file','demo','history','stopped']){
    ctx.source=mode;ctx.update();
    assert.equal(warning.hidden,true);
  }
  ctx.live={};ctx.source='live';ctx.update();
  assert.equal(warning.hidden,false);
  assert.match(warning.textContent,/Huile 120.*Liquide 110/);
  ctx.current={coolant:112};ctx.update();
  assert.doesNotMatch(warning.textContent,/Huile/);
  ctx.current={};ctx.update();
  assert.equal(warning.hidden,true);
  choose('Alerte · liquide','Désactivée');
  ctx.current={coolant:115};ctx.update();
  assert.equal(warning.hidden,true);
});

test('Un bip au franchissement, sans répétition sur la même alerte',async()=>{
  const {ctx,choose,menu,tones}=fixture();
  choose('Alerte · huile moteur','110 °C');
  await menu.get('Son des alertes')();
  assert.equal(tones.length,1); // test de son explicite
  ctx.live={};ctx.source='live';
  for(const oil of [109,110,110,112,109,110]){ctx.current={oil};ctx.update()}
  assert.equal(tones.length,2);
  ctx.current={oil:108};ctx.update();ctx.current={oil:110};ctx.update();
  assert.equal(tones.length,3);
});

test('Préférences défectueuses et stockage inaccessible',()=>{
  for(const malformed of ['{','{"slots":["unknown"],"pressure":"fake"}']){
    const {ctx,gauges,choose}=fixture(malformed);
    ctx.localStorage=null;ctx.update();
    assert.equal(gauges[6].nodes.span.textContent,'bar');
    choose('Pression','psi');
    assert.equal(gauges[6].nodes.span.textContent,'psi');
  }
});
