const SP={cur:null,running:false,cancel:false,tr:null,stage:0,fs:{},bt:{},log:[],idea:''};
const STAGES=['Plan','Write files','Connect','Test','Fix','Done'];
const spCfg=()=>({mode:ls.get('pjm','auto'),fix:ls.get('pjf','1')==='1',words:Math.max(1000,Math.min(5000,+ls.get('pjw','5000')||5000))});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const wc=t=>(String(t).match(/\S+/g)||[]).length;
const uniq=a=>[...new Set(a)];
function slug(s){return String(s||'project').replace(/[^A-Za-z0-9 _-]/g,'').trim().replace(/\s+/g,' ').slice(0,40)||'project'}
function pjIndex(){try{return JSON.parse(ls.get('zpi','[]'))}catch(e){return[]}}
function pjSave(p){p.updated=Date.now();ls.set('zpj_'+p.id,JSON.stringify(p));
 const ix=pjIndex().filter(x=>x.id!==p.id);ix.unshift({id:p.id,name:p.name,updated:p.updated,words:p.words||0,files:Object.keys(p.files).length,summary:((p.plan&&p.plan.summary)||'').slice(0,160)});
 while(ix.length>8){const o=ix.pop();try{localStorage.removeItem('zpj_'+o.id)}catch(e){}}ls.set('zpi',JSON.stringify(ix))}
function pjLoad(id){try{return JSON.parse(ls.get('zpj_'+id,'null'))}catch(e){return null}}
function pjDelete(id){try{localStorage.removeItem('zpj_'+id)}catch(e){}ls.set('zpi',JSON.stringify(pjIndex().filter(x=>x.id!==id)));if(SP.cur&&SP.cur.id===id)SP.cur=null}
function totalWords(p){let n=0;for(const k in p.files)n+=wc(p.files[k]);return n}
function slog(m){SP.log.push(m);if(SP.log.length>30)SP.log.shift();if(window.trDraw)trDraw()}

/* Code Memory: projects + coding preferences, shared with the normal ZINO CODE chat */
function codeMemTxt(){const ix=pjIndex(),pr=ls.get('zcm','');let s='';
 if(ix.length)s+=' Code memory: the user built these projects with Project Studio: '+ix.slice(0,5).map(p=>p.name+' ('+p.files+' files)').join('; ')+'.';
 if(pr)s+=' User coding preferences: '+pr.slice(0,400)+'.';return s}
function addPref(t){const o=ls.get('zcm','');ls.set('zcm',(o?o+'; ':'')+t.trim().slice(0,200));ls.set('zcm',ls.get('zcm','').slice(-800))}

/* One AI call with retries. Works with Gemini or any OpenAI-style service. */
function llm(sysText,userText,maxTok){
 return new Promise((res,rej)=>{
  const useO=prov==='o';
  if(!N||(useO?!(N.hasKeyFor&&N.hasKeyFor('oa')):!N.hasKey()))return rej(new Error('Add your AI key in Settings first.'));
  const BK=ls.get('bk','gemini-2.5-flash-lite');let tries=0,mdl=model;
  const cap=useO?Math.min(maxTok,4096):Math.min(maxTok,8192);
  const body=useO?JSON.stringify({model:oaModel,messages:[{role:'system',content:sysText},{role:'user',content:userText}],max_tokens:cap})
   :JSON.stringify({system_instruction:{parts:[{text:sysText}]},contents:[{role:'user',parts:[{text:userText}]}],generationConfig:{maxOutputTokens:cap}});
  const fire=()=>{if(SP.cancel)return rej(new Error('Stopped'));
   const id='sp'+Date.now()+'_'+tries+'_'+Math.floor(Math.random()*1e4);
   pend[id]=r=>{if(SP.cancel)return rej(new Error('Stopped'));
    if([0,429,500,503,504].includes(r.code)&&tries<4){tries++;if(tries>=2&&!useO&&BK&&mdl!==BK)mdl=BK;slog('AI is busy, retrying…');setTimeout(fire,1500*tries);return}
    let j={};try{j=JSON.parse(r.body)}catch(e){}
    if(r.code!==200)return rej(new Error((useO?'AI':'Gemini')+' error '+r.code+((j.error&&j.error.message)?': '+String(j.error.message).slice(0,120):'')));
    let out,trunc=false;
    if(useO){const ch=(j.choices||[])[0]||{};out=String((ch.message||{}).content||'');trunc=ch.finish_reason==='length'}
    else{const cd=(j.candidates||[])[0]||{};out=((cd.content||{}).parts||[]).map(p=>p.text||'').join('');trunc=cd.finishReason==='MAX_TOKENS'}
    if(!out.trim())return rej(new Error('The AI sent an empty answer.'));
    res({text:out,trunc:trunc})};
   try{if(useO)N.askCompat(id,oaUrl,body);else N.ask(id,mdl,body)}catch(e){delete pend[id];rej(e)}};
  fire()})}

