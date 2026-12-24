// Diagramme als SVG. Antippen oder Pfeiltasten zeigen den Wert über dem Diagramm.
const NS = 'http://www.w3.org/2000/svg';

export function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'style') Object.assign(n.style, v);
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k in n && typeof v !== 'string') n[k] = v;
    else n.setAttribute(k, v === true ? '' : v);
  }
  n.append(...kids.flat(3).filter(k => k != null && k !== false));
  return n;
}
export function sv(tag, attrs = {}, ...kids) {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) n.setAttribute(k, v);
  n.append(...kids.flat());
  return n;
}
const css = name => `var(--${name})`;
const paint = (n, prop, value) => { n.style[prop] = value; return n; };

export function ring(pct, color) {
  const r = 96, c = 2 * Math.PI * r;
  const s = sv('svg', { viewBox: '0 0 216 216', 'aria-hidden': 'true' },
    paint(sv('circle', { cx: 108, cy: 108, r, fill: 'none', 'stroke-width': 14 }), 'stroke', css('line')));
  if (pct > 0) s.append(paint(sv('circle', { cx: 108, cy: 108, r, fill: 'none', 'stroke-width': 14, 'stroke-linecap': 'round', 'stroke-dasharray': `${c * pct / 100} ${c}`, transform: 'rotate(-90 108 108)' }), 'stroke', color));
  return s;
}

function ticks(lo, hi, fixed, n = 4) {
  const raw = (hi - lo) / n, p = 10 ** Math.floor(Math.log10(raw)), st = fixed || [1, 2, 2.5, 5, 10].map(x => x * p).find(x => x >= raw) || raw;
  const out = [];
  for (let v = Math.ceil(lo / st - 1e-9) * st; v <= hi + 1e-9; v += st) out.push(+v.toFixed(6));
  return out;
}

/**
 * data: [{ label, tick, v, lo, hi }]; type: 'line' | 'col'
 * color: Farbe oder Funktion (Wert → Farbe); band: Name des Normalbereichs; ref: { v, name }
 */
