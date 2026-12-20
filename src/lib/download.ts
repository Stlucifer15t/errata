/**
 * File saving that works in the Android WebView as well as the browser/desktop.
 *
 * In the Android app the WebView ignores `<a download>` on blob URLs, so the
 * native shell exposes `window.ErrataNative.saveFile(name, mime, base64)` which
 * writes into the public Downloads folder (MediaStore on Android 10+). Every
 * export path goes through `saveFile` so both worlds behave the same.
 */

interface ErrataNativeBridge {
  saveFile?: (filename: string, mimeType: string, base64: string) => string
  setFullscreen?: (enabled: boolean) => void
  notify?: (title: string, body: string) => string
  installUpdate?: (url: string, filename: string) => string
}

function nativeBridge(): ErrataNativeBridge | null {
  if (typeof window === 'undefined') return null
  const bridge = (window as unknown as { ErrataNative?: ErrataNativeBridge }).ErrataNative
  return bridge ?? null
}

export function hasNativeSave(): boolean {
  return typeof nativeBridge()?.saveFile === 'function'
}

export function hasNativeFullscreen(): boolean {
  return typeof nativeBridge()?.setFullscreen === 'function'
}

export function setNativeFullscreen(enabled: boolean): void {
  try {
    nativeBridge()?.setFullscreen?.(enabled)
  } catch {
    // Native bridge unavailable (browser/desktop) or failed; nothing to do.
  }
}

/** Whether the Android shell can download and install an update APK itself. */
export function hasNativeInstall(): boolean {
  return typeof nativeBridge()?.installUpdate === 'function'
}

/**
 * Hand an update APK URL to the Android shell: it downloads in the
 * background and opens the system installer when done. Returns false when
 * unsupported or the download could not be queued.
 */
export function installNativeUpdate(url: string, filename: string): boolean {
  try {
    return nativeBridge()?.installUpdate?.(url, filename) === 'true'
  } catch {
    return false
  }
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = String(reader.result ?? '')
      const comma = result.indexOf(',')
      resolve(comma >= 0 ? result.slice(comma + 1) : result)
    }
    reader.onerror = () => reject(reader.error ?? new Error('Could not read file'))
    reader.readAsDataURL(blob)
  })
}

/**
 * Save a file to the user's device. On Android this writes to Downloads via the
 * native bridge; elsewhere it triggers a normal browser download.
 */
export async function saveFile(
  filename: string,
  data: Blob | string,
  mimeType = 'application/octet-stream',
): Promise<void> {
  const blob = typeof data === 'string' ? new Blob([data], { type: mimeType }) : data
  const bridge = nativeBridge()

  if (bridge && typeof bridge.saveFile === 'function') {
    const base64 = await blobToBase64(blob)
    const raw = bridge.saveFile(filename, mimeType, base64)
    let result: { ok?: boolean; path?: string; error?: string } | null = null
    try {
      result = JSON.parse(raw) as { ok?: boolean; path?: string; error?: string }
    } catch {
      result = null
    }
    if (!result?.ok) {
      throw new Error(result?.error ?? 'Could not save file')
    }
    return
  }

  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  // Give the browser a moment to start the download before revoking the URL.
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
