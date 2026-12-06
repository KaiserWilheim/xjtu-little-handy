package top.htxg.xjtulilhandy.reminders

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build

import org.json.JSONArray

/**
 * 把 JS 算好的提醒列表排进 AlarmManager，并持久化到 SharedPreferences。
 * JS 侧已经有 28 天窗口 / 200 条上限 / ID 规则，这里只负责系统排程与恢复。
 */
object ReminderScheduler {
    const val ACTION_REMINDER = "top.htxg.xjtulilhandy.REMINDER"
    const val EXTRA_ID = "reminderId"
    const val EXTRA_TITLE = "reminderTitle"
    const val EXTRA_BODY = "reminderBody"
    const val EXTRA_TYPE = "reminderType"

    fun scheduleAll(context: Context, json: String): Int {
        cancelAll(context)
        val manager = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return 0
        val array = try {
            JSONArray(json)
        } catch (_: Exception) {
            JSONArray()
        }
        var count = 0
        for (index in 0 until array.length()) {
            val item = array.optJSONObject(index) ?: continue
            val at = item.optLong("at", 0L)
            if (at <= System.currentTimeMillis() + 1000L) continue
            val id = item.optString("id", "reminder-" + index)
            val title = item.optString("title", "提醒")
            val body = item.optString("body", "")
            val type = item.optString("type", "course")
            if (scheduleOne(context, id, title, body, type, at)) count += 1
        }
        ReminderPrefs.prefs(context).edit().putString(ReminderPrefs.KEY_REMINDERS, json).apply()
        return count
    }

    /** 单条排程（不写持久化列表）；测试闹钟与日常提醒共用同一条系统路径。 */
    fun scheduleOne(
        context: Context,
        id: String,
        title: String,
        body: String,
        type: String,
        at: Long,
    ): Boolean {
        val manager = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return false
        if (at <= System.currentTimeMillis() + 1000L) return false
        val pending = pendingIntent(context, id, title, body, type)
        return try {
            if (canExact(manager)) {
                manager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pending)
            } else {
                manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pending)
            }
            true
        } catch (_: SecurityException) {
            try {
                manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pending)
                true
            } catch (_: Exception) {
                false
            }
        } catch (_: Exception) {
            false
        }
    }

    fun cancelAll(context: Context) {
        val manager = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
        val array = try {
            JSONArray(ReminderPrefs.reminders(context))
        } catch (_: Exception) {
            JSONArray()
        }
        for (index in 0 until array.length()) {
            val item = array.optJSONObject(index) ?: continue
            val id = item.optString("id", "")
            if (id.isEmpty()) continue
            val pending = pendingIntent(context, id, "", "", "")
            manager.cancel(pending)
            pending.cancel()
        }
    }

    /** 开机 / 覆盖安装后从持久化列表恢复。 */
    fun restore(context: Context): Int = scheduleAll(context, ReminderPrefs.reminders(context))

    fun nextAlarmAt(context: Context): Long {
        val array = try {
            JSONArray(ReminderPrefs.reminders(context))
        } catch (_: Exception) {
            return 0L
        }
        var next = Long.MAX_VALUE
        val now = System.currentTimeMillis()
        for (index in 0 until array.length()) {
            val at = array.optJSONObject(index)?.optLong("at", 0L) ?: 0L
            if (at > now && at < next) next = at
        }
        return if (next == Long.MAX_VALUE) 0L else next
    }

    private fun pendingIntent(
        context: Context,
        id: String,
        title: String,
        body: String,
        type: String,
    ): PendingIntent {
        val intent = Intent(context, ReminderReceiver::class.java).apply {
            action = ACTION_REMINDER
            data = Uri.parse("xjtureminder://" + Uri.encode(id))
            putExtra(EXTRA_ID, id)
            putExtra(EXTRA_TITLE, title)
            putExtra(EXTRA_BODY, body)
            putExtra(EXTRA_TYPE, type)
        }
        val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        return PendingIntent.getBroadcast(context, id.hashCode(), intent, flags)
    }

    private fun canExact(manager: AlarmManager): Boolean =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) manager.canScheduleExactAlarms() else true
}
