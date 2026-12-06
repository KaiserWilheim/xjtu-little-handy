package top.htxg.xjtulilhandy.reminders

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build

import org.json.JSONObject

import java.net.HttpURLConnection
import java.net.URL
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * App 关闭时的课表 / 电费巡检。
 * 用「链式闹钟」而不是 WorkManager：不引入额外依赖，也不碰会崩溃的初始化栈。
 * 每次检查结束都在 finally 里排下一次（30 分钟）。
 */
object BackgroundChecker {
    const val ACTION_CHECK = "top.htxg.xjtulilhandy.BACKGROUND_CHECK"
    private const val REQUEST_CODE = 4210
    private const val TIMEOUT_MS = 10000
    private const val INTERVAL_MS = 30 * 60 * 1000L
    private const val POWER_THRESHOLD_DAYS = 10.0

    fun configure(context: Context, json: String) {
        ReminderPrefs.prefs(context).edit().putString(ReminderPrefs.KEY_BG_CONFIG, json).apply()
        val config = readConfig(context)
        val enabled = config.optBoolean("scheduleEnabled", false) || config.optBoolean("powerEnabled", false)
        if (enabled) arm(context, 5000L) else cancel(context)
    }

    fun readConfig(context: Context): JSONObject = try {
        JSONObject(ReminderPrefs.prefs(context).getString(ReminderPrefs.KEY_BG_CONFIG, "{}") ?: "{}")
    } catch (_: Exception) {
        JSONObject()
    }

    fun arm(context: Context, delayMs: Long) {
        val manager = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
        val triggerAt = System.currentTimeMillis() + delayMs
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pendingIntent(context))
            } else {
                manager.set(AlarmManager.RTC_WAKEUP, triggerAt, pendingIntent(context))
            }
        } catch (_: Exception) {
        }
    }

    fun cancel(context: Context) {
        val manager = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
        val pending = pendingIntent(context)
        manager.cancel(pending)
        pending.cancel()
    }

    fun run(context: Context) {
        val startedAt = System.currentTimeMillis()
        val config = readConfig(context)
        val token = config.optString("token", "")
        val apiBase = config.optString("apiBase", "").trimEnd('/')
        var scheduleChecked = false
        var powerChecked = false
        var notified = false
        var error: String? = null
        try {
            if (token.isEmpty() || apiBase.isEmpty()) {
                error = "no-token"
            } else {
                if (config.optBoolean("scheduleEnabled", false)) {
                    val result = checkSchedule(context, apiBase, token, config)
                    scheduleChecked = result.first
                    notified = notified || result.second
                }
                if (config.optBoolean("powerEnabled", false)) {
                    val result = checkPower(context, apiBase, token, config)
                    powerChecked = result.first
                    notified = notified || result.second
                }
            }
        } catch (exception: Exception) {
            error = exception.message
        } finally {
            writeStatus(context, startedAt, scheduleChecked, powerChecked, notified, error)
            arm(context, INTERVAL_MS)
        }
    }

    /** 返回 (是否真的检查了, 是否发了通知)。 */
    private fun checkSchedule(context: Context, apiBase: String, token: String, config: JSONObject): Pair<Boolean, Boolean> {
        val payload = httpGet(apiBase + "/schedule", token) ?: return false to false
        val root = JSONObject(payload)
        val bundle = root.optJSONObject("bundle") ?: root
        val hash = bundle.optString("sourceHash", "")
        val conflicts = bundle.optJSONArray("conflicts")?.length() ?: 0
        val baselineHash = config.optString("baselineHash", "")
        val baselineConflicts = config.optInt("baselineConflicts", -1)
        var notified = false
        if (baselineHash.isNotEmpty() && (hash != baselineHash || conflicts != baselineConflicts)) {
            val message = if (conflicts != baselineConflicts) {
                "官方课表有改动，" + conflicts + " 处和你的修改冲突，点开确认一下"
            } else {
                "官方课表有更新，点开看看新安排"
            }
            NotificationHelper.show(context, "schedule".hashCode(), "课表有更新", message, "schedule")
            notified = true
        }
        config.put("baselineHash", hash)
        config.put("baselineConflicts", conflicts)
        saveConfig(context, config)
        return true to notified
    }

    private fun checkPower(context: Context, apiBase: String, token: String, config: JSONObject): Pair<Boolean, Boolean> {
        val payload = httpGet(apiBase + "/power/status", token) ?: return false to false
        val root = JSONObject(payload)
        if (root.optBoolean("offline", false)) return true to false
        val days = root.optDouble("daysLeft", Double.NaN)
        if (days.isNaN() || days > POWER_THRESHOLD_DAYS) return true to false
        val today = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())
        val lastDay = ReminderPrefs.prefs(context).getString(ReminderPrefs.KEY_POWER_DAY, "") ?: ""
        if (lastDay == today) return true to false
        val balance = root.optDouble("balance", Double.NaN)
        val body = if (balance.isNaN()) {
            "预计还能用 " + days.toInt() + " 天，记得充值"
        } else {
            "预计还能用 " + days.toInt() + " 天，当前余额 " + balance + " 元，记得充值"
        }
        NotificationHelper.show(context, "power".hashCode(), "电费余额偏低", body, "power")
        ReminderPrefs.prefs(context).edit().putString(ReminderPrefs.KEY_POWER_DAY, today).apply()
        config.put("powerNotifyDay", today)
        saveConfig(context, config)
        return true to true
    }

    private fun httpGet(url: String, token: String): String? {
        var connection: HttpURLConnection? = null
        return try {
            connection = (URL(url).openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = TIMEOUT_MS
                readTimeout = TIMEOUT_MS
                setRequestProperty("Accept", "application/json")
                setRequestProperty("Authorization", "Bearer " + token)
            }
            if (connection.responseCode !in 200..299) return null
            connection.inputStream.bufferedReader().use { it.readText() }
        } catch (_: Exception) {
            null
        } finally {
            connection?.disconnect()
        }
    }

    private fun saveConfig(context: Context, config: JSONObject) {
        ReminderPrefs.prefs(context).edit().putString(ReminderPrefs.KEY_BG_CONFIG, config.toString()).apply()
    }

    private fun writeStatus(
        context: Context,
        startedAt: Long,
        scheduleChecked: Boolean,
        powerChecked: Boolean,
        notified: Boolean,
        error: String?,
    ) {
        val status = JSONObject().apply {
            put("enabled", true)
            put("backend", "alarm")
            put("lastRunAt", startedAt)
            put("scheduleChecked", scheduleChecked)
            put("powerChecked", powerChecked)
            put("notified", notified)
            if (error != null) put("error", error)
        }
        ReminderPrefs.prefs(context).edit().putString(ReminderPrefs.KEY_BG_STATUS, status.toString()).apply()
    }

    private fun pendingIntent(context: Context): PendingIntent {
        val intent = Intent(context, BackgroundCheckReceiver::class.java).apply { action = ACTION_CHECK }
        return PendingIntent.getBroadcast(
            context,
            REQUEST_CODE,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
    }
}
