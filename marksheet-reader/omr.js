// Mark sheet reader core. Works on ImageData-like {data,width,height}.
(function (root) {
'use strict';
const KANA = 'アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホ'.split('');
const SYMS = '0123456789abcdef'.split('');
// Grid geometry in block coordinates: (0,0)=TL fiducial centre, (1,1)=BR fiducial centre.
const GEO = { u0: 0.176, u1: 0.926, v0: 0.0566, v1: 0.9965, cols: 16, rows: 30 };

function gray(img) {
  const { data, width: w, height: h } = img, g = new Uint8Array(w * h);
  for (let i = 0, j = 0; j < g.length; i += 4, j++) g[j] = data[i]; // red channel: red ink disappears
  return g;
}
function integral(g, w, h) {
  const I = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let s = 0;
    for (let x = 0; x < w; x++) { s += g[y * w + x]; I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1] + s; }
  }
  return I;
}
function boxMean(I, w, h, x, y, r) {
  const x0 = Math.max(0, x - r), y0 = Math.max(0, y - r), x1 = Math.min(w, x + r + 1), y1 = Math.min(h, y + r + 1);
  const W = w + 1;
  return (I[y1 * W + x1] - I[y0 * W + x1] - I[y1 * W + x0] + I[y0 * W + x0]) / ((x1 - x0) * (y1 - y0));
}
function binarize(g, w, h, I, r, k) {
  const b = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = g[y * w + x];
    if (v < boxMean(I, w, h, x, y, r) * k) b[y * w + x] = 1;
  }
  return b;
}
function components(b, w, h) {
  const lab = new Int32Array(w * h), out = [], st = new Int32Array(w * h);
  let n = 0;
  for (let p = 0; p < b.length; p++) {
    if (!b[p] || lab[p]) continue;
    n++; let sp = 0; st[sp++] = p; lab[p] = n;
    let area = 0, sx = 0, sy = 0, x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
    while (sp) {
      const q = st[--sp], x = q % w, y = (q / w) | 0;
      area++; sx += x; sy += y;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (x > 0 && b[q - 1] && !lab[q - 1]) { lab[q - 1] = n; st[sp++] = q - 1; }
      if (x < w - 1 && b[q + 1] && !lab[q + 1]) { lab[q + 1] = n; st[sp++] = q + 1; }
      if (y > 0 && b[q - w] && !lab[q - w]) { lab[q - w] = n; st[sp++] = q - w; }
      if (y < h - 1 && b[q + w] && !lab[q + w]) { lab[q + w] = n; st[sp++] = q + w; }
    }
    out.push({ id: n, area, cx: sx / area, cy: sy / area, x0, y0, x1, y1, w: x1 - x0 + 1, h: y1 - y0 + 1 });
  }
  return { lab, comps: out };
}
function squares(b, w, h) {
  const S = Math.max(w, h), { lab, comps } = components(b, w, h), res = [];
  for (const c of comps) {
    if (c.w < S * 0.005 || c.h < S * 0.005 || c.w > S * 0.03 || c.h > S * 0.03) continue;
    // fill ratio of the tightest rotated box (squares ~0.95, filled ovals <= 0.79)
    let bestFill = 0, bestAr = 0;
    for (let a = 0; a < 90; a += 3) {
      const co = Math.cos(a * Math.PI / 180), si = Math.sin(a * Math.PI / 180);
      let p0 = 1e9, p1 = -1e9, q0 = 1e9, q1 = -1e9;
      for (let y = c.y0; y <= c.y1; y++) for (let x = c.x0; x <= c.x1; x++) {
        if (lab[y * w + x] !== c.id) continue;
        const p = x * co + y * si, q = -x * si + y * co;
        if (p < p0) p0 = p; if (p > p1) p1 = p; if (q < q0) q0 = q; if (q > q1) q1 = q;
      }
      const f = c.area / ((p1 - p0 + 1) * (q1 - q0 + 1));
      if (f > bestFill) { bestFill = f; bestAr = (p1 - p0 + 1) / (q1 - q0 + 1); }
    }
    if (bestFill < 0.8 || bestAr < 0.75 || bestAr > 1.33) continue;
    const fill = bestFill;
    // isolation: dark pixels of other components in a ring around the box
    const m = Math.round(Math.max(c.w, c.h) * 0.8);
    let ring = 0, dark = 0;
    for (let y = c.y0 - m; y <= c.y1 + m; y++) for (let x = c.x0 - m; x <= c.x1 + m; x++) {
      if (x < 0 || y < 0 || x >= w || y >= h) continue;
      if (x >= c.x0 && x <= c.x1 && y >= c.y0 && y <= c.y1) continue;
      ring++; const p = y * w + x; if (b[p] && lab[p] !== c.id) dark++;
    }
    c.fill = fill; c.iso = dark / ring; c.size = Math.sqrt(c.area);
    if (c.iso < 0.12) res.push(c);
  }
  return res;
}
// Find quadrilaterals of 4 squares shaped like an answer block (tall, ratio ~2.06).
function findBlocks(sq) {
  const quads = [], seen = new Set(), n = sq.length;
  for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) for (let c = 0; c < n; c++) {
    if (a === b || a === c || b === c) continue;
    const A = sq[a], B = sq[b], C = sq[c];
    const v1x = B.cx - A.cx, v1y = B.cy - A.cy, v2x = C.cx - A.cx, v2y = C.cy - A.cy;
    const l1 = Math.hypot(v1x, v1y), l2 = Math.hypot(v2x, v2y);
    if (l1 < 20) continue;
    const ratio = l2 / l1; if (ratio < 1.6 || ratio > 2.6) continue;
    const cos = (v1x * v2x + v1y * v2y) / (l1 * l2); if (Math.abs(cos) > 0.3) continue;
    const px = B.cx + C.cx - A.cx, py = B.cy + C.cy - A.cy;
    let best = -1, bd = 1e9;
    for (let d = 0; d < n; d++) { if (d === a || d === b || d === c) continue; const dd = Math.hypot(sq[d].cx - px, sq[d].cy - py); if (dd < bd) { bd = dd; best = d; } }
    if (best < 0 || bd > 0.22 * l1) continue;
    const key = [a, b, c, best].sort((x, y) => x - y).join(',');
    if (seen.has(key)) continue; seen.add(key);
    const sizes = [A, B, C, sq[best]].map(s => s.size), sm = sizes.reduce((s, x) => s + x) / 4;
    const sizeDev = Math.max(...sizes.map(s => Math.abs(s - sm) / sm));
    if (sizeDev > 0.45) continue;
    quads.push({ idx: [a, b, c, best], pts: [A, B, C, sq[best]].map(s => [s.cx, s.cy]), score: bd / l1 + Math.abs(ratio - 2.06) * 0.3 + sizeDev * 0.3 + Math.abs(cos) * 0.5, l1, l2, sm });
  }
  quads.sort((p, q) => p.score - q.score);
  return quads;
}
// Pick two blocks side by side (problem pair).
function pickPair(quads) {
  let best = null;
  for (let i = 0; i < Math.min(quads.length, 60); i++) for (let j = i + 1; j < Math.min(quads.length, 60); j++) {
    const P = quads[i], Q = quads[j];
    if (P.idx.some(k => Q.idx.includes(k))) continue;
    const cP = centre(P.pts), cQ = centre(Q.pts);
    const dist = Math.hypot(cP[0] - cQ[0], cP[1] - cQ[1]);
    const L = (P.l2 + Q.l2) / 2, Wd = (P.l1 + Q.l1) / 2;
    const sim = Math.abs(P.l2 - Q.l2) / L + Math.abs(P.l1 - Q.l1) / Wd;
    // blocks sit ~1.2 widths apart along the short axis
    const rel = dist / Wd; if (rel < 1.0 || rel > 1.6) continue;
    // the two blocks must not interleave along the short axis
    const ax = [P.pts[2][0] - P.pts[0][0], P.pts[2][1] - P.pts[0][1]], al = Math.hypot(ax[0], ax[1]);
    const nx = -ax[1] / al, ny = ax[0] / al;
    const iv = qq => { const d = qq.pts.map(p => p[0] * nx + p[1] * ny); return [Math.min(...d), Math.max(...d)]; };
    const [a0, a1] = iv(P), [b0, b1] = iv(Q);
    if (Math.min(a1, b1) > Math.max(a0, b0)) continue;
    const s = P.score + Q.score + sim;
    if (!best || s < best.s) best = { s, P, Q };
  }
  return best;
}
function centre(pts) { return [pts.reduce((s, p) => s + p[0], 0) / 4, pts.reduce((s, p) => s + p[1], 0) / 4]; }
// Homography from unit square corners (0,0),(1,0),(0,1),(1,1) to given TL,TR,BL,BR
function homography(TL, TR, BL, BR) {
  const src = [[0, 0], [1, 0], [0, 1], [1, 1]], dst = [TL, TR, BL, BR];
  const A = [], bv = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i], [X, Y] = dst[i];
    A.push([x, y, 1, 0, 0, 0, -X * x, -X * y]); bv.push(X);
    A.push([0, 0, 0, x, y, 1, -Y * x, -Y * y]); bv.push(Y);
  }
  const h = solve(A, bv); h.push(1);
  return (u, v) => { const d = h[6] * u + h[7] * v + 1; return [(h[0] * u + h[1] * v + h[2]) / d, (h[3] * u + h[4] * v + h[5]) / d]; };
}
function solve(A, b) {
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) if (r !== c) { const f = M[r][c] / M[c][c]; for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
  }
  return M.map((r, i) => r[n] / r[i]);
}
// Order 4 points into TL,TR,BL,BR given an "up" unit vector (sheet up in image coords).
function orderCorners(pts, up) {
  const right = [-up[1], up[0]];
  const c = centre(pts);
  const out = {};
  for (const p of pts) {
    const dv = (p[0] - c[0]) * up[0] + (p[1] - c[1]) * up[1];
    const dr = (p[0] - c[0]) * right[0] + (p[1] - c[1]) * right[1];
    out[(dv > 0 ? 'T' : 'B') + (dr > 0 ? 'R' : 'L')] = p;
  }
  return out.TL && out.TR && out.BL && out.BR ? out : null;
}
function longAxis(q) {
  const [TL, TR, BL] = q.pts; // pts[0]=A corner, pts[2]=C on long side
  const dx = q.pts[2][0] - q.pts[0][0], dy = q.pts[2][1] - q.pts[0][1], l = Math.hypot(dx, dy);
  return [dx / l, dy / l];
}
function sampleMean(g, w, h, x, y, rx, ry) {
  let s = 0, n = 0;
  const X0 = Math.max(0, Math.round(x - rx)), X1 = Math.min(w - 1, Math.round(x + rx));
  const Y0 = Math.max(0, Math.round(y - ry)), Y1 = Math.min(h - 1, Math.round(y + ry));
  for (let yy = Y0; yy <= Y1; yy++) for (let xx = X0; xx <= X1; xx++) {
    const dx = (xx - x) / rx, dy = (yy - y) / ry; if (dx * dx + dy * dy > 1) continue;
    s += g[yy * w + xx]; n++;
  }
  return n ? s / n : 255;
}
// Score how well a corner assignment fits the printed grid: row rules sit between rows.
function gridFit(g, w, h, H) {
  const { u0, u1, v0, v1, cols, rows } = GEO, du = (u1 - u0) / (cols - 1), dv = (v1 - v0) / (rows - 1);
  let edge = 0, mid = 0, n = 0;
  for (let r = 0; r < rows - 1; r++) for (let c = 0; c < cols - 1; c++) {
    const u = u0 + (c + 0.5) * du;
    const [xe, ye] = H(u, v0 + (r + 0.5) * dv), [xm, ym] = H(u, v0 + r * dv);
    edge += g[Math.round(ye) * w + Math.round(xe)] || 0; mid += g[Math.round(ym) * w + Math.round(xm)] || 0; n++;
  }
  return (mid - edge) / n; // larger = rules found where expected
}
function readBlock(g, w, h, H, geo = GEO) {
  const { u0, u1, v0, v1, cols, rows } = geo, du = (u1 - u0) / (cols - 1), dv = (v1 - v0) / (rows - 1);
  const [a] = H(0, 0), [b] = H(du, 0);
  const pitch = Math.hypot(H(du, 0)[0] - H(0, 0)[0], H(du, 0)[1] - H(0, 0)[1]);
  const rowp = Math.hypot(H(0, dv)[0] - H(0, 0)[0], H(0, dv)[1] - H(0, 0)[1]);
  const rx = pitch * 0.22, ry = geo.bubbleH ? pitch * geo.bubbleH : rowp * 0.3, sy = geo.bubbleH ? pitch : rowp;
  const out = [];
  for (let r = 0; r < rows; r++) {
    const vals = [], pos = [];
    for (let c = 0; c < cols; c++) {
      const [x, y] = H(u0 + c * du, v0 + r * dv);
      // search a little around the expected centre for the darkest spot
      let best = 255, bx = x, by = y;
      for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
        const xx = x + ox * pitch * 0.12, yy = y + oy * sy * 0.12, m = sampleMean(g, w, h, xx, yy, rx, ry);
        if (m < best) { best = m; bx = xx; by = yy; }
      }
      vals.push(best); pos.push([bx, by]);
    }
    out.push({ vals, pos });
  }
  return { rows: out, pitch, rowp };
}
// Turn darkness per row into a choice.
function decide(block, M, syms = SYMS) {
  return block.rows.map(({ vals, pos }) => {
    const sorted = [...vals].sort((a, b) => a - b), med = sorted[Math.floor(vals.length / 2)];
    const dk = vals.map(v => (med - v) / Math.max(med, 1)); // relative darkness vs unmarked bubbles
    let bi = 0; for (let i = 1; i < dk.length; i++) if (dk[i] > dk[bi]) bi = i;
    const second = Math.max(...dk.filter((_, i) => i !== bi));
    const T = 0.18, Tlow = 0.10;
    let value = null, flag = '';
    if (dk[bi] >= T) {
      value = syms[bi];
      if (second >= T * 0.8 && second >= dk[bi] * 0.6) flag = 'multi';
      else if (dk[bi] < 0.55 * M || dk[bi] - second < 0.1) flag = 'weak';
    } else if (dk[bi] >= Tlow) { flag = 'faint'; }
    return { value, flag, dk, best: bi, pos };
  });
}
// Read blocks given their corners ({TL,TR,BL,BR} each), left block first.
function readCorners(g, w, h, cornersList, geo = GEO, syms = SYMS) {
  const read = cornersList.map(c => ({ c, blk: readBlock(g, w, h, homography(c.TL, c.TR, c.BL, c.BR), geo) }));
  const tops = [];
  for (const { blk } of read) for (const { vals } of blk.rows) {
    const s = [...vals].sort((a, b) => a - b), med = s[vals.length >> 1], d = (med - s[0]) / Math.max(med, 1);
    if (d >= 0.15) tops.push(d);
  }
  tops.sort((a, b) => a - b);
  const M = tops.length ? tops[tops.length >> 1] : 0.3;
  return read.map(({ c, blk }) => ({ corners: c, answers: decide(blk, M, syms), pitch: blk.pitch }));
}
function analyzeCorners(img, cornersList) {
  const g = gray(img);
  return { ok: true, blocks: readCorners(g, img.width, img.height, cornersList) };
}
function analyze(img, opts = {}) {
  const { width: w, height: h } = img, g = gray(img), I = integral(g, w, h);
  const S = Math.max(w, h), r = Math.round(S / 60);
  const b = binarize(g, w, h, I, r, 0.62);
  const sq = squares(b, w, h);
  const quads = findBlocks(sq);
  const pair = pickPair(quads);
  if (!pair) return { ok: false, error: 'blocks', squares: sq, quads };
  // Long axis gives two "up" candidates; also a pair could be rotated 90 deg in the photo.
  const ax = longAxis(pair.P);
  const ups = [[-ax[0], -ax[1]], ax];
  let bestFit = null;
  for (const up of ups) {
    const blocks = [pair.P, pair.Q].map(q => orderCorners(q.pts, up));
    if (blocks.some(x => !x)) continue;
    const Hs = blocks.map(o => homography(o.TL, o.TR, o.BL, o.BR));
    const fit = Hs.reduce((s, H) => s + gridFit(g, w, h, H), 0);
    if (!bestFit || fit > bestFit.fit) bestFit = { fit, up, blocks, Hs };
  }
  if (!bestFit) return { ok: false, error: 'order' };
  // left block = smaller projection onto "right"
  const right = [-bestFit.up[1], bestFit.up[0]];
  const order = bestFit.blocks.map((o, i) => ({ i, d: centre([o.TL, o.TR, o.BL, o.BR])[0] * right[0] + centre([o.TL, o.TR, o.BL, o.BR])[1] * right[1] })).sort((a, b) => a.d - b.d);
  const res = readCorners(g, w, h, order.map(({ i }) => bestFit.blocks[i]));
  return { ok: true, blocks: res, fit: bestFit.fit, squares: sq };
}

