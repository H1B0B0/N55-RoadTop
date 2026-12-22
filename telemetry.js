// Same sample lifetime for the device view and a replay of a raw OBD journal.
const EXPIRY_MS = 5000;
const LIVE_LIMIT_MS = 15 * 60 * 1000;
const SENSOR_KEYS = ['oil', 'coolant', 'rpm', 'speed', 'map', 'ambient', 'iat'];

async function api(path, body = {}, signal) {
  const answer = await fetch('/' + path, {
    method: 'POST',
    headers: {'Content-Type': 'application/json', 'X-N55': '1'},
    body: JSON.stringify(body),
    cache: 'no-store',
    signal,
    keepalive: path === 'stop'
  });
  const result = await answer.json();
  if (result.error || !answer.ok) throw Error(result.error || 'Erreur du lecteur ENET.');
  return result;
}

function liveSnapshot(now) {
  const row = {};
  for (const key of SENSOR_KEYS) {
    if (now - seen[key] < EXPIRY_MS) row[key] = lastValues[key];
  }
  return derive(row);
}

function acceptReading(job, values) {
  // Reject late responses from the previous adapter, even during reconnection.
  if (job !== live || job.ctrl.signal.aborted || !values) return;
  const now = performance.now();
  const part = {};
  for (const key of SENSOR_KEYS) {
    if (!ok(values[key])) continue;
    part[key] = lastValues[key] = values[key];
    seen[key] = now;
  }
  if (Object.keys(part).length === 0) return;

  job.since ??= now;
  const elapsed = (now - job.since) / 1000;
  t = duration = Math.max(data.length ? duration + 0.00001 : 0, elapsed);
  // Only keep the raw channels in the export. The dashboard can carry a
  // recent value forward, but the logger must never invent a second sample.
  const point = {t, ...liveSnapshot(now), captured: {t, ...part}};
  previous = null;
  data.push(point);
  accumulate(point);
  if (data.length === 1) configure();
  draw();
}

async function pollEnet(job, host) {
  const {signal} = job.ctrl;
  await api('start', {host}, signal);
  job.started = true;
  while (!signal.aborted) {
    const {rows} = await api('poll', {}, signal);
    for (const row of rows) acceptReading(job, row);
    await new Promise(resolve => setTimeout(resolve, 240));
  }
}

async function startLive(kind, host) {
  if (live || dtcJob) return;
  if (data.length) previous = {data, source, meta, t, face: {...face}};

  const job = {
    kind,
    ctrl: new AbortController(),
    label: kind === 'enet' ? 'ENET' : 'Vgate',
    since: null,
    started: false
  };
  live = job;
  paused = true;
  source = 'live';
  data = [];
  stats = {};
  lastValues = {};
  seen = {};
  t = duration = 0;
  meta = {title: kind === 'enet' ? 'BMW ENET' : 'Vgate iCar Pro', warnings: []};
  pickInitial(true);
  configure();
  tab('dials');
  job.timer = setTimeout(() => {
    if (job === live) stopLive('Arrêt automatique après 15 minutes.');
  }, LIVE_LIMIT_MS);

  try {
    if (kind === 'android') {
      window.N55Android.start();
      return;
    }
    if (kind === 'ble') {
      await BleObd.run({signal: job.ctrl.signal, onData: values => acceptReading(job, values)});
    } else {
      await pollEnet(job, host);
    }
    if (live === job) stopLive('Lecture interrompue.');
  } catch (error) {
    if (live !== job) return;
    stopLive(error.name === 'TypeError'
      ? 'Liaison indisponible. Vérifie le lecteur et la connexion locale.'
      : error.message);
  }
}

window.receiveOBD = event => {
  if (!event) return;
  if (event.handoffError) {
    showPopup('Application indisponible', event.handoffError);
    choose('Retour aux clapets', '', flapMenu);
    return;
  }
  if (dtcJob?.native && (event.codesError || event.error || Array.isArray(event.codes))) {
    showCodes(dtcJob, event.codes, event.codesError || event.error);
    return;
  }
  if (live?.kind !== 'android') return;
  if (event.error) stopLive(event.error);
  else if (event.data) acceptReading(live, event.data);
};

function stopLive(reason) {
  const job = live;
  if (!job) return;
  live = null;
  clearTimeout(job.timer);
  job.ctrl.abort();
  if (job.kind === 'enet' && job.started) api('stop').catch(() => {});
  if (job.kind === 'android') {
    try {
      window.N55Android.stop();
    } catch {
      reason = 'Vérifie la déconnexion du Vgate avant de changer d’application.';
    }
  }
  source = 'stopped';
  paused = true;
  seen = {};
  lastValues = {};
  meta.warnings = reason ? [reason] : [];
  configure();
  draw();
  if (reason) {
    showPopup('Lecture arrêtée', reason);
    choose('Sources disponibles', '', sources);
  }
}

$('disconnect').onclick = () => {
  if (live) {
    stopLive();
  } else if (previous) {
    const was = previous;
    load(was.data, was.source === 'stopped' ? 'history' : was.source, was.meta);
    Object.assign(face, was.face);
    resetDials();
    jump(was.t);
  } else if (data.length) {
    load(data, 'history', meta);
  }
};

window.addEventListener('pagehide', () => {
  if (dtcJob) close();
  stopLive();
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) return;
  if (dtcJob) close();
  if (live && live.kind !== 'android') stopLive('Lecture suspendue en arrière-plan.');
  if (!live) {
    paused = true;
    playerIcon();
  }
});
