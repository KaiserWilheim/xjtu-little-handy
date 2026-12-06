import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import EmptyState from '../components/EmptyState';
import PowerAlert from '../components/PowerAlert';
import PowerTrendModal from '../components/PowerTrendModal';
import ScheduleItem from '../components/ScheduleItem';
import {
  getTodaySchedule,
  getUserEventList,
  setScheduleBundle,
  useScheduleRevision,
} from '../data/schedule';
import { POWER_THRESHOLD_DAYS } from '../config';
import { fetchPowerStatus, fetchScheduleBundle } from '../services/api';
import {
  loadPowerAlertMode,
  usePowerAlertMode,
} from '../services/preferences';
import { useI18n } from '../i18n';
import { useSession } from '../session/SessionContext';
import { colors, radius, spacing } from '../theme';
import { formatDateHeader, formatWeeks, toDateKey } from '../utils/date';
import EventEditorScreen from './EventEditorScreen';

export default function ScheduleScreen() {
  const { t, locale } = useI18n();
  const { token } = useSession();
  const powerMode = usePowerAlertMode();
  const [today, setToday] = useState(() => new Date());
  const [data, setData] = useState(() => getTodaySchedule(new Date()));
  const [refreshing, setRefreshing] = useState(false);
  const [contentHeight, setContentHeight] = useState(0);
  const [allDayContentHeight, setAllDayContentHeight] = useState(0);
  const [serverState, setServerState] = useState('checking');
  const [power, setPower] = useState(null);
  const [trendOpen, setTrendOpen] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState(null);
  const revision = useScheduleRevision();

  const allDayItems = data.allDay;
  const timedItems = data.timed;

  const load = useCallback(() => {
    const now = new Date();
    setToday(now);
    setData(getTodaySchedule(now));
  }, []);

  const syncFromServer = useCallback(async () => {
    try {
      const bundle = await fetchScheduleBundle(token);
      setScheduleBundle(bundle);
      setServerState('online');
      return true;
    } catch {
      setServerState('offline');
      return false;
    }
  }, [token]);

  const loadPower = useCallback(async () => {
    if (!token) {
      setPower(null);
      return;
    }
    try {
      const status = await fetchPowerStatus(token);
      setPower(status);
    } catch {
      setPower({
        offline: true,
        daysLeft: null,
        balance: null,
      });
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load, revision]);

  useEffect(() => {
    loadPowerAlertMode();
    syncFromServer();
    loadPower();
  }, [syncFromServer, loadPower]);

  useFocusEffect(
    useCallback(() => {
      loadPowerAlertMode();
      loadPower();
    }, [loadPower]),
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.all([syncFromServer(), loadPower()]);
      load();
    } catch {
      Alert.alert(t('schedule.loadFailedTitle'), t('schedule.loadFailedBody'));
    } finally {
      setRefreshing(false);
    }
  }, [load, loadPower, syncFromServer, t]);

  const handleAdd = () => {
    setEditingEvent(null);
    setEditorOpen(true);
  };

  const handlePress = (item) => {
    if (item.source === 'user') {
      const raw = getUserEventList().find((event) => event.id === item.id);
      if (raw) {
        setEditingEvent(raw);
        setEditorOpen(true);
        return;
      }
    }
    const time = item.allDay ? t('schedule.allDay') : `${item.start} – ${item.end}`;
    const lines = [
      time,
      item.location
        ? `${t('schedule.location')}：${item.location}`
        : `${t('schedule.location')}：${t('schedule.noLocation')}`,
      item.teacher ? `${t('schedule.teacher')}：${item.teacher}` : null,
      item.weeks ? `${t('schedule.weeks')}：${formatWeeks(item.weeks, locale)}` : null,
      item.note ? `${t('schedule.note')}：${item.note}` : null,
    ].filter(Boolean);
    Alert.alert(item.title, lines.join('\n'), [{ text: t('schedule.close') }]);
  };

  const allDayMaxHeight = contentHeight > 0 ? contentHeight / 3 : undefined;
  const allDayHeight =
    allDayMaxHeight && allDayContentHeight > 0
      ? Math.min(allDayContentHeight, allDayMaxHeight)
      : undefined;

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.page}>
        <View style={styles.header}>
          <View style={styles.headerText}>
            <View style={styles.eyebrowRow}>
              <View style={styles.liveDot} />
              <Text style={styles.eyebrow}>
                {t('schedule.todayWeek', { week: data.weekNumber || '—' })}
              </Text>
              {serverState !== 'checking' ? (
                <Text
                  style={[
                    styles.syncState,
                    serverState === 'online' ? styles.syncOnline : styles.syncOffline,
                  ]}
                >
                  {serverState === 'online' ? t('schedule.synced') : t('schedule.local')}
                </Text>
              ) : null}
            </View>
            <Text style={styles.date}>{formatDateHeader(today, locale)}</Text>
          </View>
          <Pressable
            onPress={handleAdd}
            style={({ pressed }) => [styles.addButton, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel={t('schedule.add')}
          >
            <Ionicons name="add" size={23} color={colors.ink} />
          </Pressable>
        </View>

        <View
          style={styles.content}
          onLayout={(event) => setContentHeight(event.nativeEvent.layout.height)}
        >
          {allDayItems.length > 0 ? (
            <View style={[styles.allDaySection, allDayHeight ? { height: allDayHeight } : null]}>
              <ScrollView
                style={styles.allDayScroll}
                contentContainerStyle={styles.allDayContent}
                onContentSizeChange={(_, height) => setAllDayContentHeight(height)}
                showsVerticalScrollIndicator={false}
                nestedScrollEnabled
              >
                {allDayItems.map((item) => (
                  <ScheduleItem key={item.id} item={item} onPress={handlePress} />
                ))}
              </ScrollView>
              <View style={styles.divider} />
            </View>
          ) : null}

          <FlatList
            data={timedItems}
            style={styles.list}
            keyExtractor={(item) => item.id}
            renderItem={({ item }) => (
              <ScheduleItem item={item} onPress={handlePress} />
            )}
            contentContainerStyle={[
              styles.listContent,
              timedItems.length === 0 && styles.listContentEmpty,
            ]}
            ListEmptyComponent={
              <EmptyState
                title={
                  allDayItems.length > 0
                    ? t('schedule.emptyOtherTitle')
                    : t('schedule.emptyTitle')
                }
                subtitle={
                  allDayItems.length > 0
                    ? t('schedule.emptyOtherBody')
                    : t('schedule.emptyBody')
                }
              />
            }
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={onRefresh}
                tintColor={colors.ink}
                colors={[colors.ink]}
              />
            }
            showsVerticalScrollIndicator={false}
          />
        </View>

        {power &&
        (powerMode === 'always' ||
          (Number.isFinite(Number(power.daysLeft)) &&
            Number(power.daysLeft) <= (power.thresholdDays || POWER_THRESHOLD_DAYS))) ? (
          <View style={styles.powerDock}>
            <PowerAlert
              daysLeft={power.daysLeft}
              balance={power.balance}
              roomName={power.roomName || ''}
              roomShort={power.roomShort || ''}
              mode={powerMode}
              onOpenTrend={() => setTrendOpen(true)}
            />
          </View>
        ) : null}
      </View>
      <PowerTrendModal
        visible={trendOpen}
        onClose={() => setTrendOpen(false)}
        balance={power?.balance}
        daysLeft={power?.daysLeft}
        roomName={power?.roomName || ''}
        roomShort={power?.roomShort || ''}
        history={power?.history || []}
        thresholdDays={power?.thresholdDays || POWER_THRESHOLD_DAYS}
      />
      <EventEditorScreen
        visible={editorOpen}
        event={editingEvent}
        defaultDate={toDateKey(today)}
        onClose={() => setEditorOpen(false)}
        onSaved={load}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  page: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.xl,
    paddingTop: 10,
    paddingBottom: 14,
  },
  headerText: {
    flex: 1,
  },
  eyebrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 5,
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.success,
    marginRight: 6,
  },
  eyebrow: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: '600',
    letterSpacing: 0.3,
  },
  syncState: {
    marginLeft: 8,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  syncOnline: {
    color: colors.success,
  },
  syncOffline: {
    color: colors.muted,
  },
  date: {
    color: colors.ink,
    fontSize: 24,
    lineHeight: 30,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  addButton: {
    width: 42,
    height: 42,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.65,
  },
  content: {
    flex: 1,
  },
  allDaySection: {
    flexGrow: 0,
    flexShrink: 0,
    overflow: 'hidden',
  },
  allDayScroll: {
    flexGrow: 0,
  },
  allDayContent: {
    paddingBottom: 2,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    marginHorizontal: spacing.xl,
    marginTop: 2,
    marginBottom: 10,
    backgroundColor: colors.line,
  },
  list: {
    flex: 1,
  },
  listContent: {
    paddingBottom: 14,
  },
  listContentEmpty: {
    flexGrow: 1,
  },
  powerDock: {
    paddingTop: 2,
  },
});
