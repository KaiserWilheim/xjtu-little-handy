import { DefaultTheme, NavigationContainer } from '@react-navigation/native';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef } from 'react';
import { ActivityIndicator, AppState, StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import ConflictModal from './src/components/ConflictModal';
import ErrorBoundary from './src/components/ErrorBoundary';
import { subscribeSchedule } from './src/data/schedule';
import { I18nProvider } from './src/i18n';
import RootTabs from './src/navigation/RootTabs';
import LoginScreen from './src/screens/LoginScreen';
import { SessionProvider, useSession } from './src/session/SessionContext';
import {
  configureNativeBackground,
  rememberScheduleBaseline,
} from './src/services/background';
import {
  getReminderSettings,
  loadReminderPreferences,
  setCourseReminderEnabled,
  useReminderSettings,
} from './src/services/preferences';
import {
  getPermissionStatus,
  installNotificationHandler,
  requestPermission,
  syncAllReminders,
} from './src/services/reminders';
import { colors } from './src/theme';

const FOREGROUND_RESYNC_MS = 6 * 60 * 60 * 1000;

function AppRoot() {
  const { loading, token } = useSession();
  const reminderSettings = useReminderSettings();
  const settingsRef = useRef(reminderSettings);
  const tokenRef = useRef(token);
  const syncRef = useRef(null);
  const lastSyncRef = useRef(0);

  settingsRef.current = reminderSettings;
  tokenRef.current = token;

  // 同步闭包只做一件事：排程 + 后台任务开关 + 写基线；任何失败都不影响主流程。
  useEffect(() => {
    syncRef.current = async () => {
      try {
        const current = settingsRef.current || getReminderSettings();
        const permission = await getPermissionStatus();
        if (permission === 'unsupported') return;
        await syncAllReminders(current);
        await configureNativeBackground(tokenRef.current, current);
        await rememberScheduleBaseline();
        lastSyncRef.current = Date.now();
      } catch (error) {
        console.warn('[app] 提醒同步失败', error);
      }
    };
    return () => {
      syncRef.current = null;
    };
  }, []);

  // 登录后：装处理器 → 加载偏好 → 首次询问权限 → 全量排程。
  useEffect(() => {
    if (!token) return undefined;
    let alive = true;
    (async () => {
      try {
        installNotificationHandler();
        await loadReminderPreferences();
        if (!alive) return;
        const permission = await getPermissionStatus();
        if (permission === 'undetermined') {
          const granted = await requestPermission();
          if (!granted && alive) await setCourseReminderEnabled(false);
        }
        await syncRef.current?.();
      } catch (error) {
        console.warn('[app] 初始化提醒失败', error);
      }
    })();
    return () => {
      alive = false;
    };
  }, [token]);

  // 课表变化（同步/冲突处理）后防抖重排。
  useEffect(() => {
    if (!token) return undefined;
    let timer = null;
    const unsubscribe = subscribeSchedule(() => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        syncRef.current?.();
      }, 1200);
    });
    return () => {
      clearTimeout(timer);
      unsubscribe();
    };
  }, [token]);

  // 用户在提醒设置页改了任意一项，立刻生效。
  useEffect(() => {
    if (!token) return;
    syncRef.current?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    token,
    reminderSettings.courseEnabled,
    reminderSettings.courseLead,
    reminderSettings.scheduleAlerts,
    reminderSettings.powerAlerts,
  ]);

  // 回前台超过 6 小时重新排程（防止长期后台后系统清理掉 AlarmManager 任务）。
  useEffect(() => {
    if (!token) return undefined;
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      if (Date.now() - lastSyncRef.current < FOREGROUND_RESYNC_MS) return;
      syncRef.current?.();
    });
    return () => subscription.remove();
  }, [token]);

  if (loading) {
    return (
      <View style={styles.splash}>
        <ActivityIndicator color={colors.accent} size="large" />
      </View>
    );
  }

  if (!token) return <LoginScreen />;

  return (
    <NavigationContainer theme={navigationTheme}>
      <StatusBar style="dark" />
      <RootTabs />
      <ConflictModal />
    </NavigationContainer>
  );
}

const navigationTheme = {
  ...DefaultTheme,
  colors: {
    ...DefaultTheme.colors,
    primary: colors.accent,
    background: colors.bg,
    card: colors.surface,
    text: colors.ink,
    border: colors.line,
    notification: colors.allDay,
  },
};

export default function App() {
  return (
    <SafeAreaProvider>
      <I18nProvider>
        <SessionProvider>
          <ErrorBoundary>
            <AppRoot />
          </ErrorBoundary>
        </SessionProvider>
      </I18nProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  splash: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.bg,
  },
});
