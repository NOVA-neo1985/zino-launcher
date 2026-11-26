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
import android.animation.ValueAnimator
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RadialGradient
import android.graphics.Shader
import android.view.animation.LinearInterpolator
import android.view.animation.OvershootInterpolator
import kotlin.math.PI
import kotlin.math.sin
import android.accessibilityservice.GestureDescription
import android.graphics.Path
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import android.widget.TextView
import android.widget.Toast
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
    fun startWake(): String {
        if (ctx.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            ctx.runOnUiThread { ctx.requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), 56) }
            return "perm"
        }
        if (!Settings.canDrawOverlays(ctx)) return "overlay"
        ctx.startForegroundService(Intent(ctx, WakeService::class.java))
        return "ok"
    }

    @JavascriptInterface
    fun stopWake() {
        ctx.stopService(Intent(ctx, WakeService::class.java))
    }

    @JavascriptInterface
    fun wakeOn(): Boolean = WakeService.inst != null

    @JavascriptInterface
    fun calibrate(): String {
        val o = OverlayService.inst ?: return "needorb"
        ctx.runOnUiThread { o.calibrate() }
        return "ok"
    }

    @JavascriptInterface
    fun calState(): String {
        val l = sp.contains("g_land_stick_x") && sp.contains("g_land_jump_x")
        val p = sp.contains("g_port_stick_x") && sp.contains("g_port_jump_x")
        return if (l && p) "both" else if (l) "landscape" else if (p) "portrait" else "none"
    }

    @JavascriptInterface
    fun game(json: String): String {
        val z = ZinoAccess.inst ?: return "noaccess"
        return try {
            z.runGame(json)
        } catch (e: Exception) {
            "bad"
        }
    }

    @JavascriptInterface
    fun stopGame() {
        ZinoAccess.inst?.stopGame()
    }

    @JavascriptInterface
    fun setOrb(hue: Double, gray: Boolean, size: Int) {
        sp.edit().putFloat("orb_hue", hue.toFloat()).putBoolean("orb_gray", gray).putInt("orb_size", size).apply()
        ctx.runOnUiThread { OverlayService.inst?.rebuild() }
    }

    @JavascriptInterface
    fun gameDo(planJson: String): String {
        val a = ZinoAccess.inst ?: return "noaccess"
        try {
            val steps = JSONArray(planJson)
            ctx.runOnUiThread { a.runPlan(steps, 800) { } }
        } catch (e: Exception) {
            return "bad"
        }
        return "ok"
    }

    @JavascriptInterface
    fun agentStart(goal: String, minutes: Int, model: String, pkg: String, calJson: String): String {
        val key = sp.getString("key", "") ?: ""
        val cal = try {
            JSONObject(calJson)
        } catch (e: Exception) {
            JSONObject()
        }
        return GameAgent.start(goal, minutes.coerceIn(1, 30), model, pkg, cal, key)
    }

    @JavascriptInterface
    fun agentStartCompat(goal: String, minutes: Int, model: String, pkg: String, calJson: String, url: String): String {
        if (!url.startsWith("https://")) return "badurl"
        val key = sp.getString("key_oa", "") ?: ""
        val cal = try {
            JSONObject(calJson)
        } catch (e: Exception) {
            JSONObject()
        }
        return GameAgent.start(goal, minutes.coerceIn(1, 30), model, pkg, cal, key, url)
    }

    @JavascriptInterface
    fun agentStop() {
        GameAgent.stop("stopped from ZINO")
    }

    @JavascriptInterface
    fun agentOn(): Boolean = GameAgent.running

    @JavascriptInterface
    fun accessOn(): Boolean = ZinoAccess.inst != null

    @JavascriptInterface
    fun launchPkg(pkg: String): Boolean {
        val li = ctx.packageManager.getLaunchIntentForPackage(pkg) ?: return false
        li.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        ctx.runOnUiThread {
            try {
                ctx.startActivity(li)
            } catch (e: Exception) {
            }
        }
        return true
    }

    @JavascriptInterface
    fun calJson(): String {
        val key = if (sp.contains("g_land_stick_x") && sp.contains("g_land_jump_x")) "land"
        else if (sp.contains("g_port_stick_x") && sp.contains("g_port_jump_x")) "port"
        else return "{}"
        return JSONObject()
            .put("sx", sp.getFloat("g_" + key + "_stick_x", 0.15f).toDouble())
            .put("sy", sp.getFloat("g_" + key + "_stick_y", 0.7f).toDouble())
            .put("jx", sp.getFloat("g_" + key + "_jump_x", 0.88f).toDouble())
            .put("jy", sp.getFloat("g_" + key + "_jump_y", 0.72f).toDouble())
            .toString()
    }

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
import android.animation.ValueAnimator
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RadialGradient
import android.graphics.Shader
import android.view.animation.LinearInterpolator
import android.view.animation.OvershootInterpolator
import kotlin.math.PI
import kotlin.math.sin
import android.accessibilityservice.GestureDescription
import android.graphics.Path
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import android.widget.TextView
import android.widget.Toast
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
    fun startWake(): String {
        if (ctx.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            ctx.runOnUiThread { ctx.requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), 56) }
            return "perm"
        }
        if (!Settings.canDrawOverlays(ctx)) return "overlay"
        ctx.startForegroundService(Intent(ctx, WakeService::class.java))
        return "ok"
    }

    @JavascriptInterface
    fun stopWake() {
        ctx.stopService(Intent(ctx, WakeService::class.java))
    }

    @JavascriptInterface
    fun wakeOn(): Boolean = WakeService.inst != null

    @JavascriptInterface
    fun calibrate(): String {
        val o = OverlayService.inst ?: return "needorb"
        ctx.runOnUiThread { o.calibrate() }
        return "ok"
    }

    @JavascriptInterface
    fun calState(): String {
        val l = sp.contains("g_land_stick_x") && sp.contains("g_land_jump_x")
        val p = sp.contains("g_port_stick_x") && sp.contains("g_port_jump_x")
        return if (l && p) "both" else if (l) "landscape" else if (p) "portrait" else "none"
    }

    @JavascriptInterface
    fun game(json: String): String {
        val z = ZinoAccess.inst ?: return "noaccess"
        return try {
            z.runGame(json)
        } catch (e: Exception) {
            "bad"
        }
    }

    @JavascriptInterface
    fun stopGame() {
        ZinoAccess.inst?.stopGame()
    }

    @JavascriptInterface
    fun setOrb(hue: Double, gray: Boolean, size: Int) {
        sp.edit().putFloat("orb_hue", hue.toFloat()).putBoolean("orb_gray", gray).putInt("orb_size", size).apply()
        ctx.runOnUiThread { OverlayService.inst?.rebuild() }
    }

    @JavascriptInterface
    fun gameDo(planJson: String): String {
        val a = ZinoAccess.inst ?: return "noaccess"
        try {
            val steps = JSONArray(planJson)
            ctx.runOnUiThread { a.runPlan(steps, 800) { } }
        } catch (e: Exception) {
            return "bad"
        }
        return "ok"
    }

    @JavascriptInterface
    fun agentStart(goal: String, minutes: Int, model: String, pkg: String, calJson: String): String {
        val key = sp.getString("key", "") ?: ""
        val cal = try {
            JSONObject(calJson)
        } catch (e: Exception) {
            JSONObject()
        }
        return GameAgent.start(goal, minutes.coerceIn(1, 30), model, pkg, cal, key)
    }

    @JavascriptInterface
    fun agentStartCompat(goal: String, minutes: Int, model: String, pkg: String, calJson: String, url: String): String {
        if (!url.startsWith("https://")) return "badurl"
        val key = sp.getString("key_oa", "") ?: ""
        val cal = try {
            JSONObject(calJson)
        } catch (e: Exception) {
            JSONObject()
        }
        return GameAgent.start(goal, minutes.coerceIn(1, 30), model, pkg, cal, key, url)
    }

    @JavascriptInterface
    fun agentStop() {
        GameAgent.stop("stopped from ZINO")
    }

    @JavascriptInterface
    fun agentOn(): Boolean = GameAgent.running

    @JavascriptInterface
    fun accessOn(): Boolean = ZinoAccess.inst != null

    @JavascriptInterface
    fun launchPkg(pkg: String): Boolean {
        val li = ctx.packageManager.getLaunchIntentForPackage(pkg) ?: return false
        li.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        ctx.runOnUiThread {
            try {
                ctx.startActivity(li)
            } catch (e: Exception) {
            }
        }
        return true
    }

    @JavascriptInterface
    fun calJson(): String {
        val key = if (sp.contains("g_land_stick_x") && sp.contains("g_land_jump_x")) "land"
        else if (sp.contains("g_port_stick_x") && sp.contains("g_port_jump_x")) "port"
        else return "{}"
        return JSONObject()
            .put("sx", sp.getFloat("g_" + key + "_stick_x", 0.15f).toDouble())
            .put("sy", sp.getFloat("g_" + key + "_stick_y", 0.7f).toDouble())
            .put("jx", sp.getFloat("g_" + key + "_jump_x", 0.88f).toDouble())
            .put("jy", sp.getFloat("g_" + key + "_jump_y", 0.72f).toDouble())
            .toString()
    }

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
                JSONObject().put("code", code).put("body", s?.bufferedReader()?.readText() ?: "").toString()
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
        if (intent.getBooleanExtra("wake", false) && Build.VERSION.SDK_INT >= 27) {
            setShowWhenLocked(true)
            setTurnScreenOn(true)
        }
        setContentView(web)
        val q = if (intent.getBooleanExtra("shot", false)) "?assist=1&shot=1" else if (intent.getBooleanExtra("auto", false)) "?assist=1&auto=1" else if (intent.getBooleanExtra("wake", false)) "?assist=1&wake=1" else "?assist=1"
        web.loadUrl("file:///android_asset/index.html" + q)
    }

    override fun onResume() {
        super.onResume()
        WakeService.pause()
    }

    override fun onDestroy() {
        WakeService.resume()
        super.onDestroy()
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

        fun alert(on: Boolean) {
            inst?.orb?.post { (inst?.orb as? OrbView)?.setAlert(on) }
        }

        fun note(t: String) {
            inst?.let { s ->
                s.getSystemService(NotificationManager::class.java).notify(1,
                    Notification.Builder(s, "zino_overlay")
                        .setContentTitle("ZINO")
                        .setContentText(t)
                        .setSmallIcon(android.R.drawable.ic_dialog_info)
                        .build())
            }
        }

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

    @Suppress("DEPRECATION")
    fun calibrate() {
        val labels = listOf("stick" to "Tap the CENTER of your movement joystick", "jump" to "Tap your JUMP button")
        var i = 0
        val tv = TextView(this)
        tv.setBackgroundColor(0x88000000.toInt())
        tv.setTextColor(Color.WHITE)
        tv.textSize = 20f
        tv.gravity = Gravity.CENTER
        tv.text = labels[0].second + "  (1/2)\n\nTap the very top edge to cancel"
        val lp = WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT, WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT)
        val sp = getSharedPreferences("zino", Context.MODE_PRIVATE)
        tv.setOnTouchListener { _, e ->
            if (e.action == MotionEvent.ACTION_UP) {
                val dm = DisplayMetrics()
                wm?.defaultDisplay?.getRealMetrics(dm)
                if (e.rawY < dm.heightPixels * 0.06f) {
                    try {
                        wm?.removeView(tv)
                    } catch (ex: Exception) {
                    }
                } else {
                    val key = if (dm.widthPixels > dm.heightPixels) "land" else "port"
                    sp.edit()
                        .putFloat("g_" + key + "_" + labels[i].first + "_x", e.rawX / dm.widthPixels)
                        .putFloat("g_" + key + "_" + labels[i].first + "_y", e.rawY / dm.heightPixels)
                        .apply()
                    i++
                    if (i >= labels.size) {
                        try {
                            wm?.removeView(tv)
                        } catch (ex: Exception) {
                        }
                        Toast.makeText(this, "ZINO game controls saved", Toast.LENGTH_SHORT).show()
                    } else {
                        tv.text = labels[i].second + "  (" + (i + 1) + "/" + labels.size + ")"
                    }
                }
            }
            true
        }
        wm?.addView(tv, lp)
    }
