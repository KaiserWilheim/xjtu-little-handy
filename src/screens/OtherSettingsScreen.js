import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';
import * as IntentLauncher from 'expo-intent-launcher';
import { useI18n } from '../i18n';
import { checkForUpdate } from '../services/api';
import { APP_VERSION } from '../config';
import { colors, radius, spacing } from '../theme';

function compareVersions(a, b) {
  const left = String(a || '').split('.').map(Number);
  const right = String(b || '').split('.').map(Number);
  for (let i = 0; i < Math.max(left.length, right.length); i += 1) {
    const x = left[i] || 0;
    const y = right[i] || 0;
    if (x !== y) return x - y;
  }
  return 0;
}

function formatBytes(bytes) {
  const value = Number(bytes) || 0;
  if (value <= 0) return '—';
  if (value < 1024 * 1024) return `${Math.round(value / 1024)} KB`;
  return `${(value / 1024 / 1024).toFixed(1)} MB`;
}

const UPDATE_META_KEY = 'update.download.meta';

function updateDirectory() {
  return `${FileSystem.documentDirectory}updates/`;
}

export default function OtherSettingsScreen({ onBack }) {
  const { t } = useI18n();
  const [checking, setChecking] = useState(false);
  const [update, setUpdate] = useState(null);
  const [installing, setInstalling] = useState(false);
  const [phase, setPhase] = useState('idle'); // idle | downloading | ready | error
  const [progress, setProgress] = useState(0);
  const [received, setReceived] = useState(0);
  const [total, setTotal] = useState(0);
  const [fileUri, setFileUri] = useState('');
  const [downloadError, setDownloadError] = useState('');
  const taskRef = useRef(null);
  const runIdRef = useRef(0);
  const lastTickRef = useRef(0);
  const lastRenderRef = useRef(0);
  const tRef = useRef(t);

  useEffect(() => {
    tRef.current = t;
  }, [t]);

  const resetDownload = () => {
    runIdRef.current += 1;
    taskRef.current = null;
    setPhase('idle');
    setProgress(0);
    setReceived(0);
    setTotal(0);
    setFileUri('');
    setDownloadError('');
  };

  useEffect(
    () => () => {
      runIdRef.current += 1;
      taskRef.current?.pauseAsync?.().catch(() => {});
    },
    [],
  );

  useEffect(() => {
    if (phase !== 'downloading') return undefined;
    lastTickRef.current = Date.now();
    const timer = setInterval(() => {
      if (Date.now() - lastTickRef.current > 30000) {
        runIdRef.current += 1;
        taskRef.current?.pauseAsync?.().catch(() => {});
        setDownloadError(tRef.current('update.downloadStalled'));
        setPhase('error');
      }
    }, 5000);
    return () => clearInterval(timer);
  }, [phase]);

  async function check() {
    setChecking(true);
    try {
      const info = await checkForUpdate();
      if (compareVersions(info.version, APP_VERSION) > 0 && info.url) {
        setUpdate(info);
        const raw = await AsyncStorage.getItem(UPDATE_META_KEY);
        let restored = false;
        if (raw) {
          try {
            const meta = JSON.parse(raw);
            if (meta?.version === info.version && meta?.uri) {
              const file = await FileSystem.getInfoAsync(meta.uri);
              if (file.exists) {
                setFileUri(meta.uri);
                setPhase('ready');
                setProgress(1);
                setReceived(file.size || meta.size || 0);
                setTotal(file.size || meta.size || Number(info.size) || 0);
                setDownloadError('');
                restored = true;
              }
            }
          } catch {
            // Corrupt metadata: fall through and download again.
          }
        }
        if (!restored) {
          resetDownload();
          setTotal(Number(info.size) || 0);
        }
      } else {
        Alert.alert(t('update.latestTitle'), t('update.latestBody', { version: APP_VERSION }));
      }
    } catch (error) {
      Alert.alert(t('update.failedTitle'), error?.message || t('update.failedBody'));
    } finally {
      setChecking(false);
    }
  }

  async function startDownload() {
    if (!update?.url || phase === 'downloading') return;
    if (!FileSystem.documentDirectory) {
      setDownloadError(t('update.downloadFailed'));
      setPhase('error');
      return;
    }
    const runId = runIdRef.current + 1;
    runIdRef.current = runId;
    const expectedSize = Number(update.size) || 0;
    const directory = updateDirectory();
    const target = `${directory}xjtu-schedule-helper-${update.version || 'latest'}.apk`;
    setPhase('downloading');
    setProgress(0);
    setReceived(0);
    setTotal(expectedSize);
    setFileUri('');
    setDownloadError('');
    lastTickRef.current = Date.now();
    lastRenderRef.current = 0;

    try {
      await FileSystem.makeDirectoryAsync(directory, { intermediates: true }).catch(() => {});
      await FileSystem.deleteAsync(target, { idempotent: true }).catch(() => {});
      const task = FileSystem.createDownloadResumable(update.url, target, {}, (snapshot) => {
        if (runId !== runIdRef.current) return;
        const written = Number(snapshot.totalBytesWritten) || 0;
        const expected =
          Number(snapshot.totalBytesExpectedToWrite) > 0
            ? Number(snapshot.totalBytesExpectedToWrite)
            : expectedSize;
        lastTickRef.current = Date.now();
        const now = Date.now();
        if (now - lastRenderRef.current > 120 || (expected > 0 && written >= expected)) {
          lastRenderRef.current = now;
          setReceived(written);
          if (expected > 0) setTotal(expected);
          setProgress(expected > 0 ? Math.min(1, written / expected) : 0);
        }
      });
      taskRef.current = task;
      const result = await task.downloadAsync();
      if (runId !== runIdRef.current) return;
      if (!result?.uri) throw new Error(t('update.downloadFailed'));
      if (result.status && result.status !== 200 && result.status !== 206) {
        throw new Error(`HTTP ${result.status}`);
      }
      const info = await FileSystem.getInfoAsync(result.uri);
      if (!info.exists) throw new Error(t('update.downloadFailed'));
      if (expectedSize && info.size && Math.abs(info.size - expectedSize) > 1024) {
        throw new Error(
          `${t('update.downloadSizeMismatch')}（${info.size} / ${expectedSize}）`,
        );
      }
      setFileUri(result.uri);
      setProgress(1);
      setReceived(info.size || expectedSize);
      setTotal(info.size || expectedSize);
      setPhase('ready');
      await AsyncStorage.setItem(
        UPDATE_META_KEY,
        JSON.stringify({
          version: update.version,
          uri: result.uri,
          size: info.size || expectedSize,
        }),
      ).catch(() => {});
    } catch (error) {
      if (runId !== runIdRef.current) return;
      setDownloadError(error?.message || t('update.downloadFailed'));
      setPhase('error');
    } finally {
      if (runId === runIdRef.current) taskRef.current = null;
    }
  }

  async function cancelDownload() {
    runIdRef.current += 1;
    taskRef.current?.pauseAsync?.().catch(() => {});
    taskRef.current = null;
    setPhase('idle');
    setProgress(0);
    setReceived(0);
    setFileUri('');
    setDownloadError('');
  }

  async function install() {
    if (!fileUri) {
      Alert.alert(t('update.installFailedTitle'), t('update.downloadFailed'));
      return;
    }
    setInstalling(true);
    try {
      if (Platform.OS === 'android') {
        // Android 7+ 不允许把 file:// 直接交给安装器；先换成 FileProvider 的 content://。
        const contentUri = await FileSystem.getContentUriAsync(fileUri);
        await IntentLauncher.startActivityAsync('android.intent.action.VIEW', {
          data: contentUri,
          // FLAG_GRANT_READ_URI_PERMISSION | FLAG_ACTIVITY_NEW_TASK
          flags: 1 | 0x10000000,
          type: 'application/vnd.android.package-archive',
          category: 'android.intent.category.DEFAULT',
        });
      } else {
        await Linking.openURL(update.url);
      }
    } catch (error) {
      Alert.alert(
        t('update.installFailedTitle'),
        `${error?.message || t('update.failedBody')}\n\n${t('update.browserFallback')}`,
        [
          { text: t('common.cancel'), style: 'cancel' },
          {
            text: t('update.browserOpen'),
            onPress: () => Linking.openURL(update.url).catch(() => {}),
          },
        ],
      );
    } finally {
      setInstalling(false);
    }
  }

  const percent = Math.round(progress * 100);
  const shownTotal = total || Number(update?.size) || 0;

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={onBack} style={styles.back} accessibilityLabel={t('profile.back')}>
          <Ionicons name="chevron-back" size={24} color={colors.ink} />
        </TouchableOpacity>
        <Text style={styles.title}>{t('profile.otherSettingsTitle')}</Text>
        <View style={styles.back} />
      </View>

      <View style={styles.card}>
        <Text style={styles.section}>{t('update.section')}</Text>
        <View style={styles.row}>
          <Text style={styles.rowLabel}>{t('update.currentVersion')}</Text>
          <Text style={styles.rowValue}>{APP_VERSION}</Text>
        </View>
        {update ? (
          <View style={styles.updateBox}>
            <Text style={styles.updateTitle}>{t('update.available', { version: update.version })}</Text>
            {update.notes ? <Text style={styles.notes}>{update.notes}</Text> : null}

            {phase === 'downloading' ? (
              <View style={styles.progressBlock}>
                <View style={styles.progressTrack}>
                  <View style={[styles.progressFill, { width: `${Math.max(2, percent)}%` }]} />
                </View>
                <View style={styles.progressMeta}>
                  <Text style={styles.progressText}>
                    {t('update.downloading', { percent })}
                  </Text>
                  <Text style={styles.progressBytes}>
                    {formatBytes(received)} / {formatBytes(shownTotal)}
                  </Text>
                </View>
                <TouchableOpacity onPress={cancelDownload} style={styles.textButton}>
                  <Text style={styles.textButtonLabel}>{t('update.cancel')}</Text>
                </TouchableOpacity>
              </View>
            ) : phase === 'ready' ? (
              <>
                <TouchableOpacity
                  style={[styles.button, installing && styles.buttonDisabled]}
                  onPress={install}
                  disabled={installing}
                >
                  {installing ? (
                    <ActivityIndicator color="#fff" />
                  ) : (
                    <Text style={styles.buttonText}>{t('update.installNow')}</Text>
                  )}
                </TouchableOpacity>
                <Text style={styles.readyText}>{t('update.ready')}</Text>
                {Platform.OS === 'android' ? (
                  <TouchableOpacity
                    onPress={() => Linking.openSettings().catch(() => {})}
                    style={styles.browserButton}
                  >
                    <Text style={styles.browserText}>{t('update.openSettings')}</Text>
                  </TouchableOpacity>
                ) : null}
              </>
            ) : (
              <TouchableOpacity style={styles.button} onPress={startDownload}>
                <Text style={styles.buttonText}>
                  {phase === 'error' ? t('update.retry') : t('update.download')}
                  {update.size ? ` · ${formatBytes(update.size)}` : ''}
                </Text>
              </TouchableOpacity>
            )}

            {downloadError ? <Text style={styles.errorText}>{downloadError}</Text> : null}
            {update.url ? (
              <TouchableOpacity
                onPress={() => Linking.openURL(update.url).catch(() => {})}
                style={styles.browserButton}
              >
                <Text style={styles.browserText}>{t('update.browserFallback')}</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        ) : (
          <TouchableOpacity
            style={[styles.button, checking && styles.buttonDisabled]}
            onPress={check}
            disabled={checking}
          >
            {checking ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={styles.buttonText}>{t('update.check')}</Text>
            )}
          </TouchableOpacity>
        )}
        <Text style={styles.hint}>{t('update.hint')}</Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  header: {
    height: 54,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
  },
  back: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 17, fontWeight: '700', color: colors.ink },
  card: {
    margin: spacing.lg,
    padding: spacing.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
  },
  section: { fontSize: 13, fontWeight: '600', color: colors.muted, marginBottom: spacing.md },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: spacing.md },
  rowLabel: { fontSize: 15, color: colors.ink },
  rowValue: { fontSize: 15, color: colors.muted, fontVariant: ['tabular-nums'] },
  button: {
    marginTop: spacing.lg,
    minHeight: 44,
    borderRadius: radius.md,
    backgroundColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonDisabled: { opacity: 0.6 },
  buttonText: { color: '#fff', fontSize: 15, fontWeight: '600' },
  updateBox: { marginTop: spacing.md, padding: spacing.md, borderRadius: radius.md, backgroundColor: '#EEF3FF' },
  updateTitle: { fontSize: 15, fontWeight: '700', color: colors.ink },
  notes: { marginTop: 6, fontSize: 13, lineHeight: 19, color: colors.muted },
  progressBlock: { marginTop: spacing.md },
  progressTrack: {
    height: 8,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(47, 107, 255, 0.16)',
    overflow: 'hidden',
  },
  progressFill: {
    height: 8,
    borderRadius: radius.pill,
    backgroundColor: colors.accent,
  },
  progressMeta: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 8,
    gap: 8,
  },
  progressText: { fontSize: 12, fontWeight: '700', color: colors.ink },
  progressBytes: { fontSize: 11, color: colors.muted, fontVariant: ['tabular-nums'] },
  readyText: { marginTop: 8, fontSize: 11.5, color: colors.success, textAlign: 'center' },
  errorText: { marginTop: 10, fontSize: 11.5, lineHeight: 16, color: colors.danger },
  textButton: { alignSelf: 'center', paddingVertical: 8 },
  textButtonLabel: { fontSize: 12, color: colors.muted, fontWeight: '600' },
  browserButton: { alignSelf: 'center', paddingVertical: 8, marginTop: 4 },
  browserText: { fontSize: 11.5, color: colors.accent, fontWeight: '600' },
  hint: { marginTop: spacing.md, fontSize: 12, lineHeight: 18, color: colors.muted },
});
