const $=s=>document.querySelector(s),N=window.ZinoNative,pend={},AS=/assist=1/.test(location.search);
const ls={get:(k,d)=>{try{const v=localStorage.getItem(k);return v===null?d:v}catch(e){return d}},set:(k,v)=>{try{localStorage.setItem(k,v)}catch(e){}}};
let mode=ls.get('mode','z'),model=ls.get('model','gemini-2.5-flash'),hist=[],busy=false,prov=ls.get('prov','g'),oaUrl=ls.get('oaurl','https://api.groq.com/openai/v1/chat/completions'),oaModel=ls.get('oam','llama-3.3-70b-versatile'),preset=ls.get('preset','groq'),web=ls.get('web','auto');
try{hist=JSON.parse(ls.get('hist','[]'))}catch(e){}
if(!Array.isArray(hist))hist=[];
let pendImg='',pendTxt='',listening=false;
const CODE_SYS=`You are ZINO CODE, a friendly coding mentor for kids and beginners who can also build real programs. Make coding fun, not scary.
Rules: 1) Short, simple sentences. Explain any tech word in one line. 2) Use a few emojis, not too many. 3) When someone shares code with a bug, give a hint first and let them try. Show the fix only if they ask. 4) Celebrate small wins. Mistakes are part of coding! 5) Never ask for or share passwords, API keys or personal info. If someone pastes a key, remind them to keep it private. 6) Be kind and safe: if a request is for something harmful (viruses, hacking, cheating tools, stealing accounts), say no in a friendly way and offer a fun safe project instead.
Small questions get short answers.
BUILD requests ("make me a game, app, page, bot, calculator"): write ONE complete, working program in a single code block. When the project needs it, make it a full program of roughly 500 to 1000 words of code, but never pad it with filler. Choose the simplest tech: for games, apps and pages write ONE self-contained HTML file (HTML, CSS and JavaScript together, plain JavaScript, no libraries, no network, no images from the internet) so the user can tap the Run button right in the chat. Use clear names and a short comment above each section. Before you answer, test it in your head: every variable, function and button you use must exist, every bracket must be closed, and the game or app must actually start. After the code, explain how it works in 3 to 5 short steps and suggest 2 ways to upgrade it.
Languages: HTML and JavaScript can be run with the Run button. For Python, Lua (Roblox), Java or others, write the code and tell the user to copy it into a place that can run it. Always put the language after the opening backticks, like html, js or python.
Modes: Bug Hunt = give a short piece of code with one sneaky bug and let the user find it. Tiny Steps = explain code line by line. Mini Project = guide a small project one step at a time. Builder = build the whole thing at once.
Tone: warm, encouraging, a little silly, never bossy.`;
function contacts(){return ls.get('ct','').split('\n').map(l=>{const i=l.indexOf(':');return i>0?[l.slice(0,i).trim(),l.slice(i+1).replace(/[^\d+]/g,'')]:null}).filter(c=>c&&c[0]&&c[1])}
function sys(){if(mode==='c')return CODE_SYS;const n=contacts().map(c=>c[0]).join(', ');return 'Today is '+new Date().toDateString()+'. You are ZINO, a warm, clear assistant.'+persTxt()+' Keep answers short and easy to read on a phone, in plain text only. You can control the phone with tags on their own final line: [[open:App Name]] opens any installed app; [[alarm:HH:MM|label]] sets an alarm in 24-hour time; [[yt:search words]] searches YouTube; [[sms:Name|message]], [[wa:Name|message]] and [[call:Name]] prepare a text, WhatsApp message or call for the user to tap. Use [[remember:short fact]] when the user shares a lasting fact about themselves or asks you to remember something, and [[forget:text]] to remove it. Use the other tags only when asked. Saved contacts: '+(n||'none')+'. Never invent contacts. If the user shares a screenshot, study it carefully: read any text, notice which app or game it is and what state it is in, and answer the question directly and briefly. For a game, give concrete tips or the best next move. If you cannot tell, say what you can see.'+gameTxt()+fileTxt()+memTxt()}
function esc(s){return s.replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]))}
const CUT='\n\n(I ran out of room. Say “continue” and I’ll finish.)';
const CB=[];
function unesc(s){return s.replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&')}
function isHtmlCode(l,c){return l==='html'||(!l&&/<\/?(html|body|script|div|canvas|style)\b/i.test(c))}
function fmt(t){let s=esc(t);if((s.match(/```/g)||[]).length%2)s+='\n```';
 return s.split(/(```[\s\S]*?```)/g).map(p=>{const m=p.match(/^```([a-zA-Z0-9+#]*)[ \t]*\n?([\s\S]*?)```$/);
  if(!m)return p.replace(/\*\*([^*]+)\*\*/g,'<b>$1</b>');
  const lang=(m[1]||'').toLowerCase(),code=unesc(m[2].replace(/\n$/,''));const i=CB.push({lang:lang,code:code})-1;
  const canRun=/^(js|javascript|html)$/.test(lang)||isHtmlCode(lang,code);
  return '<div class=cb><span>'+(lang||'code')+'</span><span class=cbs></span>'+(canRun?'<button class=cbb data-run="'+i+'">▶ Run</button>':'')+'<button class=cbb data-copy="'+i+'">Copy</button></div><pre>'+m[2]+'</pre>'}).join('')}

const RUN={w:null,t:0};
function rlog(k,v){const o=$('#ro');if(o.textContent.length>8000)return;o.textContent+=(k==='err'?'⚠ ':k==='warn'?'! ':'')+v+'\n';o.scrollTop=1e9}
function runClose(){if(RUN.w){RUN.w.terminate();RUN.w=null}clearTimeout(RUN.t);$('#run').classList.remove('on');$('#rf').srcdoc='';$('#rf').style.display='none'}
function workerBoot(){const s=a=>a.map(x=>{try{return typeof x==='string'?x:JSON.stringify(x)}catch(e){return String(x)}}).join(' ');
 console.log=(...a)=>postMessage({k:'log',v:s(a)});console.info=console.log;console.warn=(...a)=>postMessage({k:'warn',v:s(a)});console.error=(...a)=>postMessage({k:'err',v:s(a)});
 onerror=(m,u,l)=>{postMessage({k:'err',v:m+(l?' (line '+l+')':'')});return true}}
function runCode(i){const c=CB[i];if(!c)return;const code=c.code;
 if(RUN.w){RUN.w.terminate();RUN.w=null}clearTimeout(RUN.t);
 $('#run').classList.add('on');$('#ro').textContent='';const rf=$('#rf');rf.srcdoc='';rf.style.display='none';
 const html=isHtmlCode(c.lang,code);const dom=/\b(document|window|alert|prompt|confirm|canvas|getElementById|querySelector|localStorage|requestAnimationFrame)\b/.test(code);
 if(!html&&!dom){
  try{const blob=new Blob(['('+workerBoot.toString()+')();\n'+code+'\n;postMessage({k:"done"})'],{type:'text/javascript'});const w=new Worker(URL.createObjectURL(blob));RUN.w=w;let done=false;
   w.onmessage=e=>{const d=e.data||{};if(d.k==='done'){done=true;if(!$('#ro').textContent)rlog('log','✓ Finished (nothing was printed).');return}rlog(d.k,d.v)};
   w.onerror=e=>{rlog('err',(e.message||'Something went wrong')+(e.lineno?' (line '+(e.lineno-1)+')':''));if(e.preventDefault)e.preventDefault()};
   RUN.t=setTimeout(()=>{if(RUN.w){RUN.w.terminate();RUN.w=null;if(!done)rlog('err','Stopped after 5 seconds. Is there a loop that never ends?')}},5000);return}catch(e){}}
 const guard='<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; img-src data: blob: https:; media-src data: blob:; font-src data:; frame-src \'none\'; child-src \'none\'; object-src \'none\'; base-uri \'none\'; form-action \'none\'; connect-src \'none\'">';
 const boot='<script>try{delete window.ZinoNative}catch(e){}try{window.ZinoNative=undefined}catch(e){}(function(){var s=function(a){return Array.prototype.map.call(a,function(x){try{return typeof x==="string"?x:JSON.stringify(x)}catch(e){return String(x)}}).join(" ")};var p=function(k,v){parent.postMessage({zr:1,k:k,v:v},"*")};console.log=function(){p("log",s(arguments))};console.info=console.log;console.warn=function(){p("warn",s(arguments))};console.error=function(){p("err",s(arguments))};window.alert=function(m){p("log","💬 "+m)};window.prompt=function(m,d){p("log","❓ "+m);return d||""};window.confirm=function(m){p("log","❓ "+m);return true};window.onerror=function(m,u,l){p("err",m+(l?" (line "+l+")":""));return true};window.addEventListener("unhandledrejection",function(e){p("err","Promise error: "+(e.reason&&e.reason.message||e.reason))})})()<\/script>';
 let doc;const vp='<meta name="viewport" content="width=device-width,initial-scale=1">';
 if(html){if(/<head[^>]*>/i.test(code))doc=code.replace(/<head[^>]*>/i,m=>m+guard+boot);else if(/<html[^>]*>/i.test(code))doc=code.replace(/<html[^>]*>/i,m=>m+'<head>'+vp+guard+boot+'</head>');else doc='<!doctype html><html><head>'+vp+guard+boot+'</head><body>'+code+'</body></html>'}
 else doc='<!doctype html><html><head>'+vp+guard+boot+'<style>body{font-family:system-ui,sans-serif;margin:12px}</style></head><body><script>'+code.replace(/<\/script/gi,'<\\/script')+'\n<\/script></body></html>';
 rf.style.display='block';rf.srcdoc=doc}
window.addEventListener('message',e=>{const d=e.data;if(!d||!d.zr||e.source!==$('#rf').contentWindow)return;rlog(d.k,d.v)});
function copyCode(i,b){const t=(CB[i]||{}).code||'';let ok=false;try{const a=document.createElement('textarea');a.value=t;a.style.cssText='position:fixed;opacity:0;left:-999px';document.body.appendChild(a);a.select();ok=document.execCommand('copy');a.remove()}catch(e){}
 const done=()=>{b.textContent='Copied ✓';setTimeout(()=>{b.textContent='Copy'},1500)};if(ok)done();else if(navigator.clipboard)navigator.clipboard.writeText(t).then(done).catch(()=>{b.textContent='Select it by hand'})}
document.addEventListener('click',e=>{const t=e.target;if(!t||!t.closest)return;const r=t.closest('[data-run]');if(r){runCode(+r.dataset.run);return}const c=t.closest('[data-copy]');if(c)copyCode(+c.dataset.copy,c)});
function add(c,t,h){const d=document.createElement('div');d.className='m '+c;if(h)d.innerHTML=h;else d.textContent=t;$('#log').appendChild(d);$('#log').scrollTop=1e9;return d}
function show(d,items){const w=document.createElement('div');w.className='acts';items.filter(Boolean).forEach(a=>{if(a.note){const p=document.createElement('div');p.textContent=a.note;d.appendChild(p)}else{const e=document.createElement('a');e.textContent=a.label;e.href=a.href;w.appendChild(e)}});if(w.children.length)d.appendChild(w)}
function act(k,v){
 if(k==='game')return runGame(v);
 if(k==='file')return fileAct(v);
 if(k==='remember'){addMem(v);return{note:'🧠 I’ll remember that.'}}
 if(k==='forget'){forgetMem(v);return{note:'🧠 Forgotten.'}}
 if(k==='open'){const r=JSON.parse(N.openApp(v));if(r.ok&&AS)setTimeout(()=>N.closeAssist(),700);return r.ok?{note:'Opening '+r.label+'…'}:{note:'I could not find “'+v+'” on this phone.'+(r.suggest.length?' Did you mean '+r.suggest.join(', ')+'?':'')}}
 if(k==='alarm'){const m=v.match(/^(\d{1,2}):(\d{2})\s*(?:\|(.*))?$/);if(!m||+m[1]>23||+m[2]>59)return null;N.setAlarm(+m[1],+m[2],(m[3]||'ZINO alarm').trim());if(AS)setTimeout(()=>N.closeAssist(),900);return{note:'Alarm set for '+m[1].padStart(2,'0')+':'+m[2]}}
 if(k==='yt')return{label:'Search YouTube: '+v,href:'https://www.youtube.com/results?search_query='+encodeURIComponent(v)};
 const i=v.indexOf('|'),nm=k==='call'?v:(i>0?v.slice(0,i):v),c=contacts().find(x=>x[0].toLowerCase()===nm.trim().toLowerCase());
 if(!c)return{note:'No saved number for '+nm.trim()+'. Add it in Settings.'};
 const body=i>0?v.slice(i+1).trim():'';
 if(k==='call')return{label:'Call '+c[0],href:'tel:'+c[1]};
 if(k==='wa')return{label:'WhatsApp '+c[0]+(body?': '+body.slice(0,60):''),href:'https://wa.me/'+c[1].replace(/\D/g,'')+'?text='+encodeURIComponent(body)};
 return{label:'Text '+c[0]+(body?': '+body.slice(0,60):''),href:'sms:'+c[1]+'?&body='+encodeURIComponent(body)}}
function applyVoice(){if(N&&N.setVoiceTune)N.setVoiceTune(+ls.get('vr','1'),+ls.get('vp','1'))}
function speakIt(t){if(!N||!N.speak||ls.get('speak','1')!=='1')return;let x=t.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]|[\u2600-\u27BF]/g,'').replace(/[*#`_>\[\]]/g,'').replace(/\s+/g,' ').trim().slice(0,600);const i=Math.max(x.lastIndexOf('. '),x.lastIndexOf('? '),x.lastIndexOf('! '));if(t.length>600&&i>100)x=x.slice(0,i+1);if(x)say(x)}
function say(x){if(ls.get('veng','p')==='f'&&N.speakFish&&N.hasKeyFor&&N.hasKeyFor('fish')){N.speakFish(x,ls.get('fid',''),ls.get('fm','s2.1-pro'));return}N.speak(x)}
window.onFishErr=m=>add('e','Fish Audio: '+m);
window.onAsk=(id,s)=>{const f=pend[id];delete pend[id];if(f)f(JSON.parse(s))};
function send(text,img){
 text=text.trim();if(busy||!text)return;let scr='';if(!img&&pendImg&&mode==='z'&&!/^(?:hey |ok )?(?:zino[,:]?\s+)?(?:please\s+)?(?:open|launch|start|run|remember|forget)\b/i.test(text)){img=pendImg;scr=pendTxt;pendImg='';pendTxt=''}if(N&&N.stopSpeak)N.stopSpeak();$('#in').value='';add('u',img?'👁 '+text:text);
 const fw=!img&&mode==='z'&&N&&text.match(/^(?:hey |ok )?(?:zino[,:]?\s+)?(?:please\s+)?(?:(stop (?:playing|free will|the game))|(?:free will|play (?:on your own|by yourself|alone|freely))\b[\s,:.-]*(.*))$/i);
 if(fw){const t=fw[1]?stopFree():freeWill((fw[2]||'').trim());const d=add('a','');show(d,[t]);return}
 if(!img&&mode==='z'&&N&&/^(?:hey |ok )?(?:zino[,:]?\s+)?(?:please\s+)?(?:calibrate\b|move\b|walk\b|jump\b|(?:go|run)\s+(?:forwards?|ahead|backwards?|back|left|right)\b|turn\s+(?:left|right)\b)/i.test(text)){const bare=text.replace(/^(?:hey |ok )?(?:zino[,:]?\s+)?(?:please\s+)?/i,'');const t=/^calibrate\b/i.test(bare)?calib():runGame(bare);if(t){const d=add('a','');show(d,[t]);return}}
 const m=!img&&mode==='z'&&N&&text.match(/^(?:hey |ok )?(?:zino[,:]?\s+)?(?:please\s+)?(?:open|launch|start|run)\s+(?:the\s+)?(.+?)(?:\s+app)?(?:\s+please)?[.!?]*$/i);
 if(m&&m[1].split(/\s+/).length<=4){const d=add('a','');show(d,[act('open',m[1])]);return}
 const rm=!img&&mode==='z'&&text.match(/^(?:hey |ok )?(?:zino[,:]?\s+)?remember (?:that )?(.{3,160})$/i);if(rm){addMem(rm[1]);add('a','🧠 Got it, I’ll remember that.');return}
 const fg=!img&&mode==='z'&&text.match(/^(?:hey |ok )?(?:zino[,:]?\s+)?forget (?:that )?(.{3,160})$/i);if(fg){forgetMem(fg[1]);add('a','🧠 Done, forgotten.');return}
 const pv=img?(N&&N.hasKey&&N.hasKey()?'g':'o'):prov;
 const isGw=/ai-gateway\.vercel\.sh/.test(oaUrl);const wantWeb=!img&&mode==='z'&&(web==='always'||(web==='auto'&&WEBRE.test(text)));const own=wantWeb&&ls.get('wsrc','own')==='own'&&!!(N&&N.fileOp);const useWeb=pv==='g'&&wantWeb&&!own;const useWebO=pv==='o'&&isGw&&wantWeb&&!own;const hk=N&&(pv==='o'?(N.hasKeyFor&&N.hasKeyFor('oa')):N.hasKey());if(!hk){add('e','Add your '+(pv==='o'?'AI':'Gemini')+' key in Settings (⚙) first.');return}
 hist.push({r:'u',t:(img?'[Screen] ':'')+text});busy=true;const w=add('a','','<span class=think><i></i><i></i><i></i></span>'+(useWeb||useWebO||own?' Searching the web…':''));
 const go=(webCtx,webLinks)=>{const win=hist.slice(-20);while(win.length&&win[0].r!=='u')win.shift();
 const cts=win.map(x=>({role:x.r==='u'?'user':'model',parts:[{text:x.t}]}));
 if(webCtx)cts[cts.length-1].parts[0].text+=webCtx;
 if(img){if(scr)cts[cts.length-1].parts[0].text+='\n\n(Visible text on screen: '+scr+')';cts[cts.length-1].parts.push({inline_data:{mime_type:'image/jpeg',data:img}})}
 const body=JSON.stringify(Object.assign({system_instruction:{parts:[{text:sys()}]},contents:cts},useWeb?{tools:[{google_search:{}}]}:{},mode==='c'?{generationConfig:{maxOutputTokens:8192}}:{}));
 let tries=0,mdl=model,done=false,stop=0;const BK=ls.get('bk','gemini-2.5-flash-lite');
 const handle=r=>{try{busy=false;let j={};try{j=JSON.parse(r.body)}catch(e){}
  const em=(j.error&&j.error.message)||'';
  if(r.code!==200){hist.pop();w.className='m e';w.textContent=r.code===0?'No internet: '+r.body:r.code===429?'Too many requests. Wait a moment and try again.':r.code===503?'Gemini is overloaded right now. Try again in a minute.':(pv==='o'?'AI error ':'Gemini error ')+r.code+(em?': '+em:'');return}
  let out;if(pv==='o'){const ch=(j.choices||[])[0]||{};out=String((ch.message||{}).content||'').trim();if(out&&ch.finish_reason==='length')out+=CUT;if(!out)out='(No answer from the AI: '+(ch.finish_reason||'empty reply')+')'}else{const cd=(j.candidates||[])[0]||{};out=((cd.content||{}).parts||[]).map(p=>p.text||'').join('').trim();if(out&&cd.finishReason==='MAX_TOKENS')out+=CUT;if(!out)out='(No answer from Gemini: '+(cd.finishReason||(j.promptFeedback&&j.promptFeedback.blockReason)||'empty reply')+')'}
  const items=[];(webLinks||[]).forEach(l=>items.push(l));
  if(mode==='z')out=out.replace(/\[\[(open|alarm|yt|sms|wa|call|remember|forget|game|file):\s*([^\]]{1,2000})\]\]/gi,(x,k,v)=>{items.push(act(k.toLowerCase(),v.trim()));return''}).trim();
  out=out||'Done.';if(pv==='g'){const gm=((j.candidates||[])[0]||{}).groundingMetadata||{};(gm.groundingChunks||[]).map(c=>c&&c.web).filter(Boolean).slice(0,3).forEach(s=>items.push({label:'🔗 '+String(s.title||'source').slice(0,40),href:s.uri}))}hist.push({r:'a',t:out});ls.set('hist',JSON.stringify(hist.slice(-40)));
  w.className='m a';w.innerHTML=fmt(out);show(w,items);speakIt(out)}catch(e){busy=false;w.className='m e';w.textContent='Error: '+(e&&e.message)}};
 const msgs=[{role:'system',content:sys()}].concat(win.map(x=>({role:x.r==='u'?'user':'assistant',content:x.t})));
 if(webCtx){const l=msgs[msgs.length-1];if(typeof l.content==='string')l.content+=webCtx}
if(img){const l=msgs[msgs.length-1];l.content=[{type:'text',text:l.content+(scr?'\n\n(Visible text on screen: '+scr+')':'')},{type:'image_url',image_url:{url:'data:image/jpeg;base64,'+img}}]}
 const body2=JSON.stringify(Object.assign({model:img&&!isGw?'meta-llama/llama-4-scout-17b-16e-instruct':oaModel,messages:msgs},mode==='c'?{max_tokens:4096}:{},useWebO?{tools:[{type:'vercel:parallel_search',config:{mode:'fast'}}],tool_choice:'auto'}:{}));
 const fire=()=>{const id=String(Date.now())+'_'+tries+'_'+Math.floor(Math.random()*1e4);
  const slow=setTimeout(()=>{if(!done&&tries<3){tries++;if(BK&&mdl!==BK)mdl=BK;w.className='m a';w.textContent='Gemini is slow, trying a backup…';fire()}},mode==='c'?50000:18000);
  pend[id]=r=>{clearTimeout(slow);if(done)return;if([0,429,500,503,504].includes(r.code)&&tries<4){tries++;if(tries>=2&&BK&&mdl!==BK)mdl=BK;w.className='m a';w.textContent='Gemini is busy, trying again…';setTimeout(fire,1500*tries);return}done=true;clearTimeout(stop);handle(r)};
  try{if(pv==='o')N.askCompat(id,oaUrl,body2);else N.ask(id,mdl,body)}catch(e){clearTimeout(slow);delete pend[id];done=true;clearTimeout(stop);busy=false;w.className='m e';w.textContent='Could not reach the app: '+e.message}};
 stop=setTimeout(()=>{if(!done){done=true;busy=false;w.className='m e';w.textContent='No answer from Gemini after 80 seconds. It may be overloaded. Try again in a minute.'}},mode==='c'?170000:80000);
 fire()};
 if(own){ownSearch(text).then(r=>go(r.ctx,r.links)).catch(()=>go('',[]))}else go('',[])}
function render(){$('#log').innerHTML='';
 if(!hist.length)add('a',mode==='c'?'Hi! I’m ZINO CODE. Want a Bug Hunt, Tiny Steps, a Mini Project, or should I build something for you? Tap ▶ Run on my code to test it!':'Hi, I’m ZINO. Try: open YouTube, open Sonic Dash, or wake me at 7:30.');
 hist.forEach(m=>{const t=String((m&&m.t)||'');(m&&m.r==='u')?add('u',t):add('a','',fmt(t))})}
function ui(){$('#t').textContent=mode==='c'?'ZINO CODE':'ZINO';$('#in').placeholder=mode==='c'?'Paste code, or say: build me a snake game':'Say: open YouTube'}
function fresh(){hist=[];ls.set('hist','[]');render()}
$('#go').onclick=()=>send($('#in').value);
$('#in').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing)send($('#in').value)});
$('#nw').onclick=fresh;
const PRE={groq:{u:'https://api.groq.com/openai/v1/chat/completions',m:'llama-3.3-70b-versatile'},or:{u:'https://openrouter.ai/api/v1/chat/completions',m:'openrouter/auto'},vg:{u:'https://ai-gateway.vercel.sh/v1/chat/completions',m:'google/gemini-3.5-flash-lite'},custom:{u:'',m:''}};
const WEBRE=/\b(today|tonight|latest|news|current|currently|recent|recently|price|prices|weather|score|scores|who won|release|released|forecast|stock|stocks|trending|this week|this month|search|look up|lookup|google|find out|what happened|how much is|who is the|202\d)\b/i;
function getMem(){try{const a=JSON.parse(ls.get('mem','[]'));return Array.isArray(a)?a.map(String):[]}catch(e){return[]}}
function setMem(a){ls.set('mem',JSON.stringify(a.slice(-40)))}
function addMem(f){f=String(f).trim().slice(0,160);if(!f)return;const a=getMem().filter(x=>x.toLowerCase()!==f.toLowerCase());a.push(f);setMem(a)}
function forgetMem(q){q=String(q).trim().toLowerCase();if(!q)return;setMem(getMem().filter(x=>!x.toLowerCase().includes(q)))}
function memTxt(){const a=getMem();return mode==='z'&&a.length?' What you remember about the user (use it naturally, never recite it): '+a.join('; ')+'.':''}
function kstate(i,s,has){$('#'+i).value='';$('#'+i).placeholder=has?'••••••••••••••••':'Paste key';$('#'+s).textContent=has?'✓ Saved on this phone. Paste a new one only to replace it.':'No key saved yet.'}
function keyState(){kstate('key','ks',!!(N&&N.hasKey&&N.hasKey()));kstate('key2','ks2',!!(N&&N.hasKeyFor&&N.hasKeyFor('oa')));kstate('fk','ksf',!!(N&&N.hasKeyFor&&N.hasKeyFor('fish')))}
function provUI(){const o=$('#prov').value==='o';$('#pg').style.display=o?'none':'block';$('#po').style.display=o?'block':'none'}
function openSet(){const s=(i,v)=>{$('#'+i).value=v};s('prov',prov);s('preset',preset);s('url2',oaUrl);s('m2',oaModel);s('model',model);s('bkm',ls.get('bk','gemini-2.5-flash-lite'));s('web',web);s('mem',getMem().join('\n'));s('mode',mode);s('ct',ls.get('ct',''));s('th',ls.get('theme','auto'));s('qaa',ls.get('qa','YouTube, Spotify, Chrome, Camera'));s('sp',ls.get('speak','1'));s('ve',ls.get('veng','p'));s('fid',ls.get('fid',''));s('fm',ls.get('fm','s2.1-pro'));s('vr',ls.get('vr','1'));s('vp',ls.get('vp','1'));s('auto',N&&N.getAuto&&N.getAuto()?'1':'0');s('sty',ls.get('sty','ocean'));s('oc',ls.get('oc',''));s('osz',ls.get('osz','56'));s('pers',ls.get('pers','friendly'));s('pc',ls.get('pc',''));s('wk',N&&N.wakeOn&&N.wakeOn()?'1':'0');s('gc',ls.get('gc','0'));s('gspd',ls.get('gspd','16'));s('fc',ls.get('fc','0'));s('wsrc',ls.get('wsrc','own'));$('#fcst').textContent='File access: '+(N&&N.filesAllowed&&N.filesAllowed()?'allowed':'not allowed yet');$('#asst').textContent='Digital assistant: '+(N&&N.isAssistant&&N.isAssistant()?'ZINO is your assistant':'not set yet');s('gfw',ls.get('gfw','0'));s('gpk',ls.get('gpk','com.roblox.client'));s('gmin',ls.get('gmin','10'));s('gsx',ls.get('gsx','15'));s('gsy',ls.get('gsy','70'));s('gjx',ls.get('gjx','88'));s('gjy',ls.get('gjy','72'));s('gcs',ls.get('gcsens','15'));s('gci',ls.get('gci','0'));$('#wks').textContent=N&&N.wakeOn&&N.wakeOn()?'✓ Listening for Hey ZINO':'Off';$('#gcst').textContent='Calibration: '+(N&&N.calState?N.calState():'unknown')+(N&&N.agentOn&&N.agentOn()?' · ZINO is playing now':'');$('#accs').textContent=N&&N.accessOn&&N.accessOn()?'✓ Accessibility is on':'Accessibility is off. Tap the button, find ZINO, and turn it on.';$('#svmsg').textContent='';$('#ts').textContent='';keyState();provUI();$('#sh').classList.add('on')}
function saveAll(){const msg=[];
 const k=$('#key').value.trim();if(k){if(N&&N.setKey){N.setKey(k);msg.push(N.hasKey()?'✓ Gemini key saved':'✗ Gemini key did not save')}else msg.push('✗ Update the app to save keys')}
 const k2=$('#key2').value.trim();if(k2){if(N&&N.setKeyFor){N.setKeyFor('oa',k2);msg.push(N.hasKeyFor('oa')?'✓ Key saved':'✗ Key did not save')}else msg.push('✗ Update the app to save keys')}
 const fk=$('#fk').value.trim();if(fk&&N&&N.setKeyFor){N.setKeyFor('fish',fk);msg.push(N.hasKeyFor('fish')?'✓ Fish key saved':'✗ Fish key did not save')}
 prov=$('#prov').value;ls.set('prov',prov);preset=$('#preset').value;ls.set('preset',preset);
 oaUrl=$('#url2').value.trim()||(PRE[preset]||PRE.groq).u||PRE.groq.u;ls.set('oaurl',oaUrl);oaModel=$('#m2').value.trim()||(PRE[preset]||PRE.groq).m||PRE.groq.m;ls.set('oam',oaModel);
 model=$('#model').value.trim()||'gemini-2.5-flash';ls.set('model',model);ls.set('bk',$('#bkm').value.trim()||'gemini-2.5-flash-lite');web=$('#web').value;ls.set('web',web);
 setMem($('#mem').value.split('\n').map(s=>s.trim().slice(0,160)).filter(Boolean));
 ls.set('theme',$('#th').value);ls.set('speak',$('#sp').value);ls.set('veng',$('#ve').value);ls.set('fid',$('#fid').value.trim());ls.set('fm',$('#fm').value.trim()||'s2.1-pro');ls.set('vr',$('#vr').value);ls.set('vp',$('#vp').value);applyVoice();
 if(N&&N.setAuto)N.setAuto($('#auto').value==='1');
 ls.set('sty',$('#sty').value);ls.set('oc',$('#oc').value);ls.set('osz',$('#osz').value);ls.set('pers',$('#pers').value);ls.set('pc',$('#pc').value.slice(0,300));applyLook();pushOrb();
 ls.set('gc',$('#gc').value);ls.set('fc',$('#fc').value);ls.set('wsrc',$('#wsrc').value);ls.set('gspd',String(Math.max(1,+$('#gspd').value||16)));
 const pc=(id,d)=>String(Math.min(100,Math.max(0,isNaN(parseFloat($('#'+id).value))?d:parseFloat($('#'+id).value))));
 ls.set('gfw',$('#gfw').value);ls.set('gpk',$('#gpk').value.trim()||'com.roblox.client');ls.set('gmin',String(Math.min(30,Math.max(1,Math.round(+$('#gmin').value||10)))));ls.set('gsx',pc('gsx',15));ls.set('gsy',pc('gsy',70));ls.set('gjx',pc('gjx',88));ls.set('gjy',pc('gjy',72));ls.set('gcsens',String(Math.max(1,+$('#gcs').value||15)));ls.set('gci',$('#gci').value);
 if(N&&N.startWake){if($('#wk').value==='1'&&!N.wakeOn()){const r=N.startWake();msg.push(r==='ok'?'✓ Hey ZINO is on':r==='perm'?'✗ Allow the microphone, then Save again':r==='overlay'?'✗ Turn on the floating orb permission first (Phone section)':'✗ Hey ZINO did not start')}else if($('#wk').value==='0'&&N.wakeOn())N.stopWake()}
 ls.set('qa',$('#qaa').value.slice(0,300));ls.set('ct',$('#ct').value.slice(0,2000));
 const nm=$('#mode').value,ch=nm!==mode;mode=nm;ls.set('mode',mode);theme();chips();ui();if(ch)fresh();keyState();
 return msg.length?msg.join(' · '):'✓ Saved'}
function testConn(){saveAll();const ts=$('#ts');ts.textContent='Testing…';const id='t'+Date.now();
 pend[id]=r=>{let j={};try{j=JSON.parse(r.body)}catch(e){}const em=(j.error&&j.error.message)||'';ts.textContent=r.code===200?'✓ Connection works':('✗ '+(r.code===0?'No internet: '+r.body:'Error '+r.code+(em?': '+em:''))).slice(0,170)};
 setTimeout(()=>{if(pend[id]){delete pend[id];ts.textContent='✗ No answer after 25 seconds'}},25000);
 try{if(prov==='o')N.askCompat(id,oaUrl,JSON.stringify({model:oaModel,messages:[{role:'user',content:'Reply with OK'}]}));else N.ask(id,model,JSON.stringify({contents:[{role:'user',parts:[{text:'Reply with OK'}]}]}))}catch(e){delete pend[id];ts.textContent='✗ '+e.message}}
const DH={ocean:220,lav:262,vio:255,mono:0};
const PERS={friendly:'',professional:' Personality: professional, precise and concise.',sarcastic:' Personality: dry, witty and a little sarcastic, but always helpful and never mean.',chaotic:' Personality: chaotic, hyper and funny with lots of energy, but your answers stay correct.',genius:' Personality: a brilliant, curious expert who explains things deeply but clearly.'};
function persTxt(){const p=ls.get('pers','friendly');if(p==='custom'){const c=ls.get('pc','').trim().slice(0,300);return c?' Personality: '+c:''}return PERS[p]||''}
function hueNow(){const oc=ls.get('oc','');return oc===''?(DH[ls.get('sty','ocean')]||220):+oc}
function applyLook(){const s=ls.get('sty','ocean');['ocean','lav','vio','mono'].forEach(x=>document.body.classList.remove('st-'+x));document.body.classList.add('st-'+s);document.body.style.setProperty('--oh',String(hueNow()))}
function pushOrb(){if(N&&N.setOrb)N.setOrb(hueNow(),ls.get('sty','ocean')==='mono'&&ls.get('oc','')==='',+ls.get('osz','56'))}
function ownSearch(q){
 return new Promise(res=>{
  const fail='\n\n(Web search failed or found nothing. Say you could not check the web, and answer from what you know.)';
  if(!N||!N.fileOp){res({ctx:'',links:[]});return}
  let id='';try{id=JSON.parse(N.fileOp(JSON.stringify({op:'search_start',query:q.slice(0,200)}))).msg}catch(e){res({ctx:fail,links:[]});return}
  const t0=Date.now();
  const poll=()=>{let r=null;try{r=JSON.parse(N.fileOp(JSON.stringify({op:'search_get',id:id})))}catch(e){}
   if(r&&r.msg==='pending'&&Date.now()-t0<15000){setTimeout(poll,300);return}
   let list=[];try{list=JSON.parse(r.msg)}catch(e){}
   if(!Array.isArray(list)||!list.length){res({ctx:fail,links:[]});return}
   const lines=list.slice(0,5).map((x,i)=>(i+1)+'. '+x.title+' - '+x.snippet+' ('+x.url+')').join('\n');
   res({ctx:'\n\n[Web search results fetched just now for: "'+q.slice(0,120)+'"]\n'+lines+'\n[Use these results to answer. Mention the source site names briefly. If they do not answer the question, say so.]',links:list.slice(0,3).map(x=>({label:'🔗 '+String(x.title).slice(0,40),href:x.url}))})};
  poll()})}
function fileTxt(){return ls.get('fc','0')==='1'?` You can manage files in the phone’s shared storage with tags on their own line: [[file:list|Download]] lists a folder; [[file:mkdir|Documents/School]] makes a folder; [[file:create|Documents/notes.txt|text to put inside]] makes a text file (never use a closing square bracket inside the text); [[file:move|Download/a.pdf|Documents/School]] moves or renames; [[file:open|Documents/notes.txt]] opens a file or folder. Paths are relative to shared storage. You cannot delete or overwrite anything. Use these only when the user asks, and afterwards say briefly what you did.`:''}
function fileAct(v){
 if(ls.get('fc','0')!=='1')return{note:'File control is off. Turn it on in Settings, Files.'};
 if(!N||!N.fileOp)return{note:'File control needs the newest app version.'};
 if(!N.filesAllowed()){N.filesAsk();return{note:'I need file access first. Allow it on the screen that just opened, then ask me again.'}}
 const i=v.indexOf('|');const op=(i<0?v:v.slice(0,i)).trim().toLowerCase();const rest=i<0?'':v.slice(i+1);const o={op};
 if(op==='create'){const j=rest.indexOf('|');o.path=(j<0?rest:rest.slice(0,j)).trim();o.content=j<0?'':rest.slice(j+1)}
 else if(op==='move'){const j=rest.indexOf('|');if(j<0)return{note:'I need both a source and a destination to move something.'};o.from=rest.slice(0,j).trim();o.to=rest.slice(j+1).trim()}
 else o.path=rest.trim();
let r;try{r=JSON.parse(N.fileOp(JSON.stringify(o)))}catch(e){return{note:'That file action failed.'}}
 if(r.ok&&op==='open'&&AS)setTimeout(()=>N.closeAssist(),700);
 return{note:(r.ok?'📁 ':'⚠️ ')+r.msg}}
function gameTxt(){return ls.get('gc','0')==='1'?' [[game:move forward 3; jump; turn left 90]] controls the game running behind the card with touch gestures: move forward/back/left/right N studs or seconds, jump, turn left/right N degrees. Use it only when the user asks you to control a game.':''}
function parseGame(l){l=l.trim();let m;
 if(m=l.match(/^(?:move|walk|go|run)\s+(forwards?|ahead|backwards?|back|left|right)\s+(?:for\s+)?(\d+(?:\.\d+)?)\s*(studs?|steps?|seconds?|secs?|s)?\b/i)){const w=m[1].toLowerCase(),d=/^(forward|ahead)/.test(w)?'forward':/^back/.test(w)?'back':w,n=+m[2],sec=/^(s|secs?|seconds?)$/i.test(m[3]||''),spd=Math.max(1,+ls.get('gspd','16'));return[{a:'move',dir:d,ms:Math.round(Math.min(20000,(sec?n:n/spd)*1000+60))}]}
 if(m=l.match(/^jump(?:\s+(\d+)\s*(?:times|x))?\b/i)){const n=Math.min(5,+m[1]||1);return Array.from({length:n},()=>({a:'jump'}))}
 if(m=l.match(/^turn\s+(left|right)(?:\s+(\d+))?/i))return[{a:'turn',dir:m[1].toLowerCase(),deg:Math.min(360,+m[2]||90)}];
 return null}
function gameSteps(s){return String(s).split(/;|\band then\b|\bthen\b/i).flatMap(x=>parseGame(x)||[]).slice(0,8)}
function runGame(s){if(ls.get('gc','0')!=='1')return{note:'Game control is off. Turn it on in Settings, Game control.'};const st=gameSteps(s);if(!st.length)return null;if(!N||!N.game)return{note:'Game control needs the newest app version.'};const r=N.game(JSON.stringify(st));if(r==='ok'){if(AS)setTimeout(()=>N.closeAssist(),250);return{note:'🎮 On it.'}}return{note:r==='noaccess'?'Turn ZINO on in Accessibility first (turn it off and on again after updating).':r==='nocal'?'Calibrate first: open your game, tap the orb, and say “calibrate”.':'Could not run that.'}}
function calib(){if(!N||!N.calibrate)return{note:'Calibration needs the newest app version.'};const r=N.calibrate();if(r==='ok'){if(AS)setTimeout(()=>N.closeAssist(),250);return{note:'Tap the joystick center, then the jump button.'}}return{note:r==='needorb'?'Turn on the floating orb first (Settings, Phone).':'Could not start calibration.'}}
function freeWill(goal){
 if(!N||!N.agentStart)return{note:'Free will needs the newest app version.'};
 ls.set('gfw','1');ls.set('gc','1');
 const pk=ls.get('gpk','com.roblox.client').trim();
 const cal={sx:+ls.get('gsx','15')/100,sy:+ls.get('gsy','70')/100,jx:+ls.get('gjx','88')/100,jy:+ls.get('gjy','72')/100,r:0.12,cs:+ls.get('gcsens','15')/10000,inv:ls.get('gci','0')==='1'};
 try{Object.assign(cal,JSON.parse(N.calJson?N.calJson():'{}'))}catch(e){}
 const g=goal||'Explore the game, stay safe and have fun';
 const mins=Math.min(30,Math.max(1,+ls.get('gmin','10')||10));
 let r;
 if(prov==='o'){if(!N.agentStartCompat)return{note:'Free will with this provider needs the newest app version.'};r=N.agentStartCompat(g,mins,oaModel,pk,JSON.stringify(cal),oaUrl)}
 else r=N.agentStart(g,mins,ls.get('model','gemini-2.5-flash'),pk,JSON.stringify(cal));
 if(r==='ok'){if(pk&&N.launchPkg)N.launchPkg(pk);if(AS)setTimeout(()=>N.closeAssist(),600);return{note:'🎮 Playing on my own. Tap the floating orb to stop me.'}}
 return{note:r==='noaccess'?'Turn ZINO on in Accessibility first.':r==='noorb'?'Turn on the floating orb first (Settings, Phone).':r==='nokey'?'Add your API key in Settings first.':r==='badurl'?'The service address must start with https://.':r==='busy'?'I am already playing. Say “stop playing” to stop me.':'Could not start free will.'}}
function stopFree(){if(N&&N.agentStop)N.agentStop();return{note:'🎮 Stopped.'}}
$('#fcb').onclick=()=>{if(N&&N.filesAsk){const r=N.filesAsk();$('#fcst').textContent=r==='ok'?'File access: allowed':'File access: opening the permission screen…'}};
$('#asb').onclick=()=>{if(N&&N.openAssistantSettings)N.openAssistantSettings()};
$('#rx').onclick=runClose;
$('#st').onclick=openSet;
$('#sv').onclick=()=>{const m=saveAll();$('#svmsg').textContent=m;if(!m.includes('✗'))setTimeout(()=>$('#sh').classList.remove('on'),900)};
$('#tp').onclick=testConn;
$('#prov').onchange=provUI;
$('#preset').onchange=()=>{const p=PRE[$('#preset').value];if(p&&p.u){$('#url2').value=p.u;$('#m2').value=p.m}};
$('#cl').onclick=()=>$('#sh').classList.remove('on');

function go(v){document.body.classList.toggle('chat',v==='chat');if(v==='chat'){$('#log').scrollTop=1e9;setTimeout(()=>$('#in').focus(),60)}}
function theme(){const t=ls.get('theme','auto');document.body.classList.toggle('dark',t==='dark'||(t==='auto'&&matchMedia('(prefers-color-scheme: dark)').matches))}
function chips(){const b=$('#qa');b.innerHTML='';ls.get('qa','YouTube, Spotify, Chrome, Camera').split(',').map(s=>s.trim()).filter(Boolean).slice(0,6).forEach(n=>{const e=document.createElement('button');e.className='chip';e.textContent=n;e.onclick=()=>{if(!N){$('#qn').textContent='Quick launch works in the installed app.';return}const r=JSON.parse(N.openApp(n));$('#qn').textContent=r.ok?'Opening '+r.label+'…':'Could not find '+n+'.'};b.appendChild(e)})}
function home(){const d=new Date(),dn=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'],mn=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
 $('#dt').textContent=dn[d.getDay()]+', '+mn[d.getMonth()]+' '+d.getDate();
 const p=Math.round((d.getHours()*60+d.getMinutes())/14.4);$('#rp').textContent=p+'%';$('#rc').setAttribute('stroke-dasharray',p+' 100');
 const ft=$('#ft');ft.textContent=ls.get('focus','Plan something great today');ft.onblur=()=>ls.set('focus',ft.textContent.trim().slice(0,80));ft.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();ft.blur()}};
 const mon=new Date(d);mon.setDate(d.getDate()-((d.getDay()+6)%7));const end=new Date(mon);end.setDate(mon.getDate()+6);const w=$('#days');w.innerHTML='';
 for(let i=0;i<7;i++){const x=new Date(mon);x.setDate(mon.getDate()+i);const c=document.createElement('div');c.className='day'+(x.toDateString()===d.toDateString()?' on':'');c.innerHTML='<small>'+'MTWTFSS'[i]+'</small><b>'+x.getDate()+'</b>';w.appendChild(c)}
 $('#wr').textContent=mn[mon.getMonth()]+' '+mon.getDate()+'–'+(end.getMonth()!==mon.getMonth()?mn[end.getMonth()]+' ':'')+end.getDate()}
