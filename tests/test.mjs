// node --test tests/ で動く。ビルドした _site/ のコードが、Googleフォームの形のデータに正しく答えを入れるかを確かめる。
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
