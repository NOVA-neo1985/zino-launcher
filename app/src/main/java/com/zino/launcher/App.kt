
package com.zino.launcher

import android.annotation.SuppressLint
import android.app.Activity
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.PixelFormat
import android.graphics.drawable.GradientDrawable
import android.media.MediaPlayer
import android.net.Uri
import android.os.Build
import android.os.IBinder
import android.provider.AlarmClock
import android.provider.Settings
import android.speech.tts.TextToSpeech
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.util.Locale
import kotlin.math.abs

class MainActivity : Activity() {
    private lateinit var web: WebView

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: android.os.Bundle?) {
        super.onCreate(savedInstanceState)

        web = WebView(this)
        web.settings.javaScriptEnabled = true
        web.settings.domStorageEnabled = true
        web.addJavascriptInterface(Bridge(this, web), "ZinoNative")

        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(
                v: WebView,
                r: WebResourceRequest
            ): Boolean {
                if (r.url.scheme == "file") return false
                try {
                    startActivity(
                        Intent(Intent.ACTION_VIEW, r.url)
                            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    )
                } catch (_: Exception) {}
                return true
            }
        }

        setContentView(web)
        web.loadUrl("file:///android_asset/index.html")
    }
}

class Bridge(private val ctx: Activity, private val web: WebView) {
    private val sp = ctx.getSharedPreferences("zino", Context.MODE_PRIVATE)

    private val alias = mapOf(
        "yt" to "youtube",
        "insta" to "instagram",
        "ig" to "instagram",
        "fb" to "facebook",
        "wa" to "whatsapp",
        "gmaps" to "maps",
        "tt" to "tiktok"
    )

    private fun norm(s: String) =
        s.lowercase().filter { it.isLetterOrDigit() }

