/**
 * Unified Stockroom Backend Test Runner (zero external dependencies).
 *
 * Usage:
 *   npm test                                           # Runs all 17 offline suites
 *   node scripts/runTests.js                           # Same as npm test
 *   node scripts/runTests.js --list                    # List all registered suites
 *   node scripts/runTests.js --suite products          # Run one suite by key or filename
 *   node scripts/runTests.js products barcodes         # Run selected offline suites
 *   RUN_LIVE_TESTS=true node scripts/runTests.js --live
 *                                                      # Opt-in live Atlas suites ONLY
 *
 * Safety:
 * - Default mode NEVER connects to MongoDB Atlas and NEVER runs live suites.
 * - Live suites require BOTH `--live` AND `RUN_LIVE_TESTS=true`.
 * - Never prints .env values, MongoDB URIs, or credentials.
 * - Exits non-zero if any selected suite fails, times out, or cannot be matched.
 */

const path = require('path');
const { spawn } = require('child_process');

const SCRIPTS_DIR = __dirname;
const DEFAULT_TIMEOUT_MS = 60000;
const LIVE_TIMEOUT_MS = 180000;

const OFFLINE_SUITES = [
  { key: 'models', file: 'testModels.js', label: 'Schema Models & Validation' },
  { key: 'auth', file: 'testAuth.js', label: 'Authentication & Sessions' },
  { key: 'hardening', file: 'testHardening.js', label: 'Security & Stability Hardening' },
  { key: 'categories', file: 'testCategories.js', label: 'Category Management' },
  { key: 'products', file: 'testProducts.js', label: 'Product Catalog & CRUD' },
  { key: 'image-upload', file: 'testImageUpload.js', label: 'Cloudinary Image Uploads' },
  { key: 'stock', file: 'testStock.js', label: 'Stock Adjustments & Ledger' },
  { key: 'dashboard', file: 'testDashboard.js', label: 'Dashboard & Calculations' },
  { key: 'integration', file: 'testIntegration.js', label: 'Settings & Integration' },
  { key: 'sales', file: 'testSales.js', label: 'Sales & Billing (POS)' },
  { key: 'reports', file: 'testReports.js', label: 'Reports & CSV Exports' },
  { key: 'purchases', file: 'testPurchases.js', label: 'Suppliers & Purchases (WAC)' },
  { key: 'customers', file: 'testCustomers.js', label: 'Customer Management' },
  { key: 'expenses', file: 'testExpenses.js', label: 'Expenses & Profit Tracking' },
  { key: 'tax', file: 'testTax.js', label: 'GST & Tax Calculations' },
  { key: 'barcodes', file: 'testBarcodes.js', label: 'Barcodes & QR Codes' },
  { key: 'notifications', file: 'testNotifications.js', label: 'Notifications (Offline)' },
  { key: 'deployment', file: 'testDeployment.js', label: 'Single-Origin SPA & Deployment' },
  { key: 'demo', file: 'testDemo.js', label: 'Read-Only Demo Mode & Safety' },
];

const LIVE_SUITES = [
  {
    key: 'notifications-integration',
    file: 'testNotificationsIntegration.js',
    label: 'Notifications Live Atlas Integration',
  },
  {
    key: 'notifications-concurrency',
    file: 'testNotificationsConcurrency.js',
    label: 'Notifications Live Atlas Concurrency',
  },
];

