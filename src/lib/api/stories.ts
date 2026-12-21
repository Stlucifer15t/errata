import { apiFetch } from './client'
import type { StoryMeta } from './types'
import { saveFile } from '@/lib/download'

const API_BASE = '/api'

/** Fetch an export and hand it to saveFile (native Downloads on Android). */
async function downloadStoryFile(url: string, fallbackName: string, mimeType: string): Promise<void> {
  const res = await fetch(url)
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }))
    throw new Error(err.error ?? `Export failed: ${res.status}`)
  }
  const blob = await res.blob()
  const disposition = res.headers.get('Content-Disposition') ?? ''
  const filenameMatch = disposition.match(/filename="?([^"]+)"?/)
  await saveFile(filenameMatch?.[1] ?? fallbackName, blob, mimeType)
}

export const stories = {
  list: () => apiFetch<StoryMeta[]>('/stories'),
  get: (id: string) => apiFetch<StoryMeta>(`/stories/${id}`),
  create: (data: { name: string; description: string; coverImage?: string | null }) =>
    apiFetch<StoryMeta>('/stories', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: string, data: { name: string; description: string; summary?: string; coverImage?: string | null }) =>
    apiFetch<StoryMeta>(`/stories/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  delete: (id: string) =>
    apiFetch<{ ok: boolean }>(`/stories/${id}`, { method: 'DELETE' }),
  exportAsZip: async (storyId: string) => {
    await downloadStoryFile(`${API_BASE}/stories/${storyId}/export`, 'errata-export.zip', 'application/zip')
  },
  exportAsEpub: async (storyId: string) => {
    await downloadStoryFile(`${API_BASE}/stories/${storyId}/export/epub`, 'story.epub', 'application/epub+zip')
  },
  importFromZip: async (file: File): Promise<StoryMeta> => {
    const formData = new FormData()
    formData.append('file', file)
    const res = await fetch(`${API_BASE}/stories/import`, {
      method: 'POST',
      body: formData,
    })
    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: res.statusText }))
      throw new Error(err.error ?? `Import failed: ${res.status}`)
    }
    return res.json()
  },
}
