import { Ionicons } from '@expo/vector-icons';
import { Alert, Linking, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { POWER_PORTAL_URL } from '../config';
import { useI18n } from '../i18n';
import { colors, radius, spacing } from '../theme';
import PowerTrendChart from './PowerTrendChart';

const WARNING_DAYS = 10;

function formatMoney(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return null;
  return `¥${amount.toFixed(2)}`;
}

export default function PowerTrendModal({
  visible,
  onClose,
  balance = null,
  daysLeft = null,
  roomName = '',
  roomShort = '',
  history = [],
  thresholdDays = WARNING_DAYS,
}) {
  const { t } = useI18n();
  const insets = useSafeAreaInsets();
  const hasDays = Number.isFinite(Number(daysLeft));
  const limit = Number(thresholdDays) || WARNING_DAYS;
  const isWarning = hasDays && Number(daysLeft) <= limit;
  const money = formatMoney(balance);
  const points = Array.isArray(history) ? history : [];
  const room = roomShort || roomName;

  const openPortal = () => {
    Linking.openURL(POWER_PORTAL_URL).catch(() => {
      Alert.alert(t('power.openFailedTitle'), t('power.openFailedBody'));
    });
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.root}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, spacing.lg) }]}>
          <View style={styles.titleRow}>
            <Text style={styles.title}>{t('power.trendTitle')}</Text>
            <Pressable onPress={onClose} hitSlop={10} style={styles.close}>
              <Ionicons name="close" size={22} color={colors.muted} />
            </Pressable>
          </View>

          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.content}
            showsVerticalScrollIndicator={false}
          >
            <View style={styles.summary}>
              <Text style={styles.summaryLabel}>{t('power.trendBalance')}</Text>
              <Text style={styles.balance}>{money || t('power.unavailable')}</Text>
              <Text style={styles.days}>
                {hasDays
                  ? t('power.daysLeftShort', {
                      days: Math.max(0, Math.ceil(Number(daysLeft))),
                    })
                  : t('power.balanceOnly', { amount: money || '—' })}
              </Text>
              {room ? (
                <Text style={styles.room} numberOfLines={1}>
                  {t('power.room', { room })}
                </Text>
              ) : null}
            </View>

            <View style={styles.chartHeader}>
              <Text style={styles.window}>{t('power.trendWindow')}</Text>
            </View>
            {points.length >= 2 ? (
              <PowerTrendChart history={points} />
            ) : (
              <Text style={styles.empty}>{t('power.trendEmpty')}</Text>
            )}
          </ScrollView>

          <Pressable
            onPress={openPortal}
            style={({ pressed }) => [
              styles.action,
              isWarning ? styles.actionWarning : styles.actionNormal,
              pressed && styles.pressed,
            ]}
            accessibilityRole="button"
          >
            <Ionicons
              name={isWarning ? 'flash' : 'open-outline'}
              size={16}
              color={isWarning ? colors.powerInk : colors.white}
            />
            <Text
              style={[styles.actionText, isWarning ? styles.actionTextWarning : styles.actionTextNormal]}
            >
              {isWarning ? t('power.recharge') : t('power.openPortal')}
            </Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(20, 22, 26, 0.32)',
  },
  sheet: {
    backgroundColor: colors.bg,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: spacing.xl,
    paddingTop: 14,
    maxHeight: '86%',
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 32,
  },
  title: {
    color: colors.ink,
    fontSize: 17,
    fontWeight: '800',
  },
  close: {
    position: 'absolute',
    right: 0,
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: {
    flexGrow: 0,
    flexShrink: 1,
  },
  content: {
    paddingTop: 8,
    paddingBottom: 14,
  },
  summary: {
    paddingVertical: 10,
  },
  summaryLabel: {
    color: colors.muted,
    fontSize: 11,
    fontWeight: '600',
  },
  balance: {
    color: colors.ink,
    fontSize: 30,
    lineHeight: 36,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  days: {
    color: colors.ink,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
    marginTop: 1,
  },
  room: {
    color: colors.muted,
    fontSize: 11.5,
    marginTop: 4,
  },
  chartHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 2,
    marginBottom: 4,
  },
  window: {
    color: colors.muted,
    fontSize: 11,
    fontWeight: '600',
  },
  empty: {
    color: colors.muted,
    fontSize: 12.5,
    lineHeight: 20,
    textAlign: 'center',
    paddingVertical: 36,
  },
  action: {
    height: 46,
    borderRadius: radius.pill,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 4,
  },
  actionWarning: {
    backgroundColor: colors.power,
  },
  actionNormal: {
    backgroundColor: colors.ink,
  },
  pressed: {
    opacity: 0.72,
  },
  actionText: {
    fontSize: 14,
    fontWeight: '700',
  },
  actionTextWarning: {
    color: colors.powerInk,
  },
  actionTextNormal: {
    color: colors.white,
  },
});
