const AN={running:false,cancel:false,cur:null,log:[],stage:0,tr:null,imgs:[],pending:null,jobn:0,wait:0};
const ANST=['Plan','Script','Send','Build','Render','Fix','Done'];
const anCfg=()=>{const r=String(ls.get('anr','640x360')||'640x360').split('x').map(Number);
 return{folder:String(ls.get('anf','Download/ZINO_Animate')||'Download/ZINO_Animate').replace(/^\/+|\/+$/g,''),engine:ls.get('ane','BLENDER_RENDER'),rx:r[0]||640,ry:r[1]||360,frames:+ls.get('ann','72')||72,fix:Math.max(0,Math.min(3,+ls.get('anx','3')))}};
function anNative(o){if(!N||!N.fileOp)return{ok:false,msg:'This needs the newest app version.'};
 try{return JSON.parse(N.fileOp(JSON.stringify(Object.assign({folder:anCfg().folder},o))))}catch(e){return{ok:false,msg:String(e&&e.message||e)}}}

/* The link that runs inside Blender 2.78b (Python 3.5). It checks the inbox folder every second. */
const LISTENER_PY=`# ZINO Blender Link for Blender 2.78b (Python 3.5)
# Run this file once inside Blender: Text Editor > Open > this file > Run Script (Alt+P).
import bpy, os, sys, io, json, time, glob, traceback

def _base():
    try:
        return os.path.dirname(os.path.abspath(__file__))
    except NameError:
        pass
    for t in bpy.data.texts:
        if t.filepath and 'zino_listener' in t.filepath.lower():
            return os.path.dirname(bpy.path.abspath(t.filepath))
    return os.getcwd()

BASE = _base()
INBOX = os.path.join(BASE, 'inbox')
OUT = os.path.join(BASE, 'outbox')
for _d in (INBOX, OUT):
    if not os.path.isdir(_d):
        os.makedirs(_d)
STATE = {'busy': False, 'last': '', 'jobs': 0}

def beat(note):
    try:
        with open(os.path.join(BASE, 'status.json'), 'w') as f:
            json.dump({'alive': time.time(), 'note': note, 'blender': bpy.app.version_string,
                       'busy': STATE['busy'], 'last': STATE['last'], 'jobs': STATE['jobs']}, f)
    except Exception:
        pass

def run_job(path):
    name = os.path.basename(path)[:-3]
    res = {'id': name, 'ok': True, 'error': '', 'log': '', 'files': []}
    buf = io.StringIO()
    old = sys.stdout
    sys.stdout = buf
    try:
        with open(path, 'r', encoding='utf-8') as f:
            src = f.read()
        g = {'__name__': '__zino_job__', 'ZINO_OUT': OUT, 'ZINO_ID': name, 'ZINO_RESULT': res}
        exec(compile(src, 'job.py', 'exec'), g)
    except Exception:
        res['ok'] = False
        res['error'] = traceback.format_exc()[-3500:]
    finally:
        sys.stdout = old
    res['log'] = buf.getvalue()[-2500:]
    try:
        res['files'] = sorted(x for x in os.listdir(OUT) if x.startswith(name))
    except Exception:
        pass
    with open(os.path.join(OUT, name + '.json'), 'w', encoding='utf-8') as f:
        json.dump(res, f)
    try:
        os.replace(path, os.path.join(OUT, name + '.py.done'))
    except Exception:
        try:
            os.remove(path)
        except Exception:
            pass
    STATE['jobs'] += 1
    STATE['last'] = name

class ZinoLink(bpy.types.Operator):
    bl_idname = 'wm.zino_link'
    bl_label = 'ZINO Blender Link'
    _timer = None

    def modal(self, context, event):
        if event.type == 'TIMER' and not STATE['busy']:
            beat('idle')
            jobs = sorted(glob.glob(os.path.join(INBOX, '*.py')))
            if jobs:
                STATE['busy'] = True
                beat('busy')
                try:
                    run_job(jobs[0])
                finally:
                    STATE['busy'] = False
                    beat('idle')
        return {'PASS_THROUGH'}

    def invoke(self, context, event):
        wm = context.window_manager
        self._timer = wm.event_timer_add(1.0, context.window)
        wm.modal_handler_add(self)
        return {'RUNNING_MODAL'}

try:
    bpy.utils.register_class(ZinoLink)
except ValueError:
    pass

def _start():
    try:
        bpy.ops.wm.zino_link('INVOKE_DEFAULT')
        return True
    except Exception:
        return False

if not bpy.app.driver_namespace.get('zino_link'):
    bpy.app.driver_namespace['zino_link'] = True
    beat('starting')
    if not _start():
        def _late(scene):
            if _start():
                try:
                    bpy.app.handlers.scene_update_pre.remove(_late)
                except ValueError:
                    pass
        bpy.app.handlers.scene_update_pre.append(_late)
    print('ZINO Blender Link is running. Folder: ' + BASE)
`;