export function series({ data, type, color, fmt, tickFmt = v => String(v).replace('.', ','), min, max, band, ref, name, tickStep }) {
  const W = Math.min(innerWidth, 600) - 64, H = 168, L = 34, R = 8, T = 10, B = 22;
  const vals = data.filter(d => d.v != null);
  const box = el('div', { class: 'chart' });
  if (!vals.length) { box.append(el('p', { class: 'muted small' }, 'Für diesen Zeitraum gibt es noch keine Werte.')); return box; }
  const all = vals.map(d => d.v).concat(band ? data.flatMap(d => [d.lo, d.hi]).filter(x => x != null) : [], ref ? [ref.v] : []);
  let lo = min ?? Math.min(...all), hi = max ?? Math.max(...all);
  if (min == null) { const pad = Math.max((hi - lo) * 0.12, 1); lo = Math.max(0, lo - pad); hi += pad; } else if (max == null) hi *= 1.08;
  const step = (W - L - R) / data.length, x = i => L + step * (i + 0.5), y = v => T + (H - T - B) * (1 - (v - lo) / (hi - lo));
  const s = sv('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', tabindex: 0, 'aria-label': `${name}: ${vals.length} Werte, zuletzt ${fmt(vals.at(-1).v)}. Pfeiltasten zeigen einzelne Werte.` });
  for (const t of ticks(lo, hi, tickStep)) s.append(
    paint(sv('line', { x1: L, x2: W - R, y1: y(t), y2: y(t), 'stroke-width': 1 }), 'stroke', css('line')),
    sv('text', { x: L - 6, y: y(t) + 4, 'text-anchor': 'end' }, tickFmt(t)));
  const every = Math.ceil(data.length / 7);
  data.forEach((d, i) => { if ((data.length - 1 - i) % every === 0) s.append(sv('text', { x: Math.min(W - 16, Math.max(L + 12, x(i))), y: H - 5, 'text-anchor': 'middle' }, d.tick)); });

  if (band) {
    let run = [];
    const flush = () => { if (run.length > 1) s.append(paint(sv('path', { d: 'M' + run.map(i => `${x(i)},${y(data[i].hi)}`).join('L') + 'L' + [...run].reverse().map(i => `${x(i)},${y(data[i].lo)}`).join('L') + 'Z', opacity: 0.5 }), 'fill', css('axis'))); run = []; };
    data.forEach((d, i) => { if (d.lo != null) run.push(i); else flush(); }); flush();
  }
  const refLine = () => ref && s.append(paint(sv('line', { x1: L, x2: W - R, y1: y(ref.v), y2: y(ref.v), 'stroke-width': 1.5, 'stroke-dasharray': '6 4' }), 'stroke', css('ink2')));
  const cross = paint(sv('line', { y1: T, y2: H - B, 'stroke-width': 1, visibility: 'hidden' }), 'stroke', css('ink2'));
  const col = v => typeof color === 'function' ? color(v) : color;
  if (type === 'col') {
    const w = Math.max(1.5, Math.min(24, step - 2)), r = Math.min(4, w / 2);
    data.forEach((d, i) => {
      if (d.v == null) return;
      const a = x(i) - w / 2, top = Math.min(y(d.v), y(lo) - 1), q = Math.min(r, y(lo) - top);
      s.append(paint(sv('path', { d: `M${a},${y(lo)}V${top + q}Q${a},${top} ${a + q},${top}H${a + w - q}Q${a + w},${top} ${a + w},${top + q}V${y(lo)}Z` }), 'fill', col(d.v)));
    });
    refLine(); s.append(cross);
  } else {
    refLine(); s.append(cross);
    let path = '', open = false;
    data.forEach((d, i) => { if (d.v == null) { open = false; return; } path += (open ? 'L' : 'M') + x(i).toFixed(1) + ',' + y(d.v).toFixed(1); open = true; });
    s.append(paint(sv('path', { d: path, fill: 'none', 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }), 'stroke', col(0)));
    // Einzelne Tage ohne Nachbarn wären als Linie unsichtbar
    data.forEach((d, i) => { if (d.v != null && data[i - 1]?.v == null && data[i + 1]?.v == null) s.append(paint(sv('circle', { cx: x(i), cy: y(d.v), r: 2.5 }), 'fill', col(0))); });
  }
  const mark = sv('circle', { r: 4.5, 'stroke-width': 2 }); mark.style.fill = type === 'col' ? 'none' : col(0); mark.style.stroke = css('card');
  if (type !== 'col') s.append(mark);
  const read = el('p', { class: 'read row' });
  let at = data.length - 1; while (data[at].v == null) at--;
  const start = at;
  const show = (i, active) => {
    at = i; const d = data[i];
    read.replaceChildren(el('b', {}, d.v == null ? 'keine Daten' : fmt(d.v)), el('span', { class: 'muted small' }, d.label, d.lo != null && band ? ` · normal ${Math.round(d.lo)}–${fmt(d.hi)}` : ''));
    cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i)); cross.setAttribute('visibility', active ? 'visible' : 'hidden');
    if (d.v != null) { mark.setAttribute('cx', x(i)); mark.setAttribute('cy', y(d.v)); mark.setAttribute('visibility', 'visible'); } else mark.setAttribute('visibility', 'hidden');
  };
  show(at, false);
  const pick = e => { const b = s.getBoundingClientRect(); show(Math.max(0, Math.min(data.length - 1, Math.floor(((e.clientX - b.left) / b.width * W - L) / step))), true); };
  s.addEventListener('pointerdown', pick); s.addEventListener('pointermove', pick);
  s.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') show(start, false); });
  s.addEventListener('keydown', e => { const k = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (k) { e.preventDefault(); show(Math.max(0, Math.min(data.length - 1, at + k)), true); } });
  box.append(read, s);
  if (band || ref) box.append(el('div', { class: 'legend' },
    el('span', {}, el('i', { class: type === 'col' ? '' : 'l', style: { background: col(hi) } }), name),
    band && el('span', {}, el('i', { style: { background: css('axis') } }), band),
    ref && el('span', {}, '- - ', `${ref.name} ${fmt(ref.v)}`)));
  box.append(table(['Zeitraum', name], data.filter(d => d.v != null).reverse().map(d => [d.label, fmt(d.v)])));
  return box;
}

