#!/usr/bin/env node
/**
 * Cross-platform helper to run Vite native builds (BUILD_TARGET=capacitor|tauri)
 * without shell-specific env syntax (works identically on Windows pwsh, macOS, and Linux).
 *
 * Usage:
 *   node scripts/build-native.mjs [capacitor|tauri] [stable|beta]
 */
import { spawnSync } from 'node:child_process';

const target = process.argv[2] === 'tauri' ? 'tauri' : 'capacitor';
const channel = process.argv[3] === 'beta' ? 'beta' : 'stable';

const args = ['vite', 'build'];
if (channel === 'beta') {
  args.push('--mode', 'beta');
}

const env = {
  ...process.env,
  BUILD_TARGET: target,
  VITE_APP_CHANNEL: channel,
};

const result = spawnSync(process.platform === 'win32' ? 'npx.cmd' : 'npx', args, {
  stdio: 'inherit',
  env,
  shell: process.platform === 'win32',
});

process.exit(result.status ?? 1);
