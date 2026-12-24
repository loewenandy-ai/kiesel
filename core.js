// Rechenkern: Datumslogik, Import, Schlafauswertung, Scores.
// Reine Funktionen ohne Oberfläche, damit sie in App, Worker und Tests identisch laufen.

export const DAY = 86400000;
export const MIN = 60000;

/* ---------- Datum ---------- */

const offCache = new Map();
/** Zeitzonenversatz in ms (lokal minus UTC), pro Viertelstunde zwischengespeichert. */
function tzOff(ms) {
  const q = Math.floor(ms / 900000);
  let o = offCache.get(q);
  if (o === undefined) {
    if (offCache.size > 200000) offCache.clear();
    o = -new Date(ms).getTimezoneOffset() * MIN;
    offCache.set(q, o);
  }
  return o;
}
export const toLocal = ms => ms + tzOff(ms);

const keyCache = new Map();
export function indexToKey(i) {
  let k = keyCache.get(i);
  if (!k) { k = new Date(i * DAY).toISOString().slice(0, 10); keyCache.set(i, k); }
  return k;
}
export const keyToIndex = k => Math.round(Date.UTC(+k.slice(0, 4), +k.slice(5, 7) - 1, +k.slice(8, 10)) / DAY);
export const addDays = (k, n) => indexToKey(keyToIndex(k) + n);
export const dayKey = ms => indexToKey(Math.floor(toLocal(ms) / DAY));
/** Schlaf zählt zum Tag des Aufwachens: die Nacht zu Tag D reicht von 18:00 am Vortag bis 18:00. */
export const nightKey = ms => indexToKey(Math.floor((toLocal(ms) + 6 * 3600000) / DAY));
export const minuteOfDay = ms => Math.floor((toLocal(ms) % DAY) / MIN);

/** Datum aus export.xml: "2026-12-24 06:12:33 +0100" */
export function parseExportDate(s) {
  if (!s || s.length < 19) return NaN;
  const n = (a, b) => { let v = 0; for (let i = a; i < b; i++) v = v * 10 + s.charCodeAt(i) - 48; return v; };
  let t = Date.UTC(n(0, 4), n(5, 7) - 1, n(8, 10), n(11, 13), n(14, 16), n(17, 19));
  if (s.length >= 25) {
    const off = (n(21, 23) * 60 + n(23, 25)) * MIN;
    t += s[20] === '-' ? off : -off;
  } else t = new Date(n(0, 4), n(5, 7) - 1, n(8, 10), n(11, 13), n(14, 16), n(17, 19)).getTime();
  return t;
}

const MONTHS = { jan: 1, 'jän': 1, feb: 2, 'mär': 3, mrz: 3, mar: 3, apr: 4, mai: 5, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, okt: 10, oct: 10, nov: 11, dez: 12, dec: 12 };

