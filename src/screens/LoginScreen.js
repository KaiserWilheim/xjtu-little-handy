import CookieManager from '../session/cookies';
import { useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  SafeAreaView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { WebView } from 'react-native-webview';

import { useI18n } from '../i18n';
import { useSession } from '../session/SessionContext';
import { colors, radius, spacing } from '../theme';

const LOGIN_URL =
  'https://jwxt.xjtu.edu.cn/jwapp/sys/homeapp/home/index.html#/';
const SSN_URL = 'https://ssn.xjtu.edu.cn/cems/index/mobile/pay';
const HOME_FRAGMENT = '/jwapp/sys/homeapp/home/index.html';
const SSN_FRAGMENT = '/cems/index/mobile/pay';

const COPY = {
  zh: {
    title: '登录西交课表',
    hint: '在下方官方页面完成统一认证；登录成功后会自动读取课表。',
    loading: '正在读取登录态…',
    success: '登录成功，正在同步课表…',
    ssn: '正在打开电费页面，读取你当前选中的寝室…',
    failed: '登录失败',
    retry: '重试',
    secure: '账号密码只提交给学校统一认证，不经过本项目服务器。',
  },
  en: {
    title: 'Sign in to XJTU Little Handy',
    hint: 'Complete the official sign-in below. Your timetable will be imported automatically.',
    loading: 'Reading your session…',
    success: 'Signed in. Syncing timetable…',
    ssn: 'Opening the electricity page to read your selected room…',
    failed: 'Sign-in failed',
    retry: 'Retry',
    secure: 'Credentials go only to the university SSO, never to this project server.',
  },
};

async function collectCookies() {
  const domains = [
    'https://jwxt.xjtu.edu.cn',
    'https://login.xjtu.edu.cn',
    'https://ssn.xjtu.edu.cn',
  ];
  const pairs = new Map();
  for (const domain of domains) {
    try {
      const cookies = await CookieManager.get(domain);
      for (const [name, cookie] of Object.entries(cookies || {})) {
        if (cookie?.value) pairs.set(name, cookie.value);
      }
    } catch {
      // Some WebView versions throw for a domain with no cookies.
    }
  }
  return [...pairs.entries()].map(([name, value]) => `${name}=${value}`).join('; ');
}

export default function LoginScreen() {
  const { locale } = useI18n();
  const { login } = useSession();
  const copy = COPY[locale] || COPY.zh;
  const webRef = useRef(null);
  const capturedRef = useRef(false);
  const [phase, setPhase] = useState('browser');
  const [startUrl, setStartUrl] = useState(LOGIN_URL);
  const [error, setError] = useState('');

  const finishLogin = async () => {
    if (capturedRef.current) return;
    capturedRef.current = true;
    setPhase('capturing');
    setError('');
    try {
      await CookieManager.flush();
      const cookies = await collectCookies();
      if (!cookies) throw new Error(copy.failed);
      setPhase('syncing');
      const result = await login(cookies);
      setPhase('done');
      return result;
    } catch (err) {
      capturedRef.current = false;
      setPhase('browser');
      setError(err.message || copy.failed);
    }
  };

  const onNavigation = (navState) => {
    const url = navState?.url || '';
    if (
      phase === 'browser' &&
      url.includes(HOME_FRAGMENT) &&
      !url.includes('login.xjtu.edu.cn') &&
      !url.includes('/cas/login')
    ) {
      // 只完成 JWXT 登录；SSN 是独立系统，不能把它塞进登录必经路径。
      setTimeout(finishLogin, 600);
    }
  };

  if (phase === 'done') {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.accent} />
        <Text style={styles.centerText}>{copy.success}</Text>
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.header}>
        <View style={styles.brandRow}>
          <View style={styles.brandMark}>
            <Text style={styles.brandText}>西</Text>
          </View>
          <View style={styles.brandCopy}>
            <Text style={styles.title}>{copy.title}</Text>
            <Text style={styles.hint}>{copy.hint}</Text>
          </View>
        </View>
      </View>

      <View style={styles.webWrap}>
        <WebView
          key={startUrl}
          ref={webRef}
          source={{ uri: startUrl }}
          onNavigationStateChange={onNavigation}
          sharedCookiesEnabled
          thirdPartyCookiesEnabled
          domStorageEnabled
          javaScriptEnabled
          startInLoadingState
          setSupportMultipleWindows={false}
          renderLoading={() => (
            <View style={styles.loading}>
              <ActivityIndicator color={colors.accent} />
            </View>
          )}
          style={styles.web}
        />
        {phase !== 'browser' ? (
          <View style={styles.overlay}>
            <ActivityIndicator color={colors.accent} size="large" />
            <Text style={styles.overlayText}>
              {phase === 'syncing'
                ? copy.success
                : phase === 'ssn'
                  ? copy.ssn
                  : copy.loading}
            </Text>
          </View>
        ) : null}
      </View>

      {error ? (
        <View style={styles.errorBar}>
          <Text style={styles.errorText}>{error}</Text>
          <Pressable onPress={() => webRef.current?.reload()} style={styles.retry}>
            <Text style={styles.retryText}>{copy.retry}</Text>
          </Pressable>
        </View>
      ) : null}

      <Text style={styles.secure}>{copy.secure}</Text>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  header: { paddingHorizontal: spacing.xl, paddingTop: 12, paddingBottom: 10 },
  brandRow: { flexDirection: 'row', alignItems: 'center' },
  brandMark: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandText: { color: '#fff', fontSize: 21, fontWeight: '800' },
  brandCopy: { flex: 1, marginLeft: 12 },
  title: { color: colors.ink, fontSize: 21, fontWeight: '800' },
  hint: { color: colors.muted, fontSize: 11.5, lineHeight: 17, marginTop: 3 },
  webWrap: {
    flex: 1,
    marginHorizontal: spacing.xl,
    borderRadius: radius.lg,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  web: { flex: 1, backgroundColor: colors.surface },
  loading: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
  overlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(247,245,241,0.92)',
  },
  overlayText: { color: colors.ink, fontSize: 14, fontWeight: '600', marginTop: 12 },
  errorBar: {
    marginHorizontal: spacing.xl,
    marginTop: 8,
    padding: 12,
    borderRadius: radius.md,
    backgroundColor: '#FDECEC',
    flexDirection: 'row',
    alignItems: 'center',
  },
  errorText: { flex: 1, color: colors.danger, fontSize: 12, lineHeight: 17 },
  retry: { paddingHorizontal: 10, paddingVertical: 4 },
  retryText: { color: colors.danger, fontWeight: '800', fontSize: 12 },
  secure: {
    color: colors.muted,
    fontSize: 10.5,
    textAlign: 'center',
    paddingHorizontal: spacing.xl,
    paddingVertical: 10,
  },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg },
  centerText: { color: colors.ink, marginTop: 12, fontSize: 14 },
});
