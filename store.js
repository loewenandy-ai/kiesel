// Speicherung ausschließlich lokal auf dem Gerät (IndexedDB).
import { mergeDay } from './core.js';

let db;
const req = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const done = tx => new Promise((ok, no) => { tx.oncomplete = () => ok(); tx.onerror = tx.onabort = () => no(tx.error || new Error('Speichern abgebrochen')); });

export async function open(name = 'kiesel') {
  const r = indexedDB.open(name, 1);
  r.onupgradeneeded = () => {
    r.result.createObjectStore('days', { keyPath: 'date' });
    r.result.createObjectStore('journal', { keyPath: 'date' });
    r.result.createObjectStore('kv');
  };
  db = await req(r);
}
export async function loadAll() {
  const tx = db.transaction(['days', 'journal', 'kv']);
  const [days, journal, settings, labels, custom, meta] = await Promise.all([
    req(tx.objectStore('days').getAll()), req(tx.objectStore('journal').getAll()),
    ...['settings', 'labels', 'custom', 'meta'].map(k => req(tx.objectStore('kv').get(k))),
  ]);
  return {
    days: new Map(days.map(d => [d.date, d])), journal: new Map(journal.map(j => [j.date, j])),
    settings: settings || null, labels: labels || [], custom: custom || [], meta: meta || {},
  };
}
/** Führt neue Tage mit vorhandenen zusammen, alles in einer Transaktion. */
export async function mergeDays(state, days) {
  const tx = db.transaction('days', 'readwrite'), s = tx.objectStore('days'), merged = [];
  for (const d of days) { const m = mergeDay(state.days.get(d.date), d); s.put(m); merged.push(m); }
  await done(tx);
  for (const m of merged) state.days.set(m.date, m);
}
export async function putJournal(j) { const tx = db.transaction('journal', 'readwrite'); tx.objectStore('journal').put(j); await done(tx); }
export async function deleteJournal(date) { const tx = db.transaction('journal', 'readwrite'); tx.objectStore('journal').delete(date); await done(tx); }
export async function putKV(k, v) { const tx = db.transaction('kv', 'readwrite'); tx.objectStore('kv').put(v, k); await done(tx); }
export async function clearAll() {
  const tx = db.transaction(['days', 'journal', 'kv'], 'readwrite');
  for (const s of ['days', 'journal', 'kv']) tx.objectStore(s).clear();
  await done(tx);
}

/* ---------- Sicherung ---------- */

const b64 = u8 => { let s = ''; for (const x of u8) s += String.fromCharCode(x); return btoa(s); };
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

export function makeBackup(state) {
  return JSON.stringify({
    app: 'kiesel', version: 1, created: new Date().toISOString(),
    days: [...state.days.values()].map(d => ({ ...d, hr: d.hr ? b64(d.hr) : null })),
    journal: [...state.journal.values()], settings: state.settings, labels: state.labels, custom: state.custom,
  });
}
const isKey = k => typeof k === 'string' && /^\d{4}-\d\d-\d\d$/.test(k);
export function readBackup(text) {
  let o;
  try { o = JSON.parse(text); } catch { throw new Error('Die Datei ist keine gültige Sicherung.'); }
  if (o?.app !== 'kiesel' || o.version !== 1 || !Array.isArray(o.days) || !Array.isArray(o.journal)) throw new Error('Die Datei ist keine Kiesel-Sicherung.');
  const days = o.days.map(d => {
    const hr = d.hr ? unb64(d.hr) : null;
    if (!isKey(d.date) || (hr && hr.length !== 1440) || ![d.hrv, d.sleep, d.workouts].every(Array.isArray)) throw new Error('Die Sicherung ist beschädigt.');
    return { ...d, hr };
  });
  if (!o.journal.every(j => isKey(j.date) && Array.isArray(j.tags))) throw new Error('Die Sicherung ist beschädigt.');
  return { days, journal: o.journal, settings: o.settings || null, labels: o.labels || [], custom: o.custom || [] };
}
export async function restore(b) {
  const tx = db.transaction(['days', 'journal', 'kv'], 'readwrite');
  for (const s of ['days', 'journal', 'kv']) tx.objectStore(s).clear();
  for (const d of b.days) tx.objectStore('days').put(d);
  for (const j of b.journal) tx.objectStore('journal').put(j);
  const kv = tx.objectStore('kv');
  if (b.settings) kv.put(b.settings, 'settings');
  kv.put(b.labels, 'labels'); kv.put(b.custom, 'custom'); kv.put({ backupAt: Date.now() }, 'meta');
  await done(tx);
}
