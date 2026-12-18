var s = String.raw`★ここをClipboardに置き換え★`;
__CORE__
var r = s.indexOf('★') >= 0 ? { err: 'ショートカットのコードの1行目の★から★までを、変数「Clipboard」に置き換えてください。' } : omrFill(s);
if (r.err) {
  var d = document.createElement('div');
  d.textContent = 'マーク入力: ' + r.err;
  d.setAttribute('style', 'position:fixed;left:0;right:0;top:0;z-index:2147483647;background:#c8371e;color:#fff;font:16px/1.5 sans-serif;padding:14px 16px');
  d.onclick = function () { d.remove(); };
  document.body.appendChild(d);
  completion('');
} else {
  completion(r.url);
}