/* Every job = this header + the scene script from the AI + this tail. Python 3.5, Blender 2.7x API. */
const JOB_HEAD=`# ZINO job (made by ZINO ANIMATE). Runs inside Blender 2.78b.
import bpy, os, math, random, traceback
from mathutils import Vector, Euler, Color
OUT = ZINO_OUT
JID = ZINO_ID
R = ZINO_RESULT
`;
const JOB_TAIL=`
def zino_look_at(obj, target):
    d = Vector(target) - Vector(obj.location)
    obj.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()

def zino_add(obj):
    bpy.context.scene.objects.link(obj)
    return obj

def zino_material(name, rgb, emit=0.0, shadeless=False):
    m = bpy.data.materials.new(name)
    m.diffuse_color = tuple(rgb)[:3]
    m.emit = emit
    m.use_shadeless = shadeless
    if ENGINE == 'CYCLES':
        m.use_nodes = True
        n = m.node_tree.nodes.get('Diffuse BSDF')
        if n is not None:
            n.inputs[0].default_value = tuple(rgb)[:3] + (1.0,)
    return m

def zino_clear():
    sc = bpy.context.scene
    for o in list(sc.objects):
        sc.objects.unlink(o)
        bpy.data.objects.remove(o)
    for coll in (bpy.data.meshes, bpy.data.materials, bpy.data.lamps, bpy.data.cameras, bpy.data.curves, bpy.data.textures, bpy.data.actions):
        for b in list(coll):
            if b.users == 0:
                coll.remove(b)

def zino_prepare():
    sc = bpy.context.scene
    sc.frame_start = 1
    sc.frame_end = FRAMES
    sc.render.fps = 24
    sc.frame_set(1)

def zino_run_body():
    g = {'bpy': bpy, 'math': math, 'random': random, 'Vector': Vector, 'Euler': Euler, 'Color': Color,
         'zino_look_at': zino_look_at, 'zino_add': zino_add, 'zino_material': zino_material, '__name__': 'zino_scene'}
    exec(compile(BODY, 'scene.py', 'exec'), g)

def zino_finish():
    sc = bpy.context.scene
    cam = sc.camera
    if cam is None:
        for o in sc.objects:
            if o.type == 'CAMERA':
                cam = o
                break
    if cam is None:
        cd = bpy.data.cameras.new('ZinoCam')
        cam = bpy.data.objects.new('ZinoCam', cd)
        sc.objects.link(cam)
        cam.location = (8.0, -8.0, 6.0)
        zino_look_at(cam, (0.0, 0.0, 1.0))
    sc.camera = cam
    if not any(o.type == 'LAMP' for o in sc.objects):
        ld = bpy.data.lamps.new('ZinoSun', 'SUN')
        lo = bpy.data.objects.new('ZinoSun', ld)
        sc.objects.link(lo)
        lo.rotation_euler = (0.8, 0.2, 0.6)
    sc.update()

def zino_setup_render():
    sc = bpy.context.scene
    sc.render.engine = ENGINE
    sc.render.resolution_x = RX
    sc.render.resolution_y = RY
    sc.render.resolution_percentage = 100
    sc.render.use_file_extension = False
    if ENGINE == 'CYCLES':
        sc.cycles.samples = 24

def zino_stills():
    sc = bpy.context.scene
    sc.render.image_settings.file_format = 'PNG'
    a = sc.frame_start
    b = sc.frame_end
    out = []
    for f in sorted(set([a, (a + b) // 2, b])):
        sc.frame_set(f)
        sc.render.filepath = os.path.join(OUT, '%s_f%04d.png' % (JID, f))
        bpy.ops.render.render(write_still=True)
        out.append(f)
    R['frames'] = out

def zino_anim():
    sc = bpy.context.scene
    if sc.frame_end - sc.frame_start > 143:
        sc.frame_end = sc.frame_start + 143
    try:
        sc.render.image_settings.file_format = 'FFMPEG'
        sc.render.ffmpeg.format = 'MPEG4'
        sc.render.ffmpeg.codec = 'H264'
        sc.render.filepath = os.path.join(OUT, JID + '_anim.mp4')
        bpy.ops.render.render(animation=True)
        R['video'] = JID + '_anim.mp4'
    except Exception:
        sc.render.image_settings.file_format = 'PNG'
        sc.render.filepath = os.path.join(OUT, JID + '_anim_')
        bpy.ops.render.render(animation=True)
        R['video'] = ''

try:
    if KIND == 'scene':
        zino_clear()
        zino_prepare()
        try:
            zino_run_body()
        except Exception:
            R['ok'] = False
            R['scene_error'] = True
            R['error'] = traceback.format_exc()[-3500:]
        if R.get('ok', True):
            zino_finish()
            zino_setup_render()
            zino_stills()
            try:
                bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, NAME + '.blend'), copy=True)
                R['blend'] = NAME + '.blend'
            except Exception:
                R['blend'] = ''
            with open(os.path.join(OUT, NAME + '_script.py'), 'w', encoding='utf-8') as _f:
                _f.write(BODY)
    elif KIND == 'still':
        zino_finish()
        zino_setup_render()
        zino_stills()
    elif KIND == 'anim':
        zino_finish()
        zino_setup_render()
        zino_anim()
except Exception:
    R['ok'] = False
    R['error'] = traceback.format_exc()[-3500:]
`;
function anJob(kind,sc,cfg){const nm=String(sc.name||'scene').replace(/[^A-Za-z0-9_]/g,'_').slice(0,30)||'scene';
 return JOB_HEAD+'BODY = '+JSON.stringify(sc.script||'')+'\nENGINE = '+JSON.stringify(cfg.engine)+'\nRX = '+cfg.rx+'\nRY = '+cfg.ry+'\nFRAMES = '+cfg.frames+'\nNAME = '+JSON.stringify(nm)+'\nKIND = '+JSON.stringify(kind)+'\n'+JOB_TAIL}
