import { Ionicons } from '@expo/vector-icons';
import { useMemo, useRef, useState } from 'react';
import {
  Alert,
  Animated,
  FlatList,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { getEventType } from '../data/eventTypes';
import {
  deleteUserEvent,
  getUserEventList,
  useScheduleRevision,
} from '../data/schedule';
import { useI18n } from '../i18n';
import { useSession } from '../session/SessionContext';
import { colors, spacing } from '../theme';
import { getWeekdayLabels, parseDateKey } from '../utils/date';
import EventEditorScreen from './EventEditorScreen';

const ACTION_WIDTH = 88;

function compareEvents(left, right) {
  return (
    String(left.date || '').localeCompare(String(right.date || '')) ||
    String(left.start || '').localeCompare(String(right.start || '')) ||
    String(left.title || '').localeCompare(String(right.title || ''))
  );
}

function SwipeRow({ children, onDelete, onPress }) {
  const { t } = useI18n();
  const translateX = useRef(new Animated.Value(0)).current;
  const openRef = useRef(false);
  const movedRef = useRef(false);
  const responder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, gesture) =>
          Math.abs(gesture.dx) > 10 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.3,
        onPanResponderGrant: () => {
          movedRef.current = false;
        },
        onPanResponderMove: (_, gesture) => {
          if (Math.abs(gesture.dx) > 10) movedRef.current = true;
          const base = openRef.current ? -ACTION_WIDTH : 0;
          translateX.setValue(
            Math.max(-ACTION_WIDTH, Math.min(0, base + gesture.dx)),
          );
        },
        onPanResponderRelease: (_, gesture) => {
          const base = openRef.current ? -ACTION_WIDTH : 0;
          const next = base + gesture.dx;
          openRef.current = next < -ACTION_WIDTH / 2;
          Animated.spring(translateX, {
            toValue: openRef.current ? -ACTION_WIDTH : 0,
            useNativeDriver: true,
            bounciness: 0,
          }).start();
          setTimeout(() => {
            movedRef.current = false;
          }, 120);
        },
        onPanResponderTerminate: () => {
          Animated.spring(translateX, {
            toValue: openRef.current ? -ACTION_WIDTH : 0,
            useNativeDriver: true,
            bounciness: 0,
          }).start();
          setTimeout(() => {
            movedRef.current = false;
          }, 120);
        },
      }),
    [translateX],
  );

  const handlePress = () => {
    if (movedRef.current) return;
    if (openRef.current) {
      openRef.current = false;
      Animated.spring(translateX, {
        toValue: 0,
        useNativeDriver: true,
        bounciness: 0,
      }).start();
      return;
    }
    onPress?.();
  };

  return (
    <View style={styles.swipeWrap}>
      <Pressable onPress={onDelete} style={styles.deleteAction} accessibilityRole="button">
        <Ionicons name="trash-outline" size={19} color={colors.white} />
        <Text style={styles.deleteActionText}>{t('event.delete')}</Text>
      </Pressable>
      <Animated.View
        style={[styles.swipeContent, { transform: [{ translateX }] }]}
        {...responder.panHandlers}
      >
        <Pressable
          onPress={handlePress}
          style={({ pressed }) => [styles.row, pressed && styles.pressed]}
        >
          {children}
        </Pressable>
      </Animated.View>
    </View>
  );
}

