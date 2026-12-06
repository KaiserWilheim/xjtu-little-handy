package top.htxg.xjtulilhandy.reminders

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build

import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

import org.json.JSONObject

import top.htxg.xjtulilhandy.MainActivity

/**
 * JS <-> 原生通知引擎的唯一桥。
 * Promise 只返回 Boolean / Int / String：JSONObject 无法被 RN 桥序列化，
 * 否则 JS 会把「成功」误判成失败。失败用 reject(code, message) 明确告知。
 */
class ReminderModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    private var pendingPermissionPromise: Promise? = null

    override fun getName(): String = "JsReminderEngine"

    @ReactMethod
    fun ensureChannel(promise: Promise) {
        try {
            NotificationHelper.ensureChannel(reactApplicationContext)
            promise.resolve(true)
        } catch (exception: Exception) {
            promise.resolve(false)
        }
    }

    @ReactMethod
    fun getPermissionStatus(promise: Promise) {
        try {
            val context = reactApplicationContext
            if (NotificationHelper.canPost(context)) {
                promise.resolve("granted")
                return
            }
            val asked = ReminderPrefs.prefs(context)
                .getBoolean(ReminderPrefs.KEY_PERMISSION_ASKED, false)
            if (Build.VERSION.SDK_INT >= 33 && !asked) {
                promise.resolve("undetermined")
            } else {
                promise.resolve("denied")
            }
        } catch (_: Exception) {
            promise.resolve("denied")
        }
    }

    @ReactMethod
    fun requestPermission(promise: Promise) {
        try {
            val context = reactApplicationContext
            if (NotificationHelper.canPost(context)) {
                promise.resolve(true)
                return
            }
            if (Build.VERSION.SDK_INT < 33) {
                promise.resolve(false)
                return
            }
            val activity = reactApplicationContext.currentActivity
            if (activity !is com.facebook.react.modules.core.PermissionAwareActivity) {
                promise.resolve(false)
                return
            }
            pendingPermissionPromise = promise
            activity.requestPermissions(
                arrayOf(Manifest.permission.POST_NOTIFICATIONS),
                REQUEST_CODE,
                com.facebook.react.modules.core.PermissionListener { requestCode, _, grantResults ->
                    if (requestCode != REQUEST_CODE) {
                        return@PermissionListener false
                    }
                    val granted = grantResults.isNotEmpty() &&
                        grantResults[0] == PackageManager.PERMISSION_GRANTED
                    ReminderPrefs.prefs(context).edit()
                        .putBoolean(ReminderPrefs.KEY_PERMISSION_ASKED, true).apply()
                    pendingPermissionPromise?.resolve(granted)
                    pendingPermissionPromise = null
                    true
                },
            )
        } catch (_: Exception) {
            pendingPermissionPromise = null
            promise.resolve(false)
        }
    }

    @ReactMethod
    fun scheduleAll(json: String, promise: Promise) {
        try {
            val count = ReminderScheduler.scheduleAll(reactApplicationContext, json)
            promise.resolve(count)
        } catch (exception: Exception) {
            promise.reject("schedule-failed", exception.message ?: "schedule-failed")
        }
    }

    @ReactMethod
    fun cancelAll(promise: Promise) {
        try {
            ReminderScheduler.cancelAll(reactApplicationContext)
            promise.resolve(true)
        } catch (exception: Exception) {
            promise.reject("cancel-failed", exception.message ?: "cancel-failed")
        }
    }

    @ReactMethod
    fun listScheduled(promise: Promise) {
        try {
            promise.resolve(ReminderPrefs.reminders(reactApplicationContext))
        } catch (_: Exception) {
            promise.resolve("[]")
        }
    }

    @ReactMethod
    fun notifyNow(title: String, body: String, type: String, promise: Promise) {
        try {
            val posted = NotificationHelper.show(
                reactApplicationContext,
                ("now-" + System.currentTimeMillis()).hashCode(),
                title,
                body,
                type,
            )
            promise.resolve(posted)
        } catch (exception: Exception) {
            promise.reject("notify-failed", exception.message ?: "notify-failed")
        }
    }

    /** 排一条几秒后的测试闹钟，走 AlarmManager -> Receiver -> 通知 的真实链路。 */
    @ReactMethod
    fun scheduleTestAlarm(seconds: Int, promise: Promise) {
        try {
            val delay = maxOf(1, seconds).toLong() * 1000L
            val at = System.currentTimeMillis() + delay
            val scheduled = ReminderScheduler.scheduleOne(
                reactApplicationContext,
                "test-alarm-" + at,
                "测试提醒",
                "收到这条通知，说明闹钟排程链路正常。",
                "test",
                at,
            )
            promise.resolve(scheduled)
        } catch (exception: Exception) {
            promise.reject("test-alarm-failed", exception.message ?: "test-alarm-failed")
        }
    }

    @ReactMethod
    fun configureBackground(json: String, promise: Promise) {
        try {
            BackgroundChecker.configure(reactApplicationContext, json)
            promise.resolve(true)
        } catch (exception: Exception) {
            promise.reject("configure-failed", exception.message ?: "configure-failed")
        }
    }

    @ReactMethod
    fun getBackgroundStatus(promise: Promise) {
        try {
            val context = reactApplicationContext
            val raw = ReminderPrefs.prefs(context)
                .getString(ReminderPrefs.KEY_BG_STATUS, "{}") ?: "{}"
            val status = try {
                JSONObject(raw)
            } catch (_: Exception) {
                JSONObject()
            }
            val config = BackgroundChecker.readConfig(context)
            status.put(
                "enabled",
                config.optBoolean("scheduleEnabled", false) || config.optBoolean("powerEnabled", false),
            )
            status.put("backend", "alarm")
            promise.resolve(status.toString())
        } catch (exception: Exception) {
            promise.resolve(JSONObject().put("ok", false).put("error", exception.message ?: "status-failed").toString())
        }
    }

    @ReactMethod
    fun runBackgroundCheckNow(promise: Promise) {
        val context = reactApplicationContext
        Thread {
            try {
                BackgroundChecker.run(context)
            } catch (_: Exception) {
            }
            try {
                promise.resolve(
                    ReminderPrefs.prefs(context)
                        .getString(ReminderPrefs.KEY_BG_STATUS, "{}") ?: "{}",
                )
            } catch (_: Exception) {
                promise.resolve("{}")
            }
        }.start()
    }

    companion object {
        private const val REQUEST_CODE = 0x9142
    }
}