// ---- 国語 sheet: no black squares; 4 tall tables printed in red, 13 rows x 9 bubbles each ----
// Table coordinates: (0,0)=outer frame top-left, (1,1)=bottom-right.
const KGEO = { u0: 0.252, u1: 0.944, v0: 0.1095, v1: 0.964, cols: 9, rows: 13, bubbleH: 0.3 };
const KSYMS = '123456789'.split('');
const KSEP = 0.212; // vertical rule between the number column and the bubbles
// Where the 4 tables sit inside the outer quad (for manual 4-tap fallback).
const KTAB = [[0, 0.222], [0.262, 0.480], [0.520, 0.738], [0.778, 1]];
function green(img) {
  const { data, width: w, height: h } = img, g = new Uint8Array(w * h);
  for (let i = 1, j = 0; j < g.length; i += 4, j++) g[j] = data[i];
  return g;
}
function dilate(b, w, h) {
  const o = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!b[y * w + x]) continue;
    for (let dy = -1; dy <= 1; dy++) { const yy = y + dy; if (yy < 0 || yy >= h) continue; for (let dx = -1; dx <= 1; dx++) { const xx = x + dx; if (xx >= 0 && xx < w) o[yy * w + xx] = 1; } }
  }
  return o;
}
function compCorners(lab, id, c, w) {
  let tl = [1e9], tr = [-1e9], bl = [1e9], br = [-1e9];
  for (let y = c.y0; y <= c.y1; y++) for (let x = c.x0; x <= c.x1; x++) {
    if (lab[y * w + x] !== id) continue;
    const s = x + y, d = x - y;
    if (s < tl[0]) tl = [s, x, y]; if (s > br[0]) br = [s, x, y]; if (d > tr[0]) tr = [d, x, y]; if (d < bl[0]) bl = [d, x, y];
  }
  return [tl.slice(1), tr.slice(1), br.slice(1), bl.slice(1)]; // in ring order
}
function dist(a, b) { return Math.hypot(a[0] - b[0], a[1] - b[1]); }
function findTables(g, w, h, k = 0.88) {
  const S = Math.max(w, h), I = integral(g, w, h);
  const b = dilate(binarize(g, w, h, I, Math.round(S / 80), k), w, h);
  const { lab, comps } = components(b, w, h), cands = [];
  for (const c of comps) {
    if (Math.max(c.w, c.h) < S * 0.25) continue;
    const ring = compCorners(lab, c.id, c, w);
    const sides = [0, 1, 2, 3].map(i => dist(ring[i], ring[(i + 1) % 4]));
    const a = (sides[0] + sides[2]) / 2, bb = (sides[1] + sides[3]) / 2, L = Math.max(a, bb), Sh = Math.min(a, bb);
    if (L / Sh < 2.3 || L / Sh > 4 || L > S * 0.98) continue;
    if (Math.abs(sides[0] - sides[2]) > 0.2 * Math.max(sides[0], sides[2]) || Math.abs(sides[1] - sides[3]) > 0.2 * Math.max(sides[1], sides[3])) continue;
    // long axis direction (unit), from the midpoints of the short sides
    const longFirst = a > bb; // sides[0] is ring0->ring1
    const m1 = longFirst ? [(ring[1][0] + ring[2][0]) / 2, (ring[1][1] + ring[2][1]) / 2] : [(ring[0][0] + ring[1][0]) / 2, (ring[0][1] + ring[1][1]) / 2];
    const m2 = longFirst ? [(ring[3][0] + ring[0][0]) / 2, (ring[3][1] + ring[0][1]) / 2] : [(ring[2][0] + ring[3][0]) / 2, (ring[2][1] + ring[3][1]) / 2];
    cands.push({ ring, L, Sh, c: [(m1[0] + m2[0]) / 2, (m1[1] + m2[1]) / 2], ax: [(m1[0] - m2[0]) / L, (m1[1] - m2[1]) / L] });
  }
  if (cands.length < 4) return { cands };
  // pick the 4 most alike in size
  cands.sort((x, y) => y.L - x.L);
  let best = null;
  for (let i = 0; i + 4 <= cands.length; i++) {
    const g4 = cands.slice(i, i + 4), spread = (g4[0].L - g4[3].L) / g4[0].L;
    if (!best || spread < best.spread) best = { g4, spread };
  }
  if (best.spread > 0.2) return { cands };
  return { tables: best.g4, cands };
}
// How much the number-column rule shows up where the layout says it should (0..1).
function sepScore(g, w, h, H) {
  let best = 0;
  for (let u = KSEP - 0.035; u <= KSEP + 0.035; u += 0.004) {
    let hit = 0, n = 0;
    for (let v = 0.12; v <= 0.96; v += 0.008) {
      const p = H(u, v), l = H(u - 0.03, v), r = H(u + 0.03, v);
      const at = i => g[Math.round(i[1]) * w + Math.round(i[0])];
      const a = at(p), m = Math.min(at(l), at(r));
      if (a === undefined || m === undefined) continue;
      n++; if (a < m * 0.94) hit++;
    }
    if (n) best = Math.max(best, hit / n);
  }
  return best;
}
function sepScoreBest(g, w, h, c) {
  // the rule is thin, so test the 1px neighbours along the image too
  return sepScore(g, w, h, homography(c.TL, c.TR, c.BL, c.BR));
}
function analyzeKokugo(img) {
  const { width: w, height: h } = img, G = green(img);
  let ft = findTables(G, w, h);
  if (!ft.tables) ft = findTables(G, w, h, 0.93);
  if (!ft.tables) return { ok: false, error: 'tables', found: ft.cands.length };
  const ax0 = ft.tables[0].ax, fits = [];
  let bestFit = null;
  for (const sgn of [1, -1]) {
    const up = [ax0[0] * sgn, ax0[1] * sgn];
    const blocks = ft.tables.map(t => {
      // make each table's axis agree with the shared one
      return orderCorners(t.ring, up);
    });
    if (blocks.some(x => !x)) continue;
    const fit = blocks.reduce((s, c) => s + sepScoreBest(G, w, h, c), 0) / 4;
    fits.push(fit);
    if (!bestFit || fit > bestFit.fit) bestFit = { fit, up, blocks };
  }
  if (!bestFit) return { ok: false, error: 'order' };
  const right = [-bestFit.up[1], bestFit.up[0]];
  const blocks = bestFit.blocks.map(o => ({ o, d: centre([o.TL, o.TR, o.BL, o.BR])[0] * right[0] + centre([o.TL, o.TR, o.BL, o.BR])[1] * right[1] })).sort((a, b) => a.d - b.d).map(x => x.o);
  const g = gray(img);
  return { ok: true, blocks: readCorners(g, w, h, blocks, KGEO, KSYMS), fit: bestFit.fit, fits };
}
// Manual: outer corners of the whole answer area (TL of table 1, TR of table 4, BL, BR).
function kokugoFromOuter(img, o) {
  const H = homography(o.TL, o.TR, o.BL, o.BR);
  const blocks = KTAB.map(([a, b]) => ({ TL: H(a, 0), TR: H(b, 0), BL: H(a, 1), BR: H(b, 1) }));
  const { width: w, height: h } = img;
  return { ok: true, blocks: readCorners(gray(img), w, h, blocks, KGEO, KSYMS) };
}

