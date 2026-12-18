import { describe, expect, it } from 'vitest'
import { isNewerVersion, parseVersion } from '@/lib/update-check'

describe('update check version comparison', () => {
  it('parses tags with a leading v and fills missing parts', () => {
    expect(parseVersion('v1.15.1')).toEqual([1, 15, 1])
    expect(parseVersion('1.16')).toEqual([1, 16, 0])
    expect(parseVersion('2')).toEqual([2, 0, 0])
    expect(parseVersion('1.15.1-beta.2')).toEqual([1, 15, 1])
  })

  it('rejects empty or non-numeric versions', () => {
    expect(parseVersion('')).toBeNull()
    expect(parseVersion('v')).toBeNull()
    expect(parseVersion('abc')).toBeNull()
  })

  it('detects strictly newer releases', () => {
    expect(isNewerVersion('v1.15.1', '1.15.0')).toBe(true)
    expect(isNewerVersion('v1.16.0', '1.15.9')).toBe(true)
    expect(isNewerVersion('v2.0.0', '1.99.99')).toBe(true)
  })

  it('treats equal or older releases as not newer', () => {
    expect(isNewerVersion('v1.15.0', '1.15.0')).toBe(false)
    expect(isNewerVersion('v1.14.9', '1.15.0')).toBe(false)
  })

  it('never claims an update for unparsable versions', () => {
    expect(isNewerVersion('latest', '1.15.0')).toBe(false)
    expect(isNewerVersion('v1.16.0', 'unknown')).toBe(false)
  })
})
