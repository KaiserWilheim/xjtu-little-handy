package top.htxg.xjtulilhandy.reminders

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** 重启 / 覆盖安装后恢复提醒，并补排一次后台巡检。 */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        try {
            ReminderScheduler.restore(context)
        } catch (_: Exception) {
        }
        try {
            BackgroundChecker.arm(context, 5 * 60 * 1000L)
        } catch (_: Exception) {
        }
    }
}
