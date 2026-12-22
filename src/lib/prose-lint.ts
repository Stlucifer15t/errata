/**
 * Rule-based prose checker: the writing equivalent of a spellchecker.
 *
 * Finds the habits that make prose read as filler or as machine-written:
 * stock AI phrases, filter words, adverb pile-ups, repeated sentence openings,
 * endless sentences, unattributed dialogue runs. Pure and shared: the server
 * route runs it over the story, the result types are used by the UI.
 */

export interface ProseLintPassage {
  id: string
  name: string
  content: string
}

export interface ProseLintIssue {
  rule: string
  /** Short human name of the rule, e.g. "AI stock phrase". */
  label: string
  message: string
  passageId: string
  passageName: string
  excerpt: string
}

export interface ProsePassageStats {
  id: string
  name: string
  words: number
  sentences: number
  avgSentenceWords: number
}

export interface ProseLintResult {
  issues: ProseLintIssue[]
  stats: {
    passages: number
    words: number
    avgSentenceWords: number
    byPassage: ProsePassageStats[]
  }
}

export interface ProseLintOptions {
  /** Words and phrases banned by the author (story settings). */
  avoid?: string[]
}

// ── Patterns ─────────────────────────────────────────────────────────

/** Stock phrases that make text read as machine-written. */
const AI_ISMS = [
  'delve',
  'tapestry',
  'testament to',
  'it\'s worth noting',
  'worth noting',
  'navigate the complexities',
  'navigating the complexities',
  'in a world where',
  'little did they know',
  'a symphony of',
  'the air was thick with',
  'sent shivers down',
  'couldn\'t help but',
  'a mix of',
  'a whirlwind of',
  'unwavering',
  'myriad of',
  'embark on',
  'ever-evolving',
  'beacon of hope',
  'painted a picture',
  'let out a breath',
  'breath she didn\'t know',
  'a pang of',
]

/** POV filter verbs: they put a camera between the reader and the scene. */
const FILTER_WORDS = [
  'felt', 'saw', 'heard', 'noticed', 'realized', 'watched', 'wondered',
  'seemed', 'decided', 'remembered', 'observed',
]

/** -ly words that are not adverbs (or are too common to count). */
const ADVERB_EXCEPTIONS = new Set([
  'only', 'early', 'holy', 'ugly', 'silly', 'lonely', 'family', 'italy',
  'reply', 'apply', 'supply', 'imply', 'fly', 'ply', 'ally', 'rally',
  'jelly', 'belly', 'fully', 'melancholy',
])

const ATTRIBUTION_WORDS = /\b(said|says|asked|asks|replied|answered|murmur(?:ed)?|whisper(?:ed)?|shout(?:ed)?|called|cried|added|continued|muttered|growled|laughed|sighed|snapped|offered|admitted|warned|explained|told|began)\b/i

const MAX_ISSUES_PER_RULE_PER_PASSAGE = 3

// ── Text helpers ─────────────────────────────────────────────────────

function words(text: string): string[] {
  return text.split(/\s+/).filter((w) => /[a-zA-Z0-9]/.test(w))
}

function sentences(text: string): string[] {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (!clean) return []
  // No lookbehind: the embedded Android runtime has had RegExp gaps before.
  return [...clean.matchAll(/[^.!?…]+[.!?…]+|[^.!?…]+$/g)]
    .map((m) => m[0].trim())
    .filter(Boolean)
}

function excerptAround(text: string, index: number, radius = 48): string {
  const start = Math.max(0, index - radius)
  const end = Math.min(text.length, index + radius)
  return `${start > 0 ? '…' : ''}${text.slice(start, end).replace(/\s+/g, ' ').trim()}${end < text.length ? '…' : ''}`
}

function countMatches(text: string, pattern: RegExp): number {
  const re = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : pattern.flags + 'g')
  return [...text.matchAll(re)].length
}

