/**
 * Spec 74 4.6 / 6.4: real-wire runner for offline authoring gates.
 * Resolves real manifests through ChallengeCatalogLoader and executes witness, subsumption,
 * calibration, and refactor-probe checks through the real JvmMutationEngine / daemon.
 * Zero internal mocks at the primary seam; failures are always explicit, never fabricated passes.
 * Cognitive limit: <= 350 lines.
 */

const fs = require('fs');
const path = require('path');

const { JvmMutationEngine } = require('../dist/services/sandbox/JvmMutationEngine');
const { TestQualityScanner } = require('../dist/services/sandbox/TestQualityScanner');
const { loadCodingChallengeCatalogs } = require('../dist/services/db/ChallengeCatalogLoader');
const { runGoldenRefactorResilienceProbe } = require('../dist/services/sandbox/RefactorResilienceProbe');
const schema = require('./authoring_gate_schema');
const rules = require('./authoring_gate_rules');

const SIDECAR_MARKER = 'AUTHORING_GATE_FIXTURE_MARKER_74';
const failure = schema.failure;

function loadManifestMap() {
  const catalogs = loadCodingChallengeCatalogs();
  const map = new Map();
  for (const manifest of catalogs.all || []) {
    if (manifest && typeof manifest.id === 'string') map.set(manifest.id, manifest);
  }
  return { map, catalogs };
}

function overlayFiles(baseFiles, overlay) {
  const byPath = new Map();
  for (const file of baseFiles || []) {
    byPath.set(file.path, { path: file.path, content: file.content });
  }
  for (const file of overlay || []) {
    byPath.set(file.path, { path: file.path, content: file.content });
  }
  return [...byPath.values()];
}

function mutationRequest(manifest, files, mutants) {
  const request = {
    challengeId: manifest.id,
    files,
    mutants,
    requiredScore: typeof manifest.requiredMutationScore === 'number' ? manifest.requiredMutationScore : 0,
    skipPreScan: true
  };
  if (manifest.gradingContract) request.gradingContract = manifest.gradingContract;
  return request;
}

async function executeMutation(manifest, files, mutants, context) {
  try {
    return await JvmMutationEngine.execute(mutationRequest(manifest, files, mutants));
  } catch (err) {
    const message = err && err.message ? err.message : String(err);
    context.globalFailures.push(failure('DAEMON_UNAVAILABLE', `${manifest.id}: ${message}`));
    return {
      isMutationRun: true,
      baselinePassed: false,
      totalMutants: mutants.length,
      killedCount: 0,
      survivedCount: mutants.length,
      stillbornCount: 0,
      mutantResults: [],
      error: `DAEMON_UNAVAILABLE: ${message}`
    };
  }
}

function isReviewStarterCalibration(manifest, calibrationFiles) {
  if (!manifest || manifest.starterTestMode !== 'review_repair') return false;
  const calibrationTests = (calibrationFiles || []).filter((f) => rules.isTestSourcePath(f.path));
  if (calibrationTests.length === 0) return false;
  const starterTests = (manifest.workspaceFiles || []).filter((f) => rules.isTestSourcePath(f.path));
  return calibrationTests.every((cal) =>
    starterTests.some((starter) => starter.path === cal.path && starter.content === cal.content)
  );
}

async function runWitnessCheck(fixture, manifest, manifestMutants, context) {
  const targetIds = fixture.witnessProof.targetMutantIds;
  const targetSet = new Set(targetIds);
  const targetMutants = manifestMutants.filter((m) => targetSet.has(m.id));
  if (targetMutants.length === 0) {
    return rules.evaluateWitnessProof({
      response: { baselinePassed: true, mutantResults: [], stillbornCount: 0 },
      targetMutantIds: targetIds,
      manifestMutants
    });
  }
  const witnessFiles = overlayFiles(manifest.workspaceFiles || [], fixture.witnessProof.sourceFiles);
  const response = await executeMutation(manifest, witnessFiles, targetMutants, context);
  return rules.evaluateWitnessProof({
    response,
    targetMutantIds: targetIds,
    manifestMutants
  });
}

async function runSubsumptionCheck(fixture, manifest, manifestMutants, context) {
  const suiteResponses = new Map();
  for (const suite of fixture.subsumptionSuites) {
    const files = overlayFiles(manifest.workspaceFiles || [], suite.files);
    const response = await executeMutation(manifest, files, manifestMutants, context);
    suiteResponses.set(suite.id, response);
  }
  return rules.evaluateSubsumption({
    suiteResponses,
    suites: fixture.subsumptionSuites,
    manifestMutants
  });
}