/** Datum aus dem Kurzbefehl: ISO 8601 oder die übliche deutsche/englische Schreibweise. */
export function parseFlexDate(raw, now = Date.now()) {
  const s = raw.replace(/[\u00a0\u202f\u2009]/g, ' ').trim();
  let m = s.match(/^(\d{4})-(\d\d)-(\d\d)[T ](\d\d):(\d\d)(?::(\d\d))?(?:[.,]\d+)?\s*(Z|[+-]\d\d:?\d\d)?$/i);
  if (m) {
    const [, y, mo, d, h, mi, se, z] = m;
    if (!z) return local(+y, +mo, +d, +h, +mi, +(se || 0));
    let t = Date.UTC(+y, +mo - 1, +d, +h, +mi, +(se || 0));
    if (z.toUpperCase() !== 'Z') {
      const o = (+z.slice(1, 3) * 60 + +z.slice(-2)) * MIN;
      t += z[0] === '-' ? o : -o;
    }
    return valid(+mo, +d, +h, +mi) ? t : NaN;
  }
  const tm = s.match(/(\d{1,2})[:.](\d\d)(?:[:.](\d\d))?\s*(AM|PM)?(?:\s*(?:Uhr|[A-Z]{3,4}|GMT[+-]\d+))?$/i);
  if (!tm) return NaN;
  let h = +tm[1];
  if (tm[4]) { h = h % 12; if (/pm/i.test(tm[4])) h += 12; }
  const mi = +tm[2], se = +(tm[3] || 0);
  const ds = s.slice(0, tm.index).trim();
  if (/^(heute|today)/i.test(ds) || /^(gestern|yesterday)/i.test(ds)) {
    const k = addDays(dayKey(now), /^(gestern|yesterday)/i.test(ds) ? -1 : 0);
    return local(+k.slice(0, 4), +k.slice(5, 7), +k.slice(8, 10), h, mi, se);
  }
  m = ds.match(/(\d{1,2})\.\s?(\d{1,2})\.\s?(\d{4}|\d{2})/);
  if (m) return local(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[2], +m[1], h, mi, se);
  m = ds.match(/(\d{1,2})\.?\s+([A-Za-zäöüÄÖÜ]{3,})\.?,?\s+(\d{4})/);
  if (m && MONTHS[m[2].slice(0, 3).toLowerCase()]) return local(+m[3], MONTHS[m[2].slice(0, 3).toLowerCase()], +m[1], h, mi, se);
  m = ds.match(/([A-Za-z]{3,})\.?\s+(\d{1,2}),?\s+(\d{4})/);
  if (m && MONTHS[m[1].slice(0, 3).toLowerCase()]) return local(+m[3], MONTHS[m[1].slice(0, 3).toLowerCase()], +m[2], h, mi, se);
  return NaN;
}
const valid = (mo, d, h, mi) => mo >= 1 && mo <= 12 && d >= 1 && d <= 31 && h < 24 && mi < 60;
const local = (y, mo, d, h, mi, se) => valid(mo, d, h, mi) ? new Date(y, mo - 1, d, h, mi, se).getTime() : NaN;

/* ---------- Schlafphasen ---------- */

export const STAGE = { BED: 1, ASLEEP: 2, CORE: 3, DEEP: 4, REM: 5, AWAKE: 6 };

export function parseStage(v) {
  const s = v.trim().toLowerCase();
  if (/^[0-5]$/.test(s)) return [STAGE.BED, STAGE.ASLEEP, STAGE.AWAKE, STAGE.CORE, STAGE.DEEP, STAGE.REM][+s];
  if (/rem/.test(s)) return STAGE.REM;
  if (/tief|deep/.test(s)) return STAGE.DEEP;
  if (/kern|core|leicht|light/.test(s)) return STAGE.CORE;
  if (/wach|awake/.test(s)) return STAGE.AWAKE;
  if (/bett|bed/.test(s)) return STAGE.BED;
  if (/schl[aä]f|asleep|sleep|unspecified/.test(s)) return STAGE.ASLEEP;
  return 0;
}

/* ---------- Sammeln und Zusammenführen ---------- */