/** Text with quoted dialogue removed, so narration habits are not skewed. */
function narrationOnly(text: string): string {
  return text.replace(/["“][^"”]*["”]/g, ' ')
}

const FIRST_PERSON = /\b(I|me|my|mine|we|us|our|ours)\b/g
const THIRD_PERSON = /\b(he|she|they|him|her|them|his|hers|their|theirs)\b/gi
const PAST_MARKERS = /\b(was|were|had|said|walked|looked|felt|turned|knew|saw|took|went|came|thought)\b/gi
const PRESENT_MARKERS = /\b(is|are|says|walks|looks|feels|turns|knows|sees|takes|goes|comes|thinks)\b/gi

type Pov = 'first' | 'third' | 'mixed' | 'unknown'
type Tense = 'past' | 'present' | 'mixed' | 'unknown'

function dominantPov(text: string): Pov {
  const narration = narrationOnly(text)
  const first = countMatches(narration, FIRST_PERSON)
  const third = countMatches(narration, THIRD_PERSON)
  if (first + third < 5) return 'unknown'
  if (first > 0 && third > 0 && Math.max(first, third) / Math.min(first, third) < 1.5) return 'mixed'
  return first > third ? 'first' : 'third'
}

function dominantTense(text: string): Tense {
  const narration = narrationOnly(text)
  const past = countMatches(narration, PAST_MARKERS)
  const present = countMatches(narration, PRESENT_MARKERS)
  if (past + present < 5) return 'unknown'
  if (past > 0 && present > 0 && Math.max(past, present) / Math.min(past, present) < 1.5) return 'mixed'
  return past > present ? 'past' : 'present'
}

// ── Lint ─────────────────────────────────────────────────────────────

export function lintProse(passages: ProseLintPassage[], opts: ProseLintOptions = {}): ProseLintResult {
  const issues: ProseLintIssue[] = []
  const byPassage: ProsePassageStats[] = []
  const avoid = (opts.avoid ?? []).map((w) => w.trim()).filter(Boolean)

  for (const passage of passages) {
    const text = passage.content ?? ''
    const wordList = words(text)
    const sentenceList = sentences(text)
    const wordCount = wordList.length
    const push = (rule: string, label: string, message: string, excerpt: string) => {
      const existing = issues.filter((i) => i.rule === rule && i.passageId === passage.id).length
      if (existing >= MAX_ISSUES_PER_RULE_PER_PASSAGE) return
      issues.push({ rule, label, message, passageId: passage.id, passageName: passage.name, excerpt })
    }

    // 1. Author's banned words and phrases.
    for (const phrase of avoid) {
      const re = new RegExp(phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi')
      const match = re.exec(text)
      if (match) push('avoid', 'Banned word', `"${phrase}" is on your avoid list.`, excerptAround(text, match.index))
    }

    // 2. AI stock phrases.
    for (const phrase of AI_ISMS) {
      const re = new RegExp(`\\b${phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i')
      const match = re.exec(text)
      if (match) push('ai-ism', 'AI stock phrase', `"${phrase}" is a language-model tell.`, excerptAround(text, match.index))
    }

    // 3. Filter words, only when they pile up.
    const filters = FILTER_WORDS.filter((w) => new RegExp(`\\b${w}\\b`, 'i').test(text))
    if (filters.length > 0) {
      const total = filters.reduce((n, w) => n + countMatches(text, new RegExp(`\\b${w}\\b`, 'gi')), 0)
      if (total > Math.max(4, Math.round(wordCount / 200))) {
        push('filter-words', 'Filter words', `${total} filter words (${filters.join(', ')}): show the scene instead of naming what the POV noticed.`, filters.join(', '))
      }
    }

    // 4. Adverb pile-ups.
    const adverbs = wordList
      .map((w) => w.toLowerCase().replace(/[^a-z-]/g, ''))
      .filter((w) => w.endsWith('ly') && w.length > 4 && !ADVERB_EXCEPTIONS.has(w))
    if (wordCount >= 100 && adverbs.length / wordCount > 0.025) {
      const unique = [...new Set(adverbs)]
      push('adverbs', 'Adverbs', `${adverbs.length} adverbs in ${wordCount} words (${unique.slice(0, 6).join(', ')}). Let verbs do the work.`, unique.slice(0, 8).join(', '))
    }

    // 5. Repeated sentence openings.
    const openings = new Map<string, number>()
    for (const s of sentenceList) {
      const first = words(s)[0]?.toLowerCase().replace(/[^a-z']/g, '')
      if (!first) continue
      openings.set(first, (openings.get(first) ?? 0) + 1)
    }
    for (const [word, count] of openings) {
      if (count >= 4) {
        push('repeated-openings', 'Repeated openings', `${count} sentences start with "${word}".`, word)
      }
    }

    // 6. Endless sentences.
    for (const s of sentenceList) {
      const n = words(s).length
      if (n > 60) push('long-sentence', 'Long sentence', `${n} words in one sentence; consider splitting it.`, s.slice(0, 90))
    }

    // 7. Dialogue runs with no attribution.
    let run = 0
    for (const paragraph of text.split(/\n+/)) {
      const trimmed = paragraph.trim()
      const isDialogue = /^[“"]/.test(trimmed)
      if (isDialogue && !ATTRIBUTION_WORDS.test(trimmed)) {
        run += 1
      } else {
        if (run >= 3) push('dialogue-attribution', 'Unattributed dialogue', `${run} dialogue lines in a row with no "said/asked" or name; the speaker gets unclear.`, trimmed.slice(0, 60))
        run = 0
      }
    }
    if (run >= 3) push('dialogue-attribution', 'Unattributed dialogue', `${run} dialogue lines in a row with no attribution.`, '')

    byPassage.push({
      id: passage.id,
      name: passage.name,
      words: wordCount,
      sentences: sentenceList.length,
      avgSentenceWords: sentenceList.length ? Math.round((wordCount / sentenceList.length) * 10) / 10 : 0,
    })
  }

  const totalWords = byPassage.reduce((n, p) => n + p.words, 0)
  const totalSentences = byPassage.reduce((n, p) => n + p.sentences, 0)

  // Story-level POV and tense: each passage should follow the book's
  // dominant narration. Flag passages that strongly flip it.
  const allText = passages.map((p) => p.content).join('\n\n')
  const storyPov = dominantPov(allText)
  const storyTense = dominantTense(allText)
  if (storyPov === 'first' || storyPov === 'third') {
    for (const passage of passages) {
      if (words(passage.content).length < 100) continue
      const passagePov = dominantPov(passage.content)
      if (passagePov !== 'unknown' && passagePov !== 'mixed' && passagePov !== storyPov) {
        issues.push({
          rule: 'pov',
          label: 'Point of view',
          message: `This passage reads as ${passagePov} person, but the story is mostly ${storyPov} person.`,
          passageId: passage.id,
          passageName: passage.name,
          excerpt: passage.content.trim().slice(0, 80),
        })
      }
    }
  }
  if (storyTense === 'past' || storyTense === 'present') {
    for (const passage of passages) {
      if (words(passage.content).length < 100) continue
      const passageTense = dominantTense(passage.content)
      if (passageTense !== 'unknown' && passageTense !== 'mixed' && passageTense !== storyTense) {
        issues.push({
          rule: 'tense',
          label: 'Tense',
          message: `This passage reads as ${passageTense} tense, but the story is mostly ${storyTense} tense.`,
          passageId: passage.id,
          passageName: passage.name,
          excerpt: passage.content.trim().slice(0, 80),
        })
      }
    }
  }

  return {
    issues,
    stats: {
      passages: passages.length,
      words: totalWords,
      avgSentenceWords: totalSentences ? Math.round((totalWords / totalSentences) * 10) / 10 : 0,
      byPassage,
    },
  }
}
