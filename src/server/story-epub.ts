/**
 * EPUB export: turn the active timeline of a story into a valid EPUB 3 book.
 *
 * Chapters follow the prose chain's chapter markers (prose before the first
 * marker is the opening chapter). The story cover is included when it is an
 * image data URL. No external dependencies beyond fflate, which the story
 * archive export already uses.
 */
import { randomUUID } from 'node:crypto'
import { zipSync } from 'fflate'
import { getStory, listFragments } from './fragments/storage'
import { getProseChain } from './fragments/prose-chain'
import { getGlobalConfig } from './config/storage'
import { getActivePersona } from './config/schema'
import type { Fragment, StoryMeta } from './fragments/schema'

export interface EpubResult {
  buffer: Uint8Array
  filename: string
}

const encoder = new TextEncoder()

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

/** Plain prose to XHTML paragraphs (one <p> per blank-line separated block). */
function proseToXhtml(text: string): string {
  return text
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .filter(Boolean)
    .map((block) => `<p>${escapeXml(block).replace(/\n/g, '<br/>')}</p>`)
    .join('\n')
}

function xhtmlDocument(title: string, body: string): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="en" xml:lang="en">
<head>
  <meta charset="utf-8"/>
  <title>${escapeXml(title)}</title>
  <link rel="stylesheet" type="text/css" href="style.css"/>
</head>
<body>
${body}
</body>
</html>
`
}

interface EpubChapter {
  title: string
  content: string
}

/** Group the prose chain into chapters at each marker. */
export function groupProseChapters(
  ordered: Fragment[],
  fallbackTitle: string,
): EpubChapter[] {
  const chapters: EpubChapter[] = []
  let current: EpubChapter = { title: fallbackTitle, content: '' }
  let chapterNumber = 1

  for (const fragment of ordered) {
    if (fragment.type === 'marker') {
      if (current.content.trim()) chapters.push(current)
      chapterNumber += 1
      const markerTitle = fragment.name.trim()
      current = {
        title: markerTitle || `Chapter ${chapterNumber}`,
        content: '',
      }
      continue
    }
    if (fragment.type !== 'prose') continue
    current.content += `${fragment.content}\n\n`
  }
  if (current.content.trim()) chapters.push(current)
  return chapters
}

function parseImageDataUrl(dataUrl: string): { mediaType: string; bytes: Uint8Array } | null {
  const match = /^data:(image\/[a-z0-9.+-]+);base64,(.*)$/is.exec(dataUrl)
  if (!match) return null
  try {
    return { mediaType: match[1].toLowerCase(), bytes: new Uint8Array(Buffer.from(match[2], 'base64')) }
  } catch {
    return null
  }
}

const IMAGE_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
}

export async function exportStoryAsEpub(dataDir: string, storyId: string): Promise<EpubResult> {
  const story: StoryMeta | null = await getStory(dataDir, storyId)
  if (!story) throw new Error(`Story not found: ${storyId}`)

  const fragments = await listFragments(dataDir, storyId)
  const byId = new Map(fragments.map((f) => [f.id, f]))
  const chain = await getProseChain(dataDir, storyId)
  const ordered: Fragment[] = chain?.entries.length
    ? chain.entries.map((e) => byId.get(e.active)).filter((f): f is Fragment => !!f)
    : fragments
        .filter((f) => f.type === 'prose' || f.type === 'marker')
        .sort((a, b) => a.order - b.order || a.createdAt.localeCompare(b.createdAt))

  const chapters = groupProseChapters(ordered, story.name || 'Chapter 1')
  // An empty story still needs a readable, valid book.
  if (chapters.length === 0) chapters.push({ title: story.name || 'Story', content: '' })

  const persona = getActivePersona((await getGlobalConfig(dataDir)).persona)
  const author = persona?.name.trim() || 'Errata'

  const files: Record<string, Uint8Array | [Uint8Array, { level: number }]> = {}
  // mimetype must be the first entry, stored uncompressed.
  files['mimetype'] = [encoder.encode('application/epub+zip'), { level: 0 }]
  files['META-INF/container.xml'] = encoder.encode(`<?xml version="1.0" encoding="utf-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>
