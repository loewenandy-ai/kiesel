import * as C from './core.js';
import * as store from './store.js';
import { el, sv, ring, series, hypnogram, pulse, table } from './charts.js';
import { makeDemo } from './demo.js';

const $ = id => document.getElementById(id);
const view = $('view'), sheet = $('sheet');
let state, real, demo = false, days = [], byDate = new Map(), tab = 'heute', date, range = 30, busy = false;
let today = C.dayKey(Date.now());

/* ---------- Texte und Formate ---------- */

const toDate = k => new Date(+k.slice(0, 4), +k.slice(5, 7) - 1, +k.slice(8, 10), 12);
const fDay = new Intl.DateTimeFormat('de-DE', { weekday: 'short', day: 'numeric', month: 'short' });
const fShort = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'numeric' });
const fTime = new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit' });
const dayName = k => k === today ? 'Heute' : k === C.addDays(today, -1) ? 'Gestern' : fDay.format(toDate(k));
const time = ms => fTime.format(new Date(ms));
const hm = m => { m = Math.round(m); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`; };
const int = v => String(Math.round(v));
const dec = v => v.toFixed(1).replace('.', ',');
const signed = v => (v > 0 ? '+' : v < 0 ? '−' : '±') + Math.abs(Math.round(v));
const ZONE = { hoch: ['var(--good)', 'Gut erholt'], mittel: ['var(--warn)', 'Mäßig erholt'], niedrig: ['var(--crit)', 'Wenig erholt'] };
const zoneColor = r => r == null ? 'var(--axis)' : ZONE[C.zone(r)][0];
const WORKOUTS = { Running: 'Laufen', Cycling: 'Radfahren', Walking: 'Gehen', Hiking: 'Wandern', Swimming: 'Schwimmen', TraditionalStrengthTraining: 'Krafttraining', FunctionalStrengthTraining: 'Funktionelles Krafttraining', HighIntensityIntervalTraining: 'Intervalltraining', Yoga: 'Yoga', Rowing: 'Rudern', Elliptical: 'Crosstrainer', CoreTraining: 'Rumpftraining', Soccer: 'Fußball', Tennis: 'Tennis', Dance: 'Tanzen', SocialDance: 'Tanzen', CardioDance: 'Tanzen', Pilates: 'Pilates', StairClimbing: 'Treppensteigen', DownhillSkiing: 'Skifahren', CrossCountrySkiing: 'Langlauf', Climbing: 'Klettern', Boxing: 'Boxen', MixedCardio: 'Cardio', Cooldown: 'Cool-down', Other: 'Training' };
const TAGS = [
  ['Alkohol und Koffein', [['alkohol', 'Alkohol'], ['koffein', 'Koffein nach 14 Uhr']]],
  ['Essen und Trinken', [['spaetessen', 'Spät gegessen'], ['schweressen', 'Schwer gegessen'], ['wasser', 'Genug getrunken']]],
  ['Befinden', [['krank', 'Krank']]],
  ['Abendroutine', [['bildschirm', 'Bildschirm vor dem Schlafen'], ['lesen', 'Gelesen'], ['sauna', 'Sauna'], ['meditation', 'Meditation'], ['supplemente', 'Nahrungsergänzung']]],
];

const ICONS = {
  heute: 'M12 3a9 9 0 1 0 9 9M12 7v5l3 2', schlaf: 'M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5Z', belastung: 'M3 12h4l3-8 4 16 3-8h4',
  trends: 'M4 19V10M10 19V5M16 19v-7M22 19H2', journal: 'M6 3h12v18H6zM9.5 8h5M9.5 12h5M9.5 16h3', left: 'M15 5l-7 7 7 7', right: 'M9 5l7 7-7 7', close: 'M6 6l12 12M18 6 6 18',
  menu: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.5v5M9 14.5v5',
};
const icon = n => sv('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, sv('path', { d: ICONS[n] }));
const iconBtn = (n, label, onclick, disabled) => el('button', { class: 'icon', 'aria-label': label, 'data-fid': n, onclick, disabled: !!disabled }, icon(n));
const btn = (text, onclick, cls = '') => el('button', { class: 'btn ' + cls, onclick }, text);
const card = (title, ...kids) => el('section', { class: 'card' }, title && el('h2', {}, title), kids);
const p = (t, cls = 'muted small') => el('p', { class: cls }, t);
const meter = (pct, color) => el('div', { class: 'meter' }, el('i', { style: { width: C.clamp(pct, 0, 100) + '%', background: color } }));

let toastT;
function toast(t) { const n = $('toast'); n.textContent = t; n.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => n.classList.remove('on'), 2600); }
const guard = fn => async (...a) => { try { await fn(...a); } catch (e) { console.error(e); toast(e?.name === 'QuotaExceededError' ? 'Der Speicher ist voll.' : 'Das hat nicht geklappt: ' + (e?.message || 'unbekannter Fehler')); } };

/* ---------- Ablauf ---------- */

function recompute() {
  today = C.dayKey(Date.now());
  days = C.compute(state.days, state.settings, today, state.labels);
  byDate = new Map(days.map(d => [d.date, d]));
  if (!date || date > today) date = today;
}
function render(keepScroll = true) {
  const fid = document.activeElement?.dataset?.fid, y = scrollY;
  const page = !days.length && tab !== 'journal' ? [welcome()] : { heute: vHeute, schlaf: vSchlaf, belastung: vBelastung, trends: vTrends, journal: vJournal }[tab]();
  view.replaceChildren(...[header(), demo && demoBanner(), ...page].flat().filter(Boolean));
  $('tabs').replaceChildren(...[['heute', 'Heute'], ['schlaf', 'Schlaf'], ['belastung', 'Belastung'], ['trends', 'Trends'], ['journal', 'Journal']]
    .map(([id, t]) => el('button', { 'aria-current': tab === id ? 'page' : null, 'data-fid': 'tab-' + id, onclick: () => go(id) }, icon(id), t)));
  scrollTo(0, keepScroll ? y : 0);
  if (fid) document.querySelector(`[data-fid="${CSS.escape(fid)}"]`)?.focus({ preventScroll: true });
}
const go = id => { tab = id; render(false); };
const setDate = n => { date = C.addDays(date, n); render(); };

function header() {
  const min = days.length ? days[0].date : C.addDays(today, -365);
  const mid = tab === 'trends' || (!days.length && tab !== 'journal')
    ? el('div', { class: 'daynav' }, el('strong', {}, tab === 'trends' ? 'Trends' : 'Kiesel'))
    : el('div', { class: 'daynav' }, iconBtn('left', 'Vorheriger Tag', () => setDate(-1), date <= min), el('strong', {}, dayName(date)), iconBtn('right', 'Nächster Tag', () => setDate(1), date >= today));
  return el('header', { class: 'top' }, el('span', { class: 'icon' }), mid, iconBtn('menu', 'Daten und Einstellungen', openMenu));
}
const demoBanner = () => el('div', { class: 'banner' }, 'Du siehst erfundene Beispieldaten. ', el('button', { onclick: endDemo }, 'Beenden'));
function startDemo() { real = state; const d = makeDemo(today); state = { ...d, settings: { ...real.settings }, labels: [], custom: [], meta: {} }; demo = true; date = today; tab = 'heute'; sheet.close(); recompute(); render(false); }
function endDemo() { state = real; demo = false; date = today; recompute(); render(false); }

/* ---------- Willkommen ---------- */

const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

function welcome() {
  return el('div', {},
    el('div', { class: 'card' }, el('h1', {}, 'Wie erholt bist du heute?'),
      p('Kiesel berechnet deinen täglichen Score aus HRV, Ruhepuls und Schlaf. Verglichen wird nur mit deinen eigenen Normalwerten. Alle Daten bleiben auf diesem iPhone.', 'muted')),
    isIOS() && !standalone() && el('div', { class: 'banner' }, 'Zuerst installieren: Tippe in Safari auf Teilen und dann auf „Zum Home-Bildschirm“. Öffne Kiesel danach dort. Daten, die du hier im Browser lädst, erscheinen in der installierten App nicht.'),
    card('1. Historie laden', p('Öffne die Health-App, tippe oben rechts auf dein Profilbild und dann auf „Alle Gesundheitsdaten exportieren“. Sichere die ZIP-Datei in „Dateien“ und wähle sie hier aus.', 'muted'), btn('Health-Export auswählen', () => $('file').click(), 'main')),
    card('2. Täglich aktualisieren', p('Ein Kurzbefehl kopiert morgens deine neuen Werte. Hier fügst du sie mit einem Tipp ein.', 'muted'), el('div', { class: 'btns' }, btn('Kurzbefehl einrichten', openGuide), btn('Werte einfügen', paste))),
    btn('Erst mit Beispieldaten ansehen', startDemo));
}

/* ---------- Heute ---------- */

function whyNoScore(d) {
  if (!d) return ['Keine Daten', 'Für diesen Tag liegen keine Werte vor.'];
  const nothing = d.hrv == null && d.rhr == null && d.shr == null && !d.night;
  if (nothing) return ['Keine Werte', d.date === today ? 'Führe den Kurzbefehl aus und füge die Werte ein.' : 'Für diesen Tag liegen keine Werte vor.'];
  const n = Math.max(d.base.hrv.n, d.base.rhr.n, d.base.shr.n);
  if (n < C.MIN_BASE) return [`Noch ${C.MIN_BASE - n} ${C.MIN_BASE - n === 1 ? 'Tag' : 'Tage'}`, `Der Score braucht ${C.MIN_BASE} Vergleichstage. Bisher sind es ${n}.`];
  return ['Zu wenig Werte', 'HRV, Ruhepuls oder Schlaf fehlen. Mindestens zwei davon sind nötig.'];
}
function advice(d) {
  const t = C.targetStrain(d.recovery), z = C.zone(d.recovery);
  const lead = { hoch: 'Dein Körper wirkt gut erholt. Ein forderndes Training passt heute.', mittel: 'Ein mittleres Training passt heute besser als ein hartes.', niedrig: 'Plane heute eher Ruhe oder leichte Bewegung ein.' }[z];
  const low = Object.entries(d.comp).sort((a, b) => a[1] - b[1])[0];
  const why = low && low[1] < 45 ? { hrv: ' Am stärksten drückt die niedrige HRV.', rhr: ' Am stärksten drückt der erhöhte Ruhepuls.', sleep: ' Am stärksten drückt der Schlaf.' }[low[0]] : '';
  return [lead + why, `Ziel für die Belastung: ${t[0]}–${t[1]} %`];
}
function factor(name, val, sub, pts, w, color) {
  return el('div', {}, el('div', { class: 'row' }, el('strong', {}, name), el('strong', {}, val)),
    el('div', { class: 'row small muted' }, el('span', {}, sub), el('span', {}, pts == null ? 'zählt nicht mit' : `${int(pts)} ${int(pts) === "1" ? "Punkt" : "Punkte"} · ${w} %`)),
    pts != null && el('div', { style: { marginTop: '8px' } }, meter(pts, color)));
}
const range2 = (b, unit) => b.mid == null ? `Normalwert nach ${C.MIN_BASE} Tagen (bisher ${b.n})` : `Normal ${int(b.lo)}–${int(b.hi)} ${unit}`;

function vHeute() {
  const d = byDate.get(date), out = [];
  if (date === today && !demo && (!d || d.recovery == null || !d.night)) out.push(el('div', { style: { marginBottom: '12px' } }, btn('Werte einfügen', paste, 'main')));
  const r = d?.recovery, none = r == null ? whyNoScore(d) : null;
  out.push(el('section', { class: 'card hero' },
    el('div', { class: 'ring', role: 'img', 'aria-label': none ? 'Kein Erholungs-Score' : `Erholung ${int(r)} von 100` }, ring(r ?? 0, zoneColor(r)),
      el('div', {}, none ? el('span', { class: 'none' }, none[0]) : [el('span', { class: 'muted small' }, 'Erholung'), el('b', {}, int(r)), el('span', { class: 'small' }, ZONE[C.zone(r)][1])])),
    none && p(none[1]), d?.partial && p('Eingeschränkt genau: Es fehlt ein Wert, die anderen zählen entsprechend mehr.')));
  if (d) {
    const t = C.targetStrain(r);
    out.push(el('div', { class: 'duo' },
      el('button', { class: 'card', onclick: () => go('schlaf') }, p('Schlaf'), el('div', { class: 'big' }, d.sleepScore == null ? '–' : int(d.sleepScore)), p(d.night ? hm(d.night.asleep) : 'keine Daten')),
      el('button', { class: 'card', onclick: () => go('belastung') }, p('Belastung'), el('div', { class: 'big' }, d.strain == null ? '–' : int(d.strain) + ' %'), p(t ? `Ziel ${t[0]}–${t[1]} %` : 'noch kein Ziel'))));
    if (r != null) { const [a, b] = advice(d); out.push(card(date === today ? 'Empfehlung für heute' : 'Empfehlung für diesen Tag', el('p', {}, a), p(b))); }
    const shr = d.rhrUsed === 'shr' || (d.rhr == null && d.shr != null);
    const wsum = Object.keys(d.comp).reduce((x, k) => x + C.WEIGHTS[k], 0) || 1, w = k => r == null ? C.WEIGHTS[k] * 100 : Math.round(C.WEIGHTS[k] / wsum * 100);
    out.push(card('Daraus entsteht dein Score', el('div', { class: 'list' },
      factor('HRV', d.hrv == null ? 'fehlt' : int(d.hrv) + ' ms', range2(d.base.hrv, 'ms') + (d.hrvInfo?.source === 'morgen' ? ' · Messung am Morgen' : ''), d.comp.hrv, w('hrv'), 'var(--hrv)'),
      factor(shr ? 'Schlafpuls' : 'Ruhepuls', shr ? int(d.shr) + ' /min' : d.rhr == null ? 'fehlt' : int(d.rhr) + ' /min', range2(shr ? d.base.shr : d.base.rhr, '/min') + (shr ? ' · Ruhepuls fehlt noch' : ''), d.comp.rhr, w('rhr'), 'var(--rhr)'),
      factor('Schlaf', d.night ? hm(d.night.asleep) : 'fehlt', `Ziel ${dec(state.settings.sleepGoal)} h`, d.comp.sleep, w('sleep'), 'var(--sleep)'))));
  }
  const week = Array.from({ length: 7 }, (_, i) => C.addDays(date, i - 6)).map(k => ({ v: byDate.get(k)?.recovery ?? null, label: dayName(k), tick: fDay.format(toDate(k)).slice(0, 2) }));
  if (week.some(x => x.v != null)) out.push(card('Erholung, 7 Tage', series({ data: week, type: 'col', color: zoneColor, fmt: int, min: 0, max: 100, name: 'Erholung' })));
  if (!demo && date === today && r != null) {
    const hr = state.days.get(date)?.hr, m = hr ? hr.findLastIndex(x => x > 0) : -1;
    out.push(card('Daten', p(m >= 0 ? `Letzter Pulswert: ${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')} Uhr. Für die aktuelle Belastung den Kurzbefehl erneut ausführen.` : 'Für heute gibt es noch keine Pulswerte.'), btn('Werte einfügen', paste)));
  }
  if (!demo && date === today && state.days.size > 14 && Date.now() - (state.meta.backupAt || state.meta.firstAt || 0) > 30 * C.DAY)
    out.push(card('Sicherung', p('Deine Daten liegen nur auf diesem iPhone. Eine Sicherung schützt sie, falls du die App löschst oder das Gerät wechselst.'), btn('Jetzt sichern', backup)));
  return out;
}

