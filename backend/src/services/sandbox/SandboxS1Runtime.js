'use strict';

/**
 * Spec 79 T47/T52: S1 profile facade. All path/env constants come from the shared
 * profile registry (SandboxRealClasspathRuntime); S1 exports stay unchanged.
 */
const { getProfile, resolveRealClasspathPaths, resolveRealClasspathEnv } = require('./SandboxRealClasspathRuntime');

const S1 = getProfile('s1');

const S1_LOCK_FILENAME = S1.lockFilename;
const S1_BRIDGE_CLASS = S1.bridgeClass;
const CONTAINER_LIBS_DIR = S1.containerLibsDir;
const CONTAINER_BRIDGE_DIR = S1.containerBridgeDir;

function resolveS1Paths(options = {}) {
  return resolveRealClasspathPaths('s1', options);
}

function resolveS1Env(backendDir, baseEnv) {
  const inherited = baseEnv || process.env;
  const paths = resolveS1Paths({ backendDir, env: inherited });
  return {
    ...inherited,
    [S1.envLibs]: paths.libsDir,
    [S1.envBridge]: paths.bridgeDir
  };
}

module.exports = {
  S1_LOCK_FILENAME,
  S1_BRIDGE_CLASS,
  CONTAINER_LIBS_DIR,
  CONTAINER_BRIDGE_DIR,
  resolveS1Paths,
  resolveS1Env,
  resolveRealClasspathEnv
};