    private fun lev(a: String, b: String): Int {
        val d = IntArray(b.length + 1) { it }

        for (i in 1..a.length) {
            var p = d[0]
            d[0] = i

            for (j in 1..b.length) {
                val t = d[j]
                d[j] = minOf(
                    d[j] + 1,
                    d[j - 1] + 1,
                    p + if (a[i - 1] == b[j - 1]) 0 else 1
                )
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

    // Android text-to-speech fallback
    private var tts: TextToSpeech? = null
    private var ttsReady = false
    private var queued: String? = null

    @JavascriptInterface
    fun speak(text: String) {
        ctx.runOnUiThread {
            val t = tts

            if (t == null) {
                queued = text

                tts = TextToSpeech(ctx.applicationContext) { status ->
                    if (status == TextToSpeech.SUCCESS) {
                        ttsReady = true
                        tts?.setLanguage(Locale.getDefault())

                        queued?.let { q ->
                            tts?.let { say(it, q) }
                        }
                        queued = null
                    }
                }
            } else if (ttsReady) {
                say(t, text)
            }
        }
    }

    private fun say(t: TextToSpeech, text: String) {
        t.setSpeechRate(sp.getFloat("rate", 1f))
        t.setPitch(sp.getFloat("pitch", 1f))
        t.speak(text, TextToSpeech.QUEUE_FLUSH, null, "zino")
    }

    @JavascriptInterface
    fun setVoiceTune(rate: Double, pitch: Double) {
        sp.edit()
            .putFloat("rate", rate.toFloat())
            .putFloat("pitch", pitch.toFloat())
            .apply()
    }

    // Fish Audio playback
    private var fishPlayer: MediaPlayer? = null
    private var fishFile: File? = null

    @JavascriptInterface
    fun hasFishKey(): Boolean {
        return (sp.getString("fish_key", "") ?: "").isNotEmpty()
    }

    @JavascriptInterface
    fun setFishKey(key: String) {
        sp.edit().putString("fish_key", key.trim()).apply()
    }

    private fun fishCallback(id: String, success: Boolean, message: String = "") {
        val js = "window.onFishDone(" +
            JSONObject.quote(id) + "," +
            success + "," +
            JSONObject.quote(message) + ")"

        ctx.runOnUiThread {
            web.evaluateJavascript(js, null)
        }
    }

    @JavascriptInterface
    fun speakFish(id: String, text: String, voiceId: String) {
        val key = sp.getString("fish_key", "") ?: ""

        if (key.isBlank()) {
            fishCallback(id, false, "Fish Audio key is missing")
            return
        }

        Thread {
            var newFile: File? = null

            try {
                val connection =
                    URL("https://api.fish.audio/v1/tts")
                        .openConnection() as HttpURLConnection

                connection.requestMethod = "POST"
                connection.connectTimeout = 20000
                connection.readTimeout = 90000
                connection.doOutput = true

                connection.setRequestProperty(
                    "Authorization",
                    "Bearer $key"
                )
                connection.setRequestProperty(
                    "Content-Type",
                    "application/json"
                )
                connection.setRequestProperty(
                    "model",
                    "s2.1-pro-free"
                )

                val request = JSONObject()
                    .put("text", text)
                    .put("format", "mp3")

                if (voiceId.isNotBlank()) {
                    request.put("reference_id", voiceId.trim())
                }

                connection.outputStream.use {
                    it.write(request.toString().toByteArray(Charsets.UTF_8))
                }

                val code = connection.responseCode

                if (code !in 200..299) {
                    val error = connection.errorStream
                        ?.bufferedReader()
                        ?.use { it.readText() }
                        ?: "Fish Audio error $code"

                    connection.disconnect()
                    throw Exception("Fish Audio $code: $error")
                }

                newFile = File.createTempFile(
                    "zino_fish_",
                    ".mp3",
                    ctx.cacheDir
                )

                connection.inputStream.use { input ->
                    newFile.outputStream().use { output ->
                        input.copyTo(output)
                    }
                }

                connection.disconnect()

                ctx.runOnUiThread {
                    try {
                        stopFish()

                        val player = MediaPlayer()
                        fishPlayer = player
                        fishFile = newFile

                        player.setDataSource(newFile!!.absolutePath)

                        player.setOnPreparedListener {
                            fishCallback(id, true)
                            it.start()
                        }

                        player.setOnCompletionListener {
                            stopFish()
                        }

                        player.setOnErrorListener { _, _, _ ->
                            stopFish()
                            fishCallback(
                                id,
                                false,
                                "Fish Audio playback failed"
                            )
                            true
                        }

                        player.prepareAsync()

                    } catch (e: Exception) {
                        newFile?.delete()
                        fishCallback(
                            id,
                            false,
                            e.message ?: "Could not play Fish Audio"
                        )
                    }
                }

            } catch (e: Exception) {
                newFile?.delete()
                fishCallback(
                    id,
                    false,
                    e.message ?: "Fish Audio request failed"
                )
            }
        }.start()
    }

    private fun stopFish() {
        try {
            fishPlayer?.stop()
        } catch (_: Exception) {}

        try {
            fishPlayer?.release()
        } catch (_: Exception) {}

        fishPlayer = null

        try {
            fishFile?.delete()
        } catch (_: Exception) {}

        fishFile = null
    }

    @JavascriptInterface
    fun stopSpeak() {
        ctx.runOnUiThread {
            try {
                tts?.stop()
            } catch (_: Exception) {}

            stopFish()
        }
    }

    @JavascriptInterface
    fun closeAssist() {
        if (ctx is AssistActivity) {
            ctx.runOnUiThread { ctx.finish() }
        }
    }

    @JavascriptInterface
    fun startOverlay(): String {
        if (!Settings.canDrawOverlays(ctx)) {
            ctx.runOnUiThread {
                ctx.startActivity(
                    Intent(
                        Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                        Uri.parse("package:" + ctx.packageName)
                    )
                )
            }
            return "perm"
        }

        ctx.startForegroundService(
            Intent(ctx, OverlayService::class.java)
        )
        return "ok"
    }

    @JavascriptInterface
    fun stopOverlay() {
        ctx.stopService(Intent(ctx, OverlayService::class.java))
    }

    @JavascriptInterface
    fun hasKeyFor(w: String): Boolean {
        return (sp.getString("key_$w", "") ?: "").isNotEmpty()
    }

    @JavascriptInterface
    fun setKeyFor(w: String, k: String) {
        sp.edit().putString("key_$w", k.trim()).apply()
    }

    @JavascriptInterface
    fun askCompat(id: String, url: String, body: String) {
        val key = sp.getString("key_oa", "") ?: ""

        Thread {
            val out = try {
                if (!url.startsWith("https://")) {
                    throw Exception("The address must start with https://")
                }

                val c = URL(url).openConnection() as HttpURLConnection
                c.requestMethod = "POST"
                c.connectTimeout = 20000
                c.readTimeout = 60000
                c.doOutput = true
                c.setRequestProperty("Content-Type", "application/json")
                c.setRequestProperty("Authorization", "Bearer $key")
                c.setRequestProperty(
                    "User-Agent",
                    "Mozilla/5.0 (Linux; Android 13; ZINO)"
                )

                c.outputStream.use {
                    it.write(body.toByteArray())
                }

                val code = c.responseCode
                val stream = if (code in 200..299) {
                    c.inputStream
                } else {
                    c.errorStream
                }

                JSONObject()
                    .put("code", code)
                    .put("body", stream?.bufferedReader()?.readText() ?: "")
                    .toString()

            } catch (e: Exception) {
                JSONObject()
                    .put("code", 0)
                    .put("body", e.message ?: "network error")
                    .toString()
            }

            ctx.runOnUiThread {
                web.evaluateJavascript(
                    "window.onAsk(" +
                        JSONObject.quote(id) + "," +
                        JSONObject.quote(out) + ")",
                    null
                )
            }
        }.start()
    }

    @JavascriptInterface
    fun hasKey(): Boolean {
        return (sp.getString("key", "") ?: "").isNotEmpty()
    }

    @JavascriptInterface
    fun setKey(k: String) {
        sp.edit().putString("key", k.trim()).apply()
    }

    @JavascriptInterface
    fun openApp(name: String): String {
        var want = norm(name)
        alias[want]?.let { want = it }

        if (want.isEmpty()) {
            return JSONObject()
                .put("ok", false)
                .put("suggest", JSONArray())
                .toString()
        }

        val pm = ctx.packageManager
        val query = Intent(Intent.ACTION_MAIN)
            .addCategory(Intent.CATEGORY_LAUNCHER)

        val scored = pm.queryIntentActivities(query, 0)
            .map {
                Triple(it.loadLabel(pm).toString(), it.activityInfo.packageName, 0)
            }
            .map {
                Triple(it.first, it.second, score(norm(it.first), want))
            }
            .filter { it.third > 0 }
            .sortedWith(
                compareByDescending<Triple<String, String, Int>> { it.third }
                    .thenBy { it.first.length }
            )

        val best = scored.firstOrNull()

        if (best != null && best.third >= 30) {
            val launch = pm.getLaunchIntentForPackage(best.second)

            if (launch != null) {
                launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)

                ctx.runOnUiThread {
                    try {
                        ctx.startActivity(launch)
                    } catch (_: Exception) {}
                }

                return JSONObject()
                    .put("ok", true)
                    .put("label", best.first)
                    .toString()
            }
        }

        return JSONObject()
            .put("ok", false)
            .put("suggest", JSONArray(scored.take(3).map { it.first }))
            .toString()
    }

    @JavascriptInterface
    fun setAlarm(h: Int, m: Int, msg: String): Boolean {
        val intent = Intent(AlarmClock.ACTION_SET_ALARM)
            .putExtra(AlarmClock.EXTRA_HOUR, h)
            .putExtra(AlarmClock.EXTRA_MINUTES, m)
            .putExtra(AlarmClock.EXTRA_MESSAGE, msg)
            .putExtra(AlarmClock.EXTRA_SKIP_UI, true)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)

        ctx.runOnUiThread {
            try {
                ctx.startActivity(intent)
            } catch (_: Exception) {}
        }

        return true
    }

    @JavascriptInterface
    fun ask(id: String, model: String, body: String) {
        val key = sp.getString("key", "") ?: ""

        Thread {
            val out = try {
                val c = URL(
                    "https://generativelanguage.googleapis.com/v1beta/models/" +
                        Uri.encode(model) + ":generateContent"
                ).openConnection() as HttpURLConnection

                c.requestMethod = "POST"
                c.connectTimeout = 20000
                c.readTimeout = 60000
                c.doOutput = true
                c.setRequestProperty("Content-Type", "application/json")
                c.setRequestProperty("x-goog-api-key", key)

                c.outputStream.use {
                    it.write(body.toByteArray())
                }

                val code = c.responseCode
                val stream = if (code in 200..299) {
                    c.inputStream
                } else {
                    c.errorStream
                }

                JSONObject()
                    .put("code", code)
                    .put("body", stream?.bufferedReader()?.readText() ?: "")
                    .toString()

            } catch (e: Exception) {
                JSONObject()
                    .put("code", 0)
                    .put("body", e.message ?: "network error")
                    .toString()
            }

            ctx.runOnUiThread {
                web.evaluateJavascript(
                    "window.onAsk(" +
                        JSONObject.quote(id) + "," +
                        JSONObject.quote(out) + ")",
                    null
                )
            }
        }.start()
    }
}

class AssistActivity : Activity() {
    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: android.os.Bundle?) {
        super.onCreate(savedInstanceState)

        val web = WebView(this)
        web.setBackgroundColor(0)
        web.settings.javaScriptEnabled = true
        web.settings.domStorageEnabled = true
        web.addJavascriptInterface(Bridge(this, web), "ZinoNative")

        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(
                v: WebView,
                r: WebResourceRequest
            ): Boolean {
                if (r.url.scheme == "file") return false

                try {
                    startActivity(
                        Intent(Intent.ACTION_VIEW, r.url)
                            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    )
                } catch (_: Exception) {}

                return true
            }
        }