function anJobId(){AN.jobn++;return 'job_'+Date.now().toString(36)+'_'+AN.jobn}

/* Connection check: the link in Blender touches status.json every second */
function anConn(){const r=anNative({op:'proj_anim_status'});if(!r.ok)return{ok:false,why:r.msg};let s={},st={};
 try{s=JSON.parse(r.msg)}catch(e){}try{st=JSON.parse(s.text||'{}')}catch(e){}
 const age=+s.age;return{ok:!!s.exists&&age<(st.busy?240:9),busy:!!st.busy,age:age,ver:st.blender||'',exists:!!s.exists}}
const AN_PLAN_SYS=`You are the Scene Director for ZINO ANIMATE. The user describes a 3D scene or short animation that will be built in Blender 2.78b on a phone, so keep it light and low-poly. Reply with ONLY one JSON object: {"title":"2 to 4 words","summary":"one sentence","objects":["the main things, with colors"],"lighting":"short","camera":"where it looks from and at what","animation":"what moves and how, in simple steps"}. At most 25 objects, made from cubes, spheres, cylinders, cones and planes.`;
const AN_SCRIPT_SYS=`You write Python scripts for Blender 2.78b (Python 3.5, the Blender 2.7x bpy API). The script builds a scene inside an already empty scene. Rules:
- Python 3.5: NO f-strings, no type hints on variables. Use .format() or %.
- Already imported for you: bpy, math, random, Vector, Euler, Color. You may also import bmesh or colorsys. Never import anything else. Never use open, exec, eval, os, sys, subprocess or file or network code. Never call bpy.ops.render, bpy.ops.wm or save anything: the host renders and saves.
- Helpers you can call: zino_add(obj) links an object to the scene and returns it; zino_material(name, (r,g,b), emit=0.0, shadeless=False) makes a material; zino_look_at(obj, (x,y,z)) points a camera or lamp at a point.
- Blender 2.7x API only: objects are linked with bpy.context.scene.objects.link(obj); lamps are bpy.data.lamps.new(name, 'SUN' or 'POINT' or 'SPOT' or 'AREA' or 'HEMI') wrapped in bpy.data.objects.new(name, lampdata) then zino_add; cameras are bpy.data.cameras.new(name) the same way, then bpy.context.scene.camera = camobj. The world is bpy.context.scene.world (create it with bpy.data.worlds.new('World') if missing) with .horizon_color, .zenith_color and .use_sky_blend. There is no Principled BSDF, no view_layer and no collections.
- Primitives: use bpy.ops.mesh.primitive_cube_add(location=(x,y,z)), primitive_uv_sphere_add, primitive_cylinder_add, primitive_cone_add, primitive_plane_add with ONLY the location argument. Every default primitive is 2 units across (radius 1, cylinders and cones 2 high). Always set the size afterwards with obj.scale = (sx, sy, sz). The new object is bpy.context.object. Give each object a unique obj.name and assign materials with obj.data.materials.append(mat).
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
function anPre(code){const u=anUnsafe(code);if(u)return'The script must not use '+u+'. Remove it.';if(/(^|[^\w])f(["'])/.test(code))return'The script uses an f-string, but Blender 2.78 has Python 3.5 with no f-strings. Use .format() instead.';return''}
function anHook(){const old=typeof slog==='function'?slog:null;window.slog=alog;return()=>{if(old)window.slog=old}}
function alog(m){AN.log.push(m);if(AN.log.length>40)AN.log.shift();anDraw()}

async function anPlan(sc,desc,change){let u='SCENE IDEA: '+desc+'\nFRAMES: '+anCfg().frames+' at 24 fps'+(ls.get('zcm','')?'\nUSER PREFERENCES: '+ls.get('zcm','').slice(0,300):'');
 if(change&&sc.plan)u+='\nCURRENT SCENE: '+sc.plan.title+' - '+sc.plan.summary+'\nCHANGE REQUEST: '+change;
 let plan=null;try{const r=await llm(AN_PLAN_SYS,u,1500),a=r.text.indexOf('{'),b=r.text.lastIndexOf('}');if(a>=0&&b>a)plan=JSON.parse(r.text.slice(a,b+1))}catch(e){if(e.message==='Stopped')throw e}
 plan=plan||{};return{title:slug(plan.title||desc.slice(0,28)),summary:String(plan.summary||desc).slice(0,240),objects:(Array.isArray(plan.objects)?plan.objects:[]).slice(0,25).map(String),lighting:String(plan.lighting||'').slice(0,160),camera:String(plan.camera||'').slice(0,160),animation:String(plan.animation||'').slice(0,300)}}
async function anScript(sc,desc,change){let u='SCENE IDEA: '+desc+'\nPLAN: '+JSON.stringify(sc.plan)+'\nFRAMES: '+anCfg().frames+' at 24 fps, engine '+anCfg().engine+'.';
 if(change&&sc.script)u+='\n\nCHANGE REQUEST: '+change+'\nPREVIOUS SCRIPT (change it as asked and return the COMPLETE new script):\n```python\n'+sc.script+'\n```';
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
 if(typeof llm!=='function'){add('e','ZINO ANIMATE needs the Project Studio files (studio1.js). Add them first.');return}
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
   if(res.ok){AN.stage=4;anDraw();await anShow(res);sc.last=jid;AN.stage=6;alog('✅ Scene built and rendered');break}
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
const AN_HELLO='🎬 Hi! I’m ZINO ANIMATE. Describe a scene and I’ll build it in your Blender 2.78b through Winlator. First tap “🔧 Set up” to link Blender (one time). Then try: make a low-poly campfire at night with stars.';
const AN_CHAT_SYS='You are ZINO ANIMATE, a friendly helper for making 3D scenes and animations in Blender 2.78b running on a phone through Winlator. Keep answers short and simple. The app builds scenes on its own when the user describes one (for example “make a campfire scene”), changes the current scene (“make the fire bigger”), renders a preview and renders an animation. If the user asks for help with Blender, explain simply for the old Blender 2.78 interface and its Python 3.5. Never claim you built something unless the user asked for a build.';
const AN_HELP='🎬 ZINO ANIMATE starts by itself:\n• Say what to make: “make a low-poly campfire at night” → I plan it, write the Blender script, send it to Blender and show a preview\n• “make the fire bigger” / “add a moon” → changes your current scene\n• “new preview” → another render · “render the animation” → video or frames\n• “show the script” · “open the folder” · “my scenes”\n• “is Blender connected?” · “set up” (one-time link)\n• “stop” cancels';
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

document.addEventListener('click',e=>{const t=e.target;if(!t||!t.closest)return;
 const im=t.closest('img.anim');if(im){const rf=$('#rf');$('#run').classList.add('on');$('#ro').textContent='';rf.style.display='block';rf.srcdoc='<body style="margin:0;background:#000"><img style="width:100%" src="'+im.src+'">';return}
 const b=t.closest('[data-an]');if(!b)return;const i=b.dataset.an.indexOf(':'),k=i<0?b.dataset.an:b.dataset.an.slice(0,i),a=i<0?'':b.dataset.an.slice(i+1);
 if(k==='stop'){AN.cancel=true;SP.cancel=true;alog('Stopping…')}else if(k==='still')anSimple('still','Rendering a new preview…',240000);
 else if(k==='anim')anSimple('anim','Rendering the animation…',900000);else if(k==='change'){$('#in').value='Change it: ';$('#in').focus()}
 else if(k==='script'){if(AN.cur&&AN.cur.script)add('a','',fmt('```python\n'+AN.cur.script+'\n```'))}else if(k==='folder')anFolder();else if(k==='check')anCheck();
 else if(k==='open')anOpen(a);else if(k==='del'){try{localStorage.removeItem('zan_'+a)}catch(x){}ls.set('zani',JSON.stringify(anIndex().filter(x=>x.id!==a)));anShowScenes()}});

/* Hook the new mode into the app without changing app.js */
(function(){const sel=$('#mode');if(sel&&![...sel.options].some(o=>o.value==='a')){const o=document.createElement('option');o.value='a';o.textContent='ZINO ANIMATE';sel.appendChild(o)}
 const _s=window.send,_y=window.sys,_u=window.ui,_r=window.render;
 window.send=function(text,img){if(mode==='a'&&!img&&typeof text==='string'){const t=text.trim();if(t&&!busy&&anCmd(t))return}return _s.apply(this,arguments)};
 window.sys=function(){return mode==='a'?AN_CHAT_SYS+(AN.cur?' The current scene is “'+AN.cur.name+'”.':''):_y()};
 window.ui=function(){_u();if(mode==='a'){$('#t').textContent='ZINO ANIMATE';$('#in').placeholder='Describe a scene: make a campfire at night'}};
 window.render=function(){_r();if(mode==='a'&&!hist.length){const f=$('#log').firstChild;if(f)f.textContent=AN_HELLO}};
 if(mode==='a'){window.ui();window.render()}
 const css=document.createElement('style');css.textContent='#antools{display:none;gap:8px;overflow-x:auto;padding:0 14px 6px;flex:none;align-items:center}#antools button{flex:none;white-space:nowrap}#anstat{flex:none;font-size:12.5px;font-weight:700;padding:0 6px}.tb img.anim{max-width:31%}';document.head.appendChild(css);
 const bar=document.createElement('div');bar.id='antools';const sp=document.createElement('span');sp.id='anstat';sp.textContent='🔴 Blender';bar.appendChild(sp);
 [['🔧 Set up','!setup'],['🎬 New scene','Make a scene: '],['✏️ Change','Change it: '],['🖼 Preview','!still'],['🎞 Animation','!anim'],['📁 Folder','!folder'],['🗂 Scenes','!scenes']].forEach(x=>{const c=document.createElement('button');c.className='cbb';c.textContent=x[0];
  c.onclick=()=>{if(x[1][0]==='!'){const k=x[1].slice(1);if(k==='setup')anSetup();else if(k==='still')anSimple('still','Rendering a new preview…',240000);else if(k==='anim')anSimple('anim','Rendering the animation…',900000);else if(k==='folder')anFolder();else anShowScenes()}else{$('#in').value=x[1];$('#in').focus()}};bar.appendChild(c)});
 const lg=$('#log');if(lg&&lg.parentNode)lg.parentNode.insertBefore(bar,lg);
 setInterval(()=>{const on=mode==='a'&&document.body.classList.contains('chat');bar.style.display=on?'flex':'none';if(on)anBadge()},4000);
 setInterval(()=>{bar.style.display=(mode==='a'&&document.body.classList.contains('chat'))?'flex':'none'},600);
 const d=document.createElement('details');d.innerHTML='<summary>🎬 ZINO ANIMATE</summary><label>Shared folder (inside your phone storage)</label><input id="anf"><label>Render engine</label><select id="ane"><option value="BLENDER_RENDER">Blender Render (fast, best on phones)</option><option value="CYCLES">Cycles (slow, nicer light)</option></select><label>Preview size</label><select id="anr"><option value="480x270">Small 480×270</option><option value="640x360">Medium 640×360</option><option value="960x540">Large 960×540</option></select><label>Animation length</label><select id="ann"><option value="48">2 seconds (48 frames)</option><option value="72">3 seconds (72 frames)</option><option value="120">5 seconds (120 frames)</option></select><label>Self-Debugger fix rounds</label><select id="anx"><option value="0">Off</option><option value="2">2 rounds</option><option value="3">3 rounds</option></select><div class="row"><button id="ansb">Set up Blender link</button></div><div class="st" id="anst2"></div><div class="st">Winlator’s D: drive is your Download folder, so the default folder Download/ZINO_Animate is D:\\ZINO_Animate. Use ZINO ANIMATE by choosing it under Personality and mode.</div>';
 const card=$('#card2');if(card){const all=[...card.querySelectorAll('details')],ph=all.find(x=>/Phone/.test(x.textContent.slice(0,16)));if(ph)card.insertBefore(d,ph);else card.appendChild(d)}
 const load=()=>{[['anf','Download/ZINO_Animate'],['ane','BLENDER_RENDER'],['anr','640x360'],['ann','72'],['anx','3']].forEach(x=>{const el=$('#'+x[0]);if(el)el.value=ls.get(x[0],x[1])});const s=$('#anst2');if(s)s.textContent=(N&&N.fileOp)?anStatusMsg():'Open this in the installed app.'};load();
 ['anf','ane','anr','ann','anx'].forEach(id=>{const el=$('#'+id);if(el)el.onchange=()=>ls.set(id,id==='anf'?(el.value.trim()||'Download/ZINO_Animate'):el.value)});
 const sb=$('#ansb');if(sb)sb.onclick=anSetup;const st=$('#st');if(st)st.addEventListener('click',()=>setTimeout(load,0))})();
