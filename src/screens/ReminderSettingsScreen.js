import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import {
  Alert,
  AppState,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import LeadPickerModal from '../components/LeadPickerModal';
import OptionRow from '../components/OptionRow';
import ReminderListModal from '../components/ReminderListModal';
import SettingsRow from '../components/SettingsRow';
import { useI18n } from '../i18n';
import { fetchPowerStatus } from '../services/api';
import {
  POWER_MODE_ALWAYS,
  POWER_MODE_LOW,
  setCourseReminderEnabled,
  setCourseReminderLead,
  setPowerAlertMode,
  setPowerAlertsEnabled,
  setScheduleAlertsEnabled,
  usePowerAlertMode,
  useReminderSettings,
} from '../services/preferences';
import {
  getAvailability,
  getBackgroundStatus,
  getPermissionStatus,
  getScheduledList,
  getScheduledSummary,
  requestPermission,
  runBackgroundCheck,
  scheduleTestAlarm,
  scheduleTestNotification,
} from '../services/reminders';
import { useSession } from '../session/SessionContext';
import { colors, radius, spacing } from '../theme';
import SsnLoginScreen from './SsnLoginScreen';

function formatClock(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
}

function describeCheckResult(result, t) {
  if (!result?.ok) return t('reminder.checkNowFailed');
  const parts = [
    result.scheduleChecked ? t('reminder.checkNowSchedule') : t('reminder.checkNowScheduleSkipped'),
    result.powerChecked ? t('reminder.checkNowPower') : t('reminder.checkNowPowerSkipped'),
  ];
  if (result.notified) parts.push(t('reminder.checkNowChanged'));
  return parts.join(' · ');
}

function InfoRow({ icon, label, value, subtitle, onPress }) {
  const content = (
    <>
      <View style={styles.infoIcon}>
        <Ionicons name={icon} size={18} color={colors.ink} />
      </View>
      <View style={styles.infoCopy}>
        <Text style={styles.infoLabel}>{label}</Text>
        {subtitle ? <Text style={styles.infoSubtitle}>{subtitle}</Text> : null}
      </View>
      {value ? <Text style={styles.infoValue}>{value}</Text> : null}
      {onPress ? <Ionicons name="chevron-forward" size={16} color={colors.muted} /> : null}
    </>
  );
  if (onPress) {
    return (
      <Pressable
        onPress={onPress}
        style={({ pressed }) => [styles.infoRow, pressed && styles.pressed]}
        accessibilityRole="button"
      >
        {content}
      </Pressable>
    );
  }
  return <View style={styles.infoRow}>{content}</View>;
}

function ToggleRow({ icon, label, subtitle, value, onValueChange, disabled }) {
  return (
    <View style={styles.toggleRow}>
      <View style={styles.infoIcon}>
        <Ionicons name={icon} size={18} color={colors.ink} />
      </View>
      <View style={styles.infoCopy}>
        <Text style={styles.infoLabel}>{label}</Text>
        {subtitle ? <Text style={styles.infoSubtitle}>{subtitle}</Text> : null}
      </View>
      <Switch
        value={value}
        onValueChange={onValueChange}
        disabled={disabled}
        trackColor={{ false: colors.line, true: colors.accent }}
        thumbColor={colors.white}
      />
    </View>
  );
}

export default function ReminderSettingsScreen({ onBack }) {
  const { t } = useI18n();
  const { token } = useSession();
  const powerMode = usePowerAlertMode();
  const reminderSettings = useReminderSettings();
  const [roomName, setRoomName] = useState('');
  const [roomShort, setRoomShort] = useState('');
  const [roomError, setRoomError] = useState('');
  const [roomLoading, setRoomLoading] = useState(true);
  const [ssnOpen, setSsnOpen] = useState(false);
  const [permission, setPermission] = useState('undetermined');
  const [leadOpen, setLeadOpen] = useState(false);
  const [availability, setAvailability] = useState('unknown');
  const [summary, setSummary] = useState({ count: 0, nextAt: null, nextTitle: '' });
  const [background, setBackground] = useState(null);
  const [testing, setTesting] = useState(false);
  const [alarmTesting, setAlarmTesting] = useState(false);
  const [checking, setChecking] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const [scheduledList, setScheduledList] = useState([]);

  const refreshPermission = () => {
    getPermissionStatus()
      .then((status) => setPermission(status))
      .catch(() => setPermission('denied'));
  };

  const refreshAvailability = () => {
    getAvailability()
      .then((value) => setAvailability(value))
      .catch(() => setAvailability('unavailable'));
  };

  const refreshSummary = () => {
    getScheduledSummary()
      .then((value) => setSummary(value || { count: 0, nextAt: null, nextTitle: '' }))
      .catch(() => setSummary({ count: 0, nextAt: null, nextTitle: '' }));
  };

  const refreshBackground = () => {
    getBackgroundStatus()
      .then((value) => setBackground(value))
      .catch(() => setBackground(null));
  };

  const refreshAll = () => {
    refreshPermission();
    refreshAvailability();
    refreshSummary();
    refreshBackground();
  };

  const loadRoom = () => {
    setRoomLoading(true);
    fetchPowerStatus(token)
      .then((power) => {
        setRoomName(power?.roomName || '');
        setRoomShort(power?.roomShort || '');
        setRoomError(power?.offline ? power?.errorCode || 'NETWORK' : '');
      })
      .catch(() => setRoomError('NETWORK'))
      .finally(() => setRoomLoading(false));
  };

  useEffect(() => {
    let alive = true;
    fetchPowerStatus(token)
      .then((power) => {
        if (!alive) return;
        setRoomName(power?.roomName || '');
        setRoomShort(power?.roomShort || '');
        setRoomError(power?.offline ? power?.errorCode || 'NETWORK' : '');
      })
      .catch(() => {
        if (alive) setRoomError('NETWORK');
      })
      .finally(() => {
        if (alive) setRoomLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [token]);

  useEffect(() => {
    refreshAll();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') refreshAll();
    });
    return () => subscription.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const closeSsn = () => {
    setSsnOpen(false);
    loadRoom();
  };

  const choosePowerMode = async (nextMode) => {
    await setPowerAlertMode(nextMode);
  };

  const showPermissionHelp = () => {
    Alert.alert(t('reminder.permissionAlertTitle'), t('reminder.permissionAlertBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('reminder.openSettings'),
        onPress: () => Linking.openSettings().catch(() => {}),
      },
    ]);
  };

  const askPermission = async () => {
    const granted = await requestPermission();
    refreshPermission();
    if (!granted) showPermissionHelp();
    return granted;
  };

  const handlePermissionPress = async () => {
    if (permission === 'granted') {
      Linking.openSettings().catch(() => {});
      return;
    }
    await askPermission();
  };

  const toggleCourseReminder = async (next) => {
    if (next) {
      const granted = permission === 'granted' ? true : await askPermission();
      if (!granted) return;
    }
    await setCourseReminderEnabled(next);
  };

  const handleTestNotify = async () => {
    setTesting(true);
    try {
      const result = await scheduleTestNotification();
      Alert.alert(
        t('reminder.testNotify'),
        result?.ok ? t('reminder.testNotifyDone') : t('reminder.testNotifyFail'),
      );
      refreshSummary();
    } catch {
      Alert.alert(t('reminder.testNotify'), t('reminder.testNotifyFail'));
    } finally {
      setTesting(false);
    }
  };

  const handleTestAlarm = async () => {
    setAlarmTesting(true);
    try {
      const result = await scheduleTestAlarm(5);
      Alert.alert(
        t('reminder.testAlarm'),
        result?.ok ? t('reminder.testAlarmDone') : t('reminder.testAlarmFail'),
      );
      refreshSummary();
    } catch {
      Alert.alert(t('reminder.testAlarm'), t('reminder.testAlarmFail'));
    } finally {
      setAlarmTesting(false);
    }
  };

  const openScheduledList = async () => {
    try {
      setScheduledList(await getScheduledList());
    } catch {
      setScheduledList([]);
    }
    setListOpen(true);
  };

  const handleCheckNow = async () => {
    setChecking(true);
    try {
      const result = await runBackgroundCheck({ manual: true });
      Alert.alert(t('reminder.checkNow'), describeCheckResult(result, t));
      refreshBackground();
    } catch {
      Alert.alert(t('reminder.checkNow'), t('reminder.checkNowFailed'));
    } finally {
      setChecking(false);
    }
  };

  const notificationsUsable = availability !== 'unavailable';

  const backgroundText = !background
    ? '—'
    : background.backend === 'none'
      ? t('reminder.backgroundNone')
      : `${background.registered ? t('reminder.backgroundOn', { backend: t('reminder.backendAlarm') }) : t('reminder.backgroundOff')}${
          background.last?.checkedAt
            ? ` · ${t('reminder.backgroundLast', { time: formatClock(background.last.checkedAt) })}`
            : ''
        }`;

  const scheduledText = summary?.count
    ? `${t('reminder.scheduledCount', { n: summary.count })}${
        summary.nextAt ? ` · ${t('reminder.scheduledNext', { time: formatClock(summary.nextAt) })}` : ''
      }`
    : t('reminder.scheduledCount', { n: 0 });

  const permissionText =
    permission === 'granted'
      ? t('reminder.permissionGranted')
      : permission === 'unsupported'
        ? t('reminder.permissionUnsupported')
        : t('reminder.permissionDenied');

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <Pressable
          onPress={onBack}
          hitSlop={10}
          style={({ pressed }) => [styles.back, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel={t('profile.back')}
        >
          <Ionicons name="chevron-back" size={24} color={colors.ink} />
        </Pressable>
        <Text style={styles.title}>{t('profile.remindersTitle')}</Text>
        <View style={styles.headerSpacer} />
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.sectionLabel}>{t('profile.remindersScheduleSection')}</Text>
        <View style={styles.group}>
          <ToggleRow
            icon="alarm-outline"
            label={t('reminder.course')}
            value={reminderSettings.courseEnabled}
            onValueChange={toggleCourseReminder}
            disabled={!notificationsUsable}
          />
          {notificationsUsable && reminderSettings.courseEnabled ? (
            <SettingsRow
              icon="time-outline"
              label={t('reminder.lead')}
              value={t('reminder.minutes', { n: reminderSettings.courseLead })}
              onPress={() => setLeadOpen(true)}
            />
          ) : null}
          <ToggleRow
            icon="swap-horizontal-outline"
            label={t('reminder.schedule')}
            value={reminderSettings.scheduleAlerts}
            onValueChange={setScheduleAlertsEnabled}
            disabled={!notificationsUsable}
          />
          <ToggleRow
            icon="alert-circle-outline"
            label={t('reminder.power')}
            subtitle={t('reminder.powerSub')}
            value={reminderSettings.powerAlerts}
            onValueChange={setPowerAlertsEnabled}
            disabled={!notificationsUsable}
          />
        </View>
        {!notificationsUsable ? (
          <Text style={styles.hint}>
            {`${t('reminder.unavailableTitle')}\n${t('reminder.unavailableBody')}`}
          </Text>
        ) : null}

        <Text style={styles.sectionLabel}>{t('profile.remindersElectricitySection')}</Text>
        <View style={styles.group}>
          <InfoRow
            icon="flash-outline"
            label={t('profile.remindersRoom')}
            value={
              roomLoading
                ? '…'
                : roomShort ||
                  roomName ||
                  (roomError === 'SSN_ROOM_NOT_FOUND' || roomError === 'SSN_NO_ROOM'
                    ? t('profile.roomNotSet')
                    : t('profile.roomUnavailable'))
            }
          />
          <SettingsRow
            icon="open-outline"
            label={t('profile.ssnEntry')}
            onPress={() => setSsnOpen(true)}
          />
        </View>

        <Text style={styles.sectionLabel}>{t('profile.remindersModeSection')}</Text>
        <OptionRow
          active={powerMode === POWER_MODE_ALWAYS}
          label={t('profile.remindersAlways')}
          description={t('profile.remindersAlwaysDescription')}
          onPress={() => choosePowerMode(POWER_MODE_ALWAYS)}
        />
        <OptionRow
          active={powerMode === POWER_MODE_LOW}
          label={t('profile.remindersLow')}
          description={t('profile.remindersLowDescription')}
          onPress={() => choosePowerMode(POWER_MODE_LOW)}
        />

        <Text style={styles.sectionLabel}>{t('profile.remindersTestingSection')}</Text>
        <View style={styles.group}>
          {notificationsUsable ? (
            <SettingsRow
              icon="notifications-outline"
              label={t('reminder.permission')}
              value={permissionText}
              onPress={handlePermissionPress}
            />
          ) : null}
          {notificationsUsable ? (
            <>
              <SettingsRow
                icon="notifications-outline"
                label={t('reminder.testNotify')}
                value={testing ? '…' : undefined}
                onPress={handleTestNotify}
              />
              <SettingsRow
                icon="timer-outline"
                label={t('reminder.testAlarm')}
                subtitle={t('reminder.testAlarmSub')}
                value={alarmTesting ? '…' : undefined}
                onPress={handleTestAlarm}
              />
              <SettingsRow
                icon="refresh-outline"
                label={t('reminder.checkNow')}
                value={checking ? '…' : undefined}
                onPress={handleCheckNow}
              />
              <InfoRow
                icon="sync-outline"
                label={t('reminder.background')}
                value={backgroundText}
              />
              <SettingsRow
                icon="alarm-outline"
                label={t('reminder.scheduled')}
                value={scheduledText}
                onPress={openScheduledList}
              />
            </>
          ) : null}
        </View>
      </ScrollView>

      <ReminderListModal
        visible={listOpen}
        items={scheduledList}
        onClose={() => setListOpen(false)}
      />

      <LeadPickerModal
        visible={leadOpen}
        value={reminderSettings.courseLead}
        title={t('reminder.leadTitle')}
        onClose={() => setLeadOpen(false)}
        onSelect={(minutes) => setCourseReminderLead(minutes)}
      />

      <Modal visible={ssnOpen} animationType="slide" onRequestClose={() => setSsnOpen(false)}>
        <SsnLoginScreen onClose={() => setSsnOpen(false)} onDone={closeSsn} />
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  header: {
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.xl,
  },
  back: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: -8,
  },
  pressed: {
    opacity: 0.55,
  },
  title: {
    flex: 1,
    textAlign: 'center',
    color: colors.ink,
    fontSize: 18,
    fontWeight: '800',
  },
  headerSpacer: {
    width: 32,
  },
  content: {
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.xl,
  },
  sectionLabel: {
    color: colors.muted,
    fontSize: 11.5,
    fontWeight: '700',
    letterSpacing: 0.6,
    marginTop: 18,
    marginBottom: 8,
    marginLeft: 4,
  },
  group: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    overflow: 'hidden',
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 64,
    paddingHorizontal: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 64,
    paddingHorizontal: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  infoIcon: {
    width: 32,
    height: 32,
    borderRadius: radius.sm,
    backgroundColor: colors.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  infoCopy: {
    flex: 1,
    paddingVertical: 10,
  },
  infoLabel: {
    color: colors.ink,
    fontSize: 15,
    fontWeight: '600',
  },
  infoSubtitle: {
    color: colors.muted,
    fontSize: 11.5,
    lineHeight: 16,
    marginTop: 3,
  },
  infoValue: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: '600',
    marginLeft: 10,
    maxWidth: '45%',
    textAlign: 'right',
  },
  hint: {
    color: colors.muted,
    fontSize: 11.5,
    lineHeight: 17,
    marginTop: 10,
    paddingHorizontal: 4,
  },
});
