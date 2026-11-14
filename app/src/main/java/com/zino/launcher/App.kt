package com.zino.launcher

import android.annotation.SuppressLint
import android.app.Activity
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.pm.ServiceInfo
import android.graphics.PixelFormat
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.IBinder
import android.provider.Settings
import android.speech.tts.TextToSpeech
import android.Manifest
import android.accessibilityservice.AccessibilityService
import android.content.pm.PackageManager
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.view.Display
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import android.graphics.Bitmap
import android.hardware.display.DisplayManager
import android.media.ImageReader
import android.media.MediaPlayer
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.os.Handler
import android.os.Looper
import android.util.Base64
import android.util.DisplayMetrics
import java.io.ByteArrayOutputStream
import java.io.File
import java.util.Locale
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import kotlin.math.abs
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.provider.AlarmClock
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

class MainActivity : Activity() {
    private lateinit var web: WebView

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        web = WebView(this)
        web.settings.javaScriptEnabled = true
        web.settings.domStorageEnabled = true
        web.addJavascriptInterface(Bridge(this, web), "ZinoNative")
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest): Boolean {
                if (r.url.scheme == "file") return false
                try {
                    startActivity(Intent(Intent.ACTION_VIEW, r.url).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                } catch (e: Exception) {
                }
                return true
            }
        }
        setContentView(web)
        web.loadUrl("file:///android_asset/index.html")
    }
}

class Bridge(private val ctx: Activity, private val web: WebView) {
    private val sp = ctx.getSharedPreferences("zino", Context.MODE_PRIVATE)
    private val alias = mapOf("yt" to "youtube", "insta" to "instagram", "ig" to "instagram",
        "fb" to "facebook", "wa" to "whatsapp", "gmaps" to "maps", "tt" to "tiktok")

    private fun norm(s: String) = s.lowercase().filter { it.isLetterOrDigit() }

    private fun lev(a: String, b: String): Int {
        val d = IntArray(b.length + 1) { it }
        for (i in 1..a.length) {
            var p = d[0]
            d[0] = i
            for (j in 1..b.length) {
                val t = d[j]
                d[j] = minOf(d[j] + 1, d[j - 1] + 1, p + if (a[i - 1] == b[j - 1]) 0 else 1)
                p = t
            }
        }
        return d[b.length]
    }

    private fun score(n: String, w: String): Int {
        if (n == w) return 100
        if (n.startsWith(w)) return 80
        if (n.contains(w)) return 60
        if (n.length >= 3 && w.contains(n)) return 40
        val m = maxOf(n.length, w.length)
        return if (m >= 4 && lev(n, w) * 100 / m <= 30) 30 else 0
    }

    private var tts: TextToSpeech? = null
    private var ttsReady = false
    private var queued: String? = null

    @JavascriptInterface
    fun speak(text: String) {
        ctx.runOnUiThread {
            val t = tts
            if (t == null) {
                queued = text
                tts = TextToSpeech(ctx.applicationContext) { st ->
                    if (st == TextToSpeech.SUCCESS) {
                        ttsReady = true
                        tts?.setLanguage(Locale.getDefault())
                        queued?.let { q -> tts?.let { t2 -> say(t2, q) } }
                        queued = null
                    }
                }
            } else if (ttsReady) {
                say(t, text)
            }
        }
    }

    private fun say(t: TextToSpeech, text: String) {
        t.setSpeechRate(sp.getFloat("rate", 1.0f))
        t.setPitch(sp.getFloat("pitch", 1.0f))
        t.speak(text, TextToSpeech.QUEUE_FLUSH, null, "zino")
    }

    @JavascriptInterface
    fun setVoiceTune(rate: Double, pitch: Double) {
        sp.edit().putFloat("rate", rate.toFloat()).putFloat("pitch", pitch.toFloat()).apply()
    }

    @JavascriptInterface
    fun stopSpeak() {
        ctx.runOnUiThread {
            tts?.stop()
            try {
                player?.stop()
            } catch (e: Exception) {
            }
        }
    }

