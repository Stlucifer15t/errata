/**
 * Prose Check panel: the writing equivalent of a spellchecker.
 *
 * Runs the rule-based linter over the story's prose chain and groups the
 * findings by rule, with a pacing strip from the per-passage stats. Clicking a
 * finding opens its passage.
 */
import { useQuery } from '@tanstack/react-query'
import { api, type Fragment } from '@/lib/api'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Spinner, EmptyState } from '@/components/ui/async-view'
import { MetaLabel } from '@/components/ui/prose-text'
import { RefreshCw, AlertTriangle, Gauge } from 'lucide-react'

const RULE_ORDER = [
  'avoid',
  'ai-ism',
  'filter-words',
  'adverbs',
  'repeated-openings',
  'long-sentence',
  'dialogue-attribution',
  'pov',
  'tense',
]

function wordBar(words: number, max: number): string {
  const ratio = max > 0 ? words / max : 0
  if (ratio > 0.75) return 'bg-primary/70'
  if (ratio > 0.4) return 'bg-primary/45'
  return 'bg-primary/25'
}

export function ProseCheckPanel({
  storyId,
  onSelect,
}: {
  storyId: string
  onSelect: (fragment: Fragment) => void
}) {
  const { data, isLoading, isFetching, refetch } = useQuery({
    queryKey: ['prose-lint', storyId],
    queryFn: () => api.proseCheck.lint(storyId),
    staleTime: 30_000,
  })

  if (isLoading || !data) {
    return <div className="p-4"><Spinner /></div>
  }

  const { issues, stats } = data
  const grouped = new Map<string, typeof issues>()
  for (const issue of issues) {
    const list = grouped.get(issue.rule) ?? []
    list.push(issue)
    grouped.set(issue.rule, list)
  }
  const rules = [...grouped.keys()].sort((a, b) => {
    const ia = RULE_ORDER.indexOf(a)
    const ib = RULE_ORDER.indexOf(b)
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib)
  })
  const maxWords = Math.max(1, ...stats.byPassage.map((p) => p.words))

  const openPassage = async (passageId: string) => {
    const fragments = await api.fragments.list(storyId, 'prose')
    const fragment = fragments.find((f) => f.id === passageId)
    if (fragment) onSelect(fragment)
  }

  return (
    <ScrollArea className="h-full">
      <div className="space-y-4 p-4">
        <div className="flex items-center justify-between">
          <MetaLabel asChild>
            <p>
              {issues.length} {issues.length === 1 ? 'finding' : 'findings'} · {stats.words} words
            </p>
          </MetaLabel>
          <button
            type="button"
            onClick={() => refetch()}
            disabled={isFetching}
            className="inline-flex items-center gap-1.5 rounded-md border border-border/40 px-2 py-1 text-[0.6875rem] text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50"
          >
            <RefreshCw className={`size-3 ${isFetching ? 'animate-spin' : ''}`} />
            Re-check
          </button>
        </div>

        {/* Pacing strip: words per passage */}
        {stats.byPassage.length > 0 && (
          <div className="rounded-lg border border-border/30 p-3">
            <p className="mb-2 flex items-center gap-1.5 text-[0.625rem] uppercase tracking-wider text-muted-foreground">
              <Gauge className="size-3" />
              Pacing · avg {stats.avgSentenceWords} words/sentence
            </p>
            <div className="flex items-end gap-[3px]">
              {stats.byPassage.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  title={`${p.name}: ${p.words} words, ${p.avgSentenceWords} per sentence`}
                  onClick={() => void openPassage(p.id)}
                  className={`min-w-[4px] flex-1 rounded-sm transition-opacity hover:opacity-70 ${wordBar(p.words, maxWords)}`}
                  style={{ height: `${Math.max(6, Math.round((p.words / maxWords) * 48))}px` }}
                />
              ))}
            </div>
            <p className="mt-1.5 text-[0.5625rem] text-muted-foreground">Tall = long passage. Tap a bar to open it.</p>
          </div>
        )}

        {issues.length === 0 ? (
          <EmptyState
            title="Nothing to flag"
            hint="No AI stock phrases, banned words, adverb pile-ups, or other issues found."
          />
        ) : (
          rules.map((rule) => {
            const list = grouped.get(rule) ?? []
            return (
              <div key={rule}>
                <div className="mb-1.5 flex items-center gap-2">
                  <span className="text-[0.625rem] uppercase tracking-wider text-muted-foreground">
                    {list[0].label}
                  </span>
                  <span className="rounded-full bg-muted px-1.5 text-[0.5625rem] tabular-nums text-muted-foreground">
                    {list.length}
                  </span>
                  <div className="h-px flex-1 bg-border/20" />
                </div>
                <div className="space-y-1">
                  {list.map((issue, i) => (
                    <button
                      key={`${rule}-${i}`}
                      type="button"
                      onClick={() => void openPassage(issue.passageId)}
                      className="w-full rounded-md px-2.5 py-1.5 text-left transition-colors hover:bg-accent/40"
                    >
                      <p className="flex items-center gap-1.5 text-[0.75rem] text-foreground/80">
                        <AlertTriangle className="size-3 shrink-0 text-amber-500/70" />
                        <span className="min-w-0 flex-1">{issue.message}</span>
                      </p>
                      {issue.excerpt && (
                        <p className="mt-0.5 line-clamp-2 pl-4.5 font-prose text-[0.6875rem] italic text-muted-foreground">
                          {issue.excerpt}
                        </p>
                      )}
                      <p className="mt-0.5 pl-4.5 text-[0.5625rem] text-muted-foreground/60">
                        {issue.passageName}
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            )
          })
        )}
      </div>
    </ScrollArea>
  )
}
