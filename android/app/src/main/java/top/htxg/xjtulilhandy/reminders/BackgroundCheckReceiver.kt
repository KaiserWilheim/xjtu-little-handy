package top.htxg.xjtulilhandy.reminders

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** 巡检闹钟到点：在 goAsync() 允许的后台窗口里跑网络检查。 */
class BackgroundCheckReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val pendingResult = goAsync()
        val appContext = context.applicationContext
        Thread {
            try {
                BackgroundChecker.run(appContext)
            } catch (_: Exception) {
            } finally {
                pendingResult.finish()
            }
        }.start()
    }
}
