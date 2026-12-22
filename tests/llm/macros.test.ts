import { describe, expect, it } from 'vitest'
import { expandMacros, injectPersonaNote } from '../../src/lib/macros'

describe('expandMacros', () => {
  const vars = { user: 'Alex', userDescription: 'A curious traveler' }

  it('replaces {{user}} and its aliases', () => {
    expect(expandMacros('{{user}} walks in. {{ User }} waves. {{user_name}} sits.', vars))
      .toBe('Alex walks in. Alex waves. Alex sits.')
  })

  it('replaces {{user_description}}', () => {
    expect(expandMacros('About {{user}}: {{user_description}}.', vars))
      .toBe('About Alex: A curious traveler.')
  })

  it('leaves unknown macros untouched', () => {
    expect(expandMacros('{{count}} {{characterName}} {{personaName}}', vars))
      .toBe('{{count}} {{characterName}} {{personaName}}')
  })

  it('returns text without macros unchanged', () => {
    expect(expandMacros('plain text', vars)).toBe('plain text')
  })
})

describe('injectPersonaNote', () => {
  const vars = { user: 'Alex', userDescription: 'A curious traveler' }

  it('appends the persona description to the system message', () => {
    const out = injectPersonaNote(
      [{ role: 'system', content: 'You write prose.' }, { role: 'user', content: 'Go.' }],
      vars,
    )
    expect(out[0].content).toContain('You write prose.')
    expect(out[0].content).toContain('Alex: A curious traveler')
    expect(out[1].content).toBe('Go.')
  })

  it('falls back to the first user message when there is no system message', () => {
    const out = injectPersonaNote([{ role: 'user', content: 'Go.' }], vars)
    expect(out[0].content).toContain('A curious traveler')
  })

  it('does nothing when the persona has no description', () => {
    const messages = [{ role: 'system', content: 'Hi.' }]
    expect(injectPersonaNote(messages, { user: 'Alex', userDescription: '' })).toEqual(messages)
  })
})