`)

  const manifestItems: string[] = []
  const spineItems: string[] = []

  // Cover page (optional).
  const cover = story.coverImage ? parseImageDataUrl(story.coverImage) : null
  const coverExt = cover ? IMAGE_EXT[cover.mediaType] : undefined
  if (cover && coverExt) {
    files[`OEBPS/cover.${coverExt}`] = cover.bytes
    manifestItems.push(`    <item id="cover-image" href="cover.${coverExt}" media-type="${cover.mediaType}" properties="cover-image"/>`)
    files['OEBPS/cover.xhtml'] = encoder.encode(xhtmlDocument('Cover', `<div class="cover"><img src="cover.${coverExt}" alt="${escapeXml(story.name)}"/></div>`))
    manifestItems.push('    <item id="cover" href="cover.xhtml" media-type="application/xhtml+xml"/>')
    spineItems.push('    <itemref idref="cover"/>')
  }

  files['OEBPS/style.css'] = encoder.encode(`body { font-family: Georgia, serif; line-height: 1.5; margin: 1.2em; }
h1 { font-size: 1.5em; margin: 0 0 1em; }
p { margin: 0 0 0.8em; text-indent: 1.2em; }
p:first-of-type { text-indent: 0; }
.cover { margin: 0; text-align: center; }
.cover img { max-width: 100%; max-height: 100vh; }
.titlepage { margin-top: 30vh; text-align: center; }
.titlepage h1 { font-size: 2em; text-indent: 0; }
.titlepage .author { text-indent: 0; font-style: italic; }
`)

  // Title page between cover and chapters.
  files['OEBPS/title.xhtml'] = encoder.encode(xhtmlDocument(story.name, `<section epub:type="titlepage" class="titlepage">
  <h1>${escapeXml(story.name)}</h1>
  <p class="author">${escapeXml(author)}</p>
</section>`))
  manifestItems.push('    <item id="title" href="title.xhtml" media-type="application/xhtml+xml"/>')
  spineItems.push('    <itemref idref="title"/>')

  chapters.forEach((chapter, index) => {
    const id = `chapter-${index + 1}`
    const href = `${id}.xhtml`
    files[`OEBPS/${href}`] = encoder.encode(
      xhtmlDocument(
        chapter.title,
        `<section epub:type="chapter">\n<h1>${escapeXml(chapter.title)}</h1>\n${proseToXhtml(chapter.content)}\n</section>`,
      ),
    )
    manifestItems.push(`    <item id="${id}" href="${href}" media-type="application/xhtml+xml"/>`)
    spineItems.push(`    <itemref idref="${id}"/>`)
  })

  const navItems = chapters
    .map((chapter, index) => `        <li><a href="chapter-${index + 1}.xhtml">${index + 1}. ${escapeXml(chapter.title)}</a></li>`)
    .join('\n')
  files['OEBPS/nav.xhtml'] = encoder.encode(xhtmlDocument('Contents', `<nav epub:type="toc" id="toc">
  <h1>Contents</h1>
  <ol>
${navItems}
  </ol>
</nav>`))
  manifestItems.unshift('    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>')
  manifestItems.push('    <item id="css" href="style.css" media-type="text/css"/>')

  const modified = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')
  files['OEBPS/content.opf'] = encoder.encode(`<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="book-id">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="book-id">urn:uuid:${randomUUID()}</dc:identifier>
    <dc:title>${escapeXml(story.name)}</dc:title>
    <dc:language>en</dc:language>
    <dc:creator>${escapeXml(author)}</dc:creator>
    <meta property="dcterms:modified">${modified}</meta>
  </metadata>
  <manifest>
${manifestItems.join('\n')}
  </manifest>
  <spine>
${spineItems.join('\n')}
  </spine>
</package>
`)

  // fflate writes entries in insertion order; mimetype must be first and
  // stored uncompressed, hence the per-file [data, options] tuple.
  const buffer = zipSync(files)
  const safeName = (story.name || 'story').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 50)
  return { buffer, filename: `${safeName}.epub` }
}