private var lastX = 0
    private var lastY = -1

    private fun addOrb() {
        val sp = getSharedPreferences("zino", Context.MODE_PRIVATE)
        val d = resources.displayMetrics.density
        val size = (sp.getInt("orb_size", 56) * 1.7f * d).toInt()
        val v = OrbView(this, sp.getFloat("orb_hue", 220f), sp.getBoolean("orb_gray", false))
        val lp = WindowManager.LayoutParams(size, size,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
            PixelFormat.TRANSLUCENT)
        lp.gravity = Gravity.TOP or Gravity.START
        lp.x = lastX
        lp.y = if (lastY < 0) (200 * d).toInt() else lastY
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
                    v.animate().scaleX(0.88f).scaleY(0.88f).setDuration(90).start()
                    true
                }
                MotionEvent.ACTION_MOVE -> {
                    val dx = (e.rawX - sx).toInt()
                    val dy = (e.rawY - sy).toInt()
                    if (abs(dx) > 10 || abs(dy) > 10) moved = true
                    lp.x = ox + dx
                    lp.y = oy + dy
                    lastX = lp.x
                    lastY = lp.y
                    wm?.updateViewLayout(v, lp)
                    true
                }
                MotionEvent.ACTION_UP -> {
                    v.animate().scaleX(1f).scaleY(1f).setDuration(160).start()
                    if (!moved) {
                        if (GameAgent.running) GameAgent.stop("you tapped the orb") else openCard()
                    }
                    true
                }
                MotionEvent.ACTION_CANCEL -> {
                    v.animate().scaleX(1f).scaleY(1f).setDuration(160).start()
                    true
                }
                else -> false
            }
        }
        wm = getSystemService(WindowManager::class.java)
        v.scaleX = 0f
        v.scaleY = 0f
        wm?.addView(v, lp)
        v.animate().scaleX(1f).scaleY(1f).setDuration(450).setInterpolator(OvershootInterpolator(2f)).start()
        orb = v
    }

    fun rebuild() {
        orb?.let {
            try {
                wm?.removeView(it)
            } catch (e: Exception) {
            }
        }
        addOrb()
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

    @Suppress("DEPRECATION")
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
        val data = if (Build.VERSION.SDK_INT >= 33) intent?.getParcelableExtra("data", Intent::class.java)
        else intent?.getParcelableExtra<Intent>("data")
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

    private val gh = Handler(Looper.getMainLooper())

    @Volatile
    private var gameId = 0

    fun stopGame() {
        gameId++
    }

    private fun swipe(x1: Float, y1: Float, x2: Float, y2: Float, ms: Long, done: () -> Unit) {
        val p = Path()
        p.moveTo(x1, y1)
        if (x1 != x2 || y1 != y2) p.lineTo(x2, y2)
        send(GestureDescription.Builder().addStroke(GestureDescription.StrokeDescription(p, 0L, ms)).build(), done)
    }

    private fun tap(x: Float, y: Float, done: () -> Unit) {
        swipe(x, y, x, y, 45L, done)
    }

    private fun hold(x1: Float, y1: Float, x2: Float, y2: Float, ramp: Long, holdMs: Long, done: () -> Unit) {
        holdStroke(x1, y1, x2, y2, holdMs, done)
    }

    // One unbroken touch: drag from the stick center to its edge, then keep the
    // finger moving in small pushes past the edge so the stick stays fully held.
    private fun holdStroke(x1: Float, y1: Float, x2: Float, y2: Float, holdMs: Long, done: () -> Unit) {
        val d = dims()
        val tx = x2.coerceIn(2f, d[0] - 2f)
        val ty = y2.coerceIn(2f, d[1] - 2f)
        val ox = (tx + (tx - x1) * 0.5f).coerceIn(2f, d[0] - 2f)
        val oy = (ty + (ty - y1) * 0.5f).coerceIn(2f, d[1] - 2f)
        val p = Path()
        p.moveTo(x1, y1)
        p.lineTo(tx, ty)
        val loops = (holdMs / 120L).toInt().coerceIn(1, 200)
        for (i in 0 until loops) {
            p.lineTo(ox, oy)
            p.lineTo(tx, ty)
        }
        send(GestureDescription.Builder()
            .addStroke(GestureDescription.StrokeDescription(p, 0L, 120L + holdMs)).build(), done)
    }

    @Suppress("DEPRECATION")
    fun runGame(json: String): String {
        val dm = DisplayMetrics()
        getSystemService(WindowManager::class.java).defaultDisplay.getRealMetrics(dm)
        val w = dm.widthPixels.toFloat()
        val h = dm.heightPixels.toFloat()
        val key = if (w > h) "land" else "port"
        val sp = getSharedPreferences("zino", Context.MODE_PRIVATE)
        if (!sp.contains("g_" + key + "_stick_x") || !sp.contains("g_" + key + "_jump_x")) return "nocal"
        val sx = sp.getFloat("g_" + key + "_stick_x", 0.15f) * w
        val sy = sp.getFloat("g_" + key + "_stick_y", 0.75f) * h
        val jx = sp.getFloat("g_" + key + "_jump_x", 0.88f) * w
        val jy = sp.getFloat("g_" + key + "_jump_y", 0.8f) * h
        val arr = JSONArray(json)
        val id = ++gameId
        val r = 0.12f * minOf(w, h)
        fun step(i: Int) {
            if (id != gameId || i >= arr.length() || i >= 8) return
            val s = arr.getJSONObject(i)
            val next: () -> Unit = { gh.postDelayed({ step(i + 1) }, 120L) }
            when (s.optString("a")) {
                "move" -> {
                    var dx = 0f
                    var dy = -1f
                    when (s.optString("dir")) {
                        "back" -> dy = 1f
                        "left" -> {
                            dx = -1f
                            dy = 0f
                        }
                        "right" -> {
                            dx = 1f
                            dy = 0f
                        }
                    }
                    hold(sx, sy, sx + dx * r, sy + dy * r, 90L, s.optLong("ms", 300L).coerceIn(50L, 20000L), next)
                }
                "jump" -> tap(jx, jy, next)
                "turn" -> {
                    val sign = if (s.optString("dir") == "left") -1f else 1f
                    val dist = sign * s.optDouble("deg", 90.0).toFloat() * 0.0028f * w
                    swipe(0.72f * w, 0.5f * h, 0.72f * w + dist, 0.5f * h, 260L, next)
                }
                else -> next()
            }
        }
        gh.postDelayed({ step(0) }, 700L)
        return "ok"
    }

    fun currentPackage(): String =
        try {
            rootInActiveWindow?.packageName?.toString() ?: ""
        } catch (e: Exception) {
            ""
        }

    @Suppress("DEPRECATION")
    private fun dims(): FloatArray {
        val dm = DisplayMetrics()
        getSystemService(WindowManager::class.java).defaultDisplay.getRealMetrics(dm)
        return floatArrayOf(dm.widthPixels.toFloat(), dm.heightPixels.toFloat())
    }

    private fun stroke(path: Path, dur: Long, cont: Boolean) =
        GestureDescription.StrokeDescription(path, 0, maxOf(dur, 1L), cont)

    private fun fire(g: GestureDescription, onOk: () -> Unit, onFail: () -> Unit) {
        val ok = dispatchGesture(g, object : AccessibilityService.GestureResultCallback() {
            override fun onCompleted(d: GestureDescription?) {
                onOk()
            }

            override fun onCancelled(d: GestureDescription?) {
                onFail()
            }
        }, null)
        if (!ok) onFail()
    }

    private fun send(g: GestureDescription, done: () -> Unit) {
        fire(g, done, done)
    }

    fun tapAt(x: Float, y: Float, done: () -> Unit) {
        val p = Path()
        p.moveTo(x, y)
        send(GestureDescription.Builder().addStroke(stroke(p, 60, false)).build(), done)
    }

    fun swipeAt(x1: Float, y1: Float, x2: Float, y2: Float, ms: Long, done: () -> Unit) {
        val p = Path()
        p.moveTo(x1, y1)
        p.lineTo(x2, y2)
send(GestureDescription.Builder().addStroke(stroke(p, ms, false)).build(), done)
    }

    fun holdAt(cx: Float, cy: Float, tx: Float, ty: Float, holdMs: Long, done: () -> Unit) {
        holdStroke(cx, cy, tx, ty, holdMs, done)
    }

    fun runPlan(steps: JSONArray, delayMs: Long, done: () -> Unit) {
        val h = Handler(Looper.getMainLooper())
        val d = dims()
        fun next(i: Int) {
            if (i >= steps.length()) {
                done()
                return
            }
            val s = steps.getJSONObject(i)
            val go = { next(i + 1) }
            when (s.optString("t")) {
                "hold" -> {
                    val m = minOf(d[0], d[1])
                    val cx = (s.getDouble("cx") * d[0]).toFloat()
                    val cy = (s.getDouble("cy") * d[1]).toFloat()
                    val tx = cx + (s.getDouble("ux") * s.getDouble("r") * m).toFloat()
                    val ty = cy + (s.getDouble("uy") * s.getDouble("r") * m).toFloat()
                    holdAt(cx, cy, tx, ty, s.optLong("ms", 300), { go() })
                }
                "tap" -> tapAt((s.getDouble("x") * d[0]).toFloat(), (s.getDouble("y") * d[1]).toFloat(), { go() })
                "swipe" -> swipeAt(
                    (s.getDouble("x1") * d[0]).toFloat(), (s.getDouble("y1") * d[1]).toFloat(),
                    (s.getDouble("x2") * d[0]).toFloat(), (s.getDouble("y2") * d[1]).toFloat(),
                    s.optLong("ms", 250), { go() })
                else -> h.postDelayed({ go() }, s.optLong("ms", 300))
            }
        }
        h.postDelayed({ next(0) }, delayMs)
    }

    fun runPlanBlocking(steps: JSONArray, timeoutMs: Long) {
        val l = CountDownLatch(1)
        runPlan(steps, 0) { l.countDown() }
        l.await(timeoutMs, TimeUnit.MILLISECONDS)
    }

    fun shotBlocking(): String {
        var res = ""
        val l = CountDownLatch(1)
        Handler(Looper.getMainLooper()).post {
            shot {
                res = it
                l.countDown()
            }
        }
        l.await(6, TimeUnit.SECONDS)
        return res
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

class OrbView(ctx: Context, private val hue: Float, private val gray: Boolean) : View(ctx) {
    private val p = Paint(Paint.ANTI_ALIAS_FLAG)
    private var phase = 0f
    private var alert = false

    fun setAlert(on: Boolean) {
        alert = on
        invalidate()
    }
    private val anim = ValueAnimator.ofFloat(0f, 1f).apply {
        duration = 4200
        repeatCount = ValueAnimator.INFINITE
        interpolator = LinearInterpolator()
        addUpdateListener {
            phase = it.animatedValue as Float
            invalidate()
        }
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        anim.start()
    }

    override fun onDetachedFromWindow() {
        anim.cancel()
        super.onDetachedFromWindow()
    }

    private fun col(h: Float, s: Float, v: Float, a: Int = 255): Int =
        Color.HSVToColor(a, floatArrayOf((if (alert) 0f else h) % 360f, if (gray && !alert) 0f else s, v))

    override fun onDraw(canvas: Canvas) {
        val w = width.toFloat()
        val cx = w / 2f
        val cy = height / 2f
        val t = (phase * 2.0 * PI).toFloat()
        val r = w * 0.29f * (1f + 0.05f * sin(t))
        val half = w / 2f
        p.style = Paint.Style.FILL
        p.shader = RadialGradient(cx, cy, half,
            intArrayOf(col(hue, 0.6f, 1f, 140), col(hue, 0.8f, 1f, 0)),
            floatArrayOf((r / half).coerceAtMost(0.95f), 1f), Shader.TileMode.CLAMP)
        canvas.drawCircle(cx, cy, half, p)
        p.shader = RadialGradient(cx - r * 0.3f, cy - r * 0.35f, r * 1.4f,
            intArrayOf(col(hue, 0.12f, 1f), col(hue, 0.55f, 1f), col(hue, 0.9f, 0.85f), col(hue + 30f, 0.95f, 0.28f)),
            floatArrayOf(0f, 0.22f, 0.62f, 1f), Shader.TileMode.CLAMP)
        canvas.drawCircle(cx, cy, r, p)
        p.shader = null
        p.style = Paint.Style.STROKE
        p.strokeWidth = w * 0.012f
        p.color = col(hue + 40f, 0.35f, 1f, 150)
        canvas.drawArc(cx - r, cy - r, cx + r, cy + r, phase * 360f, 70f, false, p)
    }
}

class WakeService : Service() {
    companion object {
        @Volatile
        var inst: WakeService? = null

        fun pause() {
            inst?.hold(true)
        }

        fun resume() {
            inst?.hold(false)
        }
    }

    private val h = Handler(Looper.getMainLooper())
    private var rec: SpeechRecognizer? = null
    private var held = false
    private var fails = 0
    private val wake = Regex("\\b(hey|hay|hi|ok|okay)[ ,]*(zino|xeno|zeno|zina|zeeno|zenno|geno|gino)\\b")

    override fun onBind(i: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int = START_NOT_STICKY

    override fun onCreate() {
        super.onCreate()
        inst = this
        getSystemService(NotificationManager::class.java)
            .createNotificationChannel(NotificationChannel("zino_wake", "Hey ZINO", NotificationManager.IMPORTANCE_MIN))
        val n = Notification.Builder(this, "zino_wake")
            .setContentTitle("ZINO is listening for Hey ZINO")
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .build()
        if (Build.VERSION.SDK_INT >= 30) {
            startForeground(3, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE)
        } else {
            startForeground(3, n)
        }
        listen()
    }

    fun hold(on: Boolean) {
        held = on
        h.removeCallbacksAndMessages(null)
        if (on) {
            try {
                rec?.destroy()
            } catch (e: Exception) {
            }
            rec = null
        } else {
            again(1200L)
        }
    }

    private fun again(ms: Long) {
        h.removeCallbacksAndMessages(null)
        h.postDelayed({ listen() }, ms)
    }

    private fun heard(b: Bundle?) {
        val t = b?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.joinToString(" ")?.lowercase() ?: return
        if (wake.containsMatchIn(t)) trigger()
    }
private fun trigger() {
        if (held) return
        held = true
        h.removeCallbacksAndMessages(null)
        try {
            rec?.destroy()
        } catch (e: Exception) {
        }
        rec = null
        startActivity(Intent(this, AssistActivity::class.java)
            .putExtra("wake", true)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP))
    }

    private fun listen() {
        if (held || inst == null) return
        try {
            rec?.destroy()
            val r = SpeechRecognizer.createSpeechRecognizer(this)
            r.setRecognitionListener(object : RecognitionListener {
                override fun onReadyForSpeech(p: Bundle?) {}

                override fun onBeginningOfSpeech() {}

                override fun onRmsChanged(v: Float) {}

                override fun onBufferReceived(b: ByteArray?) {}

                override fun onEndOfSpeech() {}

                override fun onError(e: Int) {
                    if (e == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS) {
                        stopSelf()
                        return
                    }
                    fails = if (e == SpeechRecognizer.ERROR_NO_MATCH || e == SpeechRecognizer.ERROR_SPEECH_TIMEOUT) 0 else fails + 1
                    if (!held) again(if (fails > 3) 4000L else 600L)
                }

                override fun onResults(b: Bundle?) {
                    heard(b)
                    if (!held) again(400L)
                }

                override fun onPartialResults(b: Bundle?) {
                    heard(b)
                }

                override fun onEvent(t: Int, p: Bundle?) {}
            })
            val i = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
                .putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
            r.startListening(i)
            rec = r
        } catch (e: Exception) {
            again(3000L)
        }
    }

    override fun onDestroy() {
        inst = null
        h.removeCallbacksAndMessages(null)
        try {
            rec?.destroy()
        } catch (e: Exception) {
        }
        super.onDestroy()
    }
}

object GameAgent {
    @Volatile
    var running = false

    @Volatile
    private var lastErr = ""

    fun stop(why: String) {
        if (!running) return
        running = false
        OverlayService.alert(false)
        OverlayService.note("ZINO stopped: " + why)
    }

    fun start(goal: String, minutes: Int, model: String, pkg: String, cal: JSONObject, key: String, apiUrl: String = ""): String {
        if (running) return "busy"
        if (ZinoAccess.inst == null) return "noaccess"
        if (OverlayService.inst == null) return "noorb"
        if (key.isEmpty()) return "nokey"
        running = true
        OverlayService.alert(true)
        OverlayService.note("ZINO is playing. Tap the orb to stop.")
        Thread {
            val endAt = System.currentTimeMillis() + minutes * 60000L
            val waitUntil = System.currentTimeMillis() + 20000L
            var seen = false
            var off = 0
            var fails = 0
            var steps = 0
            val recent = ArrayList<String>()
            while (running && System.currentTimeMillis() < endAt && steps < 300) {
                val a = ZinoAccess.inst
                if (a == null) {
                    stop("Accessibility was turned off")
                    break
                }
                if (pkg.isNotEmpty() && a.currentPackage() != pkg) {
                    if (!seen) {
                        if (System.currentTimeMillis() > waitUntil) {
                            stop("the game did not open")
                            break
                        }
                    } else {
                        off++
                        if (off >= 2) {
                            stop("you left the game")
                            break
                        }
                    }
                    Thread.sleep(1500)
                    continue
                }
                seen = true
                off = 0
                val b64 = a.shotBlocking()
                if (b64.isEmpty()) {
                    fails++
                    if (fails >= 3) {
                        stop("I could not see the screen")
                        break
                    }
                    Thread.sleep(1500)
                    continue
                }
                fails = 0
                val reply = ask(key, model, goal, b64, recent, apiUrl)
                if (reply == null) {
                    OverlayService.note("ZINO could not get a move (" + lastErr + "). Retrying...")
                    Thread.sleep(6000)
                    continue
                }
                val act = reply.optString("a", "wait")
                val say = reply.optString("say", "")
                if (say.isNotEmpty()) OverlayService.note(say)
                if (act == "stop") {
                    stop(reply.optString("why", "I chose to stop"))
                    break
                }
                recent.add(act + " " + reply.optString("d", reply.optString("dir", "")))
                steps++
                val plan = planFor(reply, cal)
                if (plan != null) a.runPlanBlocking(plan, 9000L)
                Thread.sleep(300)
            }
            if (running) stop("time is up")
        }.start()
        return "ok"
    }

private fun planFor(r: JSONObject, cal: JSONObject): JSONArray? {
        val sx = cal.optDouble("sx", 0.15)
        val sy = cal.optDouble("sy", 0.70)
        val rr = cal.optDouble("r", 0.12)
        val jx = cal.optDouble("jx", 0.88)
        val jy = cal.optDouble("jy", 0.72)
        val cs = cal.optDouble("cs", 0.0015)
        val inv = cal.optBoolean("inv", false)
        val steps = JSONArray()
        when (r.optString("a")) {
            "move" -> {
                val d = r.optString("d", "forward")
                val ux = if (d == "left") -1.0 else if (d == "right") 1.0 else 0.0
                val uy = if (d == "back") 1.0 else if (d == "forward") -1.0 else 0.0
                val ms = r.optLong("ms", 4000L).coerceIn(2500L, 5000L)
                steps.put(JSONObject().put("t", "hold").put("cx", sx).put("cy", sy)
                    .put("ux", ux).put("uy", uy).put("r", rr).put("ms", ms))
            }
            "jump" -> steps.put(JSONObject().put("t", "tap").put("x", jx).put("y", jy))
            "turn" -> {
                val deg = r.optDouble("deg", 45.0).coerceIn(10.0, 180.0)
                var dx = deg * cs
                if (r.optString("dir") == "right") dx = -dx
                if (inv) dx = -dx
                steps.put(JSONObject().put("t", "swipe").put("x1", 0.65).put("y1", 0.5)
                    .put("x2", 0.65 + dx).put("y2", 0.5).put("ms", 250))
            }
            "tap" -> {
                val x = r.optDouble("x", -1.0) / 1000.0
                val y = r.optDouble("y", -1.0) / 1000.0
                if (x < 0.0 || x > 1.0 || y < 0.15 || y > 1.0) return null
                steps.put(JSONObject().put("t", "tap").put("x", x).put("y", y))
            }
            "wait" -> steps.put(JSONObject().put("t", "wait").put("ms", r.optLong("ms", 800L).coerceIn(300L, 3000L)))
            else -> return null
        }
        return steps
    }

    private fun ask(key: String, model: String, goal: String, b64: String, recent: List<String>, apiUrl: String): JSONObject? {
        try {
            val sysText = """You are ZINO, an AI playing a Roblox game on a phone held sideways. Each turn you get one screenshot and must choose ONE next action as JSON, for example {"a":"move","d":"forward","ms":4000,"say":"Walking toward the red door"}.
Actions: move (d is forward, back, left or right; ms from 2500 to 5000, prefer walks of about 4000), jump, turn (dir is left or right; deg from 15 to 180), tap (x and y from 0 to 1000, only on in-game objects or buttons needed to play), wait (ms), stop (why).
Play like a curious, careful player working toward the goal. Keep your character safe and avoid falling off edges.
NEVER tap or open the Roblox menu, chat, shop, store, avatar editor, settings, friends, login, or any purchase, Robux, premium or subscription screen. If you see any of those, or a loading or error screen, or anything confusing, reply with {"a":"stop","why":"..."}.
Always include a short "say" field describing what you are doing."""
            val userText = "Goal: " + goal + ". Recent actions: " + recent.takeLast(5).joinToString("; ") + ". Choose the next action."
            if (apiUrl.isNotEmpty()) return askCompat(apiUrl, key, model, sysText, userText, b64)
            val body = JSONObject()
                .put("system_instruction", JSONObject().put("parts", JSONArray().put(JSONObject().put("text", sysText))))
                .put("contents", JSONArray().put(JSONObject().put("role", "user").put("parts", JSONArray()
                    .put(JSONObject().put("text", userText))
                    .put(JSONObject().put("inline_data", JSONObject().put("mime_type", "image/jpeg").put("data", b64))))))
                .put("generationConfig", JSONObject().put("responseMimeType", "application/json"))
            val c = URL("https://generativelanguage.googleapis.com/v1beta/models/" +
                Uri.encode(model) + ":generateContent").openConnection() as HttpURLConnection
            c.requestMethod = "POST"
            c.connectTimeout = 15000
            c.readTimeout = 30000
            c.doOutput = true
            c.setRequestProperty("Content-Type", "application/json")
            c.setRequestProperty("x-goog-api-key", key)
            c.outputStream.use { it.write(body.toString().toByteArray()) }
            if (c.responseCode !in 200..299) {
                lastErr = "HTTP " + c.responseCode
                return null
            }
            val txt = c.inputStream.bufferedReader().readText()
            val out = JSONObject(txt).getJSONArray("candidates").getJSONObject(0)
                .getJSONObject("content").getJSONArray("parts").getJSONObject(0).getString("text").trim()
            return if (out.startsWith("[")) JSONArray(out).getJSONObject(0) else JSONObject(out)
        } catch (e: Exception) {
            lastErr = e.javaClass.simpleName
            return null
        }
    }
// OpenAI-style chat completions with an image (Vercel AI Gateway, OpenRouter, etc.)
    private fun askCompat(url: String, key: String, model: String, sysText: String, userText: String, b64: String): JSONObject? {
        if (!url.startsWith("https://")) {
            lastErr = "address must start with https://"
            return null
        }
        val body = JSONObject()
            .put("model", model)
            .put("messages", JSONArray()
                .put(JSONObject().put("role", "system").put("content", sysText))
                .put(JSONObject().put("role", "user").put("content", JSONArray()
                    .put(JSONObject().put("type", "text").put("text", userText))
                    .put(JSONObject().put("type", "image_url").put("image_url",
                        JSONObject().put("url", "data:image/jpeg;base64," + b64))))))
        val c = URL(url).openConnection() as HttpURLConnection
        c.requestMethod = "POST"
        c.connectTimeout = 15000
        c.readTimeout = 45000
        c.doOutput = true
        c.setRequestProperty("Content-Type", "application/json")
        c.setRequestProperty("Authorization", "Bearer " + key)
        c.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 13; ZINO)")
        c.outputStream.use { it.write(body.toString().toByteArray()) }
        val code = c.responseCode
        if (code !in 200..299) {
            val eb = c.errorStream?.bufferedReader()?.readText() ?: ""
            lastErr = "HTTP " + code + " " + eb.take(80)
            return null
        }
        val txt = c.inputStream.bufferedReader().readText()
        val content = JSONObject(txt).getJSONArray("choices").getJSONObject(0)
            .getJSONObject("message").getString("content")
        val s = content.indexOf('{')
        val e = content.lastIndexOf('}')
        if (s < 0 || e <= s) {
            lastErr = "reply was not JSON"
            return null
        }
        return JSONObject(content.substring(s, e + 1))
    }
}