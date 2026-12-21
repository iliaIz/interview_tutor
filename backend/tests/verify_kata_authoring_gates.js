/**
 * Spec 74 4.6 / 6.4 / T14 (#306): Offline Authoring Gates Script.
 *
 * Loads sidecar fixtures under backend/tests/fixtures/kata_authoring_gates/ (positive fixtures
 * at top level, mandatory negative controls under negative/), resolves real manifests via
 * ChallengeCatalogLoader, and executes witness / subsumption / calibration checks through the
 * real JvmMutationEngine / resident daemon. Also runs the optional golden Refactor-Resilience
 * Probe for manifests opting into refactorResilienceProbe and verifies sidecar purity.
 *
 * Exit code is non-zero on any failure, missing negative control category, or daemon
 * unavailability. Never fabricates pass results. Cognitive limit: <= 350 lines.
 */

const fs = require('fs');
const path = require('path');

const schema = require('./authoring_gate_schema');
const runner = require('./authoring_gate_runner');

const FIXTURES_DIR = path.resolve(__dirname, 'fixtures/kata_authoring_gates');
const NEGATIVE_DIR = path.join(FIXTURES_DIR, 'negative');
const WATCHDOG_MS = Number(process.env.AUTHORING_GATES_WATCHDOG_MS || 180000);
const failure = schema.failure;

const MANDATORY_NEGATIVE_CODES = [
  'WITNESS_NON_ASSERTION_FAILURE',
  'KILL_MATRIX_DUPLICATE',
  'KILL_MATRIX_DOMINATED',
  'ARID_NODE_UNACKNOWLEDGED',
  'CALIBRATION_MISSING_REVIEW_REPAIR',
  'CALIBRATION_COVERAGE_TOO_LOW',
  'CALIBRATION_TOO_MANY_KILLS',
  'FIXTURE_SCHEMA_INVALID'
];

