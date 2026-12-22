const test = require('node:test');
const assert = require('node:assert/strict');
const fixture = require('./display-fixture.js');

function key(ctx, target, key) {
  let handled = false;
  ctx.document.keydown({target, key, preventDefault() { handled = true; }});
  return handled;
}

function liveView() {
  const ui = fixture({native: true});
  ui.get('plug').click();
  ui.choice(/Vgate/);
  ui.choice(/Lancer/);
  return ui;
}

test('Menu du tableau de bord et touches de navigation', () => {
  const {tabs, get, ctx} = fixture();
  assert.deepEqual(tabs.map(b => b.dataset.tab), ['dials','boost','perf','graphs','session']);
  assert.match(get('clock').textContent, /^\d{2}:\d{2}$/);
  assert.equal(get('pageTitle').textContent, 'Affichages Sport');
  for (const button of tabs) {
    button.click();
    assert.equal(get(button.dataset.tab).hidden, false);
    assert.equal(tabs.filter(b => b.attributes['aria-pressed'] === 'true').length, 1);
    assert.equal(tabs.filter(b => !get(b.dataset.tab).hidden).length, 1);
  }
  assert.equal(key(ctx, tabs[4], 'ArrowDown'), true);
  assert.equal(get('dials').hidden, false);
  assert.equal(key(ctx, get('seek'), 'ArrowLeft'), false);
  assert.equal(key(ctx, tabs[0], 'ArrowUp'), true);
  assert.equal(get('session').hidden, false);
  get('source').click();
  assert.equal(key(ctx, tabs[4], 'ArrowRight'), false);
});

test('Le volet se replie sans interrompre une session', () => {
  const {ctx, get, advance} = fixture();
  const expanded = () => get('transport').attributes['aria-expanded'];
  assert.equal(expanded(), 'false');
  assert.equal(get('tray').hidden, true);
  get('transport').click();
  assert.equal(expanded(), 'true');
  advance(1000);
  assert.equal(key(ctx, get('seek'), 'Escape'), true);
  assert.equal(expanded(), 'false');
  advance(1000);
  assert.equal(get('time').textContent, '00:02');
});

test('Échelle brisée et index masqué en dehors des graduations', () => {
  const {ctx, get} = liveView();
  const dial = get('left');
  const pointer = dial.querySelector('.needle');
  assert.equal(pointer.style.display, 'none');
  for (const [oil, x, y] of [[20,111,288],[90,23,154],[160,111,20]]) {
    ctx.receiveOBD({data:{oil}});
    assert.equal(pointer.attributes.transform, 'translate('+x+' '+y+')');
    assert.equal(pointer.style.display, '');
    assert.equal(Number(dial.querySelector('.fill').attributes.y), y);
  }
  ctx.receiveOBD({data:{oil:-3}});
  assert.equal(pointer.style.display, 'none');
  assert.equal(dial.querySelector('.value').textContent, '-3');
});

test('Connexion et retour des données après cinq secondes de silence', () => {
  const {ctx, get, advance} = liveView();
  const name = () => get('source').querySelector('span').textContent;
  const dot = () => get('source').querySelector('i').style['--dot'];
  assert.equal(name(), 'Liaison…');
  ctx.receiveOBD({data:{oil:82}});
  const healthy = dot();
  assert.equal(name(), 'Vgate');
  advance(5000);
  assert.notEqual(dot(), healthy);
  assert.equal(name(), 'Signal perdu');
  ctx.receiveOBD({data:{rpm:902}});
  assert.equal(dot(), healthy);
  assert.equal(name(), 'Vgate');
  assert.equal(get('left').querySelector('.value').textContent, '—');
  assert.equal(get('tray').hidden, true);
  get('transport').click();
  get('disconnect').click();
  assert.equal(name(), 'Arrêt');
  assert.equal(get('tray').hidden, false);
});

test('La fermeture du diagnostic annule son attente en arrière-plan', () => {
  const {ctx, get, choice} = fixture({native:true});
  get('codes').click();
  choice(/Lire les défauts/);
  assert.equal(get('modal').open, true);
  ctx.document.hidden = true;
  ctx.document.visibilitychange();
  assert.equal(get('modal').open, false);
  assert.equal(ctx.N55Android.requests, 0);
  ctx.receiveOBD({codes:[]});
  assert.equal(get('modal').open, false);
});