/** Sammelt Rohwerte und verdichtet sie zu einem Datensatz pro Tag. */
export class Collector {
  constructor() {
    this.days = new Map();
    this.count = { hr: 0, hrv: 0, rhr: 0, sleep: 0, workouts: 0, skipped: 0 };
    this.latest = 0;
  }
  day(k) {
    let d = this.days.get(k);
    if (!d) { d = { sum: null, cnt: null, hrv: new Map(), rhr: null, sleep: new Map(), workouts: new Map() }; this.days.set(k, d); }
    return d;
  }
  ok(ms) {
    if (!(ms > 946684800000 && ms < Date.now() + 2 * DAY)) { this.count.skipped++; return false; }
    if (ms > this.latest) this.latest = ms;
    return true;
  }
  addHR(ms, v) {
    if (!(v >= 25 && v <= 240)) { this.count.skipped++; return; }
    if (!this.ok(ms)) return;
    const d = this.day(dayKey(ms)), m = minuteOfDay(ms);
    if (!d.sum) { d.sum = new Float32Array(1440); d.cnt = new Uint16Array(1440); }
    d.sum[m] += v; d.cnt[m]++; this.count.hr++;
  }
  addHRV(ms, v) {
    if (!(v >= 1 && v <= 400)) { this.count.skipped++; return; }
    if (!this.ok(ms)) return;
    this.day(dayKey(ms)).hrv.set(Math.floor(ms / MIN), v); this.count.hrv++;
  }
  addRHR(ms, v) {
    if (!(v >= 25 && v <= 150)) { this.count.skipped++; return; }
    if (!this.ok(ms)) return;
    this.day(dayKey(ms)).rhr = v; this.count.rhr++;
  }
  addSleep(s, e, stage) {
    if (!stage || !(e > s) || e - s > DAY) { this.count.skipped++; return; }
    if (!this.ok(s) || !this.ok(e)) return;
    const a = Math.floor(s / MIN), b = Math.floor(e / MIN);
    if (b > a) this.day(nightKey(s)).sleep.set(a + '|' + b + '|' + stage, [a, b, stage]);
    this.count.sleep++;
  }
  addWorkout(w) {
    if (!(w.end > w.start) || !this.ok(w.start) || !this.ok(w.end)) return;
    this.day(dayKey(w.start)).workouts.set(Math.floor(w.start / MIN), w); this.count.workouts++;
  }
  finish() {
    const out = [];
    for (const [date, d] of this.days) {
      let hr = null;
      if (d.sum) {
        hr = new Uint8Array(1440);
        for (let i = 0; i < 1440; i++) if (d.cnt[i]) hr[i] = Math.round(d.sum[i] / d.cnt[i]);
      }
      out.push({
        date, hr, rhr: d.rhr,
        hrv: [...d.hrv].sort((a, b) => a[0] - b[0]),
        sleep: [...d.sleep.values()].sort((a, b) => a[0] - b[0]),
        workouts: [...d.workouts.values()].sort((a, b) => a.start - b.start),
      });
    }
    return out.sort((a, b) => a.date < b.date ? -1 : 1);
  }
}

/** Neue Werte ergänzen alte. Mehrfaches Einlesen derselben Daten ändert nichts. */
export function mergeDay(old, neu) {
  if (!old) return neu;
  let hr = old.hr || neu.hr;
  if (old.hr && neu.hr) { hr = old.hr.slice(); for (let i = 0; i < 1440; i++) if (neu.hr[i]) hr[i] = neu.hr[i]; }
  const hrv = new Map([...old.hrv, ...neu.hrv]);
  const sleep = new Map([...old.sleep, ...neu.sleep].map(s => [s.join('|'), s]));
  const wo = new Map([...old.workouts, ...neu.workouts].map(w => [Math.floor(w.start / MIN), w]));
  return {
    date: old.date, hr, rhr: neu.rhr ?? old.rhr,
    hrv: [...hrv].sort((a, b) => a[0] - b[0]),
    sleep: [...sleep.values()].sort((a, b) => a[0] - b[0]),
    workouts: [...wo.values()].sort((a, b) => a.start - b.start),
  };
}

/* ---------- Apple-Health-Export (XML, stückweise) ---------- */

const attr = (tag, name) => {
  const i = tag.indexOf(' ' + name + '="');
  if (i < 0) return '';
  const a = i + name.length + 3;
  return tag.slice(a, tag.indexOf('"', a));
};
function tagEnd(b, from) {
  let p = from;
  for (;;) {
    const gt = b.indexOf('>', p);
    if (gt < 0) return -1;
    const q = b.indexOf('"', p);
    if (q < 0 || q > gt) return gt;
    const q2 = b.indexOf('"', q + 1);
    if (q2 < 0) return -1;
    p = q2 + 1;
  }
}

