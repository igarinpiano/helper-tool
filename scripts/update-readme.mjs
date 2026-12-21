// README.md の「入っているもの」と「ファイルの構成」を作り直す。
// ツールの表は tools.json から、ファイルの木は dirlens（-G --json）から作るので、手で書き直す必要はない。
// 使い方: node scripts/update-readme.mjs   （dirlens が PATH にない場合は DIRLENS=パス を付ける）
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const manifest = JSON.parse(read('tools.json'));

// 説明を書く場所がないファイルの説明（先頭のコメントや <title> があるファイルはそちらを使う）
const NOTES = {
  'README.md': 'この説明',
  'LICENSE': 'Apache License 2.0',
  'NOTICE': '著作権の表示',
  'package.json': 'npm run build / npm test',
  'tools.json': '一覧ページに出すツール（名前・説明・元ファイル）',
  'bookmarklet': 'ブックマークレット（javascript: で始まる1行）',
  'marksheet-reader/page.html': '読み取り・採点・型のページのひな形',
  'marksheet-reader/tmpl.js': '型（いろいろなマークシート）の表探し・読み取り・チェックシートの配点',
  'marksheet-reader/omr.js': '読み取りの本体',
  'marksheet-reader/fill_core.js': 'フォームに答えを入れる共通部分',
  'marksheet-reader/bookmarklet.src.js': 'ブックマークレットの外側',
  'marksheet-reader/shortcut.src.js': 'ショートカット用コードの外側',
  'marksheet-reader/grade.html': '前の自動採点ページ（採点のタブへ移る）',
  'marksheet-reader/key.js': '正解表（正解・配点一覧）の読み取りと採点',
  'marksheet-reader/keytpl.js': '正解表の数字のひな形（scripts/key-templates で作る）',
  'scripts/key-templates': '正解表の数字のひな形を作るスクリプト',
  'scripts/key-templates/render.py': '0〜9, a〜d を手元のフォントで描く',
};
const KIND = { page: 'ページ', bookmarklet: 'ブックマークレット' };

function noteFor(rel, type) {
  if (NOTES[rel]) return NOTES[rel];
  const tool = manifest.tools.find(t => t.source === rel || (t.page && t.page.replace(/\/$/, '') === rel));
  if (tool) return tool.name;
  if (type !== 'file') return '';
  const text = read(rel).slice(0, 2000);
  if (/\.(m?js|cjs|ts)$/.test(rel)) {
    const m = text.match(/^\s*(?:\/\/\s*(.+)|\/\*+\s*(.+?)(?:\*\/|\n))/);
    if (m) return (m[1] || m[2]).trim().replace(/[。.]$/, '').split(/[。]/)[0];
  }
  if (/\.html?$/.test(rel)) {
    const m = text.match(/<title>([^<]+)<\/title>/i);
    if (m) return m[1].trim();
  }
  return '';
}

function dirlensJson() {
  const bin = process.env.DIRLENS || 'dirlens';
  return JSON.parse(execFileSync(bin, ['-G', '--json', '--no-config', '--no-cache', '.'], { cwd: root, encoding: 'utf8' }));
}

function renderTree(node) {
  const lines = [];
  const rows = [];
  const walk = (n, prefix) => {
    const kids = [...(n.children || [])].sort((a, b) =>
      (a.type === 'directory') === (b.type === 'directory') ? a.name.localeCompare(b.name, 'en') : a.type === 'directory' ? -1 : 1);
    kids.forEach((c, i) => {
      const last = i === kids.length - 1;
      const label = prefix + (last ? '└── ' : '├── ') + c.name + (c.type === 'directory' ? '/' : '');
      rows.push([label, noteFor(c.path, c.type)]);
      if (c.type === 'directory') walk(c, prefix + (last ? '    ' : '│   '));
    });
  };
  walk(node, '');
  const width = Math.max(...rows.map(([l]) => [...l].length)) + 2;
  for (const [l, n] of rows) lines.push(n ? l + ' '.repeat(width - [...l].length) + n : l);
  return ['```text', node.name + '/', ...lines, '```'].join('\n');
}

function renderTools() {
  const cell = s => String(s).replace(/\|/g, '\\|');
  const rows = manifest.tools.map(t => {
    const link = t.kind === 'page' ? t.page : t.source;
    let kind = KIND[t.kind] || t.kind;
    if (t.kind === 'page') kind += (t.shortcut ? '＋ショートカット' : '') + '＋ブックマークレット';
    return `| [${cell(t.name)}](${link}) | ${kind} | ${cell(t.description)} |`;
  });
  return ['| ツール | 種類 | 内容 |', '| --- | --- | --- |', ...rows].join('\n');
}

function replaceBlock(text, name, body) {
  const re = new RegExp(`(<!-- ${name}:start[^>]*-->\\n)[\\s\\S]*?(<!-- ${name}:end -->)`);
  if (!re.test(text)) throw new Error(`README.md に <!-- ${name}:start --> と <!-- ${name}:end --> がありません`);
  return text.replace(re, (_, a, b) => a + body + '\n' + b);
}

const readmePath = path.join(root, 'README.md');
const before = fs.readFileSync(readmePath, 'utf8');
let after = replaceBlock(before, 'tools', renderTools());
after = replaceBlock(after, 'tree', renderTree(dirlensJson()));
if (after !== before) { fs.writeFileSync(readmePath, after); console.log('README.md を更新しました'); }
else console.log('README.md は最新です');
