// 型（テンプレート）でいろいろなマークシートを読む。
// 写真から印刷された丸（マーク欄）を探し、縦横に並んだ丸を「表」としてまとめ、
// 行と列の位置を写真全体から当てはめて、各行でいちばん濃い丸を答えにする。
(function (root) {
'use strict';
const OMR = root.OMR || require('./omr.js');
const KEYOCR = root.KEYOCR || require('./key.js');
const { integral, binarize, components } = OMR._internal;

// 印刷の濃さ（赤い印刷も黒い印刷も濃く出る）
function printGray(img) {
  const { data, width: w, height: h } = img, g = new Uint8Array(w * h);
  for (let i = 0, j = 0; j < g.length; i += 4, j++) g[j] = Math.min(data[i], data[i + 1], data[i + 2]);
  return g;
}
function median(a) { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; }

// 丸（空の丸＝輪、塗った丸＝かたまり）を探す。
// 細い線の丸は途中で切れたり中の数字とくっついたりするので、少し太らせてから、丸くらいの大きさのかたまりを集める。
// 文字などもまざるが、あとで「縦横に等間隔に並ぶもの」だけを表として残す。
function findBubbles(img, k = 0.85) {
  const { width: w, height: h } = img, S = Math.max(w, h), g = printGray(img), I = integral(g, w, h);
  const b = KEYOCR.dilate(binarize(g, w, h, I, Math.round(S / 50), k), w, h);
  const { comps } = components(b, w, h), cand = [];
  for (const c of comps) {
    if (c.w < S * 0.006 || c.h < S * 0.006 || c.w > S * 0.04 || c.h > S * 0.04) continue;
    const ar = c.h / c.w; if (ar < 0.6 || ar > 2.2) continue;
    // 中が詰まりすぎ（線の交点のかたまり）・すかすか（折れ線）を落とす
    const fill = c.area / (c.w * c.h); if (fill < 0.2) continue;
    cand.push({ x: (c.x0 + c.x1) / 2, y: (c.y0 + c.y1) / 2, w: c.w, h: c.h, fill });
  }
  if (cand.length < 20) return { bubbles: [], bw: 0, bh: 0 };
  // いちばん多い大きさを丸の大きさとみなす（2pxごとの度数）
  const hist = new Map();
  for (const o of cand) for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
    const kk = (Math.round(o.w / 2) + dx) + ',' + (Math.round(o.h / 2) + dy); hist.set(kk, (hist.get(kk) || 0) + (dx || dy ? 1 : 2));
  }
  let top = null; for (const [kk, n] of hist) if (!top || n > top[1]) top = [kk, n];
  const [tw, th] = top[0].split(',').map(v => +v * 2);
  const near = cand.filter(o => Math.abs(o.w - tw) <= Math.max(3, tw * 0.2) && Math.abs(o.h - th) <= Math.max(3, th * 0.2));
  const bw = median(near.map(o => o.w)), bh = median(near.map(o => o.h));
  const bubbles = cand.filter(o => Math.abs(o.w - bw) < bw * 0.3 && Math.abs(o.h - bh) < bh * 0.3);
  return { bubbles, bw, bh };
}

// 近い丸どうしの向きから、横（選択肢）と縦（問題）の1つ分のずれを求める
function latticeVectors(B, bw, bh) {
  const R = 2.6 * Math.max(bw, bh), cell = R, grid = new Map();
  const key = (i, j) => i * 100003 + j;
  B.forEach((p, i) => { const k = key(Math.floor(p.x / cell), Math.floor(p.y / cell)); (grid.get(k) || grid.set(k, []).get(k)).push(i); });
  const near = B.map(() => []);
  B.forEach((p, i) => {
    const gx = Math.floor(p.x / cell), gy = Math.floor(p.y / cell);
    for (let a = -1; a <= 1; a++) for (let c = -1; c <= 1; c++) for (const j of grid.get(key(gx + a, gy + c)) || []) {
      if (j === i) continue; const dx = B[j].x - p.x, dy = B[j].y - p.y, d = Math.hypot(dx, dy);
      if (d < R) near[i].push({ j, dx, dy, d });
    }
  });
  // 横・縦それぞれ、近くの丸との距離の度数をとり、いちばん近くにはっきり出る山を1つ分のずれとする
  const peak = (arr, lo) => {
    if (arr.length < 10) return null;
    const hst = new Float64Array(400);
    for (const n of arr) { const d = Math.round(n.d); if (d < 400) { hst[d] += 2; if (d > 0) hst[d - 1]++; if (d < 399) hst[d + 1]++; } }
    let mx = 0; for (let d = lo; d < 400; d++) mx = Math.max(mx, hst[d]);
    let at = -1; for (let d = lo; d < 399; d++) if (hst[d] >= mx * 0.6 && hst[d] >= hst[d - 1] && hst[d] >= hst[d + 1]) { at = d; break; }
    if (at < 0) return null;
    const keep = arr.filter(n => Math.abs(n.d - at) < Math.max(2, at * 0.12));
    return [median(keep.map(n => n.dx)), median(keep.map(n => n.dy))];
  };
  const hv = [], vv = [];
  near.forEach(L => { for (const n of L) { if (n.dx > 0 && Math.abs(n.dy) < n.dx * 0.3) hv.push(n); if (n.dy > 0 && Math.abs(n.dx) < n.dy * 0.3) vv.push(n); } });
  const lo = Math.round(Math.min(bw, bh) * 0.8);
  return { near, A: peak(hv, Math.round(bw * 0.9)), Bv: peak(vv, Math.round(bh * 0.9)) };
}

// 4点以上の対応から射影変換（格子の番号 → 写真の位置）を最小二乗で求める
function fitHomography(src, dst) {
  // 正規化して解く
  const norm = P => { const mx = median(P.map(p => p[0])), my = median(P.map(p => p[1])); let s = 0; for (const p of P) s += Math.hypot(p[0] - mx, p[1] - my); s = s / P.length || 1; return { mx, my, s }; };
  const ns = norm(src), nd = norm(dst);
  const AtA = Array.from({ length: 8 }, () => new Float64Array(8)), Atb = new Float64Array(8);
  for (let i = 0; i < src.length; i++) {
    const x = (src[i][0] - ns.mx) / ns.s, y = (src[i][1] - ns.my) / ns.s, X = (dst[i][0] - nd.mx) / nd.s, Y = (dst[i][1] - nd.my) / nd.s;
    for (const [row, rhs] of [[[x, y, 1, 0, 0, 0, -X * x, -X * y], X], [[0, 0, 0, x, y, 1, -Y * x, -Y * y], Y]]) {
      for (let a = 0; a < 8; a++) { Atb[a] += row[a] * rhs; for (let c = 0; c < 8; c++) AtA[a][c] += row[a] * row[c]; }
    }
  }
  const M = AtA.map((r, i) => [...r, Atb[i]]);
  for (let c = 0; c < 8; c++) {
    let p = c; for (let r = c + 1; r < 8; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]]; if (Math.abs(M[c][c]) < 1e-12) return null;
    for (let r = 0; r < 8; r++) if (r !== c) { const f = M[r][c] / M[c][c]; for (let k = c; k <= 8; k++) M[r][k] -= f * M[c][k]; }
  }
  const hh = M.map((r, i) => r[8] / r[i]);
  return (c, r) => {
    const x = (c - ns.mx) / ns.s, y = (r - ns.my) / ns.s, d = hh[6] * x + hh[7] * y + 1;
    return [((hh[0] * x + hh[1] * y + hh[2]) / d) * nd.s + nd.mx, ((hh[3] * x + hh[4] * y + hh[5]) / d) * nd.s + nd.my];
  };
}

