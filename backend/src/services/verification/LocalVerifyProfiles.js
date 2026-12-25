'use strict';

/**
 * Spec 80 §6: declarative local verification profiles mirroring the backend
 * steps of .github/workflows/ai-verify.yml. Single source for verifyLocal.js
 * and the mapping acceptance test.
 */

const INTEGRATION_NODE_TESTS = [
  'tests/test_sandbox_inner_class.js',
  'tests/test_mutation_runner.js',
  'tests/test_static_seam_transform.js',
  'tests/test_stillborn_mutant_handling.js',
  'tests/test_sandbox_infinite_loop_timeout.js',
  'tests/test_compiler_service_json_unicode.js',
  'tests/test_parameterized_tests.js',
  'tests/test_sandbox_runner.js',
  'tests/test_evaluation_core_counters.js',
  'tests/test_sandbox_build_daemon_lifecycle.js',
  'tests/test_sandbox_real_classpath_s1.js',
  'tests/test_sandbox_real_classpath_s3.js',
  'tests/test_verify_local.js',
  'tests/test_real_classpath_download_retry.js'
];

const SHARED_BUILD = { id: 'build:shared', cmd: 'npm --prefix shared run build', cwd: 'repo', build: true };
const BACKEND_BUILD = { id: 'build:backend', cmd: 'npm run build', cwd: 'backend', build: true };
const S1_RUNTIME_BUILD = { id: 'build:s1-runtime', cmd: 'npm run build:s1-runtime', cwd: 'backend', build: true };
const S3_RUNTIME_BUILD = { id: 'build:s3-runtime', cmd: 'npm run build:s3-runtime', cwd: 'backend', build: true };
const SANDBOX_BUILD = { id: 'build:sandbox', cmd: 'npm run build:sandbox', cwd: 'backend', build: true };
const HYGIENE = { id: 'verify-hygiene', cmd: 'npm run verify-hygiene', cwd: 'backend', failFast: true };

function npmRun(script) {
  return { id: script, cmd: `npm run ${script}`, cwd: 'backend' };
}

function nodeTest(relativePath, overrides = {}) {
  const id = `node:${relativePath.replace(/^tests\//, '').replace(/\.js$/, '')}`;
  return { id, cmd: `node ${relativePath}`, cwd: 'backend', jvm: true, ...overrides };
}

function integrationTests() {
  return INTEGRATION_NODE_TESTS.map((testPath) =>
    testPath.includes('test_sandbox_build_daemon_lifecycle')
      ? nodeTest(testPath, { exclusive: true })
      : nodeTest(testPath)
  );
}

function step(script, overrides = {}) {
  return { ...npmRun(script), ...overrides };
}

const VOICE_STEPS = [
  step('test:prompts', { jvm: false }),
  step('test:vad:unit', { jvm: false }),
  step('test:vad:pacer', { jvm: false }),
  step('test:vad:fault-injection', { jvm: false }),
  step('test:vad:loopback', { jvm: false }),
  step('test:telemetry:engine', { jvm: false }),
  step('test:telemetry:playout', { jvm: false }),
  step('test:telemetry:db', { jvm: false }),
  step('test:telemetry:router', { jvm: false }),
  step('test:telemetry:diagnostics', { jvm: false }),
  step('test:telemetry:matrix', { jvm: false }),
  step('test:vad:canary', { jvm: false })
];

const MUTATION_TEST_STEPS = [
  step('test:practice:mutation-golden', { jvm: true }),
  step('test:practice:authoring-gates', { jvm: true }),
  step('test:practice:mutation-representation', { jvm: false }),
  step('test:practice:mutation-baselines', { jvm: false }),
  step('test:practice:legacy-migration', { jvm: true }),
  step('test:practice:jfr-pinning', { jvm: true }),
  ...integrationTests(),
  step('test:practice:mutation-challenges', { jvm: true }),
  step('test:practice:ast-verifier', { jvm: false }),
  step('test:practice:scanner', { jvm: false })
];

