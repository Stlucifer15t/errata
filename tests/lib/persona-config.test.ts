import { describe, expect, it } from 'vitest'
import { GlobalConfigSchema, getActivePersona } from '../../src/server/config/schema'

describe('persona config', () => {
  it('migrates the legacy single-persona shape into the list', () => {
    const parsed = GlobalConfigSchema.parse({ persona: { name: 'Alex', description: 'A traveler' } })
    expect(parsed.persona.personas).toHaveLength(1)
    expect(parsed.persona.personas[0].name).toBe('Alex')
    expect(parsed.persona.activePersonaId).toBe('persona-default')
    expect(getActivePersona(parsed.persona)?.description).toBe('A traveler')
  })

  it('keeps the multi-persona shape and resolves the active one', () => {
    const parsed = GlobalConfigSchema.parse({
      persona: {
        personas: [
          { id: 'p1', name: 'A', description: '', image: null },
          { id: 'p2', name: 'B', description: 'second', image: 'data:image/png;base64,AQID' },
        ],
        activePersonaId: 'p2',
      },
    })
    expect(getActivePersona(parsed.persona)?.name).toBe('B')
    expect(getActivePersona(parsed.persona)?.image).toBe('data:image/png;base64,AQID')
  })

  it('falls back to the first persona when the active id is missing', () => {
    const parsed = GlobalConfigSchema.parse({
      persona: {
        personas: [{ id: 'p1', name: 'A', description: '', image: null }],
        activePersonaId: 'gone',
      },
    })
    expect(getActivePersona(parsed.persona)?.name).toBe('A')
  })

  it('defaults to no persona', () => {
    const parsed = GlobalConfigSchema.parse({})
    expect(parsed.persona).toEqual({ personas: [], activePersonaId: null })
    expect(getActivePersona(parsed.persona)).toBeNull()
  })
})
