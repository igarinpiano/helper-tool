// サイトを _site/ に作る。ページに入るコードとコピー用ファイルは、どちらもここで同じ元ファイルから作るので、ずれません。
// 使い方: node scripts/build.mjs [出力先]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.resolve(process.argv[2] || path.join(root, '_site'));
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const write = (p, s) => { const f = path.join(out, p); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, s); };
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// <script> の中に埋めるときに </script> で切れないようにする
const jsJson = v => JSON.stringify(v).replace(/</g, '\\u003c');

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
const manifest = JSON.parse(read('tools.json'));

// マークシート読み取り
function buildMarksheet(shortcutUrl) {
  const dir = 'marksheet-reader';
  const omr = read(`${dir}/omr.js`);
  const core = read(`${dir}/fill_core.js`).trim();
  const bmCode = read(`${dir}/bookmarklet.src.js`).replace('__CORE__', () => core).trim();
  const scCode = read(`${dir}/shortcut.src.js`).replace('__CORE__', () => core).trim();
  const bm = 'javascript:' + encodeURIComponent(bmCode);
  let html = read(`${dir}/page.html`);
  for (const k of ['__OMR__', '__BM__', '__SC__', '__SHORTCUT_URL__']) if (!html.includes(k)) throw new Error(`page.html に ${k} がありません`);
  html = html.replace('__OMR__', () => omr).replace('__BM__', () => jsJson(bm)).replace('__SC__', () => jsJson(scCode))
    .replace('__SHORTCUT_URL__', () => esc(shortcutUrl || '#'));
  write(`${dir}/index.html`, html);
  // 自動採点のページ（正解表の読み取り + ラーンズの解答用紙）
  let grade = read(`${dir}/grade.html`);
  for (const k of ['__OMR__', '__KEYTPL__', '__KEY__']) if (!grade.includes(k)) throw new Error(`grade.html に ${k} がありません`);
  grade = grade.replace('__OMR__', () => omr).replace('__KEYTPL__', () => read(`${dir}/keytpl.js`)).replace('__KEY__', () => read(`${dir}/key.js`));
  write(`${dir}/grade.html`, grade);
  write(`${dir}/bookmarklet.txt`, bm + '\n');
  write(`${dir}/bookmarklet.js`, bmCode + '\n');
  write(`${dir}/shortcut.js`, scCode + '\n');
  return { bm, scCode };
}

const cards = [];
const bmData = {};
for (const t of manifest.tools) {
  if (t.kind === 'page' && t.id === 'marksheet-reader') {
    const { bm } = buildMarksheet(t.shortcut);
    bmData[t.id] = bm;
    cards.push(`<article class="card" id="${esc(t.id)}">
<h2>${esc(t.name)}</h2>
<p>${esc(t.description)}</p>
<div class="row">
<a class="btn pri" href="${esc(t.page)}">ページを開く</a>
${t.grade ? `<a class="btn" href="${esc(t.grade)}">自動採点</a>` : ''}
${t.shortcut ? `<a class="btn" href="${esc(t.shortcut)}">ショートカットを追加</a>` : ''}
<button type="button" data-copy="${esc(t.id)}">ブックマークレットをコピー</button>
<span class="msg" aria-live="polite"></span>
</div>
</article>`);
  } else if (t.kind === 'bookmarklet') {
    const code = read(t.source).trim();
    if (!code.startsWith('javascript:')) throw new Error(`${t.source} は javascript: で始まっていません`);
    bmData[t.id] = code;
    write(t.source, code + '\n');
    cards.push(`<article class="card" id="${esc(t.id)}">
<h2>${esc(t.name)}</h2>
<p>${esc(t.description)}</p>
<div class="row">
<button type="button" class="pri" data-copy="${esc(t.id)}">コードをコピー</button>
<a class="btn drag" href="${esc(code)}" title="パソコンでは、ブックマークバーへドラッグして追加できます">${esc(t.name)}</a>
<a class="btn" href="${esc(t.source)}">コードを見る</a>
<span class="msg" aria-live="polite"></span>
</div>
</article>`);
  } else {
    throw new Error(`tools.json の ${t.id}: kind "${t.kind}" はまだ作れません`);
  }
}

