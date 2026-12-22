/**
 * "Learn my voice": paste a sample of your writing, get a fingerprint of its
 * habits, and save it as a guideline fragment the writer follows.
 */
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { analyzeVoice, voiceGuideline, type VoiceFingerprint } from '@/lib/voice-fingerprint'
import { Button } from '@/components/ui/button'
import { Fingerprint } from 'lucide-react'

export function VoiceFingerprintPanel({ storyId }: { storyId: string }) {
  const queryClient = useQueryClient()
  const [sample, setSample] = useState('')
  const [fingerprint, setFingerprint] = useState<VoiceFingerprint | null>(null)
  const [savedName, setSavedName] = useState<string | null>(null)

  const { data: proseFragments = [] } = useQuery({
    queryKey: ['fragments', storyId, 'prose'],
    queryFn: () => api.fragments.list(storyId, 'prose'),
  })

  const saveMutation = useMutation({
    mutationFn: async (content: string) => {
      const fragment = await api.fragments.create(storyId, {
        type: 'guideline',
        name: 'Voice fingerprint',
        description: 'Style habits derived from a sample of the author\'s prose',
        content,
        tags: ['voice', 'style'],
      })
      // Sticky so the writer always sees it, like a permanent style note.
      await api.fragments.toggleSticky(storyId, fragment.id, true)
      return fragment
    },
    onSuccess: (fragment) => {
      setSavedName(fragment.name)
      queryClient.invalidateQueries({ queryKey: ['fragments', storyId] })
    },
  })

  const guideline = fingerprint ? voiceGuideline(fingerprint) : ''

  return (
    <div className="px-3 py-2.5">
      <label className="text-[0.75rem] font-medium text-foreground/80 mb-0.5 block">
        Learn your voice
      </label>
      <p className="text-[0.625rem] text-muted-foreground mb-2 leading-snug">
        Paste a sample of your writing, or pick a passage from this story. It becomes a sticky guideline fragment describing your rhythm, POV, tense, and habits.
      </p>
      {proseFragments.length > 0 && (
        <select
          value=""
          onChange={(e) => {
            const fragment = proseFragments.find((f) => f.id === e.target.value)
            if (!fragment) return
            setSample(fragment.content)
            setFingerprint(null)
            setSavedName(null)
          }}
          className="mb-2 h-[28px] w-full rounded-md border border-border/40 bg-background px-2 text-[0.6875rem] text-muted-foreground focus:outline-none"
          aria-label="Use a passage from this story"
        >
          <option value="">Use a passage from this story…</option>
          {proseFragments.map((fragment) => (
            <option key={fragment.id} value={fragment.id}>
              {fragment.name || fragment.id}
            </option>
          ))}
        </select>
      )}
      <textarea
        value={sample}
        onChange={(e) => { setSample(e.target.value); setFingerprint(null); setSavedName(null) }}
        placeholder="Paste a paragraph or two of your own prose…"
        rows={4}
        className="w-full resize-y rounded-md border border-border/40 bg-background px-2 py-1.5 font-prose text-[0.75rem] leading-relaxed focus:border-foreground/20 focus:outline-none placeholder:text-muted-foreground/50"
      />
      <div className="mt-2 flex items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-7 gap-1.5 text-xs"
          disabled={sample.trim().split(/\s+/).length < 20}
          onClick={() => { setFingerprint(analyzeVoice(sample)); setSavedName(null) }}
        >
          <Fingerprint className="size-3" />
          Analyze
        </Button>
        {fingerprint && (
          <Button
            type="button"
            size="sm"
            className="h-7 text-xs"
            disabled={saveMutation.isPending}
            onClick={() => saveMutation.mutate(guideline)}
          >
            {saveMutation.isPending ? 'Saving…' : 'Save as guideline'}
          </Button>
        )}
        {savedName && (
          <span className="text-[0.625rem] text-muted-foreground">Saved “{savedName}”.</span>
        )}
      </div>
      {fingerprint && (
        <pre className="mt-2 whitespace-pre-wrap rounded-md bg-muted/40 px-2.5 py-2 font-prose text-[0.6875rem] leading-relaxed text-foreground/75">
          {guideline}
        </pre>
      )}
      {saveMutation.isError && (
        <p className="mt-1 text-[0.625rem] text-destructive">
          {saveMutation.error instanceof Error ? saveMutation.error.message : 'Could not save the guideline.'}
        </p>
      )}
    </div>
  )
}
