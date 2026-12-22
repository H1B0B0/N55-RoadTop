const test = require('node:test');
const assert = require('node:assert/strict');
require('../performance.js');
const {compute} = globalThis.Perf;
const file = {mode: 'file'};

const series = (length, fn) => Array.from({length}, (_, i) => fn(i));
const climb = series(31, t => ({t, oil: 70 + t / 4, coolant: 60 + t / 2, gearbox: 40}));
const sprint = series(101, i => ({t: i / 10, speed: 2 * i}));

test('Aucune donnée fictive si la mesure est absente', () => {
  const {warm, shift, launch} = compute([]);
  assert.deepEqual(warm.oil, {value: null, target: 85, delta: null, eta: null, reached: false});
  assert.deepEqual(shift, {rpm: null, target: 6000, on: false});
  assert.equal(launch.zeroTo100, null);
  assert.equal(launch.hundredTo200, null);
});

test('Repères indépendants et estimation en secondes, sans lecture future', () => {
  const {warm} = compute(climb);
  assert.deepEqual(warm.oil, {value: 77.5, target: 85, delta: 7.5, eta: 30, reached: false});
  assert.equal(warm.coolant.eta, 0);
  assert.equal(warm.gearbox.reached, true);
  const earlier = compute(climb, {time: 20, oil: 80, gearbox: 45}).warm;
  assert.equal(earlier.oil.eta, 20);
  assert.equal(earlier.coolant.eta, 10);
  assert.equal(earlier.gearbox.eta, null);
  assert.equal(compute(climb, {time: 5}).warm.oil.eta, null);
  assert.equal(compute(climb, {time: 35}).warm.oil.value, null);
});

test('Temps masqué pour plateau, refroidissement, bruit ou trou', () => {
  for (const trend of [
    t => 55, t => 55 - t / 3, t => 50 + Math.min(t, 12) / 3,
    t => 47 + t / 10 + (t % 2 ? 10 : 0), t => 50 + t / 500,
  ]) {
    const data = series(31, t => ({t, oil: trend(t)}));
    assert.equal(compute(data).warm.oil.eta, null);
  }
  const broken = climb.filter(r => r.t <= 15 || r.t >= 25);
  assert.equal(compute(broken).warm.oil.eta, null);
});

test('Lecture asynchrone, aucune copie ne prolonge une valeur périmée', () => {
  const data = series(31, t => ({t, rpm: 6400, oil: t + 30,
    captured: t % 3 === 0 ? {t, oil: t + 30} : {t, speed: 20}}));
  data[0].captured.rpm = 6400;
  const {warm, shift} = compute(data, {mode: 'live'});
  assert.equal(warm.oil.eta, 25);
  assert.equal(shift.rpm, null);
  assert.equal(shift.on, false);
  const expired = compute(data, {mode: 'live', current: {}});
  assert.equal(expired.warm.oil.eta, null);
  assert.equal(expired.shift.rpm, null);
});

test('Shift light à partir du seuil sélectionné et état réversible', () => {
  assert.equal(compute([{t: 0, rpm: 5999}]).shift.on, false);
  assert.equal(compute([{t: 0, rpm: 6000}]).shift.on, true);
  assert.deepEqual(compute([], {rpm: 5100, current: {rpm: 5700}}).shift,
    {target: 5100, rpm: 5700, on: true});
  assert.equal(compute([{t: 0, rpm: 6700}, {t: 1, rpm: 0}]).shift.on, false);
  assert.equal(compute([{t: 0, rpm: 6700}, {t: 1, rpm: null}]).shift.on, false);
  assert.equal(compute([{t: 0, rpm: Infinity}], {rpm: -1}).shift.target, 6000);
});

