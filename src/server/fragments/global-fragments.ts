/**
 * Global fragments — fragments that apply across every story.
 *
 * Stored under `<DATA_DIR>/global-fragments/<type>/<id>.json`, outside any
 * story directory, so they survive story deletion and are visible to every
 * story's context builder. A fragment becomes global by copying it into this
 * pool (with `meta.global = true`); the story-level original is untouched.
 *
 * The copy keeps the same id as its source so "make global / make local"
 * stays idempotent and remapping references is trivial.
 */
import { join } from 'node:path'
import { mkdir, readdir, readFile, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { FragmentSchema, type Fragment } from './schema'
import { writeJsonAtomic } from '../fs-utils'

/** Fragment types that can be shared globally (merged into every story's context). */
export const GLOBAL_FRAGMENT_TYPES = ['character', 'guideline', 'knowledge'] as const

const SAFE_TYPE_RE = /^[a-z0-9][a-z0-9_-]{0,39}$/
const SAFE_ID_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/

function globalFragmentsRoot(dataDir: string) {
  return join(dataDir, 'global-fragments')
}

async function typeDir(dataDir: string, type: string) {
  const dir = join(globalFragmentsRoot(dataDir), type)
  await mkdir(dir, { recursive: true })
  return dir
}

async function readFragmentFile(path: string): Promise<Fragment | null> {
  if (!existsSync(path)) return null
  try {
    const raw = JSON.parse(await readFile(path, 'utf8'))
    const parsed = FragmentSchema.safeParse(raw)
    return parsed.success ? (parsed.data as Fragment) : null
  } catch {
    return null
  }
}

/** List all global fragments, optionally filtered by type. */
export async function listGlobalFragments(dataDir: string, type?: string): Promise<Fragment[]> {
  const root = globalFragmentsRoot(dataDir)
  if (!existsSync(root)) return []
  if (type !== undefined && !SAFE_TYPE_RE.test(type)) return []

  const types = type
    ? [type]
    : (await readdir(root, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name)

  const out: Fragment[] = []
  for (const t of types) {
    const dir = join(root, t)
    if (!existsSync(dir)) continue
    for (const entry of await readdir(dir)) {
      if (!entry.endsWith('.json')) continue
      const fragment = await readFragmentFile(join(dir, entry))
      if (fragment && !fragment.archived) out.push(fragment)
    }
  }
  return out
}

/** Copy a fragment into the global pool. Idempotent per id. */
export async function makeFragmentGlobal(dataDir: string, fragment: Fragment): Promise<Fragment> {
  if (!SAFE_TYPE_RE.test(fragment.type) || !SAFE_ID_RE.test(fragment.id)) {
    throw new Error('Fragment has an invalid type or id')
  }
  const dir = await typeDir(dataDir, fragment.type)
  const globalCopy: Fragment = {
    ...fragment,
    archived: false,
    meta: { ...fragment.meta, global: true },
  }
  await writeJsonAtomic(join(dir, `${fragment.id}.json`), globalCopy)
  return globalCopy
}

/**
 * Keep an existing global copy in sync when its story-local source is edited.
 * No-op when the fragment is not in the global pool.
 */
export async function syncGlobalFragment(dataDir: string, fragment: Fragment): Promise<void> {
  if (!SAFE_TYPE_RE.test(fragment.type) || !SAFE_ID_RE.test(fragment.id)) return
  const path = join(globalFragmentsRoot(dataDir), fragment.type, `${fragment.id}.json`)
  if (!existsSync(path)) return
  const globalCopy: Fragment = {
    ...fragment,
    archived: false,
    meta: { ...fragment.meta, global: true },
  }
  await writeJsonAtomic(path, globalCopy)
}

/** Remove a fragment from the global pool. Returns true when something was removed. */
export async function removeGlobalFragment(dataDir: string, type: string, fragmentId: string): Promise<boolean> {
  if (!SAFE_TYPE_RE.test(type) || !SAFE_ID_RE.test(fragmentId)) return false
  const path = join(globalFragmentsRoot(dataDir), type, `${fragmentId}.json`)
  if (!existsSync(path)) return false
  await rm(path)
  return true
}

/**
 * Edit a global fragment in the pool itself. Returns null when it is not there.
 * The story-local source is not touched: the pool copy is the shared one.
 */
export async function updateGlobalFragment(
  dataDir: string,
  type: string,
  fragmentId: string,
  updates: Partial<Pick<Fragment, 'name' | 'description' | 'content'>>,
): Promise<Fragment | null> {
  if (!SAFE_TYPE_RE.test(type) || !SAFE_ID_RE.test(fragmentId)) return null
  const path = join(globalFragmentsRoot(dataDir), type, `${fragmentId}.json`)
  const existing = await readFragmentFile(path)
  if (!existing) return null
  const updated: Fragment = {
    ...existing,
    ...(updates.name !== undefined ? { name: updates.name } : {}),
    ...(updates.description !== undefined ? { description: updates.description } : {}),
    ...(updates.content !== undefined ? { content: updates.content } : {}),
    updatedAt: new Date().toISOString(),
  }
  await writeJsonAtomic(path, updated)
  return updated
}

/** Get one global fragment by id (any type). */
export async function getGlobalFragment(dataDir: string, fragmentId: string): Promise<Fragment | null> {
  const all = await listGlobalFragments(dataDir)
  return all.find((f) => f.id === fragmentId) ?? null
}