    @JavascriptInterface
    fun closeAssist() {
        if (ctx is AssistActivity) ctx.runOnUiThread { ctx.finish() }
    }

    @JavascriptInterface
    fun startOverlay(): String {
        if (!Settings.canDrawOverlays(ctx)) {
            ctx.runOnUiThread {
                ctx.startActivity(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                    Uri.parse("package:" + ctx.packageName)))
            }
            return "perm"
        }
        ctx.startForegroundService(Intent(ctx, OverlayService::class.java))
        return "ok"
    }

    @JavascriptInterface
    fun stopOverlay() {
        ctx.stopService(Intent(ctx, OverlayService::class.java))
    }

    private var player: MediaPlayer? = null

    private fun play(path: String) {
        try {
            player?.release()
            val mp = MediaPlayer()
            mp.setDataSource(path)
            mp.setOnPreparedListener { it.start() }
            mp.setOnCompletionListener { it.release() }
            mp.prepareAsync()
            player = mp
        } catch (e: Exception) {
        }
    }

    private fun fishErr(msg: String) {
        ctx.runOnUiThread {
            web.evaluateJavascript("window.onFishErr&&window.onFishErr(" + JSONObject.quote(msg) + ")", null)
        }
    }

    @JavascriptInterface
    fun speakFish(text: String, voiceId: String, model: String) {
        val key = sp.getString("key_fish", "") ?: ""
        Thread {
            try {
                val body = JSONObject().put("text", text).put("format", "mp3")
                if (voiceId.isNotEmpty()) body.put("reference_id", voiceId)
                val c = URL("https://api.fish.audio/v1/tts").openConnection() as HttpURLConnection
                c.requestMethod = "POST"
                c.connectTimeout = 20000
                c.readTimeout = 60000
                c.doOutput = true
                c.setRequestProperty("Authorization", "Bearer " + key)
                c.setRequestProperty("Content-Type", "application/json")
                c.setRequestProperty("model", model)
                c.outputStream.use { it.write(body.toString().toByteArray()) }
                val code = c.responseCode
                if (code !in 200..299) {
                    val err = c.errorStream?.bufferedReader()?.readText() ?: ""
                    fishErr("error " + code + " " + err.take(120))
                } else {
                    val f = File(ctx.cacheDir, "zino_voice.mp3")
                    c.inputStream.use { i -> f.outputStream().use { o -> i.copyTo(o) } }
                    ctx.runOnUiThread { play(f.absolutePath) }
                }
            } catch (e: Exception) {
                fishErr(e.message ?: "network error")
            }
        }.start()
    }

    @JavascriptInterface
    fun takeShot(): String {
        val s = ShotStore.b64 ?: ""
        ShotStore.b64 = null
        return s
    }

    @JavascriptInterface
    fun requestShot(): Boolean {
        if (ctx is AssistActivity) {
            ctx.runOnUiThread { ctx.askCapture() }
            return true
        }
        return false
    }

    private var rec: SpeechRecognizer? = null

    private fun js(code: String) {
        ctx.runOnUiThread { web.evaluateJavascript(code, null) }
    }

    @JavascriptInterface
    fun startListening(): String {
        if (ctx.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            ctx.runOnUiThread { ctx.requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), 55) }
            return "perm"
        }
        if (!SpeechRecognizer.isRecognitionAvailable(ctx)) return "none"
        ctx.runOnUiThread {
            try {
                tts?.stop()
                player?.stop()
            } catch (e: Exception) {
            }
            rec?.destroy()
            val r = SpeechRecognizer.createSpeechRecognizer(ctx)
            r.setRecognitionListener(object : RecognitionListener {
                override fun onReadyForSpeech(p: Bundle?) {
                    js("window.onListening&&window.onListening()")
                }

                override fun onBeginningOfSpeech() {}

                override fun onRmsChanged(v: Float) {}

                override fun onBufferReceived(b: ByteArray?) {}

                override fun onEndOfSpeech() {}

                override fun onError(e: Int) {
                    js("window.onSttErr&&window.onSttErr(" + e + ")")
                }

                override fun onResults(b: Bundle?) {
                    val t = b?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull() ?: ""
                    js("window.onHeard&&window.onHeard(" + JSONObject.quote(t) + ")")
                }

                override fun onPartialResults(b: Bundle?) {
                    val t = b?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull() ?: ""
                    js("window.onPartial&&window.onPartial(" + JSONObject.quote(t) + ")")
                }

                override fun onEvent(t: Int, p: Bundle?) {}
            })
            val i = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
            r.startListening(i)
            rec = r
        }
        return "ok"
    }

    @JavascriptInterface
    fun stopListening() {
        ctx.runOnUiThread {
            try {
                rec?.stopListening()
            } catch (e: Exception) {
            }
        }
    }

    @JavascriptInterface
    fun accessOn(): Boolean = ZinoAccess.inst != null

    @JavascriptInterface
    fun openAccessibility() {
        ctx.runOnUiThread {
            ctx.startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }
    }

    @JavascriptInterface
    fun setAuto(on: Boolean) {
        sp.edit().putBoolean("auto_screen", on).apply()
    }

    @JavascriptInterface
    fun getAuto(): Boolean = sp.getBoolean("auto_screen", false)

    @JavascriptInterface
    fun takeShotText(): String {
        val s = ShotStore.text ?: ""
        ShotStore.text = null
        return s
    }

    @JavascriptInterface
    fun hasKeyFor(w: String): Boolean = (sp.getString("key_" + w, "") ?: "").isNotEmpty()

    @JavascriptInterface
    fun setKeyFor(w: String, k: String) {
        sp.edit().putString("key_" + w, k.trim()).apply()
    }

    @JavascriptInterface
    fun askCompat(id: String, url: String, body: String) {
        val key = sp.getString("key_oa", "") ?: ""
        Thread {
            val out = try {
                if (!url.startsWith("https://")) throw Exception("The address must start with https://")
                val c = URL(url).openConnection() as HttpURLConnection
                c.requestMethod = "POST"
                c.connectTimeout = 20000
                c.readTimeout = 60000
                c.doOutput = true
                c.setRequestProperty("Content-Type", "application/json")
                c.setRequestProperty("Authorization", "Bearer " + key)
                c.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 13; ZINO)")
                c.outputStream.use { it.write(body.toByteArray()) }
                val code = c.responseCode
                val s = if (code in 200..299) c.inputStream else c.errorStream
                JSONObject().put("code", code).put("body", s?.bufferedReader()?.readText() ?: "").toString()
            } catch (e: Exception) {
                JSONObject().put("code", 0).put("body", e.message ?: "network error").toString()
            }
            ctx.runOnUiThread {
                web.evaluateJavascript("window.onAsk(" + JSONObject.quote(id) + "," + JSONObject.quote(out) + ")", null)
            }
        }.start()
    }

    @JavascriptInterface
    fun hasKey(): Boolean = (sp.getString("key", "") ?: "").isNotEmpty()

    @JavascriptInterface
    fun setKey(k: String) {
        sp.edit().putString("key", k.trim()).apply()
    }

    @JavascriptInterface
    fun openApp(name: String): String {
        var want = norm(name)
        alias[want]?.let { want = it }
        if (want.isEmpty()) return JSONObject().put("ok", false).put("suggest", JSONArray()).toString()
        val pm = ctx.packageManager
        val q = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
        val scored = pm.queryIntentActivities(q, 0)
            .map { Triple(it.loadLabel(pm).toString(), it.activityInfo.packageName, 0) }
            .map { Triple(it.first, it.second, score(norm(it.first), want)) }
            .filter { it.third > 0 }
            .sortedWith(compareByDescending<Triple<String, String, Int>> { it.third }.thenBy { it.first.length })
        val best = scored.firstOrNull()
        if (best != null && best.third >= 30) {
            val li = pm.getLaunchIntentForPackage(best.second)
            if (li != null) {
                li.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                ctx.runOnUiThread {
                    try {
                        ctx.startActivity(li)
                    } catch (e: Exception) {
                    }
                }
                return JSONObject().put("ok", true).put("label", best.first).toString()
            }
        }
        return JSONObject().put("ok", false)
            .put("suggest", JSONArray(scored.take(3).map { it.first })).toString()
    }

    @JavascriptInterface
    fun setAlarm(h: Int, m: Int, msg: String): Boolean {
        val i = Intent(AlarmClock.ACTION_SET_ALARM)
            .putExtra(AlarmClock.EXTRA_HOUR, h)
            .putExtra(AlarmClock.EXTRA_MINUTES, m)
            .putExtra(AlarmClock.EXTRA_MESSAGE, msg)
            .putExtra(AlarmClock.EXTRA_SKIP_UI, true)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        ctx.runOnUiThread {
            try {
                ctx.startActivity(i)
            } catch (e: Exception) {
            }
        }
        return true
    }

    @JavascriptInterface
    fun ask(id: String, model: String, body: String) {
        val key = sp.getString("key", "") ?: ""
        Thread {
            val out = try {
                val c = URL("https://generativelanguage.googleapis.com/v1beta/models/" +
                    Uri.encode(model) + ":generateContent").openConnection() as HttpURLConnection
                c.requestMethod = "POST"
                c.connectTimeout = 20000
                c.readTimeout = 60000
                c.doOutput = true
                c.setRequestProperty("Content-Type", "application/json")
                c.setRequestProperty("x-goog-api-key", key)
                c.outputStream.use { it.write(body.toByteArray()) }
                val code = c.responseCode
                val s = if (code in 200..299) c.inputStream else c.errorStream
                JSONObject().put("code", code).put("body", s.bufferedReader().readText()).toString()
            } catch (e: Exception) {
                JSONObject().put("code", 0).put("body", e.message ?: "network error").toString()
            }
            ctx.runOnUiThread {
                web.evaluateJavascript("window.onAsk(" + JSONObject.quote(id) + "," + JSONObject.quote(out) + ")", null)
            }
        }.start()
    }
}

