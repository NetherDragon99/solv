#!/usr/bin/env node
/**
 * Generates static `releases-manifest.json` from GitHub Releases inside CI.
 * Clients fetch ONLY this static file from GitHub Pages (never api.github.com).
 *
 * Usage:
 *   node scripts/generate-releases-manifest.mjs dist dist/beta
 */
import fs from 'node:fs';
import path from 'node:path';

const REPO = process.env.GITHUB_REPOSITORY || 'NetherDragon99/solv';
const TOKEN = process.env.GITHUB_TOKEN || '';

const outDirs = process.argv.slice(2);
if (outDirs.length === 0) {
  outDirs.push('dist');
}

function classifyAsset(name) {
  const lower = name.toLowerCase();
  if (lower.endsWith('.sha256') || lower.endsWith('.sig') || lower.endsWith('.txt') || lower.endsWith('.json')) {
    return null;
  }

  let platform = null;
  let format = null;
  if (lower.endsWith('.apk')) {
    platform = 'android';
    format = 'apk';
  } else if (lower.endsWith('.exe')) {
    platform = 'windows';
    format = 'exe';
  } else if (lower.endsWith('.msi')) {
    platform = 'windows';
    format = 'msi';
  } else if (lower.endsWith('.dmg')) {
    platform = 'macos';
    format = 'dmg';
  } else if (lower.endsWith('.appimage')) {
    platform = 'linux';
    format = 'appimage';
  } else if (lower.endsWith('.deb')) {
    platform = 'linux';
    format = 'deb';
  } else if (lower.endsWith('.rpm')) {
    platform = 'linux';
    format = 'rpm';
  }

  if (!platform || !format) return null;

  let arch = 'universal';
  if (/aarch64|arm64/.test(lower)) arch = 'arm64';
  else if (/x86_64|x64|amd64/.test(lower)) arch = 'x64';
  else if (/universal/.test(lower)) arch = 'universal';
  else if (platform === 'android') arch = 'universal';

  return { platform, format, arch };
}

function parseVersionFromTag(tag) {
  const m = String(tag || '').match(/(\d+\.\d+\.\d+)/);
  return m ? m[1] : String(tag || '').replace(/^(beta-)?v/i, '');
}

function compareVersionDesc(aVer, bVer) {
  const aParts = String(aVer || '0.0.0').replace(/[^0-9.]/g, '').split('.').map((n) => parseInt(n, 10) || 0);
  const bParts = String(bVer || '0.0.0').replace(/[^0-9.]/g, '').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(aParts.length, bParts.length, 3); i++) {
    const diff = (bParts[i] || 0) - (aParts[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

function sortReleasesByVersionDesc(list) {
  return [...list].sort((a, b) => {
    const vDiff = compareVersionDesc(parseVersionFromTag(a.tag_name), parseVersionFromTag(b.tag_name));
    if (vDiff !== 0) return vDiff;
    const aTime = Date.parse(a.published_at || a.created_at || '') || 0;
    const bTime = Date.parse(b.published_at || b.created_at || '') || 0;
    return bTime - aTime;
  });
}

async function fetchText(url) {
  try {
    const headers = { 'User-Agent': 'solv-release-manifest' };
    if (TOKEN) headers.Authorization = `Bearer ${TOKEN}`;
    const res = await fetch(url, { headers });
    if (!res.ok) return '';
    return await res.text();
  } catch {
    return '';
  }
}

async function buildChannelEntry(release) {
  if (!release || !Array.isArray(release.assets)) return null;

  const shaMap = new Map();
  const shaAssets = release.assets.filter(
    (a) => a.name.toLowerCase().endsWith('.sha256') || a.name.toLowerCase() === 'sha256sums.txt'
  );
  for (const sa of shaAssets) {
    const text = await fetchText(sa.browser_download_url);
    for (const line of text.split(/\r?\n/)) {
      const m = line.trim().match(/^([a-fA-F0-9]{64})\s+\*?(.+)$/);
      if (m) {
        shaMap.set(m[2].trim(), m[1].toLowerCase());
      } else if (/^[a-fA-F0-9]{64}$/.test(line.trim()) && sa.name.toLowerCase().endsWith('.sha256')) {
        shaMap.set(sa.name.slice(0, -'.sha256'.length), line.trim().toLowerCase());
      }
    }
  }

  const artifacts = [];
  for (const asset of release.assets) {
    const info = classifyAsset(asset.name);
    if (!info) continue;
    artifacts.push({
      platform: info.platform,
      arch: info.arch,
      format: info.format,
      url: asset.browser_download_url,
      sizeBytes: Number(asset.size) || 0,
      sha256: shaMap.get(asset.name) || '',
    });
  }

  if (artifacts.length === 0) return null;

  return {
    version: parseVersionFromTag(release.tag_name),
    releasedAt: release.published_at || release.created_at || new Date().toISOString(),
    artifacts,
  };
}

async function main() {
  const manifest = {
    schema: 1,
    generatedAt: new Date().toISOString(),
    channels: {
      stable: null,
      beta: null,
    },
  };

  try {
    const headers = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'solv-release-manifest',
    };
    if (TOKEN) headers.Authorization = `Bearer ${TOKEN}`;

    const res = await fetch(`https://api.github.com/repos/${REPO}/releases?per_page=50`, { headers });
    if (res.ok) {
      const releases = await res.json();
      if (Array.isArray(releases)) {
        const published = releases.filter((r) => !r.draft);
        const betaCandidates = sortReleasesByVersionDesc(
          published.filter((r) => r.prerelease || /^beta-v/i.test(String(r.tag_name || '')))
        );
        const stableCandidates = sortReleasesByVersionDesc(
          published.filter((r) => !r.prerelease && /^v\d+\.\d+\.\d+/i.test(String(r.tag_name || '')))
        );

        for (const candidate of betaCandidates) {
          const entry = await buildChannelEntry(candidate);
          if (entry) {
            manifest.channels.beta = entry;
            break;
          }
        }
        for (const candidate of stableCandidates) {
          const entry = await buildChannelEntry(candidate);
          if (entry) {
            manifest.channels.stable = entry;
            break;
          }
        }
      }
    } else {
      console.warn(`[releases-manifest] GitHub Releases query returned HTTP ${res.status}; emitting empty manifest.`);
    }
  } catch (err) {
    console.warn('[releases-manifest] Network error querying GitHub Releases; emitting empty manifest:', err?.message || err);
  }

  const payload = JSON.stringify(manifest, null, 2) + '\n';
  for (const dir of outDirs) {
    const absDir = path.resolve(dir);
    if (!fs.existsSync(absDir)) {
      fs.mkdirSync(absDir, { recursive: true });
    }
    const target = path.join(absDir, 'releases-manifest.json');
    fs.writeFileSync(target, payload, 'utf-8');
    console.log(
      `[releases-manifest] Wrote ${path.relative(process.cwd(), target)} ` +
        `(stable=${manifest.channels.stable?.version || 'none'}, beta=${manifest.channels.beta?.version || 'none'})`
    );
  }
}

main().catch((err) => {
  console.error('[releases-manifest] Fatal error:', err);
  process.exit(1);
});
