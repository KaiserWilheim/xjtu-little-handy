'use strict';

/**
 * 课表每日自动刷新调度器。
 *
 * 这个模块只负责时间窗口、队列、节流和汇总；真正的刷新由 api.js 注入，
 * 方便在不联网的情况下测试队列逻辑。
 */

const fs = require('node:fs');
const path = require('node:path');

const CHINA_OFFSET_MS = 8 * 60 * 60 * 1000;
const STUDENT_ID_RE = /^[A-Za-z0-9_-]{1,32}$/;

const DEFAULTS = Object.freeze({
  enabled: true,
  windowStart: '02:00',
  windowEnd: '06:00',
  gapMs: 5000,
  maxGapMs: 60000,
  maxAttempts: 2,
  retryDelayMs: 60000,
  pauseMs: 5 * 60 * 1000,
  maxConsecutiveFailures: 10,
  dryRun: false,
});

function envFlag(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  return !['0', 'false', 'no', 'off'].includes(String(value).trim().toLowerCase());
}

function envInt(value, fallback, min, max) {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function parseClock(value, fallback) {
  const match = String(value || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return fallback;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return fallback;
  return String(hour).padStart(2, '0') + ':' + String(minute).padStart(2, '0');
}

function clockMinutes(value) {
  const parts = String(value).split(':').map(Number);
  return parts[0] * 60 + parts[1];
}

function readConfig(env = process.env) {
  const gapMs = envInt(env.AUTO_REFRESH_GAP_MS, DEFAULTS.gapMs, 1000, 10 * 60 * 1000);
  return {
    enabled: envFlag(env.AUTO_REFRESH_ENABLED, DEFAULTS.enabled),
    windowStart: parseClock(env.AUTO_REFRESH_WINDOW_START, DEFAULTS.windowStart),
    windowEnd: parseClock(env.AUTO_REFRESH_WINDOW_END, DEFAULTS.windowEnd),
    gapMs,
    maxGapMs: Math.max(
      gapMs,
      envInt(env.AUTO_REFRESH_MAX_GAP_MS, DEFAULTS.maxGapMs, gapMs, 30 * 60 * 1000),
    ),
    maxAttempts: envInt(env.AUTO_REFRESH_MAX_ATTEMPTS, DEFAULTS.maxAttempts, 1, 5),
    retryDelayMs: envInt(env.AUTO_REFRESH_RETRY_DELAY_MS, DEFAULTS.retryDelayMs, 0, 10 * 60 * 1000),
    pauseMs: envInt(env.AUTO_REFRESH_PAUSE_MS, DEFAULTS.pauseMs, 0, 30 * 60 * 1000),
    maxConsecutiveFailures: envInt(
      env.AUTO_REFRESH_MAX_CONSECUTIVE_FAILURES,
      DEFAULTS.maxConsecutiveFailures,
      1,
      100,
    ),
    dryRun: envFlag(env.AUTO_REFRESH_DRY_RUN, DEFAULTS.dryRun),
  };
}

function chinaParts(input = Date.now()) {
  const date = input instanceof Date ? input : new Date(input);
  const shifted = new Date(date.getTime() + CHINA_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth() + 1;
  const day = shifted.getUTCDate();
  return {
    year,
    month,
    day,
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
    second: shifted.getUTCSeconds(),
    dateKey:
      String(year) +
      '-' +
      String(month).padStart(2, '0') +
      '-' +
      String(day).padStart(2, '0'),
  };
}

function chinaDateKey(input = Date.now()) {
  return chinaParts(input).dateKey;
}

function chinaTimestamp(year, month, day, minutes) {
  const hour = Math.floor(minutes / 60);
  const minute = minutes % 60;
  return Date.UTC(year, month - 1, day, hour - 8, minute, 0, 0);
}

function addDays(parts, days) {
  const date = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + days));
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
  };
}

function windowForDate(parts, config) {
  return {
    start: chinaTimestamp(parts.year, parts.month, parts.day, clockMinutes(config.windowStart)),
    end: chinaTimestamp(parts.year, parts.month, parts.day, clockMinutes(config.windowEnd)),
  };
}

function nextRunAt(input, config = readConfig()) {
  const nowMs = input instanceof Date ? input.getTime() : Number(input);
  const parts = chinaParts(nowMs);
  const window = windowForDate(parts, config);
  if (nowMs < window.start) {
    return { at: window.start, reason: 'before-window' };
  }
  if (nowMs < window.end) {
    return { at: nowMs, reason: 'catch-up' };
  }
  const tomorrow = addDays(parts, 1);
  return { at: windowForDate(tomorrow, config).start, reason: 'next-day' };
}

function planQueue(studentIds) {
  const seen = new Set();
  const result = [];
  for (const raw of Array.isArray(studentIds) ? studentIds : []) {
    const id = String(raw || '').trim();
    if (!STUDENT_ID_RE.test(id) || seen.has(id)) continue;
    seen.add(id);
    result.push(id);
  }
  return result.sort();
}

