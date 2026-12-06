import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import {
  Alert,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import CalendarPickerModal from '../components/CalendarPickerModal';
import LeadPickerModal from '../components/LeadPickerModal';
import TimeWheelModal from '../components/TimeWheelModal';
import TypePickerModal from '../components/TypePickerModal';
import { DEFAULT_EVENT_LEAD } from '../config';
import { upsertUserEvent } from '../data/schedule';
import { DEFAULT_EVENT_TYPE, getEventType } from '../data/eventTypes';
import { getReminderSettings } from '../services/preferences';
import { syncAllReminders } from '../services/reminders';
import { useI18n } from '../i18n';
import { useSession } from '../session/SessionContext';
import { colors, radius, spacing } from '../theme';
import { getWeekdayIndex, getWeekdayLabels, parseDateKey, timeToMinutes, toDateKey } from '../utils/date';

function defaultDraft(event, defaultDate) {
  const date = event?.date || defaultDate || toDateKey(new Date());
  const endDate = event?.endDate || date;
  const anchor = parseDateKey(date) || new Date();
  const repeat = event?.repeat || { type: 'none' };
  const type = event?.type || DEFAULT_EVENT_TYPE;
  return {
    title: event?.title || '',
    type,
    color: event?.color || getEventType(type).color,
    allDay: type !== 'exam' && Boolean(event?.allDay),
    date,
    endDate,
    start: event?.start || '08:00',
    end: event?.end || '09:00',
    location: event?.location || '',
    note: event?.note || '',
    reminderEnabled: Boolean(event?.reminder?.enabled),
    reminderLead: Number(event?.reminder?.leadMinutes) || DEFAULT_EVENT_LEAD,
    repeatType: repeat.type || 'none',
    weekdays:
      repeat.type === 'weekly' && Array.isArray(repeat.weekdays) && repeat.weekdays.length
        ? repeat.weekdays
        : [getWeekdayIndex(anchor)],
    monthDays:
      repeat.type === 'monthly' && Array.isArray(repeat.days) && repeat.days.length
        ? repeat.days
        : [anchor.getDate()],
  };
}

export default function EventEditorScreen({ visible, event, defaultDate, onClose, onSaved }) {
  const { t, locale } = useI18n();
  const { syncNow } = useSession();
  const [draft, setDraft] = useState(() => defaultDraft(event, defaultDate));
  // 只保留一个 picker：打开任意选择器都会替换掉上一个，从根上防止弹层叠加。
  const [picker, setPicker] = useState(null);

  const openPicker = (next) => {
    Keyboard.dismiss();
    setPicker(next);
  };
  const closePicker = () => setPicker(null);
  const weekdayLabels = getWeekdayLabels(locale);
  const selectedType = getEventType(draft.type);
  const isExam = draft.type === 'exam';

  useEffect(() => {
    if (visible) {
      setDraft(defaultDraft(event, defaultDate));
      setPicker(null);
    }
  }, [visible, event, defaultDate]);

  const patch = (key, value) => setDraft((current) => ({ ...current, [key]: value }));

  const toggleWeekday = (day) => {
    setDraft((current) => {
      const exists = current.weekdays.includes(day);
      const weekdays = exists
        ? current.weekdays.filter((item) => item !== day)
        : [...current.weekdays, day].sort((a, b) => a - b);
      return { ...current, weekdays };
    });
  };

  const toggleMonthDay = (day) => {
    setDraft((current) => {
      const exists = current.monthDays.includes(day);
      const monthDays = exists
        ? current.monthDays.filter((item) => item !== day)
        : [...current.monthDays, day].sort((a, b) => a - b);
      return { ...current, monthDays };
    });
  };

  const save = async (force = false) => {
    const title = draft.title.trim();
    if (!title) {
      Alert.alert(t('common.error'), t('event.invalidTitle'));
      return;
    }
    if (
      !parseDateKey(draft.date) ||
      !parseDateKey(draft.endDate) ||
      draft.endDate < draft.date
    ) {
      Alert.alert(t('common.error'), t('event.invalidDateRange'));
      return;
    }
    const allDay = isExam ? false : draft.allDay;
    if (!allDay) {
      if (
        timeToMinutes(draft.start) >= timeToMinutes(draft.end) &&
        draft.date === draft.endDate
      ) {
        Alert.alert(t('common.error'), t('event.invalidTime'));
        return;
      }
    }
    if (draft.repeatType === 'weekly' && draft.weekdays.length === 0) {
      Alert.alert(t('common.error'), t('event.invalidRepeat'));
      return;
    }
    if (draft.repeatType === 'monthly' && draft.monthDays.length === 0) {
      Alert.alert(t('common.error'), t('event.invalidRepeat'));
      return;
    }

    const dayAnchor = parseDateKey(draft.date);
    const reminderAt = allDay
      ? 0
      : dayAnchor.getTime() +
        (timeToMinutes(draft.start) - (Number(draft.reminderLead) || DEFAULT_EVENT_LEAD)) * 60000;
    if (!force && draft.reminderEnabled && !allDay && reminderAt <= Date.now() + 60000) {
      Alert.alert(t('event.reminderTooLateTitle'), t('event.reminderTooLateBody'), [
        { text: t('event.reminderTooLateBack'), style: 'cancel' },
        { text: t('event.reminderTooLateSave'), onPress: () => save(true) },
      ]);
      return;
    }

    const nextEvent = {
      id: event?.id || `personal-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title,
      type: draft.type,
      allDay,
      date: draft.date,
      endDate: draft.endDate,
      start: allDay ? null : draft.start,
      end: allDay ? null : draft.end,
      location: draft.location.trim(),
      note: draft.note.trim(),
      color: getEventType(draft.type).color,
      repeat:
        draft.repeatType === 'weekly'
          ? { type: 'weekly', weekdays: draft.weekdays }
          : draft.repeatType === 'monthly'
            ? { type: 'monthly', days: draft.monthDays }
            : draft.repeatType === 'yearly'
              ? { type: 'yearly' }
              : { type: 'none' },
      // 全天事件没有明确的"几点开始"，所以强制关掉提醒。
      reminder: {
        enabled: allDay ? false : Boolean(draft.reminderEnabled),
        leadMinutes: Number(draft.reminderLead) || DEFAULT_EVENT_LEAD,
      },
    };
    upsertUserEvent(nextEvent);
    // 保存后立即重排，避免只依赖 App 的防抖同步或服务器回包。
    syncAllReminders(getReminderSettings()).catch(() => {});
    onSaved?.(nextEvent);
    onClose?.();
    syncNow?.().catch(() => {});
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={() => (picker ? closePicker() : onClose?.())}
    >
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        <View style={styles.header}>
          <Pressable
            onPress={onClose}
            hitSlop={10}
            style={styles.headerButton}
            accessibilityRole="button"
            accessibilityLabel={t('common.close')}
          >
            <Ionicons name="close" size={24} color={colors.ink} />
          </Pressable>
          <Text style={styles.title}>
            {event ? t('event.editTitle') : t('event.newTitle')}
          </Text>
          <Pressable
            onPress={save}
            style={styles.saveButton}
            accessibilityRole="button"
            accessibilityLabel={t('common.save')}
          >
            <Text style={styles.saveText}>{t('common.save')}</Text>
          </Pressable>
        </View>

        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 24}
        >
          <ScrollView
            style={styles.flex}
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <Text style={styles.label}>{t('event.title')}</Text>
            <TextInput
              value={draft.title}
              onChangeText={(value) => patch('title', value)}
              style={styles.input}
              maxLength={60}
            />

            <Text style={styles.label}>{t('event.type')}</Text>
            <Pressable
              onPress={() => openPicker('type')}
              style={({ pressed }) => [styles.fieldButton, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel={t('event.type')}
            >
              <View style={styles.typeValue}>
                <Ionicons name={selectedType.icon} size={17} color={selectedType.color} />
                <Text style={styles.fieldValue}>{t(selectedType.labelKey)}</Text>
              </View>
              <Ionicons name="chevron-down" size={18} color={colors.muted} />
            </Pressable>

            <View style={styles.switchRow}>
              <Text style={styles.switchLabel}>{t('event.allDay')}</Text>
              <Switch
                value={isExam ? false : draft.allDay}
                onValueChange={(value) => patch('allDay', isExam ? false : value)}
                disabled={isExam}
                accessibilityState={{ disabled: isExam }}
                trackColor={{ false: colors.line, true: colors.accent }}
                thumbColor={colors.white}
              />
            </View>

            <View style={styles.timeRow}>
              <View style={styles.timeCol}>
                <Text style={styles.label}>{t('event.startDate')}</Text>
                <Pressable
                  onPress={() => openPicker('date-start')}
                  style={({ pressed }) => [styles.fieldButton, pressed && styles.pressed]}
                  accessibilityRole="button"
                  accessibilityLabel={t('event.startDate')}
                >
                  <Text style={styles.fieldValue}>{draft.date}</Text>
                  <Ionicons name="calendar-outline" size={18} color={colors.muted} />
                </Pressable>
              </View>
              <View style={styles.timeCol}>
                <Text style={styles.label}>{t('event.endDate')}</Text>
                <Pressable
                  onPress={() => openPicker('date-end')}
                  style={({ pressed }) => [styles.fieldButton, pressed && styles.pressed]}
                  accessibilityRole="button"
                  accessibilityLabel={t('event.endDate')}
                >
                  <Text style={styles.fieldValue}>{draft.endDate}</Text>
                  <Ionicons name="calendar-outline" size={18} color={colors.muted} />
                </Pressable>
              </View>
            </View>

            {!draft.allDay ? (
              <View style={styles.timeRow}>
                <View style={styles.timeCol}>
                  <Text style={styles.label}>{t('event.start')}</Text>
                  <Pressable
                    onPress={() => openPicker('time-start')}
                    style={({ pressed }) => [styles.fieldButton, pressed && styles.pressed]}
                    accessibilityRole="button"
                    accessibilityLabel={t('event.start')}
                  >
                    <Text style={styles.fieldValue}>{draft.start}</Text>
                    <Ionicons name="time-outline" size={18} color={colors.muted} />
                  </Pressable>
                </View>
                <View style={styles.timeCol}>
                  <Text style={styles.label}>{t('event.end')}</Text>
                  <Pressable
                    onPress={() => openPicker('time-end')}
                    style={({ pressed }) => [styles.fieldButton, pressed && styles.pressed]}
                    accessibilityRole="button"
                    accessibilityLabel={t('event.end')}
                  >
                    <Text style={styles.fieldValue}>{draft.end}</Text>
                    <Ionicons name="time-outline" size={18} color={colors.muted} />
                  </Pressable>
                </View>
              </View>
            ) : null}

            {!draft.allDay ? (
              <>
                <View style={styles.switchRow}>
                  <Text style={styles.switchLabel}>{t('event.reminderSwitch')}</Text>
                  <Switch
                    value={draft.reminderEnabled}
                    onValueChange={(value) => patch('reminderEnabled', value)}
                    trackColor={{ false: colors.line, true: colors.accent }}
                    thumbColor={colors.white}
                  />
                </View>
                {draft.reminderEnabled ? (
                  <Pressable
                    onPress={() => openPicker('reminder-lead')}
                    style={({ pressed }) => [styles.fieldButton, pressed && styles.pressed]}
                    accessibilityRole="button"
                    accessibilityLabel={t('reminder.lead')}
                  >
                    <Text style={styles.fieldValue}>
                      {t('reminder.minutes', { n: draft.reminderLead })}
                    </Text>
                    <Ionicons name="alarm-outline" size={18} color={colors.muted} />
                  </Pressable>
                ) : null}
              </>
            ) : null}

            <Text style={styles.label}>{t('event.repeat')}</Text>
            <View style={styles.segment}>
              {[
                ['none', t('event.repeatNone')],
                ['weekly', t('event.repeatWeekly')],
                ['monthly', t('event.repeatMonthly')],
                ['yearly', t('event.repeatYearly')],
              ].map(([value, label]) => (
                <Pressable
                  key={value}
                  onPress={() => patch('repeatType', value)}
                  style={[styles.segmentItem, draft.repeatType === value && styles.segmentActive]}
                >
                  <Text
                    style={[
                      styles.segmentText,
                      draft.repeatType === value && styles.segmentTextActive,
                    ]}
                  >
                    {label}
                  </Text>
                </Pressable>
              ))}
            </View>

            {draft.repeatType === 'weekly' ? (
              <View style={styles.chips}>
                {weekdayLabels.map((label, index) => {
                  const day = index + 1;
                  const active = draft.weekdays.includes(day);
                  return (
                    <Pressable
                      key={`weekday-${day}`}
                      onPress={() => toggleWeekday(day)}
                      style={[styles.chip, active && styles.chipActive]}
                    >
                      <Text style={[styles.chipText, active && styles.chipTextActive]}>
                        {label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            ) : null}

            {draft.repeatType === 'monthly' ? (
              <View style={styles.chips}>
                {Array.from({ length: 31 }, (_, index) => index + 1).map((day) => {
                  const active = draft.monthDays.includes(day);
                  return (
                    <Pressable
                      key={`monthday-${day}`}
                      onPress={() => toggleMonthDay(day)}
                      style={[styles.dayChip, active && styles.chipActive]}
                    >
                      <Text style={[styles.chipText, active && styles.chipTextActive]}>
                        {day}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            ) : null}

            <Text style={styles.label}>{t('event.location')}</Text>
            <TextInput
              value={draft.location}
              onChangeText={(value) => patch('location', value)}
              placeholder={t('event.locationPlaceholder')}
              placeholderTextColor={colors.faint}
              style={styles.input}
              maxLength={60}
            />

            <Text style={styles.label}>{t('event.note')}</Text>
            <TextInput
              value={draft.note}
              onChangeText={(value) => patch('note', value)}
              placeholder={t('event.notePlaceholder')}
              placeholderTextColor={colors.faint}
              style={[styles.input, styles.noteInput]}
              multiline
              maxLength={200}
            />
          </ScrollView>
        </KeyboardAvoidingView>

        <CalendarPickerModal
          visible={picker === 'date-start' || picker === 'date-end'}
          value={picker === 'date-end' ? draft.endDate : draft.date}
          title={picker === 'date-end' ? t('event.endDate') : t('event.startDate')}
          onClose={closePicker}
          onSelect={(value) => {
            setDraft((current) =>
              picker === 'date-end'
                ? { ...current, endDate: value < current.date ? current.date : value }
                : {
                    ...current,
                    date: value,
                    endDate: current.endDate < value ? value : current.endDate,
                  },
            );
            closePicker();
          }}
        />

        <TimeWheelModal
          visible={picker === 'time-start' || picker === 'time-end'}
          value={picker === 'time-end' ? draft.end : draft.start}
          title={picker === 'time-end' ? t('event.end') : t('event.start')}
          onClose={closePicker}
          onSelect={(value) => {
            setDraft((current) => ({
              ...current,
              [picker === 'time-end' ? 'end' : 'start']: value,
            }));
            closePicker();
          }}
        />

        <TypePickerModal
          visible={picker === 'type'}
          value={draft.type}
          onClose={closePicker}
          onSelect={(typeId) => {
            setDraft((current) => ({
              ...current,
              type: typeId,
              color: getEventType(typeId).color,
              allDay: typeId === 'exam' ? false : current.allDay,
            }));
            closePicker();
          }}
        />

        <LeadPickerModal
          visible={picker === 'reminder-lead'}
          value={draft.reminderLead}
          title={t('reminder.leadTitle')}
          onClose={closePicker}
          onSelect={(minutes) => {
            setDraft((current) => ({ ...current, reminderLead: minutes }));
            closePicker();
          }}
        />
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  header: {
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
  },
  headerButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, textAlign: 'center', fontSize: 17, fontWeight: '800', color: colors.ink },
  saveButton: {
    minWidth: 60,
    height: 34,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    backgroundColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveText: { color: colors.white, fontSize: 13, fontWeight: '800' },
  content: { paddingHorizontal: spacing.xl, paddingBottom: 180 },
  label: {
    color: colors.muted,
    fontSize: 11.5,
    fontWeight: '700',
    marginTop: 8,
    marginBottom: 6,
    marginLeft: 4,
  },
  input: {
    minHeight: 44,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: colors.ink,
  },
  fieldButton: {
    minHeight: 44,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  fieldValue: {
    color: colors.ink,
    fontSize: 14,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  pressed: { opacity: 0.6 },
  noteInput: { minHeight: 80, textAlignVertical: 'top' },
  switchRow: {
    marginTop: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
  },
  typeValue: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  switchLabel: { color: colors.ink, fontSize: 14, fontWeight: '600', marginBottom: 6 },
  timeRow: { flexDirection: 'row', gap: 12 },
  timeCol: { flex: 1 },
  segment: {
    flexDirection: 'row',
    padding: 4,
    borderRadius: radius.md,
    backgroundColor: '#EFECE5',
    gap: 4,
  },
  segmentItem: {
    flex: 1,
    height: 36,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentActive: { backgroundColor: colors.surface },
  segmentText: { color: colors.muted, fontSize: 12.5, fontWeight: '700' },
  segmentTextActive: { color: colors.ink },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
  chip: {
    minWidth: 38,
    height: 32,
    paddingHorizontal: 10,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayChip: {
    width: 34,
    height: 32,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipActive: { backgroundColor: colors.accentSoft, borderColor: colors.accent },
  chipText: { color: colors.muted, fontSize: 12, fontWeight: '700' },
  chipTextActive: { color: colors.accent },
});