// 丸を格子にまとめて表を見つける。返す表は左上から順（左の列の表が先）。
function findGrids(img, opts = {}) {
  // 写真によって線の濃さが違うので、しきい値を変えて何回か試す
  let best = null;
  for (const k of [0.85, 0.92, 0.78]) {
    const r = findGridsK(img, { ...opts, k });
    const score = r.ok ? r.grids.reduce((s, g) => s + g.rows * g.cols * Math.max(0, g.base), 0) : -1;
    if (!best || score > best.score) best = { r, score };
    if (r.ok && (!opts.sizes || !opts.sizes.length || r.grids.length >= opts.sizes.length)) break;
  }
  return best.r;
}
function findGridsK(img, opts = {}) {
  const fb = findBubbles(img, opts.k || 0.85);
  const { bubbles: B, bw, bh } = fb;
  if (B.length < 20) return { ok: false, error: 'bubbles', bubbles: B };
  const { near, A, Bv } = latticeVectors(B, bw, bh);
  if (!A || !Bv) return { ok: false, error: 'lattice', bubbles: B };
  const tol = 0.3 * Math.min(Math.hypot(...A), Math.hypot(...Bv));
  const steps = [[A, 1, 0], [[-A[0], -A[1]], -1, 0], [Bv, 0, 1], [[-Bv[0], -Bv[1]], 0, -1],
    [[2 * A[0], 2 * A[1]], 2, 0], [[-2 * A[0], -2 * A[1]], -2, 0], [[2 * Bv[0], 2 * Bv[1]], 0, 2], [[-2 * Bv[0], -2 * Bv[1]], 0, -2]];
  const comp = new Int32Array(B.length).fill(-1), ci = new Float64Array(B.length), cj = new Float64Array(B.length), grids = [];
  for (let s = 0; s < B.length; s++) {
    if (comp[s] >= 0) continue;
    const id = grids.length, members = [s], q = [s]; comp[s] = id; ci[s] = 0; cj[s] = 0;
    while (q.length) {
      const i = q.pop();
      for (const n of near[i]) {
        if (comp[n.j] >= 0) continue;
        for (const [v, di, dj] of steps) {
          // 1つ飛ばしは、ずれを小さめに見る
          const t = Math.abs(di) + Math.abs(dj) > 1 ? tol * 0.8 : tol;
          if (Math.hypot(n.dx - v[0], n.dy - v[1]) < t) { comp[n.j] = id; ci[n.j] = ci[i] + di; cj[n.j] = cj[i] + dj; members.push(n.j); q.push(n.j); break; }
        }
      }
    }
    grids.push(members);
  }
  const out = [];
  for (const members of grids) {
    if (members.length < 6) continue;
    // 同じ格子点に2つ来たら、片方を捨てる
    const cellMap = new Map();
    for (const m of members) { const k = ci[m] + ',' + cj[m]; if (!cellMap.has(k)) cellMap.set(k, m); }
    let pts = [...cellMap.values()];
    // 列と行のうち、丸が少なすぎる端を落とす（文字や枠の誤検出）
    for (let pass = 0; pass < 4; pass++) {
      const is = pts.map(m => ci[m]), js = pts.map(m => cj[m]);
      const i0 = Math.min(...is), i1 = Math.max(...is), j0 = Math.min(...js), j1 = Math.max(...js);
      const nr = j1 - j0 + 1, nc = i1 - i0 + 1;
      const colN = new Map(), rowN = new Map();
      for (const m of pts) { colN.set(ci[m], (colN.get(ci[m]) || 0) + 1); rowN.set(cj[m], (rowN.get(cj[m]) || 0) + 1); }
      let changed = false;
      for (const c of [i0, i1]) if ((colN.get(c) || 0) < nr * 0.35 && nc > 2) { pts = pts.filter(m => ci[m] !== c); changed = true; }
      for (const r of [j0, j1]) if ((rowN.get(r) || 0) < nc * 0.35 && nr > 2) { pts = pts.filter(m => cj[m] !== r); changed = true; }
      if (!changed) break;
    }
    if (pts.length < 6) continue;
    const is = pts.map(m => ci[m]), js = pts.map(m => cj[m]);
    const i0 = Math.min(...is), j0 = Math.min(...js), cols = Math.max(...is) - i0 + 1, rows = Math.max(...js) - j0 + 1;
    if (cols < 2 || rows < 2 || (cols < 3 && rows < 3)) continue;
    const H = fitHomography(pts.map(m => [ci[m] - i0, cj[m] - j0]), pts.map(m => [B[m].x, B[m].y]));
    if (!H) continue;
    // 当てはまりの悪い点を除いてもう一度
    const res = pts.map(m => { const [x, y] = H(ci[m] - i0, cj[m] - j0); return Math.hypot(x - B[m].x, y - B[m].y); });
    const good = pts.filter((m, k) => res[k] < bw * 0.35);
    const H2 = good.length >= 8 ? fitHomography(good.map(m => [ci[m] - i0, cj[m] - j0]), good.map(m => [B[m].x, B[m].y])) || H : H;
    out.push({ cols, rows, H: H2, n: pts.length, fill: pts.length / (cols * rows), pts: pts.map(m => B[m]) });
  }
  // 見つかった丸のかたまりを種にして、丸が印刷されているところまで広げる（大きい種から）
  const gp = printGray(img);
  out.sort((p, q) => q.n - p.n);
  const done = [];
  for (const g of out.slice(0, 40)) {
    // すでに広げた格子の中にある種は使わない
    const c0 = g.H((g.cols - 1) / 2, (g.rows - 1) / 2);
    if (done.some(d => inside(d, c0))) continue;
    refineGrid(img, g, gp, bw, bh);
    extendGrid(img, g, gp, bw, bh, opts.sizes);
    if (g.rows * g.cols < 20 || !(g.base > 0.08)) continue;
    if (done.some(d => inside(d, g.H((g.cols - 1) / 2, (g.rows - 1) / 2)))) continue;
    done.push(g);
  }
  // 左上から並べる
  const cen = g => g.H((g.cols - 1) / 2, (g.rows - 1) / 2);
  done.sort((a, b) => { const ca = cen(a), cb = cen(b); return Math.abs(ca[0] - cb[0]) > bw * 4 ? ca[0] - cb[0] : ca[1] - cb[1]; });
  return { ok: done.length > 0, grids: done, bw, bh, A, B: Bv, nBubbles: B.length };
}
// 点が格子の四角の中にあるか
function inside(g, p) {
  const q = [g.H(-0.5, -0.5), g.H(g.cols - 0.5, -0.5), g.H(g.cols - 0.5, g.rows - 0.5), g.H(-0.5, g.rows - 0.5)];
  let s = 0;
  for (let i = 0; i < 4; i++) { const a = q[i], b = q[(i + 1) % 4], cr = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]); s += cr > 0 ? 1 : -1; }
  return Math.abs(s) === 4;
}
// 1つの丸の「丸らしさ」: 楕円の線の上の濃さと、左右の丸との間の明るさの差（0〜1くらい）
function cellScore(g, w, h, x, y, gl, gr, bw, bh) {
  const px = (X, Y) => { X = Math.round(X); Y = Math.round(Y); return X < 0 || Y < 0 || X >= w || Y >= h ? -1 : g[Y * w + X]; };
  if (px(x, y) < 0) return -1;
  const ring = [];
  for (let k = 0; k < 16; k++) {
    const t = k / 16 * Math.PI * 2, cx = Math.cos(t) * bw / 2, cy = Math.sin(t) * bh / 2;
    let m = 255; for (const f of [0.84, 0.96, 1.08]) { const v = px(x + cx * f, y + cy * f); if (v >= 0) m = Math.min(m, v); }
    ring.push(m);
  }
  ring.sort((a, b) => a - b);
  const dark = ring[Math.floor(ring.length * 0.6)], light = Math.max(px(gl[0], gl[1]), px(gr[0], gr[1]));
  if (light <= 0) return 0;
  return Math.max(-0.5, (light - dark) / light);
}
// 格子の各点のまわりで、丸らしさがいちばん高い位置を探し、その位置で格子を当てはめ直す
function refineGrid(img, grid, g, bw, bh) {
  const { width: w, height: h } = img, src = [], dst = [], sc = [];
  for (let r = 0; r < grid.rows; r++) for (let c = 0; c < grid.cols; c++) {
    const [x, y] = grid.H(c, r), gl = grid.H(c - 0.5, r), gr = grid.H(c + 0.5, r);
    let best = -1, bx = x, by = y;
    for (let oy = -3; oy <= 3; oy++) for (let ox = -3; ox <= 3; ox++) {
      const dx = ox * bw * 0.06, dy = oy * bh * 0.06;
      const s = cellScore(g, w, h, x + dx, y + dy, [gl[0] + dx, gl[1] + dy], [gr[0] + dx, gr[1] + dy], bw, bh);
      if (s > best) { best = s; bx = x + dx; by = y + dy; }
    }
    sc.push(best); src.push([c, r]); dst.push([bx, by]);
  }
  const top = median(sc.filter(v => v > 0));
  const keep = sc.map(v => v > top * 0.6);
  const S2 = src.filter((_, i) => keep[i]), D2 = dst.filter((_, i) => keep[i]);
  if (S2.length < 6) return grid;
  const Hb = fitHomography(S2, D2); if (!Hb) return grid;
  // 紙が少し曲がっていても合うように、近くの丸のずれ（射影からの残り）を足した形も作り、
  // 丸の上により合っているほうを使う
  const C = grid.cols, R = grid.rows, off = new Float32Array(C * R * 2), res = new Map();
  src.forEach(([c, r], i) => { if (keep[i]) { const p = Hb(c, r); res.set(r * C + c, [dst[i][0] - p[0], dst[i][1] - p[1]]); } });
  const lim = Math.min(bw, bh) * 0.35;
  for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
    let rad = 2, xs = [], ys = [];
    while (rad <= 6 && xs.length < 5) {
      xs = []; ys = [];
      for (let rr = Math.max(0, r - rad); rr <= Math.min(R - 1, r + rad); rr++) for (let cc = Math.max(0, c - rad); cc <= Math.min(C - 1, c + rad); cc++) {
        const v = res.get(rr * C + cc); if (v) { xs.push(v[0]); ys.push(v[1]); }
      }
      rad += 2;
    }
    off[(r * C + c) * 2] = xs.length ? Math.max(-lim, Math.min(lim, median(xs))) : 0; off[(r * C + c) * 2 + 1] = ys.length ? Math.max(-lim, Math.min(lim, median(ys))) : 0;
  }
  const at = (c, r, k) => off[(Math.min(R - 1, Math.max(0, r)) * C + Math.min(C - 1, Math.max(0, c))) * 2 + k];
  const Hw = (c, r) => {
    const p = Hb(c, r), c0 = Math.floor(c), r0 = Math.floor(r), fc = c - c0, fr = r - r0;
    const o = k => (at(c0, r0, k) * (1 - fc) + at(c0 + 1, r0, k) * fc) * (1 - fr) + (at(c0, r0 + 1, k) * (1 - fc) + at(c0 + 1, r0 + 1, k) * fc) * fr;
    return [p[0] + o(0), p[1] + o(1)];
  };
  const quality = H => {
    let t = 0, n = 0;
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) { const [x, y] = H(c, r); const s = cellScore(g, w, h, x, y, H(c - 0.5, r), H(c + 0.5, r), bw, bh); if (s >= 0) { t += s; n++; } }
    return n ? t / n : 0;
  };
  const qb = quality(Hb), qw = quality(Hw);
  grid.H = qw > qb + 0.005 ? Hw : Hb;
  grid.quality = Math.max(qb, qw);
  grid.Hb = Hb;
  return grid;
}

