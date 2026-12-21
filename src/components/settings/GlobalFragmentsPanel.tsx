import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, type Fragment } from '@/lib/api'
import { Globe, Trash2, Check, ChevronDown, ChevronRight } from 'lucide-react'
import { SettingsCard } from '@/components/settings/primitives'

const TYPE_LABEL: Record<string, string> = {
  character: 'Character',
  guideline: 'Guideline',
  knowledge: 'Knowledge',
}

/**
 * Lists the global fragment pool (fragments shared across every story) with
 * inline editing and a remove action. The pool lives outside any story, so
 * this is the only place to edit or clean up fragments whose source story
 * was deleted.
 */
export function GlobalFragmentsPanel() {
  const queryClient = useQueryClient()
  const [editingKey, setEditingKey] = useState<string | null>(null)

  const { data, isLoading } = useQuery({
    queryKey: ['global-fragments'],
    queryFn: () => api.fragments.listGlobal(),
  })

  const removeMutation = useMutation({
    mutationFn: (fragment: Fragment) => api.fragments.removeGlobal(fragment.type, fragment.id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['global-fragments'] })
    },
  })

  const fragments = data?.fragments ?? []

  if (isLoading) {
    return <p className="text-[0.6875rem] text-muted-foreground">Loading global fragments…</p>
  }

  if (fragments.length === 0) {
    return (
      <p className="text-[0.6875rem] text-muted-foreground leading-snug">
        No global fragments yet. Use the globe button on a character, guideline, or knowledge fragment to share it with every story.
      </p>
    )
  }

  return (
    <SettingsCard>
      {fragments.map((fragment) => {
        const key = `${fragment.type}:${fragment.id}`
        const editing = editingKey === key
        return (
          <div key={key} className="px-3 py-2.5">
            <div className="flex items-start gap-2">
              <Globe className="mt-0.5 size-3 shrink-0 text-primary" />
              <button
                type="button"
                onClick={() => setEditingKey(editing ? null : key)}
                className="min-w-0 flex-1 text-left"
                aria-expanded={editing}
              >
                <p className="flex items-center gap-1.5 truncate text-[0.75rem] font-medium text-foreground/85">
                  {fragment.name}
                  {editing ? <ChevronDown className="size-3 shrink-0" /> : <ChevronRight className="size-3 shrink-0 opacity-50" />}
                </p>
                <p className="line-clamp-2 text-[0.625rem] leading-snug text-muted-foreground">
                  {TYPE_LABEL[fragment.type] ?? fragment.type}
                  {fragment.description ? ` · ${fragment.description}` : ''}
                </p>
              </button>
              <button
                type="button"
                onClick={() => removeMutation.mutate(fragment)}
                disabled={removeMutation.isPending}
                aria-label={`Remove ${fragment.name} from global fragments`}
                title="Remove from global pool"
                className="shrink-0 rounded-md p-1 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive disabled:opacity-40"
              >
                <Trash2 className="size-3.5" />
              </button>
            </div>
            {editing && <GlobalFragmentEditor fragment={fragment} onDone={() => setEditingKey(null)} />}
          </div>
        )
      })}
    </SettingsCard>
  )
}

function GlobalFragmentEditor({ fragment, onDone }: { fragment: Fragment; onDone: () => void }) {
  const queryClient = useQueryClient()
  const [name, setName] = useState(fragment.name)
  const [description, setDescription] = useState(fragment.description)
  const [content, setContent] = useState(fragment.content)

  const saveMutation = useMutation({
    mutationFn: () => api.fragments.updateGlobal(fragment.type, fragment.id, { name, description, content }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['global-fragments'] })
      onDone()
    },
  })

  const dirty = name !== fragment.name || description !== fragment.description || content !== fragment.content

  return (
    <div className="mt-2.5 space-y-2 border-t border-border/20 pt-2.5">
      <input
        type="text"
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="Name"
        className="h-[28px] w-full rounded-md border border-border/40 bg-background px-2 text-[0.75rem] focus:border-foreground/20 focus:outline-none"
      />
      <input
        type="text"
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        placeholder="Description"
        className="h-[28px] w-full rounded-md border border-border/40 bg-background px-2 text-[0.75rem] focus:border-foreground/20 focus:outline-none"
      />
      <textarea
        value={content}
        onChange={(e) => setContent(e.target.value)}
        placeholder="Content"
        rows={6}
        className="w-full resize-y rounded-md border border-border/40 bg-background px-2 py-1.5 font-prose text-[0.75rem] leading-relaxed focus:border-foreground/20 focus:outline-none"
      />
      <div className="flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={onDone}
          className="rounded-md px-2 py-1 text-[0.6875rem] text-muted-foreground hover:text-foreground"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={() => saveMutation.mutate()}
          disabled={!dirty || saveMutation.isPending}
          className="inline-flex items-center gap-1 rounded-md bg-primary/10 px-2 py-1 text-[0.6875rem] font-medium text-primary hover:bg-primary/20 disabled:opacity-40"
        >
          <Check className="size-3" />
          {saveMutation.isPending ? 'Saving…' : 'Save'}
        </button>
      </div>
      {saveMutation.isError && (
        <p className="text-[0.625rem] text-destructive">
          {saveMutation.error instanceof Error ? saveMutation.error.message : 'Could not save.'}
        </p>
      )}
    </div>
  )
}
