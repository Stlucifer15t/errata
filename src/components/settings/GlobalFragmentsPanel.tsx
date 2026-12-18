import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, type Fragment } from '@/lib/api'
import { Globe, Trash2 } from 'lucide-react'
import { SettingsCard } from '@/components/settings/primitives'

const TYPE_LABEL: Record<string, string> = {
  character: 'Character',
  guideline: 'Guideline',
  knowledge: 'Knowledge',
}

/**
 * Lists the global fragment pool (fragments shared across every story) with a
 * remove action. The pool lives outside any story, so this is the only place
 * to clean up fragments whose source story was deleted.
 */
export function GlobalFragmentsPanel() {
  const queryClient = useQueryClient()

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
      {fragments.map((fragment) => (
        <div key={`${fragment.type}:${fragment.id}`} className="flex items-start gap-2 px-3 py-2.5">
          <Globe className="mt-0.5 size-3 shrink-0 text-primary" />
          <div className="min-w-0 flex-1">
            <p className="text-[0.75rem] font-medium text-foreground/85 truncate">{fragment.name}</p>
            <p className="text-[0.625rem] text-muted-foreground leading-snug line-clamp-2">
              {TYPE_LABEL[fragment.type] ?? fragment.type}
              {fragment.description ? ` · ${fragment.description}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={() => removeMutation.mutate(fragment)}
            disabled={removeMutation.isPending}
            aria-label={`Remove ${fragment.name} from global fragments`}
            title="Remove from global pool"
            className="shrink-0 rounded-md p-1 text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors disabled:opacity-40"
          >
            <Trash2 className="size-3.5" />
          </button>
        </div>
      ))}
    </SettingsCard>
  )
}