const index = `<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(manifest.title)}</title>
<meta name="description" content="${esc(manifest.lead)}">
<style>
:root{color-scheme:light dark;--bg:light-dark(#e7e4df,#171513);--ink:light-dark(#111,#eeeae4);--mute:light-dark(#5d5853,#a59f97);--panel:light-dark(#fff,#211e1b);--line:light-dark(#d3cec7,#38332e);--acc:#c8371e}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.6 system-ui,"Noto Sans JP",sans-serif}
main{max-width:860px;margin:0 auto;padding:24px 16px 60px}
h1{font-size:clamp(30px,6vw,42px);line-height:1.1;margin:8px 0}
.lead{color:var(--mute);max-width:60ch}
.list{display:grid;gap:14px;margin-top:22px}
.card{background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:16px}
.card h2{margin:0 0 6px;font-size:20px}
.card p{margin:0 0 12px}
.row{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
button,.btn{font:inherit;font-size:15px;min-height:44px;padding:8px 14px;border-radius:8px;border:1px solid var(--ink);background:var(--panel);color:var(--ink);cursor:pointer;text-decoration:none;display:inline-flex;align-items:center}
.pri{background:var(--acc);border-color:var(--acc);color:#fff;font-weight:700}
.drag{border-style:dashed}
button:focus-visible,.btn:focus-visible{outline:3px solid var(--acc);outline-offset:2px}
.msg{font-size:14px;color:var(--mute)}
details{margin-top:28px;background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:12px 16px}
summary{cursor:pointer;font-weight:700}
footer{margin-top:28px;font-size:14px;color:var(--mute)}
a{color:var(--acc)}
.btn{color:var(--ink)}.btn.pri{color:#fff}
</style>
</head>
<body>
<main>
<h1>${esc(manifest.title)}</h1>
<p class="lead">${esc(manifest.lead)}</p>
<div class="list">
${cards.join('\n')}
</div>
<details>
<summary>ブックマークレットの入れ方</summary>
<ol>
<li>「コードをコピー」を押します。</li>
<li>どのページでもよいのでブックマークに追加し、名前をつけます。</li>
<li>そのブックマークを編集して、URL（アドレス）の欄を全部消し、コピーしたコードを貼り付けて保存します。</li>
<li>使いたいページを開いて、そのブックマークを押します。</li>
</ol>
<p>パソコンでは、点線のボタンをブックマークバーへドラッグしても追加できます。LINEなどアプリの中のブラウザでは動きません。</p>
</details>
<footer>ソースコード: <a href="https://github.com/igarinpiano/helper-tool">igarinpiano/helper-tool</a>（Apache License 2.0）</footer>
</main>
<script>
const CODES = ${jsJson(bmData)};
async function copyText(t) {
  try { await navigator.clipboard.writeText(t); return true; } catch (e) {}
  const a = document.createElement('textarea'); a.value = t; a.setAttribute('readonly', ''); a.style.position = 'fixed'; a.style.opacity = '0';
  document.body.appendChild(a); a.select(); let ok = false; try { ok = document.execCommand('copy'); } catch (e) {} a.remove(); return ok;
}
document.addEventListener('click', async e => {
  const b = e.target.closest('button[data-copy]'); if (!b) return;
  const msg = b.parentElement.querySelector('.msg');
  const ok = await copyText(CODES[b.dataset.copy]);
  msg.textContent = ok ? 'コピーしました' : 'コピーできませんでした。「コードを見る」から選んでコピーしてください';
  setTimeout(() => { msg.textContent = ''; }, 4000);
});
document.querySelectorAll('a.drag').forEach(a => a.addEventListener('click', e => { e.preventDefault(); a.parentElement.querySelector('.msg').textContent = 'このボタンはブックマークバーへドラッグして使います'; }));
</script>
</body>
</html>
`;
write('index.html', index);
write('.nojekyll', '');
console.log('built', out, Object.keys(bmData).join(', '));