export class HealthXmlScanner {
  constructor(collector) { this.c = collector; this.buf = ''; this.workout = null; this.records = 0; }
  push(text) {
    const b = this.buf ? this.buf + text : text;
    let pos = 0;
    for (;;) {
      const lt = b.indexOf('<', pos);
      if (lt < 0) { this.buf = ''; return; }
      if (b.length - lt < 20) { this.buf = b.slice(lt); return; }
      const c = b[lt + 1];
      const isRec = c === 'R' && b.startsWith('Record ', lt + 1);
      const isWo = c === 'W' && (b.startsWith('Workout ', lt + 1) || b.startsWith('WorkoutStatistics ', lt + 1));
      if (c === '/' && b.startsWith('/Workout>', lt + 1)) { this.flushWorkout(); pos = lt + 10; continue; }
      if (!isRec && !isWo) { pos = lt + 1; continue; }
      const end = tagEnd(b, lt);
      if (end < 0) { this.buf = b.slice(lt); return; }
      const tag = b.slice(lt, end + 1);
      if (isRec) this.record(tag); else this.workoutTag(tag);
      pos = end + 1;
    }
  }
  /** Letztes Stück: der Puffer kann noch das schließende Tag enthalten. */
  end() { this.push(' '.repeat(24)); this.flushWorkout(); }
  record(tag) {
    this.records++;
    const type = attr(tag, 'type');
    switch (type) {
      case 'HKQuantityTypeIdentifierHeartRate':
        this.c.addHR(parseExportDate(attr(tag, 'startDate')), parseFloat(attr(tag, 'value'))); break;
      case 'HKQuantityTypeIdentifierHeartRateVariabilitySDNN':
        this.c.addHRV(parseExportDate(attr(tag, 'startDate')), parseFloat(attr(tag, 'value'))); break;
      case 'HKQuantityTypeIdentifierRestingHeartRate':
        this.c.addRHR(parseExportDate(attr(tag, 'startDate')), parseFloat(attr(tag, 'value'))); break;
      case 'HKCategoryTypeIdentifierSleepAnalysis':
        this.c.addSleep(parseExportDate(attr(tag, 'startDate')), parseExportDate(attr(tag, 'endDate')),
          parseStage(attr(tag, 'value').replace('HKCategoryValueSleepAnalysis', ''))); break;
    }
  }
  workoutTag(tag) {
    if (tag.startsWith('<WorkoutStatistics')) {
      if (this.workout && attr(tag, 'type') === 'HKQuantityTypeIdentifierActiveEnergyBurned')
        this.workout.kcal = kcal(attr(tag, 'sum'), attr(tag, 'unit'));
      return;
    }
    this.flushWorkout();
    this.workout = {
      start: parseExportDate(attr(tag, 'startDate')), end: parseExportDate(attr(tag, 'endDate')),
      type: attr(tag, 'workoutActivityType').replace('HKWorkoutActivityType', ''),
      kcal: kcal(attr(tag, 'totalEnergyBurned'), attr(tag, 'totalEnergyBurnedUnit')),
    };
    if (tag.endsWith('/>')) this.flushWorkout();
  }
  flushWorkout() { if (this.workout) { this.c.addWorkout(this.workout); this.workout = null; } }
}
const kcal = (v, unit) => { const n = parseFloat(v); return n > 0 ? Math.round(/kj/i.test(unit) ? n / 4.184 : n) : null; };

/* ---------- Text aus dem Kurzbefehl ---------- */

const SECTIONS = { HRV: 'hrv', RUHEPULS: 'rhr', PULS: 'hr', SCHLAF: 'sleep' };
const num = s => { const m = s.replace(/[\u00a0\u202f]/g, ' ').match(/-?\d+(?:[.,]\d+)?/); return m ? parseFloat(m[0].replace(',', '.')) : NaN; };

/**
 * Format: Abschnitte "#HRV", "#RUHEPULS", "#PULS", "#SCHLAF".
 * In jedem Abschnitt stehen Spalten untereinander, getrennt durch eine Zeile "=".
 * Zeilenweise Angaben "Datum;Wert" bzw. "Start;Ende;Phase" gehen ebenfalls.
 */