async function withWatchdog(label, factory) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`WATCHDOG: '${label}' exceeded ${WATCHDOG_MS}ms`)),
      WATCHDOG_MS
    );
  });
  try {
    return await Promise.race([factory(), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

function loadFixtureFile(filePath) {
  let text;
  try {
    text = fs.readFileSync(filePath, 'utf-8');
  } catch (err) {
    return { raw: null, parseError: `unreadable fixture: ${err.message}` };
  }
  try {
    return { raw: JSON.parse(text) };
  } catch (err) {
    return { raw: null, parseError: `invalid JSON: ${err.message}` };
  }
}

function listJsonFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.json'))
    .map((entry) => path.join(dir, entry.name))
    .sort();
}

function buildFixtureItems() {
  const positives = listJsonFiles(FIXTURES_DIR).map((filePath) => ({
    filePath,
    isNegative: false
  }));
  const negatives = listJsonFiles(NEGATIVE_DIR).map((filePath) => ({
    filePath,
    isNegative: true
  }));
  return [...positives, ...negatives];
}

function resultLine(result, raw) {
  const tag = result.isNegative ? 'neg' : 'pos';
  const name = path.basename(result.filePath);
  if (result.isNegative) {
    const expected = raw && typeof raw.expectedFailureReason === 'string'
      ? raw.expectedFailureReason.trim()
      : '?';
    const observed = [...new Set(result.failures.map((f) => f.code))];
    return `[${tag}] ${name} | kata=${result.kataId || '?'} | expected=${expected} | observed=${observed.join(',') || 'none'} | ${result.status}`;
  }
  return `[${tag}] ${name} | kata=${result.kataId || '?'} | ${result.status}`;
}

async function main() {
  console.log('========================================================================');
  console.log('AUTHORING GATES: Spec 74 4.6 real-wire fixture + negative control run');
  console.log('========================================================================');

  const globalFailures = [];
  const items = buildFixtureItems();
  const positives = items.filter((item) => !item.isNegative);
  const negatives = items.filter((item) => item.isNegative);
  if (positives.length === 0) {
    globalFailures.push(failure('FIXTURES_MISSING', `no positive fixtures found under ${FIXTURES_DIR}`));
  }
  if (negatives.length === 0) {
    globalFailures.push(failure('NEGATIVE_CONTROLS_MISSING', `no negative controls found under ${NEGATIVE_DIR}`));
  }

  let manifestMap = new Map();
  let catalogs = { all: [] };
  try {
    const loaded = runner.loadManifestMap();
    manifestMap = loaded.map;
    catalogs = loaded.catalogs;
  } catch (err) {
    globalFailures.push(failure('CATALOG_LOAD_FAILED', err && err.message ? err.message : String(err)));
  }
  if (manifestMap.size === 0) {
    globalFailures.push(failure('CATALOG_EMPTY', 'no real manifests resolved through ChallengeCatalogLoader'));
  }

  const context = { globalFailures };
  const declaredNegativeCodes = new Set();
  const results = [];
  let aborted = false;
  const startedAt = Date.now();

  for (const item of items) {
    const fileName = path.basename(item.filePath);
    const loaded = loadFixtureFile(item.filePath);
    const raw = loaded.raw;
    const kataId = raw && typeof raw.kataId === 'string' ? raw.kataId : undefined;
    if (item.isNegative && raw && typeof raw.expectedFailureReason === 'string') {
      declaredNegativeCodes.add(raw.expectedFailureReason.trim());
    }

    const result = {
      filePath: item.filePath,
      isNegative: item.isNegative,
      kataId,
      failures: [],
      status: 'FAIL'
    };

    if (aborted) {
      result.failures.push(failure('WATCHDOG_ABORTED', 'skipped after watchdog abort'));
      results.push(result);
      console.log(resultLine(result, raw));
      continue;
    }

    try {
      let failures;
      if (loaded.parseError) {
        failures = [failure('FIXTURE_SCHEMA_INVALID', loaded.parseError)];
      } else {
        const outcome = await withWatchdog(`${fileName}`, () => runner.evaluateFixture(raw, {
          manifestMap,
          isNegative: item.isNegative,
          fixturesDir: FIXTURES_DIR,
          context
        }));
        failures = outcome.failures;
      }

      if (item.isNegative) {
        const expected = raw && typeof raw.expectedFailureReason === 'string'
          ? raw.expectedFailureReason.trim()
          : '';
        const codes = failures.map((f) => f.code);
        if (!expected || !codes.includes(expected)) {
          failures.push(failure(
            'NEGATIVE_CONTROL_NOT_AS_EXPECTED',
            `expected '${expected || '?'}', observed [${codes.join(', ') || 'none'}]`
          ));
          result.failures = failures;
          result.status = 'FAIL';
        } else {
          result.failures = failures;
          result.status = 'PASS';
        }
      } else {
        result.failures = failures;
        result.status = failures.length === 0 ? 'PASS' : 'FAIL';
      }
    } catch (err) {
      const message = err && err.message ? err.message : String(err);
      result.failures.push(failure('FIXTURE_EXECUTION_ERROR', message));
      if (String(message).startsWith('WATCHDOG:')) aborted = true;
      result.status = 'FAIL';
    }

    results.push(result);
    console.log(resultLine(result, raw));
  }

  if (negatives.length > 0) {
    for (const code of MANDATORY_NEGATIVE_CODES) {
      if (!declaredNegativeCodes.has(code)) {
        globalFailures.push(failure(
          'NEGATIVE_CONTROL_COVERAGE_GAP',
          `mandatory negative control for '${code}' is missing under negative/`
        ));
      }
    }
  }

  try {
    globalFailures.push(...runner.verifySidecarPurity(catalogs));
  } catch (err) {
    globalFailures.push(failure('SIDECAR_PURITY_CHECK_FAILED', err && err.message ? err.message : String(err)));
  }

  const failedResults = results.filter((r) => r.status !== 'PASS');
  const elapsedMs = Date.now() - startedAt;
  console.log('------------------------------------------------------------------------');
  if (failedResults.length > 0 || globalFailures.length > 0) {
    console.error('FAILURE EVIDENCE:');
    for (const result of failedResults) {
      const tag = result.isNegative ? 'neg' : 'pos';
      console.error(`  - [${tag}] ${path.basename(result.filePath)} (kata=${result.kataId || '?'}):`);
      for (const item of result.failures) {
        console.error(`      ${item.code}: ${item.detail}`);
      }
    }
    for (const item of globalFailures) {
      console.error(`  - [global] ${item.code}: ${item.detail}`);
    }
  }
  console.log(
    `Result: ${results.length - failedResults.length}/${results.length} fixtures/controls PASSED, ` +
    `${failedResults.length} failed, ${globalFailures.length} global failures${aborted ? ' (ABORTED by watchdog)' : ''}`
  );
  console.log(`Total authoring-gates runtime: ${(elapsedMs / 1000).toFixed(1)}s (${elapsedMs} ms)`);
  console.log('========================================================================');

  return failedResults.length === 0 && globalFailures.length === 0 ? 0 : 1;
}

let exitCode = 1;
main()
  .then((code) => {
    exitCode = code;
  })
  .catch((err) => {
    console.error('\nAuthoring gates crashed:', err);
    exitCode = 1;
  })
  .finally(() => {
    process.exitCode = exitCode;
    const forceExit = setTimeout(() => process.exit(exitCode), 5000);
    forceExit.unref();
  });