const sanitizeOutput = (raw) =>
  String(raw || '')
    .replace(/mongodb(?:\+srv)?:\/\/[^\s"'`]+/gi, '[REDACTED_MONGO_URI]')
    .replace(/(password|passwd|pwd)\s*[:=]\s*[^\s,;]+/gi, '$1=[REDACTED]');

const parseAssertionCounts = (output) => {
  const text = String(output || '');
  const summaryMatch = text.match(/(\d+)\s+passed,\s*(\d+)\s+failed/i);
  if (summaryMatch) {
    return { passed: Number(summaryMatch[1]), failed: Number(summaryMatch[2]) };
  }

  const passedMatches = text.match(/^\s*(?:✅\s*)?PASS\b/gm);
  const failedMatches = text.match(/^\s*(?:❌\s*)?FAIL\b/gm);
  if (passedMatches || failedMatches) {
    return {
      passed: passedMatches ? passedMatches.length : 0,
      failed: failedMatches ? failedMatches.length : 0,
    };
  }

  return { passed: null, failed: null };
};

const parseArgs = (argv) => {
  const listOnly = argv.includes('--list');
  const includeLive = argv.includes('--live');
  const verbose = argv.includes('--verbose') || argv.includes('-v');
  const requested = [];

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--list' || arg === '--live' || arg === '--verbose' || arg === '-v') {
      continue;
    }
    if (arg === '--suite' || arg === '-s') {
      if (!argv[i + 1]) {
        return { error: 'Missing suite name after --suite.' };
      }
      requested.push(argv[i + 1]);
      i += 1;
      continue;
    }
    if (arg.startsWith('--suite=')) {
      const value = arg.slice('--suite='.length).trim();
      if (!value) {
        return { error: 'Missing suite name after --suite=.' };
      }
      requested.push(value);
      continue;
    }
    if (arg.startsWith('-')) {
      return { error: `Unknown flag: ${arg}` };
    }
    requested.push(arg);
  }

  return { listOnly, includeLive, verbose, requested };
};

const matchSuite = (token, catalog) => {
  const needle = String(token || '').trim().toLowerCase();
  return catalog.find(
    (suite) =>
      suite.key.toLowerCase() === needle ||
      suite.file.toLowerCase() === needle ||
      suite.file.toLowerCase() === `${needle}.js` ||
      suite.file.toLowerCase() === `test${needle}.js`
  );
};

let activeChild = null;
let interrupted = false;

const cleanupActiveChild = () => {
  if (activeChild && !activeChild.killed) {
    try {
      activeChild.kill('SIGTERM');
    } catch {
      // ignore cleanup error
    }
  }
};

process.on('SIGINT', () => {
  interrupted = true;
  cleanupActiveChild();
  process.exit(130);
});
process.on('SIGTERM', () => {
  interrupted = true;
  cleanupActiveChild();
  process.exit(143);
});