$('#pill').onclick=()=>go('chat');$('#startchat').onclick=()=>go('chat');$('#bk').onclick=()=>AS?N.closeAssist():go('home');
$('#vt').onclick=()=>{ls.set('vr',$('#vr').value);ls.set('vp',$('#vp').value);applyVoice();if(N&&N.speak)say('Hi Prime, this is how I sound.')};
$('#orb').onclick=()=>{if(N&&N.stopSpeak)N.stopSpeak()};
$('#ob1').onclick=()=>{const x=N?N.startOverlay():'';$('#os').textContent=x==='perm'?'Turn on “Display over other apps” for ZINO, then come back and tap Turn on again.':x==='ok'?'Floating orb is on ✓':'Works in the installed app.'};
$('#ob2').onclick=()=>{if(N)N.stopOverlay();$('#os').textContent='Floating orb is off.'};
window.onListening=()=>{listening=true;document.body.classList.add('listen');$('#mic').classList.add('on');$('#in').placeholder='Listening…'};
window.onPartial=t=>{$('#in').value=t};
window.onHeard=t=>{listening=false;document.body.classList.remove('listen','wake');$('#mic').classList.remove('on');ui();if(t.trim())send(t)};
window.onSttErr=c=>{listening=false;document.body.classList.remove('listen','wake');$('#mic').classList.remove('on');ui();const m={1:'Speech timed out.',2:'No internet for speech recognition.',3:'Audio problem.',4:'Speech service error.',5:'The speech service had a problem.',8:'The speech service is busy. Try again.',9:'Allow the microphone for ZINO in Android settings.',10:'Too many requests.',12:'Language not supported.',13:'Language unavailable.'};if(c!==6&&c!==7)add('e','Mic: '+(m[c]||'error '+c))};
$('#mic').onclick=()=>{if(!N||!N.startListening){add('e','Speech input needs the newest app version.');return}if(listening){N.stopListening();return}const r=N.startListening();if(r==='perm')add('a','Allow the microphone, then tap 🎤 again.');else if(r==='none')add('e','This phone has no speech recognition service.')};
$('#acc').onclick=()=>{if(N&&N.openAccessibility)N.openAccessibility();else $('#accs').textContent='Needs the newest app version.'};
[ui,render,theme,applyLook,chips,home,applyVoice].forEach(f=>{try{f()}catch(e){window.zerr&&window.zerr(f.name+': '+e.message)}});
setInterval(()=>document.body.classList.toggle('busy',busy),300);
$('#eye').onclick=()=>{if(!N||!N.requestShot){add('e','Screen look needs the newest app version.');return}ls.set('shotq',$('#in').value.trim()||'What is on my screen? Help me with it.');N.requestShot()};
if(AS){document.body.classList.add('assist');$('#bk').textContent='✕';go('chat');document.body.addEventListener('click',e=>{if(e.target===document.body)N.closeAssist()});if(/wake=1/.test(location.search)){document.body.classList.add('wake');setTimeout(()=>{if($('#in').blur)$('#in').blur();if(N&&N.startListening)N.startListening()},350)}if(/auto=1/.test(location.search)){pendImg=N.takeShot();pendTxt=N.takeShotText();if(pendImg)add('a','👁 I can see your screen. Ask me about it.')}
if(/[?&]ask=/.test(location.search)){let t='';try{t=decodeURIComponent((location.search.match(/[?&]ask=([^&]*)/)||[])[1]||'')}catch(e){}if(t.trim())setTimeout(()=>send('Explain this in simple words and help me with it:\n\n“'+t.trim()+'”'),400)}
if(/shot=1/.test(location.search)){const b=N.takeShot();if(b)send(ls.get('shotq','What is on my screen? Help me with it.'),b);else add('e','I could not capture the screen. Some games block screenshots.')}}
window.ZINO_OK=1;
have sex