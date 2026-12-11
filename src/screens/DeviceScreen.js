import { Ionicons } from '@expo/vector-icons';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useI18n } from '../i18n';
import {
  listDevices,
  listPendingDevices,
  pairDevice,
  sendDeviceCommand,
  unpairDevice,
} from '../services/device';
import { useSession } from '../session/SessionContext';
import { colors, radius, spacing } from '../theme';

const SCREEN_LABELS = {
  next: 'device.screenNext',
  soon: 'device.screenSoon',
  idle: 'device.screenIdle',
  conflict: 'device.screenConflict',
  offline: 'device.screenOffline',
  login: 'device.screenLogin',
  pairing: 'device.screenPairing',
  lowpower: 'device.screenLowpower',
};

const TEST_ACTIONS = [
  { action: 'test_buzz', icon: 'flash-outline', label: 'device.testBuzz' },
  { action: 'test_reminder', icon: 'alarm-outline', label: 'device.testReminder' },
  { action: 'show_screen', icon: 'albums-outline', label: 'device.testScreen', params: { screen: 'lowpower' } },
  { action: 'refresh_schedule', icon: 'refresh-outline', label: 'device.refreshSchedule' },
];

function describeLastEvent(event, t) {
  if (!event) return '';
  const type = event.type;
  if (type === 'acked') return t('device.eventAcked');
  if (type === 'skipped') return t('device.eventSkipped');
  if (type === 'muted') return t('device.eventMuted');
  if (type === 'fired') return t('device.eventFired');
  return type;
}

