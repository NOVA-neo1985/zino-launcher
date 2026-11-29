package com.zino.launcher

import android.Manifest
import android.app.Activity
import android.content.ContentProvider
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.database.Cursor
import android.database.MatrixCursor
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.ParcelFileDescriptor
import android.provider.DocumentsContract
import android.provider.OpenableColumns
import android.provider.Settings
import android.service.voice.VoiceInteractionService
import android.service.voice.VoiceInteractionSession
import android.service.voice.VoiceInteractionSessionService
import android.speech.RecognitionService
import android.speech.SpeechRecognizer
import android.webkit.MimeTypeMap
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileNotFoundException
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLDecoder
import java.net.URLEncoder

// ---------- Digital assistant ----------

class ZinoVoiceService : VoiceInteractionService()

class ZinoSessionService : VoiceInteractionSessionService() {
    override fun onNewSession(args: Bundle?): VoiceInteractionSession {
        return ZinoSession(this)
    }
}

class ZinoSession(c: Context) : VoiceInteractionSession(c) {
    override fun onShow(args: Bundle?, showFlags: Int) {
        super.onShow(args, showFlags)
        val i = Intent(context, AssistActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        try {
            startAssistantActivity(i)
        } catch (e: Exception) {
            try {
                context.startActivity(i)
            } catch (e2: Exception) {
            }
        }
        hide()
    }
}
// Android requires every assistant to also declare a recognition service.
// ZINO has its own speech handling, so this one just says "not available".
class ZinoRecognition : RecognitionService() {
    override fun onStartListening(recognizerIntent: Intent?, listener: Callback?) {
        try {
            listener?.error(SpeechRecognizer.ERROR_CLIENT)
        } catch (e: Exception) {
        }
    }

    override fun onCancel(listener: Callback?) {}

    override fun onStopListening(listener: Callback?) {}
}

// ---------- Files and folders ----------

object FileOps {
    private val aliases = mapOf(
        "downloads" to "Download", "download" to "Download",
        "documents" to "Documents", "document" to "Documents",
        "pictures" to "Pictures", "photos" to "Pictures", "camera" to "DCIM",
        "music" to "Music", "movies" to "Movies", "videos" to "Movies"
    )

    private fun base(): File = Environment.getExternalStorageDirectory().canonicalFile

    fun allowed(ctx: Activity): Boolean {
        return if (Build.VERSION.SDK_INT >= 30) Environment.isExternalStorageManager()
        else ctx.checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED
    }

    fun ask(ctx: Activity): String {
        if (allowed(ctx)) return "ok"
        ctx.runOnUiThread {
            try {
                if (Build.VERSION.SDK_INT >= 30) {
                    ctx.startActivity(Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION,
                        Uri.parse("package:" + ctx.packageName)))
                } else {
                    ctx.requestPermissions(arrayOf(Manifest.permission.WRITE_EXTERNAL_STORAGE), 57)
                }
            } catch (e: Exception) {
                try {
                    ctx.startActivity(Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION))
                } catch (e2: Exception) {
                }
            }
        }
        return "ask"
    }

    // Turns "Downloads/a.pdf" or "/storage/emulated/0/Download/a.pdf" into a real file,
    // but only if it stays inside shared storage and outside other apps' private folders.
    fun resolve(p: String): File? {
        val b = base()
        val s = p.trim().replace('\\', '/')
        if (s.isEmpty()) return b
        val rel = if (s.startsWith(b.path)) s.substring(b.path.length) else s
        val parts = rel.split('/').filter { it.isNotEmpty() && it != "." }
        if (parts.isEmpty()) return b
        val first = parts[0]
        val real = b.listFiles()?.firstOrNull { it.name.equals(first, true) }?.name
            ?: aliases[first.lowercase()] ?: first
        val f = File(b, (listOf(real) + parts.drop(1)).joinToString("/"))
        val c = try {
            f.canonicalFile
        } catch (e: Exception) {
            return null
        }
        if (c.path != b.path && !c.path.startsWith(b.path + "/")) return null
        val r = c.relativeTo(b).path
        if (r == "Android" || r.startsWith("Android/")) return null
        return c
    }

    fun mime(f: File): String =
        MimeTypeMap.getSingleton().getMimeTypeFromExtension(f.extension.lowercase()) ?: "*/*"

    private fun display(f: File): String {
        val b = base()
        return if (f.path == b.path) "internal storage" else f.relativeTo(b).path
    }

    private fun res(ok: Boolean, msg: String): String = JSONObject().put("ok", ok).put("msg", msg).toString()

    fun run(ctx: Activity, json: String): String {
        val o = try {
            JSONObject(json)
        } catch (e: Exception) {
            return res(false, "I couldn’t read that file request.")
        }
        val op0 = o.optString("op").lowercase()
                if (op0.startsWith("proj_")) return StudioFiles.run(ctx, o)
        if (op0 == "search_start") return res(true, WebSearch.start(o.optString("query")))
        if (op0 == "search_get") return res(true, WebSearch.get(o.optString("id")) ?: "pending")
        if (!allowed(ctx)) return res(false, "File access isn’t allowed yet. Open Settings, then Files, and tap Allow file access.")
        return try {
            when (o.optString("op").lowercase()) {
                "list" -> list(o.optString("path"))
                "mkdir" -> mkdir(o.optString("path"))
                "create" -> create(o.optString("path"), o.optString("content"))
                "move" -> move(o.optString("from"), o.optString("to"))
                "open" -> open(ctx, o.optString("path"))
                else -> res(false, "I can list, make folders, create files, move and open. I can’t do that one.")
            }
        } catch (e: Exception) {
            res(false, "File problem: " + (e.message ?: e.javaClass.simpleName))
        }
    }

    private fun list(path: String): String {
        val f = resolve(path) ?: return res(false, "That location isn’t allowed.")
        if (!f.isDirectory) return res(false, display(f) + " isn’t a folder.")
        val items = (f.listFiles() ?: emptyArray())
            .sortedWith(compareBy<File>({ !it.isDirectory }, { it.name.lowercase() }))
        if (items.isEmpty()) return res(true, display(f) + " is empty.")
        val names = items.take(30).joinToString(", ") { if (it.isDirectory) it.name + "/" else it.name }
        val more = if (items.size > 30) " (and " + (items.size - 30) + " more)" else ""
        return res(true, display(f) + ": " + names + more)
    }
