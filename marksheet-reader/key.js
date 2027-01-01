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
function readBoxKey(img, opts = {}) {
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
    // 配点 = the most digit-like column after 正解 (faint leftovers of red checks read as poor digits)
    let pts = null;
    if (ans) for (const cl of big.slice(firstIdx + 1)) if (cl.isDigit && (!pts || cl.digit * Math.min(1, cl.items.length / col.length) > pts.digit * Math.min(1, pts.items.length / col.length))) pts = cl;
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


// ---- 正解表 type 2: the answer is a red circled number (①…) drawn in the choice column of each row,
// 配点 printed in black to the right, "※" next to answers whose order does not matter. No number boxes.
function redness(img) {
  const { data, width: w, height: h } = img, m = new Uint8Array(w * h), v = new Uint8Array(w * h);
  // scale to the paper's brightness so a dim photo works the same
  const hist = new Uint32Array(256); let n = 0;
  for (let i = 0; i < data.length; i += 16) { hist[Math.max(data[i], data[i + 1], data[i + 2])]++; n++; }
  let acc = 0, p90 = 255; for (let k = 0; k < 256; k++) { acc += hist[k]; if (acc >= n * 0.9) { p90 = k; break; } }
  const f = Math.min(2.5, Math.max(0.8, 200 / Math.max(p90, 1)));
  for (let i = 0, j = 0; j < m.length; i += 4, j++) {
    const r = data[i], gb = Math.max(data[i + 1], data[i + 2]), d = (r - gb) * f;
    if (d > 16 && gb * f < 175) { m[j] = 1; v[j] = Math.min(255, d * 5); }
  }
  return { m, v };
}
// pieces closer than gap px become one group
function groupPieces(comps, gap) {
  const gs = comps.map(c => ({ x0: c.x0, y0: c.y0, x1: c.x1, y1: c.y1, area: c.area }));
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = 0; i < gs.length; i++) for (let j = i + 1; j < gs.length; j++) {
      const a = gs[i], b = gs[j];
      if (b.x0 <= a.x1 + gap && b.x1 >= a.x0 - gap && b.y0 <= a.y1 + gap && b.y1 >= a.y0 - gap) {
        a.x0 = Math.min(a.x0, b.x0); a.y0 = Math.min(a.y0, b.y0); a.x1 = Math.max(a.x1, b.x1); a.y1 = Math.max(a.y1, b.y1); a.area += b.area;
        gs.splice(j, 1); j--; changed = true;
      }
    }
  }
  for (const g of gs) { g.w = g.x1 - g.x0 + 1; g.h = g.y1 - g.y0 + 1; g.cx = (g.x0 + g.x1) / 2; g.cy = (g.y0 + g.y1) / 2; }
  return gs;
}
// solve a 3x3 linear system (least squares normal equations)
function solve3(A, B) {
  const M = A.map((r, i) => [...r, B[i]]);
  for (let c = 0; c < 3; c++) {
    let p = c; for (let r = c + 1; r < 3; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-9) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < 3; r++) if (r !== c) { const f = M[r][c] / M[c][c]; for (let k = c; k <= 3; k++) M[r][k] -= f * M[c][k]; }
  }
  return M.map((r, i) => r[3] / r[i]);
}
function readCircleKey(img) {
  const { width: w, height: h } = img, S = Math.max(w, h);
  const red = redness(img), rc = components(red.m, w, h);
  const pieces = groupPieces(rc.comps.filter(c => c.area > 4), Math.max(2, Math.round(S / 800)));
  let cands = pieces.filter(p => p.h > S * 0.008 && p.h < S * 0.045 && p.w / p.h > 0.55 && p.w / p.h < 1.25 && p.area / (p.w * p.h) < 0.65);
  if (cands.length < 3) return { ok: false, error: 'circles' };
  const mh = median(cands.map(c => c.h)), mw = median(cands.map(c => c.w));
  const circles = cands.filter(c => Math.abs(c.h - mh) < mh * 0.25 && Math.abs(c.w - mw) < mw * 0.3);
  const stars = pieces.filter(p => Math.max(p.w, p.h) < mh * 0.45 && p.area >= 6);
  // blocks of the table: circles grouped by x (choices of one block sit within ~7 circle widths)
  const byX = [...circles].sort((a, b) => a.cx - b.cx), blocks = [];
  for (const c of byX) { const last = blocks[blocks.length - 1]; if (last && c.cx - last[last.length - 1].cx < mw * 8) last.push(c); else blocks.push([c]); }
  const gK = keyGray(img), I = integral(gK, w, h), bin = binarize(gK, w, h, I, Math.round(S / 80), 0.8), bc = components(bin, w, h);
  const gen = genericTemplates();
  const glyphsSmall = bc.comps.filter(c => c.h > mh * 0.25 && c.h < mh * 0.8 && c.w < mw * 0.8);
  // ※ marks are printed small, often in black or gray: small dark pieces that are not part of a circle
  const binD = binarize(gK, w, h, I, Math.round(S / 80), 0.9), dc = components(binD, w, h);
  const darkStars = dc.comps.filter(c => Math.max(c.w, c.h) > mh * 0.18 && Math.max(c.w, c.h) < mh * 0.5 && c.w / c.h > 0.6 && c.w / c.h < 1.6 && c.area >= 6);
  // the digit inside each circle, read on a ring-free patch of the red channel
  const inner = c => {
    const pw = c.w + 8, ph = c.h + 8, ox = c.x0 - 4, oy = c.y0 - 4, G = new Uint8Array(pw * ph).fill(255);
    const rx = c.w / 2, ry = c.h / 2;
    let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
    for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) {
      const X = ox + x, Y = oy + y; if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
      const dx = (X - c.cx) / rx, dy = (Y - c.cy) / ry;
      if (dx * dx + dy * dy > 0.6 * 0.6) continue;
      const v = red.v[Y * w + X]; G[y * pw + x] = 255 - v;
      if (red.m[Y * w + X]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    }
    if (x1 < 0) return null;
    return classify(normGlyph(G, pw, ph, x0, y0, x1, y1), gen, '1234567890');
  };
  const rows = [], warnings = [];
  let agree = 0;
  // 表の外の赤い丸（下に重なった別の紙の印刷など）を外す: 1つの列の中で、丸の並びから大きく離れたものは捨てる
  for (const bl of blocks) bl.sort((a, b) => a.cy - b.cy);
  const blocks2 = blocks.map(bl => {
    const pitch = rowPitch(bl.map(c => c.cy)) || mh * 2, parts = [[bl[0]]];
    for (let i = 1; i < bl.length; i++) { if (bl[i].cy - bl[i - 1].cy > pitch * 2.6) parts.push([]); parts[parts.length - 1].push(bl[i]); }
    parts.sort((a, b) => b.length - a.length);
    return parts[0];
  });
  // ほかの列の表の高さから外れた列（1つ2つだけの丸）も捨てる
  const tall = blocks2.filter(b => b.length >= 3);
  const yTop = tall.length ? Math.min(...tall.map(b => b[0].cy)) : -1e9, yBot = tall.length ? Math.max(...tall.map(b => b[b.length - 1].cy)) : 1e9;
  const blocksOk = blocks2.filter(b => b.length >= 3 || (b[0].cy > yTop - mh * 2 && b[b.length - 1].cy < yBot + mh * 2));
  const geo = blocksOk.map(bl => {
    const pitch = rowPitch(bl.map(c => c.cy)) || mh * 2;
    const items = bl.map(c => ({ c, r: inner(c) }));
    return { bl, pitch, items };
  });
  // column spacing from the circles' x positions alone: differences between circles of one block are whole
  // multiples of the spacing (the range excludes half and double spacings)
  // also the tilt of the columns (photo not square to the page): x - t*y is a whole multiple of the spacing
  const pairs = [];
  for (const gg of geo) for (let i = 0; i < gg.bl.length; i++) for (let j = i + 1; j < gg.bl.length; j++)
    pairs.push([gg.bl[j].cx - gg.bl[i].cx, gg.bl[j].cy - gg.bl[i].cy]);
  let sGlobal = mw * 1.4, tGlobal = 0, bestSc = -1e9;
  for (let t = -0.1; t <= 0.1001; t += 0.002) for (let sv = mw * 0.9; sv <= mw * 2.2; sv += mw * 0.01) {
    let sc = 0;
    for (const [dx, dy] of pairs) sc += Math.cos(2 * Math.PI * (dx - t * dy) / sv);
    if (sc > bestSc) { bestSc = sc; sGlobal = sv; tGlobal = t; }
  }
  // rows per block: same for every block but the last
  // 写真が傾いていると、同じ行でも右の列ほど上下にずれるので、列の傾きで直してから行の番号を決める
  const yc = (g, c) => c.cy + tGlobal * (c.cx - g.bl[0].cx);
  // 上から順に、前の丸との間が何行ぶんかで番号をつける（行の間隔の誤差がたまらないように）。1つの行に丸は1つ。
  for (const g of geo) {
    const srt = [...g.bl].sort((a, b) => yc(g, a) - yc(g, b)), ds = srt.slice(1).map((c, i) => yc(g, c) - yc(g, srt[i]));
    const base = ds.filter(d => d > g.pitch * 0.6).sort((a, b) => a - b);
    const p = base.length ? median(base.filter(d => d < base[0] * 1.5)) : g.pitch;
    g.idx = new Map(); let k = 0; srt.forEach((c, i) => { if (i) k += Math.max(1, Math.round(ds[i - 1] / p)); g.idx.set(c, k); });
  }
  const idxOf = (g, c) => g.idx.get(c);
  const R = Math.max(1, ...geo.slice(0, -1).map(g => idxOf(g, g.bl[g.bl.length - 1]) + 1));
  geo.forEach((g, bi) => {
    // where choice 1 sits: the offset most of the digits read inside the circles agree with
    // a block with enough circles gets its own spacing and tilt (perspective makes them differ a little)
    let sv = sGlobal, tB = tGlobal;
    if (g.bl.length >= 6) {
      let best = -1e9;
      for (let t = tGlobal - 0.03; t <= tGlobal + 0.0301; t += 0.002) for (let s2 = sGlobal * 0.92; s2 <= sGlobal * 1.08; s2 += sGlobal * 0.005) {
        let sc = 0;
        for (let i = 0; i < g.bl.length; i++) for (let j = i + 1; j < g.bl.length; j++) sc += Math.cos(2 * Math.PI * ((g.bl[j].cx - g.bl[i].cx) - t * (g.bl[j].cy - g.bl[i].cy)) / s2);
        if (sc > best) { best = sc; sv = s2; tB = t; }
      }
    }
    const votes = [];
    const ym0 = median(g.items.map(o => o.c.cy));
    for (const o of g.items) if (o.r && o.r.sym) votes.push({ a: o.c.cx - tB * (o.c.cy - ym0) - sv * ((+o.r.sym || 10) - 1), wgt: 0.2 + Math.max(0, o.r.margin) });
    // the printed column numbers (1 2 3 …) above the first row are the clearest guide
    const top = g.bl[0], xs = g.items.map(o => o.c.cx - tB * (o.c.cy - ym0));
    const minX = Math.min(...xs), maxX = Math.max(...xs);
    for (const c of glyphsSmall) {
      if (c.cy < top.cy - g.pitch * 1.0 || c.cy > top.cy - g.pitch * 0.4) continue;
      const xc = c.cx - tB * (c.cy - ym0); if (xc < maxX - sv * 9.5 || xc > minX + sv * 9.5) continue;
      const rr = classify(normGlyph(gK, w, h, c.x0, c.y0, c.x1, c.y1), gen, '1234567890');
      if (rr.sym) votes.push({ a: xc - sv * ((+rr.sym || 10) - 1), wgt: 1 + Math.max(0, rr.margin), head: true });
    }
    let fit = { s: sv, a: g.bl[0].cx }, bestV = -1;
    for (const v of votes) {
      if (v.a > minX + sv * 0.4 || v.a < maxX - sv * 9.4) continue; // every circle must land on a column 1…10
      const sc = votes.reduce((t, u) => t + (Math.abs(u.a - v.a) < sv * 0.3 ? u.wgt : 0), 0);
      if (sc > bestV) { bestV = sc; fit = { s: sv, a: median(votes.filter(u => Math.abs(u.a - v.a) < sv * 0.3).map(u => u.a)) }; }
    }
    // refine with a tilt term: x = a + s*(k-1) + t*(y - ym), k taken from the nearest column
    const ym = ym0;
    let t = tB;
    for (let it = 0; it < 3; it++) {
      const P = g.items.map(o => ({ x: o.c.cx, y: o.c.cy - ym, k: Math.round((o.c.cx - fit.a - t * (o.c.cy - ym)) / fit.s) + 1 }));
      // least squares for a, s, t
      let A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], B = [0, 0, 0];
      for (const p of P) { const v = [1, p.k - 1, p.y]; for (let i = 0; i < 3; i++) { B[i] += v[i] * p.x; for (let j = 0; j < 3; j++) A[i][j] += v[i] * v[j]; } }
      const ks = new Set(P.map(p => p.k));
      if (ks.size < 2 || P.length < 4) break;
      const sol = solve3(A, B); if (!sol) break;
      if (!(sol[1] > sv * 0.9 && sol[1] < sv * 1.1)) break;
      fit = { a: sol[0], s: sol[1] }; t = sol[2];
    }
    g.fit = fit;
    for (const o of g.items) {
      const pos = (o.c.cx - fit.a - t * (o.c.cy - ym)) / fit.s + 1, kPos = Math.round(pos), byPos = kPos === 10 ? '0' : String(kPos);
      const read = o.r ? o.r.sym : null;
      const ans = kPos >= 1 && kPos <= 10 ? byPos : read;
      if (read === ans) agree++;
      // sure when the circle sits on a column; the digit read inside only matters when it is clearly something else
      let conf = 0.5 - Math.abs(pos - kPos);
      if (read && read !== ans && o.r.margin > 0.15) conf = 0;
      const near = st => st.cx > o.c.cx + o.c.w * 0.15 && st.cx < o.c.cx + o.c.w * 1.5 && st.cy < o.c.cy - o.c.h * 0.25 && st.cy > o.c.cy - o.c.h * 0.95;
      const star = stars.some(near) || darkStars.some(near);
      rows.push({ block: bi, idx: idxOf(g, o.c), no: bi * R + idxOf(g, o.c) + 1, ans, ansConf: conf < 0.2 ? 0 : conf, star,
        y: o.c.cy, cx: o.c.cx, t, x6: fit.a + fit.s * 5 + t * (o.c.cy - ym), s: fit.s, pitch: g.pitch, circle: { x0: o.c.x0, y0: o.c.y0, x1: o.c.x1, y1: o.c.y1 } });
    }
    // 丸が見つからなかった行（薄い・消えている）も、番号がずれないように行として入れる。
    // その行の6つの列の位置で、ほかよりはっきり赤いところがあれば、それを正解の候補にする（確かめる印つき）。
    const have = new Set(g.items.map(o => idxOf(g, o.c)));
    const last = bi < geo.length - 1 ? R - 1 : Math.max(...have);
    // 行の高さ: 丸の位置から y = y0 + p*idx を当てはめる
    const ids = g.items.map(o => idxOf(g, o.c)), ysA = g.items.map(o => yc(g, o.c));
    const mi = ids.reduce((a, b) => a + b, 0) / ids.length, myy = ysA.reduce((a, b) => a + b, 0) / ysA.length;
    let sxy = 0, sxx = 0; ids.forEach((k, i) => { sxy += (k - mi) * (ysA[i] - myy); sxx += (k - mi) * (k - mi); });
    const pY = sxx ? sxy / sxx : g.pitch, yAt = k => myy + pY * (k - mi);
    for (let k = 0; k <= last; k++) {
      if (have.has(k)) continue;
      // 1の列あたりの高さで列の位置を出し、その列の高さを傾きで直す
      const y1 = yAt(k) - tGlobal * (fit.a - g.bl[0].cx), x1 = fit.a + t * (y1 - ym);
      const y = yAt(k) - tGlobal * (x1 + fit.s * 2.5 - g.bl[0].cx);
      const xs = k2 => fit.a + fit.s * (k2 - 1) + t * (y - ym);
      if (y < 0 || y >= h) continue;
      const rad = Math.max(2, mw * 0.4), score = [];
      for (let k2 = 1; k2 <= 6; k2++) {
        const cx = xs(k2); let tot = 0, n = 0;
        for (let yy = Math.round(y - rad); yy <= y + rad; yy++) for (let xx = Math.round(cx - rad); xx <= cx + rad; xx++) {
          if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
          const q = (yy * w + xx) * 4; tot += img.data[q] - Math.max(img.data[q + 1], img.data[q + 2]); n++;
        }
        score.push(n ? tot / n : 0);
      }
      const order = score.map((v, i) => i).sort((a, b) => score[b] - score[a]);
      const top = score[order[0]], second = score[order[1]], med = [...score].sort((a, b) => a - b)[3];
      const ans = top - med > 4 && top - second > (top - med) * 0.4 ? String(order[0] + 1) : '';
      const cx = xs(ans ? +ans : 1);
      rows.push({ block: bi, idx: k, no: bi * R + k + 1, ans, ansConf: 0, star: false, filled: true,
        y, cx, t, x6: xs(6), s: fit.s, pitch: g.pitch, circle: { x0: cx - mw / 2, y0: y - mh / 2, x1: cx + mw / 2, y1: y + mh / 2 } });
    }
  });
  rows.sort((a, b) => a.no - b.no);
  // 配点: black digits right of the choice columns, on the row's line
  const glyphs = bc.comps.filter(c => c.h > mh * 0.3 && c.h < mh * 1.2 && c.w < mw * 1.2);
  for (const r of rows) {
    let near = glyphs.filter(c => Math.abs(c.cy - r.y) < r.pitch * 0.35 && c.cx > r.x6 + r.s * 0.6 && c.cx < r.x6 + r.s * 2.3);
    // 列の位置が少しずれて見つからないときは、少し広く探す（配点の欄より右の小計の数字までは行かない）
    if (!near.length) near = glyphs.filter(c => Math.abs(c.cy - r.y) < r.pitch * 0.4 && c.cx > r.x6 + r.s * 0.4 && c.cx < r.x6 + r.s * 2.8);
    if (!near.length) { r.pts = NaN; r.ptsConf = 0; continue; }
    // one number: the glyphs close to the expected spot, read left to right
    const tgt = r.x6 + r.s * 1.3; near.sort((a, b) => Math.abs(a.cx - tgt) - Math.abs(b.cx - tgt));
    // a two-digit score: neighbours of the same height right next to it
    const first = near[0], num = [first];
    for (let grow = true; grow;) {
      grow = false;
      for (const c of near) {
        if (num.includes(c) || Math.abs(c.h - first.h) > first.h * 0.3) continue;
        if (Math.abs(c.cy - first.cy) < first.h * 0.25 && num.some(q => Math.max(q.x0 - c.x1, c.x0 - q.x1) < mw * 0.15)) { num.push(c); grow = true; }
      }
    }
    num.sort((a, b) => a.cx - b.cx);
    const rs = num.map(c => classify(normGlyph(gK, w, h, c.x0, c.y0, c.x1, c.y1), gen, '0123456789'));
    r.pts = Number(rs.map(x => x.sym).join('')); r.ptsConf = Math.min(...rs.map(x => x.margin));
    r.ptsBoxes = num.map(c => ({ x0: c.x0, y0: c.y0, x1: c.x1, y1: c.y1 }));
  }
  // 大問: a rule across the 小計 column between two rows ends a group; a new block continues the group
  const lineAt = (xa, xb, y, band, tl) => {
    let best = 0;
    for (let yy = Math.round(y - band); yy <= y + band; yy++) {
      if (yy < 0 || yy >= h) continue; let d = 0, n = 0;
      for (let x = Math.round(xa); x <= xb; x++) { const Y = Math.round(yy - tl * (x - xa)); if (x < 0 || x >= w || Y < 0 || Y >= h) continue; n++; if (bin[Y * w + x]) d++; }
      if (n) best = Math.max(best, d / n);
    }
    return best;
  };
  const gaps = [];
  for (let i = 1; i < rows.length; i++) {
    const p = rows[i - 1], r = rows[i];
    if (p.block !== r.block || r.idx !== p.idx + 1) { gaps.push(null); continue; }
    const xa = r.x6 + r.s * 3.6, xm = (p.cx + r.cx) / 2;
    const lv = lineAt(xa, r.x6 + r.s * 4.4, (p.y + r.y) / 2 - r.t * (xa - xm), r.pitch * 0.2, r.t);
    gaps.push(lv > 0.6);
  }
  const ends = gaps.filter(Boolean).length, inBlock = gaps.filter(x => x !== null).length;
  const useLines = ends > 0 && ends < inBlock * 0.5;
  if (!useLines) warnings.push('大問の区切りが読めませんでした。大問の欄で直してください');
  let grp = 1;
  rows.forEach((r, i) => { if (i > 0 && useLines && gaps[i - 1]) grp++; r.group = grp; });
  // ※ = order does not matter: consecutive starred rows in one group form a set
  rows.forEach((r, i) => { r.free = !!(r.star && i > 0 && rows[i - 1].star && rows[i - 1].group === r.group && rows[i - 1].no === r.no - 1); });
  // numbers must run 1, 2, 3, … without holes
  rows.forEach((r, i) => { if (r.no !== i + 1) warnings.push(`${i + 1}番あたりで番号がずれているかもしれません`); });
  for (const r of rows) {
    if (r.filled) { warnings.push(r.ans ? `${r.no}番は丸が薄く、${r.ans}と読みました。確かめてください` : `${r.no}番の正解の丸が見つかりませんでした。正解を入れてください`); continue; }
    if (!r.ansConf) warnings.push(`${r.no}番の正解は、丸の位置がはっきりしません。確かめてください`);
    if (!Number.isFinite(r.pts)) warnings.push(`${r.no}番の配点が読めませんでした`);
  }
  const out = rows.map(r => ({ no: r.no, col: r.block, y: r.y, box: null, ans: r.ans, ansConf: r.ansConf, pts: r.pts, ptsConf: r.ptsConf || 0,
    group: r.group, free: r.free, filled: !!r.filled, ansBoxes: [r.circle], ptsBoxes: r.ptsBoxes || [] }));
  return { ok: true, method: 'circle', rows: out, warnings: [...new Set(warnings)].slice(0, 8), numOk: agree };
}

