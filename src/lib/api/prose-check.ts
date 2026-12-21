import { apiFetch } from './client'
import type { ProseLintResult } from '@/lib/prose-lint'

export const proseCheck = {
  lint: (storyId: string) =>
    apiFetch<ProseLintResult>(`/stories/${storyId}/prose-lint`),
}
