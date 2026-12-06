import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  FlatList,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import WeekSlider from '../components/WeekSlider';
import CourseEditorScreen from './CourseEditorScreen';
import TimetableSettingsScreen from './TimetableSettingsScreen';
import { TIMETABLE_BACKGROUND_KEY, TOTAL_WEEKS } from '../config';
import { getWeekCourses, getWeekExamEntries, useScheduleRevision } from '../data/schedule';
import { useI18n } from '../i18n';
import { colors, radius, spacing } from '../theme';
import {
  formatWeekRange,
  formatWeeks,
  getWeekDates,
  getWeekdayLabels,
  getPeriodSchedule,
  getWeekNumber,
  getWeekStartDate,
  isSameDay,
  PERIOD_TIMES,
} from '../utils/date';

const TIME_AXIS_WIDTH = 42;
const ROW_HEIGHT = 72;
const H_PADDING = 16;

export default function TimetableScreen() {
  const { t, locale } = useI18n();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const revision = useScheduleRevision();
  const today = useMemo(() => new Date(), []);
  const currentWeek = useMemo(() => {
    const value = getWeekNumber(today);
    return Math.min(Math.max(value, 1), TOTAL_WEEKS);
  }, [today]);

  const [compact, setCompact] = useState(false);
  const [backgroundUri, setBackgroundUri] = useState(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsPageOpen, setSettingsPageOpen] = useState(false);
  const [courseEditorOpen, setCourseEditorOpen] = useState(false);
  const [gridViewportHeight, setGridViewportHeight] = useState(0);
  const [pagerHeight, setPagerHeight] = useState(0);
  const [viewedWeek, setViewedWeek] = useState(currentWeek);
  const [initialWeek, setInitialWeek] = useState(currentWeek);
  const [pagerKey, setPagerKey] = useState(0);
  const [previewWeek, setPreviewWeek] = useState(null);
  const viewedWeekRef = useRef(currentWeek);
  const scrollTimer = useRef(null);
  const lastOffsetRef = useRef(0);
  const scrollReadyRef = useRef(true);

  const weeks = useMemo(
    () => Array.from({ length: TOTAL_WEEKS }, (_, index) => index + 1),
    [],
  );
  const coursesByWeek = useMemo(() => {
    const map = {};
    for (const week of weeks) map[week] = getWeekCourses(week);
    return map;
  }, [revision, weeks]);
  const examsByWeek = useMemo(() => {
    const map = {};
    for (const week of weeks) map[week] = getWeekExamEntries(week);
    return map;
  }, [revision, weeks]);

  useEffect(() => {
    if (currentWeek === viewedWeekRef.current) return;
    viewedWeekRef.current = currentWeek;
    setViewedWeek(currentWeek);
    setInitialWeek(currentWeek);
    setPagerKey((value) => value + 1);
  }, [currentWeek]);

  // 关闭弹层后 FlatList 会重新挂载；给初始滚动一点时间，期间忽略 onScroll，
  // 避免它把 viewedWeek 误判成第 1 周。
  useEffect(() => {
    scrollReadyRef.current = false;
    const timer = setTimeout(() => {
      scrollReadyRef.current = true;
    }, 600);
    return () => clearTimeout(timer);
  }, [pagerKey]);

  const weekdayLabels = getWeekdayLabels(locale);
  const isCurrentWeek = viewedWeek === currentWeek;

  const gridWidth = Math.max(width - H_PADDING * 2 - TIME_AXIS_WIDTH, 280);
  const colWidth = gridWidth / 7;

  // 每个节次至少 72pt；屏幕足够高时把 10 行铺满可视区域。
  // 14pt 是 gridScrollContent 的底部留白，避免铺满后多出一点点滚动。
  const rowHeight = Math.max(
    ROW_HEIGHT,
    gridViewportHeight > 0
      ? Math.floor((gridViewportHeight - 14) / PERIOD_TIMES.length)
      : ROW_HEIGHT,
  );
  const gridHeight = rowHeight * PERIOD_TIMES.length;

  // 紧凑标题以“每行正好 3 个汉字”为基准，向下吸附到 0.5。
  // 其余字号按你的顺序依次减 1。
  const fontSizes = useMemo(() => {
    // course block: width = colWidth - 4, paddingHorizontal = 4 each side.
    const contentWidth = Math.max(colWidth - 12, 24);
    const base = Math.floor((contentWidth / 3) * 2) / 2;
    return {
      compactTitle: base,
      detailedTitle: Math.max(base - 1, 6),
      compactLocation: Math.max(base - 2, 6),
      detailedLocation: Math.max(base - 3, 6),
      teacher: Math.max(base - 4, 6),
    };
  }, [colWidth]);

  useEffect(() => {
    let alive = true;
    AsyncStorage.getItem(TIMETABLE_BACKGROUND_KEY)
      .then((saved) => {
        if (alive && saved) setBackgroundUri(saved);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const pickBackground = async () => {
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        Alert.alert(t('timetable.background'), t('timetable.imagePermission'));
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.9,
      });
      if (!result.canceled && result.assets?.[0]?.uri) {
        const uri = result.assets[0].uri;
        setBackgroundUri(uri);
        await AsyncStorage.setItem(TIMETABLE_BACKGROUND_KEY, uri);
      }
    } catch {
      Alert.alert(t('timetable.background'), t('timetable.imageFailed'));
    }
  };

  const removeBackground = async () => {
    setBackgroundUri(null);
    try {
      await AsyncStorage.removeItem(TIMETABLE_BACKGROUND_KEY);
    } catch {
      // The image is already gone from this screen; persistence is best-effort.
    }
  };

  const closeSettings = () => {
    // 关闭时按当前查看周重建分页列表，避免部分平台把滚动位置重置到第 1 周。
    setInitialWeek(viewedWeekRef.current);
    setPagerKey((value) => value + 1);
    setSettingsOpen(false);
  };

  const openAdvancedSettings = () => {
    closeSettings();
    // 先关闭底部弹层，等它的关闭动画结束再打开全屏子页，避免两个 Modal 打架。
    setTimeout(() => setSettingsPageOpen(true), 180);
  };

  const handleCoursePress = (course) => {
    const detail = [
      `${t('timetable.periods')}：${t('timetable.periodValue', {
        start: course.startPeriod,
        end: course.endPeriod,
      })}`,
      `${t('timetable.teacher')}：${course.teacher || t('common.unknown')}`,
      `${t('timetable.courseWeeks')}：${formatWeeks(course.weeks, locale)}`,
      `${t('schedule.location')}：${course.location || t('schedule.noLocation')}`,
    ].join('\n');
    Alert.alert(course.title, detail, [{ text: t('common.close') }]);
  };

  const handleExamPress = (exam) => {
    const detail = [
      `${exam.start} – ${exam.end}`,
      exam.location ? `${t('schedule.location')}：${exam.location}` : null,
      exam.note ? `${t('schedule.note')}：${exam.note}` : null,
    ]
      .filter(Boolean)
      .join('\n');
    Alert.alert(exam.title, detail, [{ text: t('common.close') }]);
  };

  const goToWeek = (week) => {
    const next = Math.min(Math.max(Math.round(week), 1), TOTAL_WEEKS);
    // 滑块提交时直接重建分页列表并落到目标周。
    // 不做“边拖边滚动”，从根上避免滑块和课表互相拉扯。
    viewedWeekRef.current = next;
    setViewedWeek(next);
    setInitialWeek(next);
    setPagerKey((value) => value + 1);
    setPreviewWeek(null);
  };

  const handlePagerEnd = (event) => {
    if (scrollTimer.current) clearTimeout(scrollTimer.current);
    const next = Math.min(
      Math.max(Math.round(event.nativeEvent.contentOffset.x / width) + 1, 1),
      TOTAL_WEEKS,
    );
    if (next !== viewedWeekRef.current) {
      viewedWeekRef.current = next;
      setViewedWeek(next);
    }
  };

  // 用户手动滑周时，滚动停止 160ms 后才更新标题/滑块，
  // 不在拖动过程中每一帧都触发重渲染。
  const handlePagerScroll = (event) => {
    lastOffsetRef.current = event.nativeEvent.contentOffset.x;
    if (!scrollReadyRef.current) return;
    if (scrollTimer.current) clearTimeout(scrollTimer.current);
    scrollTimer.current = setTimeout(() => {
      const next = Math.min(
        Math.max(Math.round(lastOffsetRef.current / width) + 1, 1),
        TOTAL_WEEKS,
      );
      if (next !== viewedWeekRef.current) {
        viewedWeekRef.current = next;
        setViewedWeek(next);
      }
    }, 160);
  };

  useEffect(
    () => () => {
      clearTimeout(scrollTimer.current);
    },
    [],
  );

  return (
    <View style={styles.root}>
      {backgroundUri ? (
        <>
          <Image
            source={{ uri: backgroundUri }}
            style={StyleSheet.absoluteFill}
            resizeMode="cover"
          />
          <View style={[StyleSheet.absoluteFill, styles.scrim]} />
        </>
      ) : null}

      <SafeAreaView style={styles.safe} edges={['top']}>
        <View style={styles.page}>
          <View style={styles.header}>
            <View style={styles.headerText}>
              <Text style={styles.week}>
                {t('timetable.title', { week: viewedWeek })}
              </Text>
              <View style={styles.rangeRow}>
                <Text style={styles.range}>
                  {formatWeekRange(getWeekStartDate(viewedWeek))}
                  {isCurrentWeek ? ` · ${t('timetable.thisWeek')}` : ''}
                </Text>
                {!isCurrentWeek ? (
                  <Pressable
                    onPress={() => goToWeek(currentWeek)}
                    hitSlop={8}
                    style={({ pressed }) => [styles.backToWeek, pressed && styles.pressed]}
                    accessibilityRole="button"
                    accessibilityLabel={t('timetable.backToThisWeek')}
                  >
                    <Text style={styles.backToWeekText}>{t('timetable.backToThisWeek')}</Text>
                  </Pressable>
                ) : null}
              </View>
            </View>
            <View style={styles.headerActions}>
              <Pressable
                onPress={() => setCourseEditorOpen(true)}
                style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
                accessibilityRole="button"
                accessibilityLabel={t('timetable.manageCourses')}
              >
                <Ionicons name="add" size={22} color={colors.ink} />
              </Pressable>
              <Pressable
                onPress={() => setSettingsOpen(true)}
                style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
                accessibilityRole="button"
                accessibilityLabel={t('timetable.settings')}
              >
                <Ionicons name="options-outline" size={20} color={colors.ink} />
              </Pressable>
            </View>
          </View>

          <View
            style={styles.pagerWrap}
            onLayout={(event) => {
              const next = event.nativeEvent.layout.height;
              if (next > 0) setPagerHeight(next);
            }}
          >
            <FlatList
              key={`pager-${pagerKey}`}
              style={styles.pager}
              data={weeks}
              horizontal
              pagingEnabled
              showsHorizontalScrollIndicator={false}
              keyExtractor={(item) => `week-${item}`}
              initialScrollIndex={initialWeek - 1}
              getItemLayout={(_, index) => ({
                length: width,
                offset: width * index,
                index,
              })}
              onMomentumScrollEnd={handlePagerEnd}
              onScroll={handlePagerScroll}
              scrollEventThrottle={32}
              windowSize={3}
              initialNumToRender={3}
              maxToRenderPerBatch={3}
              extraData={[compact, revision, gridViewportHeight, pagerHeight, width]}
              renderItem={({ item }) => {
                const dates = getWeekDates(getWeekStartDate(item));
                const weekCourses = coursesByWeek[item] || [];
                const weekExams = examsByWeek[item] || [];
                const periodSchedule = getPeriodSchedule(getWeekStartDate(item));
                return (
                  <View style={{ width, height: pagerHeight || undefined }}>
                    <View style={styles.dayHeaderRow}>
                      <View style={{ width: TIME_AXIS_WIDTH }} />
                      {dates.map((date, index) => {
                        const active = isSameDay(date, today);
                        return (
                          <View
                            key={date.toISOString()}
                            style={[styles.dayHeader, { width: colWidth }]}
                          >
                            <Text style={[styles.dayName, active && styles.dayNameActive]}>
                              {weekdayLabels[index]}
                            </Text>
                            <Text style={[styles.dayDate, active && styles.dayDateActive]}>
                              {date.getDate()}
                            </Text>
                          </View>
                        );
                      })}
                    </View>

                    <ScrollView
                      style={styles.gridScroll}
                      contentContainerStyle={styles.gridScrollContent}
                      showsVerticalScrollIndicator={false}
                      nestedScrollEnabled
                      onLayout={(event) => {
                        const next = event.nativeEvent.layout.height;
                        if (next > 0) setGridViewportHeight(next);
                      }}
                    >
                      <View
                        style={[
                          styles.grid,
                          { height: gridHeight, width: gridWidth + TIME_AXIS_WIDTH },
                        ]}
                      >
                        {Array.from({ length: 8 }).map((_, index) => (
                          <View
                            key={`v-${index}`}
                            style={[
                              styles.vLine,
                              { left: TIME_AXIS_WIDTH + index * colWidth },
                            ]}
                          />
                        ))}

                        {Array.from({ length: PERIOD_TIMES.length }).map((_, row) => (
                          <View key={`r-${row}`} style={[styles.row, { height: rowHeight }]}>
                            <View style={[styles.timeAxis, { width: TIME_AXIS_WIDTH }]}>
                              <Text style={styles.period}>{row + 1}</Text>
                              <Text style={styles.periodTime}>{periodSchedule.start[row]}</Text>
                              <Text style={styles.periodEnd}>{periodSchedule.end[row]}</Text>
                            </View>
                            {Array.from({ length: 7 }).map((__, col) => (
                              <View
                                key={`c-${col}`}
                                style={[styles.cell, { width: colWidth }]}
                              />
                            ))}
                          </View>
                        ))}

                        {weekCourses.map((course) => {
                          const top = (course.startPeriod - 1) * rowHeight + 3;
                          const height =
                            (course.endPeriod - course.startPeriod + 1) * rowHeight - 6;
                          const left = TIME_AXIS_WIDTH + (course.day - 1) * colWidth + 2;
                          const blockWidth = colWidth - 4;

                          return (
                            <Pressable
                              key={course.id}
                              onPress={() => handleCoursePress(course)}
                              style={[
                                styles.course,
                                {
                                  left,
                                  top,
                                  width: blockWidth,
                                  height,
                                  backgroundColor: course.color,
                                },
                              ]}
                              accessibilityRole="button"
                              accessibilityLabel={`${course.title}，${t('timetable.periodValue', {
                                start: course.startPeriod,
                                end: course.endPeriod,
                              })}，${course.location || t('schedule.noLocation')}`}
                            >
                              <Text
                                style={[
                                  styles.courseTitle,
                                  {
                                    fontSize: compact
                                      ? fontSizes.compactTitle
                                      : fontSizes.detailedTitle,
                                    lineHeight: (compact
                                      ? fontSizes.compactTitle
                                      : fontSizes.detailedTitle) + 1,
                                  },
                                ]}
                              >
                                {course.title}
                              </Text>
                              {course.location ? (
                                <Text
                                  style={[
                                    styles.courseLocation,
                                    {
                                      fontSize: compact
                                        ? fontSizes.compactLocation
                                        : fontSizes.detailedLocation,
                                      lineHeight: (compact
                                        ? fontSizes.compactLocation
                                        : fontSizes.detailedLocation) + 1,
                                    },
                                  ]}
                                >
                                  @{course.location}
                                </Text>
                              ) : null}
                              {!compact && course.teacher ? (
                                <Text
                                  style={[
                                    styles.courseTeacher,
                                    {
                                      fontSize: fontSizes.teacher,
                                      lineHeight: fontSizes.teacher + 1,
                                    },
                                  ]}
                                >
                                  {course.teacher}
                                </Text>
                              ) : null}
                            </Pressable>
                          );
                        })}

                        {weekExams.map((exam) => {
                          const top = (exam.startPeriod - 1) * rowHeight + 3;
                          const height =
                            (exam.endPeriod - exam.startPeriod + 1) * rowHeight - 6;
                          const left = TIME_AXIS_WIDTH + (exam.day - 1) * colWidth + 2;
                          const blockWidth = colWidth - 4;
                          const titleSize = compact
                            ? fontSizes.compactTitle
                            : fontSizes.detailedTitle;
                          const locationSize = compact
                            ? fontSizes.compactLocation
                            : fontSizes.detailedLocation;
                          const titleLines = height > rowHeight * 1.5 ? 2 : 1;

                          return (
                            <Pressable
                              key={exam.id}
                              onPress={() => handleExamPress(exam)}
                              style={[
                                styles.course,
                                {
                                  left,
                                  top,
                                  width: blockWidth,
                                  height,
                                  backgroundColor: exam.color,
                                  zIndex: 3,
                                },
                              ]}
                              accessibilityRole="button"
                              accessibilityLabel={`${exam.title}，${t('event.typeExam')}，${exam.start}–${exam.end}${exam.location ? `，${exam.location}` : ''}`}
                            >
                              <Text style={styles.examTag}>{t('event.typeExam')}</Text>
                              <Text
                                style={[
                                  styles.courseTitle,
                                  { fontSize: titleSize, lineHeight: titleSize + 1 },
                                ]}
                                numberOfLines={titleLines}
                              >
                                {exam.title}
                              </Text>
                              {exam.location ? (
                                <Text
                                  style={[
                                    styles.courseLocation,
                                    {
                                      fontSize: locationSize,
                                      lineHeight: locationSize + 1,
                                    },
                                  ]}
                                  numberOfLines={1}
                                >
                                  @{exam.location}
                                </Text>
                              ) : null}
                              {!compact && exam.note ? (
                                <Text
                                  style={[
                                    styles.courseTeacher,
                                    {
                                      fontSize: fontSizes.teacher,
                                      lineHeight: fontSizes.teacher + 1,
                                    },
                                  ]}
                                  numberOfLines={1}
                                >
                                  {exam.note}
                                </Text>
                              ) : null}
                            </Pressable>
                          );
                        })}
                      </View>
                    </ScrollView>

                    {weekCourses.length === 0 && weekExams.length === 0 ? (
                      <View pointerEvents="none" style={styles.noCourses}>
                        <Text style={styles.noCoursesText}>{t('timetable.noCourses')}</Text>
                      </View>
                    ) : null}
                  </View>
                );
              }}
            />
          </View>
        </View>
      </SafeAreaView>

      <Modal
        visible={settingsOpen}
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={closeSettings}
      >
        <View style={styles.modalRoot}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={closeSettings}
          />
          <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 20) }]}>
            <View style={styles.sheetHandle} />
            <Text style={styles.sheetTitle}>{t('timetable.settings')}</Text>

            <ScrollView
              style={styles.sheetScroll}
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.sheetScrollContent}
            >
              <View style={styles.weekHeader}>
                <Text style={styles.sheetLabel}>{t('timetable.week')}</Text>
                <View style={styles.weekHeaderRight}>
                  <Text style={styles.weekValue}>
                    {t('timetable.weekValue', { week: previewWeek ?? viewedWeek })}
                  </Text>
                  <Pressable
                    onPress={() => goToWeek(currentWeek)}
                    hitSlop={8}
                    style={({ pressed }) => [styles.weekBack, pressed && styles.pressed]}
                  >
                    <Text style={styles.weekBackText}>{t('timetable.backToThisWeek')}</Text>
                  </Pressable>
                </View>
              </View>
              <WeekSlider
                value={viewedWeek}
                max={TOTAL_WEEKS}
                onPreview={setPreviewWeek}
                onChange={goToWeek}
              />

              <View style={styles.quickGroup}>
                <Pressable
                  onPress={() => setCompact((value) => !value)}
                  style={({ pressed }) => [styles.quickRow, pressed && styles.pressed]}
                  accessibilityRole="button"
                  accessibilityLabel={t('timetable.displayMode')}
                >
                  <View style={styles.quickIcon}>
                    <Ionicons
                      name={compact ? 'contract-outline' : 'expand-outline'}
                      size={18}
                      color={colors.ink}
                    />
                  </View>
                  <View style={styles.quickCopy}>
                    <Text style={styles.quickLabel}>{t('timetable.displayMode')}</Text>
                    <Text style={styles.quickSub}>
                      {compact ? t('timetable.compact') : t('timetable.detailed')}
                    </Text>
                  </View>
                  <View style={styles.quickSwitch}>
                    <Ionicons name="swap-horizontal" size={15} color={colors.accent} />
                    <Text style={styles.quickSwitchText}>{t('timetable.switch')}</Text>
                  </View>
                </Pressable>

                <Pressable
                  onPress={openAdvancedSettings}
                  style={({ pressed }) => [styles.quickRow, pressed && styles.pressed]}
                  accessibilityRole="button"
                  accessibilityLabel={t('timetable.moreSettings')}
                >
                  <View style={styles.quickIcon}>
                    <Ionicons name="options-outline" size={18} color={colors.ink} />
                  </View>
                  <View style={styles.quickCopy}>
                    <Text style={styles.quickLabel}>{t('timetable.moreSettings')}</Text>
                    <Text style={styles.quickSub}>{t('timetable.moreSettingsSub')}</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={17} color={colors.faint} />
                </Pressable>
              </View>

              <Pressable
                onPress={closeSettings}
                style={({ pressed }) => [styles.doneButton, pressed && styles.pressed]}
              >
                <Text style={styles.doneText}>{t('timetable.done')}</Text>
              </Pressable>
            </ScrollView>
          </View>
        </View>
      </Modal>

      <Modal
        visible={settingsPageOpen}
        animationType="slide"
        presentationStyle="fullScreen"
        onRequestClose={() => setSettingsPageOpen(false)}
      >
        <TimetableSettingsScreen
          onBack={() => setSettingsPageOpen(false)}
          backgroundUri={backgroundUri}
          onPickBackground={pickBackground}
          onRemoveBackground={removeBackground}
        />
      </Modal>

      <Modal
        visible={courseEditorOpen}
        animationType="slide"
        presentationStyle="fullScreen"
        onRequestClose={() => setCourseEditorOpen(false)}
      >
        <CourseEditorScreen onClose={() => setCourseEditorOpen(false)} />
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  scrim: {
    backgroundColor: 'rgba(247, 245, 241, 0.42)',
  },
  safe: {
    flex: 1,
    backgroundColor: 'transparent',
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
    paddingBottom: 10,
  },
  headerText: {
    flex: 1,
  },
  week: {
    color: colors.ink,
    fontSize: 27,
    lineHeight: 33,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  range: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: '600',
    marginTop: 0,
    letterSpacing: 0.2,
  },
  rangeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 3,
    gap: 8,
  },
  backToWeek: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(255, 255, 255, 0.82)',
  },
  backToWeekText: {
    color: colors.accent,
    fontSize: 10.5,
    fontWeight: '800',
  },
  headerActions: {
    flexDirection: 'row',
    gap: 8,
  },
  iconButton: {
    width: 40,
    height: 40,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: 'rgba(233, 229, 221, 0.9)',
    backgroundColor: 'rgba(255, 255, 255, 0.86)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.62,
  },
  dayHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingHorizontal: H_PADDING,
    paddingBottom: 8,
  },
  dayHeader: {
    alignItems: 'center',
    paddingVertical: 2,
  },
  dayName: {
    color: colors.muted,
    fontSize: 10,
    fontWeight: '600',
  },
  dayNameActive: {
    color: colors.accent,
    fontWeight: '800',
  },
  dayDate: {
    color: colors.ink,
    fontSize: 14,
    fontWeight: '700',
    marginTop: 3,
  },
  dayDateActive: {
    color: colors.accent,
    fontWeight: '900',
  },
  gridScroll: {
    flex: 1,
  },
  pagerWrap: {
    flex: 1,
  },
  pager: {
    flex: 1,
  },
  gridScrollContent: {
    paddingHorizontal: H_PADDING,
    paddingBottom: 14,
  },
  grid: {
    position: 'relative',
    borderRadius: radius.md,
    overflow: 'hidden',
    backgroundColor: 'rgba(255, 255, 255, 0.62)',
    borderWidth: 1,
    borderColor: 'rgba(233, 229, 221, 0.92)',
  },
  vLine: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: StyleSheet.hairlineWidth,
    backgroundColor: 'rgba(233, 229, 221, 0.95)',
  },
  row: {
    flexDirection: 'row',
  },
  timeAxis: {
    alignItems: 'flex-start',
    justifyContent: 'center',
    paddingLeft: 5,
    backgroundColor: 'rgba(251, 250, 247, 0.68)',
  },
  period: {
    color: colors.muted,
    fontSize: 9,
    fontWeight: '700',
  },
  periodTime: {
    color: colors.ink,
    fontSize: 9,
    fontWeight: '600',
    marginTop: 2,
    fontVariant: ['tabular-nums'],
  },
  periodEnd: {
    color: colors.muted,
    fontSize: 8,
    fontWeight: '600',
    marginTop: 1,
    fontVariant: ['tabular-nums'],
  },
  cell: {
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(233, 229, 221, 0.95)',
  },
  course: {
    position: 'absolute',
    borderRadius: 7,
    paddingHorizontal: 4,
    paddingVertical: 4,
    overflow: 'visible',
    zIndex: 2,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 2,
  },
  courseTitle: {
    color: colors.white,
    fontWeight: '800',
  },
  courseLocation: {
    color: 'rgba(255, 255, 255, 0.92)',
    fontWeight: '600',
    marginTop: 2,
  },
  courseTeacher: {
    color: 'rgba(255, 255, 255, 0.78)',
    fontWeight: '500',
    marginTop: 2,
  },
  examTag: {
    alignSelf: 'flex-start',
    color: colors.white,
    fontSize: 8,
    fontWeight: '800',
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    paddingHorizontal: 4,
    paddingVertical: 1,
    borderRadius: 4,
    marginBottom: 2,
    overflow: 'hidden',
  },
  noCourses: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: '45%',
    alignItems: 'center',
  },
  noCoursesText: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: '600',
    backgroundColor: 'rgba(255, 255, 255, 0.8)',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radius.pill,
    overflow: 'hidden',
  },
  modalRoot: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(20, 22, 26, 0.28)',
  },
  sheet: {
    backgroundColor: colors.bg,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: spacing.xl,
    paddingTop: 10,
    maxHeight: '88%',
  },
  sheetScroll: {
    flexShrink: 1,
  },
  sheetScrollContent: {
    paddingBottom: 4,
  },
  weekHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  weekHeaderRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  weekValue: {
    color: colors.ink,
    fontSize: 13,
    fontWeight: '800',
  },
  weekBack: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: radius.pill,
    backgroundColor: '#EFECE5',
  },
  weekBackText: {
    color: colors.accent,
    fontSize: 10.5,
    fontWeight: '800',
  },
  quickGroup: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    overflow: 'hidden',
    marginTop: 4,
  },
  quickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 58,
    paddingHorizontal: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  quickIcon: {
    width: 32,
    height: 32,
    borderRadius: radius.sm,
    backgroundColor: colors.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  quickCopy: {
    flex: 1,
  },
  quickLabel: {
    color: colors.ink,
    fontSize: 14,
    fontWeight: '700',
  },
  quickSub: {
    color: colors.muted,
    fontSize: 11,
    marginTop: 2,
  },
  quickSwitch: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: radius.pill,
    backgroundColor: colors.accentSoft,
  },
  quickSwitchText: {
    color: colors.accent,
    fontSize: 10.5,
    fontWeight: '800',
  },
  sheetHandle: {
    alignSelf: 'center',
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.line,
    marginBottom: 14,
  },
  sheetTitle: {
    color: colors.ink,
    fontSize: 19,
    fontWeight: '800',
    marginBottom: 18,
  },
  sheetLabel: {
    color: colors.muted,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.5,
    marginBottom: 8,
  },
  segment: {
    flexDirection: 'row',
    padding: 4,
    borderRadius: radius.md,
    backgroundColor: '#EFECE5',
  },
  segmentItem: {
    flex: 1,
    height: 38,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentItemActive: {
    backgroundColor: colors.surface,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.06,
    shadowRadius: 3,
    elevation: 1,
  },
  segmentText: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: '700',
  },
  segmentTextActive: {
    color: colors.ink,
  },
  sheetHint: {
    color: colors.faint,
    fontSize: 10.5,
    lineHeight: 15,
    marginTop: 8,
    marginBottom: 16,
  },
  backgroundRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  previewBox: {
    width: 76,
    height: 58,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  previewImage: {
    width: '100%',
    height: '100%',
  },
  backgroundInfo: {
    flex: 1,
    marginLeft: 12,
  },
  backgroundState: {
    color: colors.muted,
    fontSize: 11,
    fontWeight: '600',
    marginBottom: 6,
  },
  backgroundActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  smallButton: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: radius.pill,
    backgroundColor: colors.ink,
  },
  smallButtonText: {
    color: colors.white,
    fontSize: 11,
    fontWeight: '700',
  },
  smallButtonGhost: {
    paddingHorizontal: 9,
    paddingVertical: 7,
  },
  smallButtonGhostText: {
    color: colors.muted,
    fontSize: 11,
    fontWeight: '600',
  },
  doneButton: {
    height: 48,
    borderRadius: radius.md,
    backgroundColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  doneText: {
    color: colors.white,
    fontSize: 14,
    fontWeight: '800',
  },
});
