// Answer-key reader: reads a printed 正解・配点一覧 table from a photo, on the device.
// Works on ImageData-like {data,width,height}. Needs OMR (omr.js) for binarize/components.
(function (root) {
'use strict';
const OMR = root.OMR || require('./omr.js');
const { integral, binarize, components } = OMR._internal;
const NW = 20, NH = 28;

// Gray image with red (and pink) ink turned white, so red check marks and scores vanish.
function keyGray(img) {
  const { data, width: w, height: h } = img, g = new Uint8Array(w * h);
  for (let i = 0, j = 0; j < g.length; i += 4, j++) {
    const r = data[i], gg = data[i + 1], b = data[i + 2];
    g[j] = (r - Math.max(gg, b) > 40) ? 255 : Math.min(r, gg, b);
  }
  return g;
}
function pct(arr, p) { const s = Float32Array.from(arr).sort(); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; }
// Normalised glyph: height scaled to NH, aspect kept, centred, ink=1 bg=0.
function normGlyph(g, w, h, x0, y0, x1, y1) {
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
  let s = NH / bh; if (bw * s > NW) s = NW / bw;
  const ox = (NW - bw * s) / 2, oy = (NH - bh * s) / 2;
  const m = Math.max(2, Math.round(bh * 0.25)), around = [];
  for (let y = Math.max(0, y0 - m); y <= Math.min(h - 1, y1 + m); y++) for (let x = Math.max(0, x0 - m); x <= Math.min(w - 1, x1 + m); x++) around.push(g[y * w + x]);
  const ink = pct(around, 0.03), bg = pct(around, 0.85), den = Math.max(20, bg - ink);
  const at = (x, y) => { // bilinear
    x = Math.min(w - 1, Math.max(0, x)); y = Math.min(h - 1, Math.max(0, y));
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, x2 = Math.min(w - 1, xi + 1), y2 = Math.min(h - 1, yi + 1);
    return (g[yi * w + xi] * (1 - fx) + g[yi * w + x2] * fx) * (1 - fy) + (g[y2 * w + xi] * (1 - fx) + g[y2 * w + x2] * fx) * fy;
  };
  const v = new Float32Array(NW * NH);
  for (let ty = 0; ty < NH; ty++) for (let tx = 0; tx < NW; tx++) {
    let acc = 0;
    for (let sy = 0; sy < 3; sy++) for (let sx = 0; sx < 3; sx++) {
      const X = x0 - 0.5 + (tx + (sx + 0.5) / 3 - ox) / s, Y = y0 - 0.5 + (ty + (sy + 0.5) / 3 - oy) / s;
      if (X < x0 - 1 || X > x1 + 1 || Y < y0 - 1 || Y > y1 + 1) { acc += 0; continue; }
      acc += Math.min(1, Math.max(0, (bg - at(X, Y)) / den));
    }
    v[ty * NW + tx] = acc / 9;
  }
  return { v, ar: bw / bh };
}
function unit(v) {
  let m = 0; for (const x of v) m += x; m /= v.length;
  const o = new Float32Array(v.length); let n = 0;
  for (let i = 0; i < v.length; i++) { o[i] = v[i] - m; n += o[i] * o[i]; }
  n = Math.sqrt(n) || 1; for (let i = 0; i < v.length; i++) o[i] /= n;
  return o;
}
function shifted(v, dx, dy) {
  const o = new Float32Array(NW * NH);
  for (let y = 0; y < NH; y++) for (let x = 0; x < NW; x++) { const X = x - dx, Y = y - dy; if (X >= 0 && Y >= 0 && X < NW && Y < NH) o[y * NW + x] = v[Y * NW + X]; }
  return o;
}
function prepTemplate(sym, v, ar, src) { return { sym, u: unit(v), ar, src }; }
// Best match per symbol: {sym: score}
function scoreAll(glyph, tpls, allowed) {
  const shifts = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => unit(shifted(glyph.v, dx, dy)));
  const best = {};
  for (const t of tpls) {
    if (allowed && !allowed.includes(t.sym)) continue;
    let s = -1;
    for (const u of shifts) { let d = 0; for (let i = 0; i < u.length; i++) d += u[i] * t.u[i]; if (d > s) s = d; }
    s -= 0.25 * Math.abs(Math.log(glyph.ar / t.ar)); // shape width matters (1 vs 7, etc.)
    if (best[t.sym] === undefined || s > best[t.sym]) best[t.sym] = s;
  }
  return best;
}
function classify(glyph, tpls, allowed) {
  const sc = scoreAll(glyph, tpls, allowed);
  const ranked = Object.entries(sc).sort((a, b) => b[1] - a[1]);
  if (!ranked.length) return { sym: null, score: 0, margin: 0 };
  return { sym: ranked[0][0], score: ranked[0][1], margin: ranked.length > 1 ? ranked[0][1] - ranked[1][1] : 1, ranked: ranked.slice(0, 3) };
}

let GENERIC = null;
function genericTemplates() {
  if (GENERIC) return GENERIC;
  const T = root.KEY_TPL || require('./keytpl.js');
  GENERIC = [];
  for (const [sym, ar, hex] of T.tpl) {
    const v = new Float32Array(NW * NH);
    for (let i = 0; i < v.length; i++) v[i] = parseInt(hex[i], 16) / 15;
    GENERIC.push(prepTemplate(sym, v, ar, 'font'));
  }
  return GENERIC;
}

function dilate(b, w, h) {
  const o = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!b[y * w + x]) continue;
    for (let dy = -1; dy <= 1; dy++) { const yy = y + dy; if (yy < 0 || yy >= h) continue; for (let dx = -1; dx <= 1; dx++) { const xx = x + dx; if (xx >= 0 && xx < w) o[yy * w + xx] = 1; } }
  }
  return o;
}
// Linear fit x = a + b*y
function fitLine(pts) {
  const n = pts.length; if (n < 2) return { a: n ? pts[0][0] : 0, b: 0 };
  let sy = 0, sx = 0, syy = 0, sxy = 0;
  for (const [x, y] of pts) { sy += y; sx += x; syy += y * y; sxy += x * y; }
  const d = n * syy - sy * sy; const b = d ? (n * sxy - sy * sx) / d : 0;
  return { a: (sx - b * sy) / n, b };
}
// Row spacing: typical gap between neighbours, ignoring the bigger gaps at subtotal rows or missed boxes.
function rowPitch(ys) {
  const d = ys.slice(1).map((y, i) => y - ys[i]).filter(x => x > 0).sort((a, b) => a - b);
  if (!d.length) return 0;
  const base = d[Math.floor(d.length * 0.25)];
  return median(d.filter(x => x > base * 0.7 && x < base * 1.3));
}
function median(a) { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; }

