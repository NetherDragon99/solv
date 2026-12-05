#!/usr/bin/env node
/**
 * Atomically bumps the app patch version (x.x.old+1) in package.json and version.json.
 * Always targets the active beta workflow unless --channel stable is explicitly passed.
 *
 * Usage:
 *   node scripts/bump-version.mjs
 *   node scripts/bump-version.mjs --set 2.0.5
 *   node scripts/bump-version.mjs --channel stable --set 2.1.0
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const pkgPath = path.join(rootDir, 'package.json');
const verPath = path.join(rootDir, 'version.json');

const args = process.argv.slice(2);
let explicitVersion = null;
let explicitChannel = null;

for (let i = 0; i < args.length; i++) {
  if (args[i] === '--set' && args[i + 1]) {
    explicitVersion = args[++i];
  } else if (args[i] === '--channel' && args[i + 1]) {
    explicitChannel = args[++i];
  }
}

const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
const ver = fs.existsSync(verPath) ? JSON.parse(fs.readFileSync(verPath, 'utf8')) : {};

const currentVersion = String(pkg.version || ver.version || '2.0.0').trim();
let nextVersion = explicitVersion;

if (!nextVersion) {
  const match = currentVersion.match(/^(\d+)\.(\d+)\.(\d+)$/);
  if (!match) {
    console.error(`[version:bump] Invalid semver format in package.json: "${currentVersion}"`);
    process.exit(1);
  }
  const [, major, minor, patch] = match;
  nextVersion = `${major}.${minor}.${Number(patch) + 1}`;
}

if (!/^\d+\.\d+\.\d+$/.test(nextVersion)) {
  console.error(`[version:bump] Invalid target version: "${nextVersion}"`);
  process.exit(1);
}

const channel = explicitChannel || ver.channel || 'beta';
const isBeta = channel === 'beta';
// When bumping the Beta, preserve the last known stableVersion (never overwrite it
// with the beta patch number). Fall back to '2.2.0' — the official stable release.
const stableVersion = isBeta
  ? (ver.stableVersion || '2.3.0')
  : nextVersion;

pkg.version = nextVersion;
fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n', 'utf8');

const nextVerJson = {
  version: nextVersion,
  channel,
  isBeta,
  stableVersion,
};
fs.writeFileSync(verPath, JSON.stringify(nextVerJson, null, 2) + '\n', 'utf8');

// Keep Tauri desktop config & Cargo.toml versions in sync automatically
const tauriConfPath = path.join(rootDir, 'src-tauri', 'tauri.conf.json');
if (fs.existsSync(tauriConfPath)) {
  const tauriConf = JSON.parse(fs.readFileSync(tauriConfPath, 'utf8'));
  tauriConf.version = nextVersion;
  fs.writeFileSync(tauriConfPath, JSON.stringify(tauriConf, null, 2) + '\n', 'utf8');
}
const cargoTomlPath = path.join(rootDir, 'src-tauri', 'Cargo.toml');
if (fs.existsSync(cargoTomlPath)) {
  const cargoText = fs.readFileSync(cargoTomlPath, 'utf8');
  const nextCargo = cargoText.replace(/^(version\s*=\s*")[^"]+(")/m, `$1${nextVersion}$2`);
  fs.writeFileSync(cargoTomlPath, nextCargo, 'utf8');
}

console.log(`[version:bump] ${currentVersion} -> ${nextVersion} (channel=${channel}, stableVersion=${stableVersion})`);
