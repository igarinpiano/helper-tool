function omrFill(s){
var K='アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホ';
if(!/docs\.google\.com$/.test(location.hostname)||location.pathname.indexOf('/forms/')<0)return{err:'Googleフォームのページで使ってください。'};
function nz(t){t=String(t||'');try{t=t.normalize('NFKC');}catch(e){t=t.replace(/[０-９]/g,function(c){return String.fromCharCode(c.charCodeAt(0)-65248);});}return t;}
var fields=[],seen={};
function add(id,t,o,d){id=String(id);if(seen[id]){if(o&&o.length&&!seen[id].o.length)seen[id].o=o;return;}var f={id:id,t:String(t||''),o:o||[],d:String(d||'')};seen[id]=f;fields.push(f);}
function opts(r){var o=[];try{(r[1]||[]).forEach(function(x){if(x&&x[0]!=null)o.push(String(x[0]));});}catch(e){}return o;}
function fromData(D){try{D[1][1].forEach(function(q){if(!q||!q[4]||!q[4][0])return;if(q[3]===7){q[4].forEach(function(r,ri){if(r&&r[0]!=null){add(r[0],(r[3]&&r[3][0])||q[1],opts(r));seen[String(r[0])].row=ri;}});return;}add(q[4][0][0],q[1],opts(q[4][0]),q[2]);});}catch(e){}}
try{fromData(window.FB_PUBLIC_LOAD_DATA_);}catch(e){}
if(!fields.length){[].forEach.call(document.querySelectorAll('script'),function(sc){var t=sc.textContent||'';var i=t.indexOf('FB_PUBLIC_LOAD_DATA_');if(i<0)return;var a=t.indexOf('=',i),b=t.lastIndexOf(';');try{fromData(JSON.parse(t.slice(a+1,b>a?b:undefined)));}catch(e){}});}
var cur={};
[].forEach.call(document.querySelectorAll('[data-params]'),function(el){var p=el.getAttribute('data-params')||'';var m=p.match(/\[\d+,"((?:[^"\\]|\\.)*)",[\s\S]*?\[\[(\d+),/);if(!m)return;
var o=[];[].forEach.call(el.querySelectorAll('[role=radio][data-value]'),function(r){o.push(r.getAttribute('data-value'));});
try{add(m[2],JSON.parse('"'+m[1]+'"'),o);}catch(e){add(m[2],m[1],o);}
var i=el.querySelector('input[type=text],input:not([type]),textarea');if(i&&i.value)cur[m[2]]=i.value;});
if(!fields.length)return{err:'このフォームの設問が読めませんでした。ページを読み込み直してからもう一度試してください。'};
var ps=[],picks=[],n=0,miss=[],skip=0,src=String(s||'');
function lead(x){var m=nz(x).trim().match(/^(\d{1,2})(?=[\s.．、)）:：]|$)/);return m?m[1]:null;}
function put(f,v){if(f.o.length){var hit=null;f.o.forEach(function(x){if(hit===null&&nz(x).trim()===v)hit=x;});if(hit===null)f.o.forEach(function(x){if(hit===null&&lead(x)===v)hit=x;});if(hit===null)return false;v=hit;}ps.push('entry.'+f.id+'='+encodeURIComponent(v));picks.push({id:f.id,v:v,row:f.row||0});n++;return true;}
function kn(f){var m=nz(f.t).match(/解答番号\s*(\d+)/)||nz(f.d).match(/解答番号\s*(\d+)/);return m?+m[1]:0;}
var km=src.match(/OMRK\s*([0-9\-]+)/i),kTitles=fields.filter(kn).length;
if(km){
var a=km[1];
if(!kTitles)return{err:'このフォームには「解答番号」の付いた設問がありません。国語以外のフォームでは、その科目の読み取り結果をコピーしてください。'};
fields.forEach(function(f){var k=kn(f);
if(k){var v=a.charAt(k-1);if(v&&v!=='-'){if(!put(f,v))miss.push('解答番号'+k+'（'+v+'は選択肢にない）');}else if(k<=a.length)miss.push('解答番号'+k);else skip++;return;}
if(cur[f.id])ps.push('entry.'+f.id+'='+encodeURIComponent(cur[f.id]));});
}else{
var ans={};(src.match(/[1-9]\s*=\s*[0-9a-f\-]+/gi)||[]).forEach(function(x){var m=x.match(/([1-9])\s*=\s*(.+)/);ans[m[1]]=m[2].toLowerCase();});
if(!Object.keys(ans).length)return{err:'クリップボードの中身が読み取り結果の形ではありません。読み取りページで「結果をコピー」を押してから試してください。'};
fields.forEach(function(f){var t=nz(f.t);
var m=t.match(/第\s*(\d)\s*問[\s\S]*?([ァ-ヶ]+)\s*$/);
if(m&&ans[m[1]]!==undefined){var v='',ok=true;m[2].split('').forEach(function(ch){var k=K.indexOf(ch),c=k<0?'':(ans[m[1]][k]||'-');if(!c||c==='-')ok=false;else v+=c;});
if(!ok||!put(f,v))miss.push('第'+m[1]+'問 '+m[2]);return;}
if(m)skip++;
if(cur[f.id])ps.push('entry.'+f.id+'='+encodeURIComponent(cur[f.id]));});
if(!n&&kTitles)return{err:'これは国語のフォームです。読み取りページで国語に切り替えて読み取り、結果をコピーしてから試してください。'};
}
if(!n)return{err:'入力できる設問がありませんでした。フォームとマークシートの問題番号が合っているか確かめてください。'};
return{n:n,miss:miss,skip:skip,picks:picks,url:location.origin+location.pathname.replace(/\/(formResponse|viewform)?$/,'')+'/viewform?usp=pp_url&'+ps.join('&')};
}
// 選択肢の文が長いフォームでは、答えを入れたURLが長すぎてGoogleに断られる（400）。そのときは、開いているページの選択肢を直接押す
function omrTooLong(r){return r.url.length>6000;}
function omrFillPage(r){var done=0,bad=[];
r.picks.forEach(function(p){var el=null;[].forEach.call(document.querySelectorAll('[data-params]'),function(e){if(!el&&(e.getAttribute('data-params')||'').indexOf('['+p.id+',')>=0)el=e;});
if(!el){bad.push(p.id);return;}
var gs=el.querySelectorAll('[role=radiogroup]'),g=gs.length>1?gs[p.row]:(gs[0]||el);if(!g){bad.push(p.id);return;}
var hit=null;[].forEach.call(g.querySelectorAll('[role=radio]'),function(x){if(hit)return;var dv=x.getAttribute('data-value'),al=x.getAttribute('aria-label')||'';if(dv===p.v||(dv==null&&al.indexOf(p.v)===0))hit=x;});
if(!hit){bad.push(p.id);return;}
if(hit.getAttribute('aria-checked')!=='true')hit.click();done++;});
return{done:done,bad:bad.length};}