private fun mkdir(path: String): String {
        val f = resolve(path) ?: return res(false, "That location isn’t allowed.")
        if (f.exists()) return res(false, display(f) + " already exists.")
        return if (f.mkdirs()) res(true, "Created folder " + display(f))
        else res(false, "I couldn’t create " + display(f))
    }

    private fun create(path: String, content: String): String {
        val f = resolve(path) ?: return res(false, "That location isn’t allowed.")
        if (f.exists()) return res(false, display(f) + " already exists. I never overwrite files.")
        f.parentFile?.mkdirs()
        f.writeText(content.take(200000))
        return res(true, "Created file " + display(f))
    }

    private fun move(from: String, to: String): String {
        val src = resolve(from) ?: return res(false, "That location isn’t allowed.")
        if (!src.exists()) return res(false, display(src) + " doesn’t exist.")
        val b = base()
        if (src.path == b.path || (src.isDirectory && src.parentFile?.path == b.path)) {
            return res(false, "I won’t move top-level folders like " + src.name + ".")
        }
        var dst = resolve(to) ?: return res(false, "That destination isn’t allowed.")
        if (dst.isDirectory || to.trim().endsWith("/")) dst = File(dst, src.name)
        if (dst.exists()) return res(false, display(dst) + " already exists, so I didn’t move anything.")
        if (src.isDirectory && (dst.path + "/").startsWith(src.path + "/")) {
            return res(false, "I can’t move a folder into itself.")
        }
        dst.parentFile?.mkdirs()
        if (!src.renameTo(dst)) {
            val ok = if (src.isDirectory) src.copyRecursively(dst, false) else {
                src.copyTo(dst, false)
                true
            }
            if (!ok) return res(false, "I couldn’t move " + display(src) + ".")
            if (src.isDirectory) src.deleteRecursively() else src.delete()
        }
        return res(true, "Moved " + display(src) + " to " + display(dst))
    }

    private fun open(ctx: Activity, path: String): String {
        val f = resolve(path) ?: return res(false, "That location isn’t allowed.")
        if (!f.exists()) return res(false, display(f) + " doesn’t exist.")
        val b = base()
        val i: Intent
        if (f.isDirectory) {
            val rel = if (f.path == b.path) "" else f.relativeTo(b).path
            val uri = DocumentsContract.buildDocumentUri("com.android.externalstorage.documents", "primary:" + rel)
            i = Intent(Intent.ACTION_VIEW).setDataAndType(uri, DocumentsContract.Document.MIME_TYPE_DIR)
        } else {
            val rel = f.relativeTo(b).path
            val uri = Uri.parse("content://com.zino.launcher.files/f/" + Uri.encode(rel, "/"))
            i = Intent(Intent.ACTION_VIEW).setDataAndType(uri, mime(f))
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        ctx.runOnUiThread {
            try {
                ctx.startActivity(i)
            } catch (e: Exception) {
            }
        }
        return res(true, "Opening " + display(f) + "…")
    }
}

// Lets other apps read one file that ZINO opens for you (read only, one file at a time).
class ZinoFileProvider : ContentProvider() {
    override fun onCreate(): Boolean = true

    private fun fileOf(uri: Uri): File? {
        val p = uri.path ?: return null
        if (!p.startsWith("/f/")) return null
        return FileOps.resolve(p.substring(3))
    }

    override fun getType(uri: Uri): String? {
        val f = fileOf(uri) ?: return null
        return FileOps.mime(f)
    }

