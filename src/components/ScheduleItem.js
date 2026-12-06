import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { getEventType } from '../data/eventTypes';
import { useI18n } from '../i18n';
import { colors, radius, spacing } from '../theme';

export default function ScheduleItem({ item, onPress }) {
  const { t } = useI18n();
  const timeLabel = item.allDay ? t('schedule.allDay') : `${item.start} – ${item.end}`;
  const extra = item.location ? `，${t('schedule.location')} ${item.location}` : '';
  const noteLabel = item.note ? `，${t('schedule.note')} ${item.note}` : '';
  const eventType = item.source === 'user' ? getEventType(item.type) : null;

  return (
    <Pressable
      onPress={() => onPress?.(item)}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={`${item.title}，${timeLabel}${extra}${noteLabel}`}
    >
      <View style={styles.timeSche}>
        {item.allDay ? (
          <Text style={styles.allDay}>{t('schedule.allDay')}</Text>
        ) : (
          <View style={styles.timeCol}>
            <Text style={styles.timeText}>{item.start}</Text>
            <View style={styles.timeLine}></View>
            <Text style={styles.timeText}>{item.end}</Text>
          </View>
        )}
      </View>

      <View
        style={[styles.accent, { backgroundColor: item.color || colors.classBlue }]}
      />

      <View style={styles.card}>
        <View style={styles.titleRow}>
          {eventType ? (
            <Ionicons
              name={eventType.icon}
              size={16}
              color={eventType.color}
              style={styles.leadingIcon}
            />
          ) : null}
          <Text style={styles.title}>{item.title}</Text>
          <View style={styles.tags}>
            {item.isCurrent ? (
              <View style={styles.nowTag}>
                <Text style={styles.nowText}>{t('schedule.now')}</Text>
              </View>
            ) : item.isNext ? (
              <View style={styles.nextTag}>
                <Text style={styles.nextText}>{t('schedule.next')}</Text>
              </View>
            ) : null}
          </View>
        </View>

        {item.location ? (
          <View style={styles.meta}>
            <Ionicons name="location-outline" size={12} color={colors.muted} />
            <Text style={styles.metaText}>{item.location}</Text>
          </View>
        ) : null}

        {item.note ? (
          <View style={styles.stickyNote}>
            <Text style={styles.stickyText}>{item.note}</Text>
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'stretch',
    paddingHorizontal: spacing.xl,
    marginBottom: 14,
    zIndex: 1,
  },
  pressed: {
    opacity: 0.78,
  },
  timeSche: {
    width: 54,
    alignItems: 'flex-start',
    justifyContent: 'center',
  },
  timeCol: {
    alighItems: 'center',
    justifyContent: 'space-between',
  },
  timeText: {
    color: colors.ink,
    fontSize: 13,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  timeLine: {
    width: 2,
    height: 6,
    backgroundColor: colors.line,
    marginVertical: 2,
  },
  allDay: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  accent: {
    width: 3,
    borderRadius: 2,
    marginVertical: 3,
    marginRight: 10,
  },
  card: {
    flex: 1,
    position: 'relative',
    paddingVertical: 12,
    paddingHorizontal: 13,
    paddingRight: 18,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    shadowColor: '#1B1D22',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.035,
    shadowRadius: 8,
    elevation: 1,
    overflow: 'visible',
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  leadingIcon: {
    marginTop: 2,
    marginRight: 6,
  },
  title: {
    flex: 1,
    color: colors.ink,
    fontSize: 16.5,
    lineHeight: 22,
    fontWeight: '700',
  },
  tags: {
    flexDirection: 'row',
    alignItems: 'center',
    marginLeft: 6,
    gap: 4,
  },
  nowTag: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: '#E8F1FF',
  },
  nowText: {
    color: colors.accent,
    fontSize: 10,
    fontWeight: '700',
  },
  nextTag: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: '#FFE9E9',
  },
  nextText: {
    color: colors.danger,
    fontSize: 10,
    fontWeight: '700',
  },
  meta: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 3,
    marginTop: 5,
    paddingRight: 2,
  },
  metaText: {
    flexShrink: 1,
    color: colors.muted,
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '500',
  },
  stickyNote: {
    position: 'absolute',
    top: -9,
    right: -8,
    maxWidth: 72,
    minWidth: 48,
    minHeight: 30,
    paddingHorizontal: 7,
    paddingVertical: 5,
    borderRadius: 3,
    borderWidth: 1,
    borderColor: '#E8C547',
    backgroundColor: '#FFE58A',
    transform: [{ rotate: '2.5deg' }],
    shadowColor: '#7A5B00',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.22,
    shadowRadius: 5,
    elevation: 4,
    zIndex: 5,
  },
  stickyText: {
    color: '#5A4300',
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '800',
    textAlign: 'center',
  },
});
