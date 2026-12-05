const AN_PLAN_SYS=`You are the Scene Director for ZINO ANIMATE. The user describes a 3D scene or short animation that will be built in Blender 2.78b on a phone, so keep it light and low-poly. Reply with ONLY one JSON object: {"title":"2 to 4 words","summary":"one sentence","objects":["the main things, with colors"],"lighting":"short","camera":"where it looks from and at what","animation":"what moves and how, in simple steps"}. At most 25 objects, made from cubes, spheres, cylinders, cones and planes.`;
const AN_SCRIPT_SYS=`You write Python scripts for Blender 2.78b (Python 3.5, the Blender 2.7x bpy API). The script builds a scene inside an already empty scene. Rules:
- Python 3.5: NO f-strings, no type hints on variables. Use .format() or %.
- Already imported for you: bpy, math, random, Vector, Euler, Color. You may also import bmesh or colorsys. Never import anything else. Never use open, exec, eval, os, sys, subprocess or file or network code. Never call bpy.ops.render, bpy.ops.wm or save anything: the host renders and saves.
- Helpers you can call: zino_add(obj) links an object to the scene and returns it; zino_material(name, (r,g,b), emit=0.0, shadeless=False) makes a material; zino_look_at(obj, (x,y,z)) points a camera or lamp at a point. zino_exists(name) is True when an object with that name is already in the scene.
- Blender 2.7x API only: objects are linked with bpy.context.scene.objects.link(obj); lamps are bpy.data.lamps.new(name, 'SUN' or 'POINT' or 'SPOT' or 'AREA' or 'HEMI') wrapped in bpy.data.objects.new(name, lampdata) then zino_add; cameras are bpy.data.cameras.new(name) the same way, then bpy.context.scene.camera = camobj. The world is bpy.context.scene.world (create it with bpy.data.worlds.new('World') if missing) with .horizon_color, .zenith_color and .use_sky_blend. There is no Principled BSDF, no view_layer and no collections.
- Primitives: use bpy.ops.mesh.primitive_cube_add(location=(x,y,z)), primitive_uv_sphere_add, primitive_cylinder_add, primitive_cone_add, primitive_plane_add with ONLY the location argument. Every default primitive is 2 units across (radius 1, cylinders and cones 2 high). Always set the size afterwards with obj.scale = (sx, sy, sz). The new object is bpy.context.object. Give each object a unique obj.name and assign materials with obj.data.materials.append(mat).
- Make every object exactly ONCE. Before creating anything call zino_exists(name): if it is True, edit that object instead of creating another one. Never put two objects of the same kind in the same place. NO while loops. Any for loop must have at most 60 steps, and the whole scene at most 60 objects, because too many objects crash Blender on the phone.
- Fire, glow and light effects: use emissive materials (emit above 0, or shadeless) and keyframed scale or location. Do not use particle systems or text.
- Animation: set obj.location, obj.rotation_euler or obj.scale, then obj.keyframe_insert(data_path='location', frame=N) (same for rotation_euler and scale). The scene already has frame_start=1 and frame_end set by the host; spread the motion over those frames. For smooth loops use math.sin with keyframes every few frames.
- Always make: a ground plane, a camera aimed at the subject, a sun lamp plus one or more extra lamps, and a world color. At most about 60 objects.
Return ONLY one python code block with short comments. No explanation.`;
const anLast=e=>String(e||'').trim().split('\n').filter(Boolean).pop()||'';
function anUnsafe(code){const okm=new Set(['bpy','math','random','mathutils','bmesh','colorsys']);
 for(const l of code.split('\n')){let m=l.match(/^\s*import\s+(.+)$/);if(m){for(const p of m[1].split(',')){const n=p.trim().split(/\s+as\s+/)[0].split('.')[0];if(n&&!okm.has(n))return'import '+n}}
  m=l.match(/^\s*from\s+([\w.]+)\s+import\b/);if(m&&!okm.has(m[1].split('.')[0]))return'import '+m[1]}
 let m=code.match(/\b(subprocess|os\.system|os\.popen|os\.remove|os\.unlink|os\.rmdir|shutil|socket|urllib|ctypes|__import__|eval|exec|open|input|quit)\s*\(/);if(m)return m[1]+'()';
 m=code.match(/\bbpy\.ops\.(wm|render|file|screen|script|export_\w+|import_\w+)\.\w+/);return m?m[0]:''}
function anPre(code){const u=anUnsafe(code);if(u)return'The script must not use '+u+'. Remove it.';if(/(^|[^\w])while\b/.test(code))return'The script uses a while loop. Use a for loop with a small range instead, and keep the scene under 60 objects.';let rg;const rr=/range\(\s*(\d+)\s*\)/g;while((rg=rr.exec(code))){if(+rg[1]>60)return'A loop runs '+rg[1]+' times, which is too many objects for the phone. Keep every loop at 60 steps or less.'}if(/(^|[^\w])f(["'])/.test(code))return'The script uses an f-string, but Blender 2.78 has Python 3.5 with no f-strings. Use .format() instead.';return''}
function anHook(){const old=typeof slog==='function'?slog:null;window.slog=alog;return()=>{if(old)window.slog=old}}
function alog(m){AN.log.push(m);if(AN.log.length>40)AN.log.shift();anDraw()}

async function anPlan(sc,desc,change){let u='SCENE IDEA: '+desc+'\nFRAMES: '+anCfg().frames+' at 24 fps'+(ls.get('zcm','')?'\nUSER PREFERENCES: '+ls.get('zcm','').slice(0,300):'');
 if(change&&sc.plan)u+='\nCURRENT SCENE: '+sc.plan.title+' - '+sc.plan.summary+'\nCHANGE REQUEST: '+change;
 let plan=null;try{const r=await llm(AN_PLAN_SYS,u,1500),a=r.text.indexOf('{'),b=r.text.lastIndexOf('}');if(a>=0&&b>a)plan=JSON.parse(r.text.slice(a,b+1))}catch(e){if(e.message==='Stopped')throw e}
 plan=plan||{};return{title:slug(plan.title||desc.slice(0,28)),summary:String(plan.summary||desc).slice(0,240),objects:(Array.isArray(plan.objects)?plan.objects:[]).slice(0,25).map(String),lighting:String(plan.lighting||'').slice(0,160),camera:String(plan.camera||'').slice(0,160),animation:String(plan.animation||'').slice(0,300)}}
async function anScript(sc,desc,change){let u='SCENE IDEA: '+desc+'\nPLAN: '+JSON.stringify(sc.plan)+'\nFRAMES: '+anCfg().frames+' at 24 fps, engine '+anCfg().engine+'.';
 if(change&&sc.script)u+='\n\nCHANGE REQUEST: '+change+'\nPREVIOUS SCRIPT (change it as asked and return the COMPLETE new script):\n```python\n'+sc.script+'\n```';
 if(change&&sc.objs&&sc.objs.length)u+='\n\nOBJECTS ALREADY IN THE SCENE (name, type, position). Do not create these again; keep or edit them: '+JSON.stringify(sc.objs.filter(x=>x[1]!=='CAMERA'&&x[1]!=='LAMP').map(x=>x[0]+' '+x[1]+' '+x[2].join(','))).slice(0,1800);
 u+='\n\nWrite the complete script now.';let body=(await genText(AN_SCRIPT_SYS,u,8000,null)).code,pr=anPre(body),k=0;
 while(pr&&k<2){alog('Fixing a pre-check problem…');body=await anFix(sc,body,pr,desc);pr=anPre(body);k++}
 if(pr)throw new Error('I could not make a safe script. '+pr);return body}
async function anFix(sc,body,err,desc){const m=String(err).match(/scene\.py", line (\d+)/),L=body.split('\n');let snip='';
 if(m){const n=+m[1];snip='\nLines around the error (line '+n+'):\n'+L.slice(Math.max(0,n-4),n+3).map((x,i)=>(Math.max(0,n-4)+i+1)+': '+x).join('\n')}
 const u='SCENE IDEA: '+desc+'\nTHE SCRIPT FAILED IN BLENDER 2.78b WITH:\n'+String(err).slice(-1500)+snip+'\n\nFULL SCRIPT:\n```python\n'+body+'\n```\n\nFix the real cause (remember: Blender 2.7x API, Python 3.5). Return the COMPLETE corrected script in one code block. Keep everything that already works.';
 return(await genText(AN_SCRIPT_SYS,u,8000,null)).code}
async function anWait(jid,ms){const t0=Date.now();
 while(Date.now()-t0<ms){if(AN.cancel)throw new Error('Stopped');const r=anNative({op:'proj_anim_result',id:jid});
  if(!r.ok)throw new Error(r.msg);if(r.msg!=='pending'){try{return JSON.parse(r.msg)}catch(e){return{ok:false,error:'Strange answer from Blender: '+String(r.msg).slice(0,100)}}}
  AN.wait=Math.round((Date.now()-t0)/1000);anDraw();await sleep(1500)}return null}
async function anShow(res){AN.imgs=[];const fr=(res.files||[]).filter(f=>/_f\d+\.png$/.test(f)).slice(0,3);
 for(const f of fr){const r=anNative({op:'proj_anim_image',file:f});if(r.ok)AN.imgs.push(r.msg);else alog('⚠ '+r.msg)}
 if(res.blend)alog('💾 Saved '+res.blend+' in the outbox folder');if(res.video)alog('🎞 Video saved: '+res.video)}
function anBeginRun(sc){AN.cur=sc;AN.running=true;AN.cancel=false;SP.cancel=false;AN.stage=0;AN.log=[];AN.tr=null;AN.pending=null;AN.wait=0;anDraw()}
function anEndRun(sc,restore){restore();AN.running=false;AN.cancel=false;SP.cancel=false;if(sc&&sc.script)anSave(sc);anDraw()}

async function anBuild(desc,change){
 if(typeof llm!=='function'){add('e','ZINO ANIMATE needs the Project Studio files (studio.js). Add them first.');return}
 if(AN.running||SP.running){add('e','Something is already building. Say “stop” to cancel it.');return}
 const cfg=anCfg(),old=change&&AN.cur?AN.cur:null,sc=old||{id:'s'+Date.now().toString(36),name:slug(desc.slice(0,28)),idea:desc,created:Date.now(),script:'',plan:null};
 anBeginRun(sc);const restore=anHook();
 try{const c=anConn();alog(c.ok?'🔌 Blender is connected'+(c.ver?' ('+c.ver+')':''):'⚠ I don’t see the Blender link yet. The job will wait in the inbox.');
  AN.stage=0;anDraw();const plan=await anPlan(sc,desc,change);sc.plan=plan;if(!old)sc.name=plan.title;sc.idea=old?sc.idea+' + '+desc:desc;alog('Plan: '+plan.title);
  AN.stage=1;anDraw();sc.script=await anScript(sc,desc,change);alog('Script ready ('+wc(sc.script)+' words)');
  let round=0;
  for(;;){AN.stage=2;anDraw();const jid=anJobId(),w=anNative({op:'proj_anim_job',name:jid,content:anJob('scene',sc,cfg)});if(!w.ok)throw new Error(w.msg);
   alog('📤 Sent to Blender');AN.stage=3;anDraw();const res=await anWait(jid,240000);
   if(!res){AN.pending=jid;alog('⏳ Blender has not answered yet. Start the link in Blender, then tap “Check again”.');break}
   if(res.ok){AN.stage=4;anDraw();await anShow(res);sc.last=jid;sc.objs=Array.isArray(res.objects)?res.objects.slice(0,70):[];if(res.removed&&res.removed.length)alog('🧹 Removed '+res.removed.length+' duplicate or extra objects so Blender stays safe');AN.stage=6;alog('✅ Scene built and rendered');break}
   if(res.crashed){alog('💥 Blender stopped while building this. I did not run it again, and your last backup was restored if there was one.');break}
   alog('⚠ Blender said: '+anLast(res.error).slice(0,110));
   if(!res.scene_error){alog('That error is in the host setup, not the scene. Check the link and Blender version.');break}
   if(round>=cfg.fix){alog('Out of fix rounds. Say what to change and I’ll try again.');break}
   AN.stage=5;round++;alog('Self-Debugger round '+round);anDraw();sc.script=await anFix(sc,sc.script,res.error,desc);const pr=anPre(sc.script);if(pr){alog('⚠ '+pr);break}}}
 catch(e){alog('⚠ '+(e.message==='Stopped'?'Stopped.':e.message))}
 anEndRun(sc,restore)}
async function anSimple(kind,label,waitMs){const sc=AN.cur;
 if(!sc||!sc.script){add('a','Build a scene first, for example: make a low-poly campfire at night.');return}
 if(AN.running||SP.running){add('e','Something is already running. Say “stop” first.');return}
 anBeginRun(sc);const restore=anHook();
 try{AN.stage=2;anDraw();const jid=anJobId(),w=anNative({op:'proj_anim_job',name:jid,content:anJob(kind,sc,anCfg())});if(!w.ok)throw new Error(w.msg);
  alog('📤 '+label);AN.stage=3;anDraw();const res=await anWait(jid,waitMs);
  if(!res){AN.pending=jid;alog('⏳ No answer yet. Tap “Check again” in a minute.')}
  else if(res.ok){AN.stage=4;if(kind==='still')await anShow(res);else alog(res.video?'🎞 Video saved: '+res.video:'🎞 Frames saved in the outbox folder');AN.stage=6;alog('✅ Done')}
  else alog('⚠ '+anLast(res.error).slice(0,120))}
 catch(e){alog('⚠ '+(e.message==='Stopped'?'Stopped.':e.message))}
 anEndRun(sc,restore)}
async function anCheck(){const jid=AN.pending,sc=AN.cur;if(!jid||AN.running)return;anBeginRun(sc);const restore=anHook();
 try{AN.stage=3;const res=await anWait(jid,15000);if(res&&res.ok){await anShow(res);AN.stage=6;AN.pending=null;alog('✅ Got the result')}else if(res){alog('⚠ '+anLast(res.error).slice(0,120));AN.pending=null}else{AN.pending=jid;alog('⏳ Still nothing from Blender.')}}
 catch(e){alog('⚠ '+(e.message==='Stopped'?'Stopped.':e.message))}anEndRun(sc,restore)}

/* Progress card */
function anDraw(){const sc=AN.cur;if(!sc)return;if(!AN.tr||!document.body.contains(AN.tr)){AN.tr=add('a','');AN.tr.classList.add('trk')}
 const st=AN.stage,pct=AN.running?Math.min(95,Math.round(st/6*100)):(st>=6?100:Math.round(st/6*100));
 let h='<div><b>🎬 '+esc(sc.name)+'</b></div><div class=tl>'+(AN.running?'Stage '+(Math.min(st,6)+1)+' of 7: '+ANST[Math.min(st,6)]+(st===3&&AN.wait?' · waiting '+AN.wait+'s':''):(st>=6?'✅ Finished':'⏹ Not finished'))+'</div><div class=pbar><i style="width:'+pct+'%"></i></div>';
 if(sc.plan){h+='<div class=tl>'+esc(sc.plan.summary)+'</div>';if(sc.plan.animation)h+='<div class=tl>Animation: '+esc(sc.plan.animation)+'</div>'}
 if(AN.imgs.length)h+='<div class=tb>'+AN.imgs.map(s=>'<img class=anim src="'+s+'" style="width:31%;border-radius:10px">').join('')+'</div>';
 if(AN.log.length)h+='<div class=tl>'+AN.log.slice(-4).map(esc).join('<br>')+'</div>';
 const bt=AN.running?[['stop','⏹ Stop']]:(sc.script?[['still','🖼 New preview'],['anim','🎞 Render animation'],['change','✏️ Change it'],['script','📄 Show script'],['folder','📁 Open folder']].concat(AN.pending?[['check','🔌 Check again']]:[]):[]);
 if(bt.length)h+='<div class=tb>'+bt.map(b=>'<button class=cbb data-an="'+b[0]+'">'+b[1]+'</button>').join('')+'</div>';
 AN.tr.innerHTML=h;$('#log').scrollTop=1e9}

/* Scene memory */
function anIndex(){try{return JSON.parse(ls.get('zani','[]'))}catch(e){return[]}}
function anSave(sc){ls.set('zan_'+sc.id,JSON.stringify(sc));const ix=anIndex().filter(x=>x.id!==sc.id);ix.unshift({id:sc.id,name:sc.name,updated:Date.now(),summary:((sc.plan&&sc.plan.summary)||'').slice(0,140)});
 while(ix.length>8){const o=ix.pop();try{localStorage.removeItem('zan_'+o.id)}catch(e){}}ls.set('zani',JSON.stringify(ix))}
function anLoad(id){try{return JSON.parse(ls.get('zan_'+id,'null'))}catch(e){return null}}
function anRecent(){const s=AN.cur;return s&&s.script&&(Date.now()-(+anIndex().filter(x=>x.id===s.id).map(x=>x.updated)[0]||s.created||0)<7200000)?s:null}