/* Pull code out of an answer that may have a code fence */
function codeOf(t){let m=t.match(/```[a-zA-Z0-9+#]*[ \t]*\n([\s\S]*?)```/);if(m)return m[1].replace(/\n$/,'');
 m=t.match(/```[a-zA-Z0-9+#]*[ \t]*\n([\s\S]*)$/);if(m)return m[1].replace(/\n$/,'');return t.trim()}

/* Connected batches: if the answer is cut off, keep going from the last lines until the file is whole */
async function genText(sysText,userText,maxTok,onBatch){
 let r=await llm(sysText,userText,maxTok),code=codeOf(r.text),b=1;const head=r.text;
 while(r.trunc&&b<4){b++;if(onBatch)onBatch(b);
  const arr=code.split('\n'),part=arr.pop();code=arr.join('\n');
  const tail=arr.slice(-24).concat([part]).join('\n');
  r=await llm(sysText,userText+'\n\nYour answer was cut off. These are the last lines you wrote (the final line may be unfinished):\n```\n'+tail+'\n```\nContinue from the start of that final line (write it again completely) and keep going until the file is finished. Output ONLY from that final line onward, in one code block.',maxTok);
  let more=codeOf(r.text);const ol=code.split('\n'),ml=more.split('\n');
  for(let k=Math.min(8,ml.length,ol.length);k>0;k--){if(ml.slice(0,k).join('\n')===ol.slice(-k).join('\n')){more=ml.slice(k).join('\n');break}}
  code=code+'\n'+more}
 return{code:code,head:head,batches:b,cut:r.trunc}}

/* Short "interface" of a file (names it offers), used as context for the next files */
function iface(path,t){const o=[],all=(re,i)=>[...t.matchAll(re)].map(m=>m[i||1]);
 if(/\.js$/.test(path)){
  const f=[...t.matchAll(/^(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(([^)]*)\)/gm)].map(m=>m[1]+'('+m[2].replace(/\s+/g,'')+')');
  const c=all(/^class\s+([A-Za-z_$][\w$]*)/gm).map(x=>'class '+x),v=all(/^(?:const|let|var)\s+([A-Za-z_$][\w$]*)/gm);
  const ids=uniq([...t.matchAll(/getElementById\(['"]([^'"]+)['"]\)|querySelector\(['"]#([\w-]+)['"]\)/g)].map(m=>m[1]||m[2]));
  if(f.length)o.push('functions: '+f.slice(0,14).join(', '));if(c.length)o.push(c.slice(0,6).join(', '));
  if(v.length)o.push('globals: '+v.slice(0,14).join(', '));if(ids.length)o.push('uses ids: '+ids.slice(0,12).map(x=>'#'+x).join(' '))}
 else if(/\.css$/.test(path)){o.push('classes: '+uniq(all(/\.([A-Za-z_][\w-]*)/g)).slice(0,25).map(x=>'.'+x).join(' '))}
 else if(/\.html?$/.test(path)){const ids=all(/\sid=["']([^"']+)["']/g).map(x=>'#'+x),s=all(/<script[^>]+src=["']([^"']+)["']/g),l=all(/<link[^>]+href=["']([^"']+)["']/g);
  o.push('ids: '+ids.slice(0,25).join(' '));if(s.length)o.push('scripts: '+s.join(', '));if(l.length)o.push('css: '+l.join(', '))}
 return o.join(' | ').slice(0,600)}
const ARCH_SYS=`You are the AI Project Architect for ZINO CODE. Plan a small multi-file web project that runs when index.html is opened: HTML, CSS and plain JavaScript only, no libraries, no modules (no import or export), no network, no images from the internet. Reply with ONLY one JSON object and nothing else:
{"name":"short project name","summary":"one sentence","entry":"index.html","contracts":"bullet list of the shared names: global functions and objects, DOM ids, CSS classes, constants, and which file owns each","files":[{"path":"index.html","purpose":"what it contains","deps":["other paths it relies on"],"words":150}],"notes":"anything else"}
Rules: 3 to 8 files. Use short lowercase paths like index.html, style.css, game.js (a folder like js/ is fine). index.html must be the first file and must link every css and js file with relative paths in the right load order (css in head, scripts at the end of body). All scripts share one global scope, so every name has exactly one owner file. Give each responsibility its own file. Give every file a realistic word count. Keep the total under the given limit and every file under 1200 words.`;
const ARCH_UPD=`You are the AI Project Architect updating an existing web project. You get the current files with their interfaces and a change request. Reply with ONLY one JSON object: {"summary":"what changes","contracts":"updated shared names if any","files":[{"path":"...","action":"modify or create","purpose":"what changes or what the new file contains","deps":["paths"],"words":300}]}. List ONLY files that must change or be created (max 5). If you create a new js or css file, also list index.html as modify so it links the new file. Keep existing names working.`;
const GAME_RULES='A phone-friendly game: one <canvas> that fills the screen (resize on load), a requestAnimationFrame loop with delta time, touch AND keyboard controls (on-screen buttons or tap/swipe for phones), score, lives or game over, a restart button, a start screen, and a high score in localStorage inside try/catch. Split the code by responsibility (for example config, input, entities, game logic, rendering/ui).';
const WEB_RULES='A phone-friendly web app or page with a clean responsive design, split into index.html, style.css and one or more JavaScript files by responsibility.';
const FILE_SYS=`You write ONE file of a multi-file web project. Output ONLY the complete file in a single code block (language tag, then the code). No explanation before or after. The code must be complete and working: no placeholders, no TODOs, no "..." shortcuts. Follow the project contracts exactly and use the exact names given in the context.`;
const FIX_SYS=`You are the Self-Debugger for a multi-file web project. You get runtime errors and one file to fix. Find the real cause and return the whole corrected file. Never delete features just to hide an error. Use the exact names from the contracts and the other files.`;
const HINT=p=>/\.html?$/.test(p)?'Link every CSS and JS file of the project with relative paths (css in head, scripts at the end of body, no type=module). Give every element the JavaScript needs a clear id. Include the viewport meta tag.'
 :/\.css$/.test(p)?'Style only classes and ids that exist in index.html. Phone-friendly and responsive.'
 :'Plain JavaScript, no import or export. All files share one global scope: never redeclare names owned by other files, and use the exact names from the contracts and the HTML ids. The scripts load at the end of body, so the DOM already exists.';

function parsePlan(t,limit,upd,existing){let o=null;const a=t.indexOf('{'),b=t.lastIndexOf('}');if(a<0||b<=a)return null;
 try{o=JSON.parse(t.slice(a,b+1))}catch(e){return null}
 if(!o||!Array.isArray(o.files))return null;const seen={},files=[];
 for(const f of o.files){const p=String(f.path||'').trim().replace(/\\/g,'/').replace(/^\.?\//,'');
  if(!/^[A-Za-z0-9_\-./]{1,60}\.(html|css|js|json|md|txt|svg)$/i.test(p)||p.includes('..')||seen[p])continue;seen[p]=1;
  let act=f.action==='modify'?'modify':'create';if(upd)act=existing&&existing[p]!=null?'modify':'create';
  files.push({path:p,purpose:String(f.purpose||'').slice(0,200),deps:(Array.isArray(f.deps)?f.deps:[]).map(String).slice(0,6),words:Math.max(60,Math.min(1200,+f.words||250)),action:act})}
 if(!upd){const i=files.findIndex(f=>f.path==='index.html');if(i>0)files.unshift(files.splice(i,1)[0]);else if(i<0)files.unshift({path:'index.html',purpose:'Page structure that links all files',deps:[],words:200,action:'create'})}
 files.splice(upd?5:8);if(!files.length)return null;
 const sum=files.reduce((s,f)=>s+f.words,0);if(sum>limit){const k=limit/sum;files.forEach(f=>f.words=Math.max(60,Math.round(f.words*k)))}
 return{name:slug(o.name||''),summary:String(o.summary||'').slice(0,300),entry:'index.html',contracts:String(o.contracts||'').slice(0,1500),notes:String(o.notes||'').slice(0,300),files:files}}

async function architect(p,req){const cfg=spCfg();let sysT,u;
 if(req){sysT=ARCH_UPD;u='CHANGE REQUEST: '+req+'\nCURRENT PROJECT: '+p.name+' - '+((p.plan&&p.plan.summary)||'')+'\nCONTRACTS: '+((p.plan&&p.plan.contracts)||'')+'\nFILES:\n'+Object.keys(p.files).map(k=>'- '+k+' ('+wc(p.files[k])+' words) => '+(p.iface[k]||'')).join('\n')+'\nWORD LIMIT FOR THE WHOLE PROJECT: '+cfg.words+' (now '+totalWords(p)+')'}
 else{sysT=ARCH_SYS;u='IDEA: '+p.idea+'\nTYPE: '+(p.kind==='game'?GAME_RULES:WEB_RULES)+'\nWORD LIMIT FOR THE WHOLE PROJECT: '+cfg.words+(ls.get('zcm','')?'\nUSER PREFERENCES: '+ls.get('zcm','').slice(0,300):'')}
 let plan=null;
 for(let t=0;t<2&&!plan;t++){const r=await llm(sysT,u+(t?'\nYour last answer was not valid JSON. Return ONLY the JSON object.':''),3000);plan=parsePlan(r.text,cfg.words,!!req,p.files)}
 if(!plan)throw new Error('I could not plan that. Try describing it a bit differently.');
 if(req){const old=p.plan||{};plan.name=p.name;plan.summary=(old.summary||'')+' + '+plan.summary;plan.contracts=plan.contracts||old.contracts||'';plan.entry=old.entry||'index.html'}
 else p.name=plan.name||p.name;
 p.plan=plan;SP.stage=1;slog('Plan ready: '+plan.files.length+' file'+(plan.files.length>1?'s':'')+(req?' to change':''))}

function buildOrder(files){const idx=files.filter(f=>f.path==='index.html'),css=files.filter(f=>/\.css$/.test(f.path)),
 rest=files.filter(f=>!idx.includes(f)&&!css.includes(f)),out=[],done=new Set(idx.concat(css).map(f=>f.path));let left=rest.slice(),g=0;
 while(left.length&&g++<20){const nx=left.filter(f=>f.deps.every(d=>done.has(d)||!left.some(x=>x.path===d)));const pick=nx.length?nx:[left[0]];
  pick.forEach(f=>{out.push(f);done.add(f.path);left=left.filter(x=>x!==f)})}
 return idx.concat(css,out)}

function fileCtx(p,f){const pl=p.plan;let used=0;const take=(s,n)=>{s=String(s);const k=Math.min(s.length,n);if(used+k>14000)return null;used+=k;return s.length>n?s.slice(0,n)+'\n/* ...cut for length... */':s};
 let u='PROJECT: '+p.name+' - '+pl.summary+'\nCONTRACTS (shared names, follow exactly):\n'+(pl.contracts||'(none)')+'\nFILES IN THE PROJECT:\n'+pl.files.map(x=>'- '+x.path+': '+x.purpose).join('\n')+'\n';
 const ifs=Object.keys(p.iface).filter(k=>k!==f.path).map(k=>k+' => '+p.iface[k]);if(ifs.length)u+='ALREADY WRITTEN (their interfaces):\n'+ifs.join('\n')+'\n';
 const rel=[];if(p.files['index.html']&&f.path!=='index.html')rel.push('index.html');f.deps.forEach(d=>{if(p.files[d]!=null&&!rel.includes(d)&&d!==f.path)rel.push(d)});
 for(const k of rel){const t=take(p.files[k],5500);if(t!==null)u+='\n=== FULL TEXT OF '+k+' ===\n'+t+'\n'}
 if(f.action==='modify'&&p.files[f.path]!=null)u+='\n=== CURRENT '+f.path+' (apply the change and return the COMPLETE new file) ===\n'+take(p.files[f.path],9000)+'\n';
 const pr=ls.get('zcm','');if(pr)u+='\nUSER PREFERENCES: '+pr.slice(0,300)+'\n';
 return u+'\nNOW WRITE: '+f.path+' - '+f.purpose+'\nTarget length: about '+f.words+' words of code (never pad, never leave placeholders).\n'+HINT(f.path)}

async function buildAll(p){const cfg=spCfg();SP.stage=1;p.plan.files.forEach(f=>{SP.fs[f.path]='wait'});
 for(const f of buildOrder(p.plan.files)){
  if(SP.cancel)throw new Error('Stopped');
  if(totalWords(p)>cfg.words*1.15&&f.path!=='index.html'&&p.files[f.path]==null){SP.fs[f.path]='skip';slog('Word limit reached, skipped '+f.path);continue}
  SP.fs[f.path]='run';SP.bt[f.path]=1;trDraw();await sleep(500);
  try{const r=await genText(FILE_SYS,fileCtx(p,f),8000,b=>{SP.bt[f.path]=b;trDraw()});
   p.files[f.path]=r.code;p.iface[f.path]=iface(f.path,r.code);p.words=totalWords(p);SP.fs[f.path]=r.cut?'warn':'done';if(r.cut)slog('⚠ '+f.path+' may be cut off');pjSave(p)}
  catch(e){if(e.message==='Stopped')throw e;SP.fs[f.path]='err';slog('⚠ '+f.path+': '+e.message)}
  trDraw()}}

/* Generation Progress Tracker: one live card in the chat */
function trDraw(){const p=SP.cur;if(!p)return;
 if(!SP.tr||!document.body.contains(SP.tr)){SP.tr=add('a','');SP.tr.classList.add('trk')}
 const pl=p.plan,fl=pl?pl.files:[],done=fl.filter(f=>SP.fs[f.path]==='done').length,st=SP.stage,nf=Object.keys(p.files).length;
 let pct=0;if(st>=1)pct+=10;if(fl.length)pct+=Math.round(55*done/fl.length);if(st>=3)pct+=10;if(st>=4)pct+=15;if(st>=5)pct=100;pct=Math.min(100,pct);
 const ic={wait:'⏳',run:'✍️',done:'✅',err:'⚠️',warn:'⚠️',skip:'⏭'};
 let h='<div><b>🏗 '+esc(p.name)+'</b></div><div class=tl>'+(SP.running?'Stage '+(Math.min(st,5)+1)+' of 6: '+STAGES[Math.min(st,5)]:(st>=5?'✅ Finished':(nf?'⏹ Stopped':'Plan')))+'</div><div class=pbar><i style="width:'+pct+'%"></i></div>';
 if(fl.length)h+='<div class=tf>'+fl.map(f=>(ic[SP.fs[f.path]||'wait'])+' '+esc(f.path)+(p.files[f.path]!=null?' · '+wc(p.files[f.path])+'w':'')+(SP.fs[f.path]==='run'&&SP.bt[f.path]>1?' · part '+SP.bt[f.path]:'')+(nf===0&&!SP.running?'<br><span class=tl>'+esc(f.purpose)+'</span>':'')).join('<br>')+'</div>';
 h+='<div class=tl>Words: '+(p.words||0).toLocaleString()+' / '+spCfg().words.toLocaleString()+' · Files: '+nf+'</div>';
 if(SP.log.length)h+='<div class=tl>'+SP.log.slice(-4).map(esc).join('<br>')+'</div>';
 const bt=[];
 if(SP.running)bt.push(['stop','⏹ Stop']);
 else if(nf){bt.push(['play','▶ Play'],['export','📦 Export'],['copy','📋 Copy all'],['test','🐞 Re-test'],['add','➕ Add feature']);if(p.exported)bt.push(['folder','📁 Open folder']);if(p.errors&&p.errors.length&&!spCfg().fix)bt.unshift(['fix','🔧 Fix errors'])}
 else if(pl)bt.push(['build','🏗 Build this plan']);
 if(bt.length)h+='<div class=tb>'+bt.map(b=>'<button class=cbb data-st="'+b[0]+'">'+b[1]+'</button>').join('')+'</div>';
 SP.tr.innerHTML=h;$('#log').scrollTop=1e9}

function spBegin(p){SP.running=true;SP.cancel=false;SP.fs={};SP.bt={};SP.log=[];SP.stage=0;SP.tr=null;SP.cur=p;trDraw()}
function spEnd(p){SP.running=false;SP.cancel=false;if(p&&!p.temp&&Object.keys(p.files).length){p.words=totalWords(p);pjSave(p)}trDraw()}
async function startProject(idea,kind,planOnly){
 if(SP.running){add('e','Project Studio is already working. Say /stop to cancel.');return}
 const p={id:'p'+Date.now().toString(36),name:slug(idea.slice(0,30)),kind:kind||'web',idea:idea,files:{},iface:{},words:0,plan:null,created:Date.now()};spBegin(p);
 try{slog('Planning the project…');await architect(p,null);if(planOnly){SP.stage=0;slog('Plan ready. Tap Build to start.')}else{await buildAll(p);await runFinish(p)}}
 catch(e){slog('⚠ '+(e.message==='Stopped'?'Stopped.':e.message))}
 spEnd(p)}
async function continueBuild(){const p=SP.cur;if(!p||!p.plan||SP.running)return;spBegin(p);
 try{await buildAll(p);await runFinish(p)}catch(e){slog('⚠ '+(e.message==='Stopped'?'Stopped.':e.message))}spEnd(p)}
async function updateProject(req){const p=SP.cur;
 if(!p||!Object.keys(p.files).length){add('a','I need a project first. Say /game or /project with your idea, or /open one from /memory.');return}
 if(SP.running){add('e','Project Studio is already working. Say /stop to cancel.');return}
 spBegin(p);p.idea=req;
 try{slog('Planning the change…');await architect(p,req);await buildAll(p);await runFinish(p)}catch(e){slog('⚠ '+(e.message==='Stopped'?'Stopped.':e.message))}spEnd(p)}
const nrm=s=>String(s).split('?')[0].split('#')[0].replace(/^\.?\//,'');
const isUrl=s=>/^(?:[a-z]+:|\/\/|data:)/i.test(s);
const entryOf=p=>(p.plan&&p.plan.entry&&p.files[p.plan.entry]!=null)?p.plan.entry:'index.html';

/* Code integration: link every file into index.html and check that the pieces fit */
function wire(p){const out=[],e=entryOf(p);let h=p.files[e];if(h==null)return out;
 const refd=new Set([...h.matchAll(/(?:src|href)=["']([^"']+)["']/gi)].map(m=>nrm(m[1])));
 const inPlan=k=>p.plan&&p.plan.files.some(f=>f.path===k),paths=Object.keys(p.files).filter(k=>k!==e);
 const ordered=(p.plan?p.plan.files.map(f=>f.path):[]).filter(k=>paths.includes(k)).concat(paths.filter(k=>!inPlan(k)));
 for(const k of ordered){if(refd.has(k)||refd.has(k.split('/').pop()))continue;
  if(/\.css$/.test(k)){h=/<\/head>/i.test(h)?h.replace(/<\/head>/i,()=>'<link rel="stylesheet" href="'+k+'">\n</head>'):'<link rel="stylesheet" href="'+k+'">\n'+h;out.push(k)}
  else if(/\.js$/.test(k)){h=/<\/body>/i.test(h)?h.replace(/<\/body>/i,()=>'<script src="'+k+'"></script>\n</body>'):h+'\n<script src="'+k+'"></script>';out.push(k)}}
 if(out.length){p.files[e]=h;p.iface[e]=iface(e,h)}return out}
function staticIssues(p){const out=[],f=p.files,e=entryOf(p),h=f[e],js=Object.keys(f).filter(k=>/\.js$/.test(k));
 if(h==null){out.push({text:'There is no index.html',files:[]});return out}
 for(const m of h.matchAll(/(?:src|href)=["']([^"']+)["']/gi)){const r=m[1];if(isUrl(r)||r[0]==='#')continue;const k=nrm(r);
  if(f[k]==null&&!Object.keys(f).some(x=>x.split('/').pop()===k.split('/').pop())&&!/\.(png|jpg|jpeg|gif|ico|webp|mp3|wav|ogg)$/i.test(k))out.push({text:e+' links to "'+r+'" but that file does not exist',files:[e]})}
 const ids=new Set();Object.keys(f).filter(k=>/\.html?$/.test(k)).forEach(k=>{for(const m of f[k].matchAll(/\sid=["']([^"']+)["']/g))ids.add(m[1])});
 js.forEach(k=>{for(const m of f[k].matchAll(/\.id\s*=\s*['"]([^'"]+)['"]|setAttribute\(\s*['"]id['"]\s*,\s*['"]([^'"]+)['"]|id=\\?["']([\w-]+)\\?["']/g))ids.add(m[1]||m[2]||m[3])});
 for(const k of js){const miss=uniq([...f[k].matchAll(/getElementById\(['"]([^'"]+)['"]\)|querySelector\(['"]#([\w-]+)['"]\)/g)].map(m=>m[1]||m[2])).filter(i=>!ids.has(i));
  if(miss.length)out.push({text:k+' looks for #'+miss.slice(0,4).join(', #')+' but no element has that id',files:[k]})}
 const own={};js.forEach(k=>{for(const m of f[k].matchAll(/^(?:const|let|class)\s+([A-Za-z_$][\w$]*)/gm))(own[m[1]]=own[m[1]]||[]).push(k)});
 for(const n in own){const u=uniq(own[n]);if(u.length>1)out.push({text:'"'+n+'" is declared in '+u.join(' and ')+' (a name can only have one owner)',files:u})}
 return out.slice(0,8)}
function bundle(p){const f=p.files;let h=f[entryOf(p)]!=null?f[entryOf(p)]:'<!doctype html><html><head></head><body></body></html>';
 const find=r=>{const k=nrm(r);if(f[k]!=null)return k;const b=k.split('/').pop();return Object.keys(f).find(x=>x.split('/').pop()===b)||null};
 h=h.replace(/<link\b[^>]*>/gi,m=>{if(!/stylesheet/i.test(m))return m;const hm=m.match(/href=["']([^"']+)["']/i),k=hm&&!isUrl(hm[1])?find(hm[1]):null;return k?'<style>\n'+f[k]+'\n</style>':m});
 h=h.replace(/<script\b([^>]*?)src=["']([^"']+)["']([^>]*)>\s*<\/script>/gi,(m,a,s)=>{const k=isUrl(s)?null:find(s);return k?'<script data-f="'+k+'">\n'+f[k].replace(/<\/script/gi,'<\\/script')+'\n</script>':m});
 return h}

/* Self-Debugger: run the project in a hidden sandbox, poke it, collect errors, fix, repeat */
const STG='<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; img-src data: blob: https:; media-src data: blob:; font-src data:; frame-src \'none\'; child-src \'none\'; object-src \'none\'; base-uri \'none\'; form-action \'none\'; connect-src \'none\'">';
function pokeFn(){setTimeout(function(){try{var ev=function(t,k){try{var e=new KeyboardEvent(t,{key:k,code:k===' '?'Space':k,bubbles:true});document.dispatchEvent(e);window.dispatchEvent(e)}catch(x){}};
 ['ArrowLeft','ArrowRight','ArrowUp','ArrowDown',' ','Enter'].forEach(function(k){ev('keydown',k);ev('keyup',k)});
 var els=document.querySelectorAll('button,[onclick],canvas');for(var i=0;i<els.length&&i<14;i++){try{var r=els[i].getBoundingClientRect(),o={bubbles:true,clientX:r.left+r.width/2,clientY:r.top+r.height/2};['mousedown','mouseup','click'].forEach(function(t){els[i].dispatchEvent(new MouseEvent(t,o))})}catch(x){}}}catch(x){}},900)}
function STB(debug){return '<script>try{delete window.ZinoNative}catch(e){}try{window.ZinoNative=undefined}catch(e){}(function(){var s=function(a){return Array.prototype.map.call(a,function(x){try{return typeof x==="string"?x:JSON.stringify(x)}catch(e){return String(x)}}).join(" ")};var p=function(k,v){parent.postMessage({zr:1,k:k,v:v},"*")};console.log=function(){p("log",s(arguments))};console.info=console.log;console.warn=function(){p("warn",s(arguments))};console.error=function(){p("err",s(arguments))};window.alert=function(m){p("log","alert: "+m)};window.prompt=function(m,d){return d||""};window.confirm=function(){return true};window.onerror=function(m,u,l){p("err",m+(l?" (line "+l+")":""));return true};window.addEventListener("unhandledrejection",function(e){p("err","Promise error: "+(e.reason&&e.reason.message||e.reason))})})();'+(debug?'('+pokeFn.toString()+')();':'')+'</script>'}
function injectBoot(h,debug){const a=STG+STB(debug);if(/<head[^>]*>/i.test(h))return h.replace(/<head[^>]*>/i,m=>m+a);if(/<html[^>]*>/i.test(h))return h.replace(/<html[^>]*>/i,m=>m+'<head>'+a+'</head>');return '<!doctype html><html><head>'+a+'</head><body>'+h+'</body></html>'}
function ranges(h){const out=[],re=/<script data-f="([^"]+)">\n/g;let m;while((m=re.exec(h))){const s=m.index+m[0].length,st=h.slice(0,s).split('\n').length,en=h.indexOf('</script>',s);out.push({path:m[1],a:st,b:st+h.slice(s,en).split('\n').length-1})}return out}
function testRun(p,ms){return new Promise(res=>{const html=injectBoot(bundle(p),true),rng=ranges(html),errs=[];
 const f=document.createElement('iframe');f.setAttribute('sandbox','allow-scripts');f.style.cssText='position:fixed;left:0;top:0;width:360px;height:640px;opacity:.01;pointer-events:none;border:0;z-index:-1';
 const on=e=>{const d=e.data;if(d&&d.zr&&e.source===f.contentWindow&&d.k==='err'&&!/ResizeObserver/.test(d.v))errs.push(String(d.v).slice(0,300))};
 window.addEventListener('message',on);document.body.appendChild(f);f.srcdoc=html;
 setTimeout(()=>{window.removeEventListener('message',on);f.remove();res({errors:uniq(errs).slice(0,8),ranges:rng})},ms||3500)})}
async function fixRound(p,res,iss){const rng=res.ranges||[],cand=[];
 res.errors.forEach(e=>{const m=e.match(/\(line (\d+)\)/);if(m){const r=rng.find(x=>+m[1]>=x.a&&+m[1]<=x.b);if(r)cand.push(r.path)}Object.keys(p.files).forEach(k=>{if(e.includes(k))cand.push(k)})});
 iss.forEach(i=>(i.files||[]).forEach(k=>cand.push(k)));
 let pick=uniq(cand).filter(k=>p.files[k]!=null);
 if(!pick.length)pick=Object.keys(p.files).filter(k=>/\.js$/.test(k)).sort((a,b)=>wc(p.files[b])-wc(p.files[a])).slice(0,1);
 if(!pick.length)pick=Object.keys(p.files).slice(0,1);pick=pick.slice(0,2);
 const errTxt=res.errors.concat(iss.map(i=>i.text)).slice(0,10).map((x,i)=>(i+1)+'. '+x).join('\n');
 for(const k of pick){if(SP.cancel)throw new Error('Stopped');
  let u='ERRORS FOUND WHEN RUNNING THE PROJECT:\n'+errTxt+'\n\nPROJECT CONTRACTS:\n'+((p.plan&&p.plan.contracts)||'(none)')+'\nOTHER FILES:\n'+Object.keys(p.files).filter(x=>x!==k).map(x=>'- '+x+' => '+(p.iface[x]||'')).join('\n');
  if(k!=='index.html'&&p.files['index.html'])u+='\n\n=== index.html ===\n'+p.files['index.html'].slice(0,5500);
  u+='\n\n=== '+k+' (the file to fix) ===\n'+p.files[k]+'\n\nReturn: first line "FIX: <one short sentence about what you changed>", then the COMPLETE corrected '+k+' in ONE code block. Keep everything that already works. Do not shorten the file.';
  slog('Fixing '+k+'…');const r=await genText(FIX_SYS,u,8000,null),fx=(r.head.match(/FIX:\s*(.+)/)||[])[1];
  if(wc(p.files[k])>80&&wc(r.code)<wc(p.files[k])*0.6){slog('The fix for '+k+' looked incomplete, so I kept the old file.');continue}
  p.files[k]=r.code;p.iface[k]=iface(k,r.code);slog('🔧 '+k+': '+(fx||'fixed').slice(0,90))}
 p.words=totalWords(p);if(!p.temp)pjSave(p)}
async function testAndFix(p){const cfg=spCfg();SP.stage=3;slog('Testing: running the project…');trDraw();
 let res=await testRun(p),iss=staticIssues(p),n=0;
 while((res.errors.length||iss.length)&&n<3){if(!cfg.fix&&!SP.forceFix)break;if(SP.cancel)throw new Error('Stopped');
  SP.stage=4;n++;slog('Self-Debugger round '+n+': '+(res.errors.length+iss.length)+' problem(s)');trDraw();
  await fixRound(p,res,iss);wire(p);SP.stage=3;trDraw();res=await testRun(p);iss=staticIssues(p)}
 SP.forceFix=false;p.errors=res.errors.concat(iss.map(i=>i.text));return p.errors}
async function runFinish(p){SP.stage=2;slog('Connecting the files…');trDraw();const w=wire(p);if(w.length)slog('Linked into index.html: '+w.join(', '));await sleep(300);
 await testAndFix(p);SP.stage=5;p.words=totalWords(p);const e=p.errors||[];slog(e.length?'⚠ '+e.length+' problem(s) left: '+e[0].slice(0,80):'✅ Ran clean with no errors.')}
async function retest(){const p=SP.cur;if(!p||SP.running)return;spBegin(p);SP.stage=2;
 try{wire(p);await testAndFix(p);SP.stage=5;slog((p.errors||[]).length?'⚠ '+p.errors.length+' problem(s) left':'✅ Ran clean with no errors.')}catch(e){slog('⚠ '+(e.message==='Stopped'?'Stopped.':e.message))}spEnd(p)}
async function debugSnippet(raw){if(SP.running){add('e','Project Studio is busy. Say /stop first.');return}
 const code=codeOf(raw),html=/<\/?(html|body|script|div|canvas|style)\b/i.test(code);
 const p={id:'p'+Date.now().toString(36),name:'Debug check',kind:'web',idea:'debug',temp:true,iface:{},words:0,plan:{summary:'Pasted code',contracts:'',entry:'index.html',files:[]},
  files:html?{'index.html':code}:{'index.html':'<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body>\n</body></html>','main.js':code}};
 spBegin(p);SP.stage=2;try{wire(p);SP.forceFix=true;await testAndFix(p);SP.stage=5}catch(e){slog('⚠ '+(e.message==='Stopped'?'Stopped.':e.message))}spEnd(p);
 const out=html?p.files['index.html']:p.files['main.js'],er=p.errors||[];
 add('a','',fmt((er.length?'I found problems I could not fully fix:\n'+er.slice(0,3).join('\n'):'✅ It runs without errors.')+'\n\nHere is the checked code:\n```'+(html?'html':'js')+'\n'+out+'\n```'))}
async function exportCur(){const p=SP.cur;if(!p||!Object.keys(p.files).length){add('a','Nothing to export yet. Build a project first with /game or /project.');return}
 if(!N||!N.fileOp||!N.filesAllowed){slog('Export needs the newest app version.');return}
 if(!N.filesAllowed()){N.filesAsk();slog('Allow file access, then tap Export again.');return}
 const nm=slug(p.name),W=(k,c)=>JSON.parse(N.fileOp(JSON.stringify({op:'proj_write',project:nm,file:k,content:c})));let n=0;
 try{for(const k of Object.keys(p.files)){const r=W(k,p.files[k]);if(!r.ok){slog('⚠ '+r.msg);return}n++}
  W('README.md','# '+p.name+'\n\n'+((p.plan&&p.plan.summary)||'')+'\n\nOpen index.html in a web browser to run it.\nBuilt with ZINO CODE Project Studio.\n\nFiles:\n'+Object.keys(p.files).map(k=>'- '+k).join('\n')+'\n');
  const z=JSON.parse(N.fileOp(JSON.stringify({op:'proj_zip',project:nm})));if(!z.ok){slog('⚠ '+z.msg);return}
  p.exported=nm;if(!p.temp)pjSave(p);slog('📁 Saved '+n+' files to Documents/ZINO Projects/'+nm);trDraw();N.fileOp(JSON.stringify({op:'proj_share',project:nm}))}
 catch(e){slog('⚠ Export failed: '+e.message)}}
function playCur(){const p=SP.cur;if(!p||!Object.keys(p.files).length){add('a','Nothing to play yet. Build a project first.');return}wire(p);CB.push({lang:'html',code:bundle(p)});runCode(CB.length-1)}
function copyAll(btn){const p=SP.cur;if(!p)return;const old=btn.textContent;CB.push({lang:'',code:Object.keys(p.files).map(k=>'// ===== '+k+' =====\n'+p.files[k]).join('\n\n')});copyCode(CB.length-1,btn);setTimeout(()=>{btn.textContent=old},1700)}

/* Code Memory screens */
function openById(id){const p=pjLoad(id);if(!p){add('e','I could not open that project.');return}SP.cur=p;SP.fs={};SP.bt={};SP.tr=null;SP.stage=5;SP.running=false;SP.log=['Opened from Code Memory.'];(p.plan?p.plan.files:[]).forEach(f=>{SP.fs[f.path]=p.files[f.path]!=null?'done':'wait'});trDraw()}
function showMemory(){const ix=pjIndex(),pr=ls.get('zcm','');let h='<div><b>🧠 Code Memory</b></div>';
 if(!ix.length)h+='<div class=tl>No projects yet. Try: /game a space shooter</div>';
 ix.forEach(x=>{h+='<div class=tf>'+esc(x.name)+' · '+x.files+' files · '+(x.words||0)+'w</div><div class=tl>'+esc(x.summary||'')+'</div><div class=tb><button class=cbb data-st="open:'+x.id+'">Open</button><button class=cbb data-st="del:'+x.id+'">Delete</button></div>'});
 h+='<div class=tl>Coding preferences: '+(pr?esc(pr):'none yet. Say /remember I like pixel art')+'</div>';add('a','',h).classList.add('trk')}

/* Automatic activation: abilities start by themselves when your message fits (the old / commands still work) */
const HELP='🏗 Project Studio starts by itself in ZINO CODE:\n• Say what to build: “make me a space shooter game” → Game Studio\n• “plan an app for my homework” → the Architect makes a plan first\n• Paste code with an error, or say “my game keeps crashing” → Self-Debugger\n• “add a pause button to it” → updates your project\n• “play it” · “export it” · “my projects” · “continue my snake game”\n• “remember that I like pixel art” → Code Memory\n• “stop” cancels a build\n(The old / commands still work.)';
const pjMode=()=>{const m=spCfg().mode;return m==='cmd'?'ask':m};
const recentProj=()=>{const p=SP.cur;return p&&p.files&&Object.keys(p.files).length&&!p.temp&&(Date.now()-(p.updated||p.created||0)<7200000)?p:null};
const REF='(?:it|this|that|the game|my game|the project|my project|the app|my app|the page|my page|the site|the website)';
const GAMEW=/\b(game|platformer|shooter|snake|tetris|pong|flappy|rpg|clicker|puzzle|maze|racing|racer|tycoon|arcade|runner|breakout|minesweeper|trivia)\b/i;
const BIGASK=t=>t.length>=20&&/\b(make|build|create|code|write|design|develop|program|generate)\b/i.test(t)&&/\b(game|app|website|web ?site|web ?page|platformer|snake|tetris|pong|flappy|calculator|to-?do|quiz|shooter|rpg|clicker|puzzle|dashboard|portfolio|landing page|chat ?bot|project|tool|simulator|tycoon|maze)\b/i.test(t)&&!/^(how|why|what|can you explain|explain|help me understand)\b/i.test(t);
const PLANASK=t=>t.length>=18&&/\b(plan|outline|architect|blueprint)\b/i.test(t)&&/\b(game|app|website|web ?site|project|program|tool|bot)\b/i.test(t)&&!/^(how|why|what|explain)\b/i.test(t);
const BROKEN=new RegExp('\\b'+REF+'\\b[^.?!]{0,30}\\b(broken|crash\\w*|bug\\w*|error\\w*|doesn\'?t work|not working|isn\'?t working|won\'?t (start|run|load|work)|freez\w*|stuck|blank|black screen)\\b|\\b(fix|debug|test)\\b[^.?!]{0,15}\\b'+REF+'\\b','i');
const EXPORTRE=/\b(export|download|zip|share|send)\b[^.?!]{0,40}\b(project|game|app|files?|code|it|this|that|everything)\b|\b(give|get) me (the|all the|my) files\b|\bsave (it|the game|the project) to my phone\b/i;
const PLAYRE=new RegExp('^(?:please\\s+|ok\\s+|now\\s+)?(?:play|run|launch|start|open|test|try)\\b[^.?!]{0,25}\\b'+REF+'\\b','i');
const ADDRE=new RegExp('^(?:(?:also|now|then|ok|can you|could you|please)\\s+)*(?:add|make|change|remove|update|give|put|increase|decrease|speed up|slow down)\\b[^.?!]*\\b'+REF+'\\b','i');
const isCodeLine=l=>/[{};]|=>|\bfunction\b|\bconst\b|\blet\b|<\/?\w+[^>]*>|^\s*(def|class|import|if|for|while)\b/.test(l);
function pastedCode(t){const f=t.match(/```[a-zA-Z0-9+#]*[ \t]*\n[\s\S]*?```/);if(f)return codeOf(f[0]);
 const L=t.split('\n');if(L.length<4)return null;const hit=L.filter(isCodeLine).length;if(hit<Math.ceil(L.length*0.5))return null;
 const i=L.findIndex(isCodeLine);return L.slice(Math.max(0,i)).join('\n')}
function confirmBox(q,fn){SP.act=fn;SP.offer=add('a','','<div>'+q+'</div><div class=tb><button class=cbb data-st="do">✅ Yes</button><button class=cbb data-st="ans">💬 Just answer</button></div>')}
function startBuild(t,kind){if(pjMode()==='auto')startProject(t,kind);else{SP.idea=t;SP.offer=add('a','','<div>This looks like a project. Want me to build it with Project Studio?</div><div class=tb><button class=cbb data-st="go:web">🏗 Build project</button><button class=cbb data-st="go:game">🎮 As a game</button><button class=cbb data-st="ans">💬 Just answer</button></div>')}}
function studioCmd(t){if(pjMode()==='off')return false;let m;const echo=()=>{$('#in').value='';add('u',t)};
 /* old slash commands (shortcuts) */
 if(/^\/(help|studio)\s*$/i.test(t)){echo();add('a',HELP);return true}
 if(/^\/(game|project|build|architect|add)\s*$/i.test(t)){echo();add('a','Add your idea after the command, for example: /game a space shooter');return true}
 if((m=t.match(/^\/game\s+([\s\S]{3,})$/i))){echo();startProject(m[1].trim(),'game');return true}
 if((m=t.match(/^\/(?:project|build)\s+([\s\S]{3,})$/i))){echo();startProject(m[1].trim(),'web');return true}
 if((m=t.match(/^\/architect\s+([\s\S]{3,})$/i))){echo();startProject(m[1].trim(),'web',true);return true}
 if((m=t.match(/^\/(?:add|update|change)\s+([\s\S]{3,})$/i))){echo();updateProject(m[1].trim());return true}
 if(/^\/stop\s*$/i.test(t)){echo();if(SP.running){SP.cancel=true;slog('Stopping…')}else add('a','Nothing is running.');return true}
 if(/^\/(export|share)\s*$/i.test(t)){echo();exportCur();return true}
 if(/^\/play\s*$/i.test(t)){echo();playCur();return true}
 if((m=t.match(/^\/(?:debug|test|fix)\b\s*([\s\S]*)$/i))){echo();if(m[1].trim().length>20)debugSnippet(m[1]);else if(recentProj()){SP.forceFix=true;retest()}else add('a','Build a project first, or paste code after /debug.');return true}
 if(/^\/(memory|projects)\s*$/i.test(t)){echo();showMemory();return true}
 if((m=t.match(/^\/open\s+(.+)$/i))){echo();const x=pjIndex().find(i=>i.name.toLowerCase().includes(m[1].trim().toLowerCase()));if(x)openById(x.id);else add('a','I could not find that project. Say “my projects” to see them.');return true}
 if((m=t.match(/^\/remember\s+(.{3,200})$/i))){echo();addPref(m[1]);add('a','🧠 Saved to Code Memory.');return true}
 /* automatic activation by condition */
 if(SP.running){echo();if(/^(stop|cancel|abort|enough|never ?mind)\b/i.test(t)&&t.length<40){SP.cancel=true;slog('Stopping…')}else add('e','Project Studio is still working. Say “stop” to cancel.');return true}
 if(/^(help|studio help|what can (you|zino code) do)\??$/i.test(t)){echo();add('a',HELP);return true}
 if((m=t.match(/^(?:please\s+)?(?:remember|note)\s+(?:that\s+)?((?:i|my)\b.{3,200})$/i))){echo();addPref(m[1]);add('a','🧠 Got it. Saved to Code Memory: '+m[1]);return true}
 if(/^(?:show |open )?(?:me )?(?:my |all my )?(?:projects|games|creations)\??$|^what (?:did|have) i (?:build|built|make|made|create|created)\b/i.test(t)){echo();showMemory();return true}
 if((m=t.match(/^(?:continue|resume|open|load|reopen)\s+(?:with\s+)?(?:my\s+|the\s+)?(.{3,40}?)(?:\s+(?:game|project|app))?$/i))){const q=m[1].toLowerCase(),x=pjIndex().find(i=>i.name.toLowerCase().includes(q)||q.includes(i.name.toLowerCase()));if(x){echo();openById(x.id);return true}}
 const code=pastedCode(t);
 if(code&&/\b(error|errors|bug|bugs|broken|doesn'?t work|does not work|not working|won'?t (run|work|load|start)|crash\w*|undefined|not defined|not a function|exception|fix|debug|check|test|review|wrong)\b/i.test(t.replace(/```[\s\S]*?```/g,''))){echo();debugSnippet(code);return true}
 const cur=recentProj();
 if(cur&&t.length<160&&BROKEN.test(t)){echo();SP.forceFix=true;retest();return true}
 if(cur&&t.length<90&&EXPORTRE.test(t)){echo();exportCur();return true}
 if(cur&&t.length<70&&PLAYRE.test(t)){echo();playCur();return true}
 if(cur&&t.length>=10&&ADDRE.test(t)){echo();if(pjMode()==='auto')updateProject(t);else confirmBox('Change your project “'+esc(cur.name)+'” with this?',()=>updateProject(t));return true}
 if(PLANASK(t)){echo();startProject(t,GAMEW.test(t)?'game':'web',true);return true}
 if(BIGASK(t)){echo();startBuild(t,GAMEW.test(t)?'game':'web');return true}
 return false}

document.addEventListener('click',e=>{const b=e.target&&e.target.closest&&e.target.closest('[data-st]');if(!b)return;const i=b.dataset.st.indexOf(':'),k=i<0?b.dataset.st:b.dataset.st.slice(0,i),a=i<0?'':b.dataset.st.slice(i+1);
 if(k==='stop'){SP.cancel=true;slog('Stopping…')}else if(k==='play')playCur();else if(k==='export')exportCur();else if(k==='copy')copyAll(b);
 else if(k==='test'){SP.forceFix=false;retest()}else if(k==='fix'){SP.forceFix=true;retest()}
 else if(k==='add'){$('#in').value='/add ';$('#in').focus()}else if(k==='build')continueBuild();
 else if(k==='folder'&&SP.cur&&SP.cur.exported&&N&&N.fileOp)N.fileOp(JSON.stringify({op:'open',path:'Documents/ZINO Projects/'+SP.cur.exported}));
 else if(k==='open')openById(a);else if(k==='del'){pjDelete(a);showMemory()}
 else if(k==='do'){const o=SP.offer;if(o&&o.remove)o.remove();const f=SP.act;SP.act=null;if(f)f()}
 else if(k==='go'){const o=SP.offer;if(o&&o.remove)o.remove();startProject(SP.idea,a)}
 else if(k==='ans'){const o=SP.offer;if(o){const u=o.previousElementSibling;if(u&&u.classList.contains('u'))u.remove();o.remove()}SP.skip=true;send(SP.idea)}});

/* Hook into ZINO CODE chat without changing app.js */
(function(){const _s=window.send,_y=window.sys;
 window.send=function(text,img){if(mode==='c'&&!img&&typeof text==='string'&&!SP.skip){const t=text.trim();if(t&&!busy&&studioCmd(t))return}SP.skip=false;return _s.apply(this,arguments)};
 window.sys=function(){return _y()+(mode==='c'&&spCfg().mode!=='off'?codeMemTxt():'')}})();

/* Tool buttons, settings and styles */
(function(){const css=document.createElement('style');css.textContent='.pbar{height:8px;border-radius:99px;background:rgba(128,128,128,.3);overflow:hidden;margin:8px 0}.pbar i{display:block;height:100%;background:linear-gradient(90deg,#4f8cff,#7be0a8);border-radius:99px;transition:width .4s}.trk{max-width:96%}.trk .tf{font:13px/1.55 ui-monospace,monospace;margin:6px 0}.trk .tl{opacity:.75;font-size:12.5px;margin-top:4px}.trk .tb{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}#stools{display:none;gap:8px;overflow-x:auto;padding:0 14px 6px;flex:none}#stools button{flex:none;white-space:nowrap}';document.head.appendChild(css);
 const bar=document.createElement('div');bar.id='stools';
 [['🎮 Game','Make me a game: '],['🧭 Plan','Plan a project: '],['🏗 Project','Build a project: '],['🐞 Debug','!debug'],['📦 Export','!export'],['🧠 Memory','!memory']].forEach(x=>{const c=document.createElement('button');c.className='cbb';c.textContent=x[0];
  c.onclick=()=>{if(x[1][0]==='!'){const k=x[1].slice(1);if(k==='debug'){if(recentProj()){SP.forceFix=true;retest()}else add('a','Build a project first, or paste code that has an error.')}else if(k==='export')exportCur();else showMemory()}else{$('#in').value=x[1];$('#in').focus()}};bar.appendChild(c)});
 const lg=$('#log');if(lg&&lg.parentNode)lg.parentNode.insertBefore(bar,lg);
 setInterval(()=>{bar.style.display=(mode==='c'&&document.body.classList.contains('chat')&&spCfg().mode!=='off')?'flex':'none'},600);
 const d=document.createElement('details');d.innerHTML='<summary>🏗 Project Studio</summary><label>Activation</label><select id="pjm"><option value="auto">Automatic (starts when your message fits)</option><option value="ask">Ask before building</option><option value="off">Off</option></select><label>Self-Debugger</label><select id="pjf"><option value="1">Fix errors automatically</option><option value="0">Only show errors</option></select><label>Words per project (limit)</label><select id="pjw"><option value="1500">1,500</option><option value="3000">3,000</option><option value="5000">5,000</option></select><div class="st">Used in ZINO CODE. It starts by itself: say “make me a space shooter game”, paste code with an error, or say “export it”. Say “help” in ZINO CODE to see everything.</div>';
 const card=$('#card2');if(card){const all=[...card.querySelectorAll('details')],ph=all.find(x=>/Phone/.test(x.textContent.slice(0,16)));if(ph)card.insertBefore(d,ph);else card.appendChild(d)}
 const load=()=>{[['pjm','auto'],['pjf','1'],['pjw','5000']].forEach(x=>{const el=$('#'+x[0]);if(el){let v=ls.get(x[0],x[1]);if(x[0]==='pjm'&&v==='cmd')v='ask';el.value=v}})};load();
 ['pjm','pjf','pjw'].forEach(id=>{const el=$('#'+id);if(el)el.onchange=()=>ls.set(id,el.value)});
 const st=$('#st');if(st)st.addEventListener('click',()=>setTimeout(load,0))})();