class AssistActivity : Activity() {
    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val web = WebView(this)
        web.setBackgroundColor(0)
        web.settings.javaScriptEnabled = true
        web.settings.domStorageEnabled = true
        web.addJavascriptInterface(Bridge(this, web), "ZinoNative")
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest): Boolean {
                if (r.url.scheme == "file") return false
                try {
                    startActivity(Intent(Intent.ACTION_VIEW, r.url).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                } catch (e: Exception) {
                }
                return true
            }
        }
        setContentView(web)
        val q = if (intent.getBooleanExtra("shot", false)) "?assist=1&shot=1" else if (intent.getBooleanExtra("auto", false)) "?assist=1&auto=1" else "?assist=1"
        web.loadUrl("file:///android_asset/index.html" + q)
    }

    fun askCapture() {
        val mpm = getSystemService(MediaProjectionManager::class.java)
        startActivityForResult(mpm.createScreenCaptureIntent(), 77)
    }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == 77 && resultCode == RESULT_OK && data != null) {
            val i = Intent(this, CaptureService::class.java)
                .putExtra("code", resultCode)
                .putExtra("data", data)
            startForegroundService(i)
            finish()
        }
    }
}

class OverlayService : Service() {
    private var wm: WindowManager? = null
    private var orb: View? = null

