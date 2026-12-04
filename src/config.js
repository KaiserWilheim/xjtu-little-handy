import Constants from 'expo-constants';

export const SEMESTER_START = '2026-09-14';
export const TOTAL_WEEKS = 16;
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
// 从打包时写入的 app.json 读取，避免每次发版忘记改这里。
export const APP_VERSION =
  Constants.expoConfig?.version || Constants.manifest?.version || '0.4.1';