export function table(head, rows) {
  return el('details', {}, el('summary', {}, 'Als Tabelle'), el('div', { class: 'scroll' },
    el('table', {}, el('thead', {}, el('tr', {}, head.map(h => el('th', { scope: 'col' }, h)))), el('tbody', {}, rows.map(r => el('tr', {}, r.map(c => el('td', {}, c))))))));
}

/** Schlafverlauf: jede Phase hat eine eigene, beschriftete Zeile. */
export function hypnogram(runs, fmtTime) {
  const W = Math.min(innerWidth, 600) - 64, L = 46, rowH = 30, H = rowH * 4 + 24;
  const unspec = runs.every(r => r[2] === 2 || r[2] === 6);
  const rows = unspec ? [[6, 'Wach', '#e76624'], [2, 'Schlaf', '#338ced']] : [[6, 'Wach', '#e76624'], [5, 'REM', '#9dc8f7'], [3, 'Kern', '#338ced'], [4, 'Tief', '#1b64be']];
  const h = rowH * rows.length + 24, a = runs[0][0], b = runs.at(-1)[1], x = m => L + (W - L) * (m - a) / (b - a);
  const s = sv('svg', { viewBox: `0 0 ${W} ${unspec ? h : H}`, role: 'img', 'aria-label': 'Verlauf der Schlafphasen. Die Zeiten stehen in der Tabelle darunter.' });
  rows.forEach(([st, label, color], i) => {
    const y = i * rowH;
    s.append(sv('text', { x: 0, y: y + 19 }, label), paint(sv('line', { x1: L, x2: W, y1: y + rowH - 1, y2: y + rowH - 1 }), 'stroke', css('line')));
    for (const [p, q, t] of runs) if (t === st || (st === 3 && t === 2 && !unspec)) s.append(sv('rect', { x: x(p), y: y + 6, width: Math.max(1.5, x(q) - x(p)), height: 17, rx: 3, fill: color }));
  });
  for (let m = Math.ceil(a / 120) * 120; m <= b; m += 120) { const px = x(m); if (px > L + 14 && px < W - 14) s.append(sv('text', { x: px, y: rows.length * rowH + 18, 'text-anchor': 'middle' }, fmtTime(m * 60000))); }
  return el('div', { class: 'chart' }, s);
}

/** Puls über den Tag. */
export function pulse(hr, color) {
  const pts = [];
  for (let m = 0; m < 1440; m += 5) { let s = 0, n = 0; for (let i = m; i < m + 5; i++) if (hr[i]) { s += hr[i]; n++; } pts.push(n ? s / n : null); }
  const data = pts.map((v, i) => { const h = Math.floor(i / 12), mi = String(i % 12 * 5).padStart(2, '0'); return { v, label: `${h}:${mi} Uhr`, tick: '' }; });
  // Kurze Messpausen bis 20 Minuten verbinden, längere bleiben sichtbar offen.
  let last = -1; data.forEach((d, i) => { if (d.v == null) return; if (last >= 0 && i - last > 1 && i - last <= 4) for (let j = last + 1; j < i; j++) data[j].v = data[last].v + (d.v - data[last].v) * (j - last) / (i - last); last = i; });
  [0, 6, 12, 18].forEach(h => { data[h * 12].tick = h + ' Uhr'; });
  const box = series({ data, type: 'line', color, fmt: v => Math.round(v) + ' /min', name: 'Puls' });
  // Eigene Stundenbeschriftung statt der automatischen
  const s = box.querySelector('svg');
  if (s) {
    const W = s.viewBox.baseVal.width, H = s.viewBox.baseVal.height;
    s.querySelectorAll(`text[y="${H - 5}"]`).forEach(t => t.remove());
    [0, 6, 12, 18, 24].forEach(h => s.append(sv('text', { x: 34 + (W - 42) * h / 24, y: H - 5, 'text-anchor': h === 24 ? 'end' : 'middle' }, h)));
  }
  return box;
}
