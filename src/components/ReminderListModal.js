import { Ionicons } from '@expo/vector-icons';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useI18n } from '../i18n';
import { colors, radius, spacing } from '../theme';

function formatWhen(ms, locale) {
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  if (sameDay) return `${hh}:${mm}`;
  return locale === 'en'
    ? `${date.getMonth() + 1}/${date.getDate()} ${hh}:${mm}`
    : `${date.getMonth() + 1}月${date.getDate()}日 ${hh}:${mm}`;
}

export default function ReminderListModal({ visible, items = [], onClose }) {
  const { t, locale } = useI18n();
  const shown = items.slice(0, 8);
  const rest = Math.max(0, items.length - shown.length);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.root}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={styles.sheet}>
          <View style={styles.titleRow}>
            <Text style={styles.title}>{t('reminder.listTitle')}</Text>
            <Pressable onPress={onClose} hitSlop={10} style={styles.close}>
              <Ionicons name="close" size={22} color={colors.muted} />
            </Pressable>
          </View>
          {shown.length === 0 ? (
            <Text style={styles.empty}>{t('reminder.listEmpty')}</Text>
          ) : (
            <ScrollView style={styles.list} showsVerticalScrollIndicator={false}>
              {shown.map((item) => (
                <View key={`${item.id}-${item.at}`} style={styles.row}>
                  <Text style={styles.when}>{formatWhen(item.at, locale)}</Text>
                  <View style={styles.copy}>
                    <Text style={styles.itemTitle} numberOfLines={1}>
                      {item.title}
                    </Text>
                    <Text style={styles.itemType}>
                      {item.type === 'event'
                        ? t('reminder.listEvent')
                        : item.type === 'test'
                          ? t('reminder.testAlarm')
                          : t('reminder.listCourse')}
                    </Text>
                  </View>
                </View>
              ))}
              {rest > 0 ? (
                <Text style={styles.more}>{t('reminder.listMore', { n: rest })}</Text>
              ) : null}
            </ScrollView>
          )}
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
    paddingBottom: 24,
    maxHeight: '70%',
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
  list: {
    marginTop: 10,
  },
  empty: {
    color: colors.muted,
    fontSize: 13,
    lineHeight: 20,
    paddingVertical: 22,
    textAlign: 'center',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 11,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  when: {
    width: 92,
    color: colors.ink,
    fontSize: 13,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  copy: {
    flex: 1,
  },
  itemTitle: {
    color: colors.ink,
    fontSize: 14,
    fontWeight: '600',
  },
  itemType: {
    color: colors.muted,
    fontSize: 11.5,
    marginTop: 2,
  },
  more: {
    color: colors.muted,
    fontSize: 11.5,
    textAlign: 'center',
    paddingVertical: 12,
  },
});
