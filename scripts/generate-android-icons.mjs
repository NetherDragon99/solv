#!/usr/bin/env node
/**
 * Generates crisp OLED-branded Android mipmap icons and splash screens from public/pwa-512x512.png.
 */
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const SRC_ICON = path.resolve('public/pwa-512x512.png');
const RES_DIR = path.resolve('android/app/src/main/res');

const MIPMAP_SIZES = [
  { folder: 'mipmap-mdpi', launcher: 48, foreground: 108 },
  { folder: 'mipmap-hdpi', launcher: 72, foreground: 162 },
  { folder: 'mipmap-xhdpi', launcher: 96, foreground: 216 },
  { folder: 'mipmap-xxhdpi', launcher: 144, foreground: 324 },
  { folder: 'mipmap-xxxhdpi', launcher: 192, foreground: 432 },
];

async function generate() {
  if (!fs.existsSync(SRC_ICON)) {
    throw new Error(`Missing source icon: ${SRC_ICON}`);
  }
  if (!fs.existsSync(RES_DIR)) {
    throw new Error(`Missing Android res dir: ${RES_DIR}`);
  }

  const iconBuf = fs.readFileSync(SRC_ICON);

  for (const cfg of MIPMAP_SIZES) {
    const dir = path.join(RES_DIR, cfg.folder);
    fs.mkdirSync(dir, { recursive: true });

    await sharp(iconBuf).resize(cfg.launcher, cfg.launcher).png().toFile(path.join(dir, 'ic_launcher.png'));

    // Round icon with circular mask
    const r = cfg.launcher / 2;
    const circleMask = Buffer.from(
      `<svg width="${cfg.launcher}" height="${cfg.launcher}"><circle cx="${r}" cy="${r}" r="${r}" fill="#fff"/></svg>`
    );
    await sharp(iconBuf)
      .resize(cfg.launcher, cfg.launcher)
      .composite([{ input: circleMask, blend: 'dest-in' }])
      .png()
      .toFile(path.join(dir, 'ic_launcher_round.png'));

    // Adaptive foreground: 66% inner safe zone centered on transparent canvas
    const innerSize = Math.round(cfg.foreground * 0.66);
    const resizedInner = await sharp(iconBuf).resize(innerSize, innerSize).png().toBuffer();
    await sharp({
      create: {
        width: cfg.foreground,
        height: cfg.foreground,
        channels: 4,
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      },
    })
      .composite([{ input: resizedInner, gravity: 'center' }])
      .png()
      .toFile(path.join(dir, 'ic_launcher_foreground.png'));
  }

  // Generate clean OLED black splash with centered solv logo
  const splashTargets = [
    { rel: 'drawable/splash.png', w: 480, h: 800 },
    { rel: 'drawable-port-mdpi/splash.png', w: 320, h: 480 },
    { rel: 'drawable-port-hdpi/splash.png', w: 480, h: 800 },
    { rel: 'drawable-port-xhdpi/splash.png', w: 720, h: 1280 },
    { rel: 'drawable-port-xxhdpi/splash.png', w: 960, h: 1600 },
    { rel: 'drawable-port-xxxhdpi/splash.png', w: 1280, h: 1920 },
    { rel: 'drawable-land-mdpi/splash.png', w: 480, h: 320 },
    { rel: 'drawable-land-hdpi/splash.png', w: 800, h: 480 },
    { rel: 'drawable-land-xhdpi/splash.png', w: 1280, h: 720 },
    { rel: 'drawable-land-xxhdpi/splash.png', w: 1600, h: 960 },
    { rel: 'drawable-land-xxxhdpi/splash.png', w: 1920, h: 1280 },
  ];

  for (const sp of splashTargets) {
    const outPath = path.join(RES_DIR, sp.rel);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    const logoSize = Math.round(Math.min(sp.w, sp.h) * 0.28);
    const logoBuf = await sharp(iconBuf).resize(logoSize, logoSize).png().toBuffer();
    await sharp({
      create: {
        width: sp.w,
        height: sp.h,
        channels: 4,
        background: { r: 0, g: 0, b: 0, alpha: 1 },
      },
    })
      .composite([{ input: logoBuf, gravity: 'center' }])
      .png()
      .toFile(outPath);
  }

  console.log('[android-icons] Generated all solv mipmap & splash resources ✓');
}

generate().catch((err) => {
  console.error('[android-icons] Failed:', err);
  process.exit(1);
});
