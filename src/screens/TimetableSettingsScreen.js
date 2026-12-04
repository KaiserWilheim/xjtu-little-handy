import { Ionicons } from '@expo/vector-icons';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useI18n } from '../i18n';
import { colors, radius, spacing } from '../theme';

/**
 * 课表的高级设置页。目前只放课表背景；
 * 后续的字体、上课时间等定制项再往这里加，不再塞回快速弹层。
 */
export default function TimetableSettingsScreen({
  onBack,
  backgroundUri,
  onPickBackground,
  onRemoveBackground,
}) {
  const { t } = useI18n();

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <Pressable
          onPress={onBack}
          hitSlop={10}
          style={({ pressed }) => [styles.back, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel={t('profile.back')}
        >
          <Ionicons name="chevron-back" size={24} color={colors.ink} />
        </Pressable>
        <Text style={styles.title}>{t('timetable.moreSettings')}</Text>
        <View style={styles.back} />
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.sectionLabel}>{t('timetable.background')}</Text>
        <View style={styles.group}>
          <View style={styles.backgroundRow}>
            <View style={styles.previewBox}>
              {backgroundUri ? (
                <Image source={{ uri: backgroundUri }} style={styles.previewImage} />
              ) : (
                <Ionicons name="image-outline" size={24} color={colors.faint} />
              )}
            </View>
            <View style={styles.backgroundInfo}>
              <Text style={styles.backgroundState}>
                {backgroundUri
                  ? t('timetable.backgroundLocalOnly')
                  : t('timetable.noBackground')}
              </Text>
              <View style={styles.backgroundActions}>
                <Pressable
                  onPress={onPickBackground}
                  style={({ pressed }) => [styles.smallButton, pressed && styles.pressed]}
                >
                  <Text style={styles.smallButtonText}>
                    {backgroundUri
                      ? t('timetable.changeBackground')
                      : t('timetable.chooseBackground')}
                  </Text>
                </Pressable>
                {backgroundUri ? (
                  <Pressable
                    onPress={onRemoveBackground}
                    style={({ pressed }) => [styles.smallButtonGhost, pressed && styles.pressed]}
                  >
                    <Text style={styles.smallButtonGhostText}>
                      {t('timetable.resetBackground')}
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            </View>
          </View>
        </View>
        <Text style={styles.hint}>{t('timetable.backgroundHint')}</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  header: {
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.xl,
  },
  back: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: -8,
  },
  pressed: {
    opacity: 0.55,
  },
  title: {
    flex: 1,
    textAlign: 'center',
    color: colors.ink,
    fontSize: 18,
    fontWeight: '800',
  },
  content: {
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.xl,
  },
  sectionLabel: {
    color: colors.muted,
    fontSize: 11.5,
    fontWeight: '700',
    letterSpacing: 0.6,
    marginTop: 18,
    marginBottom: 8,
    marginLeft: 4,
  },
  group: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    overflow: 'hidden',
  },
  backgroundRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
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
  hint: {
    color: colors.faint,
    fontSize: 11,
    lineHeight: 16,
    marginTop: 8,
    marginLeft: 4,
  },
});