export function parseShortcut(text, now = Date.now()) {
  const c = new Collector(), problems = [];
  const sec = {};
  let cur = null;
  for (const raw of text.split(/\r\n|\r|\n|\u2028|\u2029/)) {
    const line = raw.trim();
    if (!line) continue;
    const h = line.match(/^#\s*([A-ZÄÖÜ]+)\s*$/i);
    if (h) {
      const key = SECTIONS[h[1].toUpperCase()];
      if (!key) { problems.push(`Unbekannter Abschnitt „${h[1]}“`); cur = null; continue; }
      cur = sec[key] = [[]]; continue;
    }
    if (!cur) continue;
    if (/^=+$/.test(line)) { cur.push([]); continue; }
    cur[cur.length - 1].push(line);
  }
  if (!Object.keys(sec).length) return { ok: false, days: [], count: c.count, latest: 0, problems: ['Das ist kein Text aus dem Kurzbefehl. Bitte zuerst den Kurzbefehl ausführen.'] };
  const names = { hrv: 'HRV', rhr: 'Ruhepuls', hr: 'Puls', sleep: 'Schlaf' };
  for (const [key, colsIn] of Object.entries(sec)) {
    const need = key === 'sleep' ? 3 : 2;
    let cols = colsIn;
    if (cols.length === 1 && cols[0].length && cols[0][0].includes(';')) {
      const rows = cols[0].map(l => l.split(';'));
      cols = Array.from({ length: need }, (_, i) => rows.map(r => r[i] ?? ''));
    }
    if (cols.every(x => !x.length)) continue;
    if (cols.length !== need || cols.some(x => x.length !== cols[0].length)) {
      problems.push(`${names[key]}: Spalten passen nicht zusammen (${cols.map(x => x.length).join(' / ')}). Bitte den Abschnitt im Kurzbefehl prüfen.`);
      continue;
    }
    let bad = 0;
    for (let i = 0; i < cols[0].length; i++) {
      const t = parseFlexDate(cols[0][i], now);
      if (key === 'sleep') {
        const e = parseFlexDate(cols[1][i], now), st = parseStage(cols[2][i]);
        if (isNaN(t) || isNaN(e) || !st) { bad++; continue; }
        c.addSleep(t, e, st);
      } else {
        const v = num(cols[1][i]);
        if (isNaN(t) || isNaN(v)) { bad++; continue; }
        if (key === 'hr') c.addHR(t, v); else if (key === 'hrv') c.addHRV(t, v); else c.addRHR(t, v);
      }
    }
    if (bad) problems.push(`${names[key]}: ${bad} von ${cols[0].length} Zeilen nicht lesbar, z. B. „${cols[0][0]}“.`);
  }
  const days = c.finish();
  return { ok: days.length > 0, days, count: c.count, latest: c.latest, problems };
}

/* ---------- Schlafauswertung ---------- */

const isSleep = s => s >= 2 && s <= 5;

export function analyzeNight(segs) {
  if (!segs || !segs.length) return null;
  let a = Infinity, b = -Infinity;
  for (const s of segs) { if (s[0] < a) a = s[0]; if (s[1] > b) b = s[1]; }
  const n = Math.min(b - a, 2880), t = new Uint8Array(n);
  // Genauere Angaben überschreiben ungenauere, dadurch zählen doppelte Quellen nicht doppelt.
  const rank = s => s === STAGE.BED ? 0 : s === STAGE.ASLEEP ? 1 : 2;
  for (const [s, e, st] of [...segs].sort((x, y) => rank(x[2]) - rank(y[2]))) t.fill(st, s - a, Math.min(e - a, n));

  // Blöcke trennen: mehr als 60 Minuten ohne Daten oder mehr als 180 Minuten wach.
  const blocks = [];
  let cur = null, gap = 0, empty = 0;
  for (let i = 0; i < n; i++) {
    if (isSleep(t[i])) {
      if (!cur || empty > 60 || gap > 180) { cur = { s: i, e: i + 1, asleep: 0 }; blocks.push(cur); }
      cur.e = i + 1; cur.asleep++; gap = 0; empty = 0;
    } else { gap++; if (!t[i]) empty++; }
  }
  if (!blocks.length) return null;
  const main = blocks.reduce((x, y) => y.asleep > x.asleep ? y : x);
  if (main.asleep < 60) return null;
  const c = [0, 0, 0, 0, 0, 0, 0], runs = [];
  for (let i = main.s; i < main.e; i++) {
    const st = isSleep(t[i]) ? t[i] : STAGE.AWAKE;
    c[st]++;
    const last = runs[runs.length - 1];
    if (last && last[2] === st) last[1] = a + i + 1; else runs.push([a + i, a + i + 1, st]);
  }
  const asleep = c[2] + c[3] + c[4] + c[5], bed = main.e - main.s;
  return {
    start: (a + main.s) * MIN, end: (a + main.e) * MIN, asleep, bed, awake: c[6],
    core: c[3], deep: c[4], rem: c[5], unspecified: c[2],
    hasStages: c[3] + c[4] + c[5] >= asleep / 2, eff: asleep / bed,
    nap: blocks.reduce((x, y) => x + y.asleep, 0) - main.asleep, runs,
  };
}

/* ---------- Statistik ---------- */

export const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
export const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
export function sd(a) { if (a.length < 2) return 0; const m = mean(a); return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / (a.length - 1)); }
export function median(a) { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; }
/** Verteilungsfunktion der Normalverteilung (Abramowitz/Stegun 26.2.17, Fehler < 1e-7). */
export function phi(z) {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const p = Math.exp(-z * z / 2) / Math.sqrt(2 * Math.PI) * t * (0.319381530 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z > 0 ? 1 - p : p;
}

/* ---------- Scores ---------- */

export const DEFAULTS = { maxHR: 195, sleepGoal: 7.5 };
export const WEIGHTS = { hrv: 0.5, rhr: 0.25, sleep: 0.25 };
export const BASE_DAYS = 60, MIN_BASE = 7;

/** Abweichung vom eigenen Normalwert in Punkte 0–100. Genau am Normalwert: 66 Punkte. */
export const zToPoints = z => 100 * phi(0.4 + 0.85 * z);

export function sleepScore(n, goalMin, usualMid) {
  const parts = [{ id: 'dauer', w: 50, p: 100 * clamp((n.asleep / goalMin - 0.4) / 0.6, 0, 1) }];
  parts.push({ id: 'effizienz', w: 15, p: 100 * clamp((n.eff - 0.70) / 0.22, 0, 1) });
  if (n.hasStages) parts.push({ id: 'phasen', w: 20, p: 50 * Math.min(1, n.deep / n.asleep / 0.13) + 50 * Math.min(1, n.rem / n.asleep / 0.20) });
  if (usualMid != null) parts.push({ id: 'rhythmus', w: 15, p: 100 * clamp(1 - (Math.abs(midOf(n) - usualMid) - 30) / 90, 0, 1) });
  const w = parts.reduce((x, p) => x + p.w, 0);
  return { score: parts.reduce((x, p) => x + p.w * p.p, 0) / w, parts };
}
/** Schlafmitte in Minuten relativ zu Mitternacht des Aufwachtags. */
export function midOf(n) {
  const m = (n.start + n.end) / 2, d = minuteOfDay(m);
  return d >= 1080 ? d - 1440 : d;
}

/** Lücken bis 10 Minuten werden linear gefüllt, längere bleiben leer und zählen nicht. */
export function fillHR(hr) {
  const f = new Float32Array(1440);
  let last = -1;
  for (let i = 0; i < 1440; i++) {
    if (!hr[i]) continue;
    f[i] = hr[i];
    if (last >= 0 && i - last > 1 && i - last <= 10)
      for (let j = last + 1; j < i; j++) f[j] = hr[last] + (hr[i] - hr[last]) * (j - last) / (i - last);
    last = i;
  }
  return f;
}
const minuteLoad = (hr, rest, max) => {
  const r = clamp((hr - rest) / (max - rest), 0, 1);
  return r < 0.3 ? 0 : r * 0.64 * Math.exp(1.8 * r);
};
export const loadToStrain = l => 100 * (1 - Math.exp(-l / 150));

export function analyzeDayLoad(rec, rest, maxHR, date, labels = []) {
  if (!rec.hr) return { load: null, strain: null, zones: null, activities: workoutsOnly(rec) };
  const f = fillHR(rec.hr), zones = [0, 0, 0, 0, 0];
  let load = 0;
  for (let i = 0; i < 1440; i++) {
    if (!f[i]) continue;
    load += minuteLoad(f[i], rest, maxHR);
    const p = f[i] / maxHR;
    if (p >= 0.5) zones[Math.min(4, Math.floor((p - 0.5) * 10 + 1e-9))]++;
  }
  const day0 = new Date(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10)).getTime();
  const stat = (a, b) => {
    let s = 0, n = 0, mx = 0, l = 0;
    for (let i = Math.max(0, a); i < Math.min(1440, b); i++) if (f[i]) { s += f[i]; n++; mx = Math.max(mx, f[i]); l += minuteLoad(f[i], rest, maxHR); }
    return { avg: n ? Math.round(s / n) : null, max: n ? Math.round(mx) : null, strain: n ? loadToStrain(l) : null };
  };
  const acts = rec.workouts.map(w => ({ ...w, detected: false, ...stat(minuteOfDay(w.start), minuteOfDay(w.start) + Math.round((w.end - w.start) / MIN)) }));
  // Aktivitäten erkennen: mindestens 10 Minuten bei 40 % der Pulsreserve, kurze Pausen bis 3 Minuten erlaubt.
  const thr = rest + 0.4 * (maxHR - rest);
  let s = -1, e = -1;
  const flush = () => {
    if (s >= 0 && e - s >= 10) {
      const a = day0 + s * MIN, b = day0 + e * MIN;
      const known = acts.some(w => !w.detected && Math.min(w.end, b) - Math.max(w.start, a) > 0);
      if (!known) {
        const lab = labels.find(l => Math.min(l.end, b) - Math.max(l.start, a) > 0.5 * Math.min(l.end - l.start, b - a));
        acts.push({ start: a, end: b, type: lab ? lab.type : '', kcal: null, detected: true, ...stat(s, e) });
      }
    }
    s = -1;
  };
  for (let i = 0; i < 1440; i++) {
    if (f[i] >= thr) { if (s < 0) s = i; e = i + 1; }
    else if (s >= 0 && i - e >= 3) flush();
  }
  flush();
  return { load, strain: loadToStrain(load), zones, activities: acts.sort((x, y) => x.start - y.start) };
}
const workoutsOnly = rec => rec.workouts.map(w => ({ ...w, detected: false, avg: null, max: null, strain: null }));

