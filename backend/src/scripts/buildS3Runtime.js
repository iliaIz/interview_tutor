#!/usr/bin/env node
'use strict';

/** Spec 79 T52: S3 profile bootstrap (43 pinned jars + standalone WebMvc bridge). */
const { bootstrapRealClasspathRuntime } = require('./buildRealClasspathRuntime');

async function bootstrapS3Runtime(options = {}) {
  return bootstrapRealClasspathRuntime('s3', options);
}

if (require.main === module) {
  bootstrapS3Runtime().catch((err) => {
    console.error(err && err.message ? err.message : `[S3_RUNTIME] ${String(err)}`);
    process.exit(1);
  });
}

module.exports = { bootstrapS3Runtime };