async function runCalibrationCheck(fixture, manifest, manifestMutants, context) {
  const calibration = fixture.aiBaselineCalibration;
  if (!calibration) return [];
  const files = overlayFiles(manifest.workspaceFiles || [], calibration.files);
  const scan = TestQualityScanner.scan(files);
  const representsReviewStarter = isReviewStarterCalibration(manifest, calibration.files);
  let response = null;
  if (manifestMutants.length > 0) {
    response = await executeMutation(manifest, files, manifestMutants, context);
  }
  return rules.evaluateCalibrationRun({
    calibration,
    response,
    scan,
    representsReviewStarter
  });
}

async function runRefactorProbeCheck(fixture, manifest, options) {
  if (manifest.refactorResilienceProbe !== true) return [];
  try {
    const probe = await runGoldenRefactorResilienceProbe({
      manifest,
      fixturesDir: options.fixturesDir
    });
    if (!probe || probe.status !== 'PASSED') {
      return [failure(
        'REFACTOR_PROBE_GOLDEN_FAILED',
        (probe && probe.error) || `status=${probe ? probe.status : 'none'}`
      )];
    }
    return [];
  } catch (err) {
    return [failure('REFACTOR_PROBE_GOLDEN_FAILED', err && err.message ? err.message : String(err))];
  }
}

/**
 * Evaluates one sidecar fixture against the real catalog and real mutation engine.
 * Returns { failures } where failures carry { code, detail }.
 */
async function evaluateFixture(raw, options) {
  const { manifestMap, isNegative, context } = options;
  const validation = schema.validateAuthoringFixture(raw, { isNegative });
  if (!validation.ok) {
    return { failures: validation.errors };
  }
  const fixture = raw;
  const manifest = manifestMap.get(fixture.kataId);
  if (!manifest) {
    return {
      failures: [failure(
        'MANIFEST_NOT_FOUND',
        `fixture kataId '${fixture.kataId}' does not resolve to a real manifest`
      )]
    };
  }
  const manifestOverrides = isNegative && fixture.manifestOverrides ? fixture.manifestOverrides : null;
  const effectiveManifest = manifestOverrides ? { ...manifest, ...manifestOverrides } : manifest;
  const manifestMutants = effectiveManifest.mutants || [];

  const failures = [];
  failures.push(...rules.evaluateAridNodeReview(fixture.aridNodeReview));
  failures.push(...rules.evaluateCalibrationMetadata({
    calibration: fixture.aiBaselineCalibration,
    manifest: effectiveManifest
  }));

  if (manifestMutants.length === 0) {
    failures.push(failure('MANIFEST_NO_MUTANTS', `manifest '${manifest.id}' declares no mutants`));
    return { failures };
  }

  failures.push(...await runWitnessCheck(fixture, effectiveManifest, manifestMutants, context));
  failures.push(...await runSubsumptionCheck(fixture, effectiveManifest, manifestMutants, context));
  failures.push(...await runCalibrationCheck(fixture, effectiveManifest, manifestMutants, context));
  failures.push(...await runRefactorProbeCheck(fixture, effectiveManifest, options));
  return { failures };
}

function collectJsonFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  const found = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...collectJsonFiles(fullPath));
    else if (entry.isFile() && entry.name.endsWith('.json')) found.push(fullPath);
  }
  return found;
}

/**
 * Rule 6: every fixture kataId resolves to a real manifest (checked per fixture), and fixture
 * sources stay sidecar-only: the fixture marker never appears in any manifest source or raw
 * catalog JSON under json/, and no fixture file content was merged into catalog sources.
 */
function verifySidecarPurity(catalogs) {
  const failures = [];
  const manifests = (catalogs && catalogs.all) || [];
  for (const manifest of manifests) {
    const sources = [...(manifest.workspaceFiles || []), ...(manifest.referenceSolutionFiles || [])];
    for (const file of sources) {
      if (typeof file.content === 'string' && file.content.includes(SIDECAR_MARKER)) {
        failures.push(failure(
          'SIDECAR_PURITY_VIOLATION',
          `manifest '${manifest.id}' file '${file.path}' contains fixture marker`
        ));
      }
    }
  }
  const catalogRoot = path.resolve(__dirname, '../../json');
  for (const file of collectJsonFiles(catalogRoot)) {
    let text = '';
    try {
      text = fs.readFileSync(file, 'utf-8');
    } catch {
      continue;
    }
    if (text.includes(SIDECAR_MARKER)) {
      failures.push(failure(
        'SIDECAR_PURITY_VIOLATION',
        `${path.relative(catalogRoot, file)} contains fixture marker`
      ));
    }
  }
  return failures;
}

module.exports = {
  SIDECAR_MARKER,
  loadManifestMap,
  overlayFiles,
  evaluateFixture,
  verifySidecarPurity
};
