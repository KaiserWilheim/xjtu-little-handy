import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import {
  Alert,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { TOTAL_WEEKS } from '../config';
import {
  buildAddChange,
  buildCourseChange,
  buildCourseDraft,
  buildDeleteChange,
  getCourseRows,
  makeLocalCourseId,
  normalizeArrangement,
  replaceCourseChanges,
  restoreCourse,
} from '../data/courseEdits';
import { useScheduleRevision } from '../data/schedule';
import { useI18n } from '../i18n';
import { useSession } from '../session/SessionContext';
import { colors, radius, spacing } from '../theme';
import { formatWeeks, getWeekdayLabels } from '../utils/date';

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function blankArrangement() {
  return {
    day: 1,
    start: 1,
    end: 2,
    week: Array.from({ length: TOTAL_WEEKS }, (_, index) => index + 1),
    place: '',
  };
}

function summarize(course, labels, locale) {
  const arrangements = Array.isArray(course.arrangements) ? course.arrangements : [];
  return arrangements
    .map((item) => {
      const label = labels[(item.day || 1) - 1] || '';
      const day = locale === 'en' ? label : '周' + label;
      return [day, item.start + '-' + item.end, formatWeeks(item.week, locale), item.place]
        .filter(Boolean)
        .join(' ');
    })
    .join(' · ');
}

function WeekChip({ active, label, onPress }) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.weekChip,
        active && styles.weekChipActive,
        pressed && styles.pressed,
      ]}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
    >
      <Text style={[styles.weekChipText, active && styles.weekChipTextActive]}>{label}</Text>
    </Pressable>
  );
}

function Stepper({ label, value, onChange }) {
  return (
    <View style={styles.stepper}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <View style={styles.stepperControls}>
        <Pressable
          onPress={() => onChange(Math.max(1, value - 1))}
          hitSlop={8}
          style={({ pressed }) => [styles.stepButton, pressed && styles.pressed]}
          accessibilityRole="button"
        >
          <Ionicons name="remove" size={16} color={colors.ink} />
        </Pressable>
        <Text style={styles.stepValue}>{value}</Text>
        <Pressable
          onPress={() => onChange(Math.min(10, value + 1))}
          hitSlop={8}
          style={({ pressed }) => [styles.stepButton, pressed && styles.pressed]}
          accessibilityRole="button"
        >
          <Ionicons name="add" size={16} color={colors.ink} />
        </Pressable>
      </View>
    </View>
  );
}

