import { Ionicons } from '@expo/vector-icons';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useI18n } from '../i18n';
import { colors, radius, spacing } from '../theme';
import { pad2, parseDateKey, toDateKey } from '../utils/date';

const WEEKDAYS = {
  zh: ['日', '一', '二', '三', '四', '五', '六'],
  en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
};

function buildMonthCells(cursor) {
  const year = cursor.getFullYear();
  const month = cursor.getMonth();
  const firstWeekday = new Date(year, month, 1).getDay();
  const days = new Date(year, month + 1, 0).getDate();
  const cells = [];
  for (let index = 0; index < firstWeekday; index += 1) cells.push(null);
  for (let day = 1; day <= days; day += 1) {
    cells.push(`${year}-${pad2(month + 1)}-${pad2(day)}`);
  }
  // 固定 6 行，避免 5 行/6 行月份切换时弹层高度跳动。
  while (cells.length < 42) cells.push(null);
  return cells;
}

export default function CalendarPickerModal({ visible, value, title, onClose, onSelect }) {
  const { t, locale } = useI18n();
  const insets = useSafeAreaInsets();
  const [cursor, setCursor] = useState(() => parseDateKey(value) || new Date());
  const [selected, setSelected] = useState(value);
  const [yearMode, setYearMode] = useState(false);
  const yearScrollRef = useRef(null);

  useEffect(() => {
    if (!visible) return;
    const parsed = parseDateKey(value) || new Date();
    setCursor(new Date(parsed.getFullYear(), parsed.getMonth(), 1));
    setSelected(value);
    setYearMode(false);
  }, [visible, value]);

  const cells = useMemo(() => buildMonthCells(cursor), [cursor]);
  const years = useMemo(() => Array.from({ length: 121 }, (_, index) => 2000 + index), []);
  const todayKey = toDateKey(new Date());

  useEffect(() => {
    if (!visible || !yearMode) return undefined;
    const timer = setTimeout(() => {
      const index = cursor.getFullYear() - 2000;
      yearScrollRef.current?.scrollTo({
        y: Math.max(0, Math.floor(index / 4) * 44 - 88),
        animated: false,
      });
    }, 30);
    return () => clearTimeout(timer);
  }, [visible, yearMode, cursor]);
  const monthLabel =
    locale === 'en'
      ? cursor.toLocaleDateString('en-US', { year: 'numeric', month: 'long' })
      : `${cursor.getFullYear()}年${cursor.getMonth() + 1}月`;

  const moveMonth = (delta) => {
    setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + delta, 1));
  };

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
          <View style={styles.titleRow}>
            <Text style={styles.title}>{title}</Text>
            <Pressable onPress={onClose} hitSlop={10} style={styles.close}>
              <Ionicons name="close" size={22} color={colors.muted} />
            </Pressable>
          </View>

          <View style={styles.monthRow}>
            {!yearMode ? (
              <Pressable onPress={() => moveMonth(-1)} hitSlop={8} style={styles.monthButton}>
                <Ionicons name="chevron-back" size={20} color={colors.ink} />
              </Pressable>
            ) : (
              <View style={styles.monthButton} />
            )}
            <Pressable
              onPress={() => setYearMode((value) => !value)}
              style={styles.monthLabelButton}
              accessibilityRole="button"
            >
              <Text style={styles.monthLabel}>
                {yearMode ? t('event.selectYear') : monthLabel}
              </Text>
              <Ionicons
                name={yearMode ? 'chevron-up' : 'chevron-down'}
                size={16}
                color={colors.muted}
              />
            </Pressable>
            {!yearMode ? (
              <Pressable onPress={() => moveMonth(1)} hitSlop={8} style={styles.monthButton}>
                <Ionicons name="chevron-forward" size={20} color={colors.ink} />
              </Pressable>
            ) : (
              <View style={styles.monthButton} />
            )}
          </View>

          {yearMode ? (
            <ScrollView
              ref={yearScrollRef}
              style={styles.yearScroll}
              showsVerticalScrollIndicator={false}
            >
              <View style={styles.yearGrid}>
                {years.map((year) => {
                  const active = year === cursor.getFullYear();
                  return (
                    <Pressable
                      key={year}
                      onPress={() => {
                        setCursor(new Date(year, cursor.getMonth(), 1));
                        setYearMode(false);
                      }}
                      style={styles.yearCell}
                    >
                      <View style={[styles.yearCircle, active && styles.yearCircleActive]}>
                        <Text style={[styles.yearText, active && styles.yearTextActive]}>
                          {year}
                        </Text>
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            </ScrollView>
          ) : (
            <>
              <View style={styles.weekRow}>
                {(WEEKDAYS[locale] || WEEKDAYS.zh).map((label) => (
                  <Text key={label} style={styles.weekLabel}>
                    {label}
                  </Text>
                ))}
              </View>

              <View>
                {Array.from({ length: cells.length / 7 }).map((_, row) => (
                  <View key={`row-${row}`} style={styles.dayRow}>
                    {cells.slice(row * 7, row * 7 + 7).map((key, index) => {
                      if (!key) {
                        return <View key={`empty-${row}-${index}`} style={styles.dayCell} />;
                      }
                      const active = key === selected;
                      const isToday = key === todayKey;
                      return (
                        <Pressable
                          key={key}
                          onPress={() => setSelected(key)}
                          style={styles.dayCell}
                        >
                          <View
                            style={[
                              styles.dayCircle,
                              active && styles.dayCircleActive,
                              !active && isToday && styles.dayCircleToday,
                            ]}
                          >
                            <Text
                              style={[
                                styles.dayText,
                                active && styles.dayTextActive,
                                !active && isToday && styles.dayTextToday,
                              ]}
                            >
                              {Number(key.slice(-2))}
                            </Text>
                          </View>
                        </Pressable>
                      );
                    })}
                  </View>
                ))}
              </View>
            </>
          )}

          <View style={styles.footer}>
            <Pressable onPress={onClose} style={styles.footerButton}>
              <Text style={styles.footerText}>{t('common.cancel')}</Text>
            </Pressable>
            <Pressable
              onPress={() => {
                if (selected) onSelect?.(selected);
                onClose?.();
              }}
              style={[styles.footerButton, styles.footerPrimary]}
            >
              <Text style={[styles.footerText, styles.footerPrimaryText]}>
                {t('common.confirm')}
              </Text>
            </Pressable>
          </View>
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
  monthRow: {
    marginTop: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  monthButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthLabel: {
    color: colors.ink,
    fontSize: 15,
    fontWeight: '800',
  },
  monthLabelButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: '#EFECE5',
  },
  yearScroll: {
    maxHeight: 286,
    marginTop: 10,
  },
  yearGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingBottom: 6,
  },
  yearCell: {
    width: '25%',
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  yearCircle: {
    minWidth: 62,
    height: 34,
    paddingHorizontal: 8,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  yearCircleActive: {
    backgroundColor: colors.accent,
  },
  yearText: {
    color: colors.ink,
    fontSize: 13,
    fontWeight: '600',
  },
  yearTextActive: {
    color: colors.white,
    fontWeight: '800',
  },
  weekRow: {
    flexDirection: 'row',
    marginTop: 12,
  },
  weekLabel: {
    flex: 1,
    textAlign: 'center',
    color: colors.muted,
    fontSize: 11,
    fontWeight: '700',
  },
  dayRow: {
    flexDirection: 'row',
  },
  dayCell: {
    flex: 1,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayCircleActive: {
    backgroundColor: colors.accent,
  },
  dayCircleToday: {
    borderWidth: 1,
    borderColor: colors.accent,
  },
  dayText: {
    color: colors.ink,
    fontSize: 14,
    fontWeight: '600',
  },
  dayTextActive: {
    color: colors.white,
    fontWeight: '800',
  },
  dayTextToday: {
    color: colors.accent,
  },
  footer: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 12,
  },
  footerButton: {
    flex: 1,
    height: 44,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#EFECE5',
  },
  footerPrimary: {
    backgroundColor: colors.ink,
  },
  footerText: {
    color: colors.muted,
    fontSize: 14,
    fontWeight: '700',
  },
  footerPrimaryText: {
    color: colors.white,
  },
});
