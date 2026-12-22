// Les raccourcis Android libèrent le Vgate avant le changement d’application.
// Aucun ordre d’actionneur ne transite par le lecteur de télémétrie.
function openExternalApp(mhd) {
  if (live) stopLive();
  close();
  try {
    if (mhd) window.N55Android.openMHD();
    else window.N55Android.openBimmerLink();
  } catch {
    showPopup('Raccourci indisponible', 'Vérifie la version de l’application Android N55.');
  }
}

function appLink(mhd) {
  const label = mhd ? 'MHD Flasher' : 'BimmerLink';
  if (native) {
    const hint = live ? 'Arrêter le relevé et continuer' : 'Application externe';
    choose('Ouvrir ' + label, hint, () => openExternalApp(mhd)).classList.add('primary');
    return;
  }

  if (live) {
    choose('Libérer la connexion', live.label, () => {
      stopLive();
      if (mhd) mhdMenu();
      else flapMenu();
    });
    return;
  }

  const appId = mhd ? 'com.mhd.flasher.fseries' : 'io.sgsoftware.bimmerlink';
  const link = document.createElement('a');
  link.textContent = label + ' sur Google Play ↗';
  link.className = 'external';
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.href = 'https://play.google.com/store/apps/details?id=' + appId;
  $('choices').append(link);
}

function flapMenu() {
  showPopup(
    'Clapets d’échappement',
    'Commande externe, position inconnue. Vérifie à l’arrêt que les clapets sont reliés au calculateur BMW. Une ligne avec son propre boîtier peut nécessiter sa télécommande.'
  );
  note('Avec le Vgate, quitte ta session de mesures, ouvre BimmerLink et connecte la voiture. Dans « Exhaust Flap », choisis l’ouverture si elle est proposée. Rétablis le mode d’origine après l’essai.');
  appLink(false);
  choose('MHD+', 'Clapets, cartographies et refroidissement', mhdMenu);
  choose('Sur le Road Top', 'Android Auto', roadTopFlaps);
}

function roadTopFlaps() {
  showPopup(
    'Clapets sur le Road Top',
    'Teste d’abord la commande dans BimmerLink sur le téléphone. Si elle fonctionne, l’extension Android Auto payante de BimmerLink donne accès aux clapets sur les configurations compatibles.'
  );
  note('N55 utilise la recopie AutoLink. Pour BimmerLink, repasse sur Android Auto depuis le menu du boîtier.');
  choose('Retour', 'Clapets', flapMenu);
}

const mhdTopics = [
  {
    label: 'Clapets',
    hint: 'Live Adjust',
    title: 'Clapets · MHD+',
    text: 'Avec une configuration MHD+ compatible, ouvre le menu Live Adjust dans MHD puis la commande d’échappement. Les modes proposés sont la gestion BMW, l’ouverture et la fermeture. Le calculateur peut rouvrir le clapet en charge.',
    warning: 'Le Vgate de cette configuration n’est pas confirmé pour MHD. Utilise uniquement un adaptateur pris en charge par MHD.'
  },
  {
    label: 'Cartographies',
    hint: 'Jusqu’à 4 emplacements',
    title: 'Cartographies · MHD+',
    text: 'Map Switch ne propose que les emplacements configurés lors de la préparation du moteur. Vérifie le carburant et les conditions propres à chaque cartographie dans MHD. Les jauges ne donnent aucune indication sur la sélection active.'
  },
  {
    label: 'Max Cooling',
    hint: 'Disponibilité à vérifier',
    title: 'Max Cooling',
    text: 'Cette commande existe sur certaines configurations MHD+. Vérifie sa présence dans Live Adjust pour ton calculateur. Un réglage de refroidissement intégré à la cartographie est une fonction distincte.'
  }
];

function showMhdTopic(topic) {
  showPopup(topic.title, topic.text);
  if (topic.warning) note(topic.warning);
  appLink(true);
  choose('Retour', 'MHD+', mhdMenu);
}

