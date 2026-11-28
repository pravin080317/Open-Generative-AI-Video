#!/usr/bin/env node
// Runs production tests with FFMPEG_PATH automatically resolved from the
// project-local imageio-ffmpeg installation, so the FFmpeg-dependent tests
// are not skipped when the binary is present.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const { ffmpegPath } = require('./production.cjs');
const resolved = ffmpegPath();

// Verify the binary is reachable before setting the env var.
const probe = spawnSync(resolved, ['-version'], { encoding: 'utf8', windowsHide: true });
if (probe.error || probe.status !== 0) {
  console.warn(`FFmpeg not available at ${resolved}; FFmpeg-dependent tests will be skipped.`);
  console.warn('Install with: python -m pip install --target .local-tools imageio-ffmpeg');
} else {
  process.env.FFMPEG_PATH = resolved;
  console.log(`FFmpeg ${probe.stdout.match(/version (\S+)/)?.[1] || '?'} detected — real render tests are enabled.`);
}

const args = [
  '--test',
  'tests/productionGemini.test.cjs',
  'tests/production.test.cjs',
  'tests/productionImports.test.cjs',
  'tests/productionPipeline.test.cjs',
  'tests/productionPathC.test.cjs',
];

const result = spawnSync(process.execPath, args, {
  cwd: process.cwd(),
  env: process.env,
  stdio: 'inherit',
  windowsHide: true,
});

process.exitCode = result.status ?? 1;