/* ---------- Schlaf ---------- */

function vSchlaf() {
  const d = byDate.get(date), n = d?.night;
  if (!n) return [card('Schlaf', p('Für diese Nacht liegen keine Schlafdaten vor.', 'muted'), !demo && date === today && btn('Werte einfügen', paste, 'main'))];
  const names = { dauer: ['Dauer', `Ziel ${dec(state.settings.sleepGoal)} h`], effizienz: ['Effizienz', `${int(n.eff * 100)} % der Zeit geschlafen`], phasen: ['Tief- und REM-Schlaf', `${int(n.deep / n.asleep * 100)} % tief, ${int(n.rem / n.asleep * 100)} % REM`], rhythmus: ['Regelmäßigkeit', 'Schlafmitte im Vergleich zu den letzten 14 Tagen'] };
  const total = d.sleepParts.reduce((x, q) => x + q.w, 0);
  const st = n.hasStages ? [['Tief', n.deep], ['REM', n.rem], ['Kern', n.core], n.unspecified ? ['Ohne Phase', n.unspecified] : null, ['Wach', n.awake]].filter(Boolean) : [['Schlaf ohne Phasen', n.asleep], ['Wach', n.awake]];
  const last = days.filter(x => x.date <= date).slice(-14);
  return [
    el('section', { class: 'card' }, el('div', { class: 'row' }, el('div', {}, p('Geschlafen'), el('div', { class: 'big' }, hm(n.asleep))), el('div', {}, p('Schlaf-Score'), el('div', { class: 'big' }, int(d.sleepScore)))),
      p(`${time(n.start)} bis ${time(n.end)} Uhr` + (n.nap >= 10 ? ` · dazu ${hm(n.nap)} Nickerchen` : ''))),
    card('Verlauf', hypnogram(n.runs, time), el('table', {}, el('tbody', {}, st.map(([a, m]) => el('tr', {}, el('td', {}, a), el('td', {}, hm(m)), el('td', {}, a === 'Wach' ? '' : int(m / n.asleep * 100) + ' %'))))),
      el('details', {}, el('summary', {}, 'Zeiten als Tabelle'), el('div', { class: 'scroll' }, el('table', {}, el('tbody', {}, n.runs.map(q => el('tr', {}, el('td', {}, `${time(q[0] * C.MIN)}–${time(q[1] * C.MIN)}`), el('td', {}, { 2: 'Schlaf', 3: 'Kern', 4: 'Tief', 5: 'REM', 6: 'Wach' }[q[2]])))))))),
    card('Daraus entsteht der Schlaf-Score', el('div', { class: 'list' }, d.sleepParts.map(q => factor(names[q.id][0], int(q.p), names[q.id][1], q.p, Math.round(q.w / total * 100), 'var(--sleep)')))),
    card('Schlafdefizit', el('div', { class: 'big' }, hm(d.debt)), p(d.debt < 60 ? 'Du bist fast ausgeglichen.' : 'Aufgelaufen in den letzten 14 Tagen gegenüber deinem Ziel. Nächte ohne Daten zählen nicht.')),
    card('Schlafdauer, 14 Tage', series({ data: last.map(x => ({ v: x.night ? x.night.asleep / 60 : null, label: dayName(x.date), tick: fShort.format(toDate(x.date)) })), type: 'col', color: 'var(--sleep)', fmt: v => hm(v * 60), min: 0, tickStep: 2, ref: { v: state.settings.sleepGoal, name: 'Ziel' }, name: 'Schlaf' })),
  ];
}