function mhdMenu() {
  showPopup(
    'MHD+ · N55',
    'Ces commandes exigent une cartographie MHD+ compatible déjà installée. Les choix et confirmations se font dans MHD. N55 ne connaît ni la cartographie active ni la position des clapets.'
  );
  appLink(true);
  for (const topic of mhdTopics) {
    choose(topic.label, topic.hint, () => showMhdTopic(topic));
  }
  choose('Retour', 'Clapets', flapMenu);
}

$('flap').onclick = flapMenu;

// Le service OBD 03 et la lecture continue ne partagent jamais une connexion.
let dtcJob = null;

function cancelCodes() {
  const job = dtcJob;
  if (!job) return;
  dtcJob = null;
  job.ctrl.abort();
  if (job.native) {
    try {
      window.N55Android.stop();
    } catch {
      // La WebView peut avoir perdu son pont natif pendant la fermeture.
    }
  }
}

function validCode(code) {
  return typeof code === 'string' && /^[PCUB][0-3][0-9A-F]{3}$/.test(code);
}

function renderConfirmedCodes(list) {
  const suffix = list.length === 1 ? '' : 's';
  const summary = list.length
    ? `${list.length} code${suffix} reçu${suffix} du moteur.`
    : 'Le moteur a répondu et ne signale aucun défaut OBD confirmé.';

  showPopup('Défauts confirmés · moteur', summary);
  for (const code of list) {
    const line = document.createElement('p');
    line.className = 'code';
    line.textContent = code;
    $('choices').append(line);
  }
  note('Service OBD 03, calculateur moteur uniquement. Les défauts en attente, les autres calculateurs et les codes spécifiques BMW ne sont pas couverts.');
}

function showCodes(job, list, error) {
  // Ignorer toute réponse tardive après annulation ou nouvelle demande.
  if (dtcJob !== job) return;
  dtcJob = null;
  if (error || !Array.isArray(list) || !list.every(validCode)) {
    showPopup('Lecture impossible', error || 'Réponse du moteur incomplète.');
  } else {
    renderConfirmedCodes(list);
  }
  choose('Retour', 'Diagnostic', diagnostic);
}

async function readCodes() {
  if (live || dtcJob) return;
  const job = {native, ctrl: new AbortController()};
  dtcJob = job;
  showPopup('Lecture des défauts', 'Attente de la réponse du moteur. Aucun défaut ne sera effacé.');
  choose('Annuler', 'Fermer la connexion', close);

  try {
    if (native) {
      // Le pont renvoie le résultat à window.receiveOBD de façon asynchrone.
      window.N55Android.readCodes();
      return;
    }
    const codes = await BleObd.readCodes({signal: job.ctrl.signal});
    showCodes(job, codes);
  } catch (error) {
    const message = error?.name === 'NotFoundError'
      ? 'Aucun adaptateur sélectionné.'
      : String(error?.message || 'Connexion impossible.');
    showCodes(job, null, message);
  }
}

function diagnostic() {
  showPopup(
    'Diagnostic moteur',
    'Lecture ponctuelle des défauts OBD confirmés via le Vgate. À l’arrêt, mets le contact et ferme toute autre application OBD. Aucun effacement.'
  );
  if (live) {
    choose('Terminer le relevé', live.label, () => {
      stopLive();
      diagnostic();
    });
    return;
  }

  if (native || (window.isSecureContext && navigator.bluetooth?.requestDevice)) {
    note(native
      ? 'Utilise le périphérique ANDROID-VLINK déjà associé.'
      : 'Choisis l’interface BLE du Vgate, généralement IOS-Vlink. Cette lecture interroge la voiture même si le tableau de bord affiche la démo.');
    const hint = native ? 'Vgate · Bluetooth' : 'Vgate · BLE';
    choose('Lire les défauts', hint, readCodes).classList.add('primary');
  } else {
    note('Cette fenêtre ne propose pas Web Bluetooth. Ouvre la page dans Chrome avec Bluetooth disponible ou utilise la version Android compilée.');
  }
  choose('Autres calculateurs', 'BimmerLink', () => {
    showPopup('Diagnostic BMW', 'BimmerLink propose le diagnostic de calculateurs supplémentaires selon les équipements connectés.');
    appLink(false);
    choose('Retour', 'Diagnostic', diagnostic);
  });
}

