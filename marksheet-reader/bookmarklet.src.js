(function(){
__CORE__
var s=prompt('読み取りページでコピーした結果を貼り付けてください');if(!s)return;
var r=omrFill(s);if(r.err){alert(r.err);return;}
var msg=r.n+'個の解答欄に入れます。';if(r.miss.length)msg+='\n空欄のまま: '+r.miss.join('、');if(r.skip)msg+='\n読み取り結果にない問題: '+r.skip+'個';
msg+='\n\n送信はしません。開いたフォームで確かめてから送信してください。';
if(confirm(msg))location.href=r.url;
})();