// Find the small framed squares that hold the answer numbers (解答番号).
function findNumberBoxes(b, lab, comps, w, h) {
  const S = Math.max(w, h);
  const cand = comps.filter(c => c.w > S * 0.01 && c.w < S * 0.05 && c.h > S * 0.008 && c.h < S * 0.04 &&
    c.w / c.h > 0.9 && c.w / c.h < 2.2 && c.area / (c.w * c.h) < 0.45 && c.area / (c.w * c.h) > 0.08);
  const hollow = cand.filter(c => {
    let inner = 0;
    for (let y = Math.round(c.y0 + c.h * 0.25); y < c.y1 - c.h * 0.25; y++) for (let x = Math.round(c.x0 + c.w * 0.25); x < c.x1 - c.w * 0.25; x++) if (lab[y * w + x] === c.id) inner++;
    if (inner > c.w * c.h * 0.02) return false;
    // all four sides present
    const side = (xs, ys) => { let hit = 0, n = 0; for (const [x, y] of xs.flatMap(x => ys.map(y => [x, y]))) { n++; if (lab[y * w + x] === c.id) hit++; } return hit / n; };
    const band = Math.max(2, Math.round(c.h * 0.15));
    const rng = (a, z) => { const o = []; for (let i = a; i <= z; i++) o.push(i); return o; };
    const midX = rng(Math.round(c.x0 + c.w * 0.2), Math.round(c.x1 - c.w * 0.2)), midY = rng(Math.round(c.y0 + c.h * 0.2), Math.round(c.y1 - c.h * 0.2));
    const top = midX.filter(x => rng(c.y0, c.y0 + band).some(y => lab[y * w + x] === c.id)).length / midX.length;
    const bot = midX.filter(x => rng(c.y1 - band, c.y1).some(y => lab[y * w + x] === c.id)).length / midX.length;
    const lft = midY.filter(y => rng(c.x0, c.x0 + band).some(x => lab[y * w + x] === c.id)).length / midY.length;
    const rgt = midY.filter(y => rng(c.x1 - band, c.x1).some(x => lab[y * w + x] === c.id)).length / midY.length;
    return Math.min(top, bot, lft, rgt) > 0.85;
  });
  if (hollow.length < 3) return [];
  // keep the dominant size
  const mw = median(hollow.map(c => c.w)), mh = median(hollow.map(c => c.h));
  return hollow.filter(c => Math.abs(c.w - mw) < mw * 0.22 && Math.abs(c.h - mh) < mh * 0.22);
}
// Split boxes into vertical columns (left half / right half of the table).
function boxColumns(boxes) {
  const s = [...boxes].sort((a, b) => a.cx - b.cx), cols = [];
  const bw = median(boxes.map(c => c.w));
  for (const c of s) {
    const last = cols[cols.length - 1];
    if (last && c.cx - last[last.length - 1].cx < bw * 1.5) last.push(c); else cols.push([c]);
  }
  return cols.filter(c => c.length >= 2).map(col => col.sort((a, b) => a.cy - b.cy));
}

