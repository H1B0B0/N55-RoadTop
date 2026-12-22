/* Dans la fermeture de l'affichage. Aucune commande vers le véhicule. */
const {drawBoost, checkHeat} = (() => {
  const panel = $('boost'), grid = $('boostGrid'), banner = $('heatAlert');
  const storageKey = 'n55.gauges.v2';
  const base = ['oil','coolant','gearbox','rpm','speed','iat','boost','map','relative'];
  const formats = {
    view: ['Barres','Cercles'],
    temperature: ['°C','°F'],
    pressure: ['bar','psi','kPa'],
    speed: ['km/h','mph']
  };
  const makeDefaults = () => ({slots:base.slice(),view:'Barres',temperature:'°C',pressure:'bar',speed:'km/h'});
  let prefs = makeDefaults(), stored = false;
  try {
    const saved = JSON.parse(window.localStorage.getItem(storageKey));
    if (saved && typeof saved === 'object') {
      for (const [k,v] of Object.entries(formats)) if (v.includes(saved[k])) prefs[k] = saved[k];
      if (Array.isArray(saved.slots) && saved.slots.length === 9 &&
          new Set(saved.slots).size === 9 && saved.slots.every(k => labels.includes(k)))
        prefs.slots = saved.slots.slice();
    }
    stored = true;
  } catch (_) {} // Les préférences restent utilisables sans stockage local.
  function remember() {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(prefs));
      stored = true;
    } catch (_) { stored = false; }
  }

  // Les seuils sonores et visuels ne vivent que le temps de l'ouverture.
  const heat = {oil:null,coolant:null}, latched = new Set();
  const heatLabel = {oil:'Huile moteur',coolant:'Liquide de refroidissement'};
  let audio = null, sound = false, previousSession = null;
  const caption = {
    oil:'Huile moteur',coolant:'Liquide refroid.',gearbox:'Huile de boîte',
    iat:'Air admis',boost:'Turbo relatif',map:'MAP abs.',relative:'Δ collecteur',
    ambient:'Atmosphère'
  };
  const numbers = [0,1,2].map(n => new Intl.NumberFormat('fr-FR',{
    minimumFractionDigits:n,maximumFractionDigits:n
  }));
  function renderValue(key, value) {
    let n = value, unit = names[key][1], decimals = 0;
    if (unit === '°C') {
      unit = prefs.temperature;
      if (unit === '°F') n = value * 1.8 + 32;
    } else if (unit === 'bar') {
      unit = prefs.pressure;
      decimals = unit === 'bar' ? 2 : unit === 'psi' ? 1 : 0;
      n = value * ({bar:1, psi:14.503773773, kPa:100})[unit];
    } else if (unit === 'km/h') {
      unit = prefs.speed;
      if (unit === 'mph') n = value / 1.609344;
    }
    const text = ok(value) && ok(n) ? numbers[decimals].format(n) : '—';
    return {text,unit,full:text+' '+unit};
  }

  // Boutons créés une fois, les mises à jour préservent le focus.
  const slots = base.map((_,i) => {
    const b = document.createElement('button');
    b.className = 'boostCell';
    b.innerHTML = '<small></small><strong><b></b> <span></span></strong><i aria-hidden="true"></i>'
      + '<svg viewBox="0 0 100 100" aria-hidden="true">'
      + '<circle class="bcTrack" cx="50" cy="50" r="42" pathLength="100" stroke-dasharray="75 100"/>'
      + '<circle class="bcArc" cx="50" cy="50" r="42" pathLength="100"/>'
      + '<circle class="bcNotches" cx="50" cy="50" r="34" pathLength="100" stroke-dasharray=".65 5.6"/>'
      + '</svg>';
    b.onclick = () => changeSlot(i);
    grid.append(b);
    return {b, label:b.querySelector('small'), number:b.querySelector('b'),
      unit:b.querySelector('span'), arc:b.querySelector('.bcArc')};
  });
  function drawBoost() {
    const round = prefs.view === 'Cercles';
    grid.classList.toggle('circles',round);
    panel.setAttribute('data-units', [prefs.temperature,prefs.pressure,prefs.speed].join('   /   '));
    slots.forEach(({b,label,number,unit,arc}, i) => {
      const k = prefs.slots[i], v = current[k], [, ,lo,hi] = names[k];
      const shown = renderValue(k,v);
      const ratio = ok(v) && hi > lo ? clamp((v-lo)/(hi-lo),0,1) : 0;
      label.textContent = caption[k] || short(k);
      number.textContent = shown.text;
      unit.textContent = shown.unit;
      b.classList.toggle('empty', !ok(v));
      b.classList.toggle('longValue', shown.text.length > 5);
      b.style.setProperty('--reading', (100*ratio).toFixed(2)+'%');
      arc.setAttribute('stroke-dasharray', (75*ratio).toFixed(2)+' 100');
      b.setAttribute('aria-label', names[k][0]+' · '+(ok(v) ? shown.full : 'indisponible')+' · Changer');
    });
  }
  function changeSlot(i) {
    showPopup('Jauge '+(i+1),'Choisis un capteur. Deux jauges échangent leur place si le capteur est déjà affiché.');
    for (const k of labels) choose(names[k][0],renderValue(k,current[k]).full,() => {
      const old = prefs.slots.indexOf(k);
      if (old >= 0) prefs.slots[old] = prefs.slots[i];
      prefs.slots[i] = k;
      remember(); close(); drawBoost();
    },prefs.slots[i] === k);
    note('Δ collecteur = MAP absolue moins pression atmosphérique. Le turbo relatif vient d’un canal distinct du relevé.');
  }
  function formatChoice(key,title) {
    showPopup(title);
    for (const option of formats[key]) choose(option,option === prefs[key] ? 'Sélectionné' : '',() => {
      prefs[key] = option;
      remember(); drawBoost(); checkHeat(); settings();
    },option === prefs[key]);
    choose('Retour','Réglages',settings);
  }
  function limitChoice(key) {
    showPopup(heatLabel[key],'Alerte à partir du seuil personnel choisi. Ces repères ne remplacent pas les alertes BMW.');
    const set = n => { heat[key]=n; latched.delete(key); checkHeat(); settings(); };
    choose('Désactivée','',() => set(null),heat[key] == null);
    for (let n=90;n<=(key==='oil'?155:135);n+=5) {
      const value = n;
      choose(renderValue(key,n).full,prefs.temperature === '°F' ? n+' °C' : '',() => set(value),heat[key]===n);
    }
    choose('Retour','Réglages',settings);
  }
  function chirp() {
    if (!audio || audio.state !== 'running') return;
    try {
      const tone = audio.createOscillator(), gain = audio.createGain(), now = audio.currentTime;
      tone.frequency.value = 760;
      gain.gain.setValueAtTime(0,now);
      gain.gain.linearRampToValueAtTime(.055,now+.015);
      gain.gain.linearRampToValueAtTime(0,now+.23);
      tone.connect(gain); gain.connect(audio.destination);
      tone.start(now); tone.stop(now+.24);
    } catch (_) { sound=false; }
  }
  async function toggleSound() {
    if (sound) { sound=false; settings(); return; }
    try {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!audio) audio = new Audio();
      await audio.resume();
      if (audio.state !== 'running') throw Error();
      sound=true; chirp();
      if (!sound) throw Error();
      settings();
    } catch (_) {
      sound=false;
      showPopup('Son indisponible','Le navigateur n’a pas autorisé le son. L’alerte visuelle reste disponible.');
      choose('Retour','Réglages',settings);
    }
  }
  function settings() {
    showPopup('Réglages des jauges');
    for (const [key,label] of Object.entries({view:'Présentation',temperature:'Température',pressure:'Pression',speed:'Vitesse'}))
      choose(label,prefs[key],() => formatChoice(key,label));
    note('Les unités s’appliquent aux neuf jauges. '+(stored?'Ces préférences sont locales.':'Le stockage local est indisponible.'));
    for (const key of Object.keys(heat))
      choose('Alerte · '+(key==='oil'?'huile moteur':'liquide'),heat[key] == null?'Désactivée':renderValue(key,heat[key]).full,() => limitChoice(key));
    choose('Son des alertes',sound?'Activé':'Désactivé',toggleSound);
    note('Alertes en direct uniquement, jusqu’à la fermeture de la page. L’activation du son joue une note de test.');
    choose('Réinitialiser les jauges','Valeurs par défaut',() => {
      prefs=makeDefaults(); heat.oil=heat.coolant=null; sound=false;
      remember(); drawBoost(); checkHeat(); close();
    });
  }
  $('boostPrefs').onclick = settings;
  function checkHeat() {
    if (previousSession !== live || !live || source !== 'live') {
      latched.clear(); previousSession=live;
    }
    const messages = [];
    let play = false;
    if (live && source === 'live') {
      // current est l'instantané du tableau de bord, déjà purgé des données périmées.
      for (const key of Object.keys(heat)) {
        const value = current[key], limit = heat[key];
        if (!ok(value) || limit == null) { latched.delete(key); continue; }
        if (value >= limit) {
          messages.push((key==='oil'?'Huile':'Liquide')+' '+renderValue(key,value).full);
          if (!latched.has(key)) play = true;
          latched.add(key);
        } else if (value <= limit - 2) latched.delete(key);
      }
    }
    const text = messages.length ? 'Seuil atteint  ·  '+messages.join('  /  ') : '';
    if (banner.textContent !== text) banner.textContent = text;
    banner.hidden = !messages.length;
    if (play && sound) chirp();
  }
  return {drawBoost,checkHeat};
})();
