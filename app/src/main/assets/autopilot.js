/* ZINO AUTOPILOT: plan a task as steps, show the plan, run it step by step.
   Uses only what ZINO already does: alarms, web search, AI writing, notes and folders, speaking, memory,
   and one final hand-off (open an app, YouTube, text, WhatsApp or call). It never taps inside other apps.
   Load after app.js and studio.js. It never edits app.js. */
(function(){try{
 const AP={plan:null,running:false,stop:false,vars:{},card:null,skip:false,ask:null,offer:null,links:[]};
 const HAND=['open','yt','sms','wa','call'];
 const SAFE=['alarm','search','ask','speak','remember','wait','confirm','list'];
 const ICON={q:'⏳',run:'▶️',ok:'✅',bad:'⚠️',skip:'⏭'};
 const cut=(s,n)=>String(s==null?'':s).slice(0,n);

 const SYS='You are ZINO AUTOPILOT, the planner. Turn the user\'s request into a short plan of steps that ZINO can run on the phone by itself. Reply with ONLY one JSON object: {"title":"2 to 5 words","steps":[{"do":"action","args":{},"why":"short reason"}]}. At most 10 steps.\n'
  +'Allowed actions, exactly these names:\n'
  +'- alarm {"time":"HH:MM","label":"text"}: sets an alarm, 24-hour time.\n'
  +'- search {"query":"words"}: looks up the web. Later steps can use its result as {{sN}}, where N is that step\'s number.\n'
  +'- ask {"prompt":"text"}: asks the AI to write or decide something (a message, a summary, a list). Use {{sN}} to include an earlier result. Its answer is {{sN}} for its own step number.\n'
  +'- note {"path":"Documents/name.txt","text":"text"}: saves a text file. The text can use {{sN}}.\n'
  +'- mkdir {"path":"Documents/Folder"}, move {"from":"Download/a.pdf","to":"Documents/Folder"}, list {"path":"Download"}.\n'
  +'- speak {"text":"text"}: says something out loud. remember {"fact":"short fact"}. wait {"seconds":5}: at most 30.\n'
  +'- confirm {"question":"text"}: asks the user yes or no. If the answer is no, the plan stops.\n'
  +'- Hand-off steps, only as the LAST step and at most one, because they leave ZINO or need the user\'s tap: open {"app":"App Name"}, yt {"query":"words"}, sms {"name":"Contact","message":"text"}, wa {"name":"Contact","message":"text"}, call {"name":"Contact"}.\n'
  +'Rules: never invent contacts, apps, files or paths. Never do payments, purchases, logins, passwords or deleting. Nothing is sent or called without a hand-off step. Put a confirm step before anything that cannot be undone. If the request cannot be done with these actions, reply {"title":"Not possible","steps":[],"reason":"why"}.';
 const ASK_SYS='You are ZINO. Do exactly what the prompt asks. Reply with only the result, short and plain, no preface and no quotes.';

 /* ---- plan parsing and checking ---- */
 const timeOk=t=>/^([01]?\d|2[0-3]):[0-5]\d$/.test(t);
 const pathOk=p=>/^[\w\- .\/]{1,80}$/.test(p)&&p.indexOf('..')<0&&p[0]!=='/';
 function checkStep(s,i,ctx){
  if(!s||typeof s!=='object')return'step '+(i+1)+' is not valid';
  const a=s.do,g=s.args&&typeof s.args==='object'?s.args:{};
  if(SAFE.concat(HAND,['note','mkdir','move']).indexOf(a)<0)return'step '+(i+1)+': “'+cut(a,20)+'” is not an action I can do';
  const need=(k,max)=>{g[k]=cut(g[k],max||200).trim();return g[k]?'':'step '+(i+1)+' is missing “'+k+'”'};
  let e='';
  if(a==='alarm'){g.time=cut(g.time,5).trim();if(!timeOk(g.time))e='step '+(i+1)+': the alarm time must look like 07:30';g.label=cut(g.label||'ZINO alarm',60)}
  else if(a==='search')e=need('query',150);
  else if(a==='ask')e=need('prompt',800);
  else if(a==='note'){e=need('path',80)||need('text',1500);if(!e&&!pathOk(g.path))e='step '+(i+1)+': that file path is not allowed'}
  else if(a==='mkdir'||a==='list'){e=need('path',80);if(!e&&!pathOk(g.path))e='step '+(i+1)+': that folder path is not allowed'}
  else if(a==='move'){e=need('from',80)||need('to',80);if(!e&&(!pathOk(g.from)||!pathOk(g.to)))e='step '+(i+1)+': that path is not allowed'}
  else if(a==='speak')e=need('text',400);
  else if(a==='remember')e=need('fact',160);
  else if(a==='wait'){g.seconds=Math.max(1,Math.min(30,Math.round(+g.seconds||3)))}
  else if(a==='confirm')e=need('question',200);
  else if(a==='open')e=need('app',40);
  else if(a==='yt')e=need('query',120);
  else if(a==='sms'||a==='wa'){e=need('name',40);if(!e){if(ctx.names.indexOf(g.name.toLowerCase())<0)e='step '+(i+1)+': I have no saved number for '+g.name;g.message=cut(g.message,400)}}
  else if(a==='call'){e=need('name',40);if(!e&&ctx.names.indexOf(g.name.toLowerCase())<0)e='step '+(i+1)+': I have no saved number for '+g.name}
  if(!e&&(a==='note'||a==='mkdir'||a==='move'||a==='list')&&!ctx.files)e='step '+(i+1)+': file control is off (Settings, Files)';
  if(!e&&a==='search'&&!ctx.search)e='step '+(i+1)+': web search is not available';
  s.args=g;return e}
 function parsePlan(raw,ctx){const out={ok:false,title:'',steps:[],warn:[],error:''};
  const a=String(raw).indexOf('{'),b=String(raw).lastIndexOf('}');let o=null;
  if(a>=0&&b>a){try{o=JSON.parse(String(raw).slice(a,b+1))}catch(e){}}
  if(!o||!Array.isArray(o.steps)){out.error='I could not turn that into a plan.';return out}
  out.title=cut(o.title||'Plan',40);
  if(!o.steps.length){out.error=cut(o.reason||'That needs something I cannot do on my own yet.',200);return out}
  let steps=o.steps.slice(0,10).map(s=>({do:s&&s.do,args:s&&s.args,why:cut(s&&s.why,100)}));
  if(o.steps.length>10)out.warn.push('Only the first 10 steps are used.');
  const hand=steps.filter(s=>HAND.indexOf(s.do)>=0);
  if(hand.length){const keep=hand[0];steps=steps.filter(s=>HAND.indexOf(s.do)<0).concat([keep]);if(hand.length>1)out.warn.push('Only one hand-off step is allowed, so I kept the first.');else if(o.steps[o.steps.length-1]&&o.steps[o.steps.length-1].do!==keep.do)out.warn.push('The hand-off step was moved to the end.')}
  for(let i=0;i<steps.length;i++){const e=checkStep(steps[i],i,ctx);if(e){out.error='The plan has a problem: '+e+'.';return out}}
  out.steps=steps;out.ok=true;return out}
 const needsTap=p=>p.steps.some(s=>s.do!=='alarm'&&SAFE.indexOf(s.do)<0);
 const fill=(s,v)=>String(s).replace(/\{\{s(\d+)\}\}/g,(m,n)=>v['s'+n]!=null?v['s'+n]:m);
 const label=s=>{const g=s.args||{};switch(s.do){case'alarm':return'Alarm '+g.time+(g.label?' · '+g.label:'');case'search':return'Search: '+g.query;case'ask':return'AI: '+cut(g.prompt,60);case'note':return'Save note '+g.path;case'mkdir':return'New folder '+g.path;case'move':return'Move '+g.from+' to '+g.to;case'list':return'List '+g.path;case'speak':return'Say: '+cut(g.text,50);case'remember':return'Remember: '+g.fact;case'wait':return'Wait '+g.seconds+'s';case'confirm':return'Ask you: '+cut(g.question,60);case'open':return'Open '+g.app+' (hand-off)';case'yt':return'YouTube: '+g.query+' (hand-off)';case'sms':return'Text '+g.name+' (you tap Send)';case'wa':return'WhatsApp '+g.name+' (you tap Send)';case'call':return'Call '+g.name+' (you tap Call)'}return s.do};

 /* ---- running a plan: hooks make it testable ---- */
 async function runPlan(plan,H){const vars={};let stopped='';
  for(let i=0;i<plan.steps.length;i++){const s=plan.steps[i],g=s.args,n=i+1;
   if(H.stopped()){stopped='Stopped.';for(let k=i;k<plan.steps.length;k++)H.step(k,'skip','');break}
   H.step(i,'run','');
   try{let out='',res=null;
    switch(s.do){
     case'alarm':res=H.act('alarm',g.time+'|'+g.label);if(!res)throw new Error('The alarm time was not valid');out=res.note;break;
     case'search':{const r=await H.search(g.query);if(!r||!r.ctx||/Web search failed/.test(r.ctx))throw new Error('No results came back');out=cut(r.ctx.replace(/^\s+/,''),1500);break}
     case'ask':{const r=await H.llm(ASK_SYS,fill(g.prompt,vars),800);out=cut(r.text.trim(),1500);break}
     case'note':res=H.act('file','create|'+g.path+'|'+fill(g.text,vars));out=res&&res.note;break;
     case'mkdir':res=H.act('file','mkdir|'+g.path);out=res&&res.note;break;
     case'move':res=H.act('file','move|'+g.from+'|'+g.to);out=res&&res.note;break;
     case'list':res=H.act('file','list|'+g.path);out=res&&res.note;break;
     case'speak':H.speak(fill(g.text,vars));out='spoken';break;
     case'remember':res=H.act('remember',g.fact);out=res&&res.note;break;
     case'wait':await H.sleep(g.seconds*1000);out='waited';break;
     case'confirm':{const yes=await H.confirm(fill(g.question,vars));if(!yes){H.step(i,'bad','You said no, so I stopped.');for(let k=i+1;k<plan.steps.length;k++)H.step(k,'skip','');return{ok:false,stopped:'You said no.',vars:vars}}out='yes';break}
     case'open':res=H.act('open',g.app);out=res&&res.note;break;
     case'yt':res=H.act('yt',g.query);out='link';break;
     case'sms':res=H.act('sms',g.name+'|'+fill(g.message||'',vars));out='link';break;
     case'wa':res=H.act('wa',g.name+'|'+fill(g.message||'',vars));out='link';break;
     case'call':res=H.act('call',g.name);out='link';break}
    if(res&&res.href)H.link(res);
    if(['sms','wa','call','yt'].indexOf(s.do)>=0&&!(res&&res.href))throw new Error((res&&res.note)||'I could not prepare that');
    if(s.do==='open'&&!(res&&/^Opening/.test(res.note||'')))throw new Error((res&&res.note)||'I could not open that');
    if(['note','mkdir','move','list'].indexOf(s.do)>=0&&!(res&&/^📁/.test(res.note||'')))throw new Error(String((res&&res.note)||'That file step failed').replace(/^⚠️?\s*/,''));
    if(s.do==='remember'&&!res)throw new Error('I could not save that');
    vars['s'+n]=cut(out,1500);H.step(i,'ok',cut(out,80))}
   catch(e){H.step(i,'bad',cut(e&&e.message,120));for(let k=i+1;k<plan.steps.length;k++)H.step(k,'skip','');return{ok:false,stopped:'Step '+n+' failed: '+cut(e&&e.message,120),vars:vars}}}
  return{ok:!stopped,stopped:stopped,vars:vars}}

 /* ---- screen card ---- */
 function ctxNow(){let names=[];try{names=contacts().map(c=>c[0].toLowerCase())}catch(e){}
  return{names:names,files:ls.get('fc','0')==='1'&&!!(N&&N.fileOp),search:!!(N&&N.fileOp)}}
 function draw(){const p=AP.plan;if(!p)return;if(!AP.card||!document.body.contains(AP.card)){AP.card=add('a','');AP.card.classList.add('trk')}
  const c=AP.card;c.innerHTML='';const hd=document.createElement('div');hd.innerHTML='<b>🤖 AUTOPILOT · '+esc(p.title)+'</b>';c.appendChild(hd);
  const st=document.createElement('div');st.className='tf';st.innerHTML=p.steps.map((s,i)=>(ICON[s.st||'q'])+' '+(i+1)+'. '+esc(label(s))+(s.msg&&s.st!=='q'?'<br><span class=tl>'+esc(s.msg)+'</span>':'')).join('<br>');c.appendChild(st);
  if(p.warn&&p.warn.length){const w=document.createElement('div');w.className='tl';w.textContent=p.warn.join(' ');c.appendChild(w)}
  if(p.note){const w=document.createElement('div');w.className='tl';w.textContent=p.note;c.appendChild(w)}
  if(AP.ask){const q=document.createElement('div');q.innerHTML='<b>'+esc(AP.ask.q)+'</b>';c.appendChild(q)}
  const tb=document.createElement('div');tb.className='tb';
  const btn=(k,t)=>{const b=document.createElement('button');b.className='cbb';b.dataset.ap=k;b.textContent=t;tb.appendChild(b)};
  if(AP.ask){btn('yes','✅ Yes');btn('no','❌ No')}
  else if(AP.running)btn('stop','⏹ Stop');
  else if(p.ready&&!p.done){btn('run','▶ Run');btn('cancel','✖ Cancel')}
  (AP.links||[]).forEach(l=>{const a=document.createElement('a');a.className='cbb';a.href=l.href;a.textContent=l.label;a.style.cssText='text-decoration:none;display:inline-block';tb.appendChild(a)});
  if(tb.children.length)c.appendChild(tb);$('#log').scrollTop=1e9}
 const hooks=()=>({act:(k,v)=>act(k,v),search:q=>ownSearch(q),llm:(s,u,m)=>llm(s,u,m),speak:t=>{if(N&&N.speak)say(cut(t,500))},sleep:ms=>new Promise(r=>{let left=ms;const tick=()=>{if(AP.stop||left<=0)return r();const d=Math.min(400,left);left-=d;setTimeout(tick,d)};tick()}),
  stopped:()=>AP.stop,confirm:q=>new Promise(r=>{AP.ask={q:q,res:r};draw()}),link:l=>{AP.links.push(l)},
  step:(i,st,msg)=>{const s=AP.plan.steps[i];if(s){s.st=st;s.msg=msg}draw()}});
 async function go(){const p=AP.plan;if(!p||!p.ready||AP.running)return;AP.running=true;AP.stop=false;AP.links=[];p.steps.forEach(s=>{s.st='q';s.msg=''});p.done=false;draw();
  let r;try{r=await runPlan(p,hooks())}catch(e){r={ok:false,stopped:cut(e&&e.message,100)}}
  AP.running=false;AP.ask=null;p.done=true;p.note=r.ok?'✅ Finished.'+(AP.links.length?' Tap the button to finish in the other app.':''):'⏹ '+(r.stopped||'Stopped.');draw()}
 async function plan(task){if(AP.running){add('e','AUTOPILOT is still running. Tap Stop first.');return}
  if(typeof llm!=='function'){add('e','AUTOPILOT needs the Project Studio files (studio.js).');return}
  const ctx=ctxNow(),d=add('a','🤖 Planning…');
  try{const u='REQUEST: '+task+'\nToday is '+new Date().toDateString()+'.\nSAVED CONTACTS: '+(ctx.names.join(', ')||'none')+'\nFILE ACTIONS (note, mkdir, move, list): '+(ctx.files?'available':'NOT available')+'\nWEB SEARCH: '+(ctx.search?'available':'NOT available');
   const r=await llm(SYS,u,2000),p=parsePlan(r.text,ctx);
   if(d.remove)d.remove();
   if(!p.ok){add('a','🤖 '+p.error);return}
   p.steps.forEach(s=>{s.st='q'});p.ready=true;AP.plan=p;AP.card=null;AP.links=[];AP.ask=null;draw();
   if(ls.get('apc','ask')==='safe'&&!needsTap(p)&&!p.steps.some(s=>s.do==='confirm'))go()}
  catch(e){if(d.remove)d.remove();add('e','AUTOPILOT: '+cut(e&&e.message,160))}}

 /* ---- when does AUTOPILOT start? ---- */
 const ACT=/\b(open|set|text|message|call|remind|search|look up|save|note|create|make a folder|move|play|find|write|summari[sz]e|send)\b/i;
 function detect(t){t=String(t||'').trim();let m;
  if((m=t.match(/^\/autopilot\b\s*([\s\S]*)$/i)))return{kind:'run',task:m[1].trim()};
  if((m=t.match(/^(?:hey\s+)?(?:zino[,:]?\s+)?autopilot[:,]?\s+([\s\S]{3,})$/i)))return{kind:'run',task:m[1].trim()};
  const parts=t.split(/\b(?:and then|after that|afterwards|then|next)\b/i).map(x=>x.trim()).filter(x=>x.length>3);
  if(parts.length>=2&&t.length>=25&&parts.filter(x=>ACT.test(x)).length>=2&&!/\?\s*$/.test(t))return{kind:'offer',task:t};
  return null}
 function offer(t){AP.offer=add('a','','<div>This has several steps. Run it with AUTOPILOT?</div><div class=tb><button class=cbb data-ap="oyes">🤖 Yes, plan it</button><button class=cbb data-ap="ono">💬 Just answer</button></div>');AP.pending=t}

 document.addEventListener('click',e=>{const b=e.target&&e.target.closest&&e.target.closest('[data-ap]');if(!b)return;const k=b.dataset.ap;
  if(k==='run')go();
  else if(k==='cancel'){AP.plan=null;if(AP.card&&AP.card.remove)AP.card.remove();AP.card=null}
  else if(k==='stop'){AP.stop=true;if(AP.ask){const r=AP.ask.res;AP.ask=null;r(false)}}
  else if(k==='yes'||k==='no'){if(AP.ask){const r=AP.ask.res;AP.ask=null;draw();r(k==='yes')}}
  else if(k==='oyes'){const o=AP.offer;if(o&&o.remove)o.remove();plan(AP.pending)}
  else if(k==='ono'){const o=AP.offer;if(o){const u=o.previousElementSibling;if(u&&u.classList.contains('u'))u.remove();o.remove()}AP.skip=true;send(AP.pending)}});

 if(typeof window.send==='function'){const _s=window.send;
  window.send=function(text,img){try{if(mode==='z'&&!img&&typeof text==='string'&&!busy){
    if(AP.skip){AP.skip=false}
    else{const t=text.trim(),d=detect(t);
     if(d&&d.kind==='run'){$('#in').value='';add('u',t);if(!d.task)add('a','Tell me the task, for example: autopilot set an alarm for 7 then open Spotify.');else plan(d.task);return}
     if(d&&d.kind==='offer'&&ls.get('apc','ask')!=='off'){$('#in').value='';add('u',t);offer(t);return}}}}catch(e){}
   return _s.apply(this,arguments)}}

 /* ---- settings ---- */
 const d=document.createElement('details');
 d.innerHTML='<summary>🤖 AUTOPILOT</summary><label>How it runs</label><select id="apc"><option value="ask">Show the plan, then I tap Run</option><option value="safe">Run safe plans automatically (alarms, search, writing)</option><option value="off">Off for multi-step offers (the autopilot command still works)</option></select>'
  +'<div class="st">Say “autopilot: …” or a task with “then”, for example “search the best pizza near me then save it to a note then open Maps”. AUTOPILOT can set alarms, search the web, write with the AI, save notes, make or move folders, speak, remember things, and finish by opening an app, YouTube, a text, WhatsApp or a call. Texts and calls only get prepared: you always tap Send or Call yourself. It can not tap or type inside other apps yet, and once it opens another app it stops. It never deletes, pays or logs in.</div>';
 const card=document.getElementById('card2');
 if(card){const all=[].slice.call(card.querySelectorAll('details')),ph=all.find(x=>/Phone/.test(x.textContent.slice(0,16)));if(ph)card.insertBefore(d,ph);else card.appendChild(d)}
 const sel=document.getElementById('apc'),sync=()=>{if(sel)sel.value=ls.get('apc','ask')};sync();if(sel)sel.onchange=()=>ls.set('apc',sel.value);
 const st=document.getElementById('st');if(st)st.addEventListener('click',()=>setTimeout(sync,0));
 AP.detect=detect;AP.parsePlan=parsePlan;AP.runPlan=runPlan;AP.needsTap=needsTap;AP.fill=fill;AP.hooks=hooks;window.AUTOPILOT=AP;
}catch(e){if(window.zerr)window.zerr('autopilot.js: '+(e&&e.message))}})();
