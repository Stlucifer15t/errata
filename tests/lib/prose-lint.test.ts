import { describe, expect, it } from 'vitest'
import { lintProse } from '@/lib/prose-lint'

const passage = (content: string, id = 'pr-0001') => ({ id, name: 'One', content })

describe('prose lint', () => {
  it('flags AI stock phrases', () => {
    const result = lintProse([passage('She would delve into the tapestry of memory.')])
    expect(result.issues.some((i) => i.rule === 'ai-ism')).toBe(true)
  })

  it('flags the author\'s banned words', () => {
    const result = lintProse([passage('The beacon of hope shone.')], { avoid: ['beacon of hope'] })
    expect(result.issues.some((i) => i.rule === 'avoid')).toBe(true)
  })

  it('flags adverb pile-ups in long passages', () => {
    const content = 'She moved quickly and spoke softly while the crowd drifted slowly past the stalls and the bells rang loudly overhead. '.repeat(5)
    const result = lintProse([passage(content)])
    expect(result.issues.some((i) => i.rule === 'adverbs')).toBe(true)
  })

  it('flags repeated sentence openings', () => {
    const result = lintProse([passage('The sky darkened. The wind rose. The river swelled. The bridge shook.')])
    expect(result.issues.some((i) => i.rule === 'repeated-openings')).toBe(true)
  })

  it('flags runs of unattributed dialogue', () => {
    const content = [
      '"Where are we going?"',
      '"You will see."',
      '"That is not an answer."',
    ].join('\n\n')
    const result = lintProse([passage(content)])
    expect(result.issues.some((i) => i.rule === 'dialogue-attribution')).toBe(true)
  })

  it('leaves clean prose alone', () => {
    const content = 'Mara set the lantern on the table and pulled the map flat. "Two days north," she said. Ivar traced the river with one finger. The ink was still wet.'
    const result = lintProse([passage(content)])
    expect(result.issues).toEqual([])
  })

  it('reports per-passage stats for the pacing strip', () => {
    const result = lintProse([
      passage('One short line here.', 'pr-0001'),
      passage('A somewhat longer passage with more words in it.', 'pr-0002'),
    ])
    expect(result.stats.passages).toBe(2)
    expect(result.stats.byPassage.map((p) => p.id)).toEqual(['pr-0001', 'pr-0002'])
    expect(result.stats.byPassage[1].words).toBeGreaterThan(result.stats.byPassage[0].words)
  })
})