// ---- ラーンズ sheet: 2 framed tables (number column + 12 bubbles: 1-9, 0, a, b), 25 rows each ----
// Table coordinates: (0,0)=frame top-left (number column included), (1,1)=bottom-right.
const LGEO = { u0: 0.187, u1: 0.970, v0: 0.0944, v1: 0.9797, cols: 12, rows: 25 };
const LSYMS = '1234567890ab'.split('');
const LSEP = 0.145; // vertical rule between the number column and the bubbles
// How much a vertical rule shows up near u=at (0..1).
function ruleScore(g, w, h, H, at) {
  let best = 0;
  for (let u = at - 0.03; u <= at + 0.03; u += 0.004) {
    let hit = 0, n = 0;
    for (let v = 0.12; v <= 0.96; v += 0.008) {
      const p = H(u, v), l = H(u - 0.03, v), r = H(u + 0.03, v);
      const px = q => g[Math.round(q[1]) * w + Math.round(q[0])];
      const a = px(p), m = Math.min(px(l), px(r));
      if (a === undefined || m === undefined) continue;
      n++; if (a < m * 0.9) hit++;
    }
    if (n) best = Math.max(best, hit / n);
  }
  return best;
}
function findFrames(g, w, h, k) {
  const S = Math.max(w, h), I = integral(g, w, h);
  const b = dilate(binarize(g, w, h, I, Math.round(S / 80), k), w, h);
  const { lab, comps } = components(b, w, h), cands = [];
  for (const c of comps) {
    if (Math.max(c.w, c.h) < S * 0.25 || Math.max(c.w, c.h) > S * 0.9) continue;
    const ring = compCorners(lab, c.id, c, w);
    const sides = [0, 1, 2, 3].map(i => dist(ring[i], ring[(i + 1) % 4]));
    const a = (sides[0] + sides[2]) / 2, bb = (sides[1] + sides[3]) / 2, L = Math.max(a, bb), Sh = Math.min(a, bb);
    if (L / Sh < 2.3 || L / Sh > 3.5) continue;
    if (Math.abs(sides[0] - sides[2]) > 0.15 * Math.max(sides[0], sides[2]) || Math.abs(sides[1] - sides[3]) > 0.15 * Math.max(sides[1], sides[3])) continue;
    // the frame must be mostly hollow in the image sense (a ruled table), not a filled blob
    if (c.area > c.w * c.h * 0.6) continue;
    const longFirst = a > bb;
    const m1 = longFirst ? [(ring[1][0] + ring[2][0]) / 2, (ring[1][1] + ring[2][1]) / 2] : [(ring[0][0] + ring[1][0]) / 2, (ring[0][1] + ring[1][1]) / 2];
    const m2 = longFirst ? [(ring[3][0] + ring[0][0]) / 2, (ring[3][1] + ring[0][1]) / 2] : [(ring[2][0] + ring[3][0]) / 2, (ring[2][1] + ring[3][1]) / 2];
    cands.push({ ring, L, Sh, c: [(m1[0] + m2[0]) / 2, (m1[1] + m2[1]) / 2], ax: [(m1[0] - m2[0]) / L, (m1[1] - m2[1]) / L] });
  }
  // the pair most alike in size, side by side (about one table width apart)
  let best = null;
  for (let i = 0; i < cands.length; i++) for (let j = i + 1; j < cands.length; j++) {
    const A = cands[i], B = cands[j], dL = Math.abs(A.L - B.L) / Math.max(A.L, B.L), dS = Math.abs(A.Sh - B.Sh) / Math.max(A.Sh, B.Sh);
    const d = dist(A.c, B.c) / A.Sh;
    if (dL > 0.12 || dS > 0.15 || d < 0.9 || d > 2.2) continue;
    const s = dL + dS;
    if (!best || s < best.s) best = { s, pair: [A, B] };
  }
  return { pair: best && best.pair, cands };
}
function analyzeLearns(img) {
  const { width: w, height: h } = img, g = gray(img);
  let f = findFrames(g, w, h, 0.85);
  if (!f.pair) f = findFrames(g, w, h, 0.92);
  if (!f.pair) return { ok: false, error: 'tables', found: f.cands.length };
  const ax0 = f.pair[0].ax;
  let bestFit = null;
  for (const sgn of [1, -1]) {
    const up = [ax0[0] * sgn, ax0[1] * sgn];
    const blocks = f.pair.map(t => orderCorners(t.ring, up));
    if (blocks.some(x => !x)) continue;
    const fit = blocks.reduce((s, c) => s + ruleScore(g, w, h, homography(c.TL, c.TR, c.BL, c.BR), LSEP), 0) / 2;
    if (!bestFit || fit > bestFit.fit) bestFit = { fit, up, blocks };
  }
  if (!bestFit) return { ok: false, error: 'order' };
  const right = [-bestFit.up[1], bestFit.up[0]];
  const blocks = bestFit.blocks.map(o => ({ o, d: centre([o.TL, o.TR, o.BL, o.BR])[0] * right[0] + centre([o.TL, o.TR, o.BL, o.BR])[1] * right[1] })).sort((a, b) => a.d - b.d).map(x => x.o);
  return { ok: true, blocks: readCorners(g, w, h, blocks, LGEO, LSYMS), fit: bestFit.fit };
}

