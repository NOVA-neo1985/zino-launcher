/* ZINO Gemini Intelligence: quota monitoring and automatic model switching.
   Load it after app.js and studio.js. It never edits app.js. If something fails it stays out of the way. */
(function(){try{
 const DEF='gemini-3.5-flash, gemini-3.5-flash-lite, gemini-3.1-flash-lite, gemini-3.6-flash';
 const GI={last:'',lastBackup:''};
 let S={day:'',m:{}};
 try{const o=JSON.parse(ls.get('gi_state2','{}'));if(o&&o.m)S=o}catch(e){}
 const save=()=>{ls.set('gi_state2',JSON.stringify(S))};
 const on=()=>ls.get('gion','1')==='1';

 /* Gemini daily quotas reset at midnight Pacific time */
 function pac(d){try{const f=new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});const p={};f.formatToParts(d).forEach(x=>{p[x.type]=x.value});return{day:p.year+'-'+p.month+'-'+p.day,h:(+p.hour)%24,m:+p.minute,s:+p.second}}
  catch(e){const u=new Date(d.getTime()-8*3600000);return{day:u.toISOString().slice(0,10),h:u.getUTCHours(),m:u.getUTCMinutes(),s:u.getUTCSeconds()}}}
 function toReset(d){const p=pac(d);return((23-p.h)*3600+(59-p.m)*60+(60-p.s))*1000}
 function fmt(ms){const s=Math.max(1,Math.round(ms/1000));if(s<90)return s+'s';const m=Math.round(s/60);if(m<90)return m+' min';return Math.floor(m/60)+'h '+(m%60)+'m'}

 function chain(){return String(ls.get('gichain',DEF)).split(/[,\n]/).map(s=>s.trim()).filter(Boolean).filter((v,i,a)=>a.indexOf(v)===i).slice(0,8)}
 function get(n){return S.m[n]||(S.m[n]={reqs:0,tok:0,ts:[],until:0,why:'',rpd:0,rpm:0})}
 function roll(){const d=pac(new Date()).day;if(S.day!==d){S.day=d;Object.keys(S.m).forEach(n=>{const m=S.m[n];m.reqs=0;m.tok=0;if(m.why==='day'){m.until=0;m.why=''}});save()}}
 function status(n){roll();const m=get(n),left=m.until-Date.now();
  if(left>0)return{s:m.why==='day'?'out':m.why==='missing'?'missing':m.why==='busy'?'busy':'cooling',ms:left};
  return{s:'ready',ms:0}}
 function mapName(raw){if(!raw)return'';raw=String(raw).replace(/^models\//,'');const ch=chain();if(ch.indexOf(raw)>=0)return raw;return ch.find(c=>raw.indexOf(c)===0)||raw}

 /* Pick the best model that is not blocked. Simple chat uses the lite model when "save quota" is on. */
 function pick(hard){roll();const ch=chain();if(!ch.length)return null;
  const ok=ch.filter(n=>status(n).s==='ready');let name;
  if(ok.length){name=(!hard&&ls.get('gisave','1')==='1'&&ok.find(n=>/lite/i.test(n)))||ok[0]}
  else name=ch.slice().sort((a,b)=>get(a).until-get(b).until)[0];
  const rest=ok.filter(n=>n!==name),bk=rest[0]||ch.filter(n=>n!==name)[0]||name;
  return{model:name,backup:bk,allBlocked:!ok.length}}
 function apply(hard){if(!on())return null;const p=pick(hard);if(!p)return null;
  try{model=p.model}catch(e){}
  ls.set('bk',p.backup);GI.last=p.model;GI.lastBackup=p.backup;bar();return p}

 function hit(name,tok){roll();const m=get(name),t=Date.now();m.reqs++;m.tok+=tok||0;m.ts.push(t);m.ts=m.ts.filter(x=>x>t-60000);
  if(m.until>0&&m.until<=t){m.until=0;m.why=''}save()}
 function block(name,why,ms,limit){const m=get(name);m.until=Date.now()+ms;m.why=why;
  if(limit){if(why==='day')m.rpd=limit;else if(why==='cooling'||why==='minute')m.rpm=limit}
  else if(why==='day'&&m.reqs)m.rpd=m.reqs;
  if(why==='minute')m.why='cooling';save()}

 /* Read every answer that comes back from the phone (success or error) */
 function observe(s){let r;try{r=JSON.parse(s)}catch(e){return}
  if(!r||typeof r!=='object')return;let j={};try{j=JSON.parse(r.body)}catch(e){}
  const code=+r.code,err=(j&&j.error)||{},msg=String(err.message||''),txt=String(r.body||'');
  if(code===200){const n=mapName(j.modelVersion)||GI.last;if(n){hit(n,(j.usageMetadata&&+j.usageMetadata.totalTokenCount)||0)}bar();return}
  if(code===429){let n='',retry=0,limit=0;
   (err.details||[]).forEach(d=>{(d.violations||[]).forEach(v=>{if(v.quotaDimensions&&v.quotaDimensions.model)n=v.quotaDimensions.model});if(d.retryDelay)retry=parseFloat(d.retryDelay)||retry});
   let m1;if(!n&&(m1=msg.match(/model:\s*([\w.\-]+)/)))n=m1[1];
   if((m1=msg.match(/limit:\s*(\d+)/)))limit=+m1[1];
   if(!retry&&(m1=msg.match(/retry in\s*([\d.]+)s/i)))retry=parseFloat(m1[1])||0;
   n=mapName(n)||GI.last;if(!n)return;
   const day=/PerDay/i.test(txt)||/per day/i.test(msg)||retry>1800;
   if(day)block(n,'day',toReset(new Date()),limit);else block(n,'minute',Math.min(120,Math.max(8,retry||30))*1000,limit);
   bar();return}
  if(code===404||(code===400&&/not found|is not supported|unknown model/i.test(msg))){const n=GI.last;if(n&&/model/i.test(msg)){block(n,'missing',24*3600000,0);bar()}return}
  if(code===500||code===503||code===504){const n=GI.last;if(n){block(n,'busy',20000,0);bar()}}}

 function line(n){const st=status(n),m=get(n),t=Date.now(),min=m.ts.filter(x=>x>t-60000).length;
  const ss=st.s==='ready'?'✅ ready':st.s==='cooling'?'⏳ cooling '+fmt(st.ms):st.s==='out'?'⛔ out until reset (in '+fmt(st.ms)+')':st.s==='missing'?'❓ not found, check the name':'⚠ busy, retry in '+fmt(st.ms);
  let u='today '+m.reqs+' req'+(m.tok?' · '+(m.tok>9999?Math.round(m.tok/1000)+'k':m.tok)+' tokens':'');
  if(min)u+=' · '+min+' in the last minute';
  if(m.rpd)u+=' · limit about '+m.rpd+'/day';if(m.rpm)u+=' · about '+m.rpm+'/min';
  return n+': '+ss+'<br>&nbsp;&nbsp;'+u}
 function table(){return chain().map(line).join('<br>')||'No models listed.'}
 function esc2(s){return String(s).replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]))}
 function bar(){try{const e=document.getElementById('gistat');if(e){const p=pick(true);if(!on()){e.textContent='';return}
  const st=p?status(p.model):{s:'ready'};const m=p?get(p.model):{reqs:0};
  e.textContent='⚡ '+(p?p.model:'?')+' · '+m.reqs+' today'+(p&&p.allBlocked?' · all at their limit, next opens in '+fmt(st.ms):'')}
  const t=document.getElementById('gitab');if(t)t.innerHTML=table()}catch(e){}}

 /* Ask each model one tiny question so you can see which ones work right now */
 function ask1(m){return new Promise(res=>{const id='gi'+Date.now()+'_'+Math.floor(Math.random()*1e4);let done=false;
  const t=setTimeout(()=>{if(!done){done=true;delete pend[id];res({code:-1,body:'No answer after 25 seconds'})}},25000);
  pend[id]=r=>{if(done)return;done=true;clearTimeout(t);res(r)};
  try{GI.last=m;N.ask(id,m,JSON.stringify({contents:[{role:'user',parts:[{text:'Reply with OK'}]}],generationConfig:{maxOutputTokens:16}}))}
  catch(e){done=true;clearTimeout(t);delete pend[id];res({code:0,body:String(e&&e.message||e)})}})}
 async function testAll(out){const ch=chain();
  for(const m of ch){out('Testing '+m+'…');const r=await ask1(m);
   out(m+': '+(r.code===200?'works':r.code===429?'at its limit right now':r.code===404?'name not found':'error '+r.code));await new Promise(x=>setTimeout(x,400))}
  out('Done. Counts are above.');bar()}

 GI.pick=pick;GI.apply=apply;GI.observe=observe;GI.status=status;GI.chain=chain;GI.table=table;GI.state=()=>S;GI.testAll=testAll;
 GI.reset=()=>{S={day:pac(new Date()).day,m:{}};save();bar()};
 window.GI=GI;

 /* Hooks: right before each message, on every answer, and before every Studio or Animate AI call */
 if(typeof window.onAsk==='function'){const _o=window.onAsk;window.onAsk=function(id,s){try{observe(s)}catch(e){}return _o.apply(this,arguments)}}
 if(typeof window.send==='function'){const _s=window.send;
  window.send=function(text,img){try{if(on()&&(img||prov==='g')){const t=String(text||'');
    const hard=mode==='c'||!!img||t.length>300||/\b(code|build|write|explain|analy[sz]e|plan|essay|story|debug|why|how)\b/i.test(t);apply(hard)}}catch(e){}
   return _s.apply(this,arguments)}}
 if(typeof window.llm==='function'){const _l=window.llm;window.llm=function(){try{if(on()&&prov==='g')apply(true)}catch(e){}return _l.apply(this,arguments)}}

 /* Settings and status line */
 const css=document.createElement('style');css.textContent='#gistat{font-size:12px;opacity:.7;padding:0 18px 4px;min-height:0}';document.head.appendChild(css);
 const chat=document.getElementById('chat'),hd=chat&&chat.querySelector('header');
 if(hd){const e=document.createElement('div');e.id='gistat';hd.parentNode.insertBefore(e,hd.nextSibling)}
 const d=document.createElement('details');
 d.innerHTML='<summary>⚡ Gemini Intelligence</summary><label>Automatic model switching</label><select id="gion"><option value="1">On</option><option value="0">Off</option></select>'
  +'<label>Save quota on simple messages (use the lite model)</label><select id="gisave"><option value="1">On</option><option value="0">Off</option></select>'
  +'<label>Models, best first (comma separated)</label><input id="gichain">'
  +'<div class="st" id="gitab"></div><div class="row"><button id="gitest" style="background:var(--chip)">Test models</button><button id="gireset" style="background:var(--chip)">Reset counters</button></div><div class="st" id="gitst"></div>'
  +'<div class="st">ZINO counts every answer and learns each limit from the errors Google sends back. Limits belong to your Google project and can change, and Google has no call that shows the quota left, so these are close estimates. Daily limits reset at midnight Pacific time. While this is on, the Gemini model and Backup model boxes above are chosen for you.</div>';
 const card=document.getElementById('card2');
 if(card){const all=[].slice.call(card.querySelectorAll('details')),ph=all.find(x=>/Phone/.test(x.textContent.slice(0,16)));if(ph)card.insertBefore(d,ph);else card.appendChild(d)}
 const sync=()=>{const v=(i,x)=>{const el=document.getElementById(i);if(el)el.value=x};v('gion',ls.get('gion','1'));v('gisave',ls.get('gisave','1'));v('gichain',ls.get('gichain',DEF));bar()};
 sync();
 [['gion','1'],['gisave','1']].forEach(x=>{const el=document.getElementById(x[0]);if(el)el.onchange=()=>{ls.set(x[0],el.value);bar()}});
 const ci=document.getElementById('gichain');if(ci)ci.onchange=()=>{ls.set('gichain',ci.value.trim()||DEF);bar()};
 const tb=document.getElementById('gitest'),rb=document.getElementById('gireset'),ts=document.getElementById('gitst');
 if(tb)tb.onclick=()=>{if(!N||!N.hasKey||!N.hasKey()){ts.textContent='Add your Gemini key first.';return}tb.disabled=true;testAll(m=>{ts.textContent=m}).then(()=>{tb.disabled=false}).catch(e=>{tb.disabled=false;ts.textContent='Test failed: '+(e&&e.message)})};
 if(rb)rb.onclick=()=>{GI.reset();ts.textContent='Counters cleared.'};
 const st=document.getElementById('st');if(st)st.addEventListener('click',()=>setTimeout(sync,0));
 setInterval(bar,15000);
}catch(e){if(window.zerr)window.zerr('gemini.js: '+(e&&e.message))}})();
