import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, radius } from '../theme';

export default function OptionRow({ active, label, description, onPress }) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        active && styles.rowActive,
        pressed && styles.pressed,
      ]}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      accessibilityLabel={label}
    >
      <View style={styles.copy}>
        <Text style={[styles.label, active && styles.labelActive]}>{label}</Text>
        {description ? <Text style={styles.description}>{description}</Text> : null}
      </View>
      {active ? (
        <Ionicons name="checkmark-circle" size={22} color={colors.accent} />
      ) : (
        <View style={styles.circle} />
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: 12,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: 'transparent',
    marginBottom: 8,
    backgroundColor: colors.surface,
  },
  rowActive: {
    borderColor: 'rgba(47, 107, 255, 0.25)',
    backgroundColor: colors.accentSoft,
  },
  pressed: {
    opacity: 0.65,
  },
  copy: {
    flex: 1,
  },
  label: {
    color: colors.ink,
    fontSize: 15,
    fontWeight: '700',
  },
  labelActive: {
    color: colors.accent,
  },
  description: {
    color: colors.muted,
    fontSize: 11.5,
    lineHeight: 16,
    marginTop: 3,
  },
  circle: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: colors.line,
  },
});