const PROFILES = {
  voice: {
    name: 'voice',
    description: 'Voice/VAD/telemetry steps from ai-verify.yml',
    steps: [{ ...SHARED_BUILD }, ...VOICE_STEPS]
  },
  mutation: {
    name: 'mutation',
    description: 'Sandbox build freshness, mutation gate, and sandbox/mutation integration suite',
    steps: [
      { ...SHARED_BUILD },
      { ...BACKEND_BUILD },
      { ...HYGIENE },
      { ...S1_RUNTIME_BUILD },
      { ...S3_RUNTIME_BUILD },
      { ...SANDBOX_BUILD },
      ...MUTATION_TEST_STEPS
    ]
  },
  catalog: {
    name: 'catalog',
    description: 'Catalog, companies, spike gates, and task codes integrity',
    steps: [
      { ...SHARED_BUILD },
      { ...BACKEND_BUILD },
      { ...HYGIENE },
      step('verify:spike-gates'),
      step('test:companies'),
      step('test:practice:task-codes'),
      step('test:practice:mutation-challenges', { jvm: true })
    ]
  },
  full: {
    name: 'full',
    description: 'Every backend step from ai-verify.yml in workflow order (default)',
    steps: [
      { ...SHARED_BUILD },
      { ...HYGIENE },
      ...VOICE_STEPS,
      { ...BACKEND_BUILD },
      step('verify:spike-gates'),
      step('test:companies'),
      step('test:live:tool-isolation'),
      step('test:hr'),
      { ...S1_RUNTIME_BUILD },
      { ...S3_RUNTIME_BUILD },
      { ...SANDBOX_BUILD },
      step('test:practice:mutation-golden', { jvm: true }),
      step('test:practice:authoring-gates', { jvm: true }),
      step('test:practice:mutation-representation'),
      step('test:practice:mutation-baselines'),
      step('test:practice:legacy-migration', { jvm: true }),
      step('test:practice:jfr-pinning', { jvm: true }),
      ...integrationTests(),
      step('test:practice:resilience', { jvm: true }),
      nodeTest('tests/test_practice_evaluate_sse.js'),
      step('test:tutor:normalizers'),
      step('test:practice:task-codes'),
      step('test:practice:mutation-challenges', { jvm: true }),
      step('test:practice:ast-verifier'),
      step('test:practice:scanner')
    ]
  }
};

const FRONTEND_STEPS = [
  { id: 'frontend:audio-contracts', cmd: 'npm run test:audio-contracts', cwd: 'frontend' },
  { id: 'frontend:catalog-contract', cmd: 'npm run test:catalog-contract', cwd: 'frontend' },
  { id: 'frontend:typecheck-tests', cmd: 'npm run typecheck:tests', cwd: 'frontend' },
  { id: 'frontend:navigation', cmd: 'npm run test:navigation', cwd: 'frontend' },
  { id: 'frontend:build', cmd: 'npm run build', cwd: 'frontend', env: { NODE_OPTIONS: '--max-old-space-size=4096' } }
];

const DEFAULT_PROFILE = 'full';

function selectSteps(steps, only) {
  if (!only || only.length === 0) return steps;
  const byId = new Map(steps.map((step) => [step.id, step]));
  const unknown = only.filter((id) => !byId.has(id));
  if (unknown.length > 0) throw new Error(`Unknown --only step id(s): ${unknown.join(', ')}`);
  const wanted = new Set(only);
  const selected = steps.filter((step) => wanted.has(step.id));
  if (selected.length === 0) throw new Error('--only selected no steps');
  return selected;
}

function getProfile(name) {
  const profile = PROFILES[name];
  if (!profile) {
    throw new Error(`Unknown profile "${name}". Valid profiles: ${Object.keys(PROFILES).join(', ')}`);
  }
  return profile;
}

/**
 * Minimal line-based reader for backend workflow commands. Handles single-line
 * `run:` and `run: |` blocks, ignores shell bookkeeping/install commands, and
 * returns normalized command strings in workflow order.
 */
function extractBackendWorkflowCommands(workflowText) {
  const lines = workflowText.split(/\r?\n/);
  const commands = [];
  let currentCwd = null;
  let inRunBlock = false;
  let runIndent = 0;

  const processRunLine = (rawLine) => {
    const line = rawLine.trim();
    if (!line) return;
    if (line.startsWith('set ') || line.startsWith('START_MS=') || line.startsWith('END_MS=')) return;
    if (line.startsWith('echo ')) return;
    if (/^npm( --prefix \S+)? ci$/.test(line)) return;
    if (/^(npm( --prefix \S+)? run \S+|node \S+)$/.test(line)) {
      if (currentCwd === 'backend' || currentCwd === null) commands.push(line);
    }
  };

  for (const raw of lines) {
    if (inRunBlock) {
      const indent = raw.match(/^ */)[0].length;
      if (raw.trim().length === 0) continue;
      if (indent > runIndent) {
        processRunLine(raw);
        continue;
      }
      inRunBlock = false;
    }
    const stepMatch = raw.match(/^\s*- name:\s*(.+)$/);
    if (stepMatch) {
      currentCwd = null;
      continue;
    }
    const cwdMatch = raw.match(/^\s*working-directory:\s*(\S+)\s*$/);
    if (cwdMatch) {
      currentCwd = cwdMatch[1];
      continue;
    }
    const runMatch = raw.match(/^(\s*)run:\s*(.*)$/);
    if (runMatch) {
      const after = runMatch[2].trim();
      if (after === '|' || after === '>' || after === '') {
        inRunBlock = true;
        runIndent = runMatch[1].length;
      } else {
        processRunLine(after);
      }
    }
  }
  return commands;
}

module.exports = {
  PROFILES,
  FRONTEND_STEPS,
  DEFAULT_PROFILE,
  INTEGRATION_NODE_TESTS,
  getProfile,
  selectSteps,
  extractBackendWorkflowCommands
};