    override fun query(uri: Uri, projection: Array<out String>?, selection: String?,
                       selectionArgs: Array<out String>?, sortOrder: String?): Cursor? {
        val f = fileOf(uri) ?: return null
        val c = MatrixCursor(arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE))
        c.addRow(arrayOf<Any>(f.name, f.length()))
        return c
    }

    override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor? {
        val f = fileOf(uri) ?: throw FileNotFoundException()
        if (!f.isFile) throw FileNotFoundException()
        return ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_ONLY)
    }

    override fun insert(uri: Uri, values: ContentValues?): Uri? = null

    override fun delete(uri: Uri, selection: String?, selectionArgs: Array<out String>?): Int = 0

    override fun update(uri: Uri, values: ContentValues?, selection: String?,
                        selectionArgs: Array<out String>?): Int = 0
}

// ---------- ZINO's own web search (no Gemini or Vercel tool needed) ----------
// Asks DuckDuckGo first, and falls back to Wikipedia. Results are handed to whichever AI you use.
object WebSearch {
    private val results = java.util.concurrent.ConcurrentHashMap<String, String>()
    private val counter = java.util.concurrent.atomic.AtomicInteger(0)
    private const val UA = "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36"

    fun start(query: String): String {
        val id = "s" + counter.incrementAndGet()
        if (results.size > 20) results.clear()
        Thread {
            val out = try {
                search(query.trim().take(200))
            } catch (e: Exception) {
                "[]"
            }
            results[id] = out
        }.start()
        return id
    }
fun get(id: String): String? = results.remove(id)

    private fun fetch(url: String): String {
        val c = URL(url).openConnection() as HttpURLConnection
        c.requestMethod = "GET"
        c.connectTimeout = 10000
        c.readTimeout = 12000
        c.setRequestProperty("User-Agent", UA)
        c.setRequestProperty("Accept-Language", "en-US,en;q=0.9")
        val code = c.responseCode
        if (code !in 200..299) throw Exception("HTTP " + code)
        val s = c.inputStream.bufferedReader().use { it.readText() }
        return if (s.length > 600000) s.substring(0, 600000) else s
    }

    private fun cp(n: Int?): String =
        if (n != null && n in 1..0x10FFFF) String(Character.toChars(n)) else ""

    private fun clean(s: String): String {
        var t = s.replace(Regex("<[^>]+>"), "")
        t = Regex("&#x([0-9a-fA-F]+);").replace(t) { m -> cp(m.groupValues[1].toIntOrNull(16)) }
        t = Regex("&#(\\d+);").replace(t) { m -> cp(m.groupValues[1].toIntOrNull()) }
        t = t.replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">")
            .replace("&quot;", "\"").replace("&nbsp;", " ")
        return t.replace(Regex("\\s+"), " ").trim()
    }

    private fun realUrl(h0: String): String? {
        val h = h0.replace("&amp;", "&")
        val m = Regex("uddg=([^&]+)").find(h)
        val u = if (m != null) URLDecoder.decode(m.groupValues[1], "UTF-8")
        else if (h.startsWith("//")) "https:" + h
        else h
        if (!u.startsWith("http")) return null
        if (u.contains("duckduckgo.com")) return null
        return u
    }

    private fun duck(q: String): JSONArray {
        val out = JSONArray()
        val html = fetch("https://html.duckduckgo.com/html/?q=" + URLEncoder.encode(q, "UTF-8"))
        val opts = setOf(RegexOption.DOT_MATCHES_ALL, RegexOption.IGNORE_CASE)
        val aRe = Regex("<a\\s+([^>]*result__a[^>]*)>(.*?)</a>", opts)
        val snRe = Regex("result__snippet[^>]*>(.*?)</(?:a|div|td)>", opts)
        val hrefRe = Regex("href=\"([^\"]+)\"")
        val ms = aRe.findAll(html).toList()
        for (i in ms.indices) {
            val m = ms[i]
            val href = hrefRe.find(m.groupValues[1])?.groupValues?.get(1) ?: continue
            val url = realUrl(href) ?: continue
            val title = clean(m.groupValues[2]).take(100)
            if (title.isEmpty()) continue
            val segEnd = if (i + 1 < ms.size) ms[i + 1].range.first else html.length
            val seg = html.substring(m.range.last + 1, segEnd)
            val snip = clean(snRe.find(seg)?.groupValues?.get(1) ?: "").take(220)
            out.put(JSONObject().put("title", title).put("snippet", snip).put("url", url))
            if (out.length() >= 6) break
        }
        return out
    }

    private fun wiki(q: String): JSONArray {
        val out = JSONArray()
        val body = fetch("https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=" +
            URLEncoder.encode(q, "UTF-8") + "&format=json&srlimit=4&utf8=1")
        val arr = JSONObject(body).getJSONObject("query").getJSONArray("search")
        for (i in 0 until arr.length()) {
            val o = arr.getJSONObject(i)
            out.put(JSONObject()
                .put("title", o.optString("title"))
                .put("snippet", clean(o.optString("snippet")))
                .put("url", "https://en.wikipedia.org/?curid=" + o.optInt("pageid")))
        }
        return out
    }

    private fun search(q: String): String {
        val a = try {
            duck(q)
        } catch (e: Exception) {
            JSONArray()
        }
        if (a.length() > 0) return a.toString()
        return try {
            wiki(q).toString()
        } catch (e: Exception) {
            "[]"
        }
    }
}
