// Dashboard state and small, shared components.
let active = 'dials';
let data = [], meta = {}, stats = {}, current = {};
let source = 'demo', previous = null;
let live = null, seen = {}, lastValues = {};
let t = 0, duration = 0, rate = 1, paused = false;
let last = performance.now(), lastRender = -1;
let warningTimer;

function tell(message) {
  const toast = $('toast');
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(warningTimer);
  warningTimer = setTimeout(() => { toast.hidden = true; }, 5000);
}

function showPopup(title, info = '') {
  const dialog = $('modal');
  $('heading').textContent = title;
  $('choices').replaceChildren();
  if (info) note(info);
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
}

function note(message) {
  const paragraph = document.createElement('p');
  paragraph.textContent = message;
  $('choices').append(paragraph);
}

function choose(title, subtitle, action, selected = false) {
  const button = document.createElement('button');
  const label = document.createElement('b');
  const detail = document.createElement('small');
  label.textContent = title;
  detail.textContent = subtitle;
  button.append(label, detail);
  button.classList.toggle('selected', selected);
  button.onclick = action;
  $('choices').append(button);
  return button;
}

function close() {
  cancelCodes();
  $('modal').close();
}

$('close').onclick = close;
$('modal').addEventListener('click', event => {
  if (event.target !== $('modal')) return;
  const {left, top, right, bottom} = event.target.getBoundingClientRect();
  const {clientX: x, clientY: y} = event;
  if (x < left || x > right || y < top || y > bottom) close();
});

const pairs = {
  left: 'right', right: 'left',
  miniA: 'miniB', miniB: 'miniA',
  lineA: 'lineB', lineB: 'lineA'
};

function metrics(id) {
  showPopup('Choisir la mesure',
    'Un tiret indique une valeur absente. Δ collecteur correspond à la pression absolue du collecteur moins la pression atmosphérique.');
  for (const key of labels) {
    const value = fmt(current[key], key) + ' ' + names[key][1];
    choose(names[key][0], value, () => {
      const other = pairs[id];
      if (face[other] === key) face[other] = face[id];
      face[id] = key;
      close();
      resetDials();
      draw();
    }, key === face[id]);
  }
}
for (const id of Object.keys(pairs)) $(id).onclick = () => metrics(id);

function derive(row) {
  row.relative = ok(row.map) && ok(row.ambient) ? row.map - row.ambient : null;
  return row;
}

function accumulate(row) {
  for (const key of labels) {
    const value = row[key];
    if (!ok(value)) continue;
    const [lowest, highest] = stats[key] || [value, value];
    stats[key] = [Math.min(lowest, value), Math.max(highest, value)];
  }
}

function pickInitial(partial = false) {
  const order = partial
    ? ['oil', 'coolant', 'rpm', 'relative']
    : ['oil', 'coolant', 'rpm', 'boost', 'relative', 'iat', 'speed', 'gearbox', 'map', 'ambient'];
  const present = partial ? order : order.filter(key => stats[key]);
  const unique = [...new Set([...present, ...order, ...labels])];
  [face.left, face.right, face.miniA, face.miniB] = unique;
  face.lineA = face.left;
  face.lineB = face.right;
  resetDials();
}

function load(records, kind, info) {
  if (live || !records.length) return;
  previous = null;
  data = records;
  source = kind;
  meta = info;
  stats = {};
  for (const row of data) accumulate(derive(row));
  duration = data[data.length - 1].t;
  t = 0;
  rate = 1;
  last = performance.now();
  paused = !duration || kind !== 'demo' || matchMedia('(prefers-reduced-motion: reduce)').matches;
  pickInitial();
  configure();
  tab('dials');
}

function configure() {
  const isLive = Boolean(live);
  const stopped = source === 'stopped';
  if (!isLive) {
    const tags = {
      demo: ['Démo', '#ff984e'],
      file: [meta.simulated ? 'CSV démo' : 'Relecture', '#75baff'],
      history: ['Historique', '#75baff'],
      stopped: ['Arrêt', '#ff6464']
    };
    const [label, colour] = tags[source];
    $('source').querySelector('span').textContent = label;
    $('source').querySelector('i').style.setProperty('--dot', colour);
  }
  $('open').hidden = isLive || native;
  $('save').hidden = native || isLive || !data.length;
  $('plug').hidden = isLive;
  $('player').hidden = isLive || stopped;
  $('monitor').hidden = !$('player').hidden;
  syncTray();
  $('state').textContent = stopped ? 'Lecture arrêtée' : 'Connexion en cours…';
  $('disconnect').textContent = isLive ? 'Déconnecter' : previous ? 'Session précédente' : 'Revoir le relevé';
  $('disconnect').hidden = stopped && !data.length && !previous;
  $('seek').max = duration;
  $('duration').textContent = clock(duration);
  for (const id of ['play', 'seek', 'rate']) $(id).disabled = !duration;
  $('rate').textContent = '×' + String(rate).replace('.', ',');
  playerIcon();
  $('modeTitle').textContent = {
    demo: 'Données simulées', file: meta.format || 'CSV', live: 'Lecture seule',
    stopped: 'Liaison fermée', history: 'Relecture locale'
  }[source];
  $('sessionName').textContent = meta.title;
  $('warnings').textContent = (meta.warnings || []).join(' ');
  if (isLive || stopped) {
    $('warnings').textContent += ' Mesures OBD standard uniquement. Un tiret indique une valeur absente ou expirée.';
  }
}
