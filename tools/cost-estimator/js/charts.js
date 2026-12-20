import { fmtCost, fmtMins, escHtml } from './formatters.js';

const P = { t: 16, r: 16, b: 32, l: 62 };

export function chartPointIndex(x, width, count, line = false) {
  const plotWidth = width - P.l - P.r;
  if (plotWidth <= 0 || count < 1 || x < P.l || x > width - P.r) return -1;
  const fraction = (x - P.l) / plotWidth;
  return line ? Math.round(fraction * (count - 1)) : Math.min(count - 1, Math.floor(fraction * count));
}

function setupCanvas(cv, h) {
  const palette = getComputedStyle(cv);
  const grid = palette.getPropertyValue('--line');
  const label = palette.getPropertyValue('--muted');
  const ink = palette.getPropertyValue('--ink');
  const dpr = devicePixelRatio || 1;
  const w = cv.parentElement.getBoundingClientRect().width;
  cv.width = w * dpr; cv.height = h * dpr;
  cv.style.height = h + 'px';
  const c = cv.getContext('2d'); c.scale(dpr, dpr);
  return { c, w, h, grid, label, ink };
}

function ceilNice(v) {
  if (v <= 0) return 1;
  const m = Math.pow(10, Math.floor(Math.log10(v))), n = v / m;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * m;
}

function drawHLine(c, y, x1, x2, color) {
  if (y < P.t) return;
  c.strokeStyle = color;
  c.setLineDash([5, 4]);
  c.lineWidth = 1;
  c.beginPath();
  c.moveTo(x1, y);
  c.lineTo(x2, y);
  c.stroke();
  c.setLineDash([]);
}

export function drawLine(cv, datasets, opts = {}) {
  const { c, w, h, grid, label } = setupCanvas(cv, opts.height || 200);
  const cw = w - P.l - P.r, ch = h - P.t - P.b;
  let minX = Number.POSITIVE_INFINITY;
  let mX = 0;
  let mY = 0;
  for (const ds of datasets) {
    for (const p of ds.data) {
      if (p.x < minX) minX = p.x;
      if (p.x > mX) mX = p.x;
      if (p.y > mY) mY = p.y;
    }
  }
  if (!Number.isFinite(minX)) minX = 0;
  if (mY === 0) mY = 1;
  if (opts.limitY) mY = Math.max(mY, opts.limitY * (opts.limitY < mY * 1.3 ? 1.1 : 0.4));
  const nM = ceilNice(mY);
  const tx = v => P.l + ((v - minX) / Math.max(mX - minX, 1)) * cw;
  const ty = v => P.t + ch - (v / nM) * ch;

  c.strokeStyle = grid; c.lineWidth = 1;
  for (let i = 0; i <= 5; i++) {
    const yv = (nM / 5) * i, yp = ty(yv);
    c.beginPath(); c.moveTo(P.l, yp); c.lineTo(w - P.r, yp); c.stroke();
    c.fillStyle = label; c.font = '11px "Geist Mono", monospace'; c.textAlign = 'right';
    c.fillText(opts.yFmt ? opts.yFmt(yv) : yv.toFixed(1), P.l - 8, yp + 3.5);
  }
  const xRange = Math.max(mX - minX, 1);
  const xSt = Math.max(1, Math.ceil(xRange / Math.max(1, Math.min(8, Math.floor(cw / 32)))));
  c.fillStyle = label; c.textAlign = 'center'; c.font = '11px "Geist Mono", monospace';
  for (let x = minX; x <= mX; x += xSt) c.fillText(x, tx(x), h - P.b + 18);

  const colors = getComputedStyle(cv);
  if (opts.thresholdY) drawHLine(c, ty(opts.thresholdY), P.l, w - P.r, colors.getPropertyValue('--accent-ink'));
  if (opts.limitY) drawHLine(c, ty(opts.limitY), P.l, w - P.r, colors.getPropertyValue('--negative'));

  for (const ds of datasets) {
    if (!ds.data.length) continue;
    if (ds.data.length === 1) {
      c.fillStyle = ds.color;
      c.beginPath();
      c.arc(tx(ds.data[0].x), ty(ds.data[0].y), 4, 0, Math.PI * 2);
      c.fill();
      continue;
    }
    c.beginPath(); c.moveTo(tx(ds.data[0].x), ty(ds.data[0].y));
    for (let i = 1; i < ds.data.length; i++) c.lineTo(tx(ds.data[i].x), ty(ds.data[i].y));
    c.lineTo(tx(ds.data[ds.data.length - 1].x), ty(0)); c.lineTo(tx(ds.data[0].x), ty(0)); c.closePath();
    const g = c.createLinearGradient(0, P.t, 0, P.t + ch);
    g.addColorStop(0, ds.color + '25'); g.addColorStop(1, ds.color + '02');
    c.fillStyle = g; c.fill();
    c.beginPath(); c.moveTo(tx(ds.data[0].x), ty(ds.data[0].y));
    for (let i = 1; i < ds.data.length; i++) c.lineTo(tx(ds.data[i].x), ty(ds.data[i].y));
    c.strokeStyle = ds.color; c.lineWidth = 2; c.stroke();
    for (const p of ds.data) {
      if (p.compaction) { c.fillStyle = '#f59e0b'; c.beginPath(); c.arc(tx(p.x), ty(p.y), 5, 0, Math.PI * 2); c.fill(); }
      if (p.cacheDrop) { c.fillStyle = '#f87171'; c.beginPath(); c.arc(tx(p.x), ty(p.y), 5, 0, Math.PI * 2); c.fill(); }
    }
  }

  // Legend
  const markers = [];
  if (datasets[0]?.data.some(p => p.compaction)) markers.push({ c: '#f59e0b', l: 'Compaction' });
  if (datasets[0]?.data.some(p => p.cacheDrop)) markers.push({ c: '#f87171', l: 'Cache Drop' });
  let lx = P.l + 6;
  for (const mk of markers) {
    c.fillStyle = mk.c; c.beginPath(); c.arc(lx + 5, P.t + 9, 4, 0, Math.PI * 2); c.fill();
    c.fillStyle = label; c.font = '11px Geist, sans-serif'; c.textAlign = 'left';
    c.fillText(mk.l, lx + 13, P.t + 13); lx += c.measureText(mk.l).width + 28;
  }
}