export default function CourseEditorScreen({ onClose }) {
  const { t, locale } = useI18n();
  const { syncNow } = useSession();
  useScheduleRevision();
  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);
  const labels = getWeekdayLabels(locale);
  const rows = getCourseRows();
  const weeks = Array.from({ length: TOTAL_WEEKS }, (_, index) => index + 1);

  const sync = () => {
    try {
      const pending = syncNow?.();
      if (pending && typeof pending.catch === 'function') pending.catch(() => {});
    } catch {
      // 同步失败不阻塞本地编辑；下次登录/刷新以服务器为准。
    }
  };

  const confirmRestore = (course) => {
    if (!course) return;
    Alert.alert(t('timetable.restoreOfficial'), t('timetable.restoreOfficialBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.confirm'),
        style: 'destructive',
        onPress: () => {
          restoreCourse(course.id);
          setEditing(null);
          sync();
        },
      },
    ]);
  };

  const openNew = () => {
    setEditing({
      official: null,
      draft: {
        id: makeLocalCourseId(),
        name: '',
        teacher: '',
        arrangements: [blankArrangement()],
      },
    });
  };

  const openRow = (row) => {
    if (row.deleted) {
      confirmRestore(row.official);
      return;
    }
    if (row.official) {
      const draft = buildCourseDraft(row.official);
      if (!draft) {
        Alert.alert(t('common.error'), t('timetable.invalidCourse'));
        return;
      }
      setEditing({ official: row.official, draft: clone(draft) });
    } else {
      setEditing({ official: null, draft: clone(row.course) });
    }
  };

  const patchDraft = (key, value) => {
    setEditing((current) =>
      current ? { ...current, draft: { ...current.draft, [key]: value } } : current,
    );
  };

  const patchArrangement = (index, patch) => {
    setEditing((current) => {
      if (!current) return current;
      const arrangements = current.draft.arrangements.map((item, itemIndex) =>
        itemIndex === index ? { ...item, ...patch } : item,
      );
      const target = arrangements[index];
      if (!target) return current;
      if (target.start > target.end) {
        if (patch.start !== undefined) target.end = target.start;
        else target.start = target.end;
      }
      return { ...current, draft: { ...current.draft, arrangements } };
    });
  };

  const toggleWeek = (index, week) => {
    const current = editing?.draft.arrangements[index];
    if (!current) return;
    const selected = Array.isArray(current.week) ? current.week : [];
    const next = selected.includes(week)
      ? selected.filter((item) => item !== week)
      : [...selected, week].sort((left, right) => left - right);
    patchArrangement(index, { week: next });
  };

  const setAllWeeks = (index, all) => {
    patchArrangement(index, { week: all ? weeks : [] });
  };

  const addArrangement = () => {
    setEditing((current) =>
      current
        ? {
            ...current,
            draft: {
              ...current.draft,
              arrangements: [...current.draft.arrangements, blankArrangement()],
            },
          }
        : current,
    );
  };

  const removeArrangement = (index) => {
    setEditing((current) =>
      current
        ? {
            ...current,
            draft: {
              ...current.draft,
              arrangements: current.draft.arrangements.filter(
                (_, itemIndex) => itemIndex !== index,
              ),
            },
          }
        : current,
    );
  };

  const save = () => {
    if (saving || !editing) return;
    Keyboard.dismiss();
    const name = String(editing.draft.name || '').trim();
    if (!name) {
      Alert.alert(t('common.error'), t('timetable.invalidCourse'));
      return;
    }
    const arrangements = (editing.draft.arrangements || []).map(normalizeArrangement);
    if (!arrangements.length || arrangements.some((item) => !item.week.length)) {
      Alert.alert(t('common.error'), t('timetable.invalidArrangement'));
      return;
    }
    const draft = {
      ...editing.draft,
      name,
      teacher: String(editing.draft.teacher || '').trim(),
      arrangements,
    };
    const nextChanges = editing.official
      ? [buildCourseChange(editing.official, draft)].filter(Boolean)
      : [buildAddChange(draft)];
    if (!nextChanges.length) {
      setEditing(null);
      return;
    }
    setSaving(true);
    replaceCourseChanges(draft.id, nextChanges);
    setEditing(null);
    setSaving(false);
    sync();
  };

  const confirmDelete = () => {
    if (!editing) return;
    const courseName = String(editing.draft.name || '').trim() || t('timetable.addCourse');
    Alert.alert(
      t('timetable.deleteCourse'),
      t('timetable.deleteCourseBody', { course: courseName }),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('common.confirm'),
          style: 'destructive',
          onPress: () => {
            const nextChanges = editing.official ? [buildDeleteChange(editing.official)] : [];
            replaceCourseChanges(editing.draft.id, nextChanges);
            setEditing(null);
            sync();
          },
        },
      ],
    );
  };

  if (editing) {
    const draft = editing.draft;
    return (
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={styles.header}>
            <Pressable
              onPress={() => setEditing(null)}
              hitSlop={8}
              style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel={t('common.cancel')}
            >
              <Ionicons name="chevron-back" size={24} color={colors.ink} />
            </Pressable>
            <Text style={styles.headerTitle}>
              {editing.official ? t('timetable.editCourse') : t('timetable.addCourse')}
            </Text>
            <Pressable
              onPress={save}
              disabled={saving}
              hitSlop={8}
              style={({ pressed }) => [styles.saveButton, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel={t('common.save')}
            >
              <Text style={styles.saveText}>{t('common.save')}</Text>
            </Pressable>
          </View>

          <ScrollView
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <Text style={styles.fieldLabel}>{t('timetable.courseName')}</Text>
            <TextInput
              value={draft.name || ''}
              onChangeText={(value) => patchDraft('name', value)}
              style={styles.input}
              placeholder={t('timetable.courseName')}
              placeholderTextColor={colors.faint}
            />

            <Text style={styles.fieldLabel}>{t('timetable.teacher')}</Text>
            <TextInput
              value={draft.teacher || ''}
              onChangeText={(value) => patchDraft('teacher', value)}
              style={styles.input}
              placeholder={t('timetable.teacher')}
              placeholderTextColor={colors.faint}
            />

            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>{t('timetable.arrangements')}</Text>
              <Pressable
                onPress={addArrangement}
                hitSlop={8}
                style={({ pressed }) => [pressed && styles.pressed]}
                accessibilityRole="button"
                accessibilityLabel={t('timetable.addArrangement')}
              >
                <Text style={styles.link}>{t('timetable.addArrangement')}</Text>
              </Pressable>
            </View>

            {(draft.arrangements || []).map((arrangement, index) => (
              <View key={index} style={styles.arrangementCard}>
                <View style={styles.arrangementHeader}>
                  <Pressable
                    onPress={() => removeArrangement(index)}
                    hitSlop={8}
                    style={({ pressed }) => [styles.removeButton, pressed && styles.pressed]}
                    accessibilityRole="button"
                    accessibilityLabel={t('timetable.removeArrangement')}
                  >
                    <Ionicons name="trash-outline" size={18} color={colors.danger} />
                  </Pressable>
                </View>

                <Text style={styles.fieldLabel}>{t('timetable.weekdays')}</Text>
                <View style={styles.chipRow}>
                  {labels.map((label, dayIndex) => {
                    const day = dayIndex + 1;
                    return (
                      <Pressable
                        key={day}
                        onPress={() => patchArrangement(index, { day })}
                        style={({ pressed }) => [
                          styles.dayChip,
                          arrangement.day === day && styles.dayChipActive,
                          pressed && styles.pressed,
                        ]}
                        accessibilityRole="button"
                        accessibilityState={{ selected: arrangement.day === day }}
                      >
                        <Text
                          style={[
                            styles.dayChipText,
                            arrangement.day === day && styles.dayChipTextActive,
                          ]}
                        >
                          {label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                <View style={styles.stepperRow}>
                  <Stepper
                    label={t('timetable.startPeriod')}
                    value={arrangement.start}
                    onChange={(value) => patchArrangement(index, { start: value })}
                  />
                  <Stepper
                    label={t('timetable.endPeriod')}
                    value={arrangement.end}
                    onChange={(value) => patchArrangement(index, { end: value })}
                  />
                </View>

                <View style={styles.weeksHeader}>
                  <Text style={styles.fieldLabel}>{t('timetable.weeks')}</Text>
                  <View style={styles.weeksActions}>
                    <Pressable onPress={() => setAllWeeks(index, true)} hitSlop={6}>
                      <Text style={styles.linkSmall}>{t('timetable.selectAll')}</Text>
                    </Pressable>
                    <Pressable onPress={() => setAllWeeks(index, false)} hitSlop={6}>
                      <Text style={styles.linkSmall}>{t('timetable.clearAll')}</Text>
                    </Pressable>
                  </View>
                </View>
                <View style={styles.weekGrid}>
                  {weeks.map((week) => (
                    <WeekChip
                      key={week}
                      active={(arrangement.week || []).includes(week)}
                      label={String(week)}
                      onPress={() => toggleWeek(index, week)}
                    />
                  ))}
                </View>

                <TextInput
                  value={arrangement.place || ''}
                  onChangeText={(value) => patchArrangement(index, { place: value })}
                  style={styles.input}
                  placeholder={t('schedule.location')}
                  placeholderTextColor={colors.faint}
                />
              </View>
            ))}

            <View style={styles.footerActions}>
              {editing.official ? (
                <Pressable
                  onPress={() => confirmRestore(editing.official)}
                  style={({ pressed }) => [pressed && styles.pressed]}
                  accessibilityRole="button"
                >
                  <Text style={styles.restoreText}>{t('timetable.restoreOfficial')}</Text>
                </Pressable>
              ) : null}
              <Pressable
                onPress={confirmDelete}
                style={({ pressed }) => [pressed && styles.pressed]}
                accessibilityRole="button"
              >
                <Text style={styles.deleteText}>{t('timetable.deleteCourse')}</Text>
              </Pressable>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <Pressable
          onPress={onClose}
          hitSlop={8}
          style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel={t('common.close')}
        >
          <Ionicons name="close" size={24} color={colors.ink} />
        </Pressable>
        <Text style={styles.headerTitle}>{t('timetable.manageCourses')}</Text>
        <View style={styles.headerSpacer} />
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <Pressable
          onPress={openNew}
          style={({ pressed }) => [styles.addRow, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel={t('timetable.addCourse')}
        >
          <Ionicons name="add-circle-outline" size={22} color={colors.accent} />
          <Text style={styles.addText}>{t('timetable.addCourse')}</Text>
        </Pressable>

        {rows.map((row) => {
          const badge = row.deleted
            ? t('timetable.deleted')
            : row.custom
              ? t('timetable.custom')
              : row.modified
                ? t('timetable.modified')
                : null;
          return (
            <Pressable
              key={row.key}
              onPress={() => openRow(row)}
              style={({ pressed }) => [styles.courseCard, pressed && styles.pressed]}
              accessibilityRole="button"
            >
              <View style={styles.courseCardBody}>
                <View style={styles.courseNameRow}>
                  <Text
                    style={[styles.courseName, row.deleted && styles.deletedName]}
                    numberOfLines={1}
                  >
                    {row.course.name}
                  </Text>
                  {badge ? (
                    <View
                      style={[
                        styles.badge,
                        row.deleted && styles.badgeDeleted,
                        row.custom && styles.badgeCustom,
                      ]}
                    >
                      <Text
                        style={[
                          styles.badgeText,
                          row.custom && styles.badgeTextCustom,
                          row.deleted && styles.badgeTextDeleted,
                        ]}
                      >
                        {badge}
                      </Text>
                    </View>
                  ) : null}
                </View>
                {row.course.teacher ? (
                  <Text style={styles.courseMeta}>{row.course.teacher}</Text>
                ) : null}
                {summarize(row.course, labels, locale) ? (
                  <Text style={styles.courseMeta} numberOfLines={2}>
                    {summarize(row.course, labels, locale)}
                  </Text>
                ) : null}
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.faint} />
            </Pressable>
          );
        })}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  flex: {
    flex: 1,
  },
  header: {
    minHeight: 54,
    paddingHorizontal: spacing.xl,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerTitle: {
    color: colors.ink,
    fontSize: 18,
    fontWeight: '800',
  },
  headerSpacer: {
    width: 32,
  },
  iconButton: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveButton: {
    minWidth: 44,
    height: 32,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  saveText: {
    color: colors.accent,
    fontSize: 15,
    fontWeight: '700',
  },
  content: {
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.xxl,
  },
  addRow: {
    minHeight: 52,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    borderStyle: 'dashed',
    backgroundColor: colors.surface,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    marginBottom: spacing.md,
  },
  addText: {
    color: colors.accent,
    fontSize: 15,
    fontWeight: '700',
    marginLeft: spacing.sm,
  },
  courseCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    marginBottom: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
  },
  courseCardBody: {
    flex: 1,
    marginRight: spacing.sm,
  },
  courseNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  courseName: {
    color: colors.ink,
    fontSize: 16,
    fontWeight: '700',
    flexShrink: 1,
  },
  deletedName: {
    color: colors.muted,
    textDecorationLine: 'line-through',
  },
  courseMeta: {
    color: colors.muted,
    fontSize: 12,
    lineHeight: 18,
    marginTop: 3,
  },
  badge: {
    marginLeft: spacing.sm,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.pill,
    backgroundColor: colors.accentSoft,
  },
  badgeCustom: {
    backgroundColor: '#FFF1F6',
  },
  badgeDeleted: {
    backgroundColor: colors.surfaceMuted,
  },
  badgeText: {
    color: colors.accent,
    fontSize: 10,
    fontWeight: '700',
  },
  badgeTextCustom: {
    color: colors.personal,
  },
  badgeTextDeleted: {
    color: colors.faint,
  },
  fieldLabel: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: '700',
    marginTop: spacing.lg,
    marginBottom: spacing.xs,
  },
  input: {
    minHeight: 46,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    paddingHorizontal: spacing.md,
    color: colors.ink,
    fontSize: 15,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.xl,
  },
  sectionTitle: {
    color: colors.ink,
    fontSize: 16,
    fontWeight: '800',
  },
  link: {
    color: colors.accent,
    fontSize: 13,
    fontWeight: '700',
  },
  linkSmall: {
    color: colors.accent,
    fontSize: 12,
    fontWeight: '700',
    marginLeft: spacing.md,
  },
  arrangementCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    marginTop: spacing.md,
  },
  arrangementHeader: {
    alignItems: 'flex-end',
  },
  removeButton: {
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  dayChip: {
    minWidth: 34,
    height: 32,
    paddingHorizontal: 8,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayChipActive: {
    backgroundColor: colors.accent,
    borderColor: colors.accent,
  },
  dayChipText: {
    color: colors.ink,
    fontSize: 12,
    fontWeight: '600',
  },
  dayChipTextActive: {
    color: colors.white,
  },
  stepperRow: {
    flexDirection: 'row',
    gap: spacing.xl,
  },
  stepper: {
    flex: 1,
  },
  stepperControls: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: spacing.xs,
  },
  stepButton: {
    width: 30,
    height: 30,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepValue: {
    minWidth: 30,
    textAlign: 'center',
    color: colors.ink,
    fontSize: 14,
    fontWeight: '700',
  },
  weeksHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  weeksActions: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: spacing.lg,
  },
  weekGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 4,
    marginBottom: 8,
  },
  weekChip: {
    width: 34,
    height: 30,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  weekChipActive: {
    backgroundColor: colors.accentSoft,
    borderColor: colors.accent,
  },
  weekChipText: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: '600',
  },
  weekChipTextActive: {
    color: colors.accent,
    fontWeight: '800',
  },
  footerActions: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: spacing.xl,
  },
  restoreText: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: '600',
  },
  deleteText: {
    color: colors.danger,
    fontSize: 13,
    fontWeight: '600',
  },
  pressed: {
    opacity: 0.7,
  },
});
