/* Indicateurs locaux. Le code n'ouvre aucune connexion et n'émet aucune commande. */
(() => {
  'use strict';
  const valid = Number.isFinite;
  const defaults = {oil: 85, coolant: 75, gearbox: 40, rpm: 6000};
  const offline = new Set(['demo', 'simulation', 'file', 'import', 'csv']);
  const usable = (v, key) => valid(v) && (key === 'rpm' ? v >= 0 && v <= 16500 : v >= -40 && v <= 215);
  const raw = row => row.captured || row;
  const limit = 0.25;  // s entre deux vitesses réellement observées
  const epsilon = 1e-7;

  function lastIndex(rows, time) {
    let a = 0, b = rows.length;
    while (a < b) {
      const m = (a + b) >>> 1;
      if (rows[m].t <= time) a = m + 1;
      else b = m;
    }
    return a - 1;
  }

  // Pour les relevés asynchrones, ne jamais prolonger la durée d'une mesure
  // à cause d'une copie de la même valeur sur les lignes des autres canaux.
  function latest(rows, end, now, key, current) {
    if (current) return usable(current[key], key) ? current[key] : null;
    for (let i = end; i >= 0; i--) {
      const r = rows[i], value = raw(r)[key];
      if (!valid(r.t) || now - r.t >= 5) break;
      if (usable(value, key)) return value;
      if (!r.captured || value != null) break;
    }
    return null;
  }

  // Régression linéaire sur la minute récente et continue, avec une mesure
  // par seconde au plus pour que les rafales ne dominent pas l'estimation.
  function estimate(rows, end, now, key, delta) {
    if (delta == null) return null;
    if (delta === 0) return 0;
    const points = [];
    let newer = now;
    for (let i = end; i >= 0; i--) {
      const r = rows[i], v = raw(r)[key];
      if (!valid(r.t) || now - r.t > 60 || newer - r.t >= 5 || newer < r.t) break;
      if (!usable(v, key)) continue;
      newer = r.t;
      if (!points.length || points[points.length - 1].t - r.t >= 1 - epsilon)
        points.push({t: r.t, v});
    }
    const n = points.length;
    if (n < 6) return null;
    const first = points[n - 1], last = points[0], span = last.t - first.t;
    if (span < 15 || last.v - first.v < 1) return null;
    const middle = points.find(p => last.t - p.t >= span / 2);
    if (last.v - middle.v < 0.5) return null;  // plateau ou baisse récente
    let x = 0, y = 0, xx = 0, xy = 0, yy = 0;
    for (const p of points) {
      const a = p.t - first.t, b = p.v - first.v;
      x += a; y += b; xx += a * a; xy += a * b; yy += b * b;
    }
    const variance = n * xx - x * x, covariance = n * xy - x * y;
    const slope = covariance / variance;
    const r2 = covariance * covariance / (variance * (n * yy - y * y));
    if (!(slope > 0 && r2 >= 0.65)) return null;
    const eta = delta / slope;
    return eta > 0 && eta <= 3600 ? Math.max(1, Math.round(eta)) : null;
  }

  // La marge borne seulement l'incertitude d'échantillonnage, sous hypothèse
  // d'un franchissement monotone. Elle ne modélise ni latence ni biais capteur.
  function crossing(t0, v0, t1, v1, threshold) {
    return {lo: t0, hi: t1, t: t0 + (t1 - t0) * (threshold - v0) / (v1 - v0)};
  }
  function record(prior, start, finish) {
    const elapsed = finish.t - start.t;
    if (elapsed < 1.5) return prior; // écarte les sauts de vitesse incohérents
    const low = finish.lo - start.hi, high = finish.hi - start.lo;
    const seconds = +elapsed.toFixed(4);
    const margin = Math.ceil(1000 * Math.max(seconds - low, high - seconds) - epsilon) / 1000;
    return {seconds, margin, recent:[{seconds,margin},...(prior?.recent||[])].slice(0,3), count: (prior?.count || 0) + 1,
      best: prior ? Math.min(prior.best, seconds) : seconds};
  }

  function launches(rows, end, mode, imperial = false) {
    const middle=imperial?60*1.609344:100, high=imperial?130*1.609344:200;
    const out = {zeroTo100: null, hundredTo200: null, reason: null};
    if (!offline.has(mode)) {
      out.reason = 'Chronos réservés aux fichiers importés et à la simulation.';
      return out;
    }
    let t0 = null, v0 = 0, peak = 0, start = null, hundred = null;
    let seen = false, missing = false, glitch = false;
    for (let i = 0; i <= end; i++) {
      const row = rows[i], t = row.t, v = raw(row).speed;
      if (row.captured && v == null) continue;
      if (!valid(t) || !valid(v) || v < 0 || v > 400) {
        if (t0 != null) missing = true;
        t0 = start = hundred = null;
        continue;
      }
      seen = true;
      if (t0 != null) {
        const dt = t - t0;
        if (dt <= 0 || dt > limit + epsilon) {
          missing = true;
          t0 = start = hundred = null;
        } else if (Math.abs(v - v0) > dt * 60 + 2 + epsilon) {
          glitch = true;
          t0 = start = hundred = null;
        }
      }
      if (t0 == null || v < peak - 5) {
        start = hundred = null;
        peak = v;
      }
      if (t0 != null) {
        if (v0 === 0 && v > 0) {
          // Départ à la dernière vitesse nulle observée, sans départ lancé.
          start = {t: t0, lo: t0, hi: t};
          peak = v;
        }
        if (v0 < middle && v >= middle) {
          hundred = crossing(t0, v0, t, v, middle);
          if (start) out.zeroTo100 = record(out.zeroTo100, start, hundred);
          start = null;
          peak = v;
        } else if (v0 === middle && v > middle && !hundred) {
          hundred = {t: t0, lo: t0, hi: t};
          peak = v;
        }
        if (v < middle) hundred = null;
        if (hundred && v0 < high && v >= high) {
          out.hundredTo200 = record(out.hundredTo200, hundred, crossing(t0, v0, t, v, high));
          hundred = null;
        }
      }
      peak = Math.max(peak, v);
      t0 = t; v0 = v;
    }
    if (!out.zeroTo100 && !out.hundredTo200) {
      out.reason = !seen ? 'Vitesse indisponible.' :
        missing ? 'Vitesse incomplète ou trop espacée (maximum 0,25 s entre deux mesures).' :
        glitch ? 'Variations de vitesse incohérentes.' :
        'Aucune accélération complète dans ce relevé.';
    }
    return out;
  }

  function compute(samples, options = {}) {
    const rows = Array.isArray(samples) ? samples : [];
    const now = valid(options.time) ? options.time : (rows[rows.length - 1]?.t ?? 0);
    const end = lastIndex(rows, now);
    const current = key => latest(rows, end, now, key, options.current);
    const targetFor = key => usable(options[key], key) && options[key] > 0
      ? options[key] : defaults[key];
    const warm = {};
    for (const k of ['oil', 'coolant', 'gearbox']) {
      const value = current(k), target = targetFor(k);
      const delta = value == null ? null : Math.max(0, target - value);
      warm[k] = {value, target, delta, reached: delta === 0, eta: estimate(rows, end, now, k, delta)};
    }
    const rpm = current('rpm'), target = targetFor('rpm');
    const shift = {rpm, target, on: rpm != null && rpm >= target};
    return {warm, shift, launch: launches(rows, end, options.mode, options.imperial)};
  }

  globalThis.Perf = Object.freeze({compute});
})();