// ---- 尚文出版 国語 sheet: one ruled grid (brown print), 4 tables side by side, 13 rows x 10 bubbles (1-9, 0) ----
// Grid coordinates: (0,0)=outer frame top-left, (1,1)=bottom-right (header rows included).
const SGEO = { u0: 0.2, u1: 0.93, v0: 0.11, v1: 0.9625, cols: 10, rows: 13, bubbleH: 0.35 };
const SSYMS = '1234567890'.split('');
const STAB = [[0.004, 0.249], [0.249, 0.4936], [0.4936, 0.7436], [0.7436, 0.998]];
const SSEP = 0.135; // rule between the number column and the bubbles, inside each table
function blue(img) {
  const { data, width: w, height: h } = img, g = new Uint8Array(w * h);
  for (let i = 2, j = 0; j < g.length; i += 4, j++) g[j] = data[i];
  return g;
}
function shobunBlocks(H) { return STAB.map(([a, b]) => ({ TL: H(a, 0), TR: H(b, 0), BL: H(a, 1), BR: H(b, 1) })); }
function analyzeShobun(img) {
  const { width: w, height: h } = img, B = blue(img), S = Math.max(w, h);
  let best = null, found = 0;
  for (const k of [0.85, 0.92]) {
    const I = integral(B, w, h), b = dilate(binarize(B, w, h, I, Math.round(S / 80), k), w, h);
    const { lab, comps } = components(b, w, h);
    for (const c of comps) {
      if (Math.max(c.w, c.h) < S * 0.4) continue;
      const ring = compCorners(lab, c.id, c, w);
      const sides = [0, 1, 2, 3].map(i => dist(ring[i], ring[(i + 1) % 4]));
      const a = (sides[0] + sides[2]) / 2, bb = (sides[1] + sides[3]) / 2, L = Math.max(a, bb), Sh = Math.min(a, bb);
      if (L / Sh < 1.2 || L / Sh > 1.6) continue;
      found++;
      // long axis = the sheet's "right"; try both perpendiculars as "up"
      const longFirst = a > bb;
      const p = longFirst ? [ring[1][0] - ring[0][0], ring[1][1] - ring[0][1]] : [ring[2][0] - ring[1][0], ring[2][1] - ring[1][1]];
      const n = Math.hypot(p[0], p[1]), ax = [p[0] / n, p[1] / n];
      for (const sgn of [1, -1]) {
        const up = [-ax[1] * sgn, ax[0] * sgn];
        const o = orderCorners(ring, up); if (!o) continue;
        const blocks = shobunBlocks(homography(o.TL, o.TR, o.BL, o.BR));
        const fit = blocks.reduce((s, c2) => s + ruleScore(B, w, h, homography(c2.TL, c2.TR, c2.BL, c2.BR), SSEP), 0) / 4;
        if (!best || fit > best.fit) best = { fit, o, blocks };
      }
    }
    if (best && best.fit > 0.5) break;
  }
  if (!best || best.fit < 0.3) return { ok: false, error: 'grid', found };
  const g = gray(img);
  return { ok: true, outer: best.o, blocks: readCorners(g, w, h, best.blocks, SGEO, SSYMS), fit: best.fit };
}
// Manual: outer corners of the answer grid (TL, TR, BL, BR).
function shobunFromOuter(img, o) {
  const { width: w, height: h } = img;
  return { ok: true, outer: o, blocks: readCorners(gray(img), w, h, shobunBlocks(homography(o.TL, o.TR, o.BL, o.BR)), SGEO, SSYMS) };
}
const api = { analyzeShobun, shobunFromOuter, SGEO, SSYMS, analyzeLearns, LGEO, LSYMS, analyze, analyzeCorners, findSquares: img => { const { width: w, height: h } = img, g = gray(img), I = integral(g, w, h); return squares(binarize(g, w, h, I, Math.round(Math.max(w, h) / 60), 0.62), w, h); }, KANA, SYMS, GEO, KGEO, KSYMS, analyzeKokugo, kokugoFromOuter, findTables, homography, gray, readBlock, decide, _internal: { integral, binarize, components } };
if (typeof module !== 'undefined') module.exports = api; else root.OMR = api;
})(this);
