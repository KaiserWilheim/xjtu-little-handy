import { Ionicons } from '@expo/vector-icons';
import { Alert, Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import { useI18n } from '../i18n';
import { colors, radius, spacing } from '../theme';

const POWER_PORTAL = 'https://ssn.xjtu.edu.cn/cems/index/mobile/pay';
const WARNING_DAYS = 10;

function formatMoney(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return null;
  return `¥${amount.toFixed(2)}`;
}

export default function PowerAlert({
  daysLeft = null,
  balance = null,
  roomName = '',
  roomShort = '',
  mode = 'always',
  onRecharge,
}) {
  const { t } = useI18n();
  const hasDays = Number.isFinite(Number(daysLeft));
  const isWarning = hasDays && Number(daysLeft) <= WARNING_DAYS;

  // “只在告急时提示”模式下，没有可估算天数或还没到阈值就不占位置。
  if (mode === 'low' && (!hasDays || !isWarning)) return null;

  const handleRecharge = () => {
    if (onRecharge) {
      onRecharge();
      return;
    }
    Linking.openURL(POWER_PORTAL).catch(() => {
      Alert.alert(t('power.openFailedTitle'), t('power.openFailedBody'));
    });
  };

  const money = formatMoney(balance);
  const unavailable = !hasDays && !money;
  const message = unavailable
    ? t('power.unavailable')
    : hasDays
      ? isWarning
        ? t('power.message', { days: Math.max(0, Math.ceil(Number(daysLeft))) })
        : t('power.messageMuted', { days: Math.max(0, Math.ceil(Number(daysLeft))) })
      : t('power.balanceOnly', { amount: money });
  const actionLabel = isWarning ? t('power.recharge') : t('power.view');
  const detail = [
    roomShort || roomName ? t('power.room', { room: roomShort || roomName }) : null,
    money ? t('power.balance', { amount: money }) : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <View
      style={[styles.wrap, isWarning ? styles.warning : styles.muted]}
      accessibilityLiveRegion="polite"
      accessibilityLabel={detail ? `${message} · ${detail}` : message}
    >
      <View style={[styles.iconWrap, isWarning ? styles.iconWarning : styles.iconMuted]}>
        <Ionicons
          name="flash"
          size={17}
          color={isWarning ? colors.powerInk : colors.muted}
        />
      </View>
      <View style={styles.copy}>
        <Text style={[styles.text, !isWarning && styles.textMuted]}>{message}</Text>
        {detail ? (
          <Text style={[styles.detail, !isWarning && styles.textMuted]} numberOfLines={2}>
            {detail}
          </Text>
        ) : null}
      </View>
      <Pressable
        onPress={handleRecharge}
        style={({ pressed }) => [
          styles.action,
          isWarning ? styles.actionWarning : styles.actionMuted,
          pressed && styles.pressed,
        ]}
        accessibilityRole="button"
        accessibilityLabel={actionLabel}
      >
        <Text style={[styles.actionText, !isWarning && styles.textMuted]}>
          {actionLabel}
        </Text>
        <Ionicons
          name="chevron-forward"
          size={13}
          color={isWarning ? colors.powerInk : colors.muted}
        />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: spacing.xl,
    marginBottom: spacing.sm,
    paddingVertical: 9,
    paddingLeft: 10,
    paddingRight: 8,
    borderRadius: radius.md,
    borderWidth: 1,
    shadowColor: '#1B1D22',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 6,
    elevation: 1,
  },
  warning: {
    backgroundColor: colors.power,
    borderColor: 'rgba(58, 42, 0, 0.08)',
  },
  muted: {
    backgroundColor: '#EDEBE5',
    borderColor: '#E0DDD5',
  },
  iconWrap: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 8,
  },
  iconWarning: {
    backgroundColor: 'rgba(58, 42, 0, 0.1)',
  },
  iconMuted: {
    backgroundColor: 'rgba(119, 123, 132, 0.1)',
  },
  copy: {
    flex: 1,
  },
  text: {
    color: colors.powerInk,
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: '600',
  },
  detail: {
    color: 'rgba(58, 42, 0, 0.68)',
    fontSize: 10.5,
    lineHeight: 14,
    marginTop: 1,
  },
  textMuted: {
    color: colors.muted,
  },
  action: {
    flexDirection: 'row',
    alignItems: 'center',
    marginLeft: spacing.sm,
    paddingHorizontal: 10,
    height: 30,
    borderRadius: radius.pill,
  },
  actionWarning: {
    backgroundColor: 'rgba(58, 42, 0, 0.1)',
  },
  actionMuted: {
    backgroundColor: 'rgba(119, 123, 132, 0.1)',
  },
  pressed: {
    opacity: 0.7,
  },
  actionText: {
    color: colors.powerInk,
    fontSize: 12,
    fontWeight: '700',
  },
});
