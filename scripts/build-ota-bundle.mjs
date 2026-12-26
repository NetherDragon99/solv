#!/usr/bin/env node
/**
 * Builds the self-hosted Capacitor OTA web bundle (`ota-{channel}-bundle.zip`)
 * and static manifest (`ota-{channel}.json`) for Android silent in-app updates.
 *
 * Uses a pure-Node ZIP writer (deflate + CRC32) so it works identically on Linux/macOS/Windows
 * with zero external dependencies, and verifies embedded `version.json` matches the manifest.
 *
 * Usage:
 *   node scripts/build-ota-bundle.mjs beta dist
 *   node scripts/build-ota-bundle.mjs stable dist
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const channel = (process.argv[2] || 'beta').toLowerCase() === 'stable' ? 'stable' : 'beta';
const outDirs = process.argv.slice(3).length > 0 ? process.argv.slice(3) : ['dist'];

const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
const ver = JSON.parse(fs.readFileSync(path.join(rootDir, 'version.json'), 'utf8'));

const expectedVersion = channel === 'beta' ? String(pkg.version) : String(ver.stableVersion || pkg.version);
const minNativeVersion = String(ver.minNativeVersion || expectedVersion);
const publicBaseUrl = 'https://netherdragon99.github.io/solv/';

// 1. Build fresh native web assets into dist-native/
console.log(`[ota:build] Building native web bundle for channel=${channel} (v${expectedVersion})...`);
execFileSync(process.execPath, [path.join(rootDir, 'scripts', 'build-native.mjs'), 'capacitor', channel], {
  cwd: rootDir,
  stdio: 'inherit',
});

const distNativeDir = path.join(rootDir, 'dist-native');
const embeddedVerPath = path.join(distNativeDir, 'version.json');
const embeddedIndexPath = path.join(distNativeDir, 'index.html');

if (!fs.existsSync(embeddedIndexPath) || !fs.existsSync(embeddedVerPath)) {
  console.error('[ota:build] Missing index.html or version.json inside dist-native/');
  process.exit(1);
}

const embeddedVer = JSON.parse(fs.readFileSync(embeddedVerPath, 'utf8'));
if (String(embeddedVer.version) !== expectedVersion) {
  console.error(
    `[ota:build] Embedded dist-native/version.json (${embeddedVer.version}) !== expected (${expectedVersion})`
  );
  process.exit(1);
}

// 2. Collect all files under dist-native/ deterministically
function walkFiles(dir, base = dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFiles(full, base));
    } else if (entry.isFile()) {
      const rel = path.relative(base, full).split(path.sep).join('/');
      out.push({ rel, full });
    }
  }
  return out.sort((a, b) => a.rel.localeCompare(b.rel));
}

// Standard CRC-32 table for ZIP format
const crcTable = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  crcTable[i] = c >>> 0;
}
function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = crcTable[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildZipBuffer(files) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const { rel, full } of files) {
    const nameBuf = Buffer.from(rel, 'utf8');
    const raw = fs.readFileSync(full);
    const compressed = zlib.deflateRawSync(raw, { level: 9 });
    const checksum = crc32(raw);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0); // local file header signature
    localHeader.writeUInt16LE(20, 4); // version needed (2.0)
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    localHeader.writeUInt16LE(8, 8); // compression method: deflate
    localHeader.writeUInt16LE(0, 10); // mod time
    localHeader.writeUInt16LE(0, 12); // mod date
    localHeader.writeUInt32LE(checksum, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(raw.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28); // extra len

    localParts.push(localHeader, nameBuf, compressed);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0); // central dir signature
    centralHeader.writeUInt16LE(20, 4); // version made by
    centralHeader.writeUInt16LE(20, 6); // version needed
    centralHeader.writeUInt16LE(0x0800, 8); // UTF-8 flag
    centralHeader.writeUInt16LE(8, 10); // deflate
    centralHeader.writeUInt16LE(0, 12); // mod time
    centralHeader.writeUInt16LE(0, 14); // mod date
    centralHeader.writeUInt32LE(checksum, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(raw.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30); // extra len
    centralHeader.writeUInt16LE(0, 32); // comment len
    centralHeader.writeUInt16LE(0, 34); // disk start
    centralHeader.writeUInt16LE(0, 36); // internal attrs
    centralHeader.writeUInt32LE(0, 38); // external attrs
    centralHeader.writeUInt32LE(offset, 42); // relative offset

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compressed.length;
  }

  const centralDirBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); // EOCD signature
  eocd.writeUInt16LE(0, 4); // disk number
  eocd.writeUInt16LE(0, 6); // start disk
  eocd.writeUInt16LE(files.length, 8); // entries on disk
  eocd.writeUInt16LE(files.length, 10); // total entries
  eocd.writeUInt32LE(centralDirBuf.length, 12); // central dir size
  eocd.writeUInt32LE(offset, 16); // central dir offset
  eocd.writeUInt16LE(0, 20); // comment len

  return Buffer.concat([...localParts, centralDirBuf, eocd]);
}

const files = walkFiles(distNativeDir);
const zipBuffer = buildZipBuffer(files);
const sha256 = crypto.createHash('sha256').update(zipBuffer).digest('hex');

const zipFilename = `ota-${channel}-bundle.zip`;
const manifestFilename = `ota-${channel}.json`;
const manifest = {
  schema: 1,
  channel,
  version: expectedVersion,
  minNativeVersion,
  bundleUrl: new URL(zipFilename, publicBaseUrl).href,
  sha256,
  sizeBytes: zipBuffer.length,
  generatedAt: new Date().toISOString(),
};

for (const dirArg of outDirs) {
  const outDir = path.isAbsolute(dirArg) ? dirArg : path.resolve(rootDir, dirArg);
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, zipFilename), zipBuffer);
  fs.writeFileSync(path.join(outDir, manifestFilename), JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  console.log(
    `[ota:build] Wrote ${path.join(outDir, manifestFilename)} & ${zipFilename} (${(zipBuffer.length / 1024).toFixed(1)} KiB, sha256=${sha256.slice(0, 12)}...)`
  );
}