// 1本の行（または列）に丸が印刷されているかの度合い: 丸の線の上の濃さと、丸と丸の間の明るさの差
function lineEvidence(img, g, H, cells, bw, bh, du, dv) {
  const { width: w, height: h } = img;
  const px = (x, y) => { x = Math.round(x); y = Math.round(y); return x < 0 || y < 0 || x >= w || y >= h ? -1 : g[y * w + x]; };
  let tot = 0, n = 0;
  for (const [c, r] of cells) {
    const [x, y] = H(c, r);
    if (px(x, y) < 0) return -1; // 写真の外
    const ring = [];
    for (let k = 0; k < 16; k++) {
      const t = k / 16 * Math.PI * 2, cx = Math.cos(t) * bw / 2, cy = Math.sin(t) * bh / 2;
      let m = 255; for (const f of [0.84, 0.96, 1.08]) { const v = px(x + cx * f, y + cy * f); if (v >= 0) m = Math.min(m, v); }
      ring.push(m);
    }
    ring.sort((a, b) => a - b);
    const dark = ring[Math.floor(ring.length * 0.6)]; // 線の4分の3以上が濃いこと
    const [gx, gy] = H(c + du, r + dv), gap = px(gx, gy), [ix, iy] = H(c - du, r - dv), gap2 = px(ix, iy);
    const light = Math.max(gap, gap2);
    if (light <= 0) continue;
    tot += Math.max(-0.5, (light - dark) / light); n++;
  }
  return n ? tot / n : -1;
}
// 端の行・列が見つからなかった分を、丸が印刷されているかを見て広げる。sizes があれば、その大きさを目指す。
function extendGrid(img, grid, g, bw, bh, sizes) {
  const ev = (side, k) => {
    const cells = [];
    if (side === 'top' || side === 'bottom') { const r = side === 'top' ? -k : grid.rows - 1 + k; for (let c = 0; c < grid.cols; c++) cells.push([c, r]); return lineEvidence(img, g, grid.H, cells, bw, bh, 0.5, 0); }
    const c = side === 'left' ? -k : grid.cols - 1 + k; for (let r = 0; r < grid.rows; r++) cells.push([c, r]);
    return lineEvidence(img, g, grid.H, cells, bw, bh, 0.5, 0);
  };
  const colEvAt = c => { const cells = []; for (let r = 0; r < grid.rows; r++) cells.push([c, r]); return lineEvidence(img, g, grid.H, cells, bw, bh, 0.5, 0); };
  const rowEvAt = r => { const cells = []; for (let c = 0; c < grid.cols; c++) cells.push([c, r]); return lineEvidence(img, g, grid.H, cells, bw, bh, 0.5, 0); };
  // 中の行の度合いを基準にする
  const inner = []; for (let r = 0; r < grid.rows; r++) { const cells = []; for (let c = 0; c < grid.cols; c++) cells.push([c, r]); inner.push(lineEvidence(img, g, grid.H, cells, bw, bh, 0.5, 0)); }
  const base = median(inner.filter(v => v >= 0));
  grid.base = base;
  const shift = (dc, dr) => { const H0 = grid.H; grid.H = (c, r) => H0(c + dc, r + dr); };
  let fresh = false;
  for (let step = 0; step < 80; step++) {
    let best = null;
    for (const side of ['top', 'bottom', 'left', 'right']) {
      // 目標の大きさに届いていないときは、薄めの丸でも広げる（あとで窓をずらしてそろえる）
      const v = ev(side, 1); if (v < base * (sizes && sizes.length ? 0.35 : 0.55)) continue;
      // 大きさの目標があれば、それを超えて広げない
      if (sizes && sizes.length) {
        const nr = grid.rows + (side === 'top' || side === 'bottom' ? 1 : 0), nc = grid.cols + (side === 'left' || side === 'right' ? 1 : 0);
        if (!sizes.some(z => nr <= z.rows && nc <= z.cols)) continue;
      }
      if (!best || v > best.v) best = { side, v };
    }
    if (!best) {
      // 位置が少しずれて見落としたかもしれないので、当てはめ直してもう一度だけ見る
      if (fresh || !grid.extended) break;
      refineGrid(img, grid, g, bw, bh); fresh = true; continue;
    }
    fresh = false;
    if (best.side === 'top') { shift(0, -1); grid.rows++; }
    else if (best.side === 'bottom') grid.rows++;
    else if (best.side === 'left') { shift(-1, 0); grid.cols++; }
    else grid.cols++;
    grid.extended = (grid.extended || 0) + 1;
    if (grid.extended % 3 === 0) { refineGrid(img, grid, g, bw, bh); fresh = true; }
  }
  if (grid.extended) refineGrid(img, grid, g, bw, bh);
  // 目標の大きさがあれば、行・列の窓を1〜2つずらして、丸らしさの合計がいちばん大きい並びにそろえる
  // （表の横の文字の列や、上の選択肢の見出しを丸と取り違えたとき）
  if (sizes && sizes.length) {
    const z = sizes.find(z => z.rows === grid.rows && z.cols === grid.cols) || sizes.find(z => z.rows >= grid.rows && z.cols >= grid.cols);
    if (z) {
      const best = (n, want, ev) => {
        const vals = {}; for (let i = -2; i < n + 2; i++) vals[i] = ev(i);
        let bi = 0, bs = -1e9;
        for (let s0 = -2; s0 + want <= n + 2; s0++) {
          let t = 0; for (let i = s0; i < s0 + want; i++) t += vals[i] < 0 ? -1 : Math.min(vals[i], base * 2);
          if (t > bs + 1e-9 || (Math.abs(t - bs) < 1e-9 && Math.abs(s0) < Math.abs(bi))) { bs = t; bi = s0; }
        }
        return bi;
      };
      // 行の見分け: 各列の丸の形（中の行の平均）と、その行の丸の形がどれだけ似ているか。
      // 表の上の見出しの数字（丸で囲まれていない）は形が違うので低く出る。
      const P = 12, { width: w, height: h } = img;
      const patch = (c, r) => {
        const [x, y] = grid.H(c, r), v = new Float32Array(P * P); let m = 0;
        for (let j = 0; j < P; j++) for (let i = 0; i < P; i++) {
          const X = Math.round(x + ((i + 0.5) / P - 0.5) * bw * 1.2), Y = Math.round(y + ((j + 0.5) / P - 0.5) * bh * 1.2);
          if (X < 0 || Y < 0 || X >= w || Y >= h) return null;
          v[j * P + i] = g[Y * w + X]; m += v[j * P + i];
        }
        m /= v.length; let n = 0; for (let i = 0; i < v.length; i++) { v[i] -= m; n += v[i] * v[i]; } n = Math.sqrt(n) || 1; for (let i = 0; i < v.length; i++) v[i] /= n;
        return v;
      };
      const dot = (a, b) => { let d = 0; for (let i = 0; i < a.length; i++) d += a[i] * b[i]; return d; };
      const shapeRow = () => {
        const colT = [];
        for (let c = 0; c < grid.cols; c++) {
          const acc = new Float32Array(P * P);
          for (let r = 2; r < grid.rows - 2; r++) { const p = patch(c, r); if (p) for (let i = 0; i < acc.length; i++) acc[i] += p[i]; }
          let nn = 0; for (const v of acc) nn += v * v; nn = Math.sqrt(nn) || 1; for (let i = 0; i < acc.length; i++) acc[i] /= nn;
          colT.push(acc);
        }
        return r => { const e = rowEvAt(r); if (e < 0) return -1; let t = 0; for (let c = 0; c < grid.cols; c++) { const p = patch(c, r); if (!p) return -1; t += dot(p, colT[c]); } return Math.min(e, base) + (t / grid.cols) * base; };
      };
      // ずらして当てはめ直すと端の位置も正しくなるので、落ち着くまで数回くり返す
      let tc = 0, tr = 0;
      for (let it = 0; it < 4; it++) {
        const dc = best(grid.cols, z.cols, c => { const e = colEvAt(c); return e < 0 ? e : Math.min(e, base); });
        shift(dc, 0); grid.cols = z.cols;
        const dr = best(grid.rows, z.rows, shapeRow());
        shift(0, dr); grid.rows = z.rows;
        refineGrid(img, grid, g, bw, bh);
        tc += dc; tr += dr;
        if (!dc && !dr && it) break;
      }
      const dc = tc, dr = tr;
      grid.slid = [dc, dr];
    }
  }
  return grid;
}

