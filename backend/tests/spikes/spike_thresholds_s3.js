/**
 * S3-specific raw-control validation and threshold conditions for the Spec 76 spike harness
 * (standalone Spring WebMvc + one Jackson generation + Hibernate Validator 9 with
 * ParameterMessageInterpolator + offline JSONAssert/json-path/networknt). All predicates
 * are read from measured raw report values; callers pass their validators/collectors so
 * this module has no dependency back on spike_thresholds.js.
 */

const MIN_JACKSON2 = '2.21.10';
const MIN_JACKSON3 = '3.1.10';

function versionParts(version) {
  const raw = String(version).split(/[.-]/).slice(0, 3);
  while (raw.length < 3) raw.push('0');
  return raw.map(part => {
    const match = /^(\d+)/.exec(part);
    return match ? Number(match[1]) : 0;
  });
}

function compareVersions(left, right) {
  const a = versionParts(left);
  const b = versionParts(right);
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return 0;
}

function validateS3Controls(c3, validators) {
  const { requireBools, requireNums, requireArrays, requireString } = validators;
  requireBools(c3, ['applicable', 'jacksonGen2Present', 'jacksonGen3Present', 'jackson3Absent',
    'singleJacksonGeneration', 'validatorFactoryPresent', 'parameterMessageInterpolatorPresent',
    'unifiedElAbsent', 'springWebMvcPresent', 'networkntPresent', 'jsonAssertPresent', 'jsonPathPresent',
    'objectMapperCloseable', 'validatorFactoryCloseable', 'standaloneMockMvcOnly', 'applicationContextUsed',
    'noFullApplicationContext', 'offlineSchemaClasspathIri', 'interpolatorConfigured',
    'mapperPerTestCreatedAndReleased', 'validatorPerTestCreatedAndClosed', 'perTestLifecycleOk',
    'bytecodeScanCompleted'], 's3Controls');
  requireString(c3, 'jacksonGeneration', 's3Controls');
  requireString(c3, 'jacksonVersion', 's3Controls');
  requireString(c3, 'jacksonDatabindJar', 's3Controls');
  requireNums(c3, ['soakLifecycleRuns', 'counterReadFailures', 'mappersCreated', 'mappersReleased',
    'validatorsCreated', 'validatorsClosed', 'interpolatorInstances'], 's3Controls');
  requireArrays(c3, ['bytecodeViolations', 'startupViolations'], 's3Controls');
}

