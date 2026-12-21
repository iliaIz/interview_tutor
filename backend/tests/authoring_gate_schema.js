/**
 * Spec 74 4.6: pure schema validation for KataAuthoringGatesFixture sidecar files.
 * Negative-only control metadata is accepted only under negative/ and rejected in positive fixtures.
 * Cognitive limit: <= 350 lines.
 */

const SAFE_RELATIVE_PATH = /^(?!\/)(?!.*\\)(?!.*(?:^|\/)\.\.(?:\/|$))[^\x00-\x1f]+$/;
const SUITE_KINDS = new Set(['golden', 'weak', 'ai_baseline']);
const CONTROL_OVERRIDE_KEYS = new Set(['starterTestMode', 'gradingContract', 'catalogTier']);

function failure(code, detail) {
  return { code, detail: String(detail ?? '') };
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isSafeRelativePath(rawPath) {
  if (typeof rawPath !== 'string') return false;
  const trimmed = rawPath.trim();
  if (!trimmed || trimmed.length > 260) return false;
  if (!SAFE_RELATIVE_PATH.test(trimmed)) return false;
  return !trimmed.split('/').some((seg) => seg === '' || seg === '.' || seg === '..');
}

function validateFileList(value, label, errors) {
  if (!Array.isArray(value) || value.length === 0) {
    errors.push(`${label} must be a non-empty array`);
    return;
  }
  const seen = new Set();
  value.forEach((entry, idx) => {
    if (!isPlainObject(entry)) {
      errors.push(`${label}[${idx}] must be an object`);
      return;
    }
    if (!isSafeRelativePath(entry.path)) {
      errors.push(`${label}[${idx}].path must be a safe relative path`);
    } else if (seen.has(entry.path.trim())) {
      errors.push(`${label}[${idx}].path is duplicated: ${entry.path.trim()}`);
    } else {
      seen.add(entry.path.trim());
    }
    if (typeof entry.content !== 'string' || entry.content.length === 0) {
      errors.push(`${label}[${idx}].content must be a non-empty string`);
    }
  });
}

function validateControlFields(raw, isNegative, errors) {
  if (isNegative) {
    if (typeof raw.expectedFailureReason !== 'string' || !raw.expectedFailureReason.trim()) {
      errors.push('negative fixture requires a non-empty expectedFailureReason');
    }
    if (raw.manifestOverrides !== undefined) {
      if (!isPlainObject(raw.manifestOverrides)) {
        errors.push('manifestOverrides must be an object');
      } else {
        for (const key of Object.keys(raw.manifestOverrides)) {
          if (!CONTROL_OVERRIDE_KEYS.has(key)) {
            errors.push(`manifestOverrides key '${key}' is not allowed`);
          }
        }
      }
    }
    return;
  }
  if (raw.expectedFailureReason !== undefined) {
    errors.push('expectedFailureReason is only allowed in negative fixtures');
  }
  if (raw.manifestOverrides !== undefined) {
    errors.push('manifestOverrides is only allowed in negative fixtures');
  }
}

function validateWitnessProof(proof, errors) {
  if (!isPlainObject(proof)) {
    errors.push('witnessProof must be an object');
    return;
  }
  validateFileList(proof.sourceFiles, 'witnessProof.sourceFiles', errors);
  if (proof.expectedFailureKind !== 'AssertionError') {
    errors.push("witnessProof.expectedFailureKind must be 'AssertionError'");
  }
  if (!Array.isArray(proof.targetMutantIds) || proof.targetMutantIds.length === 0) {
    errors.push('witnessProof.targetMutantIds must be a non-empty array');
    return;
  }
  const seen = new Set();
  for (const id of proof.targetMutantIds) {
    if (typeof id !== 'string' || !id.trim()) {
      errors.push('witnessProof.targetMutantIds entries must be non-empty strings');
    } else if (seen.has(id)) {
      errors.push(`witnessProof.targetMutantIds has duplicate '${id}'`);
    } else {
      seen.add(id);
    }
  }
}

function validateSubsumptionSuites(suites, errors) {
  if (!Array.isArray(suites) || suites.length === 0) {
    errors.push('subsumptionSuites must be a non-empty array');
    return;
  }
  const seenIds = new Set();
  let goldenCount = 0;
  suites.forEach((suite, idx) => {
    const label = `subsumptionSuites[${idx}]`;
    if (!isPlainObject(suite)) {
      errors.push(`${label} must be an object`);
      return;
    }
    if (typeof suite.id !== 'string' || !suite.id.trim()) {
      errors.push(`${label}.id must be a non-empty string`);
    } else if (seenIds.has(suite.id)) {
      errors.push(`${label}.id is duplicated: ${suite.id}`);
    } else {
      seenIds.add(suite.id);
    }
    if (!SUITE_KINDS.has(suite.kind)) {
      errors.push(`${label}.kind must be golden|weak|ai_baseline`);
    }
    if (suite.kind === 'golden') goldenCount += 1;
    validateFileList(suite.files, `${label}.files`, errors);
  });
  if (goldenCount === 0) {
    errors.push('subsumptionSuites must declare at least one golden suite');
  }
}

function validateAridReviewShape(review, errors) {
  if (!isPlainObject(review)) {
    errors.push('aridNodeReview must be an object');
    return;
  }
  if (typeof review.reviewer !== 'string') {
    errors.push('aridNodeReview.reviewer must be a string');
  }
  if (typeof review.reviewedAt !== 'string') {
    errors.push('aridNodeReview.reviewedAt must be a string');
  }
  if (!Array.isArray(review.acknowledgedNodes)) {
    errors.push('aridNodeReview.acknowledgedNodes must be an array');
    return;
  }
  review.acknowledgedNodes.forEach((node, idx) => {
    if (!isPlainObject(node)) {
      errors.push(`aridNodeReview.acknowledgedNodes[${idx}] must be an object`);
      return;
    }
    if (typeof node.file !== 'string') {
      errors.push(`aridNodeReview.acknowledgedNodes[${idx}].file must be a string`);
    }
    if (typeof node.line !== 'number') {
      errors.push(`aridNodeReview.acknowledgedNodes[${idx}].line must be a number`);
    }
    if (typeof node.reason !== 'string') {
      errors.push(`aridNodeReview.acknowledgedNodes[${idx}].reason must be a string`);
    }
  });
}

function validateCalibrationShape(calibration, errors) {
  if (!isPlainObject(calibration)) {
    errors.push('aiBaselineCalibration must be an object');
    return;
  }
  validateFileList(calibration.files, 'aiBaselineCalibration.files', errors);
  if (typeof calibration.branchCoveragePercent !== 'number' || !Number.isFinite(calibration.branchCoveragePercent)) {
    errors.push('aiBaselineCalibration.branchCoveragePercent must be a finite number');
  }
  if (typeof calibration.evidence !== 'string') {
    errors.push('aiBaselineCalibration.evidence must be a string');
  }
}

/**
 * Validates the KataAuthoringGatesFixture contract (Spec 74 4.6).
 * Returns { ok, errors: [{code, detail}] } with code FIXTURE_SCHEMA_INVALID on any violation.
 */
function validateAuthoringFixture(raw, options = {}) {
  const isNegative = options.isNegative === true;
  const errors = [];
  if (!isPlainObject(raw)) {
    return { ok: false, errors: [failure('FIXTURE_SCHEMA_INVALID', 'fixture root must be an object')] };
  }
  if (raw.schemaVersion !== 1) {
    errors.push(`unsupported schemaVersion ${JSON.stringify(raw.schemaVersion)} (expected 1)`);
  }
  if (typeof raw.kataId !== 'string' || !raw.kataId.trim() || !/^[A-Za-z0-9._-]+$/.test(raw.kataId)) {
    errors.push('kataId must be a safe non-empty string');
  }
  validateControlFields(raw, isNegative, errors);
  validateWitnessProof(raw.witnessProof, errors);
  validateSubsumptionSuites(raw.subsumptionSuites, errors);
  validateAridReviewShape(raw.aridNodeReview, errors);
  if (raw.aiBaselineCalibration !== undefined) {
    validateCalibrationShape(raw.aiBaselineCalibration, errors);
  }
  return {
    ok: errors.length === 0,
    errors: errors.map((detail) => failure('FIXTURE_SCHEMA_INVALID', detail))
  };
}

module.exports = {
  failure,
  isPlainObject,
  isSafeRelativePath,
  validateAuthoringFixture
};
