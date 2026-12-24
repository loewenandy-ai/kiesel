// Erfundene Beispieldaten zum Ausprobieren. Werden nie gespeichert.
import { Collector, STAGE, addDays, MIN } from './core.js';

export function rng(seed) { return () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

export function makeDemo(today, now = Date.now(), n = 120) {
  const r = rng(42), g = () => (r() + r() + r() + r() - 2) * 1.7;
  const c = new Collector(), journal = new Map();
  const at = (k, min) => new Date(+k.slice(0, 4), +k.slice(5, 7) - 1, +k.slice(8, 10), 0, min).getTime();
  let hang = 0, tired = 0;
  for (let i = n; i >= 0; i--) {
    const k = addDays(today, -i), wd = new Date(at(k, 720)).getDay();
    const bad = hang * 1.3 + tired * 0.6 + g() * 0.5;
    const rhr = Math.round(55 + bad * 2.2 + g() * 0.6);
    // Nacht vor Tag k
    const start = Math.round(-55 + g() * 25 + (wd === 0 || wd === 6 ? 45 : 0));
    const dur = Math.round(465 + g() * 40 - hang * 35);
    let t = start, first = true;
    while (t < start + dur) {
      const cyc = [[STAGE.CORE, 18 + r() * 14], [STAGE.DEEP, first ? 34 : 14 * r() * (t < start + 220 ? 2 : 0.4)], [STAGE.CORE, 16 + r() * 18], [STAGE.REM, 12 + (t - start) / 18], [STAGE.AWAKE, r() * (4 + hang * 6)]];
      first = false;
      for (const [st, m] of cyc) { const e = Math.min(start + dur, t + Math.round(m)); if (e > t) c.addSleep(at(k, t), at(k, e), st); t = e; }
    }
    for (let m = start + 15; m < start + dur; m += 100 + r() * 60) c.addHRV(at(k, m), Math.max(12, Math.exp(Math.log(52) - bad * 0.16 + g() * 0.07)));
    c.addRHR(at(k, 1), rhr);
    for (let m = start; m < start + dur; m += 5) c.addHR(at(k, m), rhr - 2 + g() * 2 + 5 * Math.abs(Math.sin(m / 45)));
    // Tag
    const limit = i === 0 ? Math.floor((now - at(k, 0)) / MIN) : 1420;
    const train = (wd === 2 || wd === 4 || wd === 6) && r() > 0.15, tStart = 1050 + Math.round(g() * 20), tLen = 40 + Math.round(r() * 30);
    for (let m = start + dur + 5; m < limit; m += 5) c.addHR(at(k, m), rhr + 16 + g() * 9 + (r() > 0.9 ? 25 : 0));
    if (train && tStart + tLen < limit) {
      for (let m = tStart; m < tStart + tLen; m++) c.addHR(at(k, m), 138 + 18 * Math.sin((m - tStart) / 7) + g() * 4);
      if (i > 3) c.addWorkout({ start: at(k, tStart), end: at(k, tStart + tLen), type: wd === 6 ? 'Running' : 'Cycling', kcal: tLen * 11 });
    }
    // Journal
    const alc = (wd === 5 || wd === 6) && r() > 0.35, late = r() > 0.75, read = r() > 0.6;
    if (i > 0 && r() > 0.12) journal.set(k, { date: k, tags: [alc && 'alkohol', late && 'spaetessen', read && 'lesen', r() > 0.7 && 'koffein'].filter(Boolean), stress: 1 + Math.floor(r() * 4), mood: 2 + Math.floor(r() * 4), note: '' });
    hang = alc ? 1 : 0; tired = train ? 0.8 : 0;
  }
  return { days: new Map(c.finish().map(d => [d.date, d])), journal };
}