/* ---------- Belastung ---------- */

const actName = a => WORKOUTS[a.type] || a.type || 'Erkannte Aktivität';
function vBelastung() {
  const d = byDate.get(date), rec = state.days.get(date), out = [];
  if (!d || d.strain == null) out.push(card('Belastung', p('Für diesen Tag liegen keine Pulsdaten vor.', 'muted'), !demo && date === today && btn('Werte einfügen', paste, 'main')));
  else {
    const t = C.targetStrain(d.recovery);
    const m = el('div', { class: 'meter target' }, el('i', { style: { width: d.strain + '%', background: 'var(--strain)' } }), t && el('em', { style: { left: t[0] + '%', width: t[1] - t[0] + '%' } }));
    const txt = !t ? 'Ein Ziel gibt es, sobald dein Erholungs-Score berechnet ist.' : d.strain < t[0] ? `Unter dem Zielbereich von ${t[0]}–${t[1]} %.` : d.strain <= t[1] ? `Im Zielbereich von ${t[0]}–${t[1]} %.` : `Über dem Zielbereich von ${t[0]}–${t[1]} %. Plane genug Erholung ein.`;
    out.push(el('section', { class: 'card' }, p(date === today ? 'Belastung bisher' : 'Belastung'), el('div', { class: 'big' }, int(d.strain) + ' %'), m, p(txt)));
    out.push(card('Puls', pulse(rec.hr, 'var(--strain)')));
  }
  if (d) {
    out.push(card('Aktivitäten', d.activities.length ? el('div', { class: 'list' }, d.activities.map(a => {
      const body = [el('div', { class: 'row' }, el('strong', {}, actName(a)), el('strong', {}, a.strain == null ? '–' : int(a.strain) + ' %')),
        p([`${time(a.start)} Uhr`, hm((a.end - a.start) / C.MIN), a.avg && `Ø ${a.avg}, max. ${a.max} /min`, a.kcal && a.kcal + ' kcal'].filter(Boolean).join(' · '))];
      return a.detected ? el('div', {}, body, el('button', { class: 'link small', onclick: () => nameActivity(a) }, a.type ? 'Umbenennen' : 'Benennen')) : el('div', {}, body);
    })) : p('Keine Aktivität über 10 Minuten mit erhöhtem Puls.')));
    if (d.zones) {
      const mx = state.settings.maxHR, top = Math.max(...d.zones, 1), nm = ['Sehr leicht', 'Leicht', 'Moderat', 'Hart', 'Maximal'];
      out.push(card('Pulszonen', el('div', { class: 'list' }, d.zones.map((z, i) => el('div', {}, el('div', { class: 'row' }, el('span', {}, `${i + 1} · ${nm[i]}`), el('strong', {}, hm(z))),
        el('div', { class: 'small muted' }, `${Math.round(mx * (0.5 + i / 10))}–${i === 4 ? mx : Math.round(mx * (0.6 + i / 10)) - 1} /min`), el('div', { style: { marginTop: '6px' } }, meter(z / top * 100, 'var(--strain)')))).reverse())));
    }
    if (d.acute != null && d.chronic > 0) {
      const q = Math.round((d.acute / d.chronic - 1) * 100);
      out.push(card('Trainingsumfang', el('div', { class: 'big' }, signed(q) + ' %'), p(Math.abs(q) <= 15 ? 'Deine letzten 7 Tage entsprechen etwa deinem Schnitt der letzten 28 Tage.' : `Deine letzten 7 Tage liegen ${q > 0 ? 'über' : 'unter'} deinem Schnitt der letzten 28 Tage.`)));
    }
  }
  return out;
}
function nameActivity(a) {
  const sel = el('select', { 'aria-label': 'Art der Aktivität' }, Object.entries(WORKOUTS).filter(([k]) => !['SocialDance', 'CardioDance'].includes(k)).map(([k, v]) => el('option', { value: k, selected: a.type === k }, v)));
  openSheet('Aktivität benennen', p(`${time(a.start)} Uhr, ${hm((a.end - a.start) / C.MIN)}`), el('div', { class: 'field' }, 'Art', sel), btn('Speichern', guard(async () => {
    state.labels = state.labels.filter(l => Math.min(l.end, a.end) <= Math.max(l.start, a.start)).concat({ start: a.start, end: a.end, type: sel.value });
    if (!demo) await store.putKV('labels', state.labels);
    sheet.close(); recompute(); render();
  }), 'main'));
}