$('modal').addEventListener('cancel', cancelCodes);
$('codes').onclick = diagnostic;

// Les repères de performance sont indépendants des alertes de température.
const targetStorageKey = 'n55.targets.2';
const targets = {oil: 85, coolant: 75, gearbox: 40, rpm: 6000};
const ranges = {
  oil: [70, 75, 80, 85, 90, 95, 100],
  coolant: [60, 65, 70, 75, 80, 85, 90, 95],
  gearbox: [30, 35, 40, 45, 50, 55, 60],
  rpm: Array.from({length: 36}, (_, i) => 3500 + 100 * i)
};
const warmKeys = {warmOil: 'oil', warmCoolant: 'coolant', warmGearbox: 'gearbox'};
let imperial = false;
const lastPassages = {};

function restoreTargets() {
  try {
    const prefs = JSON.parse(localStorage.getItem(targetStorageKey));
    for (const key of Object.keys(targets)) {
      if (ranges[key].includes(prefs?.[key])) targets[key] = prefs[key];
    }
  } catch {
    // Conserver les valeurs par défaut si le stockage est illisible ou bloqué.
  }
}

function setTarget(key, value) {
  targets[key] = value;
  try {
    localStorage.setItem(targetStorageKey, JSON.stringify(targets));
  } catch {
    // Le réglage reste utilisable pendant la session.
  }
  close();
  draw();
}

function targetMenu(key) {
  showPopup(short(key) + ' · repère', 'Valeur d’affichage personnalisable. Ce repère ne définit aucune limite mécanique.');
  for (const value of ranges[key]) {
    const active = value === targets[key];
    const label = fmt(value, key) + ' ' + names[key][1];
    choose(label, active ? 'Actuel' : '', () => setTarget(key, value), active);
  }
}

function sprintModeMenu() {
  showPopup('Unités de performance', 'Les chronos utilisent la vitesse du fichier, convertie si nécessaire.');
  for (const useMiles of [false, true]) {
    const active = useMiles === imperial;
    const label = useMiles ? '0–60 et 60–130 mph' : '0–100 et 100–200 km/h';
    choose(label, active ? 'Actuel' : '', () => {
      imperial = useMiles;
      close();
      drawPerformance();
    }, active);
  }
}

function secondsLabel(value) {
  return value.toFixed(2).replace('.', ',') + ' s';
}

function marginLabel(value) {
  // Arrondir par excès pour ne jamais sous-estimer la marge de lecture.
  return secondsLabel(Math.ceil(value * 100) / 100);
}

function showPassages(id) {
  const {label, r: result} = lastPassages[id];
  const info = result
    ? 'Les trois derniers passages sont classés du plus récent au plus ancien. La marge correspond à la cadence de lecture.'
    : $('timingNote').textContent;
  showPopup(label, info);
  if (result) {
    for (const [i, pass] of result.recent.entries()) {
      note(`Passage ${result.count - i} · ${secondsLabel(pass.seconds)} ± ${marginLabel(pass.margin)}`);
    }
  }
  choose('Unités et plages', 'Modifier', sprintModeMenu);
}

function warmStatus(measure) {
  if (measure.value == null) return 'Indisponible';
  if (measure.reached) return 'Repère atteint';
  if (ok(measure.eta)) return 'Encore ≈ ' + clock(Math.ceil(measure.eta));
  return 'Encore ' + Math.ceil(measure.delta) + ' °C';
}

function drawWarmup(warm) {
  for (const [id, key] of Object.entries(warmKeys)) {
    const measure = warm[key];
    const level = clamp(100 * (measure.value ?? 0) / measure.target, 0, 100);
    const node = $(id);
    node.innerHTML = `<span>${short(key)}</span><strong>${fmt(measure.value, key)} °C</strong>`
      + `<i></i><small>${warmStatus(measure)} · repère ${measure.target} °C</small>`;
    node.style.setProperty('--level', level + '%');
  }
}

