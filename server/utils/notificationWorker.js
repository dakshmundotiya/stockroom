const mongoose = require('mongoose');
const { Product: DefaultProduct } = require('../models');
const { reconcileProductAlertsBatch: defaultReconcileBatch } = require('./notifications');

const DEFAULT_POLL_INTERVAL_MS = 60000;
const MIN_POLL_INTERVAL_MS = 5000;
const DEFAULT_BATCH_SIZE = 25;
const DEFAULT_MAX_CHUNKS_PER_TICK = 4;
const DEFAULT_STARTUP_DELAY_MS = 10000;

const sanitize = (msg) => String(msg || 'Unknown worker error').slice(0, 300);

const parsePositiveInt = (raw, fallback, min = 1) => {
  const num = Number.parseInt(raw, 10);
  return Number.isInteger(num) && num >= min ? num : fallback;
};

/**
 * Dependency-injected Periodic Notification Recovery Worker Factory.
 *
 * Uses the compound partial index idx_products_notif_pending
 * ({ notificationReconciliationPending: 1, _id: 1 } where notificationReconciliationPending: true)
 * with ascending _id cursor pagination so:
 * - Settled catalogs perform zero collection scans (IXSCAN returning []).
 * - Failed batches stay pending in MongoDB without causing unbounded loops inside one tick.
 * - Independent workers (separate instances or multi-connection tests) hold isolated
 *   isTickRunning guards and contend safely through the reconciliation engine's fences.
 * - RECOVERY_WORKER NEVER creates RESTOCKED notifications.
 */