/* ---------- Trends ---------- */

function buckets(get, lo, hi) {
  const from = C.addDays(today, -range + 1), list = Array.from({ length: range }, (_, i) => C.addDays(from, i)), step = range > 90 ? 7 : 1;
  const a = [], avg = (ks, f) => C.mean(ks.map(k => byDate.get(k)).filter(Boolean).map(f).filter(v => v != null));
  for (let e = list.length; e > 0; e -= step) {
    const ks = list.slice(Math.max(0, e - step), e);
    if (ks.length < step) break;
    a.unshift({ v: avg(ks, get), lo: lo ? avg(ks, lo) : null, hi: hi ? avg(ks, hi) : null, label: step === 1 ? dayName(ks[0]) : `Woche ab ${fShort.format(toDate(ks[0]))}`, tick: range === 7 ? fDay.format(toDate(ks[0])).slice(0, 2) : fShort.format(toDate(ks[0])) });
  }
  return a;
}
function vTrends() {
  const cmp = (get, fmt, better) => {
    const v = (a, b) => C.mean(days.slice(a, b).map(get).filter(x => x != null)), n = days.length, now = v(Math.max(0, n - range), n), old = n >= range * 2 ? v(n - 2 * range, n - range) : null;
    if (now == null) return null;
    const diff = old == null ? null : now - old, flat = diff != null && Math.abs(diff) < 0.25 * C.sd(days.slice(-range * 2).map(get).filter(x => x != null));
    return p(`Ø ${fmt(now)}` + (diff == null ? '' : flat ? ', praktisch unverändert zum Zeitraum davor' : `, ${diff > 0 ? 'höher' : 'niedriger'} als im Zeitraum davor (${fmt(old)})` + (better ? (diff > 0) === (better > 0) ? ' – günstig' : ' – ungünstig' : '')));
  };
  const c = (title, get, fmt, o, better) => card(title, series({ data: buckets(get, o.lo, o.hi), fmt, ...o, name: o.name || title }), cmp(get, fmt, better));
  const g = state.settings.sleepGoal;
  return [
    el('div', { class: 'seg', role: 'group', 'aria-label': 'Zeitraum' }, [[7, '7 Tage'], [30, '30 Tage'], [90, '90 Tage'], [365, '1 Jahr']].map(([n, t]) => el('button', { 'aria-pressed': String(range === n), 'data-fid': 'r' + n, onclick: () => { range = n; render(); } }, t))),
    range > 90 && el('div', { style: { margin: '0 4px 12px' } }, p('Jeder Balken und Punkt ist der Mittelwert einer Woche.')),
    c('Erholung', d => d.recovery, int, { type: 'col', color: zoneColor, min: 0, max: 100 }, 1),
    el('div', { class: 'legend', style: { margin: '-4px 4px 14px' } }, [['var(--good)', 'gut ab 67'], ['var(--warn)', 'mäßig 34–66'], ['var(--crit)', 'wenig unter 34']].map(([a, b]) => el('span', {}, el('i', { style: { background: a } }), b))),
    c('HRV im Schlaf', d => d.hrv, v => int(v) + ' ms', { type: 'line', color: 'var(--hrv)', band: 'Dein Normalbereich', lo: d => d.base.hrv.lo, hi: d => d.base.hrv.hi, name: 'HRV' }, 1),
    c('Ruhepuls', d => d.rhr, v => int(v) + ' /min', { type: 'line', color: 'var(--rhr)', band: 'Dein Normalbereich', lo: d => d.base.rhr.lo, hi: d => d.base.rhr.hi }, -1),
    c('Schlafdauer', d => d.night ? d.night.asleep / 60 : null, v => hm(v * 60), { type: 'col', color: 'var(--sleep)', min: 0, tickStep: 2, ref: { v: g, name: 'Ziel' } }, 1),
    c('Belastung', d => d.strain, v => int(v) + ' %', { type: 'col', color: 'var(--strain)', min: 0, max: 100 }),
  ].filter(Boolean);
}