// 格子を読む。各行の、いちばん濃い丸と、はっきり塗った丸すべて。
function readGrids(img, grids, symsList) {
  const { width: w, height: h } = img, g = OMR.gray(img);
  // 赤い印刷は赤の濃さで消えるが、黒い印刷では丸の線も濃く出る。どちらでも「同じ行の他の丸より濃いか」で決める。
  const all = [];
  grids.forEach((grid, gi) => {
    const syms = (symsList[gi] || symsList[0] || '').split('');
    const blk = OMR.readBlock(g, w, h, (u, v) => grid.H(u * (grid.cols - 1), v * (grid.rows - 1)), { u0: 0, u1: 1, v0: 0, v1: 1, cols: grid.cols, rows: grid.rows });
    all.push({ grid, blk, syms });
  });
  const tops = [];
  for (const { blk } of all) for (const { vals } of blk.rows) {
    const s = [...vals].sort((a, b) => a - b), med = s[vals.length >> 1], d = (med - s[0]) / Math.max(med, 1);
    if (d >= 0.15) tops.push(d);
  }
  tops.sort((a, b) => a - b);
  const M = tops.length ? tops[tops.length >> 1] : 0.3;
  return all.map(({ grid, blk, syms }) => {
    const answers = OMR.decide(blk, M, Array.from({ length: grid.cols }, (_, i) => syms[i] ?? String(i))).map(a => {
      const top = a.dk[a.best], marked = [];
      a.dk.forEach((d, i) => { if (d >= 0.18 && d >= top * 0.6) marked.push(i); });
      return { ...a, value: a.value == null ? null : (syms[a.best] ?? String(a.best)), all: a.value == null ? [] : marked.map(i => syms[i] ?? String(i)) };
    });
    return { grid, answers, pitch: blk.pitch, rowp: blk.rowp, corners: { TL: grid.H(0, 0), TR: grid.H(grid.cols - 1, 0), BL: grid.H(0, grid.rows - 1), BR: grid.H(grid.cols - 1, grid.rows - 1) } };
  });
}

