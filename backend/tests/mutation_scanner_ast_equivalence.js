/**
 * Spec 77 §4.6 / T24 (#316): scanner / AST / compiler-grade equivalence.
 *
 * For every golden workspace in the catalog and every mutant, materializes
 * BOTH the canonical full-format source and the reconstructed chosen-representation
 * source, then runs the real seams:
 *   - TestQualityScanner.scan(files)
 *   - AstSecurityScanner.scan(files)
 *   - JavaStaticAnalysisEngine.verify(files, { enforceTestQuality: true })
 * Full and reconstructed verdicts/findings must be byte-identical JSON, compiler-grade
 * ERROR findings must be zero on both sides, and analysisStatus must be OK on both.
 * Security-blocked mutants (identical full vs reconstructed) are recorded explicitly.
 *
 * Cognitive limit: <= 350 lines.
 */
'use strict';

const { TestQualityScanner } = require('../dist/services/sandbox/TestQualityScanner');
const { AstSecurityScanner } = require('../dist/services/sandbox/AstSecurityScanner');
const { JavaStaticAnalysisEngine } = require('../dist/services/sandbox/JavaStaticAnalysisEngine');
const { reconstructMutantContent } = require('../dist/services/sandbox/MutantPatchDecoder');

const serialize = (value) => JSON.stringify(value);

function overlayGolden(workspaceFiles, referenceSolutionFiles) {
  const byPath = new Map(
    (workspaceFiles || []).map((file) => [file.path, { path: file.path, content: file.content }])
  );
  for (const golden of referenceSolutionFiles || []) {
    byPath.set(golden.path, { path: golden.path, content: golden.content });
  }
  return [...byPath.values()];
}

function replaceFile(files, targetPath, content) {
  return files.map((file) => (
    file.path === targetPath ? { path: file.path, content } : file
  ));
}

function testQualityFindings(verdict) {
  return (verdict.violations || []).filter((violation) => violation.category === 'TEST_QUALITY');
}

function summarizeFindings(verdict) {
  const findings = testQualityFindings(verdict);
  return {
    errors: findings.filter((finding) => finding.severity === 'ERROR').length,
    warnings: findings.filter((finding) => finding.severity === 'WARNING').length
  };
}

function addFailure(failures, message) {
  failures.push(message);
}

async function runBaselineKata(kata, failures) {
  const goldenFiles = overlayGolden(kata.workspaceFiles, kata.referenceSolutionFiles);
  const scanner = TestQualityScanner.scan(goldenFiles);
  const security = AstSecurityScanner.scan(goldenFiles);
  const verdict = await JavaStaticAnalysisEngine.verify(goldenFiles, { enforceTestQuality: true });
  const findings = summarizeFindings(verdict);
  if (!scanner.isValid) addFailure(failures, `${kata.id}: golden TestQualityScanner invalid`);
  if (!security.isSafe) addFailure(failures, `${kata.id}: golden AstSecurityScanner unsafe`);
  if (!verdict.passed) addFailure(failures, `${kata.id}: golden static-analysis verdict failed`);
  if (verdict.analysisStatus !== 'OK') {
    addFailure(failures, `${kata.id}: golden analysisStatus=${verdict.analysisStatus}`);
  }
  if (findings.errors !== 0) {
    addFailure(failures, `${kata.id}: golden compiler-grade ERROR findings=${findings.errors}`);
  }
  return { scannerValid: scanner.isValid, securitySafe: security.isSafe, verdictPassed: verdict.passed, findings };
}

