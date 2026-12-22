// Static 1280 × 480 view for the README. SVGs are the ones used by the app.
// Usage: node test/layout.js > build/reference.svg
const fs = require('node:fs');
const path = require('node:path');
const {get} = require('./display-fixture.js')();
get('seek').oninput({target:{value:'62.8'}});
const read = filename => fs.readFileSync(path.resolve(__dirname,'..',filename),'utf8');
const car = fs.readFileSync(path.resolve(__dirname,'..','M135i.png')).toString('base64');
const html = read('display.html');

function instrument(id,x) {
  const el = get(id);
  const number = el.querySelector('.value');
  return el.innerHTML
    .replace('<svg ', `<svg x="${x}" y="0" width="356" height="313" `)
    .replace('font-family="Inter, sans-serif"', 'font-family="Inter"')
    .replace('transform="translate(23 154)"',`transform="${el.querySelector('.needle').attributes.transform}"`)
    .replace('y="288" width="154"',`y="${el.querySelector('.fill').attributes.y}" width="154"`)
    .replace('font-size="82"', `font-size="${number.attributes['font-size']}"`)
    .replace('>—</tspan>', `>${number.textContent}</tspan>`);
}

function secondary(id, x, label, unit) {
  const el = get(id);
  const value = el.querySelector('b').textContent;
  const level = parseFloat(el.style['--level'])/100;
  const bar = Array.from({length:25}, (_,i) => {
    const w = Math.min(8.82,Math.max(0,264*level-i*10.56));
    return `<g transform="translate(${10.56*i} 0) skewX(-25)"><rect width="8.82" height="5" fill="#283340"/><rect width="${w}" height="5" fill="#c6d3e2"/></g>`;
  }).join('');
  return `<g transform="translate(${x} 0)">
    <text y="354" font-size="17" fill="#b1bfce">${label}</text>
    <text x="264" y="357" text-anchor="end" font-size="34" letter-spacing="-1.2">${value}<tspan dx="5" font-size="16" letter-spacing="0" fill="#c5d0dc">${unit}</tspan></text>
    <g transform="translate(0 375)">${bar}</g></g>`;
}

function icon(token,x,y,w,h,stroke=1.8,color='#e7edf4') {
  const svg = html.split(token)[1].match(/<svg [^>]+>.*?<\/svg>/s)[0];
  return svg.replace('<svg ',`<svg x="${x}" y="${y}" width="${w}" height="${h}" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round" `);
}

const nav = ['dials','boost','perf','graphs','session'].map((name,i) => {
  const token = 'data-tab="'+name+'"';
  const label = html.split(token)[1].match(/<span>([^<]*)<\/span>/)[1];
  const color = i ? '#aeb8c4' : '#fff';
  return `<g transform="translate(0 ${96*i})">${icon(token,28,20,35,35,1.96,color)}
   <text x="46" y="72" font-size="13.5" text-anchor="middle" fill="${color}">${label}</text></g>`;
}).join('');

const stage = read('stage.svg').replace('<svg ','<svg x="0" y="0" width="1188" height="412" ');
const brand = html.split('<div class="brand"')[1].match(/<svg [^>]+>.*?<\/svg>/s)[0]
  .replace('<svg ','<svg x="128" y="20" width="148" height="28" ');
process.stdout.write(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1280" height="480" font-family="Inter" fill="#f5f8fc">
<defs>
 <linearGradient id="selection"><stop stop-color="#c4182b" stop-opacity=".33"/><stop offset="1" stop-color="#9a1023" stop-opacity="0"/></linearGradient>
 <linearGradient id="fadeRule"><stop stop-color="#455461" stop-opacity="0"/><stop offset=".35" stop-color="#455461"/><stop offset=".65" stop-color="#455461"/><stop offset="1" stop-color="#455461" stop-opacity="0"/></linearGradient>
 <linearGradient id="glassFade" x1="0" y1="0" x2="0" y2="1"><stop stop-color="white" stop-opacity=".13"/><stop offset=".3" stop-color="white" stop-opacity="0"/></linearGradient>
 <mask id="reflect"><rect x="320" y="292" width="550" height="255" fill="url(#glassFade)"/></mask>
</defs>
<rect width="1280" height="480" fill="#040507"/>
<rect width="92" height="480" fill="#0b0e13"/>
<rect width="92" height="96" fill="url(#selection)"/>
<path stroke="#ff3649" stroke-width="4" d="M2 15V81"/>
<path stroke="#20262f" d="M92 0V480"/>
${nav}
${brand}
<path stroke="#414a55" d="M297 22V46M1165 22V46"/>
<text x="318" y="41" font-size="20.5" letter-spacing="-.45" fill="#dee5ee">Affichages Sport</text>
<circle cx="919" cy="34" r="4" fill="#ff9851"/>
<text x="934" y="40" font-size="18" fill="#e1e9f1">Démo</text>
${icon('id="source"',992,26,16,16)}
${icon('id="transport"',1029,21,25,25)}
${icon('id="plug"',1077,21,25,25)}
${icon('id="expand"',1124,21,25,25)}
<text x="1184" y="41" font-size="21.5" letter-spacing="-.5">13:05</text>
<g transform="translate(92 68)">
${stage}
<image id="bmw" x="340" y="22" width="508" height="282" xlink:href="data:image/png;base64,${car}"/>
<g mask="url(#reflect)"><use xlink:href="#bmw" transform="translate(0 585) scale(1 -1)"/></g>
${instrument('left',0)}${instrument('right',832)}
${secondary('miniA',62,'Régime','tr/min')}${secondary('miniB',862,'Turbo','bar')}
<path d="M356 325H832" stroke="url(#fadeRule)"/>
<path d="M594 344V380" stroke="#3a4651"/>
${icon('id="flap"',413,346,36,32,1.98)}${icon('id="codes"',638,346,36,32,1.98)}
<g font-size="19.6" letter-spacing="-.38"><text x="463" y="370">Clapets</text><text x="688" y="370">Diagnostic</text></g>
</g></svg>`);
