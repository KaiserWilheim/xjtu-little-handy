package top.htxg.xjtulilhandy.reminders

import android.content.Context
import android.content.SharedPreferences

/** 本地通知引擎自己的持久化：提醒列表、后台配置、后台状态、上次电费提醒日期。 */
object ReminderPrefs {
    const val FILE = "reminder_engine"
    const val KEY_REMINDERS = "reminders"
    const val KEY_BG_CONFIG = "bg_config"
    const val KEY_BG_STATUS = "bg_status"
    const val KEY_POWER_DAY = "power_notify_day"
    const val KEY_PERMISSION_ASKED = "permission_asked"

    fun prefs(context: Context): SharedPreferences =
        context.applicationContext.getSharedPreferences(FILE, Context.MODE_PRIVATE)

    fun reminders(context: Context): String =
        prefs(context).getString(KEY_REMINDERS, "[]") ?: "[]"
}