async function compareMutant(kata, goldenFiles, entry, failures) {
  const label = `${kata.id}/${entry.mutantId}`;
  const decoded = reconstructMutantContent(entry.base, entry.chosenMutant);
  if (!decoded.ok) {
    addFailure(failures, `${label}: reconstructed decode failed ${decoded.error}: ${decoded.detail}`);
    return null;
  }
  if (decoded.content !== entry.canonicalContent) {
    addFailure(failures, `${label}: reconstructed source differs from canonical full source`);
  }

  const fullFiles = replaceFile(goldenFiles, entry.file, entry.canonicalContent);
  const reconstructedFiles = replaceFile(goldenFiles, entry.file, decoded.content);

  const fullScanner = TestQualityScanner.scan(fullFiles);
  const reconScanner = TestQualityScanner.scan(reconstructedFiles);
  const fullSecurity = AstSecurityScanner.scan(fullFiles);
  const reconSecurity = AstSecurityScanner.scan(reconstructedFiles);
  const fullVerdict = await JavaStaticAnalysisEngine.verify(fullFiles, { enforceTestQuality: true });
  const reconVerdict = await JavaStaticAnalysisEngine.verify(reconstructedFiles, { enforceTestQuality: true });

  const scannerEqual = serialize(fullScanner) === serialize(reconScanner);
  const securityEqual = serialize(fullSecurity) === serialize(reconSecurity);
  const staticEqual = serialize(fullVerdict) === serialize(reconVerdict);
  if (!scannerEqual) addFailure(failures, `${label}: TestQualityScanner differs full vs reconstructed`);
  if (!securityEqual) addFailure(failures, `${label}: AstSecurityScanner differs full vs reconstructed`);
  if (!staticEqual) addFailure(failures, `${label}: JavaStaticAnalysisEngine verdict differs full vs reconstructed`);

  const fullFindings = summarizeFindings(fullVerdict);
  const reconFindings = summarizeFindings(reconVerdict);
  const statusOk = fullVerdict.analysisStatus === 'OK' && reconVerdict.analysisStatus === 'OK';
  if (!statusOk) {
    addFailure(
      failures,
      `${label}: analysisStatus full=${fullVerdict.analysisStatus} reconstructed=${reconVerdict.analysisStatus}`
    );
  }
  if (fullFindings.errors !== 0 || reconFindings.errors !== 0) {
    addFailure(
      failures,
      `${label}: compiler-grade ERROR findings full=${fullFindings.errors} reconstructed=${reconFindings.errors}`
    );
  }
  if (fullFindings.warnings !== reconFindings.warnings) {
    addFailure(
      failures,
      `${label}: warning count differs full=${fullFindings.warnings} reconstructed=${reconFindings.warnings}`
    );
  }

  const fullBlocked = !fullSecurity.isSafe || !fullVerdict.passed;
  const reconBlocked = !reconSecurity.isSafe || !reconVerdict.passed;
  return {
    label,
    scannerEqual,
    securityEqual,
    staticEqual,
    statusOk,
    fullFindings,
    reconFindings,
    blocked: fullBlocked || reconBlocked,
    blockedRecord: (fullBlocked || reconBlocked) ? {
      label,
      fullSafe: fullSecurity.isSafe,
      reconstructedSafe: reconSecurity.isSafe,
      fullPassed: fullVerdict.passed,
      reconstructedPassed: reconVerdict.passed,
      equivalent: securityEqual && staticEqual
    } : null
  };
}

async function verifyScannerAstEquivalence(katas, entries) {
  const failures = [];
  const entryByKey = new Map(entries.map((entry) => [`${entry.kataId}::${entry.mutantId}`, entry]));
  const baselineRows = [];
  const blockedRecords = [];
  let mutantsProcessed = 0;
  let scannerEqualCount = 0;
  let securityEqualCount = 0;
  let staticEqualCount = 0;
  let statusOkCount = 0;
  let compilerErrors = 0;
  let fullWarnings = 0;
  let reconWarnings = 0;
  let baselineWarnings = 0;

  for (const kata of katas) {
    const baseline = await runBaselineKata(kata, failures);
    baselineWarnings += baseline.findings.warnings;
    baselineRows.push({ id: kata.id, ...baseline });

    const goldenFiles = overlayGolden(kata.workspaceFiles, kata.referenceSolutionFiles);
    for (const mutant of kata.mutants || []) {
      const entry = entryByKey.get(`${kata.id}::${mutant.id}`);
      if (!entry) {
        addFailure(failures, `${kata.id}/${mutant.id}: missing migration plan entry`);
        continue;
      }
      const result = await compareMutant(kata, goldenFiles, entry, failures);
      mutantsProcessed++;
      if (!result) continue;
      if (result.scannerEqual) scannerEqualCount++;
      if (result.securityEqual) securityEqualCount++;
      if (result.staticEqual) staticEqualCount++;
      if (result.statusOk) statusOkCount++;
      compilerErrors += result.fullFindings.errors + result.reconFindings.errors;
      fullWarnings += result.fullFindings.warnings;
      reconWarnings += result.reconFindings.warnings;
      if (result.blockedRecord) blockedRecords.push(result.blockedRecord);
    }
  }

  const expectedMutants = entries.length;
  const expectedKatas = katas.length;
  const countsOk =
    baselineRows.length === expectedKatas &&
    mutantsProcessed === expectedMutants &&
    scannerEqualCount === expectedMutants &&
    securityEqualCount === expectedMutants &&
    staticEqualCount === expectedMutants &&
    statusOkCount === expectedMutants &&
    compilerErrors === 0;
  if (!countsOk && failures.length === 0) {
    failures.push(
      `scanner/AST equivalence counts differ from the manifest contract ` +
      `(${expectedKatas} katas / ${expectedMutants} mutants)`
    );
  }

  return {
    ok: failures.length === 0 && countsOk,
    counts: {
      baselineKatas: baselineRows.length,
      baselineWarnings,
      mutantsProcessed,
      scannerEqual: scannerEqualCount,
      securityEqual: securityEqualCount,
      staticEqual: staticEqualCount,
      analysisStatusOk: statusOkCount,
      compilerErrors,
      fullWarnings,
      reconstructedWarnings: reconWarnings,
      securityBlockedEquivalent: blockedRecords.length
    },
    blockedRecords,
    failures
  };
}

module.exports = {
  verifyScannerAstEquivalence
};
