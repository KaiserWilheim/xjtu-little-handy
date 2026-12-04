import CookieManager from '../session/cookies';
import { Ionicons } from '@expo/vector-icons';
import { useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';

import { useI18n } from '../i18n';
import { useSession } from '../session/SessionContext';
import { colors, radius, spacing } from '../theme';

const SSN_URL = 'https://ssn.xjtu.edu.cn/cems/index/mobile/pay';

// 手机 WebView 里页面已经拿到当前房间和余额，但服务端 /rooms 可能为空。
// 在页面内部包一层 XHR/fetch，捕获它实际请求的 roomId，再随登录一起交给服务端。
const CAPTURE_BRIDGE = `
(function () {
  function post(payload) {
    try { window.ReactNativeWebView.postMessage(JSON.stringify(payload)); } catch (e) {}
  }
  function scan(url) {
    try {
      var s = String(url || '');
      if (s.indexOf('meterAccount/electricity') >= 0 || s.indexOf('roomId=') >= 0) {
        post({ type: 'url', url: s });
      }
    } catch (e) {}
  }
  function scanBody(body) {
    try {
      var s = String(body || '');
      if (s.indexOf('roomId') >= 0) post({ type: 'body', body: s.slice(0, 2000) });
    } catch (e) {}
  }
  try {
    var open = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (method, url) {
      scan(url);
      return open.apply(this, arguments);
    };
    var send = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.send = function (body) {
      scanBody(body);
      return send.apply(this, arguments);
    };
  } catch (e) {}
  try {
    if (window.fetch) {
      var originalFetch = window.fetch;
      window.fetch = function (input, init) {
        scan(typeof input === 'string' ? input : (input && input.url));
        if (init && init.body) scanBody(init.body);
        return originalFetch.apply(this, arguments);
      };
    }
  } catch (e) {}
  function readRoom() {
    var info = { roomId: '', roomName: '' };
    try {
      // 页面的真实数据源：地址列表里当前选中的那一项（id=roomId，文本=roomName），
      // 以及顶部展示的“.changeTo”。直接读 DOM 比从 innerText 里猜稳定得多。
      var active =
        document.querySelector('#addr_list .list.active .address') ||
        document.querySelector('#addr_list .address');
      if (active) {
        info.roomId = active.getAttribute('id') || '';
        info.roomName = String(active.textContent || '').trim();
      }
      if (!info.roomName) {
        var change = document.querySelector('.changeTo');
        if (change) {
          var text = String(change.textContent || '')
            .replace(/\\s+/g, ' ')
            .trim();
          if (text && text.indexOf('请选择') < 0) info.roomName = text;
        }
      }
    } catch (e) {}
    return info;
  }
  window.addEventListener('load', function () {
    setTimeout(function () {
      var store = {};
      try {
        for (var i = 0; i < localStorage.length; i += 1) {
          var key = localStorage.key(i);
          store[key] = localStorage.getItem(key);
        }
      } catch (e) {}
      var session = {};
      try {
        for (var j = 0; j < sessionStorage.length; j += 1) {
          var skey = sessionStorage.key(j);
          session[skey] = sessionStorage.getItem(skey);
        }
      } catch (e) {}
      var text = '';
      try { text = document.body ? document.body.innerText : ''; } catch (e) {}
      var resources = [];
      try {
        resources = performance.getEntriesByType('resource')
          .map(function (entry) { return entry.name; })
          .filter(function (url) { return /meterAccount|roomId|electricity/i.test(url); })
          .slice(-30);
      } catch (e) {}
      post({
        type: 'page',
        url: location.href,
        text: String(text).slice(0, 6000),
        storage: store,
        session: session,
        resources: resources,
        room: readRoom()
      });
    }, 1800);
  });
})();
true;
`;

// Called when the user taps “完成” so we do not depend on the page's load
// timing or on the SPA having finished rendering when the user is ready.
const CAPTURE_NOW = `
(function () {
  function post(payload) {
    try { window.ReactNativeWebView.postMessage(JSON.stringify(payload)); } catch (e) {}
  }
  function readRoom() {
    var info = { roomId: '', roomName: '' };
    try {
      var active =
        document.querySelector('#addr_list .list.active .address') ||
        document.querySelector('#addr_list .address');
      if (active) {
        info.roomId = active.getAttribute('id') || '';
        info.roomName = String(active.textContent || '').trim();
      }
      if (!info.roomName) {
        var change = document.querySelector('.changeTo');
        if (change) {
          var text = String(change.textContent || '')
            .replace(/\\s+/g, ' ')
            .trim();
          if (text && text.indexOf('请选择') < 0) info.roomName = text;
        }
      }
    } catch (e) {}
    return info;
  }
  var store = {};
  try {
    for (var i = 0; i < localStorage.length; i += 1) {
      var key = localStorage.key(i);
      store[key] = localStorage.getItem(key);
    }
  } catch (e) {}
  var session = {};
  try {
    for (var j = 0; j < sessionStorage.length; j += 1) {
      var skey = sessionStorage.key(j);
      session[skey] = sessionStorage.getItem(skey);
    }
  } catch (e) {}
  var text = '';
  try { text = document.body ? document.body.innerText : ''; } catch (e) {}
  var resources = [];
  try {
    resources = performance.getEntriesByType('resource')
      .map(function (entry) { return entry.name; })
      .filter(function (url) { return /meterAccount|roomId|electricity/i.test(url); })
      .slice(-30);
  } catch (e) {}
  post({
    type: 'page',
    url: location.href,
    text: String(text).slice(0, 6000),
    storage: store,
    session: session,
    resources: resources,
    room: readRoom()
  });
})();
true;
`;

function roomIdFromUrl(url) {
  const match = String(url || '').match(/[?&]roomId=([^&]+)/i);
  return match ? decodeURIComponent(match[1]) : '';
}

function roomIdFromText(text) {
  const value = String(text || '');
  let at = -1;
  for (const key of ['"roomId"', "'roomId'", 'roomId', 'roomid']) {
    at = value.indexOf(key);
    if (at >= 0) break;
  }
  if (at < 0) return '';
  const tail = value.slice(at + 6);
  const digits = tail.match(/[0-9]{2,}/);
  return digits ? digits[0] : '';
}

function roomNameFromText(text) {
  const value = String(text || '');
  // B06010402-2 / B06-010402-2 / B06 010402 2
  const short = value.match(/[A-Z][0-9][0-9][- ]?[0-9][0-9][0-9][0-9][0-9][0-9][- ]?[0-9]/);
  if (short) return short[0].replace(/\s+/g, '');
  const lines = value.split('\n').map((line) => line.replace(/\r/g, '').trim());
  const line = lines.find((item) => item.includes('寝室') || item.includes('共享厅'));
  return line || '';
}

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
      // ignore domains without cookies
    }
  }
  return [...pairs.entries()].map(([name, value]) => `${name}=${value}`).join('; ');
}

