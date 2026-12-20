/**
 * Create-a-story dialog, shared by the library page and the story sidebar.
 *
 * Owns its draft state (title, description, cover, optional fragment import)
 * and navigates to the new story on success.
 */
import { useCallback, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { api } from '@/lib/api'
import {
  parseErrataExport,
  readFileAsText,
  importFragmentEntry,
  type ErrataExportData,
  type FragmentExportEntry,
  type FragmentClipboardData,
  type FragmentBundleData,
} from '@/lib/fragment-clipboard'
import { SingleFragmentPreview, BundlePreview } from '@/components/fragments/FragmentImportDialog'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import {
  ChevronRight,
  FileJson,
  Clipboard,
  Upload,
  AlertCircle,
  ImagePlus,
  X,
} from 'lucide-react'

export function CreateStoryDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()

  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [coverImage, setCoverImage] = useState<string | null>(null)
  const [showOptions, setShowOptions] = useState(false)
  const [autoApplyLibrarian, setAutoApplyLibrarian] = useState(false)
  const [parsed, setParsed] = useState<ErrataExportData | null>(null)
  const [parseError, setParseError] = useState<string | null>(null)
  const [selectedIndices, setSelectedIndices] = useState<Set<number>>(new Set())
  const [dragOver, setDragOver] = useState(false)

  const isSingleFragment = (data: ErrataExportData) => data._errata === 'fragment'
  const isBundle = (data: ErrataExportData) => data._errata === 'fragment-bundle'

  const resetDialog = () => {
    setName('')
    setDescription('')
    setCoverImage(null)
    setShowOptions(false)
    setAutoApplyLibrarian(false)
    setParsed(null)
    setParseError(null)
    setSelectedIndices(new Set())
    setDragOver(false)
  }

  const handleOpenChange = (v: boolean) => {
    onOpenChange(v)
    if (!v) resetDialog()
  }

  const handleCoverImageSelect = useCallback((file: File) => {
    const reader = new FileReader()
    reader.onload = () => {
      setCoverImage(reader.result as string)
    }
    reader.readAsDataURL(file)
  }, [])

  const handleImportTextChange = useCallback((text: string) => {
    if (!text.trim()) {
      setParsed(null)
      setParseError(null)
      return
    }
    const result = parseErrataExport(text)
    if (result) {
      setParsed(result)
      setParseError(null)
      if (result._errata === 'fragment-bundle') {
        setSelectedIndices(new Set(result.fragments.map((_, i) => i)))
      }
    } else {
      setParsed(null)
      setParseError('Not a valid Errata export. Expected JSON with _errata: "fragment" or "fragment-bundle".')
    }
  }, [])

  const handleImportFileDrop = useCallback(async (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setDragOver(false)
    const file = e.dataTransfer.files[0]
    if (!file) return
    try {
      const text = await readFileAsText(file)
      handleImportTextChange(text)
    } catch {
      setParseError('Could not read file.')
    }
  }, [handleImportTextChange])

  const handleImportFileInput = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    try {
      const text = await readFileAsText(file)
      handleImportTextChange(text)
    } catch {
      setParseError('Could not read file.')
    }
    e.target.value = ''
  }, [handleImportTextChange])

  const handleImportPaste = useCallback(async () => {
    try {
      const text = await navigator.clipboard.readText()
      handleImportTextChange(text)
    } catch {
      setParseError('Could not read clipboard. Try pasting manually with Ctrl+V.')
    }
  }, [handleImportTextChange])

  const toggleBundleItem = useCallback((index: number) => {
    setSelectedIndices((prev) => {
      const next = new Set(prev)
      if (next.has(index)) next.delete(index)
      else next.add(index)
      return next
    })
  }, [])

  const createMutation = useMutation({
    mutationFn: async ({ name, description }: { name: string; description: string }) => {
      // 1. Create the story
      const newStory = await api.stories.create({ name, description, coverImage })

      // 2. Update settings if auto-apply is toggled
      if (autoApplyLibrarian) {
        await api.settings.update(newStory.id, { autoApplyLibrarianSuggestions: true })
      }

      // 3. Import fragments if any are selected
      if (parsed) {
        const entries: FragmentExportEntry[] = parsed._errata === 'fragment'
          ? [{ ...(parsed as FragmentClipboardData).fragment, attachments: (parsed as FragmentClipboardData).attachments }]
          : (parsed as FragmentBundleData).fragments.filter((_, i) => selectedIndices.has(i))

        for (const entry of entries) {
          await importFragmentEntry(newStory.id, entry)
        }
      }

      return newStory
    },
    onSuccess: (newStory) => {
      queryClient.invalidateQueries({ queryKey: ['stories'] })
      handleOpenChange(false)
      navigate({ to: '/story/$storyId', params: { storyId: newStory.id } })
    },
  })

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] flex flex-col overflow-hidden">
        <DialogHeader>
          <DialogTitle className="font-display text-xl">Create a new story</DialogTitle>
        </DialogHeader>
        <form
          data-component-id="story-create-form"
          onSubmit={(e) => {
            e.preventDefault()
            createMutation.mutate({ name, description })
          }}
          className="space-y-4 mt-2 overflow-y-auto min-h-0 flex-1"
        >
          <div>
            <label className="text-xs font-medium text-muted-foreground mb-1.5 block uppercase tracking-wider">Title</label>
            <Input
              data-component-id="story-create-title-input"
              placeholder="Untitled Story"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="font-display text-lg"
              required
            />
          </div>
          <div>
            <label className="text-xs font-medium text-muted-foreground mb-1.5 block uppercase tracking-wider">Description</label>
            <Textarea
              data-component-id="story-create-description-input"
              placeholder="A brief description of your story..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="resize-none min-h-[80px]"
              required
            />
          </div>

          {/* Cover Image Upload */}
          <div>
            <label className="text-xs font-medium text-muted-foreground mb-1.5 block uppercase tracking-wider">Cover Image</label>
            {coverImage ? (
              <div className="relative group/cover rounded-lg overflow-hidden" style={{ aspectRatio: '3/4', maxWidth: 180 }}>
                <img src={coverImage} alt="Cover preview" className="w-full h-full object-cover" />
                <button
                  type="button"
                  onClick={() => setCoverImage(null)}
                  className="absolute top-1.5 right-1.5 size-6 rounded-full bg-black/60 text-white flex items-center justify-center opacity-0 group-hover/cover:opacity-100 transition-opacity hover:bg-black/80"
                >
                  <X className="size-3.5" />
                </button>
              </div>
            ) : (
              <label className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border/60 hover:border-border cursor-pointer transition-colors py-6 px-4">
                <ImagePlus className="size-5 text-muted-foreground/60" />
                <span className="text-xs text-muted-foreground">Click to upload a cover image</span>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0]
                    if (file) handleCoverImageSelect(file)
                    e.target.value = ''
                  }}
                />
              </label>
            )}
          </div>

          {/* Collapsible Options */}
          <div>
            <button
              type="button"
              onClick={() => setShowOptions(!showOptions)}
              className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-muted-foreground transition-colors"
            >
              <ChevronRight className={`size-3 transition-transform ${showOptions ? 'rotate-90' : ''}`} />
              Options
            </button>

            {showOptions && (
              <div className="mt-3 space-y-4 pl-0.5">
                {/* Import Fragments */}
                <div className="space-y-2">
                  <label className="text-xs font-medium text-muted-foreground flex items-center gap-1.5 uppercase tracking-wider">
                    <FileJson className="size-3" />
                    Import Fragments
                  </label>

                  {!parsed && (
                    <>
                      <div className="flex gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-7 text-xs gap-1.5"
                          onClick={handleImportPaste}
                        >
                          <Clipboard className="size-3" />
                          Paste from clipboard
                        </Button>
                        <label className="inline-flex items-center gap-1.5 h-7 px-3 rounded-md border border-border/40 text-xs cursor-pointer transition-colors hover:bg-accent/50">
                          <Upload className="size-3" />
                          Load file
                          <input
                            type="file"
                            accept=".json,application/json"
                            className="hidden"
                            onChange={handleImportFileInput}
                          />
                        </label>
                      </div>

                      <div
                        className="relative"
                        onDragOver={(e) => { e.preventDefault(); setDragOver(true) }}
                        onDragLeave={() => setDragOver(false)}
                        onDrop={handleImportFileDrop}
                      >
                        <Textarea
                          value=""
                          onChange={(e) => handleImportTextChange(e.target.value)}
                          placeholder='Paste JSON or drop a .json file here...'
                          className={`min-h-[80px] resize-none font-mono text-xs bg-transparent transition-colors ${
                            dragOver ? 'border-primary/50 bg-primary/5' : ''
                          }`}
                        />
                        {dragOver && (
                          <div className="absolute inset-0 flex items-center justify-center rounded-md border-2 border-dashed border-primary/40 bg-primary/5 pointer-events-none">
                            <div className="text-center">
                              <Upload className="size-5 text-primary/50 mx-auto mb-1" />
                              <p className="text-xs text-primary/60">Drop file here</p>
                            </div>
                          </div>
                        )}
                      </div>
                    </>
                  )}

                  {parseError && (
                    <div className="flex items-start gap-2 text-xs text-destructive/80 bg-destructive/5 rounded-md px-3 py-2">
                      <AlertCircle className="size-3.5 mt-0.5 shrink-0" />
                      <span>{parseError}</span>
                    </div>
                  )}

                  {parsed && isSingleFragment(parsed) && (
                    <SingleFragmentPreview data={parsed as FragmentClipboardData} onClear={() => { setParsed(null); setParseError(null) }} />
                  )}

                  {parsed && isBundle(parsed) && (
                    <BundlePreview
                      data={parsed as FragmentBundleData}
                      selectedIndices={selectedIndices}
                      onToggle={toggleBundleItem}
                      onSelectAll={() => setSelectedIndices(new Set((parsed as FragmentBundleData).fragments.map((_, i) => i)))}
                      onDeselectAll={() => setSelectedIndices(new Set())}
                      onClear={() => { setParsed(null); setParseError(null); setSelectedIndices(new Set()) }}
                    />
                  )}
                </div>

                {/* Librarian Settings */}
                <div className="space-y-2">
                  <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Librarian</label>
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-muted-foreground">Auto-apply suggestions</span>
                    <button
                      type="button"
                      onClick={() => setAutoApplyLibrarian(!autoApplyLibrarian)}
                      className={`relative shrink-0 h-[14px] w-[26px] rounded-full transition-colors ${
                        autoApplyLibrarian ? 'bg-foreground' : 'bg-muted-foreground/20'
                      }`}
                      aria-label="Toggle auto-apply librarian suggestions"
                    >
                      <span
                        className={`absolute top-[2px] h-[10px] w-[10px] rounded-full bg-background transition-[left] duration-150 ${
                          autoApplyLibrarian ? 'left-[14px]' : 'left-[2px]'
                        }`}
                      />
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="flex justify-end">
            <Button type="submit" disabled={createMutation.isPending} data-component-id="story-create-submit">
              {createMutation.isPending ? 'Creating story...' : 'Create story'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