// Main entry. opts.rows: expected number of answers (optional).
function readKey(img, opts = {}) {
  const { width: w, height: h } = img, g = keyGray(img), I = integral(g, w, h), S = Math.max(w, h);
  const b = binarize(g, w, h, I, Math.round(S / 80), 0.8);
  const { lab, comps } = components(b, w, h);
  // Box rules are thin and light: try a few thresholds and keep the one that finds the most boxes.
  let boxes = [];
  for (const [k, r] of [[0.9, 40], [0.85, 40], [0.9, 80], [0.8, 40]]) {
    const bb = binarize(g, w, h, I, Math.round(S / r), k), cc = components(bb, w, h);
    const found = findNumberBoxes(bb, cc.lab, cc.comps, w, h);
    if (found.length > boxes.length) boxes = found;
  }
  const cols = boxColumns(boxes);
  if (!cols.length) return { ok: false, error: 'boxes', boxes };
  const bw = median(boxes.map(c => c.w)), bh = median(boxes.map(c => c.h));
  // glyph-sized components (digits, letters)
  let glyphs = comps.filter(c => c.h > bh * 0.35 && c.h < bh * 1.05 && c.w < bw * 0.9 && c.w > 1);
  // merge pieces of one glyph that sit on top of each other (broken strokes)
  glyphs.sort((a, b) => a.x0 - b.x0);
  const merged = [];
  for (const c of glyphs) {
    const m = merged.find(o => c.x0 <= o.x1 + 1 && c.x1 >= o.x0 - 1 && c.y0 <= o.y1 + bh * 0.15 && c.y1 >= o.y0 - bh * 0.15);
    if (m) { m.x0 = Math.min(m.x0, c.x0); m.x1 = Math.max(m.x1, c.x1); m.y0 = Math.min(m.y0, c.y0); m.y1 = Math.max(m.y1, c.y1); m.parts.push(c); }
    else merged.push({ x0: c.x0, x1: c.x1, y0: c.y0, y1: c.y1, parts: [c] });
  }
  for (const m of merged) { m.cx = (m.x0 + m.x1) / 2; m.cy = (m.y0 + m.y1) / 2; m.w = m.x1 - m.x0 + 1; m.h = m.y1 - m.y0 + 1; }
  glyphs = merged.filter(m => m.h > bh * 0.45);

  const gen = genericTemplates(), warnings = [];
  const insideBox = gl => boxes.some(bx => gl.cx > bx.x0 && gl.cx < bx.x1 && gl.cy > bx.y0 && gl.cy < bx.y1);

  // Per column of boxes: glyphs to its right grouped into printed columns (by offset in box widths).
  const cells = [];
  cols.forEach((col, ci) => {
    const line = fitLine(col.map(c => [c.cx, c.cy]));
    const pitch = rowPitch(col.map(c => c.cy)) || bh * 1.4;
    const nextX = ci + 1 < cols.length ? median(cols[ci + 1].map(c => c.x0)) : w;
    const yTop = col[0].cy - pitch * 0.6, yBot = col[col.length - 1].cy + pitch * 0.6;
    const mine = glyphs.filter(gl => !insideBox(gl) && gl.cy > yTop && gl.cy < yBot)
      .map(gl => ({ gl, dx: (gl.cx - (line.a + line.b * gl.cy)) / bw }))
      .filter(o => o.dx > 0.6 && o.gl.cx < nextX - bw * 0.3);
    mine.sort((p, q) => p.dx - q.dx);
    const clusters = [];
    for (const o of mine) {
      const last = clusters[clusters.length - 1];
      if (last && o.dx - last.items[last.items.length - 1].dx < 0.35) last.items.push(o); else clusters.push({ items: [o] });
    }
    const big = clusters.filter(cl => cl.items.length >= Math.max(2, col.length * 0.4));
    for (const cl of big) {
      cl.dx = median(cl.items.map(o => o.dx));
      let ds = 0, ls = 0;
      for (const o of cl.items) {
        o.ng = normGlyph(g, w, h, o.gl.x0, o.gl.y0, o.gl.x1, o.gl.y1);
        ds += classify(o.ng, gen, '0123456789').score; ls += classify(o.ng, gen, 'abcd').score;
      }
      cl.digit = ds / cl.items.length; cl.letter = ls / cl.items.length;
      cl.isDigit = cl.digit > 0.5 && cl.digit > cl.letter + 0.03;
    }
    // 正解 = the first column right of the number box; 配点 = the next column that reads as digits
    // (the チェック column in between is empty, red, or hand-marked, so it does not read as clean digits;
    // the 対応 column reads as letters).
    const firstIdx = big.findIndex(cl => cl.digit > 0.45 || cl.letter > 0.45);
    const ans = firstIdx >= 0 ? big[firstIdx] : null;
    const pts = ans ? big.slice(firstIdx + 1).find(cl => cl.isDigit) || null : null;
    cells.push({ ci, pitch, line, col, clusters: big, ans, pts, tilt: -line.b });
  });

  // Rows: one per number box, plus a row where 正解 has a glyph but no box was found there.
  const rows = [];
  for (const side of cells) {
    const sr = side.col.map(bx => ({ col: side.ci, box: bx, x: bx.cx, y: bx.cy }));
    side.rowY = (r, x) => r.y + side.tilt * (x - r.x); // rows tilt with the photo
    if (side.ans) for (const o of side.ans.items) {
      if (!sr.some(r => Math.abs(side.rowY(r, o.gl.cx) - o.gl.cy) < side.pitch * 0.4)) {
        const x = side.line.a + side.line.b * o.gl.cy;
        sr.push({ col: side.ci, box: null, x, y: o.gl.cy - side.tilt * (o.gl.cx - x) });
      }
    }
    sr.sort((p, q) => p.y - q.y);
    side.rows = sr; rows.push(...sr);
    side.pitch = rowPitch(sr.map(r => r.y)) || side.pitch;
  }
  rows.forEach((r, i) => { r.no = i + 1; });

  // In-photo templates: the digits printed in the number boxes (1, 2, 3, ...), kept only where the
  // font templates agree with the expected number, so a missed box cannot teach wrong digits.
  const local = [];
  let boxMismatch = 0, numOk = 0;
  for (const r of rows) {
    if (!r.box) continue;
    const bx = r.box, mx = bx.w * 0.15, my = bx.h * 0.2, label = String(r.no);
    const inside = glyphs.filter(gl => gl.cx > bx.x0 + mx && gl.cx < bx.x1 - mx && gl.cy > bx.y0 + my && gl.cy < bx.y1 - my && gl.w < bx.w * 0.6 && gl.h < bx.h * 0.85).sort((p, q) => p.cx - q.cx);
    const ngs = inside.map(gl => normGlyph(g, w, h, gl.x0, gl.y0, gl.x1, gl.y1));
    const read = ngs.map(ng => classify(ng, gen, '0123456789').sym).join('');
    if (read !== label) { boxMismatch++; continue; }
    numOk++;
    ngs.forEach((ng, k) => local.push(prepTemplate(label[k], ng.v, ng.ar, 'box' + r.no)));
  }
  if (boxMismatch > Math.max(3, rows.length * 0.3)) warnings.push('解答番号の数字が1から順に読めませんでした。番号がずれていないか確かめてください');
  if (rows.some(r => !r.box)) warnings.push('番号の枠が見つからない行がありました。番号がずれていないか確かめてください');
  const tpls = local.concat(gen);

  // Read and assign glyphs to rows.
  for (const side of cells) {
    const { pitch } = side;
    const nearest = o => { let best = null; for (const r of side.rows) { const d = Math.abs(side.rowY(r, o.gl.cx) - o.gl.cy); if (!best || d < best.d) best = { r, d }; } return best; };
    if (side.ans) for (const o of side.ans.items) {
      o.r = classify(o.ng, tpls, side.ans.isDigit ? '0123456789' : null);
      const nr = nearest(o); if (!nr || nr.d > pitch * 0.4) continue;
      (nr.r.ansG = nr.r.ansG || []).push(o);
    }
    if (side.pts) for (const o of side.pts.items) {
      o.r = classify(o.ng, tpls, '0123456789');
      const nr = nearest(o); if (!nr) continue;
      if (nr.d < pitch * 0.25) { (nr.r.ptsG = nr.r.ptsG || []).push(o); continue; }
      // between two rows: a merged cell shared by both rows
      const ys = side.rows.map(r => ({ r, y: side.rowY(r, o.gl.cx) }));
      const above = ys.filter(q => q.y < o.gl.cy).slice(-1)[0], below = ys.find(q => q.y > o.gl.cy);
      if (above && below && below.y - above.y < pitch * 1.6) above.r.shared = below.r.shared = o;
    }
  }

  // Build the result rows
  const out = rows.map(r => {
    const a = r.ansG || [], p = r.ptsG || [];
    const res = { no: r.no, col: r.col, y: r.y, box: r.box ? { x0: r.box.x0, y0: r.box.y0, x1: r.box.x1, y1: r.box.y1 } : null };
    const bbox = o => ({ x0: o.gl.x0, y0: o.gl.y0, x1: o.gl.x1, y1: o.gl.y1 });
    res.ansBoxes = a.map(bbox); res.ptsBoxes = (p.length ? p : r.shared ? [r.shared] : []).map(bbox);
    if (a.length === 1) { res.ans = a[0].r.sym; res.ansConf = a[0].r.margin; }
    else { res.ans = a.length ? a.sort((x, y) => x.gl.cx - y.gl.cx).map(o => o.r.sym).join('') : null; res.ansConf = 0; }
    if (p.length === 1) { res.pts = Number(p[0].r.sym); res.ptsConf = p[0].r.margin; }
    else if (r.shared) { res.pts = Number(r.shared.r.sym); res.ptsConf = r.shared.r.margin; res.sharedKey = Math.round(r.shared.gl.cy); }
    else { res.pts = null; res.ptsConf = 0; }
    return res;
  });
  // shared-score groups get an id; first row carries the score
  const sharedIds = {};
  let sid = 0;
  for (const r of out) if (r.sharedKey !== undefined) { const k = r.col + ':' + r.sharedKey; if (!(k in sharedIds)) sharedIds[k] = ++sid; r.share = sharedIds[k]; delete r.sharedKey; }
  // 大問 groups: a new group starts at a column change or a gap (subtotal row)
  let grp = 1;
  out.forEach((r, i) => {
    if (i > 0) {
      const p = out[i - 1], side = cells[r.col];
      if (p.col !== r.col || r.y - p.y > side.pitch * 1.5) grp++;
    }
    r.group = grp;
  });
  for (const r of out) {
    if (r.ans === null) warnings.push(`${r.no}番の正解が読めませんでした`);
    else if (r.ans.length > 1) warnings.push(`${r.no}番の正解に文字が2つ以上ありました`);
    if (r.pts === null || Number.isNaN(r.pts)) warnings.push(`${r.no}番の配点が読めませんでした`);
  }
  return { ok: true, rows: out, warnings, boxes: boxes.length, cols: cols.length, boxMismatch, numOk, localTemplates: local.length, debug: { cells: cells.map(c => ({ pitch: c.pitch, tilt: +c.tilt.toFixed(3), clusters: c.clusters.map(cl => ({ dx: +cl.dx.toFixed(2), n: cl.items.length, digit: +(cl.digit||0).toFixed(2), letter: +(cl.letter||0).toFixed(2) })) })) } };
}

