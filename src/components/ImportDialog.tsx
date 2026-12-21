import { useState, useCallback } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import { api, type StoryMeta } from '@/lib/api'
import {
  isTavernCardPng,
  extractParsedCard,
  parseCardJson,
  type ParsedCharacterCard,
} from '@/lib/importers/tavern-card'
import { FileDropDialog } from '@/components/ui/file-drop-dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/async-view'
import {
  Upload,
  Link as LinkIcon,
  FileArchive,
  FileJson,
  Image,
} from 'lucide-react'

interface ImportDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

type ImportStatus =
  | { type: 'idle' }
  | { type: 'processing'; message: string }
  | { type: 'error'; message: string }

export function ImportDialog({ open, onOpenChange }: ImportDialogProps) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [url, setUrl] = useState('')
  const [status, setStatus] = useState<ImportStatus>({ type: 'idle' })

  const reset = useCallback(() => {
    setUrl('')
    setStatus({ type: 'idle' })
  }, [])

  const handleOpenChange = useCallback((v: boolean) => {
    if (!v) reset()
    onOpenChange(v)
  }, [onOpenChange, reset])

  /** Create a story from a parsed card and store its data for the story page. */
  const createStoryFromCard = useCallback(async (
    parsed: ParsedCharacterCard,
    imageDataUrl?: string | null,
  ): Promise<StoryMeta> => {
    const newStory = await api.stories.create({
      name: parsed.card.name,
      description: parsed.card.description.slice(0, 250) || 'Imported from character card',
      coverImage: imageDataUrl ?? null,
    })

    const cardJson = JSON.stringify({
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
        character_book: parsed.book ? {
          name: parsed.book.name,
          entries: parsed.book.entries.map(e => ({
            keys: e.keys, secondary_keys: e.secondaryKeys, content: e.content,
            comment: e.comment, name: e.name, enabled: e.enabled, constant: e.constant,
            selective: e.selective, insertion_order: e.insertionOrder,
            position: e.position, priority: e.priority, id: e.id,
          })),
        } : undefined,
      },
      spec: parsed.card.spec,
      spec_version: parsed.card.specVersion,
    })

    // Per-story key: importing several cards at once must not overwrite the
    // pending import of the earlier stories.
    sessionStorage.setItem(`errata:pending-card-import:${newStory.id}`, JSON.stringify({
      type: imageDataUrl ? 'png' : 'json',
      imageDataUrl: imageDataUrl ?? undefined,
      cardJson,
    }))

    return newStory
  }, [])

  /** Open the last imported story once every selected file has been handled. */
  const finishImport = useCallback(async (stories: StoryMeta[]) => {
    if (stories.length === 0) return
    await queryClient.invalidateQueries({ queryKey: ['stories'] })
    handleOpenChange(false)
    navigate({ to: '/story/$storyId', params: { storyId: stories[stories.length - 1].id } })
  }, [navigate, queryClient, handleOpenChange])

  /** Import one file. Throws an Error with a user-facing message on failure. */
  const processFile = useCallback(async (file: File): Promise<StoryMeta> => {
    const name = file.name.toLowerCase()

    if (name.endsWith('.zip') || file.type === 'application/zip' || file.type === 'application/x-zip-compressed') {
      return api.stories.importFromZip(file)
    }

    if (name.endsWith('.png') || file.type === 'image/png') {
      const buffer = await file.arrayBuffer()
      if (!isTavernCardPng(buffer)) {
        throw new Error('does not contain an embedded character card')
      }
      const parsed = extractParsedCard(buffer)
      if (!parsed) {
        throw new Error('could not parse the character card data')
      }
      const bytes = new Uint8Array(buffer)
      let binary = ''
      for (let j = 0; j < bytes.length; j++) {
        binary += String.fromCharCode(bytes[j])
      }
      const imageDataUrl = `data:image/png;base64,${btoa(binary)}`
      return createStoryFromCard(parsed, imageDataUrl)
    }

    if (name.endsWith('.json') || file.type === 'application/json') {
      const text = await file.text()
      const parsed = parseCardJson(text)
      if (!parsed) {
        throw new Error('is not a recognized character card format (V2/V3)')
      }
      return createStoryFromCard(parsed)
    }

    throw new Error('unsupported file type (accepted: .zip, .json, .png)')
  }, [createStoryFromCard])

  /** Import every selected file; each card or archive becomes its own story. */
  const handleFiles = useCallback(async (files: File[]) => {
    if (files.length === 0) return

    const created: StoryMeta[] = []
    const errors: string[] = []
    for (const [index, file] of files.entries()) {
      setStatus({
        type: 'processing',
        message: files.length > 1
          ? `Importing ${index + 1} of ${files.length}: ${file.name}`
          : `Importing ${file.name}...`,
      })
      try {
        created.push(await processFile(file))
      } catch (err) {
        errors.push(`${file.name}: ${err instanceof Error ? err.message : 'import failed'}`)
      }
    }

    if (errors.length > 0) {
      await queryClient.invalidateQueries({ queryKey: ['stories'] })
      setStatus({
        type: 'error',
        message: [
          created.length > 0 ? `${created.length} imported.` : null,
          ...errors,
        ].filter(Boolean).join('\n'),
      })
      return
    }

    setStatus({ type: 'idle' })
    await finishImport(created)
  }, [processFile, queryClient, finishImport])

  const handleUrlFetch = useCallback(async () => {
    const trimmed = url.trim()
    if (!trimmed) return

    setStatus({ type: 'processing', message: 'Fetching from URL...' })
    try {
      const res = await fetch(trimmed)
      if (!res.ok) {
        setStatus({ type: 'error', message: `Fetch failed: ${res.status} ${res.statusText}` })
        return
      }

      const contentType = res.headers.get('content-type') ?? ''
      const text = await res.text()

      const parsed = parseCardJson(text)
      if (parsed) {
        const story = await createStoryFromCard(parsed)
        setStatus({ type: 'idle' })
        await finishImport([story])
        return
      }

      if (contentType.includes('json') || trimmed.endsWith('.json')) {
        setStatus({ type: 'error', message: 'The fetched JSON is not a recognized character card format (V2/V3).' })
        return
      }

      setStatus({ type: 'error', message: 'Could not recognize the fetched content as a character card.' })
    } catch (err) {
      setStatus({ type: 'error', message: err instanceof Error ? err.message : 'Network error while fetching URL.' })
    }
  }, [url, createStoryFromCard, finishImport])

  const isProcessing = status.type === 'processing'

  return (
    <FileDropDialog
      open={open}
      onOpenChange={handleOpenChange}
      title="Import"
      contentClassName="max-w-md"
      showCloseButton
    >
      <FileDropDialog.Dropzone
        onFiles={handleFiles}
        accept=".zip,.json,.png,image/png,application/json,application/zip"
        multiple
        disabled={isProcessing}
        icon={<Upload className="size-6" aria-hidden="true" />}
        label={
          isProcessing
            ? status.message
            : 'Drag files here, or click to pick'
        }
        hint={
          !isProcessing ? (
            <span className="inline-flex items-center justify-center gap-3">
              <span className="inline-flex items-center gap-1">
                <FileArchive className="size-3" />.zip
              </span>
              <span className="inline-flex items-center gap-1">
                <FileJson className="size-3" />.json
              </span>
              <span className="inline-flex items-center gap-1">
                <Image className="size-3" />.png
              </span>
            </span>
          ) : undefined
        }
      >
        {isProcessing ? (
          <div className="flex flex-col items-center gap-2 py-3">
            <Spinner size="md" />
            <p className="text-xs text-muted-foreground italic">{status.message}</p>
          </div>
        ) : undefined}
      </FileDropDialog.Dropzone>

      {/* URL input */}
      <div className="space-y-1.5">
        <label className="text-[0.6875rem] font-medium text-muted-foreground uppercase tracking-wider">
          Or import from URL
        </label>
        <div className="flex gap-2">
          <div className="relative flex-1">
            <LinkIcon className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
            <Input
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleUrlFetch() } }}
              placeholder="https://..."
              className="pl-8 text-sm h-9"
              disabled={isProcessing}
            />
          </div>
          <Button
            size="sm"
            variant="outline"
            className="h-9 px-3"
            disabled={isProcessing || !url.trim()}
            onClick={handleUrlFetch}
          >
            {isProcessing ? <Spinner size="sm" /> : 'Fetch'}
          </Button>
        </div>
      </div>

      <FileDropDialog.Errors>
        {status.type === 'error' ? <span className="whitespace-pre-line">{status.message}</span> : undefined}
      </FileDropDialog.Errors>

      <p className="text-[0.6875rem] text-muted-foreground leading-relaxed">
        <strong className="text-muted-foreground">.zip</strong> — Errata story export
        {' · '}
        <strong className="text-muted-foreground">.json</strong> — SillyTavern / TavernAI character card (V2/V3)
        {' · '}
        <strong className="text-muted-foreground">.png</strong> — Character card with embedded data
      </p>
    </FileDropDialog>
  )
}