/** Nächtliche HRV: geometrisches Mittel aller Messungen im Schlaf, sonst bis 10 Uhr morgens. */
export function nightHRV(prev, rec, night) {
  const all = [...(prev?.hrv || []), ...(rec?.hrv || [])];
  let v = [], source = null;
  if (night) { v = all.filter(([m]) => m * MIN >= night.start && m * MIN <= night.end); source = 'schlaf'; }
  if (!v.length && rec) { v = rec.hrv.filter(([m]) => minuteOfDay(m * MIN) < 600); source = 'morgen'; }
  if (!v.length) return null;
  return { value: Math.exp(mean(v.map(x => Math.log(x[1])))), n: v.length, source };
}

/** Schlafpuls: Mittel des ruhigsten Viertels der gemessenen Schlafminuten. */
export function sleepingHR(prev, rec, night, date) {
  if (!night) return null;
  const v = [], today = keyToIndex(date);
  for (const [r, idx] of [[prev, today - 1], [rec, today]]) {
    if (!r?.hr) continue;
    const a = Math.floor(toLocal(night.start) / MIN) - idx * 1440, b = Math.floor(toLocal(night.end) / MIN) - idx * 1440;
    for (let i = Math.max(0, a); i < Math.min(1440, b); i++) if (r.hr[i]) v.push(r.hr[i]);
  }
  if (v.length < 20) return null;
  v.sort((x, y) => x - y);
  return mean(v.slice(0, Math.ceil(v.length / 4)));
}

