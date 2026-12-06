import Constants from 'expo-constants';

export const SEMESTER_START = '2026-09-14';
export const TOTAL_WEEKS = 18;
export const POWER_THRESHOLD_DAYS = 10;
export const DEFAULT_POWER_ALERT_MODE = 'always';
export const POWER_ALERT_MODE_KEY = 'power.alert.mode';
export const DEFAULT_LOCALE = 'zh';
export const LOCALE_STORAGE_KEY = 'app.locale';
export const TIMETABLE_BACKGROUND_KEY = 'timetable.backgroundUri';
// 每个用户可以在“我的 → 常用提醒设置”里改自己的寝室短编号。
// 服务器会通过 SSN 区域树把它解析成 roomId，不能把别人的 roomId 写死。
export const ELECTRICITY_ROOM_NAME =
  process.env.EXPO_PUBLIC_ELECTRICITY_ROOM_NAME || '';
export const ELECTRICITY_ROOM_KEY = 'electricity.roomName';
export const API_BASE_URL =
  process.env.EXPO_PUBLIC_API_BASE_URL || 'https://cpd-ctcp.htxg.top/api';
export const POWER_PORTAL_URL = 'https://ssn.xjtu.edu.cn/cems/index/mobile/pay';
// 从打包时写入的 app.json 读取，避免每次发版忘记改这里。
export const APP_VERSION =
  Constants.expoConfig?.version || Constants.manifest?.version || '0.5.3';

// ---------------------------------------------------------------------------
// 通知 / 提醒
// ---------------------------------------------------------------------------
// 六档提前量，课程和个人日程共用。
export const REMINDER_LEAD_OPTIONS = [5, 10, 15, 20, 25, 30];
export const DEFAULT_COURSE_LEAD = 10;
export const DEFAULT_EVENT_LEAD = 30;
// 本地排程只覆盖未来这么多天；打开 App 时自动续订，避免单双周/停课上出现幽灵提醒。
export const REMINDER_WINDOW_DAYS = 28;
// Android 单应用排程上限是 500，留足余量。
export const REMINDER_MAX_SCHEDULED = 200;
export const POWER_NOTIFY_THRESHOLD_DAYS = 10;
export const NOTIFICATION_CHANNEL_ID = 'class-reminders';
export const BG_TASK_NAME = 'xjtu-notification-check';
// 后台巡检最短间隔（分钟），WorkManager 的下限是 15。
export const BG_TASK_INTERVAL_MINUTES = 30;
export const BG_STATUS_KEY = 'background.status';

export const REMINDER_COURSE_KEY = 'reminder.course.enabled';
export const REMINDER_COURSE_LEAD_KEY = 'reminder.course.lead';
export const REMINDER_SCHEDULE_KEY = 'reminder.schedule.enabled';
export const REMINDER_POWER_KEY = 'reminder.power.enabled';
export const REMINDER_PERMISSION_ASKED_KEY = 'reminder.permission.asked';
export const REMINDER_LAST_SYNC_KEY = 'reminder.lastSyncAt';
export const BG_SCHEDULE_HASH_KEY = 'background.schedule.hash';
export const BG_SCHEDULE_CONFLICTS_KEY = 'background.schedule.conflicts';
export const BG_POWER_DAY_KEY = 'background.power.lastNotifyDay';
export const AUTH_TOKEN_KEY = 'xjtu.auth.token';
