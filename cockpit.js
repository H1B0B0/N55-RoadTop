// Commandes communes à la page, au MMI en recopie et à la WebView.
const titles = Object.freeze({
  dials: 'Affichages Sport',
  boost: 'Jauges moteur',
  perf: 'Performances',
  graphs: 'Courbes',
  session: 'Session'
});

function setTray(open) {
  $('tray').hidden = !open;
  $('transport').setAttribute('aria-expanded', String(open));
}

function syncTray() {
  const hasMonitor = !$('monitor').hidden;
  $('transport').setAttribute('aria-label', hasMonitor ? 'État de la connexion' : 'Lecture et fichiers');
  $('transport').title = hasMonitor ? 'État de la connexion' : 'Lecture et fichiers';
  $('transport').classList.toggle('monitor', hasMonitor);
  setTray(['stopped', 'history', 'file'].includes(source));
}

$('transport').onclick = () => setTray($('tray').hidden);
$('fold').onclick = () => {
  setTray(false);
  $('transport').focus();
};

function updateClock() {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  $('clock').textContent = hh + ':' + mm;
}
updateClock();

function updateConnectionStatus() {
  const ready = data.length > 0;
  const valid = ready && Object.values(current).some(ok);
  const colour = !ready ? '#ffc25e' : valid ? '#59ddc1' : '#ff5856';
  const label = !ready ? 'Liaison…' : valid ? live.label : 'Signal perdu';
  $('source').querySelector('i').style.setProperty('--dot', colour);
  $('source').querySelector('span').textContent = label;
  $('state').textContent = ready
    ? clock(t) + '  ·  ' + (valid ? 'Lecture seule' : 'Signal perdu')
    : 'Connexion en cours…';
}

function tab(id) {
  if (!Object.hasOwn(titles, id)) return;
  active = id;
  $('pageTitle').textContent = titles[id];
  for (const button of qa('[data-tab]')) {
    const selected = button.dataset.tab === id;
    $(button.dataset.tab).hidden = !selected;
    button.setAttribute('aria-pressed', String(selected));
  }
  draw();
}

for (const button of qa('[data-tab]')) {
  button.onclick = () => tab(button.dataset.tab);
}

function onKeyDown(event) {
  const { key, target } = event;
  if (event.altKey || event.ctrlKey || event.metaKey || $('modal').open) return;
  if (key === 'Escape' && !$('tray').hidden) {
    $('fold').click();
    event.preventDefault();
    return;
  }
  if (target.tagName === 'INPUT') return;
  const previous = key === 'ArrowLeft' || (target.dataset?.tab && key === 'ArrowUp');
  const next = key === 'ArrowRight' || (target.dataset?.tab && key === 'ArrowDown');
  if (previous || next) {
    const tabs = qa('[data-tab]');
    const index = tabs.findIndex(button => button.dataset.tab === active);
    const button = tabs[(index + (previous ? -1 : 1) + tabs.length) % tabs.length];
    button.click();
    button.focus();
    event.preventDefault();
  } else if (key === ' ' && !live && source !== 'stopped' && target.tagName !== 'BUTTON') {
    event.preventDefault();
    $('play').click();
  }
}
document.addEventListener('keydown', onKeyDown);