function createNotificationWorker({
  connection = mongoose.connection,
  Product = DefaultProduct,
  reconcileBatch = defaultReconcileBatch,
  pollIntervalMs = parsePositiveInt(
    process.env.NOTIFICATION_WORKER_INTERVAL_MS,
    DEFAULT_POLL_INTERVAL_MS,
    MIN_POLL_INTERVAL_MS
  ),
  batchSize = DEFAULT_BATCH_SIZE,
  maxChunksPerTick = DEFAULT_MAX_CHUNKS_PER_TICK,
  startupDelayMs = DEFAULT_STARTUP_DELAY_MS,
  randomFn = Math.random,
  logger = console,
} = {}) {
  let running = false;
  let isTickRunning = false;
  let timer = null;
  let activeTickPromise = null;
  let lastTickAt = null;
  let lastProcessedCount = 0;
  let lastTickError = null;

  const isDisabledByEnv = () =>
    process.env.NODE_ENV === 'test' ||
    String(process.env.NOTIFICATION_WORKER_ENABLED || '').toLowerCase() === 'false';

  const scheduleNext = (baseDelayMs) => {
    if (!running) return;
    const jitter = Math.floor((randomFn() * 0.2 - 0.1) * baseDelayMs); // ±10%
    const delay = Math.max(MIN_POLL_INTERVAL_MS, baseDelayMs + jitter);
    timer = setTimeout(async () => {
      timer = null;
      await runTick();
      scheduleNext(pollIntervalMs);
    }, delay);
    if (typeof timer.unref === 'function') {
      timer.unref();
    }
  };

  async function runTick(overrides = {}) {
    if (isTickRunning) {
      return {
        skipped: true,
        reason: 'tick_already_running',
        chunksRun: 0,
        processedCount: 0,
        failedChunks: 0,
        lastError: null,
      };
    }

    if (connection && connection.readyState !== 1) {
      return {
        skipped: true,
        reason: 'db_disconnected',
        chunksRun: 0,
        processedCount: 0,
        failedChunks: 0,
        lastError: null,
      };
    }

    const effectiveBatchSize = parsePositiveInt(overrides.batchSize, batchSize, 1);
    const effectiveMaxChunks = parsePositiveInt(overrides.maxChunksPerTick, maxChunksPerTick, 1);

    isTickRunning = true;
    const execPromise = (async () => {
      let lastSeenId = null;
      let chunksRun = 0;
      let processedCount = 0;
      let failedChunks = 0;
      let lastError = null;

      try {
        while (chunksRun < effectiveMaxChunks) {
          const filter = { notificationReconciliationPending: true };
          if (lastSeenId !== null) {
            filter._id = { $gt: lastSeenId };
          }

          const pendingDocs = await Product.find(filter, { _id: 1 })
            .sort({ _id: 1 })
            .limit(effectiveBatchSize)
            .lean();

          if (!Array.isArray(pendingDocs) || pendingDocs.length === 0) break;

          chunksRun += 1;
          lastSeenId = pendingDocs[pendingDocs.length - 1]._id;
          const chunkIds = pendingDocs.map((d) => String(d._id));

          try {
            // Strictly passes source: 'RECOVERY_WORKER' — never emits RESTOCKED notifications
            const res = await reconcileBatch(chunkIds, {
              source: 'RECOVERY_WORKER',
              referenceId: `worker-tick-${chunksRun}`,
              allowNewAlerts: true,
            });
            processedCount += Number(res?.reconciledCount || 0);
            if (res?.failed) {
              failedChunks += 1;
              lastError = sanitize(res.errorMessage || 'Batch reconciliation failed');
              // Failed products stay notificationReconciliationPending: true in MongoDB;
              // lastSeenId advances so this tick never retries them in an unbounded loop.
            }
          } catch (chunkErr) {
            failedChunks += 1;
            lastError = sanitize(chunkErr?.message);
            logger.error('[Notification Worker Chunk Failed]', {
              chunkIndex: chunksRun,
              productCount: chunkIds.length,
              firstId: chunkIds[0],
              lastId: chunkIds[chunkIds.length - 1],
              errorCode: chunkErr?.code || 'UNKNOWN',
              errorMessage: lastError,
            });
          }

          // Fewer than batchSize returned => reached end of pending backlog for this tick
          if (pendingDocs.length < effectiveBatchSize) break;
        }

        lastTickAt = new Date();
        lastProcessedCount = processedCount;
        lastTickError = lastError;

        return {
          skipped: false,
          chunksRun,
          processedCount,
          failedChunks,
          lastError,
        };
      } catch (tickErr) {
        lastTickAt = new Date();
        lastProcessedCount = processedCount;
        lastTickError = sanitize(tickErr?.message);
        logger.error('[Notification Worker Tick Failed]', {
          errorCode: tickErr?.code || 'UNKNOWN',
          errorMessage: lastTickError,
        });
        return {
          skipped: false,
          chunksRun,
          processedCount,
          failedChunks: failedChunks + 1,
          lastError: lastTickError,
        };
      } finally {
        isTickRunning = false;
        activeTickPromise = null;
      }
    })();

    activeTickPromise = execPromise;
    return execPromise;
  }

  function start(options = {}) {
    if (running || isDisabledByEnv()) return false;
    running = true;
    const baseStartup = Number.isFinite(options.startupDelayMs)
      ? Math.max(0, options.startupDelayMs)
      : startupDelayMs;
    const staggered = baseStartup + Math.floor(randomFn() * 5000);
    timer = setTimeout(async () => {
      timer = null;
      await runTick();
      scheduleNext(options.pollIntervalMs || pollIntervalMs);
    }, staggered);
    if (typeof timer.unref === 'function') {
      timer.unref();
    }
    return true;
  }

  async function stop({ timeoutMs = 5000 } = {}) {
    running = false;
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (activeTickPromise) {
      let timeoutHandle;
      try {
        await Promise.race([
          activeTickPromise.catch(() => {}),
          new Promise((resolve) => {
            timeoutHandle = setTimeout(resolve, timeoutMs);
            if (typeof timeoutHandle.unref === 'function') timeoutHandle.unref();
          }),
        ]);
      } finally {
        clearTimeout(timeoutHandle);
      }
    }
  }

  const getDisabledReason = () => {
    if (process.env.NODE_ENV === 'test') return 'disabled in test environment (NODE_ENV=test)';
    if (String(process.env.NOTIFICATION_WORKER_ENABLED || '').toLowerCase() === 'false') {
      return 'disabled via NOTIFICATION_WORKER_ENABLED=false';
    }
    return null;
  };

  function getStatus() {
    return {
      running,
      tickInProgress: isTickRunning,
      pollIntervalMs,
      batchSize,
      disabledReason: getDisabledReason(),
      lastTickAt,
      lastProcessedCount,
      lastError: lastTickError,
    };
  }

  return {
    start,
    stop,
    runTick,
    getStatus,
  };
}

// Default app-wide singleton worker
const defaultWorker = createNotificationWorker();

module.exports = {
  DEFAULT_POLL_INTERVAL_MS,
  DEFAULT_BATCH_SIZE,
  DEFAULT_MAX_CHUNKS_PER_TICK,
  createNotificationWorker,
  startNotificationWorker: defaultWorker.start,
  stopNotificationWorker: defaultWorker.stop,
  runNotificationWorkerTick: defaultWorker.runTick,
  getNotificationWorkerStatus: defaultWorker.getStatus,
};