function maskStudentId(studentId) {
  const value = String(studentId || '');
  if (value.length <= 4) return '***';
  return value.slice(0, 2) + '***' + value.slice(-2);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function readState(stateFile) {
  if (!stateFile) return null;
  try {
    return JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  } catch {
    return null;
  }
}

function writeState(stateFile, state, logger) {
  if (!stateFile) return;
  try {
    fs.mkdirSync(path.dirname(stateFile), { recursive: true });
    const tmp = stateFile + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2) + '\n', {
      encoding: 'utf8',
      mode: 0o600,
    });
    fs.renameSync(tmp, stateFile);
  } catch (error) {
    logger?.warn?.('[auto-refresh] 写入状态失败：', error.message);
  }
}

function createLogger(logger) {
  return {
    info: (...args) => (logger?.log || logger?.info || (() => {})).call(logger, ...args),
    warn: (...args) => (logger?.warn || logger?.error || (() => {})).call(logger, ...args),
    error: (...args) => (logger?.error || logger?.warn || (() => {})).call(logger, ...args),
  };
}

/**
 * 启动每日队列。返回 { stop, runNow } 供测试或受控验证使用。
 * runNow 默认只会在窗口内运行，避免在生产环境中午误触发。
 */
function startAutoRefresh({
  listStudentIds,
  refreshStudent,
  stateFile,
  logger = console,
  config = readConfig(),
  now = Date.now,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
} = {}) {
  if (typeof listStudentIds !== 'function' || typeof refreshStudent !== 'function') {
    throw new TypeError('startAutoRefresh 需要 listStudentIds 和 refreshStudent');
  }

  const log = createLogger(logger);
  const current = { ...DEFAULTS, ...config };
  if (clockMinutes(current.windowEnd) <= clockMinutes(current.windowStart)) {
    throw new Error('AUTO_REFRESH_WINDOW_END 必须晚于 AUTO_REFRESH_WINDOW_START');
  }

  let timer = null;
  let stopped = false;
  let running = false;
  let gapMs = current.gapMs;
  let skipDate = null;

  const initialState = readState(stateFile);
  if (
    current.enabled &&
    initialState?.date === chinaDateKey(now()) &&
    initialState?.status === 'completed'
  ) {
    skipDate = initialState.date;
  }

  function scheduleNext() {
    if (stopped || !current.enabled) return;
    const today = chinaDateKey(now());
    let target;
    if (skipDate === today) {
      const parts = chinaParts(now());
      target = windowForDate(addDays(parts, 1), current).start;
    } else {
      target = nextRunAt(now(), current).at;
    }
    const delay = Math.max(0, target - now());
    if (timer) clearTimer(timer);
    timer = setTimer(() => {
      timer = null;
      runNow().catch((error) => {
        log.error('[auto-refresh] 队列异常：', error);
        scheduleNext();
      });
    }, delay);
    timer?.unref?.();
  }

  async function attemptStudent(studentId, summary) {
    let lastResult = null;
    for (let attempt = 1; attempt <= current.maxAttempts; attempt += 1) {
      try {
        lastResult = await refreshStudent(studentId, { source: 'auto', attempt });
      } catch (error) {
        lastResult = {
          status: 'failed',
          retryable: true,
          message: error instanceof Error ? error.message : String(error),
          code: error?.code || 'AUTO_REFRESH_FAILED',
        };
      }
      summary.attempts += 1;
      if (lastResult?.status !== 'failed' || !lastResult.retryable) break;
      if (attempt >= current.maxAttempts) break;
      if (now() >= summary.endAt) break;
      summary.retries += 1;
      log.warn(
        '[auto-refresh] ' +
          maskStudentId(studentId) +
          ' 第 ' +
          attempt +
          ' 次失败（' +
          (lastResult.code || 'FAILED') +
          '），' +
          Math.round(current.retryDelayMs / 1000) +
          ' 秒后重试',
      );
      await sleep(current.retryDelayMs);
      if (now() >= summary.endAt) break;
    }
    return lastResult || { status: 'failed', retryable: false, code: 'AUTO_REFRESH_EMPTY' };
  }

  async function runNow({ force = false } = {}) {
    if (!current.enabled) {
      return { skipped: 'disabled' };
    }
    if (running) {
      return { skipped: 'already-running' };
    }

    const startedMs = now();
    const parts = chinaParts(startedMs);
    const window = windowForDate(parts, current);
    if (!force && (startedMs < window.start || startedMs >= window.end)) {
      return { skipped: 'outside-window' };
    }
    if (skipDate === parts.dateKey && !force) {
      return { skipped: 'already-completed-today' };
    }

    running = true;
    gapMs = current.gapMs;
    let consecutiveFailures = 0;
    const summary = {
      date: parts.dateKey,
      status: 'running',
      startedAt: new Date(startedMs).toISOString(),
      finishedAt: null,
      total: 0,
      processed: 0,
      refreshed: 0,
      unchanged: 0,
      skipped: 0,
      failed: 0,
      deferred: 0,
      attempts: 0,
      retries: 0,
      dryRun: current.dryRun,
      startMs: startedMs,
      endAt: window.end,
    };

    try {
      const studentIds = planQueue(await listStudentIds());
      summary.total = studentIds.length;
      writeState(stateFile, summary, log);
      log.info(
        '[auto-refresh] 开始 ' +
          parts.dateKey +
          '：' +
          studentIds.length +
          ' 个用户，窗口 ' +
          current.windowStart +
          '-' +
          current.windowEnd +
          '，间隔 ' +
          current.gapMs +
          'ms' +
          (current.dryRun ? '（dry-run）' : ''),
      );

      for (let index = 0; index < studentIds.length; index += 1) {
        if (stopped || now() >= summary.endAt) {
          summary.deferred = studentIds.length - index;
          break;
        }

        const studentId = studentIds[index];
        let result;
        if (current.dryRun) {
          result = { status: 'dry_run', retryable: false };
          summary.attempts += 1;
        } else {
          result = await attemptStudent(studentId, summary);
        }

        summary.processed += 1;
        switch (result.status) {
          case 'refreshed':
          case 'ok':
            summary.refreshed += 1;
            break;
          case 'unchanged':
            summary.unchanged += 1;
            break;
          case 'skipped':
          case 'session_expired':
          case 'dry_run':
            summary.skipped += 1;
            break;
          default:
            summary.failed += 1;
            break;
        }

        if (result.status === 'refreshed' || result.status === 'unchanged') {
          consecutiveFailures = 0;
          if (gapMs > current.gapMs) gapMs = Math.max(current.gapMs, gapMs - 1000);
        } else if (result.status === 'failed') {
          consecutiveFailures += 1;
          gapMs = Math.min(current.maxGapMs, Math.max(current.gapMs, Math.round(gapMs * 2)));
          if (consecutiveFailures === 3 && current.pauseMs > 0) {
            log.warn(
              '[auto-refresh] 连续 3 个失败，暂停 ' + Math.round(current.pauseMs / 1000) + ' 秒',
            );
            await sleep(current.pauseMs);
          }
          if (consecutiveFailures >= current.maxConsecutiveFailures) {
            summary.status = 'aborted';
            summary.aborted = 'too_many_failures';
            log.error('[auto-refresh] 连续 ' + consecutiveFailures + ' 个失败，停止今天的队列');
            break;
          }
        }

        log.info(
          '[auto-refresh] ' +
            maskStudentId(studentId) +
            ' ' +
            result.status +
            (result.message ? '：' + result.message : '') +
            '（' +
            summary.processed +
            '/' +
            summary.total +
            '）',
        );

        if (index >= studentIds.length - 1) break;
        if (now() >= summary.endAt) {
          summary.deferred = studentIds.length - index - 1;
          break;
        }
        const wait = current.dryRun ? 0 : gapMs;
        if (wait > 0) await sleep(wait);
      }
    } catch (error) {
      summary.status = 'failed';
      summary.error = error instanceof Error ? error.message : String(error);
      log.error('[auto-refresh] 队列失败：', error);
    } finally {
      summary.finishedAt = new Date(now()).toISOString();
      summary.processed = summary.refreshed + summary.unchanged + summary.skipped + summary.failed;
      if (summary.status === 'running') {
        summary.status = summary.dryRun ? 'dry_run' : 'completed';
      }
      writeState(stateFile, summary, log);
      log.info(
        '[auto-refresh] 结束 ' +
          summary.date +
          '：刷新 ' +
          summary.refreshed +
          '，未变化 ' +
          summary.unchanged +
          '，跳过 ' +
          summary.skipped +
          '，失败 ' +
          summary.failed +
          '，顺延 ' +
          summary.deferred +
          '，状态 ' +
          summary.status,
      );
      if (
        summary.status === 'completed' ||
        summary.status === 'dry_run' ||
        summary.status === 'aborted' ||
        summary.status === 'failed'
      ) {
        skipDate = summary.date;
      }
      running = false;
      scheduleNext();
    }

    return summary;
  }

  if (!current.enabled) {
    log.info('[auto-refresh] 已禁用（AUTO_REFRESH_ENABLED=0）');
    return { stop() {}, runNow: async () => ({ skipped: 'disabled' }) };
  }

  log.info(
    '[auto-refresh] 已启动：每天 ' +
      current.windowStart +
      '-' +
      current.windowEnd +
      '（Asia/Shanghai），间隔 ' +
      current.gapMs +
      'ms 起步',
  );
  scheduleNext();

  return {
    stop() {
      stopped = true;
      if (timer) clearTimer(timer);
      timer = null;
    },
    runNow,
  };
}

module.exports = {
  CHINA_OFFSET_MS,
  DEFAULTS,
  parseClock,
  readConfig,
  chinaParts,
  chinaDateKey,
  chinaTimestamp,
  nextRunAt,
  windowForDate,
  planQueue,
  maskStudentId,
  startAutoRefresh,
};
