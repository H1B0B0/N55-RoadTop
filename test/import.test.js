/* Fixtures synthétiques. Aucun VIN ou relevé de véhicule. */
const test = require('node:test');
const assert = require('node:assert/strict');
require('../import.js');
const {parse} = globalThis.LogReader;

test('export du tableau de bord, zéro, valeurs absentes, bar absolu et bar relatif', () => {
  const csv = 't;oil;coolant;boost;rpm;speed;gearbox;iat;map;ambient\n' +
    '1.2;90;81;0.8;2580;60;68;21;1.74;0.94\n1.4;90;81;;0;0;;22;;';
  const log = parse(csv);
  assert.deepEqual(log.samples, [
    {t:0,oil:90,coolant:81,boost:0.8,rpm:2580,speed:60,gearbox:68,iat:21,map:1.74,ambient:0.94},
    {t:0.2,oil:90,coolant:81,boost:null,rpm:0,speed:0,gearbox:null,iat:22,map:null,ambient:null}
  ]);
  assert.equal(log.format,'CSV');
  assert.equal(log.duration,0.2);
  assert.deepEqual(log.warnings,[]);
});

test('MHD, BOM, métadonnées, psi, °F, mph, pression négative et cible ignorée', () => {
  const log = parse('\uFEFF#Encoding: UTF-8\r\n#VIN: DONNEE_PRIVEE\r\n' +
    'Time,Amb. pressure (PSI),Boost target (PSI),Boost (PSI),Coolant (*F),IAT (*F),Oil temp (*F),RPM (rpm),Speed (mph),Transmission temp (*F),MHD 6\r\n' +
    '1.100,14,30,-2,212,59,194,2250,60,158,0\r\n1.240,14,30,13,212,59,194,2400,64,158,0');
  assert.equal(log.format,'MHD');
  assert.equal(log.samples[0].boost,-0.1378951);
  assert.equal(log.samples[0].ambient,0.965266);
  assert.equal(log.samples[1].boost,0.8963184);
  assert.equal(log.samples[0].coolant,100);
  assert.equal(log.samples[0].oil,90);
  assert.equal(log.samples[0].gearbox,70);
  assert.equal(log.samples[0].iat,15);
  assert.equal(log.samples[0].speed,96.56064);
  assert.equal(log.samples[1].t,0.14);
  assert.doesNotMatch(JSON.stringify(log),/DONNEE_PRIVEE/);
});

test('BimmerLink large, vitesse réelle et régime distincts, unités absentes signalées', () => {
  const log = parse('Time,Engine speed,Actual speed,Coolant temperature,Oil temperature,Intake air temperature,Boost pressure\n0,860,0,45,36,19,1005');
  assert.equal(log.format,'BimmerLink');
  assert.deepEqual(log.fields,['oil','coolant','rpm','speed','iat']);
  assert.equal(log.samples[0].rpm,860);
  assert.equal(log.samples[0].speed,0);
  assert.equal(log.samples[0].boost,null);
  assert.equal(log.warnings.length,3);
});

test('BimmerLink long, consolidation par instant, pas de propagation des valeurs', () => {
  const log = parse('PID;SECONDS;VALUE;UNITS\nEngine RPM;1,5;780;rpm\nEngine oil temperature;1,5;86;°C\nCalculated boost;1,5;0,2;bar\nEngine RPM;1,6;800;rpm');
  assert.equal(log.format,'BimmerLink');
  assert.equal(log.samples.length,2);
  assert.equal(log.samples[0].rpm,780);
  assert.equal(log.samples[0].oil,86);
  assert.equal(log.samples[0].boost,0.2);
  assert.equal(log.samples[1].oil,null);
  assert.equal(log.samples[1].boost,null);
});

test('Français, ms, virgules décimales, accents, guillemets, noms de colonnes ambigus', () => {
  const log = parse('sep=;\nTemps (ms);Température de l’huile moteur (°C);Température du liquide de refroidissement (°C);Régime moteur (tr/min);Vitesse réelle (km/h);Température de l’air d’admission (°C);Température d’huile de boîte de vitesses (°C);Pression de suralimentation relative (bar);"Ignorer ; ici"\n' +
    '150;"93,1";81,3;1234;20;22;60;1,025;"guillemet ""ok"""\n190;93;81;1290;21;22;60;1,10;');
  assert.equal(log.duration,0.04);
  assert.deepEqual(log.samples[0],{t:0,oil:93.1,coolant:81.3,boost:1.025,rpm:1234,speed:20,gearbox:60,iat:22,map:null,ambient:null});
});

test('MAP et pression ambiante en absolu sans génération de boost fictif', () => {
  const log = parse('Time,Intake manifold absolute pressure (kPa),Ambient pressure (hPa),Boost pressure (bar),Boost target (bar),Oil pressure (bar),Ambient temperature (°C),Map slot,Boost (psia),Gear\n1,170,960,1.3,2,4,27,1,25,4');
  assert.deepEqual(log.fields,['map','ambient']);
  assert.equal(log.samples[0].map,1.7);
  assert.equal(log.samples[0].ambient,0.96);
  assert.equal(log.samples[0].boost,null);
  assert.equal(log.samples[0].oil,null);
  assert.match(log.warnings.join(' '),/ambiguë/);
});

test('double en-tête et séparateur tabulation', () => {
  const log = parse('Time\tOil temperature\tEngine speed\tSpeed\nms\t°F\trpm\tmph\n1000\t194\t2000\t50\n1300\t194\t2100\t51');
  assert.equal(log.duration,0.3);
  assert.equal(log.samples[0].oil,90);
  assert.equal(log.samples[0].speed,80.4672);
});

test('horloge avec passage de minuit, heure ISO avec fuseau et dates françaises', () => {
  assert.equal(parse('Heure;rpm\n23:59:59,800;1000\n00:00:00,100;1025').duration,0.3);
  assert.equal(parse('Time;rpm\n2026-03-22T13:00:00Z;1000\n2026-03-22T14:00:03+01:00;1000').duration,3);
  assert.equal(parse('Horodatage;rpm\n22/03/2026 13:00:59;1200\n22/03/2026 13:01:00;1300').duration,1);
});

test('lignes mal formées et valeurs partielles, tri temporel et doublons', () => {
  const log = parse('t;oil;rpm\n2;90;2600\n1;92;=1+1\nfoo;99;90\n4;0;0;0\n2;;2850\n3;NaN;2970');
  assert.deepEqual(log.samples.map(s => [s.t,s.oil,s.rpm]),[[0,92,null],[1,90,2850],[2,null,2970]]);
  assert.ok(log.warnings.length >= 3);
});

test('rejet explicite des fichiers vides, sans temps, sans mesure, mal encodés ou trop volumineux', () => {
  for (const csv of ['', 'oil;coolant\n90;100', 'Time;Gear\n1;4', 'Time;rpm\n2;NaN',
    'Time;Oil pressure (psi)\n0;45', 't;rpm\n1;"1234', 't;rpm\0', 'x'.repeat(16*1024*1024+1)]) {
    assert.throws(() => parse(csv), Error);
  }
});

test('BimmerLink long, priorité au temps écoulé et régime sans colonne unité', () => {
  const log = parse('TIME;SECONDS;PID;VALUE\n13:00:00;3.1;Engine RPM;700\n13:00:00;3.2;Engine RPM x1000;1.4');
  assert.equal(log.samples[0].rpm,700);
  assert.equal(log.samples[1].rpm,1400);
  assert.equal(log.duration,0.1);
});