/* ---------- Journal ---------- */

const saveJournal = guard(async (j, redraw = true) => { state.journal.set(j.date, j); if (!demo) await store.putJournal(j); if (redraw) render(); });
function vJournal() {
  const saved = state.journal.get(date), j = saved || { date, tags: [], stress: null, mood: null, note: '' };
  // Immer vom gespeicherten Stand ausgehen: eine Notiz wird ohne Neuzeichnen gesichert.
  const cur = () => state.journal.get(j.date) || j;
  const upd = o => saveJournal({ ...cur(), ...o });
  const toggle = id => upd({ tags: cur().tags.includes(id) ? cur().tags.filter(x => x !== id) : [...cur().tags, id] });
  const chip = (id, t) => el('button', { class: 'chip', 'aria-pressed': String(j.tags.includes(id)), 'data-fid': 't-' + id, onclick: () => toggle(id) }, t);
  const scale = (key, a, b) => el('div', {}, el('div', { class: 'row small muted' }, el('span', {}, a), el('span', {}, b)), el('div', { class: 'chips', style: { flexWrap: 'nowrap', marginTop: '6px' } }, [1, 2, 3, 4, 5].map(n => el('button', { class: 'chip', style: { flex: '1', padding: '8px 0' }, 'aria-pressed': String(j[key] === n), 'aria-label': `${key === 'stress' ? 'Stress' : 'Stimmung'} ${n} von 5`, 'data-fid': key + n, onclick: () => upd({ [key]: j[key] === n ? null : n }) }, n))));
  const note = el('textarea', { rows: 2, placeholder: 'Notiz', 'aria-label': 'Notiz', onchange: e => saveJournal({ ...cur(), note: e.target.value }, false) }); note.value = j.note || '';
  const out = [
    p(saved ? 'Gespeichert. Der Eintrag zählt für die Erholung am nächsten Morgen.' : 'Was war an diesem Tag? Ein Eintrag zählt für die Erholung am nächsten Morgen.', 'muted'),
    el('div', { style: { height: '12px' } }),
    ...TAGS.map(([t, list]) => card(t, el('div', { class: 'chips' }, list.map(([id, n]) => chip(id, n))), t === 'Befinden' && el('div', {}, el('strong', {}, 'Stress'), scale('stress', 'niedrig', 'hoch')), t === 'Befinden' && el('div', {}, el('strong', {}, 'Stimmung'), scale('mood', 'schlecht', 'sehr gut')))),
    card('Eigene', state.custom.length > 0 && el('div', { class: 'chips' }, state.custom.map(c => chip(c.id, c.name))), el('button', { class: 'link', onclick: addCustom }, 'Gewohnheit hinzufügen')),
    card('Notiz', note),
    !saved && btn('Nichts davon, Tag speichern', () => upd({})),
    saved && btn('Eintrag löschen', guard(async () => { state.journal.delete(date); if (!demo) await store.deleteJournal(date); render(); }), 'danger'),
    el('div', { style: { height: '12px' } }), impact(),
  ];
  return out;
}
function addCustom() {
  const inp = el('input', { class: 'text', maxlength: '40', placeholder: 'z. B. Spaziergang', 'aria-label': 'Name der Gewohnheit' });
  openSheet('Gewohnheit hinzufügen', inp, btn('Hinzufügen', guard(async () => {
    const name = inp.value.trim(); if (!name) return inp.focus();
    if ([...TAGS.flatMap(t => t[1].map(x => x[1])), ...state.custom.map(c => c.name)].some(x => x.toLowerCase() === name.toLowerCase())) return toast('Diese Gewohnheit gibt es schon.');
    state.custom = [...state.custom, { id: 'e' + Date.now(), name }];
    if (!demo) await store.putKV('custom', state.custom);
    sheet.close(); render();
  }), 'main'));
  inp.focus();
}
function impact() {
  const J = new Map([...state.journal].map(([k, v]) => [k, { ...v, tags: [...v.tags, v.stress >= 4 && '_stress', v.mood && v.mood <= 2 && '_mood'].filter(Boolean) }]));
  const names = [...TAGS.flatMap(t => t[1]), ['_stress', 'Hoher Stress (4–5)'], ['_mood', 'Schlechte Stimmung (1–2)'], ...state.custom.map(c => [c.id, c.name])];
  const rows = names.map(([id, n]) => [n, C.journalImpact(days, J, id)]).filter(([, r]) => r.nYes > 0);
  const ready = rows.filter(r => r[1].ready).sort((a, b) => Math.abs(b[1].diff) - Math.abs(a[1].diff)), wait = rows.filter(r => !r[1].ready);
  return card('Einfluss auf deine Erholung', p('Vergleich der Erholung am Morgen danach. Das zeigt einen Zusammenhang, keinen Beweis für eine Ursache.'),
    rows.length ? el('div', { class: 'list' }, ready.map(([n, r]) => el('div', {}, el('div', { class: 'row' }, el('strong', {}, n), el('strong', {}, `${signed(r.diff)} Punkte`)), p(`${r.clear ? (r.diff > 0 ? 'Deutlich besser' : 'Deutlich schlechter') : 'Unsicher, kann Zufall sein'} · ${r.nYes} Tage mit, ${r.nNo} ohne`))),
      wait.map(([n, r]) => el('div', {}, el('div', { class: 'row' }, el('span', {}, n), el('span', { class: 'muted small' }, 'zu wenig Tage')), p(`${r.nYes} mit, ${r.nNo} ohne. Nötig sind je 5.`)))) : p('Sobald du Einträge hast und am nächsten Tag ein Score vorliegt, erscheint hier der Vergleich.'));
}

