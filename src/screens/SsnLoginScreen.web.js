import { Ionicons } from '@expo/vector-icons';
import { Pressable, SafeAreaView, StyleSheet, Text, View } from 'react-native';

import { useI18n } from '../i18n';
import { colors, radius, spacing } from '../theme';

export default function SsnLoginScreen({ onClose }) {
  const { t } = useI18n();
  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.header}>
        <Pressable onPress={onClose} hitSlop={10} style={styles.iconButton}>
          <Ionicons name="close" size={24} color={colors.ink} />
        </Pressable>
        <Text style={styles.title}>{t('profile.ssnTitle')}</Text>
        <View style={styles.spacer} />
      </View>
      <View style={styles.body}>
        <Text style={styles.text}>电费官网登录只在 Android App 内可用。</Text>
        <Text style={styles.sub}>网页预览不访问学校系统。</Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  header: {
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
  },
  iconButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, textAlign: 'center', fontSize: 18, fontWeight: '800', color: colors.ink },
  spacer: { width: 40 },
  body: {
    flex: 1,
    margin: spacing.lg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
  },
  text: { color: colors.ink, fontSize: 16, fontWeight: '700', textAlign: 'center' },
  sub: { color: colors.muted, fontSize: 12, marginTop: 8, textAlign: 'center' },
});
