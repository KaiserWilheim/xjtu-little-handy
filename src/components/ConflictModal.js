import { useState } from 'react';
import { Alert, Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import {
  getRuntimeClassSchedule,
  getScheduleConflicts,
  useScheduleRevision,
} from '../data/schedule';
import { useI18n } from '../i18n';
import { useSession } from '../session/SessionContext';
import { colors, radius, spacing } from '../theme';

export default function ConflictModal() {
  const { t } = useI18n();
  const { resolveConflict } = useSession();
  useScheduleRevision();
  const conflicts = getScheduleConflicts();
  const conflict = conflicts[0];
  const [busy, setBusy] = useState(false);

  if (!conflict) return null;

  const course = getRuntimeClassSchedule().find(
    (item) => item.id === conflict.courseCode,
  );
  const courseName = course?.name || conflict.courseCode;
  const canKeepBoth =
    conflict.type === 'update' && (conflict.target || 'course') === 'course';

  const resolve = async (choice) => {
    if (busy) return;
    setBusy(true);
    try {
      await resolveConflict(conflict.id, choice);
    } catch {
      Alert.alert(t('common.error'), t('conflict.resolveFailed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal transparent visible animationType="fade" onRequestClose={() => {}}>
      <View style={styles.root}>
        <View style={styles.card}>
          <Text style={styles.title}>{t('conflict.title')}</Text>
          <Text style={styles.body}>
            {t('conflict.body', { course: courseName })}
          </Text>
          <Text style={styles.hint}>{t('conflict.hint')}</Text>
          <Pressable
            onPress={() => resolve('official')}
            style={({ pressed }) => [styles.primary, pressed && styles.pressed]}
            accessibilityRole="button"
          >
            <Text style={styles.primaryText}>{t('conflict.useOfficial')}</Text>
          </Pressable>
          <Pressable
            onPress={() => resolve('mine')}
            style={({ pressed }) => [styles.secondary, pressed && styles.pressed]}
            accessibilityRole="button"
          >
            <Text style={styles.secondaryText}>{t('conflict.keepMine')}</Text>
          </Pressable>
          {canKeepBoth ? (
            <Pressable
              onPress={() => resolve('both')}
              style={({ pressed }) => [styles.tertiary, pressed && styles.pressed]}
              accessibilityRole="button"
            >
              <Text style={styles.tertiaryText}>{t('conflict.keepBoth')}</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(20, 24, 32, 0.45)',
    padding: spacing.xl,
  },
  card: {
    width: '100%',
    maxWidth: 360,
    borderRadius: 22,
    padding: 20,
    backgroundColor: colors.surface,
  },
  title: {
    color: colors.ink,
    fontSize: 19,
    fontWeight: '800',
  },
  body: {
    color: colors.ink,
    fontSize: 14,
    lineHeight: 21,
    marginTop: 10,
  },
  hint: {
    color: colors.muted,
    fontSize: 12,
    lineHeight: 18,
    marginTop: 8,
    marginBottom: 16,
  },
  primary: {
    minHeight: 46,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent,
  },
  primaryText: {
    color: colors.white,
    fontSize: 14,
    fontWeight: '700',
  },
  secondary: {
    minHeight: 44,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.line,
    marginTop: 8,
  },
  secondaryText: {
    color: colors.ink,
    fontSize: 14,
    fontWeight: '600',
  },
  tertiary: {
    minHeight: 44,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  tertiaryText: {
    color: colors.accent,
    fontSize: 14,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.7,
  },
});
