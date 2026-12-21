// ビルドしたコードが、架空のGoogleフォームに正しく答えを入れるかを確かめる（node --test tests/test.mjs）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'helper-tool-'));
execFileSync(process.execPath, [path.join(root, 'scripts/build.mjs'), out]);
const built = p => fs.readFileSync(path.join(out, p), 'utf8');

// 情報Ⅰ: 「第N問　解答記号XY」の設問（テスト用の架空のフォーム）
const KANA = 'アイウエオカキクケコサシスセソタチ';
const infoTitles = ['名前', '第1問　解答記号アイ', '第1問　解答記号ウ', '第1問　解答記号エ', '第2問　解答記号ア', '第2問　解答記号イウ', '第2問　解答記号エ'];
const infoItems = infoTitles.map((t, i) => [1000 + i, t, null, 0, [[2000000 + i, null, 1]]]);
// 国語: 「解答番号N」の設問。選択肢は全角数字
const fw = n => String(n).replace(/[0-9]/g, c => String.fromCharCode(c.charCodeAt(0) + 65248));
const kokuItems = [1, 2, 3, 4].map(k => [3000 + k, `古文　問${fw(1)} 解答番号${fw(k)}`, null, 2, [[4000000 + k, [1, 2, 3, 4, 5].map(j => [fw(j), null, null, null, 0]), 1]]]);
const location = { hostname: 'docs.google.com', pathname: '/forms/d/e/TEST/viewform', origin: 'https://docs.google.com' };

function entries(url) {
  const u = new URL(url);
  return Object.fromEntries([...u.searchParams].filter(([k]) => k.startsWith('entry.')).map(([k, v]) => [k.slice(6), v]));
}

function runBookmarklet(items, clip) {
  const code = decodeURIComponent(built('marksheet-reader/bookmarklet.txt').trim().replace(/^javascript:/, ''));
  assert.equal(code, built('marksheet-reader/bookmarklet.js').trim());
  let href = null, confirmed = null;
  const loc = { ...location, set href(v) { href = v; }, get href() { return href; } };
  const win = { FB_PUBLIC_LOAD_DATA_: [null, [null, items]], document: { querySelectorAll: () => [] }, prompt: () => clip, confirm: m => { confirmed = m; return true; }, alert: m => { throw new Error('alert: ' + m); } };
  win.window = win; win.location = loc;
  vm.runInNewContext(code.replace(/location\.href=/, 'window.location.href='), win);
  return { href, confirmed };
}

function runShortcut(items, clip) {
  const code = built('marksheet-reader/shortcut.js').replace('★ここをClipboardに置き換え★', clip);
  const win = { FB_PUBLIC_LOAD_DATA_: [null, [null, items]] };
  const doc = { querySelectorAll: () => [], createElement: () => ({ setAttribute() {} }), body: { appendChild() {} } };
  let result;
  new Function('window', 'document', 'location', 'completion', code)(win, doc, location, r => { result = r; });
  return result;
}

test('情報Ⅰ: ブックマークレットが解答欄を埋め、送信はしない', () => {
  const { href, confirmed } = runBookmarklet(infoItems, 'OMR1 1=2705 2=9183');
  assert.match(confirmed, /送信はしません/);
  assert.match(href, /\/viewform\?usp=pp_url&/);
  const e = entries(href);
  assert.equal(e['2000001'], '27'); // 第1問 アイ
  assert.equal(e['2000002'], '0');  // 第1問 ウ
  assert.equal(e['2000003'], '5');  // 第1問 エ
  assert.equal(e['2000004'], '9');  // 第2問 ア
  assert.equal(e['2000005'], '18'); // 第2問 イウ
  assert.equal(e['2000006'], '3');  // 第2問 エ
});

test('情報Ⅰ: ショートカット用コードも同じ結果になる', () => {
  const url = runShortcut(infoItems, 'OMR1 1=2705 2=9183');
  assert.deepEqual(entries(url), entries(runBookmarklet(infoItems, 'OMR1 1=2705 2=9183').href));
});

test('国語: 解答番号Nの選択肢を選ぶ', () => {
  const e = entries(runShortcut(kokuItems, 'OMRK 3152'));
  assert.deepEqual(e, { 4000001: '３', 4000002: '１', 4000003: '５', 4000004: '２' });
});

test('ショートカット用コードのClipboardを置き換えていないと、分かる理由を返す', () => {
  const code = built('marksheet-reader/shortcut.js');
  let result = 'unset';
  const doc = { querySelectorAll: () => [], createElement: () => ({ setAttribute() {} }), body: { appendChild() {} } };
  new Function('window', 'document', 'location', 'completion', code)({ FB_PUBLIC_LOAD_DATA_: [null, [null, infoItems]] }, doc, location, r => { result = r; });
  assert.equal(result, '');
});

test('Googleフォーム以外では何もしない', () => {
  const code = built('marksheet-reader/shortcut.js').replace('★ここをClipboardに置き換え★', 'OMR1 1=27');
  let result;
  const doc = { querySelectorAll: () => [], createElement: () => ({ setAttribute() {} }), body: { appendChild() {} } };
  new Function('window', 'document', 'location', 'completion', code)({}, doc, { hostname: 'example.com', pathname: '/forms/x', origin: 'https://example.com' }, r => { result = r; });
  assert.equal(result, '');
});