export default function DeviceScreen({ onBack }) {
  const { t } = useI18n();
  const { token } = useSession();
  const [devices, setDevices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [mode, setMode] = useState('list'); // list | pending | code
  const [pending, setPending] = useState([]);
  const [pendingLoading, setPendingLoading] = useState(false);
  const [selected, setSelected] = useState(null);
  const [pairCode, setPairCode] = useState('');
  const [pairing, setPairing] = useState(false);
  const alive = useRef(true);

  const refresh = useCallback(async () => {
    if (!token) return;
    try {
      const list = await listDevices(token);
      if (!alive.current) return;
      setDevices(list);
      setError('');
    } catch (err) {
      if (!alive.current) return;
      setError(err?.message || String(err));
    } finally {
      if (alive.current) setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    alive.current = true;
    refresh();
    const timer = setInterval(refresh, 2000);
    return () => {
      alive.current = false;
      clearInterval(timer);
    };
  }, [refresh]);

  const openPending = useCallback(async () => {
    if (!token) return;
    setMode('pending');
    setPendingLoading(true);
    try {
      const list = await listPendingDevices(token);
      if (alive.current) setPending(list);
    } catch (err) {
      if (alive.current) setError(err?.message || String(err));
    } finally {
      if (alive.current) setPendingLoading(false);
    }
  }, [token]);

  const submitPair = useCallback(async () => {
    if (!token || !selected) return;
    if (!/^[0-9]{6}$/.test(pairCode)) {
      setError(t('device.pairCodeInvalid'));
      return;
    }
    setPairing(true);
    try {
      const device = await pairDevice(token, {
        deviceNo: selected.deviceNo,
        pairCode,
        name: selected.name,
      });
      setPairCode('');
      setSelected(null);
      setMode('list');
      await refresh();
      if (device) Alert.alert(t('device.pairSuccess', { name: device.name }));
    } catch (err) {
      setError(t('device.pairFailed', { message: err?.message || String(err) }));
    } finally {
      if (alive.current) setPairing(false);
    }
  }, [pairCode, refresh, selected, t, token]);

  const runAction = useCallback(
    async (deviceId, action, params) => {
      if (!token) return;
      try {
        await sendDeviceCommand(token, deviceId, action, params || {});
      } catch (err) {
        Alert.alert(t('device.commandFailed', { message: err?.message || String(err) }));
      }
    },
    [t, token],
  );

  const confirmUnpair = useCallback(
    (device) => {
      Alert.alert(t('device.unpairTitle'), t('device.unpairBody'), [
        { text: t('profile.cancel'), style: 'cancel' },
        {
          text: t('device.unpair'),
          style: 'destructive',
          onPress: async () => {
            try {
              await unpairDevice(token, device.deviceId);
              await refresh();
            } catch (err) {
              Alert.alert(t('device.commandFailed', { message: err?.message || String(err) }));
            }
          },
        },
      ]);
    },
    [refresh, t, token],
  );

  const renderHeader = () => (
    <View style={styles.header}>
      <Pressable
        onPress={mode === 'list' ? onBack : () => setMode('list')}
        style={styles.backButton}
        accessibilityRole="button"
      >
        <Ionicons name="chevron-back" size={22} color={colors.ink} />
      </Pressable>
      <Text style={styles.headerTitle}>
        {mode === 'list' ? t('device.title') : t('device.add')}
      </Text>
      <View style={styles.backButton} />
    </View>
  );

  const renderPending = () => (
    <View style={styles.section}>
      <Text style={styles.hint}>{t('device.pendingHint')}</Text>
      {pendingLoading ? <ActivityIndicator color={colors.accent} /> : null}
      {!pendingLoading && pending.length === 0 ? (
        <Text style={styles.empty}>{t('device.pendingEmpty')}</Text>
      ) : null}
      {pending.map((item) => (
        <Pressable
          key={item.deviceNo}
          style={styles.pendingRow}
          onPress={() => {
            setSelected(item);
            setMode('code');
          }}
        >
          <View style={styles.pendingIcon}>
            <Ionicons name="hardware-chip-outline" size={18} color={colors.ink} />
          </View>
          <View style={styles.pendingBody}>
            <Text style={styles.pendingName}>{item.name || t('device.title')}</Text>
            <Text style={styles.pendingMeta}>
              {t('device.deviceNo')} {item.deviceNo}
              {item.model ? ' · ' + item.model : ''}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={17} color={colors.faint} />
        </Pressable>
      ))}
    </View>
  );

  const renderCodeInput = () => (
    <View style={styles.section}>
      <Text style={styles.hint}>{t('device.pairCodeHint')}</Text>
      <Text style={styles.selectedLabel}>
        {t('device.deviceNo')} {selected?.deviceNo}
      </Text>
      <TextInput
        style={styles.codeInput}
        value={pairCode}
        onChangeText={(text) => setPairCode(text.replace(/[^0-9]/g, '').slice(0, 6))}
        keyboardType="number-pad"
        placeholder="000000"
        placeholderTextColor={colors.faint}
        maxLength={6}
        autoFocus
      />
      <Pressable
        style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
        onPress={submitPair}
        disabled={pairing}
      >
        <Text style={styles.primaryText}>{pairing ? t('device.pairing') : t('device.pairConfirm')}</Text>
      </Pressable>
    </View>
  );

  const renderDevice = (device) => (
    <View key={device.deviceId} style={styles.card}>
      <View style={styles.cardHeader}>
        <View style={[styles.dot, device.online ? styles.dotOnline : styles.dotOffline]} />
        <Text style={styles.cardTitle}>{device.name}</Text>
        <Text style={styles.cardStatus}>
          {device.online ? t('device.online') : t('device.offline')}
        </Text>
      </View>
      <Text style={styles.cardMeta}>
        {t('device.screen')}：{t(SCREEN_LABELS[device.lastScreen] || 'device.screenUnknown')}
      </Text>
      {device.lastEvent ? (
        <Text style={styles.cardMeta}>
          {t('device.lastEvent')}：{describeLastEvent(device.lastEvent, t)}
        </Text>
      ) : null}
      <View style={styles.actionGrid}>
        {TEST_ACTIONS.map((item) => (
          <Pressable
            key={item.action}
            style={({ pressed }) => [styles.actionButton, pressed && styles.pressed]}
            onPress={() => runAction(device.deviceId, item.action, item.params)}
          >
            <Ionicons name={item.icon} size={16} color={colors.accent} />
            <Text style={styles.actionText}>{t(item.label)}</Text>
          </Pressable>
        ))}
      </View>
      <Pressable style={styles.unpairButton} onPress={() => confirmUnpair(device)}>
        <Text style={styles.unpairText}>{t('device.unpair')}</Text>
      </Pressable>
    </View>
  );

  return (
    <SafeAreaView style={styles.root}>
      {renderHeader()}
      <ScrollView contentContainerStyle={styles.content}>
        {mode === 'pending' ? renderPending() : null}
        {mode === 'code' ? renderCodeInput() : null}
        {mode === 'list' ? (
          <>
            {loading ? <ActivityIndicator color={colors.accent} /> : null}
            {!loading && devices.length === 0 ? (
              <View style={styles.section}>
                <Text style={styles.empty}>{t('device.none')}</Text>
                <Text style={styles.hint}>{t('device.emptyHint')}</Text>
              </View>
            ) : null}
            {devices.map(renderDevice)}
            <Pressable
              style={({ pressed }) => [styles.addButton, pressed && styles.pressed]}
              onPress={openPending}
            >
              <Ionicons name="add" size={18} color={colors.accent} />
              <Text style={styles.addText}>{t('device.add')}</Text>
            </Pressable>
          </>
        ) : null}
        {error ? <Text style={styles.error}>{error}</Text> : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  backButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 17, fontWeight: '700', color: colors.ink },
  content: { padding: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.md },
  section: { gap: spacing.sm },
  hint: { fontSize: 13, color: colors.muted, lineHeight: 19 },
  empty: { fontSize: 15, color: colors.ink, fontWeight: '600' },
  pendingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.line,
  },
  pendingIcon: {
    width: 34,
    height: 34,
    borderRadius: radius.sm,
    backgroundColor: colors.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pendingBody: { flex: 1, gap: 2 },
  pendingName: { fontSize: 15, fontWeight: '600', color: colors.ink },
  pendingMeta: { fontSize: 12, color: colors.muted },
  selectedLabel: { fontSize: 14, color: colors.ink, fontWeight: '600' },
  codeInput: {
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    fontSize: 26,
    letterSpacing: 10,
    textAlign: 'center',
    color: colors.ink,
    backgroundColor: colors.surface,
  },
  primaryButton: {
    backgroundColor: colors.accent,
    borderRadius: radius.pill,
    paddingVertical: spacing.md,
    alignItems: 'center',
  },
  primaryText: { color: colors.white, fontSize: 15, fontWeight: '700' },
  pressed: { opacity: 0.75 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.sm,
    borderWidth: 1,
    borderColor: colors.line,
  },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  dot: { width: 9, height: 9, borderRadius: 5 },
  dotOnline: { backgroundColor: colors.success },
  dotOffline: { backgroundColor: colors.faint },
  cardTitle: { flex: 1, fontSize: 16, fontWeight: '700', color: colors.ink },
  cardStatus: { fontSize: 12, color: colors.muted },
  cardMeta: { fontSize: 13, color: colors.muted },
  actionGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.xs },
  actionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.pill,
    backgroundColor: colors.accentSoft,
  },
  actionText: { fontSize: 13, color: colors.accent, fontWeight: '600' },
  unpairButton: { alignSelf: 'flex-start', marginTop: spacing.xs },
  unpairText: { fontSize: 13, color: colors.danger },
  addButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: spacing.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.accent,
  },
  addText: { fontSize: 15, color: colors.accent, fontWeight: '600' },
  error: { fontSize: 13, color: colors.danger },
});