export default function UserEventsScreen({ onBack }) {
  const { t, locale } = useI18n();
  const { syncNow } = useSession();
  const revision = useScheduleRevision();
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState(null);
  const weekdayLabels = getWeekdayLabels(locale);
  const events = [...getUserEventList()].sort(compareEvents);

  const repeatText = (event) => {
    const repeat = event.repeat || { type: 'none' };
    if (repeat.type === 'weekly') {
      const days = (repeat.weekdays || [])
        .map((day) => weekdayLabels[day - 1])
        .filter(Boolean)
        .join('、');
      return `${t('event.repeatWeekly')} ${days}`;
    }
    if (repeat.type === 'monthly') {
      return t('event.repeatMonthlyDays', {
        days: (repeat.days || []).join('、'),
      });
    }
    if (repeat.type === 'yearly') {
      const date = parseDateKey(event.date);
      return t('event.repeatYearlyText', {
        month: date ? date.getMonth() + 1 : '—',
        day: date ? date.getDate() : '—',
      });
    }
    return t('event.repeatNone');
  };

  const openNew = () => {
    setEditingEvent(null);
    setEditorOpen(true);
  };

  const confirmDelete = (event) => {
    Alert.alert(t('event.deleteTitle'), t('event.deleteBody', { title: event.title }), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('event.delete'),
        style: 'destructive',
        onPress: () => {
          deleteUserEvent(event.id);
          syncNow?.().catch(() => {});
        },
      },
    ]);
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <Pressable
          onPress={onBack}
          hitSlop={10}
          style={styles.headerButton}
          accessibilityRole="button"
          accessibilityLabel={t('profile.back')}
        >
          <Ionicons name="chevron-back" size={24} color={colors.ink} />
        </Pressable>
        <Text style={styles.title}>{t('profile.events')}</Text>
        <Pressable
          onPress={openNew}
          hitSlop={10}
          style={styles.headerButton}
          accessibilityRole="button"
          accessibilityLabel={t('event.newTitle')}
        >
          <Ionicons name="add" size={24} color={colors.ink} />
        </Pressable>
      </View>

      <FlatList
        data={events}
        keyExtractor={(item) => item.id}
        extraData={revision}
        contentContainerStyle={[styles.content, events.length === 0 && styles.contentEmpty]}
        renderItem={({ item }) => {
          const typeInfo = getEventType(item.type);
          return (
            <SwipeRow
              onDelete={() => confirmDelete(item)}
              onPress={() => {
                setEditingEvent(item);
                setEditorOpen(true);
              }}
            >
              <View style={[styles.typeIcon, { backgroundColor: `${typeInfo.color}1A` }]}>
                <Ionicons name={typeInfo.icon} size={18} color={typeInfo.color} />
              </View>
              <View style={styles.copy}>
                <Text style={styles.eventTitle}>{item.title}</Text>
                <Text style={styles.meta}>
                  {item.endDate && item.endDate !== item.date
                    ? `${item.date} → ${item.endDate}`
                    : item.date}
                  {item.allDay
                    ? ` · ${t('schedule.allDay')}`
                    : ` · ${item.start} – ${item.end}`}
                </Text>
                <Text style={styles.meta}>
                  {repeatText(item)}
                  {item.location ? ` · ${item.location}` : ''}
                </Text>
                {item.note ? <Text style={styles.note}>{item.note}</Text> : null}
              </View>
              <Ionicons name="chevron-forward" size={17} color={colors.faint} />
            </SwipeRow>
          );
        }}
        ListEmptyComponent={
          <View style={styles.empty}>
            <Ionicons name="calendar-outline" size={30} color={colors.faint} />
            <Text style={styles.emptyTitle}>{t('event.manageEmpty')}</Text>
            <Text style={styles.emptyBody}>{t('event.manageHint')}</Text>
          </View>
        }
      />

      <EventEditorScreen
        visible={editorOpen}
        event={editingEvent}
        onClose={() => setEditorOpen(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  header: {
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
  },
  headerButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, textAlign: 'center', fontSize: 17, fontWeight: '800', color: colors.ink },
  content: { paddingBottom: spacing.xl },
  contentEmpty: { flexGrow: 1 },
  swipeWrap: {
    overflow: 'hidden',
    backgroundColor: colors.danger,
  },
  swipeContent: {
    backgroundColor: colors.bg,
  },
  deleteAction: {
    position: 'absolute',
    right: 0,
    top: 0,
    bottom: 0,
    width: ACTION_WIDTH,
    backgroundColor: colors.danger,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  deleteActionText: { color: colors.white, fontSize: 11, fontWeight: '700' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 13,
    paddingHorizontal: spacing.xl,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
    backgroundColor: colors.bg,
    gap: 10,
    userSelect: 'none',
  },
  pressed: { opacity: 0.6 },
  typeIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  copy: { flex: 1 },
  eventTitle: { fontSize: 14.5, fontWeight: '700', color: colors.ink },
  meta: { marginTop: 3, fontSize: 11, color: colors.muted },
  note: { marginTop: 3, fontSize: 11, color: colors.faint },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8 },
  emptyTitle: { fontSize: 15, fontWeight: '700', color: colors.ink },
  emptyBody: { fontSize: 12, color: colors.muted },
});
