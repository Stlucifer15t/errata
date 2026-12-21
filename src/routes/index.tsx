import { createFileRoute, Link } from '@tanstack/react-router'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useState, useRef, useCallback } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { api, type StoryMeta } from '@/lib/api'
import { readFileAsText } from '@/lib/fragment-clipboard'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Plus, Trash2, Sparkles, BookOpen, Users, Scroll, Globe, Upload, Camera, X, Settings, Sun, Moon, Contrast } from 'lucide-react'
import { OnboardingWizard } from '@/components/onboarding/OnboardingWizard'
import { ErrataLogo } from '@/components/ErrataLogo'
import { ImportDialog } from '@/components/ImportDialog'
import {
  isTavernCardPng,
  extractParsedCard,
  parseCardJson,
} from '@/lib/importers/tavern-card'
import { GeneratedCover } from '@/components/GeneratedCover'
import { useTheme, useFullscreen } from '@/lib/theme'
import { useInteractionSounds } from '@/lib/interaction-sounds'
import { hasNativeFullscreen } from '@/lib/download'
import { UpdateBanner } from '@/components/UpdateNotifier'
import { ProviderList, ProviderPanel } from '@/components/settings/ProviderManager'
import { CreateStoryDialog } from '@/components/stories/CreateStoryDialog'
import { PersonaSection } from '@/components/settings/PersonaPanel'
import { GlobalFragmentsPanel } from '@/components/settings/GlobalFragmentsPanel'
import { AboutSection } from '@/components/settings/AboutPanel'
import { DesktopUpdatesControls } from '@/components/settings/DesktopUpdatesPanel'
import { SectionHeading, SettingRow, SettingsCard, Toggle } from '@/components/settings/primitives'
import { getStoryDisplayName } from '@/lib/story-display'
import { useConfirm } from '@/components/ui/confirm-dialog'

const THEME_OPTIONS = [
  { value: 'light' as const, label: 'Light', Icon: Sun },
  { value: 'dark' as const, label: 'Dark', Icon: Moon },
  { value: 'high-contrast' as const, label: 'High contrast', Icon: Contrast },
]

export const Route = createFileRoute('/')({ component: StoryListPage })