// 型: { name, syms: "-0123456789", labels: "アイウ…", pages: [[{ label: "1", rows: 30, cols: 11 }, …], …] }
// 写真の表（左から順）を、その面の型の表に順番に当てる。大きさが合う表だけを使い、順番は崩さない。
function matchPage(found, pageBlocks) {
  const n = found.length, m = pageBlocks.length;
  const cost = (g, pb) => Math.abs(g.rows - pb.rows) + Math.abs(g.cols - pb.cols);
  // 動的計画法: 型の表 j までを写真の表 i までに順に当てたときの、当てられた数（多いほど良い）と大きさの差
  const best = Array.from({ length: m + 1 }, () => Array(n + 1).fill(null));
  for (let i = 0; i <= n; i++) best[0][i] = { got: 0, c: 0, map: [] };
  for (let j = 1; j <= m; j++) for (let i = 0; i <= n; i++) {
    let b = best[j - 1][i] && { got: best[j - 1][i].got, c: best[j - 1][i].c, map: [...best[j - 1][i].map, -1] };
    if (i > 0) {
      const skip = best[j][i - 1]; if (skip && (!b || skip.got > b.got || (skip.got === b.got && skip.c < b.c))) b = skip;
      const prev = best[j - 1][i - 1], cc = cost(found[i - 1], pageBlocks[j - 1]);
      if (prev && cc <= 2) { const t = { got: prev.got + 1, c: prev.c + cc, map: [...prev.map, i - 1] }; if (!b || t.got > b.got || (t.got === b.got && t.c < b.c)) b = t; }
    }
    best[j][i] = b;
  }
  return best[m][n].map;
}