// Try the number-box layout first, then the red-circle layout.
function readKey(img, opts = {}) {
  const a = readBoxKey(img, opts);
  if (a.ok && a.numOk >= Math.max(3, a.rows.length * 0.5)) return a;
  const b = readCircleKey(img);
  if (!a.ok) return b;
  if (b.ok && b.numOk > a.numOk) return b;
  return a;
}

// Grade. keyRows: [{ans, pts, group, link, free}] in order.
// link = shares one score with the row above (both must be right).
// free = the answer order does not matter between this row and the row above (※ 順不同): each right answer scores.
// marks: array, marks[i] = answer for row i (string or null). Returns totals per 大問 and per row.
function gradeKey(keyRows, marks) {
  const groups = {}, rows = keyRows.map(() => ({}));
  let total = 0, max = 0;
  const same = (m, a) => a != null && a !== '' && m != null && String(m) === String(a);
  const add = (group, pts, got) => { const G = groups[group] = groups[group] || { score: 0, max: 0 }; G.max += pts; max += pts; if (got) { G.score += pts; total += pts; } };
  for (let i = 0; i < keyRows.length;) {
    // order-free set: this row and the following rows marked free
    let j = i + 1; while (j < keyRows.length && keyRows[j].free) j++;
    if (j - i > 1) {
      const left = keyRows.slice(i, j).map(r => String(r.ans ?? '')).filter(x => x !== '');
      for (let k = i; k < j; k++) {
        const m = marks[k] == null ? '' : String(marks[k]), at = m === '' ? -1 : left.indexOf(m);
        if (at >= 0) left.splice(at, 1);
        const pts = Number(keyRows[k].pts) || 0;
        add(keyRows[k].group, pts, at >= 0);
        rows[k] = { ok: at >= 0, unitOk: at >= 0, pts, free: true };
      }
      i = j; continue;
    }
    // shared score: this row and the following rows marked link
    j = i + 1; while (j < keyRows.length && keyRows[j].link) j++;
    const idx = []; for (let k = i; k < j; k++) idx.push(k);
    const ok = idx.every(k => same(marks[k], keyRows[k].ans)), pts = Number(keyRows[i].pts) || 0;
    add(keyRows[i].group, pts, ok);
    for (const k of idx) rows[k] = { ok: same(marks[k], keyRows[k].ans), unitOk: ok, pts, shared: idx.length > 1 };
    i = j;
  }
  return { total, max, groups, rows };
}
// readKey() result -> editable key rows
function keyRowsFrom(res) {
  return res.rows.map((r, i) => ({ ans: r.ans || '', pts: Number.isFinite(r.pts) ? r.pts : '', group: r.group,
    link: !!(r.share && i > 0 && res.rows[i - 1].share === r.share), free: !!r.free, check: !r.ans || r.ans.length > 1 || r.ansConf < 0.04 || !Number.isFinite(r.pts) || r.ptsConf < 0.04 }));
}

const api = { findNumberBoxes, dilate, readKey, readBoxKey, readCircleKey, gradeKey, keyRowsFrom, normGlyph, classify, genericTemplates, keyGray, NW, NH };
if (typeof module !== 'undefined') module.exports = api; else root.KEYOCR = api;
})(this);