test('ページに入ったコードとコピー用ファイルが同じ', () => {
  const html = built('marksheet-reader/index.html');
  const bm = JSON.parse(html.match(/const BM = (".*?");\n/)[1]);
  const sc = JSON.parse(html.match(/const SC = (".*?");\n/)[1]);
  assert.equal(bm, built('marksheet-reader/bookmarklet.txt').trim());
  assert.equal(sc, built('marksheet-reader/shortcut.js').trim());
  assert.ok(!/__(OMR|BM|SC|SHORTCUT_URL)__/.test(html));
});

test('一覧ページに全部のツールが載り、コピーするコードが元ファイルと同じ', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'tools.json'), 'utf8'));
  const html = built('index.html');
  const codes = JSON.parse(html.match(/const CODES = (\{.*\});\n/)[1]);
  for (const t of manifest.tools) {
    assert.ok(html.includes(`id="${t.id}"`), t.id);
    if (t.kind === 'bookmarklet') assert.equal(codes[t.id], fs.readFileSync(path.join(root, t.source), 'utf8').trim());
  }
  assert.equal(codes['marksheet-reader'], built('marksheet-reader/bookmarklet.txt').trim());
});

// ---- 自動採点（正解表の読み取りと採点） ----
function loadGrading() {
  const ctx = {};
  vm.createContext(ctx);
  for (const f of ['omr.js', 'keytpl.js', 'key.js']) vm.runInContext(fs.readFileSync(path.join(root, 'marksheet-reader', f), 'utf8'), ctx);
  return ctx;
}

test('採点: 大問ごとの小計と合計、2行で1つの配点、正解が0の行', () => {
  const { KEYOCR } = loadGrading();
  const key = [
    { ans: '6', pts: 3, group: 1 }, { ans: '1', pts: 4, group: 1 },
    { ans: '2', pts: 4, group: 2 }, { ans: '1', pts: 4, group: 2 }, { ans: '0', pts: 4, group: 2, link: true },
  ];
  const r = KEYOCR.gradeKey(key, ['6', '2', '2', '1', '0']);
  assert.equal(r.max, 15); // 組の2行は配点1つ分
  assert.equal(r.total, 3 + 4 + 4);
  assert.deepEqual(JSON.parse(JSON.stringify(r.groups)), { 1: { score: 3, max: 7 }, 2: { score: 8, max: 8 } });
  // 組の片方だけ合っていても点はない
  const r2 = KEYOCR.gradeKey(key, ['6', '1', '2', '1', '5']);
  assert.equal(r2.total, 3 + 4 + 4);
  assert.equal(r2.rows[3].ok, true);
  assert.equal(r2.rows[3].unitOk, false);
  // マークがない行は×
  assert.equal(KEYOCR.gradeKey(key, []).total, 0);
});

test('採点: 読み取り結果から編集できる正解表を作る', () => {
  const { KEYOCR } = loadGrading();
  const res = { rows: [
    { ans: '1', pts: 3, group: 1, ansConf: 0.5, ptsConf: 0.5 },
    { ans: '1', pts: 4, group: 2, share: 1, ansConf: 0.5, ptsConf: 0.5 },
    { ans: '0', pts: 4, group: 2, share: 1, ansConf: 0.01, ptsConf: 0.5 },
    { ans: null, pts: NaN, group: 2, ansConf: 0, ptsConf: 0 },
  ] };
  const rows = KEYOCR.keyRowsFrom(res);
  assert.deepEqual([...rows.map(r => r.link)], [false, false, true, false]);
  assert.deepEqual([...rows.map(r => r.check)], [false, false, true, true]);
  assert.equal(rows[3].ans, '');
  assert.equal(rows[3].pts, '');
});

test('採点: 数字のひな形が全部そろっていて、ラーンズの用紙の読み取りが使える', () => {
  const ctx = loadGrading();
  const syms = new Set(ctx.KEY_TPL.tpl.map(t => t[0]));
  assert.equal([...syms].sort().join(''), '0123456789abcd');
  for (const t of ctx.KEY_TPL.tpl) assert.equal(t[2].length, ctx.KEY_TPL.nw * ctx.KEY_TPL.nh);
  assert.equal(typeof ctx.OMR.analyzeLearns, 'function');
  assert.equal(ctx.OMR.LSYMS.join(''), '1234567890ab');
  // 何も写っていない画像では、見つからなかったと返す（例外にしない）
  const blank = { width: 200, height: 150, data: new Uint8ClampedArray(200 * 150 * 4).fill(255) };
  assert.equal(ctx.KEYOCR.readKey(blank).ok, false);
  assert.equal(ctx.OMR.analyzeLearns(blank).ok, false);
});