/* ---------- Dialoge ---------- */

function openSheet(title, ...kids) {
  sheet.replaceChildren(el('div', { class: 'top' }, el('h1', { style: { fontSize: '22px' } }, title), iconBtn('close', 'Schließen', () => sheet.close())), ...kids.flat().filter(Boolean).map(k => el('div', { style: { marginBottom: '12px' } }, k)));
  if (!sheet.open) sheet.showModal();
  sheet.scrollTop = 0;
}
sheet.addEventListener('click', e => { if (e.target === sheet && !busy) sheet.close(); });
sheet.addEventListener('cancel', e => { if (busy) e.preventDefault(); });

function openMenu() {
  const s = state.settings;
  const field = (label, key, lo, hi, step) => {
    const i = el('input', { type: 'number', inputmode: 'decimal', min: String(lo), max: String(hi), step: String(step), 'aria-label': label, onchange: guard(async () => {
      const v = parseFloat(i.value.replace(',', '.'));
      if (!(v >= lo && v <= hi)) { i.value = s[key]; return toast(`Bitte einen Wert von ${lo} bis ${hi} eingeben.`); }
      s[key] = v; if (!demo) await store.putKV('settings', s); recompute(); render(); toast('Gespeichert');
    }) });
    i.value = s[key]; return el('div', { class: 'field' }, label, i);
  };
  const n = state.days.size, lastRec = [...state.days.keys()].sort().at(-1);
  openSheet('Daten und Einstellungen',
    demo ? card('Beispieldaten', p('Beende die Beispieldaten, um eigene Werte zu laden.'), btn('Beispieldaten beenden', () => { sheet.close(); endDemo(); }, 'main')) :
      card('Apple Health', p(n ? `${n} Tage gespeichert, zuletzt ${dayName(lastRec)}.` : 'Noch keine Daten geladen.'), el('div', { class: 'btns' }, btn('Werte einfügen', paste, 'main'), btn('Health-Export laden', () => $('file').click()), btn('Kurzbefehl einrichten', openGuide))),
    card('Persönliche Werte', field('Maximalpuls (/min)', 'maxHR', 120, 230, 1), field('Schlafziel (Stunden)', 'sleepGoal', 5, 11, 0.25)),
    !demo && card('Sicherung', p('Deine Daten liegen nur auf diesem Gerät. Die Sicherungsdatei ist nicht verschlüsselt, bewahre sie sicher auf.'), el('div', { class: 'btns' }, btn('Sicherung erstellen', backup), btn('Sicherung einspielen', () => $('backup').click()))),
    btn('So wird gerechnet', openMethod),
    !demo && !n && btn('Beispieldaten ansehen', startDemo),
    !demo && btn('Alle Daten löschen', confirmDelete, 'danger'));
}
function confirmDelete() {
  openSheet('Alle Daten löschen?', p('Health-Werte, Journal und Einstellungen werden von diesem Gerät entfernt. Das lässt sich nur mit einer Sicherung rückgängig machen. Apple Health bleibt unverändert.', ''),
    el('div', { class: 'btns' }, btn('Endgültig löschen', guard(async () => { await store.clearAll(); await load(); sheet.close(); render(false); toast('Alle Daten gelöscht'); }), 'danger'), btn('Abbrechen', () => sheet.close())));
}
function openMethod() {
  const S = (t, ...x) => card(t, x.map(y => el('p', { class: 'small' }, y)));
  openSheet('So wird gerechnet',
    S('Erholung', 'HRV zählt 50 %, Ruhepuls 25 %, Schlaf 25 %.', 'HRV und Ruhepuls werden mit Mittelwert und Standardabweichung deiner letzten 60 Tage verglichen. Genau dein Normalwert ergibt 66 Punkte, eine Standardabweichung schlechter 33, eine besser 89.', 'Die HRV ist das geometrische Mittel aller Messungen im Schlaf. Fehlt der Ruhepuls von Apple noch, zählt der Schlafpuls: das ruhigste Viertel deiner Schlafminuten.', 'Fehlt ein Wert, zählen die anderen entsprechend mehr. Der Score braucht mindestens zwei Werte und 7 Vergleichstage.'),
    S('Schlaf', 'Dauer 50 %, Tief- und REM-Schlaf 20 %, Effizienz 15 %, Regelmäßigkeit 15 %. Volle Punkte gibt es ab deinem Schlafziel, 13 % Tief- und 20 % REM-Schlaf, 92 % Effizienz und höchstens 30 Minuten Abweichung vom üblichen Rhythmus.'),
    S('Belastung', 'Jede Minute ab 30 % deiner Pulsreserve zählt, hohe Pulswerte deutlich stärker (Trainingsimpuls nach Banister). 100 % wird nie ganz erreicht. Eine Stunde bei 150 /min ergibt mit Ruhepuls 55 und Maximalpuls 195 rund 44 %.', 'Phasen ohne Pulsmessung über 10 Minuten zählen nicht.'),
    S('Grenzen', 'Die Gewichtung ist eine eigene Festlegung, nicht die Formel von Bevel oder Apple. Die Werte können deshalb von anderen Apps abweichen.', 'Kiesel ist kein Medizinprodukt und ersetzt keinen ärztlichen Rat.'));
}