function StoryListPage() {
  const queryClient = useQueryClient()
  const confirm = useConfirm()
  const navigate = useNavigate()
  const { theme, setTheme } = useTheme()
  const [interactionSounds, setInteractionSounds] = useInteractionSounds()
  const [fullscreen, setFullscreen] = useFullscreen()
  const [nativeFullscreen, setNativeFullscreen] = useState(false)
  useEffect(() => { setNativeFullscreen(hasNativeFullscreen()) }, [])
  const [open, setOpen] = useState(false)
  const [showImportDialog, setShowImportDialog] = useState(false)
  const [showSettings, setShowSettings] = useState(false)
  const [showProviders, setShowProviders] = useState(false)
  const [fileDragOver, setFileDragOver] = useState(false)
  const dragCounter = useRef(0)

  const { data: stories, isLoading } = useQuery({
    queryKey: ['stories'],
    queryFn: api.stories.list,
  })

  const sortedStories = useMemo(() => {
    if (!stories) return []

    const withAccess = stories.map((story) => {
      const raw = typeof window !== 'undefined'
        ? localStorage.getItem(`errata:last-accessed:${story.id}`)
        : null
      const lastAccessed = raw ? Date.parse(raw) : Number.NaN
      return {
        story,
        lastAccessed: Number.isFinite(lastAccessed) ? lastAccessed : null,
      }
    })

    return withAccess
      .sort((a, b) => {
        if (a.lastAccessed !== null && b.lastAccessed !== null) {
          return b.lastAccessed - a.lastAccessed
        }
        if (a.lastAccessed !== null) return -1
        if (b.lastAccessed !== null) return 1
        return Date.parse(b.story.updatedAt) - Date.parse(a.story.updatedAt)
      })
      .map((entry) => entry.story)
  }, [stories])

  const deleteMutation = useMutation({
    mutationFn: api.stories.delete,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['stories'] })
    },
  })

  // Onboarding: show wizard when no providers are configured
  const { data: globalConfig, isLoading: configLoading } = useQuery({
    queryKey: ['global-config'],
    queryFn: api.config.getProviders,
  })
  const [manualWizard, setManualWizard] = useState(false)
  const showOnboarding = manualWizard || (!configLoading && globalConfig && globalConfig.providers.length === 0)

  // Global drag-and-drop for story archives (ZIP) and character card files (JSON + PNG)
  useEffect(() => {
    const hasFiles = (e: DragEvent) => {
      if (!e.dataTransfer) return false
      for (let i = 0; i < e.dataTransfer.types.length; i++) {
        if (e.dataTransfer.types[i] === 'Files') return true
      }
      return false
    }

    const handleDragEnter = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      dragCounter.current++
      if (dragCounter.current === 1) setFileDragOver(true)
    }

    const handleDragLeave = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      dragCounter.current--
      if (dragCounter.current === 0) setFileDragOver(false)
    }

    const handleDragOver = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
    }

    const handleDrop = async (e: DragEvent) => {
      e.preventDefault()
      dragCounter.current = 0
      setFileDragOver(false)

      const files = e.dataTransfer?.files
      if (!files || files.length === 0) return

      // Try PNG character cards first
      for (let i = 0; i < files.length; i++) {
        const file = files[i]
        if (file.type === 'image/png' || file.name.toLowerCase().endsWith('.png')) {
          try {
            const buffer = await file.arrayBuffer()
            if (isTavernCardPng(buffer)) {
              const parsed = extractParsedCard(buffer)
              if (parsed) {
                // Store image data URL for the dialog
                const bytes = new Uint8Array(buffer)
                let binary = ''
                for (let j = 0; j < bytes.length; j++) {
                  binary += String.fromCharCode(bytes[j])
                }
                const imageDataUrl = `data:image/png;base64,${btoa(binary)}`

                // Create story and navigate. The card art doubles as the story
                // cover, so an imported PNG does not leave a blank book.
                const newStory = await api.stories.create({
                  name: parsed.card.name,
                  description: parsed.card.description.slice(0, 250) || 'Imported from character card',
                  coverImage: imageDataUrl,
                })
                sessionStorage.setItem(`errata:pending-card-import:${newStory.id}`, JSON.stringify({
                  type: 'png',
                  imageDataUrl,
                  cardJson: JSON.stringify({
                    data: {
                      name: parsed.card.name,
                      description: parsed.card.description,
                      personality: parsed.card.personality,
                      first_mes: parsed.card.firstMessage,
                      mes_example: parsed.card.messageExamples,
                      scenario: parsed.card.scenario,
                      creator_notes: parsed.card.creatorNotes,
                      system_prompt: parsed.card.systemPrompt,
                      post_history_instructions: parsed.card.postHistoryInstructions,
                      alternate_greetings: parsed.card.alternateGreetings,
                      tags: parsed.card.tags,
                      creator: parsed.card.creator,
                      character_version: parsed.card.characterVersion,
                      character_book: parsed.book ? { name: parsed.book.name, entries: parsed.book.entries.map(e => ({
                        keys: e.keys, secondary_keys: e.secondaryKeys, content: e.content,
                        comment: e.comment, name: e.name, enabled: e.enabled, constant: e.constant,
                        selective: e.selective, insertion_order: e.insertionOrder,
                        position: e.position, priority: e.priority, id: e.id,
                      })) } : undefined,
                    },
                    spec: parsed.card.spec,
                    spec_version: parsed.card.specVersion,
                  }),
                }))
                await queryClient.invalidateQueries({ queryKey: ['stories'] })
                navigate({ to: '/story/$storyId', params: { storyId: newStory.id } })
                return
              }
            }
          } catch {
            // Not a valid tavern card PNG
          }
        }
      }

      // Try JSON character card
      for (let i = 0; i < files.length; i++) {
        const file = files[i]
        if (file.name.toLowerCase().endsWith('.json') || file.type === 'application/json') {
          try {
            const text = await file.text()
            const parsed = parseCardJson(text)
            if (parsed) {
              const newStory = await api.stories.create({
                name: parsed.card.name,
                description: parsed.card.description.slice(0, 250) || 'Imported from character card',
              })
              sessionStorage.setItem(`errata:pending-card-import:${newStory.id}`, JSON.stringify({
                type: 'json',
                cardJson: text,
              }))
              await queryClient.invalidateQueries({ queryKey: ['stories'] })
              navigate({ to: '/story/$storyId', params: { storyId: newStory.id } })
              return
            }
          } catch {
            // Not a valid JSON card
          }
        }
      }

      // Try ZIP story import
      for (let i = 0; i < files.length; i++) {
        const file = files[i]
        if (file.name.toLowerCase().endsWith('.zip') || file.type === 'application/zip' || file.type === 'application/x-zip-compressed') {
          try {
            const newStory = await api.stories.importFromZip(file)
            await queryClient.invalidateQueries({ queryKey: ['stories'] })
            navigate({ to: '/story/$storyId', params: { storyId: newStory.id } })
            return
          } catch {
            // Not a valid story archive
          }
        }
      }
    }

    document.addEventListener('dragenter', handleDragEnter)
    document.addEventListener('dragleave', handleDragLeave)
    document.addEventListener('dragover', handleDragOver)
    document.addEventListener('drop', handleDrop)
    return () => {
      document.removeEventListener('dragenter', handleDragEnter)
      document.removeEventListener('dragleave', handleDragLeave)
      document.removeEventListener('dragover', handleDragOver)
      document.removeEventListener('drop', handleDrop)
    }
  }, [navigate, queryClient])

  if (showOnboarding) {
    return (
      <OnboardingWizard
        onComplete={() => {
          setManualWizard(false)
          queryClient.invalidateQueries({ queryKey: ['global-config'] })
        }}
      />
    )
  }

  return (
    <div className="min-h-screen bg-background p-safe" data-component-id="stories-page">
      <UpdateBanner />
      {/* Header */}
      <header className="border-b border-border/50" data-component-id="stories-header">
        <div className="max-w-6xl mx-auto flex items-center justify-between gap-3 px-4 sm:px-8 py-4 sm:py-6">
          <div>
            <h1><ErrataLogo variant="full" size={28} /></h1>
          </div>
          <div className="flex items-center gap-1">
            <Button
              size="sm"
              variant="ghost"
              className="size-11 gap-1.5 sm:h-8 sm:w-auto sm:px-3"
              onClick={() => setShowSettings(true)}
              aria-label="Open settings"
              data-component-id="story-settings-button"
            >
              <Settings className="size-3.5" />
              <span className="hidden sm:inline">Settings</span>
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="size-11 gap-1.5 sm:h-8 sm:w-auto sm:px-3"
              onClick={() => setShowImportDialog(true)}
              aria-label="Import a story or character card"
              data-component-id="story-import-button"
            >
              <Upload className="size-3.5" />
              <span className="hidden sm:inline">Import</span>
            </Button>
          <Button size="sm" className="h-11 gap-1.5 px-3 sm:h-8" onClick={() => setOpen(true)} data-component-id="story-create-open">
            <Plus className="size-3.5" />
            New story
          </Button>
          </div>
        </div>
      </header>

      {/* Content */}
      <main className="max-w-6xl mx-auto px-4 sm:px-8 py-6 sm:py-10">
        {isLoading && (
          <p className="text-muted-foreground text-sm">Loading stories...</p>
        )}

        {stories && stories.length === 0 && (
          <div className="flex flex-col items-center justify-center py-24 text-center">
            <p className="font-display text-2xl italic text-muted-foreground mb-2">
              Begin something new.
            </p>
            <p className="text-sm text-muted-foreground mb-8 max-w-xs">
              Every great story starts with a blank page. Create your first story to get started.
            </p>
            <Button onClick={() => setOpen(true)} className="gap-1.5">
              <Plus className="size-3.5" />
              Create your first story
            </Button>
          </div>
        )}

        <div
          className="grid grid-cols-2 gap-x-3 gap-y-7 sm:grid-cols-3 sm:gap-x-4 lg:grid-cols-4 xl:grid-cols-5"
          data-component-id="story-list"
        >
          {sortedStories.map((story, i) => (
            <StoryCard
              key={story.id}
              story={story}
              isRecent={i === 0 && sortedStories.length > 1}
              onDelete={async () => {
                if (await confirm({ title: `Delete "${getStoryDisplayName(story.name)}"?`, description: 'This permanently deletes the story and all its fragments.', confirmText: 'Delete', destructive: true })) {
                  deleteMutation.mutate(story.id)
                }
              }}
            />
          ))}
        </div>
      </main>

      {/* Global file drag-drop overlay */}
      {fileDragOver && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-sm pointer-events-none">
          <div className="flex flex-col items-center gap-3 rounded-2xl border-2 border-dashed border-primary/40 bg-primary/5 px-16 py-12">
            <Upload className="size-8 text-primary/50" />
            <p className="text-sm font-medium text-primary/70">Drop to import</p>
            <p className="text-xs text-muted-foreground">Story archive (.zip), character card (.json / .png)</p>
          </div>
        </div>
      )}

      <ImportDialog open={showImportDialog} onOpenChange={setShowImportDialog} />
      <CreateStoryDialog open={open} onOpenChange={setOpen} />

      {/* Global settings reachable from the start page: appearance, providers, about. */}
      <Dialog open={showSettings} onOpenChange={setShowSettings}>
        <DialogContent className="max-w-lg max-h-[85vh] flex flex-col overflow-hidden">
          <DialogHeader>
            <DialogTitle className="font-display text-xl">Settings</DialogTitle>
          </DialogHeader>
          <div className="mt-1 min-h-0 flex-1 space-y-6 overflow-y-auto pr-1">
            <section>
              <SectionHeading label="Appearance" />
              <div className="mt-2 grid grid-cols-3 gap-2">
                {THEME_OPTIONS.map(({ value, label, Icon }) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setTheme(value)}
                    aria-pressed={theme === value}
                    data-cuelume-toggle=""
                    className={`flex flex-col items-center gap-1.5 rounded-lg border px-2 py-3 text-xs transition-colors ${
                      theme === value
                        ? 'border-primary bg-primary/10 text-foreground'
                        : 'border-border/60 text-muted-foreground hover:border-border hover:text-foreground'
                    }`}
                  >
                    <Icon className="size-4" />
                    {label}
                  </button>
                ))}
              </div>
              <SettingsCard className="mt-3">
                <SettingRow label="Interaction sounds" description="Play subtle feedback for controls">
                  <Toggle
                    checked={interactionSounds}
                    onChange={setInteractionSounds}
                    label="Toggle interaction sounds"
                  />
                </SettingRow>
                {nativeFullscreen && (
                  <SettingRow label="Fullscreen" description="Hide the status and navigation bars">
                    <Toggle checked={fullscreen} onChange={setFullscreen} label="Toggle fullscreen" />
                  </SettingRow>
                )}
              </SettingsCard>
            </section>

            <section>
              <SectionHeading label="Persona" />
              <div className="mt-2">
                <PersonaSection globalConfig={globalConfig ?? null} />
              </div>
            </section>

            <section>
              <SectionHeading label="Global fragments" />
              <div className="mt-2">
                <GlobalFragmentsPanel />
              </div>
            </section>

            <section>
              <SectionHeading label="LLM providers" />
              <div className="mt-2">
                <ProviderList onManage={() => { setShowSettings(false); setShowProviders(true) }} />
              </div>
            </section>

            <DesktopUpdatesControls />
            <AboutSection />

            <section>
              <SectionHeading label="Setup" />
              <Button
                type="button"
                variant="outline"
                className="mt-2 w-full justify-start gap-2"
                onClick={() => {
                  setShowSettings(false)
                  setManualWizard(true)
                }}
              >
                <Sparkles className="size-3.5" />
                Run setup wizard
              </Button>
            </section>
          </div>
        </DialogContent>
      </Dialog>

      {showProviders && <ProviderPanel onClose={() => setShowProviders(false)} />}
    </div>
  )
}