export function compute(records, settings, today, labels = []) {
  const map = records instanceof Map ? records : new Map(records.map(r => [r.date, r]));
  const keys = [...map.keys()].filter(k => k <= today).sort();
  if (!keys.length) return [];
  const goal = settings.sleepGoal * 60, out = [];
  const first = keyToIndex(keys[0]), last = keyToIndex(today);
  const empty = { hr: null, rhr: null, hrv: [], sleep: [], workouts: [] };

  for (let i = first; i <= last; i++) {
    const date = indexToKey(i), rec = map.get(date) || empty, prev = map.get(indexToKey(i - 1));
    const night = analyzeNight(rec.sleep);
    const d = { date, night, rhr: rec.rhr, hrv: null, hrvInfo: null, shr: null, sleepScore: null, sleepParts: null, debt: null };
    const h = nightHRV(prev, rec, night);
    if (h) { d.hrv = h.value; d.hrvInfo = h; }
    d.shr = sleepingHR(prev, rec, night, date);

    const past = out.slice(-BASE_DAYS);
    if (night) {
      const mids = out.slice(-14).filter(x => x.night).map(x => midOf(x.night));
      const s = sleepScore(night, goal, mids.length >= 5 ? median(mids) : null);
      d.sleepScore = s.score; d.sleepParts = s.parts;
    }
    let debt = 0;
    for (const x of [...out.slice(-13), d]) if (x.night) debt = Math.max(0, debt + goal - x.night.asleep - x.night.nap);
    d.debt = debt;

    const base = (get, floor) => {
      const v = past.map(get).filter(x => x != null);
      return { n: v.length, ready: v.length >= MIN_BASE, mean: mean(v), sd: Math.max(floor, sd(v)) };
    };
    const bHrv = base(x => x.hrv == null ? null : Math.log(x.hrv), 0.05);
    const bRhr = base(x => x.rhr, 1), bShr = base(x => x.shr, 1);
    d.base = {
      hrv: bHrv.ready ? { n: bHrv.n, mid: Math.exp(bHrv.mean), lo: Math.exp(bHrv.mean - bHrv.sd), hi: Math.exp(bHrv.mean + bHrv.sd) } : { n: bHrv.n },
      rhr: bRhr.ready ? { n: bRhr.n, mid: bRhr.mean, lo: bRhr.mean - bRhr.sd, hi: bRhr.mean + bRhr.sd } : { n: bRhr.n },
      shr: bShr.ready ? { n: bShr.n, mid: bShr.mean, lo: bShr.mean - bShr.sd, hi: bShr.mean + bShr.sd } : { n: bShr.n },
    };

    const comp = {};
    if (d.hrv != null && bHrv.ready) comp.hrv = zToPoints((Math.log(d.hrv) - bHrv.mean) / bHrv.sd);
    if (d.rhr != null && bRhr.ready) { comp.rhr = zToPoints((bRhr.mean - d.rhr) / bRhr.sd); d.rhrUsed = 'rhr'; }
    else if (d.shr != null && bShr.ready) { comp.rhr = zToPoints((bShr.mean - d.shr) / bShr.sd); d.rhrUsed = 'shr'; }
    if (d.sleepScore != null) comp.sleep = d.sleepScore;
    d.comp = comp;
    const have = Object.keys(comp);
    // Ein Score nur aus Schlaf wäre irreführend: mindestens HRV oder Puls muss dabei sein.
    const usable = have.length >= 2;
    const w = have.reduce((x, k) => x + WEIGHTS[k], 0);
    d.recovery = usable ? have.reduce((x, k) => x + WEIGHTS[k] * comp[k], 0) / w : null;
    d.partial = usable && have.length < 3;

    const rest = rec.rhr ?? bRhr.mean ?? d.shr ?? 60;
    Object.assign(d, analyzeDayLoad(rec, rest, settings.maxHR, date, labels));
    d.rest = rest;
    out.push(d);
    const avg = k => { const v = out.slice(-k).map(x => x.load).filter(x => x != null); return v.length >= k / 2 ? mean(v) : null; };
    d.acute = avg(7); d.chronic = avg(28);
  }
  return out;
}

