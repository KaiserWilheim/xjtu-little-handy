import { Component } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { colors } from '../theme';

/**
 * 兜底错误页：渲染期异常时不再直接闪退，而是把错误信息显示出来，
 * 方便截图反馈（Release 包里拿不到 log，这是最省事的办法）。
 */
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
    this.handleRetry = this.handleRetry.bind(this);
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error('[app] 界面渲染出错', error, info?.componentStack);
  }

  handleRetry() {
    this.setState({ error: null });
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const detail = [error?.message || String(error), error?.stack]
      .filter(Boolean)
      .join('\n\n');
    return (
      <View style={styles.container}>
        <Text style={styles.title}>启动遇到问题</Text>
        <Text style={styles.subtitle}>把下面的信息截图发给我，就能定位具体原因。</Text>
        <ScrollView style={styles.detailBox} contentContainerStyle={styles.detailContent}>
          <Text selectable style={styles.detail}>
            {detail || '未知错误'}
          </Text>
        </ScrollView>
        <Pressable
          onPress={this.handleRetry}
          style={({ pressed }) => [styles.button, pressed && styles.pressed]}
        >
          <Text style={styles.buttonText}>重试</Text>
        </Pressable>
      </View>
    );
  }
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.bg,
    paddingHorizontal: 24,
    paddingTop: 96,
    paddingBottom: 32,
  },
  title: {
    fontSize: 22,
    fontWeight: '700',
    color: colors.ink,
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 14,
    color: colors.muted,
    marginBottom: 16,
    lineHeight: 20,
  },
  detailBox: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.line,
  },
  detailContent: {
    padding: 14,
  },
  detail: {
    fontSize: 12,
    color: colors.ink,
    lineHeight: 18,
  },
  button: {
    marginTop: 16,
    borderRadius: 12,
    backgroundColor: colors.accent,
    paddingVertical: 14,
    alignItems: 'center',
  },
  pressed: {
    opacity: 0.85,
  },
  buttonText: {
    color: colors.white,
    fontSize: 16,
    fontWeight: '600',
  },
});
