import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const WISER = join(ROOT, 'scripts', 'wiser.mjs')
const fixture = (t, version = 'v1') => {
  const dir = mkdtempSync(join(tmpdir(), 'wiser-freeze-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  mkdirSync(join(dir, '.github', 'workflows'), { recursive: true })
  writeFileSync(join(dir, '.github', 'workflows', 'check.yml'), 'name: check\n')
  symlinkSync('check.yml', join(dir, '.github', 'workflows', 'current.yml'))
  writeFileSync(join(dir, 'SKILL.md'), `---\nname: freeze-fixture\ndescription: fixture\nversion: ${version}\n---\n\n# Freeze fixture\n`)
  return dir
}

test('freeze preserves a complete snapshot and does not overwrite an existing version', (t) => {
  const dir = fixture(t, 'v4')
  const first = spawnSync(process.execPath, [WISER, 'freeze', dir, '--note', 'first'], { encoding: 'utf8' })
  assert.equal(first.status, 0, first.stderr)
  const original = readFileSync(join(dir, 'versions', 'v4', 'SKILL.md'), 'utf8')
  assert.equal(readFileSync(join(dir, 'versions', 'v4', '.github', 'workflows', 'check.yml'), 'utf8'), 'name: check\n')
  assert.equal(readlinkSync(join(dir, 'versions', 'v4', '.github', 'workflows', 'current.yml')), 'check.yml')
  writeFileSync(join(dir, 'SKILL.md'), readFileSync(join(dir, 'SKILL.md'), 'utf8') + '\n新约束\n')
  const second = spawnSync(process.execPath, [WISER, 'freeze', dir, '--note', 'next'], { encoding: 'utf8' })
  assert.equal(second.status, 0, second.stderr)
  assert.match(readFileSync(join(dir, 'SKILL.md'), 'utf8'), /version: v5/)
  assert.equal(readFileSync(join(dir, 'versions', 'v4', 'SKILL.md'), 'utf8'), original)
  assert.match(readFileSync(join(dir, 'versions', 'v5', 'SKILL.md'), 'utf8'), /新约束/)
})

test('a failed copy leaves neither a partial version nor a version-number mutation', (t) => {
  const dir = fixture(t)
  const before = readFileSync(join(dir, 'SKILL.md'), 'utf8')
  const inject = join(dir, 'inject-failure.mjs')
  writeFileSync(inject, `import fs from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
const copy = fs.copyFileSync
fs.copyFileSync = (from, to, ...rest) => {
  if (String(from).endsWith('/check.yml')) throw new Error('intentional copy failure')
  return copy(from, to, ...rest)
}
syncBuiltinESMExports()
`)
  const result = spawnSync(process.execPath, ['--import', inject, WISER, 'freeze', dir], { encoding: 'utf8' })
  assert.equal(result.status, 1)
  assert.match(result.stderr, /intentional copy failure/)
  assert.match(result.stderr, /临时副本已清理/)
  assert.deepEqual(readdirSync(join(dir, 'versions')), [])
  assert.equal(readFileSync(join(dir, 'SKILL.md'), 'utf8'), before)
})
