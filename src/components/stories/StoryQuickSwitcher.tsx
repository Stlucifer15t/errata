/**
 * Quick story switcher: a searchable list of stories, reachable from inside a
 * story so you can jump to another one (or start a new one) without going back
 * to the library.
 */
import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { api } from '@/lib/api'
import { getStoryDisplayName } from '@/lib/story-display'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Plus } from 'lucide-react'

export function StoryQuickSwitcher({
  open,
  onOpenChange,
  onNewStory,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onNewStory?: () => void
}) {
  const navigate = useNavigate()
  const [search, setSearch] = useState('')

  useEffect(() => {
    if (!open) setSearch('')
  }, [open])

  const { data: stories = [] } = useQuery({
    queryKey: ['stories'],
    queryFn: api.stories.list,
    enabled: open,
    staleTime: 10_000,
  })

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase()
    const sorted = [...stories].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
    if (!term) return sorted
    return sorted.filter((s) =>
      getStoryDisplayName(s.name).toLowerCase().includes(term) ||
      s.description.toLowerCase().includes(term),
    )
  }, [stories, search])

  const openStory = (storyId: string) => {
    onOpenChange(false)
    navigate({ to: '/story/$storyId', params: { storyId } })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md max-h-[80vh] flex flex-col overflow-hidden">
        <DialogHeader>
          <DialogTitle className="font-display text-xl">Switch story</DialogTitle>
        </DialogHeader>

        <Input
          autoFocus
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search stories..."
          className="h-9 text-sm"
          onKeyDown={(e) => {
            if (e.key === 'Enter' && filtered[0]) openStory(filtered[0].id)
          }}
        />

        <div className="min-h-0 flex-1 overflow-y-auto -mx-1 px-1 space-y-1">
          {filtered.map((story) => {
            const displayName = getStoryDisplayName(story.name)
            return (
              <button
                key={story.id}
                type="button"
                onClick={() => openStory(story.id)}
                className="w-full rounded-lg px-3 py-2 text-left transition-colors hover:bg-accent/50"
              >
                <p className="truncate text-[0.8125rem] font-medium text-foreground/85">{displayName}</p>
                {story.description && (
                  <p className="mt-0.5 line-clamp-1 text-[0.6875rem] text-muted-foreground">{story.description}</p>
                )}
              </button>
            )
          })}
          {filtered.length === 0 && (
            <p className="px-3 py-6 text-center text-[0.75rem] text-muted-foreground italic">
              {stories.length === 0 ? 'No stories yet.' : 'No story matches that search.'}
            </p>
          )}
        </div>

        {onNewStory && (
          <Button
            type="button"
            variant="outline"
            className="w-full justify-start gap-2"
            onClick={() => {
              onOpenChange(false)
              onNewStory()
            }}
          >
            <Plus className="size-3.5" />
            New story
          </Button>
        )}
      </DialogContent>
    </Dialog>
  )
}
