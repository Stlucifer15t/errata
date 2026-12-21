/**
 * Rule-based prose checker over the story's prose chain.
 *
 * Deterministic (no model call): finds AI stock phrases, the author's banned
 * words, filter words, adverb pile-ups, repeated openings, endless sentences,
 * and unattributed dialogue runs. Also returns per-passage stats used for the
 * pacing strip.
 */
import { Elysia } from 'elysia'
import { getStory, listFragments } from '../fragments/storage'
import { getProseChain } from '../fragments/prose-chain'
import { lintProse } from '@/lib/prose-lint'
import type { Fragment } from '../fragments/schema'

export function proseCheckRoutes(dataDir: string) {
  return new Elysia({ detail: { tags: ['Prose'] } })
    .get('/stories/:storyId/prose-lint', async ({ params, set }) => {
      const story = await getStory(dataDir, params.storyId)
      if (!story) {
        set.status = 404
        return { error: 'Story not found' }
      }

      const fragments = await listFragments(dataDir, params.storyId, 'prose')
      const byId = new Map(fragments.map((f) => [f.id, f]))
      const chain = await getProseChain(dataDir, params.storyId)
      const ordered: Fragment[] = chain?.entries.length
        ? chain.entries
            .map((e) => byId.get(e.active))
            .filter((f): f is Fragment => !!f)
        : [...fragments].sort((a, b) => a.order - b.order || a.createdAt.localeCompare(b.createdAt))

      return lintProse(
        ordered.map((f) => ({ id: f.id, name: f.name || 'Untitled passage', content: f.content })),
        { avoid: story.settings.styleAvoid ?? [] },
      )
    }, {
      detail: { summary: 'Check the prose for style issues (AI-isms, adverbs, banned words, …)' },
    })
}