function drawShiftLights(shift, unit) {
  const leds = $('revLeds');
  leds.innerHTML = Array.from({length: 12}, (_, i) => {
    const lit = (shift.rpm || 0) >= shift.target * (i + 1) / 12;
    return `<i class="${lit ? 'lit' : ''}"></i>`;
  }).join('');
  leds.classList.toggle('hit', shift.on);
  $('revs').textContent = fmt(shift.rpm, 'rpm');
  $('revMark').textContent = 'Repère · ' + fmt(shift.target, 'rpm') + ' tr/min';

  const speed = ok(current.speed) ? current.speed / (imperial ? 1.609344 : 1) : null;
  const hint = live ? 'Lecture OBD intermittente. Décalage possible.' : 'Appuie pour régler le témoin.';
  $('revHint').textContent = `${fmt(speed, 'speed')} ${unit} · ${hint}`;
}

function drawSprint(id, label, result) {
  lastPassages[id] = {label, r: result};
  const time = result ? secondsLabel(result.seconds) : '—';
  const details = result
    ? `<small>± ${marginLabel(result.margin)} · meilleur ${secondsLabel(result.best)}</small>`
    : '';
  $(id).innerHTML = `<span>${label}</span><b>${time}</b>${details}`;
}

function drawPerformance() {
  const {warm, shift, launch} = Perf.compute(data, {
    ...targets, mode: source, time: t, current, imperial
  });
  const unit = imperial ? 'mph' : 'km/h';
  drawWarmup(warm);
  drawShiftLights(shift, unit);
  $('sprintMode').textContent = 'Chronos · ' + unit + ' ⌄';
  drawSprint('sprint1', imperial ? '0–60 mph' : '0–100 km/h', launch.zeroTo100);
  drawSprint('sprint2', imperial ? '60–130 mph' : '100–200 km/h', launch.hundredTo200);

  const prefix = source === 'demo' || meta.simulated ? 'Simulation · ' : '';
  const message = launch.reason || 'Marge liée à la cadence de lecture, hors précision du capteur.';
  $('timingNote').textContent = prefix + message;
}

restoreTargets();
for (const [id, key] of Object.entries(warmKeys)) $(id).onclick = () => targetMenu(key);
$('rev').onclick = () => targetMenu('rpm');
$('sprintMode').onclick = sprintModeMenu;
for (const id of ['sprint1', 'sprint2']) $(id).onclick = () => showPassages(id);

// Les photos restent en mémoire sur cet appareil, sans synchronisation.
const originalCar = $('car').src;
const originalAlt = $('car').alt;
let selectedPhoto;

function restoreCarPhoto() {
  $('car').src = originalCar;
  $('car').alt = originalAlt;
  URL.revokeObjectURL(selectedPhoto);
  selectedPhoto = null;
  close();
}

function personalize() {
  showPopup(
    'Ta M135i',
    'Choisis une vue de trois quarts de ta F20. Une image détourée au format PNG s’intègre le mieux. La photo reste sur l’appareil jusqu’au prochain chargement de la page.'
  );
  choose('Choisir une image', 'PNG, JPEG ou WebP', () => {
    close();
    $('photo').click();
  });
  if (selectedPhoto) choose('Rétablir l’illustration', 'Gris anthracite', restoreCarPhoto);
}

async function changeCarPhoto(event) {
  const input = event.target;
  const file = input.files[0];
  input.value = '';
  if (!file) return;
  if (file.size > 12 * 1024 * 1024 || !['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
    showPopup('Photo non reconnue', 'Sélectionne un PNG, JPEG ou WebP de 12 Mio maximum.');
    return;
  }

  const url = URL.createObjectURL(file);
  const preview = new Image();
  preview.src = url;
  try {
    // Préserver l’image actuelle tant que le nouveau fichier n’a pas été décodé.
    await preview.decode();
    if (selectedPhoto) URL.revokeObjectURL(selectedPhoto);
    selectedPhoto = url;
    $('car').src = url;
    $('car').alt = 'Photo personnelle de la M135i';
  } catch {
    URL.revokeObjectURL(url);
    showPopup('Image illisible', 'Essaie une autre photo.');
  }
}

$('photo').onchange = changeCarPhoto;
