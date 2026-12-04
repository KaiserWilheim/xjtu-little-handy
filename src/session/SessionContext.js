import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

import CookieManager from './cookies';
import {
  CLASS_SCHEDULE,
  DEMO_PROFILE,
  MOD_SCHEDULE,
  USER_SCHEDULE,
  clearScheduleBundle,
  getRuntimeClassSchedule,
  getRuntimeModSchedule,
  getRuntimeUserSchedule,
  resolveScheduleConflict,
  setScheduleBundle,
} from '../data/schedule';
import {
  checkSession,
  fetchScheduleBundle,
  loginWithCookies,
  logoutSession,
  refreshScheduleBundle,
  syncSchedule,
} from '../services/api';

const TOKEN_KEY = 'xjtu.auth.token';
const PROFILE_KEY = 'xjtu.auth.profile';

const SessionContext = createContext(null);

async function readStoredSession() {
  const [token, profileRaw] = await Promise.all([
    AsyncStorage.getItem(TOKEN_KEY),
    AsyncStorage.getItem(PROFILE_KEY),
  ]);
  let profile = null;
  if (profileRaw) {
    try {
      profile = JSON.parse(profileRaw);
    } catch {
      profile = null;
    }
  }
  return { token, profile };
}

export function SessionProvider({ children }) {
  const [token, setToken] = useState(null);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const stored = await readStoredSession();
        if (!alive) return;
        if (!stored.token) {
          setLoading(false);
          return;
        }
        try {
          const session = await checkSession(stored.token);
          if (!alive) return;
          setToken(stored.token);
          setProfile(session.profile || stored.profile);
          if (Array.isArray(session.bundle?.classSchedule)) {
            setScheduleBundle(session.bundle);
          }
        } catch (error) {
          // 只有服务器明确说 token 无效时才清除登录态；
          // 断网/服务器暂时不可达时保留本地 token 和课表，保证离线可用。
          if (error?.status === 401) {
            await AsyncStorage.multiRemove([TOKEN_KEY, PROFILE_KEY]);
            if (!alive) return;
            setToken(null);
            setProfile(null);
          } else if (alive) {
            setToken(stored.token);
            setProfile(stored.profile);
          }
        }
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const login = useCallback(async (cookies, room = {}) => {
    const result = await loginWithCookies(cookies, room);
    if (!result?.token || !result?.profile) {
      throw new Error('登录响应缺少 token');
    }
    await AsyncStorage.multiSet([
      [TOKEN_KEY, result.token],
      [PROFILE_KEY, JSON.stringify(result.profile)],
    ]);
    if (Array.isArray(result.bundle?.classSchedule)) {
      setScheduleBundle(result.bundle);
    }
    setToken(result.token);
    setProfile(result.profile);
    return result;
  }, []);

  // Web preview only: native builds always go through the WebView login.
  const previewLogin = useCallback(async () => {
    setScheduleBundle({
      classSchedule: CLASS_SCHEDULE,
      modSchedule: MOD_SCHEDULE,
      userSchedule: USER_SCHEDULE,
      conflicts: [],
    });
    setProfile(DEMO_PROFILE);
    setToken('web-preview');
  }, []);

  const syncNow = useCallback(async () => {
    if (!token || syncing) return null;
    setSyncing(true);
    try {
      await syncSchedule(token, {
        classSchedule: getRuntimeClassSchedule(),
        modSchedule: getRuntimeModSchedule(),
        userSchedule: getRuntimeUserSchedule(),
      });
      const bundle = await fetchScheduleBundle(token);
      setScheduleBundle(bundle);
      return bundle;
    } finally {
      setSyncing(false);
    }
  }, [syncing, token]);

  const resolveConflict = useCallback(
    async (conflictId, useOfficial) => {
      const next = resolveScheduleConflict(conflictId, useOfficial);
      if (next && token) {
        await syncNow();
      }
      return next;
    },
    [syncNow, token],
  );

  const logout = useCallback(async () => {
    // 先把本地的修改/个人日程推上去，再清空当前设备。
    try {
      if (token) {
        await syncSchedule(token, {
          classSchedule: getRuntimeClassSchedule(),
          modSchedule: getRuntimeModSchedule(),
          userSchedule: getRuntimeUserSchedule(),
        });
        await logoutSession(token);
      }
    } catch {
      // 即使服务器暂时不可达，也必须允许本机退出。
    } finally {
      await AsyncStorage.multiRemove([TOKEN_KEY, PROFILE_KEY]);
      try {
        await CookieManager.clearAll();
      } catch {
        // WebView cookie 清理失败不阻塞退出。
      }
      clearScheduleBundle();
      setToken(null);
      setProfile(null);
    }
  }, [token]);

  const refreshSchedule = useCallback(async () => {
    if (!token) return null;
    try {
      const bundle = await refreshScheduleBundle(token);
      setScheduleBundle(bundle);
      return bundle;
    } catch (error) {
      if (error?.status === 401) {
        await logout();
      }
      throw error;
    }
  }, [logout, token]);

  const value = useMemo(
    () => ({
      loading,
      token,
      profile,
      syncing,
      login,
      logout,
      syncNow,
      refreshSchedule,
      resolveConflict,
      previewLogin,
    }),
    [
      loading,
      token,
      profile,
      syncing,
      login,
      logout,
      syncNow,
      refreshSchedule,
      resolveConflict,
      previewLogin,
    ],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession() {
  const context = useContext(SessionContext);
  if (!context) throw new Error('useSession must be used inside SessionProvider');
  return context;
}
