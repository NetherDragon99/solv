/**
 * Release manifest client — reads the STATIC `releases-manifest.json` published next to the web app
 * (GitHub Pages). NEVER polls api.github.com (60 req/hour limit per shared IP).
 *
 * The manifest is generated in CI (see scripts/generate-releases-manifest.mjs) from the GitHub Release assets.
 */
import { APP_CHANNEL, STABLE_BASE_URL } from './channel';
import { isNativeShell, type DeviceInfo, type PlatformId } from '../platform/runtime';

export type NativePlatform = 'android' | 'windows' | 'macos' | 'linux';

export interface ReleaseArtifact {
  platform: NativePlatform;
  /** 'universal' | 'x64' | 'arm64' | 'x86_64' | 'aarch64' ... */
  arch: string;
  /** 'apk' | 'exe' | 'msi' | 'dmg' | 'appimage' | 'deb' | 'rpm' */
  format: string;
  url: string;
  sizeBytes: number;
  sha256: string;
}

export interface ChannelRelease {
  version: string;
  releasedAt?: string;
  artifacts: ReleaseArtifact[];
}

export interface ReleasesManifest {
  schema: number;
  generatedAt?: string;
  channels: {
    stable?: ChannelRelease | null;
    beta?: ChannelRelease | null;
  };
}

/** Public, immutable home of the web app. Used when running inside a native shell (own origin is not the web host). */
export const PUBLIC_WEB_BASE_URL = 'https://netherdragon99.github.io/solv/';

export function getReleasesManifestUrl(): string {
  const base = isNativeShell() ? PUBLIC_WEB_BASE_URL : STABLE_BASE_URL;
  return new URL('releases-manifest.json', base).href;
}

function isValidArtifact(a: unknown): a is ReleaseArtifact {
  if (!a || typeof a !== 'object') return false;
  const o = a as Record<string, unknown>;
  return (
    (o.platform === 'android' || o.platform === 'windows' || o.platform === 'macos' || o.platform === 'linux') &&
    typeof o.url === 'string' &&
    o.url.startsWith('https://') &&
    typeof o.format === 'string' &&
    typeof o.arch === 'string' &&
    typeof o.sizeBytes === 'number' &&
    typeof o.sha256 === 'string'
  );
}

function sanitizeRelease(raw: unknown): ChannelRelease | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.version !== 'string' || !Array.isArray(o.artifacts)) return null;
  return {
    version: o.version,
    releasedAt: typeof o.releasedAt === 'string' ? o.releasedAt : undefined,
    artifacts: o.artifacts.filter(isValidArtifact),
  };
}

export async function fetchReleasesManifest(timeoutMs = 6000): Promise<ReleasesManifest | null> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return null;
  try {
    const res = await fetch(`${getReleasesManifestUrl()}?_t=${Date.now()}`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(timeoutMs),
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const text = await res.text();
    if (!text || text.trim().startsWith('<')) return null;
    const data = JSON.parse(text) as Record<string, unknown>;
    const channels = (data.channels || {}) as Record<string, unknown>;
    return {
      schema: typeof data.schema === 'number' ? data.schema : 1,
      generatedAt: typeof data.generatedAt === 'string' ? data.generatedAt : undefined,
      channels: {
        stable: sanitizeRelease(channels.stable),
        beta: sanitizeRelease(channels.beta),
      },
    };
  } catch {
    return null;
  }
}

export interface ResolvedChannelRelease {
  release: ChannelRelease;
  channel: 'stable' | 'beta';
  /** True when the current channel has no native build yet and we offer the Beta build instead. */
  isFallbackBeta: boolean;
}

/** Current channel's release, falling back to Beta while Stable has no native build yet. */
export function resolveChannelRelease(manifest: ReleasesManifest | null): ResolvedChannelRelease | null {
  if (!manifest) return null;
  const own = manifest.channels[APP_CHANNEL];
  if (own && own.artifacts.length > 0) return { release: own, channel: APP_CHANNEL, isFallbackBeta: false };
  const beta = manifest.channels.beta;
  if (beta && beta.artifacts.length > 0) {
    return { release: beta, channel: 'beta', isFallbackBeta: APP_CHANNEL !== 'beta' };
  }
  return null;
}

const FORMAT_PRIORITY: Record<NativePlatform, string[]> = {
  android: ['apk'],
  windows: ['exe', 'msi'],
  macos: ['dmg'],
  linux: ['appimage', 'deb', 'rpm'],
};

function archMatchScore(artifactArch: string, device: DeviceInfo): number {
  const a = artifactArch.toLowerCase();
  if (a === 'universal') return 2;
  const wantArm = device.architecture === 'arm64' || device.architecture === 'arm';
  const isArm = a.includes('arm') || a.includes('aarch');
  const isX64 = a.includes('x64') || a.includes('x86_64') || a.includes('amd64');
  if (wantArm && isArm) return 3;
  if (!wantArm && isX64) return 3;
  // Windows on ARM can run x64 binaries through emulation
  if (device.platform === 'windows' && isX64) return 1;
  return 0;
}

function toNativePlatform(p: PlatformId): NativePlatform | null {
  return p === 'android' || p === 'windows' || p === 'macos' || p === 'linux' ? p : null;
}

export interface DeviceArtifactSelection {
  primary: ReleaseArtifact | null;
  /** Other formats/architectures for the SAME platform (e.g. Linux .deb/.rpm). */
  sameDeviceAlternatives: ReleaseArtifact[];
}

export function pickArtifactsForDevice(release: ChannelRelease, device: DeviceInfo): DeviceArtifactSelection {
  const platform = toNativePlatform(device.platform);
  if (!platform) return { primary: null, sameDeviceAlternatives: [] };
  const candidates = release.artifacts
    .filter((a) => a.platform === platform)
    .map((a) => ({ a, arch: archMatchScore(a.arch, device), fmt: FORMAT_PRIORITY[platform].indexOf(a.format.toLowerCase()) }))
    .filter((x) => x.arch > 0 && x.fmt >= 0)
    .sort((x, y) => y.arch - x.arch || x.fmt - y.fmt);
  if (candidates.length === 0) return { primary: null, sameDeviceAlternatives: [] };
  return {
    primary: candidates[0].a,
    sameDeviceAlternatives: candidates.slice(1).map((x) => x.a),
  };
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i++;
  }
  return `${value >= 100 || i === 0 ? Math.round(value) : value.toFixed(1)} ${units[i]}`;
}

function parseVersion(v: string): number[] {
  return String(v || '')
    .replace(/^v/i, '')
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
}

/** True when `latest` is strictly newer than `current` (semver-like, numeric parts only). */
export function isNewerVersion(current: string, latest: string): boolean {
  const a = parseVersion(current);
  const b = parseVersion(latest);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] || 0;
    const y = b[i] || 0;
    if (y > x) return true;
    if (y < x) return false;
  }
  return false;
}

export function artifactDisplayName(a: ReleaseArtifact): string {
  const fmt = a.format.toLowerCase();
  const labels: Record<string, string> = {
    apk: 'APK',
    exe: 'EXE',
    msi: 'MSI',
    dmg: 'DMG',
    appimage: 'AppImage',
    deb: 'DEB',
    rpm: 'RPM',
  };
  return `${labels[fmt] || fmt.toUpperCase()}${a.arch && a.arch !== 'universal' ? ` · ${a.arch}` : ''}`;
}
