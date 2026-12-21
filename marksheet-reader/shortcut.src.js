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
} else if (omrTooLong(r)) {
  // 長すぎるURLは開けないので、このページの選択肢を直接選ぶ（送信はしない）
  var f = omrFillPage(r), d2 = document.createElement('div');
  d2.textContent = 'マーク入力: ' + f.done + '個の解答欄を選びました。' + (f.bad ? f.bad + '個は選べませんでした。' : '') + (r.miss.length ? '空欄のまま: ' + r.miss.join('、') + '。' : '') + '確かめてから自分で送信してください。（タップで閉じる）';
  d2.setAttribute('style', 'position:fixed;left:0;right:0;top:0;z-index:2147483647;background:' + (f.bad ? '#b15c00' : '#1f7a4d') + ';color:#fff;font:16px/1.5 sans-serif;padding:14px 16px');
  d2.onclick = function () { d2.remove(); };
  document.body.appendChild(d2);
  completion('');
} else {
  completion(r.url);
}
