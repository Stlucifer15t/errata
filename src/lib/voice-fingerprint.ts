/**
 * Voice fingerprint: read a sample of the author's prose and describe its
 * habits (rhythm, POV, tense, dialogue share, adverb rate) so it can be saved
 * as a guideline fragment and fed back into generation.
 *
 * Pure and deterministic: no model call, so it is instant and testable.
 */

export interface VoiceFingerprint {
  words: number
  sentences: number
  avgSentenceWords: number
  shortestSentence: number
  longestSentence: number
  rhythm: 'steady' | 'varied' | 'spiky'
  pov: 'first' | 'third' | 'mixed' | 'unknown'
  tense: 'past' | 'present' | 'mixed' | 'unknown'
  /** Share of the sample inside quotes, 0..1. */
  dialogueRatio: number
  adverbsPer100Words: number
  topOpenings: string[]
}

const FIRST_PERSON = /\b(I|me|my|mine|we|us|our|ours)\b/g
const THIRD_PERSON = /\b(he|she|they|him|her|them|his|hers|their|theirs)\b/gi
const PAST_MARKERS = /\b(was|were|had|said|walked|looked|felt|turned|knew|saw|took|went|came|thought)\b/gi
const PRESENT_MARKERS = /\b(is|are|says|walks|looks|feels|turns|knows|sees|takes|goes|comes|thinks)\b/gi
const ADVERB_EXCEPTIONS = new Set([
  'only', 'early', 'holy', 'ugly', 'silly', 'lonely', 'family', 'italy',
  'reply', 'apply', 'supply', 'imply', 'fly', 'ply', 'ally', 'rally',
  'jelly', 'belly', 'fully', 'melancholy', 'lovely',
])

function wordsOf(text: string): string[] {
  return text.split(/\s+/).filter((w) => /[a-zA-Z0-9]/.test(w))
}

function sentencesOf(text: string): string[] {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (!clean) return []
  return [...clean.matchAll(/[^.!?…]+[.!?…]+|[^.!?…]+$/g)]
    .map((m) => m[0].trim())
    .filter(Boolean)
}

function countMatches(text: string, pattern: RegExp): number {
  return [...text.matchAll(new RegExp(pattern.source, 'g'))].length
}

/** Text with quoted dialogue removed, so narration habits are not skewed. */
function narrationOnly(text: string): string {
  return text.replace(/["“][^"”]*["”]/g, ' ')
}

export function analyzeVoice(sample: string): VoiceFingerprint {
  const text = sample.trim()
  const wordList = wordsOf(text)
  const sentenceList = sentencesOf(text)
  const lengths = sentenceList.map((s) => wordsOf(s).length).filter((n) => n > 0)
  const avg = lengths.length ? lengths.reduce((a, b) => a + b, 0) / lengths.length : 0
  const variance = lengths.length
    ? lengths.reduce((sum, n) => sum + (n - avg) ** 2, 0) / lengths.length
    : 0
  const cv = avg > 0 ? Math.sqrt(variance) / avg : 0
  const rhythm: VoiceFingerprint['rhythm'] = cv < 0.35 ? 'steady' : cv < 0.7 ? 'varied' : 'spiky'

  const narration = narrationOnly(text)
  const first = countMatches(narration, FIRST_PERSON)
  const third = countMatches(narration, THIRD_PERSON)
  const pov: VoiceFingerprint['pov'] =
    first + third < 3 ? 'unknown'
      : first > 0 && third > 0 && Math.max(first, third) / Math.min(first, third) < 1.5 ? 'mixed'
      : first > third ? 'first' : 'third'

  const past = countMatches(narration, PAST_MARKERS)
  const present = countMatches(narration, PRESENT_MARKERS)
  const tense: VoiceFingerprint['tense'] =
    past + present < 3 ? 'unknown'
      : past > 0 && present > 0 && Math.max(past, present) / Math.min(past, present) < 1.5 ? 'mixed'
      : past > present ? 'past' : 'present'

  const quoted = [...text.matchAll(/["“]([^"”]*)["”]/g)].reduce((n, m) => n + m[1].length, 0)
  const dialogueRatio = text.length ? quoted / text.length : 0

  const adverbs = wordList
    .map((w) => w.toLowerCase().replace(/[^a-z-]/g, ''))
    .filter((w) => w.endsWith('ly') && w.length > 4 && !ADVERB_EXCEPTIONS.has(w))
  const adverbsPer100Words = wordList.length ? (adverbs.length / wordList.length) * 100 : 0

  const openings = new Map<string, number>()
  for (const s of sentenceList) {
    const firstWord = wordsOf(s)[0]?.toLowerCase().replace(/[^a-z']/g, '')
    if (firstWord) openings.set(firstWord, (openings.get(firstWord) ?? 0) + 1)
  }
  const topOpenings = [...openings.entries()]
    .filter(([, n]) => n >= 2)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([word, n]) => `"${word}" (${n}x)`)

  return {
    words: wordList.length,
    sentences: sentenceList.length,
    avgSentenceWords: Math.round(avg * 10) / 10,
    shortestSentence: lengths.length ? Math.min(...lengths) : 0,
    longestSentence: lengths.length ? Math.max(...lengths) : 0,
    rhythm,
    pov,
    tense,
    dialogueRatio: Math.round(dialogueRatio * 100) / 100,
    adverbsPer100Words: Math.round(adverbsPer100Words * 10) / 10,
    topOpenings,
  }
}

const POV_TEXT: Record<VoiceFingerprint['pov'], string> = {
  first: 'first person',
  third: 'third person',
  mixed: 'mixed POV',
  unknown: 'unclear POV',
}

/** The fingerprint as a guideline fragment the writer can follow. */
export function voiceGuideline(fingerprint: VoiceFingerprint): string {
  const { avgSentenceWords: avg, shortestSentence: min, longestSentence: max } = fingerprint
  const lines = [
    `Voice fingerprint (derived from a ${fingerprint.words}-word sample):`,
    `- Rhythm: ${fingerprint.rhythm}; sentences average ${avg} words, ranging ${min} to ${max}. Mirror that variation instead of writing uniformly.`,
    `- Point of view: ${POV_TEXT[fingerprint.pov]}, tense: ${fingerprint.tense === 'unknown' ? 'unclear' : fingerprint.tense}. Stay consistent.`,
    `- Dialogue: about ${Math.round(fingerprint.dialogueRatio * 100)}% of the text.`,
    `- Adverbs: ${fingerprint.adverbsPer100Words} per 100 words (${fingerprint.adverbsPer100Words > 4 ? 'trim them' : 'lean, keep it that way'}).`,
  ]
  if (fingerprint.topOpenings.length > 0) {
    lines.push(`- Recurring sentence openings: ${fingerprint.topOpenings.join(', ')}. Watch for repetition.`)
  }
  return lines.join('\n')
}
