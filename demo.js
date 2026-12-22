// Artificial reference signals for checking the interface on a desk.
// Each segment is continuous at the changeover to the next speed range.
function demoSpeed(seconds, cruise) {
  if (seconds < 10) return cruise * (10 - seconds) / 10;
  if (seconds <= 12) return 0;
  if (seconds <= 17) return (seconds - 12) * 20;
  if (seconds <= 32) return 100 + (seconds - 17) * 100 / 15;
  if (seconds <= 34) return 200 + 6 * (seconds - 32);
  if (seconds <= 50) return 212 + (cruise - 212) * (seconds - 34) / 16;
  return cruise;
}

function demoRpm(seconds, speed, load) {
  if (seconds < 12) return 800 + speed * 27;
  if (seconds < 32) return 2800 + 3900 * ((seconds - 12) % 3) / 3;
  if (seconds < 50) return speed * 24;
  return 1280 + 2400 * load + 360 * Math.sin(seconds * 0.17);
}

function makeDemo() {
  const records = [];
  for (let i = 0; i <= 1200; i++) {
    const s = i / 10;
    const load = Math.pow(0.5 + 0.5 * Math.sin(s * 0.43 + 0.65), 1.25);
    const speed = demoSpeed(s, 45 + 15 * load + 18 * Math.sin(0.095 * s));
    const boost = 0.72 * load - 0.08;
    const ambient = 1.01;
    records.push({
      t: s,
      oil: 88 + 14 * (1 - Math.exp(-s / 48)) + 0.95 * Math.sin(0.11 * s),
      coolant: 92 + 4.4 * Math.sin(s * 0.10) - 0.6 * Math.cos(s * 0.26),
      rpm: demoRpm(s, speed, load),
      speed,
      boost,
      gearbox: 62 + 9 * s / 120,
      iat: 31 + 4 * load - 3 * Math.cos(0.18 * s),
      map: ambient + boost,
      ambient
    });
  }
  return records;
}

function demo() {
  load(makeDemo(), 'demo', {title: 'N55 · simulation', warnings: [], simulated: true});
}