/**
 * Optional, non-blocking SSN entry. It deliberately never runs as part of
 * JWXT login: the user opens it only when they want to refresh the room.
 */
export default function SsnLoginScreen({ onClose, onDone }) {
  const { t } = useI18n();
  const { login } = useSession();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const capturedRef = useRef(false);
  const webRef = useRef(null);
  const roomIdRef = useRef('');
  const roomNameRef = useRef('');

  const captureRoom = (url, text = '', storage = {}, session = {}, resources = [], room = {}) => {
    // 优先采用页面 DOM 里“当前选中”的房间，其次才从 URL/文本里猜。
    const domRoomId = String(room?.roomId || '').trim();
    const domRoomName = String(room?.roomName || '').trim();
    if (domRoomId) roomIdRef.current = domRoomId;
    if (domRoomName && !domRoomName.includes('请选择')) {
      roomNameRef.current = domRoomName;
    }
    const fromUrl = roomIdFromUrl(url);
    if (fromUrl && !roomIdRef.current) roomIdRef.current = fromUrl;
    const fromPage =
      roomIdFromText(text) ||
      roomIdFromText(JSON.stringify(storage)) ||
      roomIdFromText(JSON.stringify(session));
    if (fromPage && !roomIdRef.current) roomIdRef.current = fromPage;
    for (const resource of Array.isArray(resources) ? resources : []) {
      const fromResource = roomIdFromUrl(resource);
      if (fromResource && !roomIdRef.current) roomIdRef.current = fromResource;
    }
    if (!roomNameRef.current) {
      const name = roomNameFromText(text);
      if (name) roomNameRef.current = name;
    }
  };

  const activeCapture = () => {
    try {
      webRef.current?.injectJavaScript(CAPTURE_NOW);
    } catch {
      // Best-effort: login proceeds with whatever was captured earlier.
    }
  };

  const handleMessage = (event) => {
    try {
      const data = JSON.parse(event.nativeEvent.data);
      if (data?.type === 'url') captureRoom(data.url);
      if (data?.type === 'body') captureRoom('', data.body);
      if (data?.type === 'page') {
        captureRoom(data.url, data.text, data.storage, data.session, data.resources, data.room);
      }
    } catch {
      // The bridge is best-effort; never block login on a malformed message.
    }
  };

  const finish = async () => {
    if (capturedRef.current) return;
    capturedRef.current = true;
    setSaving(true);
    setError('');
    activeCapture();
    await new Promise((resolve) => setTimeout(resolve, 450));
    try {
      await CookieManager.flush();
      const cookies = await collectCookies();
      if (!cookies) throw new Error(t('profile.ssnFailed'));
      // Reusing the normal login keeps JWXT + SSN cookies in one encrypted
      // session; it does not navigate the WebView anywhere else. The roomId
      // comes from the SSN page itself, never from a text field.
      await login(cookies, {
        roomId: roomIdRef.current,
        roomName: roomNameRef.current,
      });
      onDone?.();
    } catch (err) {
      capturedRef.current = false;
      setError(err.message || t('profile.ssnFailed'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <Pressable onPress={onClose} hitSlop={10} style={styles.iconButton}>
          <Ionicons name="close" size={24} color={colors.ink} />
        </Pressable>
        <View style={styles.headerCopy}>
          <Text style={styles.title}>{t('profile.ssnTitle')}</Text>
          <Text style={styles.hint}>{t('profile.ssnHint')}</Text>
        </View>
        <Pressable
          onPress={finish}
          disabled={saving}
          style={({ pressed }) => [styles.done, pressed && styles.pressed]}
        >
          {saving ? (
            <ActivityIndicator color="#fff" size="small" />
          ) : (
            <Text style={styles.doneText}>{t('profile.ssnDone')}</Text>
          )}
        </Pressable>
      </View>

      <View style={styles.webWrap}>
        <WebView
          ref={webRef}
          source={{ uri: SSN_URL }}
          onLoadEnd={() => setTimeout(activeCapture, 500)}
          sharedCookiesEnabled
          thirdPartyCookiesEnabled
          domStorageEnabled
          javaScriptEnabled
          startInLoadingState
          setSupportMultipleWindows={false}
          injectedJavaScriptBeforeContentLoaded={CAPTURE_BRIDGE}
          onMessage={handleMessage}
          onNavigationStateChange={(state) => captureRoom(state?.url)}
          renderLoading={() => (
            <View style={styles.loading}>
              <ActivityIndicator color={colors.accent} size="large" />
            </View>
          )}
          style={styles.web}
        />
      </View>

      {error ? (
        <View style={styles.errorBar}>
          <Text style={styles.errorText}>{error}</Text>
          <Pressable onPress={finish} style={styles.retry}>
            <Text style={styles.retryText}>{t('common.retry')}</Text>
          </Pressable>
        </View>
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  header: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: 8,
  },
  iconButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerCopy: { flex: 1, marginHorizontal: 8 },
  title: { color: colors.ink, fontSize: 18, fontWeight: '800' },
  hint: { color: colors.muted, fontSize: 11, lineHeight: 15, marginTop: 2 },
  done: {
    minWidth: 64,
    height: 36,
    borderRadius: 18,
    paddingHorizontal: 14,
    backgroundColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  doneText: { color: '#fff', fontSize: 13, fontWeight: '800' },
  pressed: { opacity: 0.65 },
  webWrap: {
    flex: 1,
    marginHorizontal: spacing.lg,
    marginBottom: 10,
    borderRadius: radius.lg,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  web: { flex: 1, backgroundColor: colors.surface },
  loading: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
  errorBar: {
    marginHorizontal: spacing.lg,
    marginBottom: 10,
    padding: 10,
    borderRadius: radius.md,
    backgroundColor: '#FDECEC',
    flexDirection: 'row',
    alignItems: 'center',
  },
  errorText: { flex: 1, color: colors.danger, fontSize: 12 },
  retry: { paddingHorizontal: 10, paddingVertical: 4 },
  retryText: { color: colors.danger, fontSize: 12, fontWeight: '800' },
});