function evaluateS3Conditions(params) {
  const { conditions, raw, semantic, check, thresholds, bundle } = params;
  const c3 = raw.s3Controls;
  const rb = raw.retransformBudget;
  const minVersion = c3.jacksonGeneration === '2' ? MIN_JACKSON2 : MIN_JACKSON3;
  const versionOk = (c3.jacksonGeneration === '2' || c3.jacksonGeneration === '3')
    && compareVersions(c3.jacksonVersion, minVersion) >= 0;
  check(conditions, 's3.applicable', 's3Controls', c3.applicable === true, `applicable=${c3.applicable}`);
  check(conditions, 's3.jacksonSingleGeneration', 's3Controls',
    c3.singleJacksonGeneration === true
      && c3.jacksonGen2Present !== c3.jacksonGen3Present
      && c3.jackson3Absent === true
      && c3.jacksonGen3Present === false
      && versionOk,
    `single=${c3.singleJacksonGeneration} gen2=${c3.jacksonGen2Present} gen3=${c3.jacksonGen3Present} `
    + `gen=${c3.jacksonGeneration} version=${c3.jacksonVersion} min=${minVersion} jar=${c3.jacksonDatabindJar}`);
  check(conditions, 's3.springWebMvc', 's3Controls', c3.springWebMvcPresent === true,
    `springWebMvcPresent=${c3.springWebMvcPresent}`);
  check(conditions, 's3.validatorFactory', 's3Controls',
    c3.validatorFactoryPresent === true && c3.validatorFactoryCloseable === true,
    `present=${c3.validatorFactoryPresent} closeable=${c3.validatorFactoryCloseable}`);
  check(conditions, 's3.parameterInterpolator', 's3Controls',
    c3.parameterMessageInterpolatorPresent === true && c3.unifiedElAbsent === true,
    `present=${c3.parameterMessageInterpolatorPresent} unifiedElAbsent=${c3.unifiedElAbsent}`);
  check(conditions, 's3.offlineLibraries', 's3Controls',
    c3.networkntPresent === true && c3.jsonAssertPresent === true && c3.jsonPathPresent === true,
    `networknt=${c3.networkntPresent} jsonAssert=${c3.jsonAssertPresent} jsonPath=${c3.jsonPathPresent}`);
  check(conditions, 's3.mapperLifecycle', 's3Controls',
    c3.objectMapperCloseable === false && c3.mapperPerTestCreatedAndReleased === true,
    `objectMapperCloseable=${c3.objectMapperCloseable} `
    + `mapperPerTestCreatedAndReleased=${c3.mapperPerTestCreatedAndReleased}`);
  check(conditions, 's3.validatorLifecycle', 's3Controls',
    c3.validatorPerTestCreatedAndClosed === true
      && c3.interpolatorConfigured === true
      && c3.interpolatorInstances >= c3.validatorsCreated,
    `validatorPerTestCreatedAndClosed=${c3.validatorPerTestCreatedAndClosed} `
    + `interpolatorConfigured=${c3.interpolatorConfigured} instances=${c3.interpolatorInstances} `
    + `validators=${c3.validatorsCreated}`);
  check(conditions, 's3.lifecycleTotals', 's3Controls',
    c3.perTestLifecycleOk === true
      && c3.soakLifecycleRuns > 0
      && c3.counterReadFailures === 0
      && c3.mappersCreated > 0 && c3.mappersCreated === c3.mappersReleased
      && c3.validatorsCreated > 0 && c3.validatorsCreated === c3.validatorsClosed,
    `perTestLifecycleOk=${c3.perTestLifecycleOk} runs=${c3.soakLifecycleRuns} `
    + `counterReadFailures=${c3.counterReadFailures} mappers=${c3.mappersCreated}/${c3.mappersReleased} `
    + `validators=${c3.validatorsCreated}/${c3.validatorsClosed}`);
  check(conditions, 's3.standaloneMockMvc', 's3Controls',
    c3.standaloneMockMvcOnly === true && c3.noFullApplicationContext === true
      && c3.applicationContextUsed === false,
    `standaloneMockMvcOnly=${c3.standaloneMockMvcOnly} noFullApplicationContext=${c3.noFullApplicationContext} `
    + `applicationContextUsed=${c3.applicationContextUsed}`);
  check(conditions, 's3.bytecodeControls', 's3Controls',
    c3.bytecodeScanCompleted === true && c3.bytecodeViolations.length === 0
      && c3.startupViolations.length === 0,
    `bytecodeScanCompleted=${c3.bytecodeScanCompleted} violations=${JSON.stringify(c3.bytecodeViolations)} `
    + `startup=${JSON.stringify(c3.startupViolations)}`);
  check(conditions, 's3.offlineSchemaClasspathIri', 's3Controls', c3.offlineSchemaClasspathIri === true,
    `offlineSchemaClasspathIri=${c3.offlineSchemaClasspathIri}`);
  check(conditions, 's3.zeroRetransforms', 'retransform',
    rb.applicable === false && rb.totalRetransforms === 0 && rb.withinBudget === true,
    `applicable=${rb.applicable} totalRetransforms=${rb.totalRetransforms} withinBudget=${rb.withinBudget}`);
  const fixtures = semantic.fixtures || [];
  const expectedFixtures = bundle.semanticFixtures || [];
  const fixturesOk = expectedFixtures.length > 0 && fixtures.length === expectedFixtures.length
    && expectedFixtures.every((spec, index) => {
      const fx = fixtures[index];
      const expectedSource = spec.relPath.replace(/^fixtures\//, '');
      return fx.className === spec.className
        && fx.source === expectedSource
        && fx.passedRuns === fx.runs
        && fx.runs >= thresholds.minSemanticRuns
        && fx.deterministicRuns === true
        && fx.cleanupObserved === true
        && fx.eventsComplete === true
        && spec.expectedEvents.every(e => fx.events.includes(e))
        && spec.expectedClosed.every(e => fx.closed.includes(e));
    });
  check(conditions, 'semantic.fixturesComplete', 'semantic', fixturesOk,
    `fixtures=${fixtures.map(f => `${f.className}:${f.passedRuns}/${f.runs}`).join(', ')}`);
}

module.exports = {
  MIN_JACKSON2,
  MIN_JACKSON3,
  compareVersions,
  validateS3Controls,
  evaluateS3Conditions
};
