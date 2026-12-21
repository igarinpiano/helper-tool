(function(){
__CORE__
var s=prompt('読み取りページでコピーした結果を貼り付けてください');if(!s)return;
var r=omrFill(s);if(r.err){alert(r.err);return;}
var msg=r.n+'個の解答欄に入れます。';if(r.miss.length)msg+='\n空欄のまま: '+r.miss.join('、');if(r.skip)msg+='\n読み取り結果にない問題: '+r.skip+'個';
msg+='\n\n送信はしません。開いたフォームで確かめてから送信してください。';
if(!confirm(msg))return;
if(omrTooLong(r)){var f=omrFillPage(r);alert(f.done+'個の解答欄を選びました。'+(f.bad?f.bad+'個は選べませんでした。':'')+'確かめてから自分で送信してください。');return;}
location.href=r.url;
})();
