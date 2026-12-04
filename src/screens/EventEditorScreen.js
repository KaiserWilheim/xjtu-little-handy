import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import {
  Alert,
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
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import CalendarPickerModal from '../components/CalendarPickerModal';
import TimeWheelModal from '../components/TimeWheelModal';
import { upsertUserEvent } from '../data/schedule';
import { DEFAULT_EVENT_TYPE, EVENT_TYPES, getEventType } from '../data/eventTypes';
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
    allDay: Boolean(event?.allDay),
    date,
    endDate,
    start: event?.start || '08:00',
    end: event?.end || '09:00',
    location: event?.location || '',
    note: event?.note || '',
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
  const insets = useSafeAreaInsets();
  const [draft, setDraft] = useState(() => defaultDraft(event, defaultDate));
  const [datePicker, setDatePicker] = useState(null);
  const [timePicker, setTimePicker] = useState(null);
  const [typePickerOpen, setTypePickerOpen] = useState(false);
  const weekdayLabels = getWeekdayLabels(locale);
  const selectedType = getEventType(draft.type);

  useEffect(() => {
    if (visible) {
      setDraft(defaultDraft(event, defaultDate));
      setDatePicker(null);
      setTimePicker(null);
      setTypePickerOpen(false);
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

  const save = async () => {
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
    if (!draft.allDay) {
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

    const nextEvent = {
      id: event?.id || `personal-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title,
      type: draft.type,
      allDay: draft.allDay,
      date: draft.date,
      endDate: draft.endDate,
      start: draft.allDay ? null : draft.start,
      end: draft.allDay ? null : draft.end,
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
    };
    upsertUserEvent(nextEvent);
    onSaved?.(nextEvent);
    onClose?.();
    syncNow?.().catch(() => {});
  };

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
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
              placeholder={t('event.titlePlaceholder')}
              placeholderTextColor={colors.faint}
              style={styles.input}
              maxLength={60}
            />

            <Text style={styles.label}>{t('event.type')}</Text>
            <Pressable
              onPress={() => setTypePickerOpen(true)}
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
                value={draft.allDay}
                onValueChange={(value) => patch('allDay', value)}
                trackColor={{ false: colors.line, true: colors.accent }}
                thumbColor={colors.white}
              />
            </View>

            <Text style={styles.label}>{t('event.startDate')}</Text>
            <Pressable
              onPress={() => setDatePicker('start')}
              style={({ pressed }) => [styles.fieldButton, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel={t('event.startDate')}
            >
              <Text style={styles.fieldValue}>{draft.date}</Text>
              <Ionicons name="calendar-outline" size={18} color={colors.muted} />
            </Pressable>

            <Text style={styles.label}>{t('event.endDate')}</Text>
            <Pressable
              onPress={() => setDatePicker('end')}
              style={({ pressed }) => [styles.fieldButton, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel={t('event.endDate')}
            >
              <Text style={styles.fieldValue}>{draft.endDate}</Text>
              <Ionicons name="calendar-outline" size={18} color={colors.muted} />
            </Pressable>

            {!draft.allDay ? (
              <View style={styles.timeRow}>
                <View style={styles.timeCol}>
                  <Text style={styles.label}>{t('event.start')}</Text>
                  <Pressable
                    onPress={() => setTimePicker('start')}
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
                    onPress={() => setTimePicker('end')}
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
          visible={datePicker !== null}
          value={datePicker === 'end' ? draft.endDate : draft.date}
          title={datePicker === 'end' ? t('event.endDate') : t('event.startDate')}
          onClose={() => setDatePicker(null)}
          onSelect={(value) => {
            setDraft((current) =>
              datePicker === 'end'
                ? { ...current, endDate: value < current.date ? current.date : value }
                : {
                    ...current,
                    date: value,
                    endDate: current.endDate < value ? value : current.endDate,
                  },
            );
            setDatePicker(null);
          }}
        />

        <TimeWheelModal
          visible={timePicker !== null}
          value={timePicker === 'end' ? draft.end : draft.start}
          title={timePicker === 'end' ? t('event.end') : t('event.start')}
          onClose={() => setTimePicker(null)}
          onSelect={(value) => {
            setDraft((current) => ({
              ...current,
              [timePicker === 'end' ? 'end' : 'start']: value,
            }));
            setTimePicker(null);
          }}
        />

        {typePickerOpen ? (
          <View style={styles.typeOverlay}>
            <Pressable
              style={StyleSheet.absoluteFill}
              onPress={() => setTypePickerOpen(false)}
            />
            <View
              style={[
                styles.typeSheet,
                { paddingBottom: Math.max(insets.bottom, 16) },
              ]}
            >
              <Text style={styles.typeSheetTitle}>{t('event.type')}</Text>
              <ScrollView showsVerticalScrollIndicator={false} style={styles.typeScroll}>
                {EVENT_TYPES.map((type) => {
                  const active = draft.type === type.id;
                  return (
                    <Pressable
                      key={type.id}
                      onPress={() => {
                        setDraft((current) => ({
                          ...current,
                          type: type.id,
                          color: type.color,
                        }));
                        setTypePickerOpen(false);
                      }}
                      style={[styles.typeRow, active && styles.typeRowActive]}
                    >
                      <View
                        style={[
                          styles.typeRowIcon,
                          { backgroundColor: `${type.color}1A` },
                        ]}
                      >
                        <Ionicons name={type.icon} size={18} color={type.color} />
                      </View>
                      <Text style={styles.typeRowText}>{t(type.labelKey)}</Text>
                      {active ? (
                        <Ionicons name="checkmark" size={19} color={colors.accent} />
                      ) : null}
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>
          </View>
        ) : null}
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
    marginTop: 16,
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
  typeOverlay: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(20, 22, 26, 0.34)',
    zIndex: 50,
    elevation: 50,
  },
  typeSheet: {
    backgroundColor: colors.bg,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: spacing.xl,
    paddingTop: 14,
    maxHeight: '72%',
  },
  typeSheetTitle: {
    textAlign: 'center',
    color: colors.ink,
    fontSize: 17,
    fontWeight: '800',
    marginBottom: 6,
  },
  typeScroll: {
    marginTop: 4,
  },
  typeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 50,
    paddingHorizontal: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  typeRowActive: {
    backgroundColor: colors.accentSoft,
    borderRadius: 12,
    borderBottomColor: 'transparent',
  },
  typeRowIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  typeRowText: {
    flex: 1,
    color: colors.ink,
    fontSize: 14,
    fontWeight: '600',
  },
  switchLabel: { color: colors.ink, fontSize: 14, fontWeight: '600' },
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