// 1面を型で読む。grids を渡すと（手で合わせたとき）、探さずにそれを使う。
function readPage(img, tmpl, pageIndex, grids) {
  const pageBlocks = tmpl.pages[pageIndex] || [];
  let use = grids;
  if (!use) {
    const f = findGrids(img, { sizes: pageBlocks });
    if (!f.ok) return { ok: false, error: f.error || 'grids', found: 0 };
    const map = matchPage(f.grids, pageBlocks);
    use = map.map(gi => gi >= 0 ? f.grids[gi] : null);
  }
  const okGrids = use.filter(Boolean);
  const read = readGrids(img, okGrids, okGrids.map(() => tmpl.syms));
  let r = 0; const blocks = use.map((g, k) => g ? { label: pageBlocks[k].label, ...read[r++] } : { label: pageBlocks[k].label, missing: true });
  const q = okGrids.length ? okGrids.reduce((s, g) => s + (g.quality || 0), 0) / okGrids.length : 0;
  return { ok: okGrids.length > 0, blocks, matched: okGrids.length, fit: okGrids.length / Math.max(1, pageBlocks.length), quality: q };
}
// 型を作るとき: 写真の表を全部見つける（大きさは決めない）
function detectPage(img) {
  const f = findGrids(img);
  if (!f.ok) return { ok: false, grids: [] };
  return { ok: true, grids: f.grids.map(g => ({ rows: g.rows, cols: g.cols, grid: g })), bw: f.bw, bh: f.bh };
}
// 手で合わせる: 表の四隅の丸（左上・右上・左下・右下）の中心をタップした位置から格子を作る
function gridFromCorners(img, c, rows, cols) {
  const H = fitHomography([[0, 0], [cols - 1, 0], [0, rows - 1], [cols - 1, rows - 1]], [c.TL, c.TR, c.BL, c.BR]);
  if (!H) return null;
  const grid = { rows, cols, H, n: 0, fill: 0 };
  const pitch = Math.hypot(c.TR[0] - c.TL[0], c.TR[1] - c.TL[1]) / Math.max(1, cols - 1);
  const rowp = Math.hypot(c.BL[0] - c.TL[0], c.BL[1] - c.TL[1]) / Math.max(1, rows - 1);
  // 丸の大きさは、丸と丸の間隔のおよそ7割とみる
  const bw = pitch * 0.7, bh = Math.min(rowp * 0.85, pitch * 1.05);
  const g = printGray(img);
  refineGrid(img, grid, g, bw, bh); refineGrid(img, grid, g, bw, bh);
  return grid;
}

