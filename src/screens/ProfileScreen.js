import { Ionicons } from '@expo/vector-icons';
import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import OptionRow from '../components/OptionRow';
import SettingsRow from '../components/SettingsRow';
import { APP_VERSION } from '../config';
import { DEMO_PROFILE } from '../data/schedule';
import { useI18n } from '../i18n';
import { checkSession } from '../services/api';
import {
  POWER_MODE_ALWAYS,
  loadPowerAlertMode,
  usePowerAlertMode,
} from '../services/preferences';
import { useSession } from '../session/SessionContext';
import { colors, radius, spacing } from '../theme';
import DeviceScreen from './DeviceScreen';
import OtherSettingsScreen from './OtherSettingsScreen';
import ReminderSettingsScreen from './ReminderSettingsScreen';
import UserEventsScreen from './UserEventsScreen';

export default function ProfileScreen() {
  const { t, locale, setLocale } = useI18n();
  const { token, profile, logout, refreshSchedule } = useSession();
  const powerMode = usePowerAlertMode();
  const insets = useSafeAreaInsets();
  const user = profile || DEMO_PROFILE;
  const avatarInitial = user.name?.slice(0, 1) || '?';
  const [sessionState, setSessionState] = useState('checking');
  const [refreshing, setRefreshing] = useState(false);
  const [refreshNote, setRefreshNote] = useState('');
  const [sheet, setSheet] = useState(null);
  const [page, setPage] = useState('profile');

  // 从其他 tab 回到「我的」时，强制回到主页面；提醒设置是子页面而非独立路由。
  useFocusEffect(
    useCallback(() => {
      setPage('profile');
      setSheet(null);
    }, []),
  );

  useEffect(() => {
    loadPowerAlertMode();
  }, []);

  useEffect(() => {
    let alive = true;
    checkSession(token)
      .then(() => {
        if (alive) setSessionState('online');
      })
      .catch(() => {
        if (alive) setSessionState('offline');
      });
    return () => {
      alive = false;
    };
  }, [token]);

  const showPlaceholder = (title, message) => {
    Alert.alert(title, message, [{ text: t('common.close') }]);
  };

  const chooseLocale = async (nextLocale) => {
    await setLocale(nextLocale);
    setSheet(null);
  };

  const handleRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    setSessionState('checking');
    setRefreshNote('');
    try {
      const bundle = await refreshSchedule();
      setSessionState('online');
      if (bundle?.refresh?.cooldown) {
        const seconds = Math.max(
          1,
          Math.ceil(Number(bundle.refresh.retryAfterMs || 0) / 1000),
        );
        setRefreshNote(t('profile.refreshCooldown', { seconds }));
      } else if (bundle?.refresh?.error) {
        setRefreshNote(t('profile.refreshFailed'));
      } else {
        setRefreshNote(t('profile.refreshDone'));
      }
    } catch (error) {
      setSessionState('offline');
      setRefreshNote(
        error?.status === 401
          ? t('profile.refreshLoginRequired')
          : t('profile.refreshFailed'),
      );
      if (error?.status === 401) {
        await logout();
      }
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.pageTitle}>{t('profile.title')}</Text>

        <View style={styles.profileCard}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{avatarInitial}</Text>
          </View>
          <View style={styles.profileText}>
            <Text style={styles.name}>{user.name}</Text>
            <Text style={styles.studentId}>
              {t('profile.studentId', { id: user.studentId })}
            </Text>
          </View>
          <View style={[
                styles.statusBadge,
                sessionState === 'offline' && styles.statusBadgeOffline,
              ]}>
            <View
              style={[
                styles.statusDot,
                sessionState === 'offline' && styles.statusDotOffline,
              ]}
            />
            <Text style={[
                styles.statusText,
                sessionState === 'offline' && styles.statusTextOffline,
              ]}>
              {sessionState === 'checking'
                ? t('profile.sessionChecking')
                : sessionState === 'online'
                  ? t('profile.serverOnline')
                  : t('profile.serverOffline')}
            </Text>
          </View>
        </View>

        <Text style={styles.sectionLabel}>{t('profile.accountSection')}</Text>
        <View style={styles.group}>
          <SettingsRow
            icon="refresh-outline"
            label={t('profile.checkSession')}
            subtitle={
              refreshNote ||
              (refreshing || sessionState === 'checking'
                ? t('profile.sessionChecking')
                : sessionState === 'online'
                  ? t('profile.sessionOnline')
                  : t('profile.sessionOffline'))
            }
            onPress={handleRefresh}
          />
          <SettingsRow
            icon="notifications-outline"
            label={t('profile.reminders')}
            subtitle={t('profile.remindersInfo')}
            onPress={() => setPage('reminders')}
          />
          <SettingsRow
            icon="calendar-outline"
            label={t('profile.events')}
            onPress={() => setPage('events')}
          />
          <SettingsRow
            icon="hardware-chip-outline"
            label={t('device.title')}
            subtitle={t('device.subtitle')}
            onPress={() => setPage('device')}
          />
          <SettingsRow
            icon="language-outline"
            label={t('profile.language')}
            value={locale === 'zh' ? '中文' : 'English'}
            onPress={() => setSheet('language')}
          />
          <SettingsRow
            icon="options-outline"
            label={t('profile.other')}
            onPress={() => setPage('other')}
          />
        </View>

        <Pressable
          onPress={() =>
            Alert.alert(t('profile.logoutTitle'), t('profile.logoutBody'), [
              { text: t('profile.cancel'), style: 'cancel' },
              {
                text: t('profile.logoutConfirm'),
                style: 'destructive',
                onPress: () => {
                  logout().catch(() => {});
                },
              },
            ])
          }
          style={({ pressed }) => [styles.logout, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel={t('profile.logout')}
        >
          <Ionicons name="log-out-outline" size={19} color={colors.danger} />
          <Text style={styles.logoutText}>{t('profile.logout')}</Text>
        </Pressable>

        <Text style={styles.version}>
          {t('profile.demoVersion', { version: APP_VERSION })}
        </Text>
      </ScrollView>

      <Modal
        visible={Boolean(sheet)}
        transparent
        animationType="fade"
        onRequestClose={() => setSheet(null)}
      >
        <View style={styles.modalRoot}>
          <Pressable style={styles.backdrop} onPress={() => setSheet(null)} />
          <View
            style={[
              styles.sheet,
              { paddingBottom: Math.max(insets.bottom, 16) + 8 },
            ]}
          >
            <View style={styles.sheetHandle} />
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>{t('profile.languageSheetTitle')}</Text>
              <Pressable
                onPress={() => setSheet(null)}
                hitSlop={10}
                style={({ pressed }) => [styles.sheetCloseIcon, pressed && styles.pressed]}
                accessibilityRole="button"
                accessibilityLabel={t('profile.close')}
              >
                <Ionicons name="close" size={22} color={colors.muted} />
              </Pressable>
            </View>
            <OptionRow
              active={locale === 'zh'}
              label="中文"
              description={t('profile.languageZhDescription')}
              onPress={() => chooseLocale('zh')}
            />
            <OptionRow
              active={locale === 'en'}
              label="English"
              description={t('profile.languageEnDescription')}
              onPress={() => chooseLocale('en')}
            />
            <Pressable
              onPress={() => setSheet(null)}
              style={({ pressed }) => [styles.sheetClose, pressed && styles.pressed]}
            >
              <Text style={styles.sheetCloseText}>{t('common.done')}</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      <Modal
        visible={page === 'events'}
        animationType="fade"
        presentationStyle="fullScreen"
        onRequestClose={() => setPage('profile')}
      >
        <UserEventsScreen onBack={() => setPage('profile')} />
      </Modal>

      <Modal
        visible={page === 'reminders'}
        animationType="fade"
        presentationStyle="fullScreen"
        onRequestClose={() => setPage('profile')}
      >
        <ReminderSettingsScreen onBack={() => setPage('profile')} />
      </Modal>

      <Modal
        visible={page === 'other'}
        animationType="fade"
        presentationStyle="fullScreen"
        onRequestClose={() => setPage('profile')}
      >
        <OtherSettingsScreen onBack={() => setPage('profile')} />
      </Modal>

      <Modal
        visible={page === 'device'}
        animationType="fade"
        presentationStyle="fullScreen"
        onRequestClose={() => setPage('profile')}
      >
        <DeviceScreen onBack={() => setPage('profile')} />
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  content: {
    paddingHorizontal: spacing.xl,
    paddingTop: 10,
    paddingBottom: 28,
  },
  pageTitle: {
    color: colors.ink,
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: 0.2,
    marginBottom: 16,
  },
  profileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    shadowColor: '#1B1D22',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.04,
    shadowRadius: 10,
    elevation: 1,
  },
  avatar: {
    width: 62,
    height: 62,
    borderRadius: 31,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#DCE6FF',
    borderWidth: 2,
    borderColor: colors.white,
  },
  avatarText: {
    color: colors.accent,
    fontSize: 25,
    fontWeight: '800',
  },
  profileText: {
    flex: 1,
    marginLeft: 14,
  },
  name: {
    color: colors.ink,
    fontSize: 19,
    fontWeight: '800',
  },
  studentId: {
    color: colors.muted,
    fontSize: 12.5,
    fontWeight: '500',
    marginTop: 4,
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: radius.pill,
    backgroundColor: '#DAF2E6',
  },
  statusBadgeOffline: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: radius.pill,
    backgroundColor: '#F2DCDA',
  },
  statusDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: colors.success,
    marginRight: 4,
  },
  statusDotOffline: {
    backgroundColor: colors.danger,
  },
  statusText: {
    color: '#06733C',
    fontSize: 10.5,
    fontWeight: '700',
  },
  statusTextOffline: {
    color: '#730F06',
    fontSize: 10.5,
    fontWeight: '700',
  },
  sectionLabel: {
    color: colors.muted,
    fontSize: 11.5,
    fontWeight: '700',
    letterSpacing: 0.6,
    marginTop: 24,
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
  logout: {
    marginTop: 18,
    height: 50,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: 'rgba(217, 45, 32, 0.2)',
    backgroundColor: '#FFF7F6',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  pressed: {
    opacity: 0.65,
  },
  logoutText: {
    color: colors.danger,
    fontSize: 14,
    fontWeight: '700',
  },
  version: {
    color: colors.faint,
    fontSize: 10.5,
    textAlign: 'center',
    marginTop: 18,
  },
  modalRoot: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(20, 24, 32, 0.35)',
  },
  sheet: {
    backgroundColor: colors.bg,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: spacing.xl,
    paddingTop: 10,
    paddingBottom: 22,
  },
  sheetHandle: {
    alignSelf: 'center',
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.line,
    marginBottom: 14,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
  },
  sheetTitle: {
    flex: 1,
    color: colors.ink,
    fontSize: 18,
    fontWeight: '800',
  },
  sheetCloseIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: 12,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: 'transparent',
    marginBottom: 8,
    backgroundColor: colors.surface,
  },
  optionRowActive: {
    borderColor: 'rgba(47, 107, 255, 0.25)',
    backgroundColor: colors.accentSoft,
  },
  optionCopy: {
    flex: 1,
  },
  optionLabel: {
    color: colors.ink,
    fontSize: 15,
    fontWeight: '700',
  },
  optionLabelActive: {
    color: colors.accent,
  },
  optionDescription: {
    color: colors.muted,
    fontSize: 11.5,
    lineHeight: 16,
    marginTop: 3,
  },
  optionCircle: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: colors.line,
  },
  sheetClose: {
    height: 44,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    marginTop: 4,
  },
  sheetCloseText: {
    color: colors.muted,
    fontSize: 14,
    fontWeight: '600',
  },
});
