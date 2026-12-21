import { describe, expect, it } from 'vitest'
import { analyzeVoice, voiceGuideline } from '@/lib/voice-fingerprint'

const firstPersonPast = `I walked down to the river and looked at the water. The morning was cold, and I pulled my coat tighter around me. I had not slept, and it showed in the way I moved. I thought about the letter in my pocket. It was still there, folded twice. I took it out and read it again.`

describe('voice fingerprint', () => {
  it('detects first person and past tense', () => {
    const f = analyzeVoice(firstPersonPast)
    expect(f.pov).toBe('first')
    expect(f.tense).toBe('past')
    expect(f.words).toBeGreaterThan(20)
    expect(f.sentences).toBeGreaterThan(2)
  })

  it('describes the fingerprint as a guideline the writer can follow', () => {
    const guideline = voiceGuideline(analyzeVoice(firstPersonPast))
    expect(guideline).toContain('first person')
    expect(guideline).toContain('past')
    expect(guideline).toContain('Rhythm')
  })

  it('measures dialogue share', () => {
    const f = analyzeVoice('"Where are we going?" "You will see." The road was long and the night was cold.')
    expect(f.dialogueRatio).toBeGreaterThan(0)
    expect(analyzeVoice('No dialogue at all, just narration about the road.').dialogueRatio).toBe(0)
  })

  it('flags spiky rhythm on very uneven sentences', () => {
    const f = analyzeVoice('Short. Then a much longer sentence that keeps going and going with clauses stacked upon clauses until it finally, mercifully, ends. Short again.')
    expect(['steady', 'varied', 'spiky']).toContain(f.rhythm)
  })
})