const runSuite = (suite, { timeoutMs, verbose }) =>
  new Promise((resolve) => {
    const startedAt = Date.now();
    const scriptPath = path.join(SCRIPTS_DIR, suite.file);
    let stdout = '';
    let stderr = '';
    let timedOut = false;

    const child = spawn(process.execPath, [scriptPath], {
      cwd: path.resolve(SCRIPTS_DIR, '..'),
      env: { ...process.env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    activeChild = child;

    const timer = setTimeout(() => {
      timedOut = true;
      cleanupActiveChild();
    }, timeoutMs);
    if (typeof timer.unref === 'function') timer.unref();

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });

    child.once('error', (err) => {
      clearTimeout(timer);
      activeChild = null;
      resolve({
        suite,
        ok: false,
        exitCode: -1,
        timedOut: false,
        durationMs: Date.now() - startedAt,
        passed: 0,
        failed: 1,
        output: sanitizeOutput(err.message),
      });
    });

    child.once('close', (code) => {
      clearTimeout(timer);
      activeChild = null;
      const combined = sanitizeOutput(`${stdout}\n${stderr}`);
      const counts = parseAssertionCounts(combined);
      const ok = !timedOut && code === 0 && (counts.failed === null || counts.failed === 0);

      if (verbose || !ok) {
        if (verbose) {
          console.log(combined.trim());
        } else {
          const tail = combined.trim().split(/\r?\n/).slice(-25).join('\n');
          if (tail) console.error(tail);
        }
      }

      resolve({
        suite,
        ok,
        exitCode: code,
        timedOut,
        durationMs: Date.now() - startedAt,
        passed: counts.passed,
        failed: counts.failed,
        output: combined,
      });
    });
  });

async function main() {
  const parsed = parseArgs(process.argv.slice(2));
  if (parsed.error) {
    console.error(`[Test Runner Error] ${parsed.error}`);
    process.exit(1);
  }

  if (parsed.listOnly) {
    console.log('Offline suites (default):');
    OFFLINE_SUITES.forEach((s) => console.log(`  - ${s.key.padEnd(16)} (${s.file}) — ${s.label}`));
    console.log('\nLive Atlas suites (opt-in: RUN_LIVE_TESTS=true --live):');
    LIVE_SUITES.forEach((s) => console.log(`  - ${s.key.padEnd(26)} (${s.file}) — ${s.label}`));
    process.exit(0);
  }

  const liveOptIn = String(process.env.RUN_LIVE_TESTS || '').toLowerCase() === 'true';
  if (parsed.includeLive && !liveOptIn) {
    console.error(
      '[Test Runner Guard] Refusing to run live Atlas tests without explicit opt-in.\n' +
        'Set RUN_LIVE_TESTS=true alongside --live to execute live suites against isolated temporary databases.'
    );
    process.exit(1);
  }

  const available = parsed.includeLive ? LIVE_SUITES : OFFLINE_SUITES;
  let selected = available;

  if (parsed.requested.length > 0) {
    selected = [];
    for (const token of parsed.requested) {
      const match = matchSuite(token, available);
      if (!match) {
        const otherPool = parsed.includeLive ? OFFLINE_SUITES : LIVE_SUITES;
        const inOther = matchSuite(token, otherPool);
        if (inOther && !parsed.includeLive) {
          console.error(
            `[Test Runner Guard] Suite "${inOther.key}" is a live Atlas suite. ` +
              'Run with RUN_LIVE_TESTS=true and --live to opt in.'
          );
        } else {
          console.error(`[Test Runner Error] Unknown test suite "${token}". Use --list to see valid names.`);
        }
        process.exit(1);
      }
      if (!selected.includes(match)) selected.push(match);
    }
  }

  const modeLabel = parsed.includeLive ? 'LIVE ATLAS (OPT-IN)' : 'OFFLINE';
  console.log(`=== Stockroom Backend Test Runner [${modeLabel}] — ${selected.length} suite(s) ===\n`);

  const results = [];
  let totalPassed = 0;
  let totalFailed = 0;
  let suitesFailed = 0;
  const startedAll = Date.now();

  for (const suite of selected) {
    if (interrupted) break;
    process.stdout.write(`Running ${suite.key} (${suite.file})... `);
    const result = await runSuite(suite, {
      timeoutMs: parsed.includeLive ? LIVE_TIMEOUT_MS : DEFAULT_TIMEOUT_MS,
      verbose: parsed.verbose,
    });
    results.push(result);

    if (typeof result.passed === 'number') totalPassed += result.passed;
    if (typeof result.failed === 'number') totalFailed += result.failed;

    const secs = (result.durationMs / 1000).toFixed(2);
    if (result.ok) {
      const detail =
        result.passed !== null ? `${result.passed} passed, ${result.failed ?? 0} failed` : 'ok';
      console.log(`PASS (${detail}, ${secs}s)`);
    } else {
      suitesFailed += 1;
      const reason = result.timedOut ? 'TIMEOUT' : `exit ${result.exitCode}`;
      console.log(`FAIL (${reason}, ${secs}s)`);
    }
  }

  const elapsed = ((Date.now() - startedAll) / 1000).toFixed(2);
  console.log('\n=== Summary ===');
  console.log(
    `Suites: ${results.length - suitesFailed} passed, ${suitesFailed} failed (of ${selected.length})`
  );
  console.log(`Assertions: ${totalPassed} passed, ${totalFailed} failed`);
  console.log(`Duration: ${elapsed}s`);

  if (suitesFailed > 0 || totalFailed > 0 || interrupted) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('[Test Runner Fatal]', sanitizeOutput(err?.message || err));
  process.exit(1);
});
