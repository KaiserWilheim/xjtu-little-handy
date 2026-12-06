import { Ionicons } from '@expo/vector-icons';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { REMINDER_LEAD_OPTIONS } from '../config';
import { useI18n } from '../i18n';
import { colors, spacing } from '../theme';

/** 提前量选择器：课程和个人日程共用，六档 5–30 分钟。 */
export default function LeadPickerModal({ visible, value, title, onClose, onSelect }) {
  const { t } = useI18n();
  const insets = useSafeAreaInsets();

  if (!visible) return null;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.root}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) }]}>
          <Text style={styles.title}>{title || t('reminder.leadTitle')}</Text>
          <ScrollView showsVerticalScrollIndicator={false} style={styles.scroll}>
            {REMINDER_LEAD_OPTIONS.map((minutes) => {
              const active = Number(value) === minutes;
              return (
                <Pressable
                  key={minutes}
                  onPress={() => {
                    onSelect?.(minutes);
                    onClose?.();
                  }}
                  style={[styles.row, active && styles.rowActive]}
                  accessibilityRole="button"
                >
                  <View style={styles.rowIcon}>
                    <Ionicons name="alarm-outline" size={18} color={colors.accent} />
                  </View>
                  <Text style={styles.rowText}>
                    {t('reminder.minutes', { n: minutes })}
                  </Text>
                  {active ? (
                    <Ionicons name="checkmark" size={19} color={colors.accent} />
                  ) : null}
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(20, 22, 26, 0.34)',
  },
  sheet: {
    backgroundColor: colors.bg,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: spacing.xl,
    paddingTop: 14,
    maxHeight: '72%',
  },
  title: {
    textAlign: 'center',
    color: colors.ink,
    fontSize: 17,
    fontWeight: '800',
    marginBottom: 6,
  },
  scroll: {
    marginTop: 4,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 50,
    paddingHorizontal: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  rowActive: {
    backgroundColor: colors.accentSoft,
    borderRadius: 12,
    borderBottomColor: 'transparent',
  },
  rowIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accentSoft,
  },
  rowText: {
    flex: 1,
    color: colors.ink,
    fontSize: 14,
    fontWeight: '600',
  },
});
