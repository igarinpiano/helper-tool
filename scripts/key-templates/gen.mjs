// 正解表の数字を読むためのひな形（marksheet-reader/keytpl.js）を作る。
// 使い方: python3 scripts/key-templates/render.py /tmp/glyphs.bin && node scripts/key-templates/gen.mjs /tmp/glyphs.bin
// render.py が手元のフォントで 0〜9, a〜d を描き、ここで key.js と同じ方法で正規化して保存します。
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const ctx = {};
vm.createContext(ctx);
for (const f of ['omr.js', 'key.js']) vm.runInContext(fs.readFileSync(path.join(root, 'marksheet-reader', f), 'utf8'), ctx);
const K = ctx.KEYOCR;
const buf = fs.readFileSync(process.argv[2]);
const tpl = [];
for (let p = 0; p < buf.length;) {
  const sym = String.fromCharCode(buf[p]), w = buf.readUInt32LE(p + 1), h = buf.readUInt32LE(p + 5);
  p += 9; const g = buf.subarray(p, p + w * h); p += w * h;
  let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (g[y * w + x] < 128) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const ng = K.normGlyph(g, w, h, x0, y0, x1, y1);
  tpl.push([sym, +ng.ar.toFixed(3), Array.from(ng.v, v => Math.round(v * 15).toString(16)).join('')]);
}
const src = '// scripts/key-templates で作ったファイルです。手で直さないでください。\n// 正解表の数字（0〜9, a〜d）のひな形: いくつかのゴシック体・サンセリフ体・明朝体から作った 20x28 の濃さ。\n(function(root){var T={nw:20,nh:28,tpl:' + JSON.stringify(tpl) + '};if(typeof module!=="undefined")module.exports=T;else root.KEY_TPL=T;})(this);\n';
fs.writeFileSync(path.join(root, 'marksheet-reader/keytpl.js'), src);
console.log(tpl.length, 'templates', src.length, 'bytes');