export const zone = r => r == null ? null : r >= 67 ? 'hoch' : r >= 34 ? 'mittel' : 'niedrig';
export const targetStrain = r => r == null ? null : r >= 67 ? [50, 75] : r >= 34 ? [30, 50] : [0, 30];

/* ---------- Journal-Auswertung ---------- */

/** Vergleicht die Erholung am Morgen NACH Tagen mit und ohne Gewohnheit. */
export function journalImpact(days, journal, tag, metric = 'recovery') {
  const by = new Map(days.map(d => [d.date, d]));
  const yes = [], no = [];
  for (const j of journal.values()) {
    const v = by.get(addDays(j.date, 1))?.[metric];
    if (v == null) continue;
    (j.tags.includes(tag) ? yes : no).push(v);
  }
  const res = { nYes: yes.length, nNo: no.length, ready: yes.length >= 5 && no.length >= 5 };
  if (!res.ready) return res;
  res.yes = mean(yes); res.no = mean(no); res.diff = res.yes - res.no;
  const se = Math.sqrt(sd(yes) ** 2 / yes.length + sd(no) ** 2 / no.length);
  // Strenge Schwelle (3 Standardfehler): bei vielen Gewohnheiten gibt es sonst leicht Zufallstreffer.
  res.clear = se > 0 ? Math.abs(res.diff) / se >= 3 : res.diff !== 0;
  return res;
}