    companion object {
        @Volatile
        var inst: OverlayService? = null

        fun hide(h: Boolean) {
            inst?.orb?.post { inst?.orb?.visibility = if (h) View.INVISIBLE else View.VISIBLE }
        }
    }

    override fun onBind(i: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        inst = this
        val ch = "zino_overlay"
        getSystemService(NotificationManager::class.java)
            .createNotificationChannel(NotificationChannel(ch, "ZINO orb", NotificationManager.IMPORTANCE_MIN))
        val n = Notification.Builder(this, ch)
            .setContentTitle("ZINO is ready")
            .setContentText("Tap the floating orb to talk to ZINO")
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .build()
        if (Build.VERSION.SDK_INT >= 34) {
            startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
        } else {
            startForeground(1, n)
        }
        addOrb()
    }

    private fun openCard() {
        val auto = getSharedPreferences("zino", Context.MODE_PRIVATE).getBoolean("auto_screen", false)
        val acc = ZinoAccess.inst
        if (auto && acc != null && Build.VERSION.SDK_INT >= 30) {
            orb?.visibility = View.INVISIBLE
            Handler(Looper.getMainLooper()).postDelayed({
                ShotStore.text = acc.screenText()
                acc.shot { b64 ->
                    ShotStore.b64 = b64
                    orb?.visibility = View.VISIBLE
                    startActivity(Intent(this@OverlayService, AssistActivity::class.java)
                        .putExtra("auto", b64.isNotEmpty())
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                }
            }, 150)
        } else {
            startActivity(Intent(this, AssistActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }
    }

    private fun addOrb() {
        val d = resources.displayMetrics.density
        val size = (56 * d).toInt()
        val v = View(this)
        val bg = GradientDrawable(GradientDrawable.Orientation.TL_BR,
            intArrayOf(0xFF8FD2FF.toInt(), 0xFF1F5BFF.toInt(), 0xFF050B3A.toInt()))
        bg.shape = GradientDrawable.OVAL
        v.background = bg
        v.elevation = 8 * d
        val lp = WindowManager.LayoutParams(size, size,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
            PixelFormat.TRANSLUCENT)
        lp.gravity = Gravity.TOP or Gravity.START
        lp.x = 0
        lp.y = (200 * d).toInt()
        var sx = 0f
        var sy = 0f
        var ox = 0
        var oy = 0
        var moved = false
        v.setOnTouchListener { _, e ->
            when (e.action) {
                MotionEvent.ACTION_DOWN -> {
                    sx = e.rawX
                    sy = e.rawY
                    ox = lp.x
                    oy = lp.y
                    moved = false
                    true
                }
                MotionEvent.ACTION_MOVE -> {
                    val dx = (e.rawX - sx).toInt()
                    val dy = (e.rawY - sy).toInt()
                    if (abs(dx) > 10 || abs(dy) > 10) moved = true
                    lp.x = ox + dx
                    lp.y = oy + dy
                    wm?.updateViewLayout(v, lp)
                    true
                }
                MotionEvent.ACTION_UP -> {
                    if (!moved) openCard()
                    true
                }
                else -> false
            }
        }
        wm = getSystemService(WindowManager::class.java)
        wm?.addView(v, lp)
        orb = v
    }

    override fun onDestroy() {
        orb?.let {
            try {
                wm?.removeView(it)
            } catch (e: Exception) {
            }
        }
        inst = null
        super.onDestroy()
    }
}

object ShotStore {
    @Volatile
    var b64: String? = null

    @Volatile
    var text: String? = null
}

class CaptureService : Service() {
    override fun onBind(i: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        getSystemService(NotificationManager::class.java)
            .createNotificationChannel(NotificationChannel("zino_capture", "ZINO screen", NotificationManager.IMPORTANCE_MIN))
        val n = Notification.Builder(this, "zino_capture")
            .setContentTitle("ZINO is looking at your screen")
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .build()
        if (Build.VERSION.SDK_INT >= 29) {
            startForeground(2, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION)
        } else {
            startForeground(2, n)
        }
        val code = intent?.getIntExtra("code", 0) ?: 0
        val data = intent?.getParcelableExtra<Intent>("data")
        if (data == null) {
            stopSelf()
            return START_NOT_STICKY
        }
        OverlayService.hide(true)
        Handler(Looper.getMainLooper()).postDelayed({ capture(code, data) }, 700)
        return START_NOT_STICKY
    }

    @Suppress("DEPRECATION")
    private fun capture(code: Int, data: Intent) {
        val mpm = getSystemService(MediaProjectionManager::class.java)
        val mp = mpm.getMediaProjection(code, data)
        val dm = DisplayMetrics()
        getSystemService(WindowManager::class.java).defaultDisplay.getRealMetrics(dm)
        val w = dm.widthPixels
        val h = dm.heightPixels
        val reader = ImageReader.newInstance(w, h, PixelFormat.RGBA_8888, 2)
        val handler = Handler(Looper.getMainLooper())
        mp.registerCallback(object : MediaProjection.Callback() {}, handler)
        val vd = mp.createVirtualDisplay("zino", w, h, dm.densityDpi,
            DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR, reader.surface, null, handler)
        var done = false
        reader.setOnImageAvailableListener({ r ->
            if (!done) {
                val img = r.acquireLatestImage()
                if (img != null) {
                    done = true
                    try {
                        val plane = img.planes[0]
                        val rowPad = plane.rowStride - plane.pixelStride * w
                        val bmp = Bitmap.createBitmap(w + rowPad / plane.pixelStride, h, Bitmap.Config.ARGB_8888)
                        bmp.copyPixelsFromBuffer(plane.buffer)
                        val crop = Bitmap.createBitmap(bmp, 0, 0, w, h)
                        val scale = 1280f / maxOf(w, h)
                        val small = Bitmap.createScaledBitmap(crop, (w * scale).toInt(), (h * scale).toInt(), true)
                        val bos = ByteArrayOutputStream()
                        small.compress(Bitmap.CompressFormat.JPEG, 75, bos)
                        ShotStore.b64 = Base64.encodeToString(bos.toByteArray(), Base64.NO_WRAP)
                    } catch (e: Exception) {
                        ShotStore.b64 = ""
                    }
                    img.close()
                    vd.release()
                    mp.stop()
                    reader.close()
                    OverlayService.hide(false)
                    startActivity(Intent(this, AssistActivity::class.java)
                        .putExtra("shot", true)
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                    stopSelf()
                }
            }
        }, handler)
    }
}

class ZinoAccess : AccessibilityService() {
    companion object {
        @Volatile
        var inst: ZinoAccess? = null
    }

    override fun onServiceConnected() {
        super.onServiceConnected()
        inst = this
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {}

    override fun onInterrupt() {}

    override fun onUnbind(intent: Intent?): Boolean {
        inst = null
        return super.onUnbind(intent)
    }

    fun screenText(): String {
        val sb = StringBuilder()
        fun walk(n: AccessibilityNodeInfo?, depth: Int) {
            if (n == null || sb.length > 1800 || depth > 25) return
            val t = n.text?.toString() ?: n.contentDescription?.toString()
            if (!t.isNullOrBlank() && n.isVisibleToUser) {
                sb.append(t.trim().take(120)).append(" | ")
            }
            for (i in 0 until n.childCount) {
                walk(n.getChild(i), depth + 1)
            }
        }
        try {
            walk(rootInActiveWindow, 0)
        } catch (e: Exception) {
        }
        return sb.toString()
    }

    fun shot(cb: (String) -> Unit) {
        if (Build.VERSION.SDK_INT < 30) {
            cb("")
            return
        }
        takeScreenshot(Display.DEFAULT_DISPLAY, mainExecutor,
            object : AccessibilityService.TakeScreenshotCallback {
                override fun onSuccess(r: AccessibilityService.ScreenshotResult) {
                    var out = ""
                    try {
                        val hw = Bitmap.wrapHardwareBuffer(r.hardwareBuffer, r.colorSpace)
                        if (hw != null) {
                            val sw = hw.copy(Bitmap.Config.ARGB_8888, false)
                            val scale = minOf(1f, 1280f / maxOf(sw.width, sw.height))
                            val small = Bitmap.createScaledBitmap(sw, (sw.width * scale).toInt(), (sw.height * scale).toInt(), true)
                            val bos = ByteArrayOutputStream()
                            small.compress(Bitmap.CompressFormat.JPEG, 75, bos)
                            out = Base64.encodeToString(bos.toByteArray(), Base64.NO_WRAP)
                        }
                        r.hardwareBuffer.close()
                    } catch (e: Exception) {
                    }
                    cb(out)
                }

                override fun onFailure(errorCode: Int) {
                    cb("")
                }
            })
    }
}

    