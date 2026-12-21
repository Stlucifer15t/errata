/**
 * Per-story style rules: words and phrases the writer must avoid. They are
 * injected into the generation prompt and checked by the prose checker.
 */
import { useEffect, useState } from 'react'
import type { StoryMeta } from '@/lib/api'

export function StyleAvoidRules({
  story,
  onUpdate,
  isPending,
}: {
  story: StoryMeta
  onUpdate: (data: { styleAvoid: string[] }) => void
  isPending: boolean
}) {
  const saved = story.settings.styleAvoid ?? []
  const [draft, setDraft] = useState(saved.join(', '))

  useEffect(() => {
    setDraft(saved.join(', '))
    // Re-sync when the story changes under us (another device / tab).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saved.join('\n')])

  const save = () => {
    const list = [...new Set(
      draft.split(/[,\n]/).map((s) => s.trim()).filter(Boolean),
    )]
    if (list.join('\n') !== saved.join('\n')) onUpdate({ styleAvoid: list })
  }

  return (
    <div className="px-3 py-2.5">
      <label className="text-[0.75rem] font-medium text-foreground/80 mb-0.5 block">
        Banned words and phrases
      </label>
      <p className="text-[0.625rem] text-muted-foreground mb-2 leading-snug">
        Comma or newline separated. Added to every generation prompt and flagged by the prose checker.
      </p>
      <textarea
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={save}
        placeholder="delve, tapestry, it's worth noting"
        rows={3}
        disabled={isPending}
        className="w-full resize-y rounded-md border border-border/40 bg-background px-2 py-1.5 font-mono text-[0.75rem] focus:border-foreground/20 focus:outline-none placeholder:text-muted-foreground/50 disabled:opacity-60"
      />
    </div>
  )
}
