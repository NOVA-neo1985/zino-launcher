package com.zino.launcher

import android.annotation.SuppressLint
import android.app.Activity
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