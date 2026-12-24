#!/usr/bin/env node
'use strict';

/** Spec 79 T47/T52: S1 profile bootstrap wrapper over the shared bootstrap module. */
const { bootstrapRealClasspathRuntime } = require('./buildRealClasspathRuntime');

async function bootstrapS1Runtime(options = {}) {
  return bootstrapRealClasspathRuntime('s1', options);
}

if (require.main === module) {
  bootstrapS1Runtime().catch((err) => {
    console.error(err && err.message ? err.message : `[S1_RUNTIME] ${String(err)}`);
    process.exit(1);
  });
}

module.exports = { bootstrapS1Runtime };
