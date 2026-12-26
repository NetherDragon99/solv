#!/usr/bin/env node
/**
 * Cross-platform helper to run `npx cap sync android` with VITE_APP_CHANNEL=stable|beta
 * and stamp versionName / versionCode into android/app/build.gradle before building.
 *
 * Usage:
 *   node scripts/cap-sync.mjs [beta|stable] [add|sync]
 */
import { spawnSync } from 'node:child_process';

const channel = process.argv[2] === 'stable' ? 'stable' : 'beta';
const action = process.argv[3] === 'add' ? 'add' : 'sync';

const env = {
  ...process.env,
  BUILD_TARGET: 'capacitor',
  VITE_APP_CHANNEL: channel,
};

const result = spawnSync(
  process.platform === 'win32' ? 'npx.cmd' : 'npx',
  ['cap', action, 'android'],
  {
    stdio: 'inherit',
    env,
    shell: process.platform === 'win32',
  }
);

process.exit(result.status ?? 1);
