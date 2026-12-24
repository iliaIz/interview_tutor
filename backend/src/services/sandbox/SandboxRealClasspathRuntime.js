'use strict';

/**
 * Spec 79 T52: single source of truth for real-classpath capability profiles (s1, s3).
 * Paths, env names, pinned manifest locations and bridge coordinates live in one registry
 * so the daemon, bootstrap scripts and tests never duplicate profile constants.
 * S1 values are unchanged from T47.
 */
const path = require('path');

const PROFILES = {
  s1: {
    profile: 's1',
    manifestRelative: 'services/sandbox/realclasspath/s1/s1-jars.json',
    bridgeSourceDirs: [
      'services/sandbox/realclasspath/common',
      'services/sandbox/realclasspath/s1'
    ],
    lockFilename: 's1-jars.lock.json',
    bridgeClass: 'com/assessment/sandbox/realclasspath/s1/S1Bridge.class',
    containerLibsDir: '/app/lib/real-classpath/s1',
    containerBridgeDir: '/app/s1-bridge',
    envLibs: 'SANDBOX_S1_LIBS_DIR',
    envBridge: 'SANDBOX_S1_BRIDGE_DIR',
    localLibsName: 'bin-s1-libs',
    localBridgeName: 'bin-s1-bridge',
    logTag: 'S1_RUNTIME'
  },
  s3: {
    profile: 's3',
    manifestRelative: 'services/sandbox/realclasspath/s3/s3-jars.json',
    bridgeSourceDirs: [
      'services/sandbox/realclasspath/common',
      'services/sandbox/realclasspath/s3'
    ],
    lockFilename: 's3-jars.lock.json',
    bridgeClass: 'com/assessment/sandbox/realclasspath/s3/S3Bridge.class',
    containerLibsDir: '/app/lib/real-classpath/s3',
    containerBridgeDir: '/app/s3-bridge',
    envLibs: 'SANDBOX_S3_LIBS_DIR',
    envBridge: 'SANDBOX_S3_BRIDGE_DIR',
    localLibsName: 'bin-s3-libs',
    localBridgeName: 'bin-s3-bridge',
    logTag: 'S3_RUNTIME'
  }
};

function getProfile(profile) {
  const descriptor = PROFILES[profile];
  if (!descriptor) throw new Error(`[REAL_CLASSPATH] Unknown profile '${profile}'`);
  return descriptor;
}

function resolveRealClasspathPaths(profile, options = {}) {
  const descriptor = getProfile(profile);
  const backendDir = options.backendDir || path.resolve(__dirname, '../../..');
  const env = options.env || process.env;
  const libsRaw = env[descriptor.envLibs];
  const bridgeRaw = env[descriptor.envBridge];
  const libsDir = libsRaw && libsRaw.trim() ? libsRaw : path.join(backendDir, descriptor.localLibsName);
  const bridgeDir = bridgeRaw && bridgeRaw.trim() ? bridgeRaw : path.join(backendDir, descriptor.localBridgeName);
  return {
    profile: descriptor.profile,
    backendDir,
    libsDir,
    bridgeDir,
    manifestPath: path.join(backendDir, 'src', descriptor.manifestRelative),
    bridgeSourceDirs: descriptor.bridgeSourceDirs.map((rel) => path.join(backendDir, 'src', rel)),
    lockPath: path.join(libsDir, descriptor.lockFilename),
    bridgeClassPath: path.join(bridgeDir, descriptor.bridgeClass),
    logTag: descriptor.logTag
  };
}

/**
 * Env passed to a locally spawned resident daemon so all real-classpath profiles match the
 * workstation. Inherits the caller's environment unless an explicit base is given.
 * S1 env keys are identical to T47; S3 keys are additive.
 */
function resolveRealClasspathEnv(backendDir, baseEnv) {
  const inherited = baseEnv || process.env;
  const s1 = resolveRealClasspathPaths('s1', { backendDir, env: inherited });
  const s3 = resolveRealClasspathPaths('s3', { backendDir, env: inherited });
  return {
    ...inherited,
    [getProfile('s1').envLibs]: s1.libsDir,
    [getProfile('s1').envBridge]: s1.bridgeDir,
    [getProfile('s3').envLibs]: s3.libsDir,
    [getProfile('s3').envBridge]: s3.bridgeDir
  };
}

module.exports = {
  PROFILES,
  getProfile,
  resolveRealClasspathPaths,
  resolveRealClasspathEnv
};
