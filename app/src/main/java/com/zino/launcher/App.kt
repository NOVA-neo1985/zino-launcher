package com.zino.launcher

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.provider.AlarmClock
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast

object Launcher {
    private fun norm(s: String) = s.lowercase().filter { it.isLetterOrDigit() }

    fun toast(ctx: Context, s: String) {
        Toast.makeText(ctx.applicationContext, s, Toast.LENGTH_SHORT).show()
    }

    fun openApp(ctx: Context, name: String) {
        val want = norm(name)
        if (want.isEmpty()) {
            toast(ctx, "Tell me which app to open")
            return
        }
        val pm = ctx.packageManager
        val q = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
        var bestPkg: String? = null
        var bestLabel = ""
        var bestScore = 0
        var bestLen = Int.MAX_VALUE
        for (ri in pm.queryIntentActivities(q, 0)) {
            val label = ri.loadLabel(pm).toString()
            val n = norm(label)
            val score = when {
                n == want -> 3
                n.startsWith(want) -> 2
                n.contains(want) || (n.length >= 3 && want.contains(n)) -> 1
                else -> 0
            }
            if (score == 0) continue
            if (score > bestScore || (score == bestScore && n.length < bestLen)) {
                bestScore = score
                bestLen = n.length
                bestPkg = ri.activityInfo.packageName
                bestLabel = label
            }
        }
        val pkg = bestPkg
        if (pkg == null) {
            toast(ctx, "Could not find an app called $name")
            return
        }
        val li = pm.getLaunchIntentForPackage(pkg)
        if (li == null) {
            toast(ctx, "Could not open $bestLabel")
            return
        }
        li.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        try {
            ctx.startActivity(li)
        } catch (e: Exception) {
            toast(ctx, "Could not open $bestLabel")
        }
    }

    fun setAlarm(ctx: Context, h: Int?, m: Int?, msg: String?) {
        if (h == null || m == null || h !in 0..23 || m !in 0..59) {
            toast(ctx, "Bad alarm time")
            return
        }
        val i = Intent(AlarmClock.ACTION_SET_ALARM)
            .putExtra(AlarmClock.EXTRA_HOUR, h)
            .putExtra(AlarmClock.EXTRA_MINUTES, m)
            .putExtra(AlarmClock.EXTRA_MESSAGE, msg ?: "ZINO alarm")
            .putExtra(AlarmClock.EXTRA_SKIP_UI, true)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        try {
            ctx.startActivity(i)
            toast(ctx, "Alarm set for %02d:%02d".format(h, m))
        } catch (e: Exception) {
            toast(ctx, "No clock app could set the alarm")
        }
    }
}

class LinkActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val u = intent?.data
        if (u != null) {
            when (u.host) {
                "open" -> Launcher.openApp(this, u.getQueryParameter("name") ?: "")
                "alarm" -> Launcher.setAlarm(
                    this,
                    u.getQueryParameter("h")?.toIntOrNull(),
                    u.getQueryParameter("m")?.toIntOrNull(),
                    u.getQueryParameter("msg")
                )
            }
        }
        finish()
    }
}

class MainActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val pad = (20 * resources.displayMetrics.density).toInt()
        val root = LinearLayout(this)
        root.orientation = LinearLayout.VERTICAL
        root.setPadding(pad, pad * 2, pad, pad)

        val info = TextView(this)
        info.text = "ZINO Launcher is ready.\n\nIn ZINO, open Settings and set ZINO Launcher app to Installed. Then say things like: open Spotify.\n\nTest it here:"
        info.textSize = 16f

        val input = EditText(this)
        input.hint = "App name, for example Calculator"
        input.setSingleLine()

        val button = Button(this)
        button.text = "Open it"
        button.setOnClickListener { Launcher.openApp(this, input.text.toString()) }

        root.addView(info)
        root.addView(input)
        root.addView(button)
        setContentView(root)
    }
}