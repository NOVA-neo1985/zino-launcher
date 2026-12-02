package com.zino.launcher

import android.app.Activity
import android.content.ClipData
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Environment
import android.util.Base64
import org.json.JSONObject
import java.io.ByteArrayOutputStream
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
            val op = o.optString("op")
            if (op.startsWith("proj_anim_")) {
                anim(op, o)
            } else {
                val dir = File(root(), safeName(o.optString("project")))
                when (op) {
                    "proj_write" -> write(dir, o.optString("file"), o.optString("content"))
                    "proj_zip" -> zip(dir)
                    "proj_share" -> share(ctx, dir)
                    else -> res(false, "I don’t know that project action.")
                }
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
            (chooser)
            } catch (e: Exception) {
            }
        }
        return res(true, "Opening the share menu…")
    }

    // ---------- ZINO ANIMATE: shared folder with Blender (running in Winlator) ----------
    private val idRe = Regex("^[A-Za-z0-9_-]{1,40}$")

    private fun animDir(o: JSONObject): File? {
        val rel = o.optString("folder").ifEmpty { "Download/ZINO_Animate" }
        val f = FileOps.resolve(rel) ?: return null
        return if (f.path == base().path) null else f
    }

    private fun anim(op: String, o: JSONObject): String {
        val dir = animDir(o) ?: return res(false, "That folder isn’t allowed. Pick a folder inside your phone storage, like Download/ZINO_Animate.")
        val inbox = File(dir, "inbox")
        val outbox = File(dir, "outbox")
        return when (op) {
            "proj_anim_setup" -> {
                val py = o.optString("listener")
                if (py.isEmpty() || py.length > 60000) return res(false, "The link file is missing.")
                inbox.mkdirs()
                outbox.mkdirs()
                File(dir, "zino_listener.py").writeText(py)
                File(dir, "README.txt").writeText("ZINO ANIMATE link folder.\nRun zino_listener.py once inside Blender 2.78b.\nZINO puts jobs in inbox and reads results from outbox.\n")
                res(true, "Link files written to " + dir.relativeTo(base()).path)
            }
            "proj_anim_job" -> {
                val name = o.optString("name")
                if (!idRe.matches(name)) return res(false, "Bad job name.")
                val c = o.optString("content")
                if (c.length > 400000) return res(false, "That job is too big.")
                inbox.mkdirs()
                val part = File(inbox, name + ".part")
                part.writeText(c)
                if (!part.renameTo(File(inbox, name + ".py"))) return res(false, "I couldn’t queue the job.")
                res(true, "Queued " + name)
            }
            "proj_anim_status" -> {
                val f = File(dir, "status.json")
                val j = JSONObject().put("exists", f.isFile)
                if (f.isFile) {
                    j.put("age", (System.currentTimeMillis() - f.lastModified()) / 1000.0)
                    j.put("text", f.readText().take(2000))
                }
                res(true, j.toString())
            }
            "proj_anim_result" -> {
                val id = o.optString("id")
                if (!idRe.matches(id)) return res(false, "Bad job name.")
                val f = File(outbox, id + ".json")
                res(true, if (f.isFile) f.readText().take(20000) else "pending")
            }
            "proj_anim_image" -> animImage(outbox, o.optString("file"))
            "proj_anim_clear" -> {
                var n = 0
                listOf(inbox, outbox).forEach { d ->
                    d.listFiles()?.forEach { if (it.isFile && it.delete()) n++ }
                }
                res(true, "Removed " + n + " files")
            }
            else -> res(false, "I don’t know that animate action.")
        }
    }

    private fun animImage(outbox: File, name: String): String {
        if (!Regex("^[A-Za-z0-9_.-]{1,80}\\.(png|jpg|jpeg)$").matches(name)) return res(false, "Bad image name.")
        val f = File(outbox, name)
        if (!f.isFile) return res(false, "That image isn’t there yet.")
        val b = BitmapFactory.Options()
        b.inJustDecodeBounds = true
        BitmapFactory.decodeFile(f.path, b)
        var s = 1
        while (b.outWidth / s > 800) s *= 2
        val o2 = BitmapFactory.Options()
        o2.inSampleSize = s
        val bmp = BitmapFactory.decodeFile(f.path, o2) ?: return res(false, "I couldn’t read that image.")
        val bos = ByteArrayOutputStream()
        bmp.compress(Bitmap.CompressFormat.JPEG, 82, bos)
        return res(true, "data:image/jpeg;base64," + Base64.encodeToString(bos.toByteArray(), Base64.NO_WRAP))
    }
}

    
   