const TEMPLATE = `#HRV
[HRV: Startdatum]
=
[HRV: Wert]
#RUHEPULS
[Ruhepuls: Startdatum]
=
[Ruhepuls: Wert]
#PULS
[Puls: Startdatum]
=
[Puls: Wert]
#SCHLAF
[Schlaf: Startdatum]
=
[Schlaf: Enddatum]
=
[Schlaf: Wert]`;
function openGuide() {
  const li = (...x) => el('li', {}, x);
  openSheet('Kurzbefehl einrichten',
    p('Einmalig, etwa 10 Minuten. Die Namen können je nach iOS-Version leicht abweichen.'),
    card('1. Werte suchen', el('ol', {}, li('Öffne die App „Kurzbefehle“ und tippe auf +.'), li('Suche nach „Health“ und füge die Aktion zum Suchen von Health-Messungen hinzu (englisch „Find Health Samples“).'), li('Stelle als Typ „Herzfrequenzvariabilität“ ein. Filter: Startdatum liegt in den letzten 2 Tagen. Lass „Limit“ aus.'), li('Füge dieselbe Aktion noch dreimal hinzu: für „Ruheherzfrequenz“, „Herzfrequenz“ und „Schlaf“.'))),
    card('2. Text zusammensetzen', el('ol', {}, li('Füge darunter die Aktion „Text“ hinzu und setze diese Vorlage ein.'), li('Ersetze jede eckige Klammer durch die Variable aus der passenden Suche. Tippe die Variable an und wähle Startdatum, Enddatum oder Wert.')), el('pre', {}, TEMPLATE), btn('Vorlage kopieren', guard(async () => { await navigator.clipboard.writeText(TEMPLATE); toast('Vorlage kopiert'); }))),
    card('3. Kopieren', el('ol', {}, li('Füge die Aktion „In Zwischenablage kopieren“ hinzu.'), li('Nenne den Kurzbefehl „Kiesel“ und führe ihn einmal aus. Erlaube den Zugriff auf Health.'), li('Öffne Kiesel und tippe auf „Werte einfügen“. Danach siehst du, wie viele Werte angekommen sind.'))),
    p('Tipp: Unter „Automation“ kannst du den Kurzbefehl nach dem Aufstehen starten lassen. Das iPhone muss dabei entsperrt sein.'),
    btn('Werte einfügen', paste, 'main'));
}

/* ---------- Import ---------- */