test('Chronos absents en direct, sans mode explicite et avant les passages', () => {
  for (const mode of [undefined, 'live', 'history', 'stopped', 'ble', 'enet']) {
    const {launch} = compute(sprint, {mode});
    assert.equal(launch.zeroTo100, null);
    assert.equal(launch.hundredTo200, null);
    assert.match(launch.reason, /simulation/);
  }
  assert.equal(compute(sprint, {...file, time: 4.9}).launch.zeroTo100, null);
  assert.equal(compute(sprint, {...file, time: 5.1}).launch.hundredTo200, null);
  assert.equal(compute([], file).launch.reason, 'Vitesse indisponible.');
});

test('Départ à la dernière vitesse nulle et passages interpolés', () => {
  const demo = [{t: -0.2, speed: 0}, {t: -0.1, speed: 0}, ...sprint];
  const {launch} = compute(demo, {mode: 'demo'});
  assert.equal(launch.zeroTo100.seconds, 5);
  assert.equal(launch.hundredTo200.seconds, 5);
  assert.equal(launch.zeroTo100.margin, 0.2);
  assert.equal(launch.hundredTo200.margin, 0.1);
  assert.equal(launch.reason, null);
  const irregular = series(71, i => ({t: i / 10, speed: 3 * i}));
  const {zeroTo100, hundredTo200} = compute(irregular, {mode: 'csv'}).launch;
  assert.equal(zeroTo100.seconds, 3.3333);
  assert.equal(hundredTo200.seconds, 3.3333);
  assert.ok(zeroTo100.margin > 0 && zeroTo100.margin <= 0.2);
  assert.ok(hundredTo200.margin > 0 && hundredTo200.margin <= 0.2);
});

test('Départ lancé, vitesse manquante, saut ou freinage ne fabriquent pas de chrono', () => {
  const rolling = compute(sprint.slice(5), file).launch;
  assert.equal(rolling.zeroTo100, null);
  assert.equal(rolling.hundredTo200.seconds, 5);
  const first = sprint.slice(0, 51);
  for (const run of [
    first.filter((_, i) => i <= 20 || i >= 24),
    first.map((r, i) => i === 31 ? {...r, speed: null} : r),
    first.map((r, i) => i === 31 ? {...r, speed: 170} : r),
    first.map((r, i) => i === 31 ? {...r, t: 3} : r),
    first.map(r => ({...r, t: 3 * r.t})),
    first.map(r => ({...r, speed: r.speed + (r.t > 2.3 && r.t < 2.7 ? -8 : 0)})),
  ]) {
    const {launch} = compute(run, file);
    assert.equal(launch.zeroTo100, null);
    assert.ok(launch.reason);
  }
});

test('Seules les vraies lectures de vitesse fixent la fréquence', () => {
  const sparse = sprint.map((r, i) => ({...r, captured: i % 5 === 0 ? r : {t: r.t, rpm: 1000}}));
  assert.match(compute(sparse, file).launch.reason, /0,25/);
  const exact = sprint.map(r => ({...r, t: r.t * 2.5}));
  assert.equal(compute(exact, file).launch.hundredTo200.seconds, 12.5);
});

test('Une session à plusieurs passages conserve dernier, meilleur et compteur', () => {
  const twice = [...sprint, ...sprint.map(r => ({...r, t: r.t * 1.5 + 15}))];
  const {launch} = compute(twice, {mode: 'file'});
  for (const ch of [launch.zeroTo100, launch.hundredTo200]) {
    assert.equal(ch.count, 2);
    assert.equal(ch.seconds, 7.5);
    assert.equal(ch.best, 5);
  }
});

test('Chronos impériaux avec interpolation en km/h et historique limité à trois passages',()=>{
 const run=series(111, i=>({t:i/10, speed:i*2}));
 const {launch}=compute(run, {...file, imperial:true});
 assert.equal(launch.zeroTo100.seconds,4.828);
 assert.equal(launch.hundredTo200.seconds,5.6327);
 const four=Array.from({length:4},(_,i)=>run.map(p=>({t:i*30+p.t*(1+i*.2),speed:p.speed}))).flat();
 const {zeroTo100}=compute(four,file).launch;
 assert.equal(zeroTo100.count,4);
 assert.deepEqual(zeroTo100.recent.map(v=>v.seconds),[8,7,6]);
});
