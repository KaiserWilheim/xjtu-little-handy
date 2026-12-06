import { Ionicons } from '@expo/vector-icons';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { EVENT_TYPES } from '../data/eventTypes';
import { useI18n } from '../i18n';
import { colors, spacing } from '../theme';

/**
 * 类型选择的底部弹层。
 * 用 transparent Modal 承载，保证遮罩铺满整屏、点外部即可关闭，且不会和日期/时间弹层叠加。
 */
export default function TypePickerModal({ visible, value, onClose, onSelect }) {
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
          <Text style={styles.title}>{t('event.type')}</Text>
          <ScrollView showsVerticalScrollIndicator={false} style={styles.scroll}>
            {EVENT_TYPES.map((type) => {
              const active = value === type.id;
              return (
                <Pressable
                  key={type.id}
                  onPress={() => {
                    onSelect?.(type.id);
                    onClose?.();
                  }}
                  style={[styles.row, active && styles.rowActive]}
                >
                  <View style={[styles.rowIcon, { backgroundColor: `${type.color}1A` }]}>
                    <Ionicons name={type.icon} size={18} color={type.color} />
                  </View>
                  <View style={styles.rowCopy}>
                    <Text style={styles.rowText}>{t(type.labelKey)}</Text>
                    {type.id === 'exam' ? (
                      <Text style={styles.rowHint}>{t('event.examHint')}</Text>
                    ) : null}
                  </View>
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
  },
  rowCopy: {
    flex: 1,
  },
  rowText: {
    color: colors.ink,
    fontSize: 14,
    fontWeight: '600',
  },
  rowHint: {
    color: colors.muted,
    fontSize: 11,
    lineHeight: 15,
    marginTop: 2,
  },
});
