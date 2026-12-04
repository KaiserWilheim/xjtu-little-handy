import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, radius, spacing } from '../theme';

export default function SettingsRow({
  icon,
  label,
  subtitle,
  value,
  onPress,
  destructive = false,
}) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={`${label}${value ? `，${value}` : ''}`}
    >
      <View style={[styles.iconWrap, destructive && styles.iconWrapDanger]}>
        <Ionicons
          name={icon}
          size={18}
          color={destructive ? colors.danger : colors.ink}
        />
      </View>
      <View style={styles.content}>
        <Text style={[styles.label, destructive && styles.labelDanger]}>
          {label}
        </Text>
        {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
      </View>
      {value ? <Text style={styles.value}>{value}</Text> : null}
      <Ionicons name="chevron-forward" size={17} color={colors.faint} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 60,
    paddingHorizontal: 14,
    backgroundColor: colors.surface,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  pressed: {
    backgroundColor: colors.surfaceMuted,
  },
  iconWrap: {
    width: 32,
    height: 32,
    borderRadius: radius.sm,
    backgroundColor: colors.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  iconWrapDanger: {
    backgroundColor: '#FFEAEA',
  },
  content: {
    flex: 1,
    paddingVertical: 10,
  },
  label: {
    color: colors.ink,
    fontSize: 15,
    fontWeight: '600',
  },
  labelDanger: {
    color: colors.danger,
  },
  subtitle: {
    color: colors.muted,
    fontSize: 11.5,
    marginTop: 3,
  },
  value: {
    color: colors.muted,
    fontSize: 13,
    marginRight: 6,
  },
});
