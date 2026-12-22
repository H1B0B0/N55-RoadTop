// Échelle brisée symétrique. Le tracé, les graduations et l'index partagent
// la même interpolation. Une valeur hors plage reste affichée sans index.
const cluster = (() => {
  const width = 356;
  const elbow = { x: 23, y: 154 };
  const dx = 88;
  const dy = 134;

  function point(ratio) {
    return {
      x: elbow.x + dx * Math.abs(2 * ratio - 1),
      y: elbow.y + dy * (1 - 2 * ratio)
    };
  }

  function build(id, key) {
    const [, unit, min, max, interval] = names[key];
    const steps = Math.round((max - min) / interval);
    const mirrored = id === 'right';
    const flip = mirrored ? 'translate(356 0) scale(-1 1)' : '';
    const x = value => mirrored ? width - value : value;
    const axis = x(216);
    const ticks = [], marks = [];

    for (let i = 0; i <= steps * 5; i++) {
      const {x: u, y} = point(i / (steps * 5));
      const major = i % 5 === 0;
      ticks.push(`<path d="M${u+14} ${y}h${major ? 14 : 6}" stroke="${major ? '#f5f8ff' : '#7b8b9b'}" stroke-width="${major ? 1.8 : 1}"/>`);
      if (major) {
        const raw = Number((min + interval * i / 5).toFixed(2));
        const label = key === 'rpm' ? raw / 1000 + 'k' : String(raw).replace('.', ',');
        // Leave the complete scale visible for every channel.
        marks.push(`<text x="${x(u+36)}" y="${y+5.6}">${label}</text>`);
      }
    }

    const outline = 'M111 288 23 154 111 20';
    const spine = 'M111 288 23 154 111 20 124 20 36 154 124 288Z';
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 356 308" aria-hidden="true" font-family="Inter, sans-serif" fill="#ffffff">
      <defs>
        <linearGradient id="glass${id}">
         <stop stop-color="#293743" stop-opacity=".85"/><stop offset=".27" stop-color="#17212a" stop-opacity=".5"/><stop offset="1" stop-color="#06080e" stop-opacity="0"/>
        </linearGradient>
        <linearGradient id="polish${id}" x1="0" x2="0" y1="0" y2="1">
         <stop stop-color="#8797a8"/><stop offset=".43" stop-color="#263341"/><stop offset=".5" stop-color="#4f5c69"/><stop offset=".51" stop-color="#25303b"/><stop offset="1" stop-color="#111e2a"/>
        </linearGradient>
        <linearGradient id="edge${id}">
         <stop stop-color="#90a5ba" stop-opacity=".85"/><stop offset="1" stop-color="#637b9b" stop-opacity="0"/>
        </linearGradient>
        <linearGradient id="run${id}" x1="0" x2="0" y1="1" y2="0">
         <stop stop-color="#214267"/><stop offset=".25" stop-color="#497daa"/><stop offset=".48" stop-color="#82beea"/><stop offset=".7" stop-color="#c5e8ff"/><stop offset="1" stop-color="#ffffff"/>
        </linearGradient>
        <linearGradient id="flare${id}">
         <stop stop-color="#ee1426" stop-opacity=".94"/><stop offset=".45" stop-color="#ed172a" stop-opacity=".33"/><stop offset="1" stop-color="#ec263c" stop-opacity="0"/>
        </linearGradient>
        <clipPath id="window${id}"><rect class="fill" x="0" y="288" width="154" height="270"/></clipPath>
      </defs>
      <g transform="${flip}">
       <path d="M111 288 23 154 111 20H348V288Z" fill="url(#glass${id})"/>
       <path d="M186 20H342M186 288H342" fill="none" stroke="url(#edge${id})" stroke-width="1"/>
       <path d="M100 288 12 154 100 20" fill="none" stroke="#516171" stroke-width="1"/>
       <path d="${spine}" fill="url(#polish${id})"/>
       <path d="M111 20 92 49H105L124 20Z" fill="#b61c2a"/>
       <path d="M111 20 92 49" stroke="#ff4e56" stroke-width="2.2"/>
       <g clip-path="url(#window${id})">
         <path d="${spine}" fill="url(#run${id})"/>
         <path d="${outline}" stroke="#d7efff" fill="none" stroke-width="2.8"/>
       </g>
       ${ticks.join('')}
       <g class="needle" transform="translate(23 154)">
        <path d="M-17-8 31-2V2L-17 8Z" fill="url(#flare${id})"/>
        <path d="M-17-4 33 0-17 4Z" fill="#ff2738"/><path d="M-17-1 24 0-17 1Z" fill="#fff3f0"/>
       </g>
      </g>
      <g text-anchor="${mirrored ? 'end' : 'start'}" fill="#aab9c9" font-size="15.7">${marks.join('')}</g>
      <g text-anchor="middle">
       <path d="${icons[key] || icons.default}" transform="translate(${axis-18} 68)" fill="none" stroke="#d2dfed" stroke-width="2.15" stroke-linejoin="round" stroke-linecap="round"/>
       <text y="183" x="${axis}" class="readout"><tspan class="value" font-size="82" font-weight="400" letter-spacing="-4">—</tspan><tspan dx="6" dy="-32" font-size="${unit.length > 3 ? 17 : 23}" fill="#dbe4ed">${unit}</tspan></text>
       <text class="label" x="${axis}" y="225" font-size="20.5" fill="#e1e9f1">${short(key)}</text>
      </g>
    </svg>`;
  }

  function update(el, value, text, fraction, onScale) {
    const size = text.length <= 2 ? 84 : text.length === 3 ? 72 : text.length === 4 ? 61 : text.length <= 6 ? 48 : 34;
    const number = el.querySelector('.value');
    number.textContent = text;
    number.setAttribute('font-size', size);
    const {x, y} = point(fraction);
    const pointer = el.querySelector('.needle');
    pointer.style.display = onScale ? '' : 'none';
    pointer.setAttribute('transform', `translate(${x} ${y})`);
    el.querySelector('.fill').setAttribute('y', ok(value) ? y : 290);
  }
  return { build, update };
})();

function resetDials() {
  for (const id of ['left', 'right']) $(id).innerHTML = cluster.build(id, face[id]);
  for (const id of ['miniA', 'miniB', 'lineA', 'lineB']) {
    const key = face[id];
    $(id).innerHTML = `<small>${short(key)}</small><strong><b></b> <span>${names[key][1]}</span></strong><i aria-hidden="true"></i>`;
  }
}

function drawDial(id) {
  const key = face[id], value = current[key], el = $(id);
  const [label, unit, lo, hi] = names[key];
  const fraction = ok(value) ? clamp((value - lo) / (hi - lo), 0, 1) : 0;
  const text = fmt(value, key);
  el.setAttribute('aria-label', `${label} ${text} ${unit} · Changer`);
  if (id === 'left' || id === 'right') {
    cluster.update(el, value, text, fraction, ok(value) && value >= lo && value <= hi);
  } else {
    el.querySelector('b').textContent = text;
    el.style.setProperty('--level', (100 * fraction).toFixed(2) + '%');
  }
}
