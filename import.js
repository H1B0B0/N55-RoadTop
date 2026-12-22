/* Local CSV reader. Dashboard units: seconds, °C, rpm, km/h and bar.
   Do not evaluate formulas or include source rows (which may contain VINs) in errors. */
(function () {
  'use strict';
  const fields = ['oil','coolant','boost','rpm','speed','gearbox','iat','map','ambient'];
  const canonical = ['t', ...fields];
  const empty = () => ({t:0, oil:null, coolant:null, boost:null, rpm:null,
    speed:null, gearbox:null, iat:null, map:null, ambient:null});
  const normalize = s => s.trim().toLowerCase().normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g,' ').trim();
  const names = {
    oil: /^(?:(?:engine )?oil(?: temp(?:erature)?)?|(?:temp(?:erature)? )?(?:(?:de |d |de l |l )?huile)(?: moteur)?)$/,
    coolant: /^(?:(?:engine )?coolant(?: temp(?:erature)?)?|water temp(?:erature)?|ect|ldr|(?:temp(?:erature)? )?(?:du |de |d |de l |l )?(?:liquide (?:de )?refroidissement|eau|ldr)(?: (?:du )?moteur)?)$/,
    gearbox: /^(?:(?:(?:auto(?:matic)? )?(?:trans(?:mission)?|gearbox|gear box)(?: oil| fluid)?|atf)(?: temp(?:erature)?)?|(?:temp(?:erature)? )?(?:de |d |de l |du )?(?:huile (?:de |de la )?|de la )?(?:boite(?: de vitesses?)?|bva|transmission)(?: automatique)?)$/,
    iat: /^(?:iat|(?:intake|inlet|charge)(?: air)? temp(?:erature)?|(?:temp(?:erature)? )?(?:de l |d )?air (?:a l |d |de )?(?:admission|suralimentation)|temp(?:erature)? (?:d )?admission)$/,
    rpm: /^(?:rpm|engine (?:speed|rpm)|regime(?: du)?(?: moteur)?|vitesse de rotation du moteur)$/,
    speed: /^(?:(?:actual |vehicle |road )?speed|vitesse(?: reelle| du vehicule| vehicule)?)$/,
    map: /^(?:map|(?:intake |inlet )?manifold(?: absolute)? pressure|absolute (?:intake )?manifold pressure|pression (?:absolue )?(?:du |dans le )?collecteur(?: d admission)?|pression absolue d admission)$/,
    ambient: /^(?:ambient|(?:baro(?:metric)?|amb(?:ient)?(?: air)?|atmospheric)(?: pressure)?|pression (?:ambiante|atmospherique|barometrique))$/,
    boost: /^(?:boost(?: pressure)?|calculated boost|turbo boost(?: pressure)?|(?:pression (?:de |du )?)?(?:suralimentation|turbo))$/
  };
  const timeName = /^(?:t|time|elapsed(?: time)?|timestamp|time stamp|log time|seconds?|sec|temps(?: ecoule)?|secondes?|heure|horodatage|date time|date et heure|duree)(?: (ms|millisecondes?|milliseconds?|s|sec|secondes?|seconds?|min))?$/;
  const pressureUnits = new Map([
    ['pa',1e-5], ['kpa',0.01], ['mbar',0.001], ['hpa',0.001], ['mpa',10],
    ['bar',1], ['psi',0.06894757293168]
  ]);

  function row(line, sep) {
    if (line.length > 65536) throw Error('Ligne trop longue pour un journal CSV.');
    if (!line.includes('"')) return line.split(sep).map(s => s.trim());
    const cells = [];
    let s = '', quoted = false;
    for (let i=0; i<line.length; i++) {
      const c = line[i];
      if (c === '"') {
        if (quoted && line[i+1] === '"') { s += '"'; i++; }
        else quoted = !quoted;
      } else if (c === sep && !quoted) {
        cells.push(s.trim()); s = '';
      } else s += c;
    }
    if (quoted) throw Error('Guillemets non fermés. Une mesure doit tenir sur une seule ligne.');
    cells.push(s.trim());
    return cells;
  }

  function numeric(cell) {
    const s = cell.replace('−','-').replace(',','.');
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(s)) return null;
    const value = Number(s);
    return Number.isFinite(value) ? value : null;
  }

  // Only parse documented timestamp shapes, never a locale-dependent date.
  function clockFor(header) {
    const unit = normalize(header).match(timeName)?.[1];
    let last = null, offset = 0, mode, scale;
    return function stamp(input) {
      let x = numeric(input), kind = 'numeric';
      if (x != null) {
        if (!scale) scale = unit === 'min' ? 60 : /^m/i.test(unit || '') ||
          (!unit && x > 1e11) ? 0.001 : 1;
        x *= scale;
      } else {
        const s = input.replace(',','.');
        const m = s.match(/^(?:(\d{1,2}):)?(\d{1,2}):(\d{2}(?:\.\d+)?)$/);
        if (m) {
          if (+m[2] >= 60 || +m[3] >= 60) return null;
          kind = 'clock';
          const current = +(m[1] || 0)*3600 + (+m[2])*60 + (+m[3]);
          if (last > 20*3600 && current < 4*3600) offset += 86400;
          last = current;
          x = offset + current;
        } else {
          const iso = s.replace(/^(\d\d)\/(\d\d)\/(\d{4}) /, '$3-$2-$1T').replace(' ','T');
          if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:?\d\d)?$/i.test(iso)) return null;
          kind = 'date';
          x = Date.parse(/(?:Z|[+-]\d\d:?\d\d)$/i.test(iso) ? iso : iso+'Z')/1000;
        }
      }
      if (!Number.isFinite(x) || Math.abs(x) > 1e11) return null;
      if (mode && mode !== kind) return null;
      mode = kind;
      return x;
    };
  }

  function channel(label, format, own, warnings) {
    // Match whole channel names, never "Boost target", "Oil pressure",
    // "MAP slot", "Gear" or a nominal temperature in place of a sensor.
    const raw = normalize(label.replace(/[Ââ](?=°)/g,''));
    const abs = /\b(?:absolute|absolue?|abs|psia|bara)\b/.test(raw);
    const rel = /\b(?:relative?|relatif|rel|gauge|psig|barg)\b/.test(raw);
    const unit = raw.match(/\b(pa|kpa|mpa|hpa|mbar|bar|psi)(?:g|a)?\b/)?.[1];
    const clean = raw.replace(/\b(?:relative?|relatif|rel|gauge|absolute|absolue?|abs|pa|kpa|mpa|hpa|mbar|bar[ga]?|psi[ga]?)\b/g,' ')
      .replace(/\s+/g,' ').trim()
      .replace(/ (?:deg(?:rees?|res?)? )?(?:f|fahrenheit|c|celsius|degc|degf|mph|mi h|km h|kmh|kph|m s|rpm|tr min|1 min|u min|x1000)$/,'');
    const key = raw === 'engine rpm' ? 'rpm' : fields.find(f => names[f].test(clean));
    if (!key) return null;
    const pressure = ['boost','ambient','map'].includes(key);
    if (!pressure && (unit || abs || rel)) return null;
    if (pressure && / (?:f|c|fahrenheit|celsius|degc|degf|mph|km h|rpm)$/.test(raw)) return null;
    let factor = 1, subtract = 0;
    if (pressure) {
      // Pressure type and scale are independent. NEVER use a fixed 1 bar
      // baseline, nor silently reinterpret "Boost pressure" as relative.
      const gauge = rel || own || (format === 'MHD' && clean === 'boost') ||
        clean === 'calculated boost';
      if (!own && !unit) {
        warnings.add('Pression sans unité ignorée. Précise bar, kPa, hPa ou psi.');
        return null;
      }
      if (key === 'boost' ? (abs || !gauge) : rel) {
        warnings.add('Pression ambiguë ignorée. Précise « Boost relatif (bar) » ou « MAP (kPa) » selon le capteur.');
        return null;
      }
      factor = pressureUnits.get(unit) ?? 1;
    } else if (key === 'rpm') {
      if (/\bx1000\b/.test(raw)) factor = 1000;
    } else if (key === 'speed') {
      if (/ (?:mph|mi h)$/.test(raw)) factor = 1.609344;
      else if (/ m s$/.test(raw)) factor = 3.6;
      else if (!own && !/ (?:km h|kmh|kph)$/.test(raw)) warnings.add('Vitesse sans unité supposée en km/h.');
    } else if (/ (?:f|fahrenheit|degf)$/.test(raw)) {
      subtract = 32; factor = 5/9;
    } else if (!own && !/ (?:c|celsius|degc)$/.test(raw)) {
      warnings.add('Températures sans unité supposées en °C.');
    }
    return {key, convert(value) {
      const n = numeric(value);
      if (n == null) return null;
      const v = (n - subtract)*factor;
      return Number.isFinite(v) && Math.abs(v) <= 1e6 ? Number(v.toFixed(7)) : null;
    }};
  }

  function findHeader(lines) {
    for (let i=0; i<Math.min(lines.length,100); i++) {
      const line = lines[i].trim();
      if (!line || line.startsWith('#') || /^sep=/i.test(line)) continue;
      for (const sep of [';',',','\t']) {
        if (!line.includes(sep)) continue;
        const labels = row(line,sep);
        const cols = labels.map(normalize);
        const index = cols.includes('seconds') ? cols.indexOf('seconds') : cols.findIndex(c => timeName.test(c));
        if (index >= 0 && labels.length > 1) return {i,sep,labels,cols,index};
      }
    }
    throw Error('En-tête CSV introuvable. Indique une colonne de temps (Time, Temps ou t) et au moins un capteur.');
  }

  function parse(text) {
    if (typeof text !== 'string' || !text.trim()) throw Error('Le journal est vide.');
    if (text.length > 16*1024*1024) throw Error('Le journal dépasse 16 Mo. Exporte un intervalle plus court.');
    if (text.includes('\0')) throw Error('Format non reconnu. Exporte le journal en CSV UTF-8.');
    const lines = text.replace(/^\uFEFF/,'').split(/\r\n|\n|\r/, 500001);
    if (lines.length > 500000) throw Error('Plus de 500 000 lignes. Exporte un intervalle plus court.');
    const {i,sep,labels,cols,index} = findHeader(lines);
    const pid = cols.findIndex(s => /^(?:pid|parameter|parametre|capteur|sensor)$/.test(s));
    const value = cols.findIndex(s => /^(?:value|valeur)$/.test(s));
    const unit = cols.findIndex(s => /^(?:units?|unites?)$/.test(s));
    const long = pid >= 0 && value >= 0;
    const intro = lines.slice(0,i+1).join(' ');
    const format = /\bmhd\b/i.test(intro) || (/\*[CF]\b/i.test(lines[i]) && /\b(?:Boost|RPM|IAT|Coolant)\s*\(/i.test(lines[i])) ? 'MHD' :
      long || /bimmerlink/i.test(intro) || (cols[index] === 'time' && cols.some(s => /^(engine speed|actual speed|vitesse reelle|regime moteur)\b/.test(s))) ? 'BimmerLink' : 'CSV';
    let first = i+1;
    if (!long && lines[first]) {
      // Some spreadsheet exports carry all units on a second header line.
      const units = row(lines[first], sep);
      if (units.length === cols.length && /^(?:|s|sec|seconds|ms|min)$/.test(normalize(units[index]))
          && units.some(u => /^(?:c|f|rpm|kpa|bar|psi|km h|mph)$/.test(normalize(u)))) {
        labels.forEach((s,j) => { if (units[j]) labels[j] = s+' '+units[j]; });
        first++;
      }
    }
    const own = first === i+1 && cols[0] === 't' && cols.every(c => canonical.includes(c));
    const warnings = new Set(), cache = new Map(), points = new Map();
    const stamp = clockFor(labels[index]);
    const channels = [];
    if (!long) {
      const seen = new Set();
      labels.forEach((s,j) => {
        if (j === index) return;
        const ch = channel(s,format,own,warnings);
        if (!ch) return;
        if (seen.has(ch.key)) { warnings.add('Capteur en double. Seule sa première colonne a été lue.'); return; }
        seen.add(ch.key);
        channels.push({...ch,j});
      });
    }
    let skipped=0, bad=0, reordered=false, last=-Infinity, repeated=false;
    for (let k=first;k<lines.length;k++) {
      const line = lines[k];
      if (!line.trim() || /^\s*#/.test(line)) continue;
      const cells = row(line,sep);
      if (cells.length !== labels.length) { skipped++; continue; }
      const t = stamp(cells[index]);
      if (t == null) { skipped++; continue; }
      let active = channels;
      if (long) {
        const name = cells[pid] + (unit < 0 || !cells[unit] ? '' : ' '+cells[unit]);
        if (!cache.has(name)) {
          if (cache.size > 2048) throw Error('Trop de noms de capteurs différents.');
          cache.set(name,channel(name,format,false,warnings));
        }
        const ch = cache.get(name);
        if (!ch) continue;
        active = [{...ch,j:value}];
      }
      let point = points.get(t);
      let valid = false;
      for (const {key,convert,j} of active) {
        const v = convert(cells[j]);
        if (v == null) {
          if (cells[j] && !/^(?:na|n\/a|null|nan|--?)$/i.test(cells[j])) bad++;
          continue;
        }
        if (!point) {
          if (points.size >= 250000) throw Error('Plus de 250 000 instants. Exporte un intervalle plus court.');
          point = empty(); point.t = t; points.set(t,point);
        }
        if (point[key] != null) repeated = true;
        point[key] = v;
        valid = true;
      }
      if (!valid) { skipped++; continue; }
      if (t < last) reordered=true;
      last = t;
    }
    if (!points.size) {
      throw Error('Aucune mesure exploitable. ' + (warnings.values().next().value || 'Vérifie les temps, les unités et les noms de colonnes.'));
    }
    if (skipped) warnings.add('Lignes sans mesure ou avec un format incorrect ignorées ('+skipped+').');
    if (bad) warnings.add('Valeurs non numériques ou invalides ignorées ('+bad+').');
    if (reordered) warnings.add('Les mesures ont été retriées par heure.');
    if (repeated) warnings.add('Mesures en double au même instant. La dernière valeur disponible est conservée.');
    const samples = Array.from(points.values()).sort((a,b) => a.t-b.t);
    const start = samples[0].t;
    for (const sample of samples) sample.t = Number((sample.t-start).toFixed(6));
    return {samples,format,warnings:Array.from(warnings),
      fields:fields.filter(f => samples.some(s => s[f] != null)),
      duration:samples[samples.length-1].t};
  }
  globalThis.LogReader = Object.freeze({parse});
})();
