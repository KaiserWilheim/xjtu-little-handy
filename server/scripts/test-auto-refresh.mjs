import assert from 'node:assert/strict';
import autoRefresh from '../lib/auto-refresh.js';

const {
  DEFAULTS,
  chinaParts,
  chinaTimestamp,
  nextRunAt,
  planQueue,
  maskStudentId,
  startAutoRefresh,
} = autoRefresh;

const config = {
  ...DEFAULTS,
  windowStart: '02:00',
  windowEnd: '06:00',
  gapMs: 5000,
  maxGapMs: 60000,
};

const start = chinaTimestamp(2026, 12, 9, 2 * 60);
const end = chinaTimestamp(2026, 12, 9, 6 * 60);
const parts = chinaParts(start);
assert.equal(parts.hour, 2);
assert.equal(parts.minute, 0);

assert.equal(nextRunAt(start - 1, config).at, start);
assert.equal(nextRunAt(start - 1, config).reason, 'before-window');
assert.equal(nextRunAt(start + 60_000, config).at, start + 60_000);
assert.equal(nextRunAt(start + 60_000, config).reason, 'catch-up');
assert.equal(nextRunAt(end, config).at, chinaTimestamp(2026, 12, 10, 2 * 60));
assert.equal(nextRunAt(end, config).reason, 'next-day');

const ids = planQueue(['2023002', 'bad id', '2023001', '2023002', '2023003', '']);
assert.deepEqual(ids, ['2023001', '2023002', '2023003']);

const many = Array.from({ length: 150 }, (_, index) => String(2023000 + index));
assert.equal(planQueue(many).length, 150);
assert.equal(planQueue(many)[0], '2023000');

assert.equal(maskStudentId('2023001'), '20***01');
assert.equal(maskStudentId('123'), '***');

let timerCalls = 0;
const handle = startAutoRefresh({
  listStudentIds: async () => ['2023002', '2023001', '2023001', 'bad id'],
  refreshStudent: async () => {
    throw new Error('dry-run 不应该调用 refreshStudent');
  },
  config: {
    ...DEFAULTS,
    windowStart: '00:00',
    windowEnd: '06:00',
    gapMs: 1000,
    dryRun: true,
  },
  now: () => start,
  setTimer: () => {
    timerCalls += 1;
    return { unref() {} };
  },
  clearTimer: () => {},
  logger: { log() {}, warn() {}, error() {} },
});
const summary = await handle.runNow({ force: true });
handle.stop();
assert.equal(summary.total, 2);
assert.equal(summary.processed, 2);
assert.equal(summary.skipped, 2);
assert.equal(summary.status, 'dry_run');
assert.equal(timerCalls > 0, true);

console.log('auto-refresh tests passed');
