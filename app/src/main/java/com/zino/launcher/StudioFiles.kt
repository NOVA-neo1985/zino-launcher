package com.zino.launcher

import android.app.Activity
import android.content.ClipData
import android.content.Intent
import android.net.Uri
import android.os.Environment
import org.json.JSONObject
import java.io.File
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

// Saves, zips and shares projects built by ZINO CODE Project Studio.
// Everything stays inside Documents/ZINO Projects.
object StudioFiles {
    private fun base(): File = Environment.getExternalStorageDirectory().canonicalFile

    private fun root(): File = File(base(), "Documents/ZINO Projects")

    private fun res(ok: Boolean, msg: String): String = JSONObject().put("ok", ok).put("msg", msg).toString()

    private fun safeName(s: String): String {
        val n = s.replace(Regex("[^A-Za-z0-9 _-]"), "").trim().replace(Regex("\\s+"), " ").take(40)
        return if (n.isEmpty()) "project" else n
    }

    private fun safeFile(dir: File, rel: String): File? {
        val s = rel.trim().replace('\\', '/').trimStart('/')
        if (s.isEmpty() || s.length > 120 || !Regex("^[A-Za-z0-9_./ -]+$").matches(s)) return null
        val parts = s.split('/')
        if (parts.any { it.isEmpty() || it == "." || it == ".." }) return null
        val c = File(dir, s).canonicalFile
        return if (c.path.startsWith(dir.canonicalFile.path + "/")) c else null
    }

    fun run(ctx: Activity, o: JSONObject): String {
        if (!FileOps.allowed(ctx)) {
            return res(false, "File access isn’t allowed yet. Open Settings, then Files, and tap Allow file access.")
        }
        return try {
            val dir = File(root(), safeName(o.optString("project")))
            when (o.optString("op")) {
                "proj_write" -> write(dir, o.optString("file"), o.optString("content"))
                "proj_zip" -> zip(dir)
                "proj_share" -> share(ctx, dir)
                else -> res(false, "I don’t know that project action.")
            }
        } catch (e: Exception) {
            res(false, "Project problem: " + (e.message ?: e.javaClass.simpleName))
        }
    }

    private fun write(dir: File, rel: String, content: String): String {
        val f = safeFile(dir, rel) ?: return res(false, "That file name isn’t allowed: " + rel.take(40))
        if (content.length > 300000) return res(false, rel + " is too big.")
        f.parentFile?.mkdirs()
        f.writeText(content)
        return res(true, "Saved " + rel)
    }

    private fun zip(dir: File): String {
        if (!dir.isDirectory) return res(false, "Nothing to zip yet.")
        val out = File(dir.parentFile, dir.name + ".zip")
        ZipOutputStream(out.outputStream().buffered()).use { z ->
            dir.walkTopDown().filter { it.isFile }.forEach { f ->
                z.putNextEntry(ZipEntry(dir.name + "/" + f.relativeTo(dir).path.replace('\\', '/')))
                f.inputStream().use { it.copyTo(z) }
                z.closeEntry()
            }
        }
        return res(true, "Created " + out.name)
    }

    private fun share(ctx: Activity, dir: File): String {
        val z = File(dir.parentFile, dir.name + ".zip")
        if (!z.isFile) return res(false, "Make the zip first.")
        val rel = z.canonicalFile.relativeTo(base()).path
        val uri = Uri.parse("content://com.zino.launcher.files/f/" + Uri.encode(rel, "/"))
        val send = Intent(Intent.ACTION_SEND).setType("application/zip")
            .putExtra(Intent.EXTRA_STREAM, uri)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        send.clipData = ClipData.newRawUri("", uri)
        val chooser = Intent.createChooser(send, "Share project")
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_GRANT_READ_URI_PERMISSION)
        ctx.runOnUiThread {
            try {
                ctx.startActivity(chooser)
            } catch (e: Exception) {
            }
        }
        return res(true, "Opening the share menu…")
    }
}
