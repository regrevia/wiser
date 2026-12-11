import assert from 'node:assert/strict'
import { test } from 'node:test'
import { accessSync, constants, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const run = (command, args, options = {}) => spawnSync(command, args, {
  encoding: 'utf8', timeout: 30000, ...options,
})

test('the actual npm tarball exposes root imports and working correction CLIs', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'wiser-package-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const packed = run('npm', ['pack', '--json', '--pack-destination', dir], { cwd: ROOT })
  assert.equal(packed.status, 0, packed.stderr)
  const [metadata] = JSON.parse(packed.stdout)
  const paths = metadata.files.map((entry) => entry.path)
  for (const required of [
    'lib/sessions.js', 'lib/corrections.js', 'lib/constraints.js', 'lib/fs-tree.js',
    'scripts/distill.mjs', 'scripts/promote.mjs', 'references/correction-model.md', 'evals/evals.json',
  ]) assert.ok(paths.includes(required), `published tarball lacks ${required}`)
  assert.equal(paths.some((path) => path.startsWith('tests/')), false)

  const consumer = join(dir, 'consumer')
  const installed = run('npm', [
    'install', '--ignore-scripts', '--no-audit', '--no-fund', '--prefix', consumer, join(dir, metadata.filename),
  ], { cwd: dir })
  assert.equal(installed.status, 0, installed.stderr)
  const rootImport = run(process.execPath, [
    '--input-type=module', '-e',
    "const m = await import('dsh-skill-wiser'); let provider; m.apply({ skills: { registerProvider(f) { provider = f() } } }); const [candidate] = await provider.list(); const skill = await provider.get(candidate); if (m.name !== 'wiser-skill' || !skill.content.includes('纠正蒸馏器')) process.exit(4); console.log(m.SKILL_NAME)",
  ], { cwd: consumer })
  assert.equal(rootImport.status, 0, rootImport.stderr)
  assert.equal(rootImport.stdout.trim(), 'wiser')

  for (const name of ['wiser-distill', 'wiser-promote']) {
    const executable = join(consumer, 'node_modules', '.bin', name)
    accessSync(executable, constants.X_OK)
    const help = run(executable, ['--help'])
    assert.equal(help.status, 0, help.stderr)
  }
  const pkg = JSON.parse(readFileSync(join(consumer, 'node_modules', 'dsh-skill-wiser', 'package.json'), 'utf8'))
  assert.equal(pkg.version, JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version)
})
