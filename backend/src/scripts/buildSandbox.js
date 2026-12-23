/**
 * buildSandbox.js
 *
 * Thin cross-platform CLI over SandboxBuildManifest (Spec 80 §4).
 * Performs a clean atomic javac build into backend/bin and writes sandbox-build.json.
 */

const path = require('path');
const { buildSandbox } = require('../services/sandbox/SandboxBuildManifest');

const backendDir = path.resolve(__dirname, '../..');

try {
  buildSandbox({ backendDir });
} catch (err) {
  console.error(err && err.message ? err.message : `[SANDBOX_BUILD] ${String(err)}`);
  process.exit(1);
}
