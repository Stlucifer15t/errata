import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { unzipSync, strFromU8 } from 'fflate'
import { createTempDir, makeTestSettings } from '../setup'
import { createStory, createFragment } from '@/server/fragments/storage'
import { addProseSection } from '@/server/fragments/prose-chain'
import { exportStoryAsEpub } from '@/server/story-epub'
import type { StoryMeta, Fragment } from '@/server/fragments/schema'

let dataDir: string
let cleanup: () => Promise<void>
const storyId = 'story-test'

function makeStory(): StoryMeta {
  const now = new Date().toISOString()
  return {
    id: storyId,
    name: 'Test Story',
    description: 'A test story',
    coverImage: null,
    summary: '',
    createdAt: now,
    updatedAt: now,
    settings: makeTestSettings(),
  }
}

function makeFragment(id: string, type: Fragment['type'], content: string, name = ''): Fragment {
  const now = new Date().toISOString()
  return {
    id,
    type,
    name,
    description: '',
    content,
    tags: [],
    refs: [],
    sticky: false,
    placement: 'user',
    createdAt: now,
    updatedAt: now,
    order: 0,
    meta: {},
    archived: false,
    version: 1,
    versions: [],
  }
}

describe('epub export', () => {
  beforeEach(async () => {
    const tmp = await createTempDir()
    dataDir = tmp.path
    cleanup = tmp.cleanup
    await createStory(dataDir, makeStory())
  })

  afterEach(async () => {
    await cleanup()
  })

  it('builds a valid EPUB with chapters split at markers', async () => {
    await createFragment(dataDir, storyId, makeFragment('pr-aaaaaa', 'prose', 'Opening line.', 'Opening'))
    await addProseSection(dataDir, storyId, 'pr-aaaaaa')
    await createFragment(dataDir, storyId, makeFragment('mk-bbbbbb', 'marker', '', 'Chapter Two'))
    await addProseSection(dataDir, storyId, 'mk-bbbbbb')
    await createFragment(dataDir, storyId, makeFragment('pr-cccccc', 'prose', 'Second chapter text.', 'Second'))
    await addProseSection(dataDir, storyId, 'pr-cccccc')

    const { buffer, filename } = await exportStoryAsEpub(dataDir, storyId)
    expect(filename).toBe('Test_Story.epub')

    const files = unzipSync(buffer)
    expect(strFromU8(files['mimetype'])).toBe('application/epub+zip')
    expect(files['META-INF/container.xml']).toBeTruthy()

    const opf = strFromU8(files['OEBPS/content.opf'])
    expect(opf).toContain('<dc:title>Test Story</dc:title>')
    expect(opf).toContain('itemref idref="chapter-2"')
    expect(strFromU8(files['OEBPS/nav.xhtml'])).toContain('2. Chapter Two')
    expect(strFromU8(files['OEBPS/title.xhtml'])).toContain('Test Story')

    expect(strFromU8(files['OEBPS/chapter-1.xhtml'])).toContain('Opening line.')
    const chapterTwo = strFromU8(files['OEBPS/chapter-2.xhtml'])
    expect(chapterTwo).toContain('<h1>Chapter Two</h1>')
    expect(chapterTwo).toContain('Second chapter text.')
  })

  it('escapes markup in prose', async () => {
    await createFragment(dataDir, storyId, makeFragment('pr-dddddd', 'prose', 'Hello <script>alert(1)</script> world'))
    await addProseSection(dataDir, storyId, 'pr-dddddd')

    const { buffer } = await exportStoryAsEpub(dataDir, storyId)
    const chapter = strFromU8(unzipSync(buffer)['OEBPS/chapter-1.xhtml'])
    expect(chapter).toContain('&lt;script&gt;')
    expect(chapter).not.toContain('<script>alert')
  })
})
