import { useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, StyleSheet, Text, View } from 'react-native';

import { colors, radius } from '../theme';

function clampWeek(value, max) {
  return Math.min(Math.max(Number(value) || 1, 1), max);
}

/**
 * 无第三方依赖的周数滑块。
 *
 * 拖动/点击时只更新滑块自己的“草稿值”，松手后才通过 onChange 提交一次；
 * 这样不会在拖动过程中反复滚动课表，也就不会和课表分页互相拉扯。
 */
export default function WeekSlider({ value, max = 18, onChange, onPreview }) {
  const [draft, setDraft] = useState(() => clampWeek(value, max));
  const [trackWidth, setTrackWidth] = useState(0);
  const widthRef = useRef(0);
  const draftRef = useRef(draft);
  const draggingRef = useRef(false);
  const onChangeRef = useRef(onChange);
  const onPreviewRef = useRef(onPreview);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    onPreviewRef.current = onPreview;
  }, [onPreview]);

  useEffect(() => {
    if (draggingRef.current) return;
    const next = clampWeek(value, max);
    if (next !== draftRef.current) {
      draftRef.current = next;
      setDraft(next);
    }
  }, [value, max]);

  const updateFromX = (x) => {
    const width = widthRef.current;
    if (!width || max < 2) return;
    const next = clampWeek(
      Math.round(Math.max(0, Math.min(1, x / width)) * (max - 1)) + 1,
      max,
    );
    if (next !== draftRef.current) {
      draftRef.current = next;
      setDraft(next);
      onPreviewRef.current?.(next);
    }
  };

  const commit = () => {
    onPreviewRef.current?.(null);
    onChangeRef.current?.(draftRef.current);
  };

  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (event) => {
          draggingRef.current = true;
          updateFromX(event.nativeEvent.locationX);
        },
        onPanResponderMove: (event) => updateFromX(event.nativeEvent.locationX),
        onPanResponderRelease: () => {
          draggingRef.current = false;
          commit();
        },
        onPanResponderTerminate: () => {
          draggingRef.current = false;
          commit();
        },
        onPanResponderTerminationRequest: () => false,
      }),
    // updateFromX/commit only read refs and max; max is the only real dependency.
    [max],
  );

  const ratio = max > 1 ? (draft - 1) / (max - 1) : 0;
  const thumbLeft = Math.max(0, Math.min(trackWidth - 18, ratio * trackWidth - 9));

  const adjust = (delta) => {
    const next = clampWeek(draftRef.current + delta, max);
    if (next !== draftRef.current) {
      draftRef.current = next;
      setDraft(next);
      onChangeRef.current?.(next);
    }
  };

  return (
    <View style={styles.wrap}>
      <View
        style={styles.trackRow}
        onLayout={(event) => {
          widthRef.current = event.nativeEvent.layout.width;
          setTrackWidth(event.nativeEvent.layout.width);
        }}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={`Week ${draft}`}
        accessibilityValue={{ min: 1, max, now: draft }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(event) => {
          if (event.nativeEvent.actionName === 'increment') adjust(1);
          if (event.nativeEvent.actionName === 'decrement') adjust(-1);
        }}
        {...responder.panHandlers}
      >
        <View style={styles.track} />
        <View style={[styles.fill, { width: `${ratio * 100}%` }]} />
        {Array.from({ length: max }).map((_, index) => (
          <View
            key={`tick-${index}`}
            pointerEvents="none"
            style={[
              styles.tick,
              {
                left: `${(max > 1 ? index / (max - 1) : 0) * 100}%`,
                backgroundColor: index < draft ? colors.accent : colors.line,
              },
            ]}
          />
        ))}
        <View pointerEvents="none" style={[styles.thumb, { left: thumbLeft }]} />
      </View>
      <View style={styles.labels}>
        <Text style={styles.label}>1</Text>
        <Text style={styles.label}>{max}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    paddingTop: 6,
  },
  trackRow: {
    height: 32,
    justifyContent: 'center',
  },
  track: {
    height: 7,
    borderRadius: radius.pill,
    backgroundColor: colors.line,
  },
  fill: {
    position: 'absolute',
    left: 0,
    height: 7,
    borderRadius: radius.pill,
    backgroundColor: colors.accent,
  },
  tick: {
    position: 'absolute',
    top: 11,
    width: 2,
    height: 4,
    borderRadius: 1,
    marginLeft: -1,
  },
  thumb: {
    position: 'absolute',
    top: 7,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: colors.surface,
    borderWidth: 2,
    borderColor: colors.accent,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.12,
    shadowRadius: 3,
    elevation: 2,
  },
  labels: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 8,
  },
  label: {
    color: colors.faint,
    fontSize: 10,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
});
