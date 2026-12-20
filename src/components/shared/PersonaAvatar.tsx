import type { PersonaSafe } from '@/lib/api'

/**
 * Round persona avatar: the uploaded image when there is one, otherwise the
 * persona's initial. Used by the persona manager and chat transcripts.
 */
export function PersonaAvatar({ persona, className = '' }: { persona: PersonaSafe; className?: string }) {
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
