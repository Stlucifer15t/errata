import { describe, expect, it } from 'vitest'
import { expandMacros } from '../../src/server/llm/macros'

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