// ---- チェックシート（正解がマークされた表）の配点の欄 ----
// 最後の丸の列のすぐ右にある「配点」の欄から、区切り線（縦に続くまとまり）と数字を読む。
function readPointsColumn(img, grid, g) {
  const { width: w, height: h } = img;
  g = g || printGray(img);
  const H = grid.H, C = grid.cols - 1;
  const cw = Math.hypot(...sub(H(1, 0), H(0, 0))), rh = Math.hypot(...sub(H(0, 1), H(0, 0)));
  const px = (x, y) => { x = Math.round(x); y = Math.round(y); return x < 0 || y < 0 || x >= w || y >= h ? 255 : g[y * w + x]; };
  // 欄の左右の縦線を探す: 最後の丸から右へ、縦に濃い線が続く位置
  const colScore = c => { let s = 0; for (let r = 0; r < grid.rows; r += 0.25) { const [x, y] = H(c, r); s += px(x, y); } return s / (grid.rows * 4); };
  let left = null, right = null;
  const paper = colScore(C + 0.5);
  const scan = []; for (let c = C + 0.3; c <= C + 2.8; c += 0.05) scan.push([c, colScore(c)]);
  const bg = median(scan.map(s => s[1]));
  const lines = []; // 局所的に暗いところ
  for (let i = 1; i < scan.length - 1; i++) if (scan[i][1] < bg * 0.8 && scan[i][1] <= scan[i - 1][1] && scan[i][1] <= scan[i + 1][1]) lines.push(scan[i][0]);
  if (lines.length >= 2) { left = lines[0]; for (const l of lines) if (l - left > 0.5 && l - left < 1.6) { right = l; break; } }
  if (left == null || right == null) { left = C + 0.5; right = C + 1.5; }
  const c0 = left + 0.12, c1 = right - 0.12;
  // 各行の境目に横線があるか
  const cellBg = r => { const v = []; for (let c = c0; c <= c1; c += 0.08) for (let d = -0.3; d <= 0.3; d += 0.15) { const [x, y] = H(c, r + d); v.push(px(x, y)); } v.sort((a, b) => a - b); return v[Math.floor(v.length * 0.85)]; };
  const bgs = Array.from({ length: grid.rows }, (_, r) => cellBg(r)).sort((a, b) => a - b);
  const paperV = bgs[Math.floor(bgs.length * 0.85)]; // 灰色の行が多くても紙の明るさをとる
  const boundary = [];
  for (let r = 0; r < grid.rows - 1; r++) {
    // 境目の上で、横方向の各位置の「いちばん濃いところ」の濃さ。中央値をとるので数字が重なっても線とはみなさない
    // 丸の位置が少し上下にずれていてもよいように、境目のまわり（±0.3行）でいちばん線らしい高さをとる
    let bestB = 0;
    for (let d = -0.3; d <= 0.3001; d += 0.04) {
      const v = [];
      for (let c = c0; c <= c1; c += 0.05) {
        let m = 255; for (let e = -0.03; e <= 0.031; e += 0.03) { const [x, y] = H(c, r + 0.5 + d + e); m = Math.min(m, px(x, y)); }
        v.push(Math.max(0, (paperV - m) / paperV));
      }
      v.sort((a, b) => a - b);
      bestB = Math.max(bestB, v[Math.floor(v.length * 0.15)]); // 横の8割以上に続く線だけ
    }
    boundary.push(bestB);
  }
  const bmax = Math.max(0.01, ...boundary);
  const lineT = Math.max(0.06, bmax * 0.4);
  // 灰色に塗られた（使わない）行
  const shaded = Array.from({ length: grid.rows }, (_, r) => cellBg(r) < paperV * 0.8);
  // まとまり（区切り線で分かれる）
  const groups = []; let start = 0;
  for (let r = 0; r < grid.rows; r++) {
    if (r === grid.rows - 1 || boundary[r] > lineT) { groups.push([start, r]); start = r + 1; }
  }
  // まとまりの中の数字を読む
  const tpls = KEYOCR.genericTemplates();
  const pts = groups.map(([a, b]) => {
    if (shaded.slice(a, b + 1).every(Boolean)) return { rows: [a, b], pts: null, shaded: true };
    const [x0a, y0a] = H(c0, a - 0.45), [x1a, y1a] = H(c1, b + 0.45);
    const X0 = Math.max(0, Math.floor(Math.min(x0a, x1a))), X1 = Math.min(w - 1, Math.ceil(Math.max(x0a, x1a)));
    const Y0 = Math.max(0, Math.floor(Math.min(y0a, y1a))), Y1 = Math.min(h - 1, Math.ceil(Math.max(y0a, y1a)));
    const bw = X1 - X0 + 1, bh = Y1 - Y0 + 1; if (bw < 4 || bh < 4) return { rows: [a, b], pts: null };
    const sub = new Uint8Array(bw * bh);
    let thr = paperV * 0.65;
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) sub[y * bw + x] = g[(Y0 + y) * w + X0 + x] < thr ? 1 : 0;
    const { comps } = components(sub, bw, bh);
    // 文字らしい大きさのかたまり（線のかけらは捨てる）
    const cs = comps.filter(c => c.h > rh * 0.3 && c.h < rh * 1.1 && c.w < cw * 0.9 && c.x0 > 0 && c.x1 < bw - 1);
    if (!cs.length) return { rows: [a, b], pts: null };
    // いちばん大きいかたまりと横に並ぶものをまとめて1つの数（2桁にも対応）
    cs.sort((p, q) => q.area - p.area);
    const main = cs[0], row = cs.filter(c => Math.abs(c.cy - main.cy) < rh * 0.3).sort((p, q) => p.x0 - q.x0);
    let val = '', conf = 1;
    for (const c of row) {
      const gl = KEYOCR.normGlyph(g, w, h, X0 + c.x0, Y0 + c.y0, X0 + c.x1, Y0 + c.y1);
      const cl = KEYOCR.classify(gl, tpls, '0123456789'.split(''));
      val += cl.sym; conf = Math.min(conf, cl.margin);
    }
    return { rows: [a, b], pts: Number(val), conf, box: [X0 + main.x0, Y0 + main.y0, X0 + main.x1, Y0 + main.y1] };
  });
  return { groups: pts, boundary, shaded, left, right };
}
function sub(a, b) { return [a[0] - b[0], a[1] - b[1]]; }

