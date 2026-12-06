/* ZINO ANIMATE - part 1 of 3: Blender link, job builder (needs the Project Studio files) */
const AN={running:false,cancel:false,cur:null,log:[],stage:0,tr:null,imgs:[],pending:null,jobn:0,wait:0};
const ANST=['Plan','Script','Send','Build','Render','Fix','Done'];
const anCfg=()=>{const r=String(ls.get('anr','640x360')||'640x360').split('x').map(Number);
 return{folder:String(ls.get('anf','Download/ZINO_Animate')||'Download/ZINO_Animate').replace(/^\/+|\/+$/g,''),engine:ls.get('ane','BLENDER_RENDER'),rx:r[0]||640,ry:r[1]||360,frames:+ls.get('ann','72')||72,fix:Math.max(0,Math.min(3,+ls.get('anx','3')))}};
function anNative(o){if(!N||!N.fileOp)return{ok:false,msg:'This needs the newest app version.'};
 try{return JSON.parse(N.fileOp(JSON.stringify(Object.assign({folder:anCfg().folder},o))))}catch(e){return{ok:false,msg:String(e&&e.message||e)}}}

/* The link that runs inside Blender 2.78b (Python 3.5). It checks the inbox folder every second. */
const LISTENER_PY=`# ZINO Blender Link for Blender 2.78b (Python 3.5)
# Window mode: Text Editor > Open > this file > Run Script (Alt+P).
# Background mode (no window): blender.exe -b -P this_file.py
import bpy, os, sys, io, json, time, glob, traceback

def _base():
    # ZINO fills this in when you tap Set up. If that folder is not there, the old automatic search below is used.
    fixed = r'__ZINO_BASE__'
    if os.path.isdir(fixed):
        return fixed
    try:
        return os.path.dirname(os.path.abspath(__file__))
    except NameError:
        pass
    for i, a in enumerate(sys.argv):
        if a in ('-P', '--python') and i + 1 < len(sys.argv):
            return os.path.dirname(os.path.abspath(sys.argv[i + 1]))
    for t in bpy.data.texts:
        if t.filepath and 'zino_listener' in t.filepath.lower():
            return os.path.dirname(bpy.path.abspath(t.filepath))
    return os.getcwd()

BASE = _base()
INBOX = os.path.join(BASE, 'inbox')
OUT = os.path.join(BASE, 'outbox')
BACKUPS = os.path.join(BASE, 'backups')
CRASHED = os.path.join(BASE, 'crashed')
LOCK = os.path.join(BASE, 'running.lock')
CURRENT = os.path.join(BASE, 'current_job.txt')
RECOVERING = os.path.join(BASE, 'recovering.flag')
TRACE = os.path.join(BASE, 'zino_trace.txt')
for _d in (INBOX, OUT, BACKUPS, CRASHED):
    if not os.path.isdir(_d):
        os.makedirs(_d)

def trace(msg):
    # Writes one line and closes the file at once, so the last line survives a hard crash of Blender.
    try:
        with open(TRACE, 'a') as f:
            f.write(time.strftime('%H:%M:%S') + ' ' + msg + '\\n')
    except Exception:
        pass

try:
    if os.path.getsize(TRACE) > 60000:
        with open(TRACE, 'r') as f:
            _keep = f.readlines()[-150:]
        with open(TRACE, 'w') as f:
            f.writelines(_keep)
except Exception:
    pass
trace('--- start (' + ('background' if bpy.app.background else 'window') + ') ' + BASE)
STATE = {'busy': False, 'last': '', 'jobs': 0, 'recovered': '', 'crashed_job': '',
         'slot': 0, 'backup_at': time.time(), 'backup_sig': None, 'clean_at': time.time()}
try:
    bpy.context.user_preferences.filepaths.file_preview_type = 'NONE'
    trace('file previews off')
except Exception:
    trace('could not turn file previews off')
BACKUP_EVERY = 120
BACKUP_SLOTS = 3
# Finished work is never deleted by the cleanup below.
PROTECT = ('.blend', '.blend1', '.mp4', '.png', '.jpg', '.jpeg', '.avi', '.mkv', '.mov', '.exr')

def beat(note):
    try:
        with open(os.path.join(BASE, 'status.json'), 'w') as f:
            json.dump({'alive': time.time(), 'note': note, 'blender': bpy.app.version_string,
                       'busy': STATE['busy'], 'last': STATE['last'], 'jobs': STATE['jobs'],
                       'recovered': STATE['recovered'], 'crashed_job': STATE['crashed_job']}, f)
    except Exception:
        pass

def _write(path, text):
    try:
        with open(path, 'w') as f:
            f.write(text)
    except Exception:
        pass

def _remove(path):
    try:
        os.remove(path)
    except Exception:
        pass

def scene_signature():
    try:
        total = 0.0
        for o in bpy.data.objects:
            total += o.location.x + o.location.y + o.location.z
        return (len(bpy.data.objects), round(total, 2), STATE['jobs'])
    except Exception:
        return None

def has_content():
    try:
        for o in bpy.data.objects:
            if o.type not in ('CAMERA', 'LAMP'):
                return True
    except Exception:
        pass
    return False

def save_backup(keep=False):
    # Saves a COPY of whatever is in the scene (the open file keeps its name).
    # keep=True writes a permanent file into the outbox. Otherwise 3 backup slots take turns.
    if not has_content():
        return ''
    try:
        if keep:
            p = os.path.join(OUT, 'zino_stopped_' + time.strftime('%Y%m%d_%H%M%S') + '.blend')
        else:
            STATE['slot'] = STATE['slot'] % BACKUP_SLOTS + 1
            p = os.path.join(BACKUPS, 'zino_backup_' + str(STATE['slot']) + '.blend')
        trace('saving ' + os.path.basename(p))
        bpy.ops.wm.save_as_mainfile(filepath=p, copy=True)
        trace('saved ' + os.path.basename(p))
        STATE['backup_at'] = time.time()
        STATE['backup_sig'] = scene_signature()
        return p
    except Exception:
        return ''

def maybe_backup():
    if STATE['jobs'] < 1:
        return
    if time.time() - STATE['backup_at'] < BACKUP_EVERY:
        return
    STATE['backup_at'] = time.time()
    sig = scene_signature()
    if sig is not None and sig != STATE['backup_sig']:
        save_backup()

def _old(path, seconds):
    try:
        return time.time() - os.path.getmtime(path) > seconds
    except Exception:
        return False

def cleanup_old():
    # Removes only stale temporary job files. Never touches .blend, .mp4, .png and other finished files.
    rules = ((INBOX, ('.py',), 86400),
             (INBOX, ('.running', '.crashed'), 86400),
             (OUT, ('.py.done',), 172800),
             (OUT, ('.json',), 259200),
             (CRASHED, ('.py',), 172800))
    removed = 0
    trace('cleanup start')
    for folder, exts, age in rules:
        try:
            names = os.listdir(folder)
        except Exception:
            continue
        for n in names:
            low = n.lower()
            if low.endswith(PROTECT) or not low.endswith(exts):
                continue
            if folder == OUT and low.endswith('.json') and not low.startswith('job_'):
                continue
            p = os.path.join(folder, n)
            if os.path.isfile(p) and _old(p, age):
                _remove(p)
                removed += 1
    STATE['clean_at'] = time.time()
    trace('cleanup done, removed ' + str(removed))
    return removed

def recover_after_crash():
    # A leftover lock file means the last session did not end cleanly (crash, Winlator closed).
    if not os.path.exists(LOCK):
        return
    name = ''
    try:
        with open(CURRENT, 'r') as f:
            name = f.read().strip()
    except Exception:
        pass
    if name:
        # The job that was running is NOT run again. Tell ZINO it failed and park the file.
        running = os.path.join(INBOX, name + '.py.running')
        if os.path.exists(running):
            try:
                os.replace(running, os.path.join(CRASHED, name + '.py'))
            except Exception:
                _remove(running)
        rp = os.path.join(OUT, name + '.json')
        if not os.path.exists(rp):
            try:
                with open(rp, 'w', encoding='utf-8') as f:
                    json.dump({'id': name, 'ok': False, 'crashed': True, 'scene_error': False, 'log': '', 'files': [],
                               'error': 'Blender stopped while building this scene. ZINO did not run it again.'}, f)
            except Exception:
                pass
        STATE['crashed_job'] = name
        _remove(CURRENT)
    cand = sorted(glob.glob(os.path.join(BACKUPS, 'zino_backup_*.blend')), key=os.path.getmtime)
    trace('previous session ended badly. crashed job: ' + (name or 'none') + ', backups: ' + str(len(cand)))
    if os.path.exists(RECOVERING):
        # The last restore attempt itself crashed Blender. Do not try again; park that backup.
        _remove(RECOVERING)
        if cand:
            try:
                os.replace(cand[-1], os.path.join(CRASHED, os.path.basename(cand[-1]) + '.bad'))
            except Exception:
                pass
        trace('restore skipped: the last restore crashed Blender')
        return
    if os.path.exists(os.path.join(BASE, 'NO_RECOVER')):
        trace('restore skipped: NO_RECOVER file found')
        return
    if cand and bpy.app.background:
        _write(RECOVERING, 'x')
        trace('restoring ' + os.path.basename(cand[-1]))
        try:
            bpy.ops.wm.open_mainfile(filepath=cand[-1])
            STATE['recovered'] = os.path.basename(cand[-1])
            trace('restored')
        except Exception:
            trace('restore failed')
        _remove(RECOVERING)

def run_job(path):
    name = os.path.basename(path)[:-3]
    running = path + '.running'
    try:
        os.replace(path, running)
        path = running
    except Exception:
        pass
    _write(CURRENT, name)
    trace('job start ' + name)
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
    _remove(CURRENT)
    trace('job end ' + name + (' ok' if res.get('ok') else ' FAILED'))
    STATE['jobs'] += 1
    STATE['last'] = name

def process_one():
    jobs = sorted(glob.glob(os.path.join(INBOX, '*.py')))
    if not jobs:
        return False
    STATE['busy'] = True
    beat('busy')
    try:
        run_job(jobs[0])
    finally:
        STATE['busy'] = False
    save_backup()
    beat('idle')
    return True

class ZinoLink(bpy.types.Operator):
    bl_idname = 'wm.zino_link'
    bl_label = 'ZINO Blender Link'
    _timer = None

    def modal(self, context, event):
        if event.type == 'TIMER' and not STATE['busy']:
            beat('idle')
            if not process_one():
                maybe_backup()
                if time.time() - STATE['clean_at'] > 3600:
                    cleanup_old()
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

def _bg_loop():
    # Used when Blender runs without a window (blender.exe -b -P zino_listener.py).
    print('ZINO Blender Link (background) is running. Folder: ' + BASE)
    trace('background loop running')
    stop = os.path.join(BASE, 'STOP')
    try:
        while True:
            if os.path.exists(stop):
                _remove(stop)
                break
            if not process_one():
                maybe_backup()
                if time.time() - STATE['clean_at'] > 3600:
                    cleanup_old()
            beat('idle')
            time.sleep(1.0)
    finally:
        # Stopping: keep whatever is left in the scene, then mark a clean exit.
        trace('stopping')
        save_backup(True)
        _remove(LOCK)
        beat('stopped')
        trace('stopped cleanly')

recover_after_crash()
cleanup_old()
_write(LOCK, str(os.getpid()) + ' ' + str(time.time()))
trace('ready')

if bpy.app.background:
    _bg_loop()
elif not bpy.app.driver_namespace.get('zino_link'):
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
    sc = bpy.context.scene
    if obj.name not in sc.objects:
        sc.objects.link(obj)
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

ZINO_MAX_OBJECTS = 80
ZINO_MAX_LAMPS = 6

def zino_exists(name):
    return name in bpy.data.objects

def zino_remove(o):
    sc = bpy.context.scene
    try:
        sc.objects.unlink(o)
    except Exception:
        pass
    try:
        bpy.data.objects.remove(o)
    except Exception:
        pass

def zino_dedupe():
    sc = bpy.context.scene
    seen = set()
    removed = []
    lamps = 0
    solid = 0
    for o in list(sc.objects):
        if o.type == 'CAMERA':
            continue
        if o.type == 'LAMP':
            lamps += 1
            if lamps > ZINO_MAX_LAMPS:
                removed.append(o.name)
                zino_remove(o)
            continue
        nv = len(o.data.vertices) if o.type == 'MESH' else 0
        key = (o.type, nv, tuple(round(x, 3) for x in o.location), tuple(round(x, 3) for x in o.scale), tuple(round(x, 3) for x in o.rotation_euler))
        if key in seen:
            removed.append(o.name)
            zino_remove(o)
            continue
        seen.add(key)
        solid += 1
        if solid > ZINO_MAX_OBJECTS:
            removed.append(o.name)
            zino_remove(o)
    R['removed'] = removed[:40]

def zino_inventory():
    out = []
    for o in bpy.context.scene.objects:
        out.append([o.name, o.type, [round(x, 1) for x in o.location]])
    return out[:70]

def zino_run_body():
    g = {'bpy': bpy, 'math': math, 'random': random, 'Vector': Vector, 'Euler': Euler, 'Color': Color,
         'zino_look_at': zino_look_at, 'zino_add': zino_add, 'zino_exists': zino_exists, 'zino_material': zino_material, '__name__': 'zino_scene'}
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
            zino_dedupe()
            zino_finish()
            R['objects'] = zino_inventory()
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
