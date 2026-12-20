/**
 * "New release available" notifications.
 *
 * - UpdateNotificationBridge (mounted once at the root) checks GitHub for a
 *   newer release and posts an Android notification through the native
 *   bridge, at most once per release tag.
 * - UpdateBanner shows a dismissible in-app banner on the library page.
 *
 * The check is throttled by react-query's staleTime and fails silently when
 * offline: Errata stays fully usable without it.
 */
import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ExternalLink, X, Download } from 'lucide-react'
import { fetchLatestUpdate, isNewerVersion, type AppUpdate } from '@/lib/update-check'
import { hasNativeInstall, installNativeUpdate } from '@/lib/download'

const NOTIFIED_TAG_KEY = 'errata:update-notified-tag'
const CHECK_INTERVAL_MS = 12 * 60 * 60 * 1000

export function useUpdateCheck() {
  return useQuery({
    queryKey: ['update-check'],
    queryFn: ({ signal }) => fetchLatestUpdate(signal),
    staleTime: CHECK_INTERVAL_MS,
    gcTime: CHECK_INTERVAL_MS,
    retry: false,
    refetchOnWindowFocus: false,
  })
}

/** The latest release when it is newer than the running app, else null. */
export function useAvailableUpdate(): AppUpdate | null {
  const { data } = useUpdateCheck()
  if (!data) return null
  return isNewerVersion(data.version, __APP_VERSION__) ? data : null
}

function notifyNative(update: AppUpdate): void {
  const bridge = (window as unknown as {
    ErrataNative?: { notify?: (title: string, body: string) => string }
  }).ErrataNative
  if (typeof bridge?.notify !== 'function') return
  try {
    bridge.notify(
      `Errata ${update.version} is available`,
      'Open Errata to install the new release.',
    )
  } catch {
    // Notifications are best-effort; never break the app over them.
  }
}

export function UpdateNotificationBridge() {
  const update = useAvailableUpdate()
  const tag = update?.tag

  useEffect(() => {
    if (!tag || !update) return
    try {
      if (localStorage.getItem(NOTIFIED_TAG_KEY) === tag) return
    } catch {
      // Storage unavailable: still notify, just without the once-per-tag guard.
    }
    notifyNative(update)
    try {
      localStorage.setItem(NOTIFIED_TAG_KEY, tag)
    } catch {
      // Ignore quota/availability errors.
    }
  }, [tag, update])

  return null
}

export function UpdateBanner() {
  const update = useAvailableUpdate()
  const [dismissedTag, setDismissedTag] = useState<string | null>(null)
  const [installStarted, setInstallStarted] = useState(false)
  const [installError, setInstallError] = useState<string | null>(null)
  const canInstall = hasNativeInstall()

  // Dismissal is per tag: a newer release shows the banner again.
  if (!update || dismissedTag === update.tag) return null

  const install = () => {
    if (!update.apkUrl) return
    setInstallError(null)
    const started = installNativeUpdate(update.apkUrl, `errata-${update.version}.apk`)
    setInstallStarted(started)
    if (!started) setInstallError('Could not start the download.')
  }

  return (
    <div
      className="mx-auto mt-4 flex max-w-6xl items-center gap-3 rounded-lg border border-primary/30 bg-primary/5 px-4 py-2.5 text-[0.75rem] text-foreground/85"
      data-component-id="update-banner"
    >
      <span className="min-w-0 flex-1">
        Errata <span className="font-medium">{update.version}</span> is available.
        {installStarted && <span className="text-muted-foreground"> Downloading, the installer opens when it finishes.</span>}
        {installError && <span className="text-destructive"> {installError}</span>}
      </span>
      {canInstall && update.apkUrl ? (
        <button
          type="button"
          onClick={install}
          disabled={installStarted}
          className="inline-flex shrink-0 items-center gap-1 rounded-md bg-primary/10 px-2 py-1 font-medium text-primary hover:bg-primary/20 disabled:opacity-50"
        >
          <Download className="size-3" />
          Install
        </button>
      ) : (
        <a
          href={update.url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 font-medium text-primary hover:bg-primary/10"
        >
          See release
          <ExternalLink className="size-3" />
        </a>
      )}
      <button
        type="button"
        aria-label="Dismiss update notice"
        onClick={() => setDismissedTag(update.tag)}
        className="shrink-0 rounded-md p-1 text-muted-foreground hover:bg-accent/60 hover:text-foreground"
      >
        <X className="size-3.5" />
      </button>
    </div>
  )
}
