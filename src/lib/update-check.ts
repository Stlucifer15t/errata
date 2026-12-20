/**
 * App update check against the fork's GitHub releases.
 *
 * Releases are published by the Android Release APK workflow on `v*` tags,
 * with the version in the tag matching package.json (and therefore the APK's
 * versionName). The app compares the latest release tag with its own version
 * and notifies when a newer one exists.
 */

/** Fork that publishes the release APKs this app updates from. */
export const RELEASE_REPO = 'Stlucifer15t/errata'

const LATEST_RELEASE_URL = `https://api.github.com/repos/${RELEASE_REPO}/releases/latest`

export interface AppUpdate {
  /** Release tag, e.g. "v1.15.1". */
  tag: string
  /** Numeric version without the leading v, e.g. "1.15.1". */
  version: string
  /** GitHub release page. */
  url: string
  /** Direct download of the release APK, when the release carries one. */
  apkUrl: string | null
  notes: string
  publishedAt: string
}

/** Parse "v1.15.1" / "1.15.1-beta.2" into comparable numbers. */
export function parseVersion(value: string): number[] | null {
  const core = value.trim().replace(/^v/i, '').split(/[-+]/)[0]
  if (!core) return null
  const parts = core.split('.').map((part) => Number.parseInt(part, 10))
  if (parts.length === 0 || parts.some((n) => !Number.isFinite(n) || n < 0)) return null
  while (parts.length < 3) parts.push(0)
  return parts
}

/** True when `latest` is a strictly newer version than `current`. */
export function isNewerVersion(latest: string, current: string): boolean {
  const a = parseVersion(latest)
  const b = parseVersion(current)
  if (!a || !b) return false
  const length = Math.max(a.length, b.length)
  for (let i = 0; i < length; i++) {
    const x = a[i] ?? 0
    const y = b[i] ?? 0
    if (x !== y) return x > y
  }
  return false
}

/** Latest published GitHub release, or null when there is none / offline. */
export async function fetchLatestUpdate(signal?: AbortSignal): Promise<AppUpdate | null> {
  try {
    const res = await fetch(LATEST_RELEASE_URL, {
      headers: { Accept: 'application/vnd.github+json' },
      signal,
    })
    // 404 means no release has been published yet.
    if (!res.ok) return null
    const data = await res.json() as {
      tag_name?: string
      html_url?: string
      body?: string
      published_at?: string
      draft?: boolean
      prerelease?: boolean
      assets?: Array<{ name?: string; browser_download_url?: string }>
    }
    if (!data.tag_name || data.draft || data.prerelease) return null
    const apk = (data.assets ?? []).find((a) => a.name?.toLowerCase().endsWith('.apk'))
    return {
      tag: data.tag_name,
      version: data.tag_name.replace(/^v/i, ''),
      url: data.html_url ?? `https://github.com/${RELEASE_REPO}/releases`,
      apkUrl: apk?.browser_download_url ?? null,
      notes: data.body ?? '',
      publishedAt: data.published_at ?? '',
    }
  } catch {
    return null
  }
}