// 型で読んだチェックシートから正解表の行を作る
// pages: readPage の結果の配列、ptsCols: readPointsColumn の結果（表ごと、無ければ null）
function keyFromCheck(tmpl, pages, ptsCols) {
  const rows = [];
  let bi = 0;
  tmpl.pages.forEach((pb, p) => pb.forEach((blk, k) => {
    const res = pages[p] && pages[p].blocks[k], pc = ptsCols && ptsCols[bi++];
    const n = blk.rows, lab = tmpl.labels.split('');
    const local = [];
    for (let r = 0; r < n; r++) {
      const a = res && !res.missing ? res.answers[r] : null;
      local.push({ label: blk.label + (lab[r] || String(r + 1)), group: blk.label, ans: a ? (a.all.length > 1 ? a.all.join('') : a.value || '') : '', multi: a ? a.all : [], flag: a ? a.flag : '', r, pts: '', link: false, free: false, check: !a });
    }
    // 配点のまとまり
    if (pc) for (const gp of pc.groups) {
      const [a, b] = gp.rows;
      local[a].pts = Number.isFinite(gp.pts) ? gp.pts : '';
      local[a].check = local[a].check || !Number.isFinite(gp.pts) || (gp.conf != null && gp.conf < 0.04);
      for (let r = a + 1; r <= b; r++) local[r].link = true;
    }
    // 2つ以上塗った行が続いていたら順不同（例: シとスに1と3）。答えを1つずつ配る。
    for (let r = 0; r < n; r++) {
      if (local[r].multi.length < 2) continue;
      let e = r; while (e + 1 < n && local[e + 1].multi.join() === local[r].multi.join()) e++;
      const set = local[r].multi;
      if (e - r + 1 === set.length) {
        for (let q = r; q <= e; q++) { local[q].ans = set[q - r]; local[q].free = q > r; local[q].link = false; }
        // 順不同は1つずつ配点（まとまりが1行ずつなら、そのまま）
      }
      r = e;
    }
    // 正解の無い行（使わない行）は落とす
    for (const x of local) if (x.ans !== '' || x.pts !== '') rows.push(x);
  }));
  // 組の先頭が落ちたときの後始末
  rows.forEach((x, i) => { if (i === 0 || rows[i - 1].group !== x.group) { x.link = false; x.free = false; } });
  return rows.map(({ multi, flag, r, ...x }) => x);
}

// 解答用紙を型で読んだ結果 → 正解表の行に合わせたマークの列
function marksFor(tmpl, pages, keyRows) {
  const byLabel = {};
  tmpl.pages.forEach((pb, p) => pb.forEach((blk, k) => {
    const res = pages[p] && pages[p].blocks[k], lab = tmpl.labels.split('');
    for (let r = 0; r < blk.rows; r++) {
      const a = res && !res.missing ? res.answers[r] : null;
      byLabel[blk.label + (lab[r] || String(r + 1))] = a ? { value: a.value, flag: a.flag } : { value: null, flag: '' };
    }
  }));
  return keyRows.map(k => byLabel[k.label] || { value: null, flag: '' });
}

const api = { printGray, findBubbles, findGrids, readGrids, readPage, detectPage, gridFromCorners, matchPage, readPointsColumn, keyFromCheck, marksFor, fitHomography, lineEvidence };
if (typeof module !== 'undefined') module.exports = api; else root.TMPL = api;
})(this);
