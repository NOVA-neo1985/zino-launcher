const AN_HELLO='🎬 Hi! I’m ZINO ANIMATE. Describe a scene and I’ll build it in your Blender 2.78b through Winlator. First tap “🔧 Set up” to link Blender (one time). Then try: make a low-poly campfire at night with stars.';
const AN_CHAT_SYS='You are ZINO ANIMATE, a friendly helper for making 3D scenes and animations in Blender 2.78b running on a phone through Winlator. Keep answers short and simple. The app builds scenes on its own when the user describes one (for example “make a campfire scene”), changes the current scene (“make the fire bigger”), renders a preview and renders an animation. If the user asks for help with Blender, explain simply for the old Blender 2.78 interface and its Python 3.5. Never claim you built something unless the user asked for a build.';
const AN_HELP='🎬 ZINO ANIMATE starts by itself:\n• Say what to make: “make a low-poly campfire at night” → I plan it, write the Blender script, send it to Blender and show a preview\n• “make the fire bigger” / “add a moon” → changes your current scene\n• “new preview” → another render · “render the animation” → video or frames\n• “show the script” · “open the folder” · “my scenes”\n• “is Blender connected?” · “set up” (one-time link)\n• “stop” cancels';
/* Safety net: say which file is missing, and show real error messages instead of "Script error" */
const AN_NEED=[['studio1.js',['llm','genText','codeOf','slog','sleep','wc','slug','SP']],['animate1.js',['anCfg','anNative','anJob','anConn','LISTENER_PY']],['animate2.js',['anBuild','anSimple','anDraw','anSave','anIndex','anLoad','anRecent','anCheck','anUnsafe']]];
let anLastErr='',anWarned='';
function anMissing(){const m=[];AN_NEED.forEach(x=>{if(x[1].some(n=>{try{return(new Function('return typeof '+n))()==='undefined'}catch(e){return true}}))m.push(x[0])});return m}
function anReport(where,e){const m=String(e&&e.message||e);if(m===anLastErr)return;anLastErr=m;try{add('e','⚠ ZINO ANIMATE problem ('+where+'): '+m)}catch(x){}}
function anCheckFiles(){const m=anMissing();if(m.length&&m.join()!==anWarned){anWarned=m.join();try{add('e','⚠ ZINO ANIMATE can’t find: '+m.join(', ')+'. Make sure these files are in the same folder as app.js, named exactly like that, and listed in index.html.')}catch(x){}}return m.length===0}
const anSafe=(where,fn)=>function(){try{const r=fn.apply(this,arguments);if(r&&typeof r.catch==='function')r.catch(e=>anReport(where,e));return r}catch(e){anReport(where,e)}};
function anRun(where,fn){try{return fn()}catch(e){anReport(where,e);return true}}
function anWinPath(f){return/^Download\//i.test(f)?'D:\\'+f.replace(/^Download\//i,'').replace(/\//g,'\\'):'(the Winlator drive that points to '+f+')'}
function anSetup(){if(!N||!N.filesAllowed){add('e','This needs the newest app version.');return}
 if(!N.filesAllowed()){if(N.filesAsk)N.filesAsk();add('a','I need file access first. Allow it on the screen that just opened, then tap Set up again.');return}
 const cfg=anCfg(),r=anNative({op:'proj_anim_setup',listener:LISTENER_PY});if(!r.ok){add('e','⚠ '+r.msg);return}const w=anWinPath(cfg.folder);
 add('a','🔌 Blender link, one-time setup\nI just wrote the link files to '+cfg.folder+'.\n1. Open Winlator and start your container. Its D: drive is your Android Download folder, so the files are in '+w+'.\n2. Start Blender 2.78b (blender.exe).\n3. In Blender, change an area to the Text Editor (Shift+F11) → Open → '+w+'\\zino_listener.py → Run Script (Alt+P).\n   Shortcut tip: make a Winlator shortcut for blender.exe with Exec Arguments  --python '+w+'\\zino_listener.py  to start the link automatically.\n4. Come back here. The badge above the chat turns 🟢 when Blender is connected.\nIf your D: drive points somewhere else, change the folder in Settings → ZINO ANIMATE to match.')}
function anStatusMsg(){const c=anConn();return c.ok?'🟢 Blender is connected'+(c.ver?' ('+c.ver+')':'')+(c.busy?' and busy rendering':''):(c.exists?'🟠 I saw Blender '+Math.round(c.age)+' seconds ago, but not since. Is it still open with the link running?':'🔴 No Blender link yet. Say “set up” for the steps.')}
function anBadge(){const b=$('#anstat');if(!b)return;if(!N||!N.fileOp){b.textContent='🔌 app only';return}const c=anConn();b.textContent=c.ok?(c.busy?'🟡 Blender busy':'🟢 Blender'):'🔴 Blender'}
function anShowScenes(){const ix=anIndex();let h='<div><b>🎬 My scenes</b></div>';if(!ix.length)h+='<div class=tl>No scenes yet. Try: make a low-poly campfire at night</div>';
 ix.forEach(x=>{h+='<div class=tf>'+esc(x.name)+'</div><div class=tl>'+esc(x.summary||'')+'</div><div class=tb><button class=cbb data-an="open:'+x.id+'">Open</button><button class=cbb data-an="del:'+x.id+'">Delete</button></div>'});add('a','',h).classList.add('trk')}
function anOpen(id){const s=anLoad(id);if(!s){add('e','I could not open that scene.');return}AN.cur=s;AN.imgs=[];AN.log=['Opened from my scenes.'];AN.stage=6;AN.tr=null;AN.pending=null;anDraw()}
function anFolder(){const r=anNative({op:'open',path:anCfg().folder});if(r&&r.ok===false)add('e','⚠ '+r.msg)}

const ANREF='(?:it|this|that|the scene|my scene|the animation|my animation|the camera|the fire|the light|the lights|the ground|the sky)';
const ANCHANGE=new RegExp('^(?:(?:also|now|then|ok|can you|could you|please)\\s+)*(?:add|make|change|remove|put|give|turn|move|speed up|slow down|increase|decrease|replace|rotate|scale)\\b[^.?!]*\\b'+ANREF+'\\b','i');
function anCmd(t){const echo=()=>{$('#in').value='';add('u',t)};let m;
 if(AN.running||SP.running){echo();if(/^(stop|cancel|abort|enough|never ?mind)\b/i.test(t)&&t.length<40){AN.cancel=true;SP.cancel=true;alog('Stopping…')}else add('e','Still working. Say “stop” to cancel.');return true}
 if(/^(help|what can you do|what do you do)\??$/i.test(t)){echo();add('a',AN_HELP);return true}
 if(/^(set ?up|connect|link)\b.{0,30}$|^how (do i|to|can i) (set ?up|connect|link)\b/i.test(t)){echo();anSetup();return true}
 if(/^(is )?(blender )?(connected|status)\??$|^check (the )?(connection|link|blender)\b/i.test(t)){echo();add('a',anStatusMsg());return true}
 if(/^(open|show)( me)?( my| the)? (folder|files|renders?|outbox)\b/i.test(t)){echo();anFolder();return true}
 if(/^(show|print|copy|give me)( me)?( the| my)?( python)? (script|code)\b/i.test(t)&&AN.cur&&AN.cur.script){echo();add('a','',fmt('```python\n'+AN.cur.script+'\n```'));return true}
 if(/^(clean ?up|clear)( the)?( inbox| outbox| renders?| old files)?\??$/i.test(t)){echo();const r=anNative({op:'proj_anim_clear'});add('a',r.ok?'🧹 '+r.msg:'⚠ '+r.msg);return true}
 if(/^(my )?(scenes|scene list|creations)\??$|^what (did|have) i (make|made|build|built)\b/i.test(t)){echo();anShowScenes();return true}
 if((m=t.match(/^(?:continue|resume|open|load|reopen)\s+(?:with\s+)?(?:my\s+|the\s+)?(.{3,40}?)(?:\s+scene)?$/i))){const q=m[1].toLowerCase(),x=anIndex().find(i=>i.name.toLowerCase().includes(q)||q.includes(i.name.toLowerCase()));if(x){echo();anOpen(x.id);return true}}
 const cur=anRecent();
 if(cur&&t.length<90&&/^(?:please\s+)?(?:render|show|take|make|give|do)\b[^.?!]{0,25}\b(animation|video|movie)\b/i.test(t)&&/\b(render|video|movie|export)\b/i.test(t)){echo();anSimple('anim','Rendering the animation…',900000);return true}
 if(cur&&t.length<70&&/\b(new preview|preview|re-?render|render (it|again|a frame|a still)|show me (it|the scene)|take a (picture|screenshot))\b/i.test(t)&&!/\b(add|change|make|remove)\b/i.test(t)){echo();anSimple('still','Rendering a new preview…',240000);return true}
 if(cur&&t.length>=8&&ANCHANGE.test(t)){echo();anBuild(t,t);return true}
 if(t.length>=12&&!/^(how|why|what|can you explain|explain|help me understand)\b/i.test(t)&&/^(?:(?:please|can you|could you|i want you to|i want|i need)\s+)*(?:make|build|create|animate|design|generate|model|render|put together|set up)\b/i.test(t)){echo();anBuild(t,null);return true}
 return false}

function anClick(e){const t=e.target;if(!t||!t.closest)return;
 const im=t.closest('img.anim');if(im){const rf=$('#rf');$('#run').classList.add('on');$('#ro').textContent='';rf.style.display='block';rf.srcdoc='<body style="margin:0;background:#000"><img style="width:100%" src="'+im.src+'">';return}
 const b=t.closest('[data-an]');if(!b)return;const i=b.dataset.an.indexOf(':'),k=i<0?b.dataset.an:b.dataset.an.slice(0,i),a=i<0?'':b.dataset.an.slice(i+1);
 if(k==='stop'){AN.cancel=true;SP.cancel=true;alog('Stopping…')}else if(k==='still')anSimple('still','Rendering a new preview…',240000);
 else if(k==='anim')anSimple('anim','Rendering the animation…',900000);else if(k==='change'){$('#in').value='Change it: ';$('#in').focus()}
 else if(k==='script'){if(AN.cur&&AN.cur.script)add('a','',fmt('```python\n'+AN.cur.script+'\n```'))}else if(k==='folder')anFolder();else if(k==='check')anCheck();
 else if(k==='open')anOpen(a);else if(k==='del'){try{localStorage.removeItem('zan_'+a)}catch(x){}ls.set('zani',JSON.stringify(anIndex().filter(x=>x.id!==a)));anShowScenes()}}
document.addEventListener('click',anSafe('tap',anClick));

/* Hook the new mode into the app without changing app.js */
(function(){try{window.addEventListener('unhandledrejection',e=>anReport('async',e&&e.reason));const sel=$('#mode');if(sel&&![...sel.options].some(o=>o.value==='a')){const o=document.createElement('option');o.value='a';o.textContent='ZINO ANIMATE';sel.appendChild(o)}
 const _s=window.send,_y=window.sys,_u=window.ui,_r=window.render;
 window.send=function(text,img){if(mode==='a'&&!img&&typeof text==='string'){const t=text.trim();if(t&&!busy&&anRun('chat',()=>anCmd(t)))return}return _s.apply(this,arguments)};
 window.sys=function(){return mode==='a'?AN_CHAT_SYS+(AN.cur?' The current scene is “'+AN.cur.name+'”.':''):_y()};
 window.ui=function(){_u();if(mode==='a'){$('#t').textContent='ZINO ANIMATE';$('#in').placeholder='Describe a scene: make a campfire at night'}};
 window.render=function(){_r();if(mode==='a'&&!hist.length){const f=$('#log').firstChild;if(f)f.textContent=AN_HELLO}};
 if(mode==='a'){window.ui();window.render()}
 const css=document.createElement('style');css.textContent='#antools{display:none;gap:8px;overflow-x:auto;padding:0 14px 6px;flex:none;align-items:center}#antools button{flex:none;white-space:nowrap}#anstat{flex:none;font-size:12.5px;font-weight:700;padding:0 6px}.tb img.anim{max-width:31%}';document.head.appendChild(css);
 const bar=document.createElement('div');bar.id='antools';const sp=document.createElement('span');sp.id='anstat';sp.textContent='🔴 Blender';bar.appendChild(sp);
 [['🔧 Set up','!setup'],['🎬 New scene','Make a scene: '],['✏️ Change','Change it: '],['🖼 Preview','!still'],['🎞 Animation','!anim'],['📁 Folder','!folder'],['🗂 Scenes','!scenes']].forEach(x=>{const c=document.createElement('button');c.className='cbb';c.textContent=x[0];
  c.onclick=anSafe('button',()=>{if(x[1][0]==='!'){const k=x[1].slice(1);if(k==='setup')anSetup();else if(k==='still')anSimple('still','Rendering a new preview…',240000);else if(k==='anim')anSimple('anim','Rendering the animation…',900000);else if(k==='folder')anFolder();else anShowScenes()}else{$('#in').value=x[1];$('#in').focus()}});bar.appendChild(c)});
 const lg=$('#log');if(lg&&lg.parentNode)lg.parentNode.insertBefore(bar,lg);
 setInterval(anSafe('status',()=>{const on=mode==='a'&&document.body.classList.contains('chat');bar.style.display=on?'flex':'none';if(on&&anCheckFiles())anBadge()}),4000);
 setInterval(anSafe('bar',()=>{bar.style.display=(mode==='a'&&document.body.classList.contains('chat'))?'flex':'none'}),600);
 const d=document.createElement('details');d.innerHTML='<summary>🎬 ZINO ANIMATE</summary><label>Shared folder (inside your phone storage)</label><input id="anf"><label>Render engine</label><select id="ane"><option value="BLENDER_RENDER">Blender Render (fast, best on phones)</option><option value="CYCLES">Cycles (slow, nicer light)</option></select><label>Preview size</label><select id="anr"><option value="480x270">Small 480×270</option><option value="640x360">Medium 640×360</option><option value="960x540">Large 960×540</option></select><label>Animation length</label><select id="ann"><option value="48">2 seconds (48 frames)</option><option value="72">3 seconds (72 frames)</option><option value="120">5 seconds (120 frames)</option></select><label>Self-Debugger fix rounds</label><select id="anx"><option value="0">Off</option><option value="2">2 rounds</option><option value="3">3 rounds</option></select><div class="row"><button id="ansb">Set up Blender link</button></div><div class="st" id="anst2"></div><div class="st">Winlator’s D: drive is your Download folder, so the default folder Download/ZINO_Animate is D:\\ZINO_Animate. Use ZINO ANIMATE by choosing it under Personality and mode.</div>';
 const card=$('#card2');if(card){const all=[...card.querySelectorAll('details')],ph=all.find(x=>/Phone/.test(x.textContent.slice(0,16)));if(ph)card.insertBefore(d,ph);else card.appendChild(d)}
 const load=anSafe('settings',()=>{[['anf','Download/ZINO_Animate'],['ane','BLENDER_RENDER'],['anr','640x360'],['ann','72'],['anx','3']].forEach(x=>{const el=$('#'+x[0]);if(el)el.value=ls.get(x[0],x[1])});const s=$('#anst2');if(s)s.textContent=(N&&N.fileOp&&anCheckFiles())?anStatusMsg():'Open this in the installed app.'});load();
 ['anf','ane','anr','ann','anx'].forEach(id=>{const el=$('#'+id);if(el)el.onchange=()=>ls.set(id,id==='anf'?(el.value.trim()||'Download/ZINO_Animate'):el.value)});
 const sb=$('#ansb');if(sb)sb.onclick=anSetup;const st=$('#st');if(st)st.addEventListener('click',()=>setTimeout(load,0));if(mode==='a')setTimeout(anCheckFiles,300)}catch(e){anReport('start',e)}})();
