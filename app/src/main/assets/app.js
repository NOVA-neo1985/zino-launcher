const $=s=>document.querySelector(s),N=window.ZinoNative,pend={},AS=/assist=1/.test(location.search);
const ls={get:(k,d)=>{try{const v=localStorage.getItem(k);return v===null?d:v}catch(e){return d}},set:(k,v)=>{try{localStorage.setItem(k,v)}catch(e){}}};
let mode=ls.get('mode','z'),model=ls.get('model','gemini-2.5-flash'),hist=[],busy=false,prov=ls.get('prov','g'),oaUrl=ls.get('oaurl','https://api.groq.com/openai/v1/chat/completions'),oaModel=ls.get('oam','llama-3.3-70b-versatile');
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
function say2(x){if(ls.get('fish','0')==='1'&&N.speakFish)N.speakFish(x,ls.get('fid',''));else N.speak(x)}
function speakIt(t){if(!N||!N.speak||ls.get('speak','1')!=='1')return;let x=t.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]|[\u2600-\u27BF]/g,'').replace(/[*#`_>\[\]]/g,'').replace(/\s+/g,' ').trim().slice(0,600);const i=Math.max(x.lastIndexOf('. '),x.lastIndexOf('? '),x.lastIndexOf('! '));if(t.length>600&&i>100)x=x.slice(0,i+1);if(x)say2(x)}
window.onAsk=(id,s)=>{const f=pend[id];delete pend[id];if(f)f(JSON.parse(s))};
function send(text){
 text=text.trim();if(busy||!text)return;if(N&&N.stopSpeak)N.stopSpeak();$('#in').value='';add('u',text);
 const m=mode==='z'&&N&&text.match(/^(?:hey |ok )?(?:zino[,:]?\s+)?(?:please\s+)?(?:open|launch|start|run)\s+(?:the\s+)?(.+?)(?:\s+app)?(?:\s+please)?[.!?]*$/i);
 if(m&&m[1].split(/\s+/).length<=4){const d=add('a','');show(d,[act('open',m[1])]);return}
 const hk=N&&(prov==='o'?(N.hasKeyFor&&N.hasKeyFor('oa')):N.hasKey());if(!hk){add('e','Add your '+(prov==='o'?'AI':'Gemini')+' key in Settings (⚙) first.');return}
 hist.push({r:'u',t:text});busy=true;const w=add('a','','<span class="dots"><i></i><i></i><i></i></span>');
 const win=hist.slice(-20);while(win.length&&win[0].r!=='u')win.shift();
 const body=JSON.stringify({system_instruction:{parts:[{text:sys()}]},contents:win.map(x=>({role:x.r==='u'?'user':'model',parts:[{text:x.t}]}))});
 let tries=0,mdl=model,done=false,stop=0;const BK=ls.get('bk','gemini-2.5-flash-lite');
 const handle=r=>{try{busy=false;let j={};try{j=JSON.parse(r.body)}catch(e){}
  const em=(j.error&&j.error.message)||'';
  if(r.code!==200){hist.pop();w.className='m e';w.textContent=r.code===0?'No internet: '+r.body:r.code===429?'Too many requests. Wait a moment and try again.':r.code===503?'Gemini is overloaded right now. Try again in a minute.':(prov==='o'?'AI error ':'Gemini error ')+r.code+(em?': '+em:'');return}