test('自動採点のページに読み取りのコードが入り、一覧ページからリンクされる', () => {
  const html = built('marksheet-reader/grade.html');
  assert.ok(!/__(OMR|KEYTPL|KEY)__/.test(html));
  assert.ok(html.includes('analyzeLearns') && html.includes('readKey') && html.includes('KEY_TPL'));
  assert.ok(built('index.html').includes('href="marksheet-reader/grade.html"'));
});

// 国語（決戦国語完答40 などの形）: 「解答番号N」が設問の説明にあり、選択肢は「① 本文…」、2つ選ぶ問題は表（グリッド）の行
test('国語: 解答番号が説明にあるフォーム、丸数字つきの選択肢、2つ選ぶ表の行に入れる', () => {
  const circ = ['①', '②', '③', '④', '⑤', '⑥'];
  const choice = n => Array.from({ length: n }, (_, j) => [`${circ[j]} 選択肢の本文${j + 1}`, null, null, null, 0]);
  const items = [
    [5000, '論理的', null, 8],
    [5001, '問１（ア）ケンゼン', '解答番号１', 2, [[6000001, choice(4), 0]]],
    [5002, '問２ 傍線部Ａについて', '解答番号２', 2, [[6000002, choice(5), 0]]],
    [5010, '問６ 二つ選べ', '解答番号10・11', 7, [[6000010, choice(6).map(c => [c[0]]), 0, ['解答番号10']], [6000011, choice(6).map(c => [c[0]]), 0, ['解答番号11']]]],
  ];
  const e = entries(runShortcut(items, 'OMRK 14' + '-------' + '36'));
  assert.deepEqual(e, { 6000001: '① 選択肢の本文1', 6000002: '④ 選択肢の本文4', 6000010: '③ 選択肢の本文3', 6000011: '⑥ 選択肢の本文6' });
});

test('採点: 順不同（※）の行は、合っている答え1つごとに配点がもらえる', () => {
  const { KEYOCR } = loadGrading();
  const key = [
    { ans: '3', pts: 3, group: 1 }, { ans: '4', pts: 3, group: 1, free: true },
    { ans: '2', pts: 4, group: 2 }, { ans: '6', pts: 4, group: 2, free: true },
    { ans: '1', pts: 5, group: 2 },
  ];
  const r = KEYOCR.gradeKey(key, ['4', '3', '3', '6', '1']); // 逆の順でも両方正解、片方だけなら片方の点
  assert.equal(r.total, 3 + 3 + 4 + 5);
  assert.equal(r.max, 19);
  assert.deepEqual([...r.rows.map(x => x.ok)], [true, true, false, true, true]);
  // 同じ答えを2回塗っても1回分
  assert.equal(KEYOCR.gradeKey(key, ['3', '3', null, null, null]).total, 3);
});

test('国語: 選択肢の文が長くURLが長すぎるときは、ページの選択肢を直接選ぶ', () => {
  const long = j => `${'①②③④⑤⑥'[j]} ` + 'とても長い選択肢の本文です。'.repeat(12);
  const opts = n => Array.from({ length: n }, (_, j) => [long(j), null, null, null, 0]);
  const items = [];
  for (let k = 1; k <= 9; k++) items.push([7000 + k, `問${k}`, `解答番号${k}`, 2, [[8000000 + k, opts(5), 0]]]);
  items.push([7010, '問10 二つ選べ', '解答番号10・11', 7, [[8000010, opts(6).map(c => [c[0]]), 0, ['解答番号10']], [8000011, opts(6).map(c => [c[0]]), 0, ['解答番号11']]]]);
  // ページの選択肢（Googleフォームの形をまねた最小限のもの）
  const clicked = [];
  const radio = (v, al) => ({ getAttribute: k => (k === 'data-value' ? v : k === 'aria-label' ? al : k === 'aria-checked' ? 'false' : null), click() { clicked.push(v.slice(0, 1)); } });
  const group = n => ({ querySelectorAll: q => (q === '[role=radio]' ? Array.from({ length: n }, (_, j) => radio(long(j), long(j))) : []) });
  const itemEl = (params, groups) => ({ getAttribute: () => params, querySelector: () => null, querySelectorAll: q => (q === '[role=radiogroup]' ? groups : []) });
  const els = items.map(q => itemEl(JSON.stringify([q[0], q[1], null, q[3], q[4].map(r => [r[0], null])]), q[3] === 7 ? [group(6), group(6)] : [group(5)]));
  const code = built('marksheet-reader/shortcut.js').replace('★ここをClipboardに置き換え★', 'OMRK 13245123435');
  const doc = { querySelectorAll: q => (q === '[data-params]' ? els : []), createElement: () => ({ setAttribute() {}, set textContent(t) { this.t = t; } }), body: { appendChild(d) { doc.banner = d.t; } } };
  let result = 'unset';
  new Function('window', 'document', 'location', 'completion', code)({ FB_PUBLIC_LOAD_DATA_: [null, [null, items]] }, doc, location, r => { result = r; });
  assert.equal(result, '', doc.banner);
  assert.equal(clicked.join(''), '①③②④⑤①②③④③⑤', doc.banner);
  assert.match(doc.banner, /11個の解答欄を選びました/);
});