// ── Story Card ──────────────────────────────────────────

function StoryCard({ story, onDelete, isRecent }: { story: StoryMeta; onDelete: () => void; isRecent?: boolean }) {
  const queryClient = useQueryClient()
  const coverInputRef = useRef<HTMLInputElement>(null)

  const { data: fragments } = useQuery({
    queryKey: ['fragments', story.id],
    queryFn: () => api.fragments.list(story.id),
    staleTime: 30_000,
  })

  const { data: proseChain } = useQuery({
    queryKey: ['proseChain', story.id],
    queryFn: () => api.proseChain.get(story.id),
    staleTime: 30_000,
  })

  const updateCoverMutation = useMutation({
    mutationFn: (coverImage: string | null) =>
      api.stories.update(story.id, {
        name: story.name,
        description: story.description,
        coverImage,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['stories'] })
    },
  })

  const handleCoverFileChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      updateCoverMutation.mutate(reader.result as string)
    }
    reader.readAsDataURL(file)
    e.target.value = ''
  }, [updateCoverMutation])

  // Compute stats from fragments
  const stats = fragments ? {
    prose: proseChain?.entries.length ?? 0,
    characters: fragments.filter(f => f.type === 'character').length,
    knowledge: fragments.filter(f => f.type === 'knowledge').length,
    guidelines: fragments.filter(f => f.type === 'guideline').length,
  } : null

  const hasStats = stats && (stats.prose + stats.characters + stats.knowledge + stats.guidelines) > 0
  const hasCover = !!story.coverImage
  const displayName = getStoryDisplayName(story.name)

  return (
    <div className="relative group">
      {/* Hidden file input — outside the Link to avoid navigation conflicts */}
      <input
        ref={coverInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleCoverFileChange}
      />

      <Link
        to="/story/$storyId"
        params={{ storyId: story.id }}
        data-cuelume-press=""
        data-cuelume-release=""
        className="block rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4 focus-visible:ring-offset-background"
        onClick={() => {
          localStorage.setItem(`errata:last-accessed:${story.id}`, new Date().toISOString())
        }}
      >
        <div
          className="relative aspect-[3/4] overflow-hidden rounded-lg ring-1 ring-border/60 transition-all duration-200 group-hover:ring-border group-hover:shadow-md"
          data-component-id={`story-${story.id}-card`}
        >
          {hasCover ? (
            <img src={story.coverImage!} alt="" className="absolute inset-0 h-full w-full object-cover" />
          ) : (
            <GeneratedCover token={displayName} className="absolute inset-0" />
          )}
          {isRecent && (
            <span className="absolute bottom-2 left-2 rounded-full bg-background/90 px-2 py-0.5 text-[0.625rem] font-medium text-foreground/75 sm:bottom-auto sm:top-2">
              <span className="sm:hidden">Recent</span>
              <span className="hidden sm:inline">Last opened</span>
            </span>
          )}
        </div>

        {/* Caption below the cover — no overlay, no gradient. */}
        <div className="mt-2.5 px-0.5">
          <h2 className="font-display text-base leading-snug line-clamp-1 transition-colors group-hover:text-primary">
            {displayName}
          </h2>
          {story.description && (
            <p className="mt-0.5 line-clamp-1 text-[0.8125rem] leading-snug text-muted-foreground">
              {story.description}
            </p>
          )}
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.6875rem] text-muted-foreground sm:gap-x-3">
            {hasStats ? (
              <>
                {stats.prose > 0 && (
                  <span className="flex items-center gap-1" title={`${stats.prose} passage${stats.prose !== 1 ? 's' : ''}`}>
                    <BookOpen className="size-3" />
                    {stats.prose}
                  </span>
                )}
                {stats.characters > 0 && (
                  <span className="flex items-center gap-1" title={`${stats.characters} character${stats.characters !== 1 ? 's' : ''}`}>
                    <Users className="size-3" />
                    {stats.characters}
                  </span>
                )}
                {stats.knowledge > 0 && (
                  <span className="flex items-center gap-1" title={`${stats.knowledge} knowledge`}>
                    <Globe className="size-3" />
                    {stats.knowledge}
                  </span>
                )}
                {stats.guidelines > 0 && (
                  <span className="flex items-center gap-1" title={`${stats.guidelines} guideline${stats.guidelines !== 1 ? 's' : ''}`}>
                    <Scroll className="size-3" />
                    {stats.guidelines}
                  </span>
                )}
              </>
            ) : null}
            <span className="ml-auto">
              {new Date(story.updatedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
            </span>
          </div>
        </div>
      </Link>

      {/* Hover action buttons — over the cover, outside the Link to prevent navigation */}
      <div className="absolute right-2 top-2 z-10 flex items-center gap-1 opacity-0 transition-opacity duration-150 group-hover:opacity-100">
        <button
          className="grid size-11 place-items-center rounded-full bg-black/60 text-white/90 transition-colors hover:bg-black/80 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white sm:size-7"
          title="Set cover image"
          aria-label={`Set cover image for ${displayName}`}
          onClick={() => coverInputRef.current?.click()}
        >
          <Camera className="size-4 sm:size-3.5" />
        </button>
        {hasCover && (
          <button
            className="grid size-11 place-items-center rounded-full bg-black/60 text-white/90 transition-colors hover:bg-black/80 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white sm:size-7"
            title="Remove cover"
            aria-label={`Remove cover image from ${displayName}`}
            onClick={() => updateCoverMutation.mutate(null)}
          >
            <X className="size-4 sm:size-3.5" />
          </button>
        )}
        <button
          className="grid size-11 place-items-center rounded-full bg-black/60 text-white/90 transition-colors hover:bg-red-600/85 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white sm:size-7"
          title={`Delete "${displayName}"`}
          aria-label={`Delete ${displayName}`}
          data-component-id={`story-${story.id}-delete-button`}
          onClick={onDelete}
        >
          <Trash2 className="size-4 sm:size-3.5" />
        </button>
      </div>
    </div>
  )
}