export function drawStackedBars(cv, data, opts = {}) {
  const { c, w, h, grid, label } = setupCanvas(cv, opts.height || 200);
  const cw = w - P.l - P.r, ch = h - P.t - P.b;
  let mY = 0;
  for (const d of data) { let s = 0; for (const seg of d.segments) s += seg.value; if (s > mY) mY = s; }
  if (mY === 0) mY = 1;
  const nM = ceilNice(mY);
  const ty = v => P.t + ch - (v / nM) * ch;

  c.strokeStyle = grid; c.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const yv = (nM / 4) * i, yp = ty(yv);
    c.beginPath(); c.moveTo(P.l, yp); c.lineTo(w - P.r, yp); c.stroke();
    c.fillStyle = label; c.font = '11px "Geist Mono", monospace'; c.textAlign = 'right';
    c.fillText(opts.yFmt ? opts.yFmt(yv) : yv.toFixed(2), P.l - 8, yp + 3.5);
  }

  const gap = cw / data.length, bW = Math.min(22, gap * 0.7);
  for (let i = 0; i < data.length; i++) {
    const d = data[i], cx = P.l + gap * i + gap / 2;
    let yBottom = P.t + ch;
    for (const seg of d.segments) {
      if (seg.value <= 0) continue;
      const segH = (seg.value / nM) * ch;
      c.fillStyle = seg.color;
      c.fillRect(cx - bW / 2, yBottom - segH, bW, segH);
      yBottom -= segH;
    }
    if (d.compaction || d.cacheDrop) {
      const totalH = d.segments.reduce((s, seg) => s + (seg.value / nM) * ch, 0);
      c.strokeStyle = d.compaction ? '#f59e0b88' : '#f8717188';
      c.lineWidth = 1.5;
      c.strokeRect(cx - bW / 2 - 1, P.t + ch - totalH - 1, bW + 2, totalH + 2);
    }
  }

  const xSt = Math.max(1, Math.ceil(data.length / Math.max(1, Math.min(10, Math.floor(cw / 32)))));
  c.fillStyle = label; c.textAlign = 'center'; c.font = '11px "Geist Mono", monospace';
  for (let i = 0; i < data.length; i += xSt) c.fillText(data[i].x, P.l + gap * i + gap / 2, h - P.b + 16);

}

export function drawDonut(cv, segs) {
  const { c, w, h, label, ink } = setupCanvas(cv, 160);
  const cx = w / 2, cy = h / 2, oR = Math.min(w, h) / 2 - 8, iR = oR * 0.62;
  const tot = segs.reduce((s, x) => s + x.value, 0);
  if (tot === 0 || oR <= 0) return;
  let a = -Math.PI / 2;
  for (const s of segs) {
    const sw = (s.value / tot) * Math.PI * 2;
    c.beginPath(); c.arc(cx, cy, oR, a, a + sw); c.arc(cx, cy, iR, a + sw, a, true); c.closePath();
    c.fillStyle = s.color; c.fill(); a += sw;
  }
  c.fillStyle = ink; c.font = '600 16px Geist, sans-serif';
  c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(fmtCost(tot), cx, cy - 5);
  c.font = '11px Geist, sans-serif'; c.fillStyle = label; c.fillText('total', cx, cy + 12);
}

export function buildModelBars(id, rows) {
  const el = document.getElementById(id);
  const bars = rows.slice(0, 6).map(row => ({
    label: row.model.shortName,
    value: row.costPerSuccessfulOutcome,
    time: row.timeToGoodOutcomeMins,
    color: row.model.color,
  }));
  const mx = Math.max(...bars.map(b => b.value), 0.01);
  el.innerHTML = '';
  for (const b of bars) {
    const it = document.createElement('div');
    it.className = 'bar-item';
    const pct = (b.value / mx) * 130;
    it.innerHTML = `<div class="bar-amount">${escHtml(fmtCost(b.value))}</div>
      <div class="bar-fill" style="height:${pct}px;background:${escHtml(b.color)}40;border:1.5px solid ${escHtml(b.color)}"></div>
      <div class="bar-label">${escHtml(b.label)}</div>
      <div class="bar-sub">${escHtml(fmtMins(b.time))}</div>`;
    el.appendChild(it);
  }
}
