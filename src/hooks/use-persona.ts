import { useQuery } from '@tanstack/react-query'
import { api, type PersonaSafe } from '@/lib/api'

/**
 * The active global persona (Settings > Persona): the identity behind
 * `{{user}}`. Shared across components through the global-config query cache.
 */
export function useActivePersona(): PersonaSafe | null {
  const { data } = useQuery({
    queryKey: ['global-config'],
    queryFn: api.config.getProviders,
    staleTime: 60_000,
  })
  const personas = data?.persona?.personas ?? []
  return personas.find((p) => p.id === data?.persona?.activePersonaId) ?? personas[0] ?? null
}