// Grade. keyRows: [{ans, pts, group, link}] in order (link = shares one score with the row above).
// marks: array, marks[i] = answer for row i (string or null). Returns totals per 大問 and per row.
function gradeKey(keyRows, marks) {
  const units = [];
  keyRows.forEach((r, i) => {
    if (r.link && units.length) units[units.length - 1].idx.push(i);
    else units.push({ idx: [i], pts: Number(r.pts) || 0, group: r.group });
  });
  const groups = {}, rows = keyRows.map(() => ({}));
  let total = 0, max = 0;
  for (const u of units) {
    const ok = u.idx.every(i => keyRows[i].ans != null && keyRows[i].ans !== '' && String(marks[i] ?? '') === String(keyRows[i].ans));
    const G = groups[u.group] = groups[u.group] || { score: 0, max: 0 };
    G.max += u.pts; max += u.pts;
    if (ok) { G.score += u.pts; total += u.pts; }
    for (const i of u.idx) rows[i] = { ok: String(marks[i] ?? '') === String(keyRows[i].ans ?? ''), unitOk: ok, pts: u.pts, shared: u.idx.length > 1 };
  }
  return { total, max, groups, rows };
}
// readKey() result -> editable key rows
function keyRowsFrom(res) {
  return res.rows.map((r, i) => ({ ans: r.ans || '', pts: Number.isFinite(r.pts) ? r.pts : '', group: r.group,
    link: !!(r.share && i > 0 && res.rows[i - 1].share === r.share), check: !r.ans || r.ans.length > 1 || r.ansConf < 0.04 || !Number.isFinite(r.pts) || r.ptsConf < 0.04 }));
}

const api = { findNumberBoxes, dilate, readKey, gradeKey, keyRowsFrom, normGlyph, classify, genericTemplates, keyGray, NW, NH };
if (typeof module !== 'undefined') module.exports = api; else root.KEYOCR = api;
})(this);