        setContentView(web)
        web.loadUrl("file:///android_asset/index.html?assist=1")
    }
}

class OverlayService : Service() {
    private var wm: WindowManager? = null
    private var orb: View? = null

    override fun onBind(i: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()

        val channel = "zino_overlay"

        getSystemService(NotificationManager::class.java)
            .createNotificationChannel(
                NotificationChannel(
                    channel,
                    "ZINO orb",
                    NotificationManager.IMPORTANCE_MIN
                )
            )

        val notification = Notification.Builder(this, channel)
            .setContentTitle("ZINO is ready")
            .setContentText("Tap the floating orb to talk to ZINO")
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .build()

        if (Build.VERSION.SDK_INT >= 34) {
            startForeground(
                1,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
            )
        } else {
            startForeground(1, notification)
        }

        addOrb()
    }

    private fun addOrb() {
        val density = resources.displayMetrics.density
        val size = (56 * density).toInt()

        val view = View(this)

        val background = GradientDrawable(
            GradientDrawable.Orientation.TL_BR,
            intArrayOf(
                0xFF8FD2FF.toInt(),
                0xFF1F5BFF.toInt(),
                0xFF050B3A.toInt()
            )
        )

        background.shape = GradientDrawable.OVAL
        view.background = background
        view.elevation = 8 * density

        val params = WindowManager.LayoutParams(
            size,
            size,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
            PixelFormat.TRANSLUCENT
        )

        params.gravity = Gravity.TOP or Gravity.START
        para