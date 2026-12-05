#!/usr/bin/env node
/**
 * Generates all Tauri v2 desktop icons (PNG, Windows .ico, macOS .icns) from public/pwa-512x512.png
 * using sharp + pure Node binary writers (zero external icon tools required).
 */
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const SRC_ICON = path.resolve('public/pwa-512x512.png');
const OUT_DIR = path.resolve('src-tauri/icons');

/** Packs multiple PNG buffers into a valid Windows .ico container (Vista+ PNG-in-ICO format). */
function buildIco(entries) {
  const headerSize = 6;
  const dirEntrySize = 16;
  const count = entries.length;
  let offset = headerSize + count * dirEntrySize;

  const header = Buffer.alloc(headerSize);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type: 1 = icon
  header.writeUInt16LE(count, 4);

  const dirBuffers = [];
  const dataBuffers = [];

  for (const { size, png } of entries) {
    const dir = Buffer.alloc(dirEntrySize);
    dir.writeUInt8(size >= 256 ? 0 : size, 0); // width (0 means 256)
    dir.writeUInt8(size >= 256 ? 0 : size, 1); // height (0 means 256)
    dir.writeUInt8(0, 2); // color palette
    dir.writeUInt8(0, 3); // reserved
    dir.writeUInt16LE(1, 4); // color planes
    dir.writeUInt16LE(32, 6); // bits per pixel
    dir.writeUInt32LE(png.length, 8);
    dir.writeUInt32LE(offset, 12);
    dirBuffers.push(dir);
    dataBuffers.push(png);
    offset += png.length;
  }

  return Buffer.concat([header, ...dirBuffers, ...dataBuffers]);
}

/** Packs PNG buffers into a valid macOS .icns container (ic07=128, ic08=256, ic09=512). */
function buildIcns(chunks) {
  const bodyParts = chunks.map(({ type, png }) => {
    const chunkHeader = Buffer.alloc(8);
    chunkHeader.write(type, 0, 4, 'ascii');
    chunkHeader.writeUInt32BE(8 + png.length, 4);
    return Buffer.concat([chunkHeader, png]);
  });
  const totalLen = 8 + bodyParts.reduce((s, b) => s + b.length, 0);
  const fileHeader = Buffer.alloc(8);
  fileHeader.write('icns', 0, 4, 'ascii');
  fileHeader.writeUInt32BE(totalLen, 4);
  return Buffer.concat([fileHeader, ...bodyParts]);
}

async function main() {
  if (!fs.existsSync(SRC_ICON)) {
    throw new Error(`Missing source icon: ${SRC_ICON}`);
  }
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const srcBuf = fs.readFileSync(SRC_ICON);

  const makePng = (size) => sharp(srcBuf).resize(size, size).png().toBuffer();

  const [p16, p32, p48, p64, p128, p256, p512] = await Promise.all([
    makePng(16),
    makePng(32),
    makePng(48),
    makePng(64),
    makePng(128),
    makePng(256),
    makePng(512),
  ]);

  fs.writeFileSync(path.join(OUT_DIR, '32x32.png'), p32);
  fs.writeFileSync(path.join(OUT_DIR, '128x128.png'), p128);
  fs.writeFileSync(path.join(OUT_DIR, '128x128@2x.png'), p256);
  fs.writeFileSync(path.join(OUT_DIR, 'icon.png'), p512);

  const ico = buildIco([
    { size: 16, png: p16 },
    { size: 32, png: p32 },
    { size: 48, png: p48 },
    { size: 64, png: p64 },
    { size: 128, png: p128 },
    { size: 256, png: p256 },
  ]);
  fs.writeFileSync(path.join(OUT_DIR, 'icon.ico'), ico);

  const icns = buildIcns([
    { type: 'ic07', png: p128 },
    { type: 'ic08', png: p256 },
    { type: 'ic09', png: p512 },
  ]);
  fs.writeFileSync(path.join(OUT_DIR, 'icon.icns'), icns);

  console.log('[desktop-icons] Generated PNG, Windows .ico, and macOS .icns in src-tauri/icons/ ✓');
}

main().catch((err) => {
  console.error('[desktop-icons] Failed:', err);
  process.exit(1);
});
