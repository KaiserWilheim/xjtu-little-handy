import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import OptionRow from '../components/OptionRow';
import SettingsRow from '../components/SettingsRow';
import { useI18n } from '../i18n';
import { fetchPowerStatus } from '../services/api';
import {
  POWER_MODE_ALWAYS,
  POWER_MODE_LOW,
  setPowerAlertMode,
  usePowerAlertMode,
} from '../services/preferences';
import { useSession } from '../session/SessionContext';
import { colors, radius, spacing } from '../theme';
import SsnLoginScreen from './SsnLoginScreen';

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
      {onPress ? (
        <Ionicons name="chevron-forward" size={16} color={colors.muted} />
      ) : null}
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

export default function ReminderSettingsScreen({ onBack }) {
  const { t } = useI18n();
  const { token } = useSession();
  const powerMode = usePowerAlertMode();
  const [roomName, setRoomName] = useState('');
  const [roomShort, setRoomShort] = useState('');
  const [roomError, setRoomError] = useState('');
  const [roomLoading, setRoomLoading] = useState(true);
  const [ssnOpen, setSsnOpen] = useState(false);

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

  const closeSsn = () => {
    setSsnOpen(false);
    loadRoom();
  };

  const choosePowerMode = async (nextMode) => {
    await setPowerAlertMode(nextMode);
  };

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
        <Text style={styles.sectionLabel}>
          {t('profile.remindersElectricitySection')}
        </Text>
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
            subtitle={t('profile.remindersRoomSub')}
          />
          <SettingsRow
            icon="open-outline"
            label={t('profile.ssnEntry')}
            subtitle={t('profile.ssnEntrySub')}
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

        <Text style={styles.sectionLabel}>{t('profile.remindersOtherSection')}</Text>
        <View style={styles.group}>
          <SettingsRow
            icon="time-outline"
            label={t('profile.classReminder')}
            subtitle={t('profile.classReminderSub')}
            onPress={() => {}}
          />
          <SettingsRow
            icon="notifications-outline"
            label={t('profile.notificationPermission')}
            subtitle={t('profile.notificationPermissionSub')}
            onPress={() => {}}
          />
        </View>
      </ScrollView>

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
  modalRoot: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(20, 22, 26, 0.34)',
  },
  roomSheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: spacing.xl,
    paddingTop: 22,
  },
  roomTitle: {
    color: colors.ink,
    fontSize: 20,
    fontWeight: '800',
  },
  roomBody: {
    color: colors.muted,
    fontSize: 12.5,
    lineHeight: 18,
    marginTop: 7,
    marginBottom: 14,
  },
  roomInput: {
    height: 46,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    color: colors.ink,
    fontSize: 15,
    fontWeight: '600',
    backgroundColor: colors.bg,
  },
  roomActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 16,
  },
  roomButton: {
    flex: 1,
    height: 46,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  roomButtonGhost: {
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.line,
  },
  roomButtonGhostText: {
    color: colors.ink,
    fontSize: 15,
    fontWeight: '600',
  },
  roomButtonPrimary: {
    backgroundColor: colors.ink,
  },
  roomButtonPrimaryText: {
    color: colors.white,
    fontSize: 15,
    fontWeight: '700',
  },
});
