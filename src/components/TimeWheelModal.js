import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useI18n } from '../i18n';
import { colors, radius, spacing } from '../theme';
import { pad2 } from '../utils/date';

const ITEM_HEIGHT = 44;
const VISIBLE_ITEMS = 5;

function Wheel({ values, value, onChange, visible }) {
  const ref = useRef(null);
  const lastValueRef = useRef(value);
  const positionedRef = useRef(false);

  const positionToValue = () => {
    if (!visible || positionedRef.current) return;
    const index = Math.max(0, values.indexOf(value));
    ref.current?.scrollTo({ y: index * ITEM_HEIGHT, animated: false });
    positionedRef.current = true;
  };

  useEffect(() => {
    if (!visible) return undefined;
    positionedRef.current = false;
    lastValueRef.current = value;
    const timer = setTimeout(positionToValue, 80);
    return () => clearTimeout(timer);
    // Only reposition when the modal opens; scrolling updates the value itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const readIndex = (event) =>
    Math.max(
      0,
      Math.min(values.length - 1, Math.round(event.nativeEvent.contentOffset.y / ITEM_HEIGHT)),
    );

  const updateValue = (event) => {
    const index = readIndex(event);
    const next = values[index];
    if (next !== lastValueRef.current) {
      lastValueRef.current = next;
      onChange(next);
    }
  };

  const snapToIndex = (event) => {
    const index = readIndex(event);
    updateValue(event);
    // snapToInterval 偶尔会停在两格之间；松手后显式对齐到正中央。
    ref.current?.scrollTo({ y: index * ITEM_HEIGHT, animated: true });
  };

  return (
    <View style={styles.wheel}>
      <View pointerEvents="none" style={styles.band} />
      <ScrollView
        ref={ref}
        showsVerticalScrollIndicator={false}
        snapToInterval={ITEM_HEIGHT}
        decelerationRate="fast"
        contentContainerStyle={{ paddingVertical: ITEM_HEIGHT * 2 }}
        onContentSizeChange={positionToValue}
        onLayout={positionToValue}
        onMomentumScrollEnd={snapToIndex}
        onScrollEndDrag={snapToIndex}
        onScroll={updateValue}
        scrollEventThrottle={32}
      >
        {values.map((item) => (
          <View key={item} style={styles.wheelItem}>
            <Text style={[styles.wheelText, item === value && styles.wheelTextActive]}>
              {pad2(item)}
            </Text>
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

export default function TimeWheelModal({ visible, value, title, onClose, onSelect }) {
  const { t } = useI18n();
  const insets = useSafeAreaInsets();
  const [hour, setHour] = useState(0);
  const [minute, setMinute] = useState(0);

  useEffect(() => {
    if (!visible) return;
    const [hours, minutes] = String(value || '00:00')
      .split(':')
      .map(Number);
    setHour(Number.isFinite(hours) ? hours : 0);
    setMinute(Number.isFinite(minutes) ? minutes : 0);
  }, [visible, value]);

  const hours = Array.from({ length: 24 }, (_, index) => index);
  const minutes = Array.from({ length: 60 }, (_, index) => index);

  if (!visible) return null;

  return (
    <View style={styles.root}>
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
      <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) }]}>
          <View style={styles.titleRow}>
            <Text style={styles.title}>{title}</Text>
            <Pressable onPress={onClose} hitSlop={10} style={styles.close}>
              <Ionicons name="close" size={22} color={colors.muted} />
            </Pressable>
          </View>

          <View style={styles.wheels}>
            <Wheel values={hours} value={hour} onChange={setHour} visible={visible} />
            <Text style={styles.colon}>:</Text>
            <Wheel values={minutes} value={minute} onChange={setMinute} visible={visible} />
          </View>

          <View style={styles.footer}>
            <Pressable onPress={onClose} style={styles.footerButton}>
              <Text style={styles.footerText}>{t('common.cancel')}</Text>
            </Pressable>
            <Pressable
              onPress={() => {
                onSelect?.(`${pad2(hour)}:${pad2(minute)}`);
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
  );
}

const styles = StyleSheet.create({
  root: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(20, 22, 26, 0.32)',
    zIndex: 50,
    elevation: 50,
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
  wheels: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 10,
    gap: 18,
  },
  wheel: {
    width: 88,
    height: ITEM_HEIGHT * VISIBLE_ITEMS,
    justifyContent: 'center',
  },
  wheelItem: {
    height: ITEM_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  wheelText: {
    color: colors.muted,
    fontSize: 22,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  wheelTextActive: {
    color: colors.ink,
    fontWeight: '800',
  },
  band: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: ITEM_HEIGHT * 2,
    height: ITEM_HEIGHT,
    borderRadius: radius.sm,
    backgroundColor: colors.accentSoft,
  },
  colon: {
    color: colors.ink,
    fontSize: 24,
    fontWeight: '800',
    marginTop: -4,
  },
  footer: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 8,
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
