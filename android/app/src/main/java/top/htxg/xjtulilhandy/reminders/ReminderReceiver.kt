package top.htxg.xjtulilhandy.reminders

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** 闹钟到点：直接发通知，完全不需要 JS 进程活着。 */
class ReminderReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val id = intent.getStringExtra(ReminderScheduler.EXTRA_ID) ?: return
        val title = intent.getStringExtra(ReminderScheduler.EXTRA_TITLE) ?: "提醒"
        val body = intent.getStringExtra(ReminderScheduler.EXTRA_BODY) ?: ""
        val type = intent.getStringExtra(ReminderScheduler.EXTRA_TYPE) ?: "course"
        NotificationHelper.show(context, id.hashCode(), title, body, type)
    }
}
