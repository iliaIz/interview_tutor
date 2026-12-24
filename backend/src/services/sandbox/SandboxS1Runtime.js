'use strict';

/**
 * Spec 79 T47: single source of truth for S1 real-classpath runtime paths and env.
 * Bridge sources live outside runner/ so buildSandbox stub compilation is untouched.
 */
const path = require('path');

const S1_MANIFEST_RELATIVE = 'services/sandbox/realclasspath/s1/s1-jars.json';
const S1_BRIDGE_SOURCE_RELATIVE = 'services/sandbox/realclasspath/s1';
const S1_LOCK_FILENAME = 's1-jars.lock.json';
const S1_BRIDGE_CLASS = 'com/assessment/sandbox/realclasspath/s1/S1Bridge.class';
const CONTAINER_LIBS_DIR = '/app/lib/real-classpath/s1';
const CONTAINER_BRIDGE_DIR = '/app/s1-bridge';

function resolveS1Paths(options = {}) {
  const backendDir = options.backendDir || path.resolve(__dirname, '../../..');
  const env = options.env || process.env;
  const libsDir = env.SANDBOX_S1_LIBS_DIR && env.SANDBOX_S1_LIBS_DIR.trim()
    ? env.SANDBOX_S1_LIBS_DIR
    : path.join(backendDir, 'bin-s1-libs');
  const bridgeDir = env.SANDBOX_S1_BRIDGE_DIR && env.SANDBOX_S1_BRIDGE_DIR.trim()
    ? env.SANDBOX_S1_BRIDGE_DIR
    : path.join(backendDir, 'bin-s1-bridge');
  return {
    backendDir,
    libsDir,
    bridgeDir,
    manifestPath: path.join(backendDir, 'src', S1_MANIFEST_RELATIVE),
    bridgeSourceDir: path.join(backendDir, 'src', S1_BRIDGE_SOURCE_RELATIVE),
    lockPath: path.join(libsDir, S1_LOCK_FILENAME),
    bridgeClassPath: path.join(bridgeDir, S1_BRIDGE_CLASS)
  };
}

/**
 * Env passed to a locally spawned resident daemon so S1 paths match the workstation.
 * Inherits the caller's environment (PATH, TMPDIR, HOME, ...) unless an explicit base is given.
 */
function resolveS1Env(backendDir, baseEnv) {
  const inherited = baseEnv || process.env;
  const paths = resolveS1Paths({ backendDir, env: inherited });
  return {
    ...inherited,
    SANDBOX_S1_LIBS_DIR: paths.libsDir,
    SANDBOX_S1_BRIDGE_DIR: paths.bridgeDir
  };
}

module.exports = {
  S1_LOCK_FILENAME,
  S1_BRIDGE_CLASS,
  CONTAINER_LIBS_DIR,
  CONTAINER_BRIDGE_DIR,
  resolveS1Paths,
  resolveS1Env
};
