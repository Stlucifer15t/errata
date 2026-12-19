/**
 * Persona manager: the identities behind the `{{user}}` macro.
 *
 * SillyTavern-style: a row of personas (avatar chips), one active at a time,
 * and an editor for the selected persona (name, description, avatar image).
 * The active persona is what `{{user}}` and `{{user_description}}` expand to
 * in prompts, fragments, and generation input.
 */
import { useEffect, useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { api, type GlobalConfigSafe, type PersonaSafe } from '@/lib/api'
import { Plus, Trash2, ImagePlus, User } from 'lucide-react'
import { SettingsCard } from '@/components/settings/primitives'

const MAX_AVATAR_EDGE = 384
const AVATAR_PNG_LIMIT = 200 * 1024

/** Read an avatar file, downscale to a small data URL suitable for config.json. */
async function readPersonaImage(file: File): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error ?? new Error('Could not read image'))
    reader.readAsDataURL(file)
  })

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image()
    el.onload = () => resolve(el)
    el.onerror = () => reject(new Error('Could not decode image'))
    el.src = dataUrl
  })

  const scale = Math.min(1, MAX_AVATAR_EDGE / Math.max(img.naturalWidth, img.naturalHeight))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale))
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale))
  const ctx = canvas.getContext('2d')
  if (!ctx) return dataUrl
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
  const asPng = canvas.toDataURL('image/png')
  if (asPng.length <= AVATAR_PNG_LIMIT) return asPng
  return canvas.toDataURL('image/jpeg', 0.85)
}

function PersonaAvatar({ persona, className = '' }: { persona: PersonaSafe; className?: string }) {
  const initial = (persona.name.trim() || '?').charAt(0).toUpperCase()
  return (
    <span className={`inline-flex items-center justify-center overflow-hidden rounded-full bg-muted text-foreground/70 ${className}`}>
      {persona.image ? (
        <img src={persona.image} alt="" className="size-full object-cover" />
      ) : (
        <span className="font-display text-sm">{initial}</span>
      )}
    </span>
  )
}

