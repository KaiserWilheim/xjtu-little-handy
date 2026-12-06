import { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useI18n } from '../i18n';
import { colors } from '../theme';

const HEIGHT = 176;
const PAD = { top: 12, right: 10, bottom: 26, left: 44 };

function formatMoney(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return '¥--';
  return `¥${amount.toFixed(2)}`;
}

function formatDay(value, locale) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getMonth() + 1}/${date.getDate()}`;
}

function normalize(history) {
  return (Array.isArray(history) ? history : [])
    .filter(
      (item) =>
        item?.at &&
        Number.isFinite(Number(item.balance)) &&
        Number.isFinite(Date.parse(item.at)),
    )
    .map((item) => ({ at: item.at, balance: Number(item.balance) }))
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
    .slice(-8);
}

export default function PowerTrendChart({ history = [] }) {
  const { t, locale } = useI18n();
  const [width, setWidth] = useState(0);
  const points = useMemo(() => normalize(history), [history]);

  const chart = useMemo(() => {
    if (!width || points.length < 2) return null;

    const innerWidth = Math.max(width - PAD.left - PAD.right, 1);
    const innerHeight = HEIGHT - PAD.top - PAD.bottom;
    const times = points.map((point) => Date.parse(point.at));
    const balances = points.map((point) => point.balance);
    const minTime = Math.min(...times);
    const maxTime = Math.max(...times);
    const minBalance = Math.min(...balances);
    const maxBalance = Math.max(...balances);
    const padding = Math.max((maxBalance - minBalance) * 0.15, 0.5);
    const low = Math.max(0, minBalance - padding);
    const high = maxBalance + padding;
    const yFor = (value) =>
      PAD.top + innerHeight - ((value - low) / Math.max(high - low, 0.01)) * innerHeight;
    const xFor = (time) =>
      maxTime === minTime
        ? PAD.left + innerWidth / 2
        : PAD.left + ((time - minTime) / (maxTime - minTime)) * innerWidth;

    const coords = points.map((point, index) => ({
      x: xFor(times[index]),
      y: yFor(point.balance),
    }));
    const segments = coords.slice(1).map((point, index) => {
      const previous = coords[index];
      const dx = point.x - previous.x;
      const dy = point.y - previous.y;
      const length = Math.hypot(dx, dy);
      const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
      return {
        left: (previous.x + point.x) / 2 - length / 2,
        top: (previous.y + point.y) / 2 - 1,
        width: Math.max(length, 0.1),
        angle: `${angle}deg`,
      };
    });
    const grid = [high, (high + low) / 2, low].map((value) => ({
      value,
      top: yFor(value),
    }));

    return { coords, segments, grid };
  }, [points, width]);

  const latest = points[points.length - 1];

  return (
    <View
      testID="power-trend-chart"
      style={styles.wrap}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      accessible
      accessibilityLabel={
        latest
          ? t('power.trendA11y', {
              amount: formatMoney(latest.balance),
              count: points.length,
            })
          : t('power.trendTitle')
      }
    >
      {chart ? (
        <>
          {chart.grid.map((line) => (
            <View key={`grid-${line.value}`} style={[styles.gridLine, { top: line.top }]} />
          ))}
          {chart.grid.map((line) => (
            <Text
              key={`label-${line.value}`}
              style={[styles.yLabel, { top: line.top - 6 }]}
              numberOfLines={1}
            >
              {formatMoney(line.value)}
            </Text>
          ))}
          {chart.segments.map((segment, index) => (
            <View
              key={`segment-${index}`}
              testID="power-trend-segment"
              style={[
                styles.segment,
                {
                  left: segment.left,
                  top: segment.top,
                  width: segment.width,
                  transform: [{ rotate: segment.angle }],
                },
              ]}
            />
          ))}
          {chart.coords.map((point, index) => {
            const isLatest = index === chart.coords.length - 1;
            return (
              <View
                key={`dot-${index}`}
                style={[
                  styles.dot,
                  isLatest && styles.dotLatest,
                  {
                    left: point.x - (isLatest ? 4 : 3),
                    top: point.y - (isLatest ? 4 : 3),
                  },
                ]}
              />
            );
          })}
          <Text style={[styles.xLabel, { left: PAD.left }]}>
            {formatDay(points[0].at, locale)}
          </Text>
          <Text style={[styles.xLabel, { right: PAD.right }]}>
            {formatDay(points[points.length - 1].at, locale)}
          </Text>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    width: '100%',
    height: HEIGHT,
    position: 'relative',
  },
  gridLine: {
    position: 'absolute',
    left: PAD.left,
    right: PAD.right,
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.line,
  },
  yLabel: {
    position: 'absolute',
    left: 0,
    width: PAD.left - 6,
    textAlign: 'right',
    color: colors.muted,
    fontSize: 8,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  segment: {
    position: 'absolute',
    height: 2,
    borderRadius: 1,
    backgroundColor: colors.accent,
  },
  dot: {
    position: 'absolute',
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.accent,
    borderWidth: 1,
    borderColor: colors.surface,
  },
  dotLatest: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.ink,
    borderColor: colors.surface,
  },
  xLabel: {
    position: 'absolute',
    bottom: 0,
    color: colors.muted,
    fontSize: 9,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
});
