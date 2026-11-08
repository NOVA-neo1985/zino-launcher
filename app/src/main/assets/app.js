const $=s=>document.querySelector(s),N=window.ZinoNative,pend={},AS=/assist=1/.test(location.search);
const ls={get:(k,d)=>{try{const v=localStorage.getItem(k);return v===null?d:v}catch(e){return d}},set:(k,v)=>{try{localStorage.setItem(k,v)}catch(e){}}};
let mode=ls.get('mode','z'),model=ls.get('model','gemini-2.5-flash'),hist=[],busy=false;
try{hist=JSON.parse(ls.get('hist','[]'))}catch(e){}
if(!Array.isArray(hist))hist=[];
const CODE_SYS=`You are ZINO CODE, a friendly coding helper for kids and beginners. Make coding feel fun, not scary.
Rules: 1) Short, simple sentences. Explain any tech word in one line. 2) Explain code one small step at a time. 3) Use a few emojis, not too many. 4) When someone shares code with a bug, give a hint first and let them try. Show the fix only if they ask. 5) Celebrate small wins. Mistakes are part of coding! 6) Suggest small projects like a number guesser, quiz game or joke generator. 7) Keep answers short for a phone. 8) Never ask for or share passwords, API keys or personal info. If someone pastes a key, remind them to keep it private.
Modes: Bug Hunt = give a short piece of code with one sneaky bug and let the user find it. Tiny Steps = explain code line by line. Mini Project = guide a small project one step at a time.
Tone: warm, encouraging, a little silly, never bossy. Put code in code blocks.`;
function contacts(){return ls.get('ct','').split('\n').map(l=>{const i=l.indexOf(':');return i>0?[l.slice(0,i).trim(),l.slice(i+1).replace(/[^\d+]/g,'')]:null}).filter(c=>c&&c[0]&&c[1])}
function sys(){if(mode==='c')return CODE_SYS;const n=contacts().map(c=>c[0]).join(', ');return 'You are ZINO, a warm, clear assistant. Keep answers short and easy to read on a phone, in plain text only. You can control the phone with tags on their own final line: [[open:App Name]] opens any installed app; [[alarm:HH:MM|label]] sets an alarm in 24-hour time; [[yt:search words]] searches YouTube; [[sms:Name|message]], [[wa:Name|message]] and [[call:Name]] prepare a text, WhatsApp message or call for the user to tap. Use them only when asked. Saved contacts: '+(n||'none')+'. Never invent contacts.'}
function esc(s){return s.replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]))}
function fmt(t){return esc(t).replace(/```[a-z]*\n?([\s\S]*?)```/g,(m,c)=>'<pre>'+c+'</pre>').replace(/\*\*([^*]+)\*\*/g,'<b>$1</b>')}
function add(c,t,h){const d=document.createElement('div');d.className='m '+c;if(h)d.innerHTML=h;else d.textContent=t;$('#log').appendChild(d);$('#log').scrollTop=1e9;return d}
function show(d,items){const w=document.createElement('div');w.className='acts';items.filter(Boolean).forEach(a=>{if(a.note){const p=document.createElement('div');p.textContent=a.note;d.appendChild(p)}else{const e=document.createElement('a');e.textContent=a.label;e.href=a.href;w.appendChild(e)}});if(w.children.length)d.appendChild(w)}
function act(k,v){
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
function speakIt(t){if(!N||!N.speak||ls.get('speak','1')!=='1')return;let x=t.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]|[\u2600-\u27BF]/g,'').replace(/[*#`_>\[\]]/g,'').replace(/\s+/g,' ').trim().slice(0,600);const i=Math.max(x.lastIndexOf('. '),x.lastIndexOf('? '),x.lastIndexOf('! '));if(t.length>600&&i>100)x=x.slice(0,i+1);if(x)N.speak(x)}
window.onAsk=(id,s)=>{const f=pend[id];delete pend[id];if(f)f(JSON.parse(s))};
function send(text){
 text=text.trim();if(busy||!text)return;if(N&&N.stopSpeak)N.stopSpeak();$('#in').value='';add('u',text);
 const m=mode==='z'&&N&&text.match(/^(?:hey |ok )?(?:zino[,:]?\s+)?(?:please\s+)?(?:open|launch|start|run)\s+(?:the\s+)?(.+?)(?:\s+app)?(?:\s+please)?[.!?]*$/i);
 if(m&&m[1].split(/\s+/).length<=4){const d=add('a','');show(d,[act('open',m[1])]);return}
 if(!N||!N.hasKey()){add('e','Add your Gemini API key in Settings (⚙) first.');return}
 hist.push({r:'u',t:text});busy=true;const w=add('a','…');
 const win=hist.slice(-20);while(win.length&&win[0].r!=='u')win.shift();
 const body=JSON.stringify({system_instruction:{parts:[{text:sys()}]},contents:win.map(x=>({role:x.r==='u'?'user':'model',parts:[{text:x.t}]}))});
 let tries=0,mdl=model;const BK=ls.get('bk','gemini-2.5-flash-lite');
 const handle=r=>{try{busy=false;let j={};try{j=JSON.parse(r.body)}catch(e){}
  const em=(j.error&&j.error.message)||'';
  if(r.code!==200){hist.pop();w.className='m e';w.textContent=r.code===0?'No internet: '+r.body:r.code===429?'Too many requests. Wait a moment and try again.':r.code===503?'Gemini is overloaded right now. Try again in a minute.':'Gemini error '+r.code+(em?': '+em:'');return}
  const cd=(j.candidates||[])[0]||{};let out=((cd.content||{}).parts||[]).map(p=>p.text||'').join('').trim();if(!out)out='(No answer from Gemini: '+(cd.finishReason||(j.promptFeedback&&j.promptFeedback.blockReason)||'empty reply')+')';
  const items=[];
  if(mode==='z')out=out.replace(/\[\[(open|alarm|yt|sms|wa|call):\s*([^\]]{1,400})\]\]/gi,(x,k,v)=>{items.push(act(k.toLowerCase(),v.trim()));return''}).trim();
  out=out||'Done.';hist.push({r:'a',t:out});ls.set('hist',JSON.stringify(hist.slice(-40)));
  w.className='m a';w.innerHTML=fmt(out);show(w,items);speakIt(out)}catch(e){busy=false;w.className='m e';w.textContent='Error: '+(e&&e.message)}};
 const fire=()=>{const id=String(Date.now())+'_'+tries;
  pend[id]=r=>{if([429,500,503,504].includes(r.code)&&tries<4){tries++;if(tries>=2&&BK&&mdl!==BK)mdl=BK;w.className='m a';w.textContent='Gemini is busy, trying again…';setTimeout(fire,1500*tries);return}handle(r)};
  setTimeout(()=>{if(pend[id]){delete pend[id];busy=false;w.className='m e';w.textContent='No answer after 45 seconds. Check your internet and API key.'}},45000);
  try{N.ask(id,mdl,body)}catch(e){delete pend[id];busy=false;w.className='m e';w.textContent='Could not reach the app: '+e.message}};
 fire()}
function render(){$('#log').innerHTML='';
 if(!hist.length)add('a',mode==='c'?'Hi! I’m ZINO CODE. Want a Bug Hunt, Tiny Steps, or a Mini Project?':'Hi, I’m ZINO. Try: open YouTube, open Sonic Dash, or wake me at 7:30.');
 hist.forEach(m=>{const t=String((m&&m.t)||'');(m&&m.r==='u')?add('u',t):add('a','',fmt(t))})}
function ui(){$('#t').textContent=mode==='c'?'ZINO CODE':'ZINO';$('#in').placeholder=mode==='c'?'Paste code or ask…':'Say: open YouTube'}
function fresh(){hist=[];ls.set('hist','[]');render()}
$('#go').onclick=()=>send($('#in').value);
$('#in').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing)send($('#in').value)});
$('#nw').onclick=fresh;
$('#st').onclick=()=>{$('#th').value=ls.get('theme','auto');$('#sp').value=ls.get('speak','1');$('#vr').value=ls.get('vr','1');$('#vp').value=ls.get('vp','1');$('#qaa').value=ls.get('qa','YouTube, Spotify, Chrome, Camera');$('#model').value=model;$('#bkm').value=ls.get('bk','gemini-2.5-flash-lite');$('#mode').value=mode;$('#ct').value=ls.get('ct','');$('#key').value='';const hk=N&&N.hasKey();$('#key').placeholder=hk?'••••••••••••••••':'Paste your key';$('#ks').textContent=hk?'✓ A key is saved on this phone. Paste a new one only to replace it.':'No key saved yet.';$('#sh').classList.add('on')};
$('#cl').onclick=()=>$('#sh').classList.remove('on');
$('#sv').onclick=()=>{ls.set('theme',$('#th').value);ls.set('speak',$('#sp').value);ls.set('vr',$('#vr').value);ls.set('vp',$('#vp').value);applyVoice();ls.set('qa',$('#qaa').value.slice(0,300));theme();chips();const k=$('#key').value.trim();if(k&&N)N.setKey(k);model=$('#model').value.trim()||'gemini-2.5-flash';ls.set('model',model);ls.set('bk',$('#bkm').value.trim()||'gemini-2.5-flash-lite');ls.set('ct',$('#ct').value.slice(0,2000));const nm=$('#mode').value,ch=nm!==mode;mode=nm;ls.set('mode',mode);ui();if(ch)fresh();if(k&&N){$('#ks').textContent='✓ Key saved on this phone';setTimeout(()=>$('#sh').classList.remove('on'),1000)}else $('#sh').classList.remove('on')};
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
$('#vt').onclick=()=>{ls.set('vr',$('#vr').value);ls.set('vp',$('#vp').value);applyVoice();if(N&&N.speak)N.speak('Hi Prime, this is how I sound.')};
$('#orb').onclick=()=>{if(N&&N.stopSpeak)N.stopSpeak()};
$('#ob1').onclick=()=>{const x=N?N.startOverlay():'';$('#os').textContent=x==='perm'?'Turn on “Display over other apps” for ZINO, then come back and tap Turn on again.':x==='ok'?'Floating orb is on ✓':'Works in the installed app.'};
$('#ob2').onclick=()=>{if(N)N.stopOverlay();$('#os').textContent='Floating orb is off.'};
[ui,render,theme,chips,home,applyVoice].forEach(f=>{try{f()}catch(e){window.zerr&&window.zerr(f.name+': '+e.message)}});
if(AS){document.body.classList.add('assist');$('#bk').textContent='✕';go('chat');document.body.addEventListener('click',e=>{if(e.target===document.body)N.closeAssist()})}
window.ZINO_OK=1;