async function paste() {
  if (demo) return;
  let t = '';
  try { t = await navigator.clipboard.readText(); } catch { return pasteManual(); }
  if (!/^#\s*(HRV|RUHEPULS|PULS|SCHLAF)/mi.test(t)) return pasteManual('In der Zwischenablage liegt kein Text aus dem Kurzbefehl. Führe ihn aus und versuche es noch einmal.');
  await takeText(t);
}
function pasteManual(msg) {
  const a = el('textarea', { rows: 6, 'aria-label': 'Text aus dem Kurzbefehl', placeholder: 'Hier lange tippen und „Einsetzen“ wählen' });
  openSheet('Werte einfügen', p(msg || 'Setze den Text aus dem Kurzbefehl in das Feld ein.', ''), a, btn('Übernehmen', () => takeText(a.value), 'main'), btn('Kurzbefehl einrichten', openGuide));
}
const takeText = guard(async t => {
  const r = C.parseShortcut(t);
  if (/\[(HRV|Ruhepuls|Puls|Schlaf): /.test(t)) r.problems = ['Im Kurzbefehl stehen noch Platzhalter in eckigen Klammern. Ersetze sie durch die Variablen.'];
  if (r.ok) await takeDays(r.days);
  result(r);
});
async function takeDays(list) {
  await store.mergeDays(state, list);
  if (!state.meta.firstAt) { state.meta.firstAt = Date.now(); await store.putKV('meta', state.meta); }
  navigator.storage?.persist?.().catch(() => {});
  date = null; recompute(); tab = 'heute'; render(false);
}
function result({ days: list, count: c, latest, problems = [] }) {
  const ok = list.length > 0;
  openSheet(ok ? 'Werte übernommen' : 'Keine Werte gefunden',
    ok && el('table', {}, el('tbody', {}, [['HRV', c.hrv], ['Ruhepuls', c.rhr], ['Puls', c.hr], ['Schlafabschnitte', c.sleep], c.workouts ? ['Trainings', c.workouts] : null].filter(Boolean).map(([a, b]) => el('tr', {}, el('td', {}, a), el('td', {}, b.toLocaleString('de-DE')))))),
    ok && p(`Neuester Wert: ${dayName(C.dayKey(latest))}, ${time(latest)} Uhr. ${list.length} ${list.length === 1 ? 'Tag' : 'Tage'} aktualisiert.`),
    ok && (!c.hrv || !c.sleep) && el('div', { class: 'banner' }, `${[!c.hrv && 'HRV', !c.sleep && 'Schlaf'].filter(Boolean).join(' und ')} fehlt. Prüfe, ob die Watch nachts Daten erfasst hat und der Zugriff in Health erlaubt ist.`),
    problems.map(x => el('div', { class: 'banner' }, x)),
    btn(ok ? 'Zum Score' : 'Schließen', () => sheet.close(), 'main'), !ok && btn('Kurzbefehl einrichten', openGuide));
}

$('file').addEventListener('change', guard(async e => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f || busy) return;
  busy = true;
  const bar = el('progress', { max: '1' }), t = p('Datei wird geöffnet …');
  const w = new Worker('worker.js', { type: 'module' });
  const stop = () => { busy = false; w.terminate(); };
  openSheet('Export wird gelesen', t, bar, p('Lass Kiesel dabei geöffnet. Große Exporte können einige Minuten dauern.'), btn('Abbrechen', () => { stop(); sheet.close(); }));
  sheet.querySelector('.icon').hidden = true;
  const failed = m => { stop(); openSheet('Import nicht möglich', p(m, ''), btn('Andere Datei wählen', () => $('file').click(), 'main')); };
  w.onerror = () => failed('Der Import wurde unerwartet beendet. Schließe andere Apps und versuche es noch einmal.');
  w.onmessage = guard(async ({ data: d }) => {
    if (d.progress != null) { bar.value = d.progress; t.textContent = `${Math.round(d.progress * 100)} % gelesen`; return; }
    if (d.error) return failed(d.error);
    stop();
    if (d.days.length) await takeDays(d.days);
    result(d);
  });
  w.postMessage(f);
}));

/* ---------- Sicherung ---------- */

const backup = guard(async () => {
  const f = new File([store.makeBackup(state)], `Kiesel-Sicherung-${today}.json`, { type: 'application/json' });
  if (isIOS() && navigator.canShare?.({ files: [f] })) {
    try { await navigator.share({ files: [f] }); } catch (e) { if (e.name === 'AbortError') return; throw e; }
  } else {
    const a = el('a', { href: URL.createObjectURL(f), download: f.name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }
  state.meta.backupAt = Date.now(); await store.putKV('meta', state.meta); render(); toast('Sicherung erstellt');
});
$('backup').addEventListener('change', guard(async e => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  const b = store.readBackup(await f.text());
  const apply = guard(async () => { await store.restore(b); await load(); sheet.close(); tab = 'heute'; render(false); toast('Sicherung eingespielt'); });
  openSheet('Sicherung einspielen?', p(`${b.days.length} Tage und ${b.journal.length} ${b.journal.length === 1 ? "Journaleintrag" : "Journaleinträge"}. Alle Daten, die jetzt in der App sind, werden ersetzt.`, ''), el('div', { class: 'btns' }, btn('Ersetzen', apply, 'main'), btn('Abbrechen', () => sheet.close())));
}));

/* ---------- Start ---------- */

async function load() {
  state = await store.loadAll(); demo = false; date = null;
  state.settings = { ...C.DEFAULTS, ...state.settings };
  recompute();
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && state && C.dayKey(Date.now()) !== today) { const was = date === today; recompute(); if (was) date = today; render(); } });
let lastW = innerWidth; addEventListener('resize', () => { if (state && innerWidth !== lastW) { lastW = innerWidth; render(); } });

try {
  await store.open(new URLSearchParams(location.search).get('db') || undefined);
  await load(); render(false);
  if (state.days.size) navigator.storage?.persist?.().catch(() => {});
} catch (e) {
  console.error(e);
  view.replaceChildren(el('div', { class: 'card' }, el('h1', {}, 'Kein Speicher verfügbar'), p('Kiesel kann auf diesem Gerät nichts speichern. Im privaten Modus geht das nicht. Öffne die App normal in Safari.', 'muted')));
}
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(e => console.warn('Offline-Betrieb nicht verfügbar', e));