function newPersonaId(): string {
  return `persona-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
}

export function PersonaSection({ globalConfig }: { globalConfig: GlobalConfigSafe | null }) {
  const queryClient = useQueryClient()
  const personas = globalConfig?.persona?.personas ?? []
  const activeId = globalConfig?.persona?.activePersonaId ?? personas[0]?.id ?? null

  const [editingId, setEditingId] = useState<string | null>(activeId)

  // Keep the selection valid when the list changes (delete, server refresh).
  useEffect(() => {
    if (editingId && personas.some((p) => p.id === editingId)) return
    setEditingId(activeId)
  }, [personas, editingId, activeId])

  const saveMutation = useMutation({
    mutationFn: (data: { personas?: PersonaSafe[]; activePersonaId?: string | null }) =>
      api.config.updatePersona(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['global-config'] })
    },
  })

  const selectPersona = (id: string) => {
    setEditingId(id)
    if (id !== activeId) saveMutation.mutate({ activePersonaId: id })
  }

  const addPersona = () => {
    const persona: PersonaSafe = { id: newPersonaId(), name: '', description: '', image: null }
    const next = [...personas, persona]
    setEditingId(persona.id)
    saveMutation.mutate({ personas: next, activePersonaId: persona.id })
  }

  const updatePersona = (id: string, patch: Partial<PersonaSafe>) => {
    saveMutation.mutate({
      personas: personas.map((p) => (p.id === id ? { ...p, ...patch } : p)),
    })
  }

  const deletePersona = (id: string) => {
    const next = personas.filter((p) => p.id !== id)
    const nextActive = activeId === id ? (next[0]?.id ?? null) : activeId
    setEditingId(nextActive)
    saveMutation.mutate({ personas: next, activePersonaId: nextActive })
  }

  const selected = personas.find((p) => p.id === (editingId ?? activeId)) ?? null

  return (
    <div className="space-y-2.5">
      <div>
        <p className="text-[0.625rem] uppercase tracking-[0.14em] text-muted-foreground">Persona</p>
        <p className="text-[0.6875rem] text-muted-foreground mt-0.5 leading-snug">
          Who you are in the story. The active persona replaces <code className="font-mono">{'{{user}}'}</code> and <code className="font-mono">{'{{user_description}}'}</code> in prompts, fragments, and generation input.
        </p>
      </div>

      {/* Persona picker */}
      <div className="flex flex-wrap items-center gap-2">
        {personas.map((persona) => {
          const isActive = persona.id === activeId
          return (
            <button
              key={persona.id}
              type="button"
              onClick={() => selectPersona(persona.id)}
              aria-pressed={isActive}
              title={persona.name || 'Unnamed persona'}
              className={`flex items-center gap-1.5 rounded-full border py-0.5 pl-0.5 pr-2.5 transition-colors ${
                isActive
                  ? 'border-primary/50 bg-primary/10 text-foreground'
                  : 'border-border/40 text-muted-foreground hover:border-border hover:text-foreground/80'
              }`}
            >
              <PersonaAvatar persona={persona} className="size-7 border border-border/30" />
              <span className="max-w-24 truncate text-[0.6875rem]">
                {persona.name.trim() || 'Unnamed'}
              </span>
            </button>
          )
        })}
        <button
          type="button"
          onClick={addPersona}
          aria-label="Add persona"
          title="Add persona"
          className="grid size-8 place-items-center rounded-full border border-dashed border-border/50 text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary"
        >
          <Plus className="size-3.5" />
        </button>
      </div>

      {selected ? (
        <PersonaEditor
          key={selected.id}
          persona={selected}
          isActive={selected.id === activeId}
          saving={saveMutation.isPending}
          onSave={(patch) => updatePersona(selected.id, patch)}
          onDelete={() => deletePersona(selected.id)}
          canDelete={personas.length > 1}
        />
      ) : (
        <SettingsCard>
          <div className="flex flex-col items-center gap-1.5 px-3 py-6 text-center">
            <User className="size-4 text-muted-foreground" />
            <p className="text-[0.6875rem] text-muted-foreground">
              No persona yet. Add one to give <code className="font-mono">{'{{user}}'}</code> a name.
            </p>
          </div>
        </SettingsCard>
      )}
    </div>
  )
}

function PersonaEditor({
  persona,
  isActive,
  saving,
  onSave,
  onDelete,
  canDelete,
}: {
  persona: PersonaSafe
  isActive: boolean
  saving: boolean
  onSave: (patch: Partial<PersonaSafe>) => void
  onDelete: () => void
  canDelete: boolean
}) {
  const [name, setName] = useState(persona.name)
  const [description, setDescription] = useState(persona.description)
  const [imageError, setImageError] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const handleImage = async (file: File | undefined) => {
    if (!file) return
    setImageError(null)
    try {
      onSave({ image: await readPersonaImage(file) })
    } catch (err) {
      setImageError(err instanceof Error ? err.message : 'Could not read image')
    }
  }

  return (
    <SettingsCard>
      <div className="flex items-center gap-3 px-3 py-2.5">
        <PersonaAvatar persona={persona} className="size-12 shrink-0 border border-border/30" />
        <div className="min-w-0 flex-1">
          <p className="text-[0.75rem] font-medium text-foreground/80">Avatar</p>
          <p className="text-[0.625rem] text-muted-foreground leading-snug">
            {isActive ? 'Active persona' : 'Select the chip to make this persona active'}
          </p>
          {imageError && <p className="mt-0.5 text-[0.625rem] text-destructive">{imageError}</p>}
        </div>
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          disabled={saving}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-border/40 px-2 py-1 text-[0.6875rem] text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50"
        >
          <ImagePlus className="size-3" />
          Image
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            void handleImage(file)
          }}
        />
        {persona.image && (
          <button
            type="button"
            onClick={() => onSave({ image: null })}
            disabled={saving}
            className="shrink-0 text-[0.625rem] text-muted-foreground hover:text-destructive disabled:opacity-50"
          >
            Remove
          </button>
        )}
      </div>

      <div className="px-3 py-2.5">
        <label className="mb-1 block text-[0.75rem] font-medium text-foreground/80">Your name</label>
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => { if (name !== persona.name) onSave({ name }) }}
          onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
          placeholder="e.g. Alex"
          disabled={saving}
          className="h-[30px] w-full rounded-md border border-border/40 bg-background px-2 text-[0.75rem] focus:border-foreground/20 focus:outline-none placeholder:text-muted-foreground/50 disabled:opacity-60"
        />
      </div>

      <div className="px-3 py-2.5">
        <label className="mb-1 block text-[0.75rem] font-medium text-foreground/80">
          Description <span className="font-normal text-muted-foreground">(optional)</span>
        </label>
        <textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          onBlur={() => { if (description !== persona.description) onSave({ description }) }}
          placeholder="A short description of your persona"
          rows={3}
          disabled={saving}
          className="w-full resize-y rounded-md border border-border/40 bg-background px-2 py-1.5 text-[0.75rem] focus:border-foreground/20 focus:outline-none placeholder:text-muted-foreground/50 disabled:opacity-60"
        />
      </div>

      {canDelete && (
        <div className="px-3 py-2">
          <button
            type="button"
            onClick={onDelete}
            disabled={saving}
            className="inline-flex items-center gap-1.5 text-[0.6875rem] text-muted-foreground transition-colors hover:text-destructive disabled:opacity-50"
          >
            <Trash2 className="size-3" />
            Delete persona
          </button>
        </div>
      )}
    </SettingsCard>
  )
}
