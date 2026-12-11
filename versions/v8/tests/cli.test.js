import assert from 'node:assert/strict'
import { test } from 'node:test'
import { existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { makeHistory } from './helpers.js'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const at = (script) => join(ROOT, 'scripts', script)
function run(script, args, options = {}) {
  return spawnSync(process.execPath, [at(script), ...args], { encoding: 'utf8', timeout: 15000, ...options })
}
function setup(t) {
  const root = mkdtempSync(join(tmpdir(), 'wiser-test-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const home = join(root, 'home')
  const workspace = join(root, 'workspace')
  const otherWorkspace = join(workspace, 'child')
  mkdirSync(workspace, { recursive: true })
  makeHistory(home, workspace, otherWorkspace)
  return { root, home, workspace, otherWorkspace }
}
function json(result) {
  assert.equal(result.status, 0, result.stderr)
  return JSON.parse(result.stdout)
}

test('distills a project across three formats while excluding ordinary iteration and other workspaces', (t) => {
  const { home, workspace, otherWorkspace } = setup(t)
  const report = json(run('wiser.mjs', ['distill', '--workspace', workspace, '--home', home, '--json']))
  assert.equal(report.schema_version, 'wiser.corrections.v1')
  assert.equal(report.sessions.scanned, 5)
  assert.equal(report.sessions.selected, 4)
  assert.equal(report.sessions.failed, 0)
  assert.equal(report.events.length, 3)
  assert.equal(report.sessions.user_instructions >= 6, true)
  assert.deepEqual(new Set(report.events.map((event) => event.source.agent)), new Set(['claude', 'codex', 'dsh']))
  assert.ok(report.events.every((event) => event.review_status === 'pending'))
  assert.ok(report.events.every((event) => event.verification === 'unverified'))
  assert.ok(report.events.every((event) => event.source.workspace === workspace))
  assert.doesNotMatch(JSON.stringify(report.events), /normal-iteration|other-correction/)
  assert.doesNotMatch(JSON.stringify(report.events), /工具结果不是用户指令/)
  assert.equal(readdirSync(workspace).length, 0, 'default mode must not write into the workspace')

  const included = json(run('distill.mjs', ['--workspace', workspace, '--include-subprojects', '--home', home, '--json']))
  assert.equal(included.events.length, 4)
  const single = json(run('distill.mjs', ['--session', 'other-correction', '--home', home, '--json']))
  assert.equal(single.events.length, 1)
  assert.equal(single.events[0].source.workspace, otherWorkspace)
  const intersection = json(run('distill.mjs', [
    '--workspace', workspace, '--session', 'other-correction', '--home', home, '--json',
  ]))
  assert.equal(intersection.sessions.selected, 0)
  assert.equal(intersection.events.length, 0)
  const allowedChild = json(run('distill.mjs', [
    '--workspace', workspace, '--include-subprojects', '--session', 'other-correction', '--home', home, '--json',
  ]))
  assert.equal(allowedChild.events.length, 1)
})

test('writes a private, rerunnable evidence packet and redacts common sensitive content', (t) => {
  const { home, workspace } = setup(t)
  const out = join(workspace, '.wiser', 'review')
  const args = ['--workspace', workspace, '--home', home, '--out', out, '--redact', '--json']
  const report = json(run('distill.mjs', args))
  assert.equal(report.privacy.redacted, true)
  assert.doesNotMatch(JSON.stringify(report.events), /task@example|alice|abcdefghijkl/)
  assert.ok(report.events.every((event) => event.source.file === null))
  assert.equal(readFileSync(join(out, '.gitignore'), 'utf8'), '*\n!.gitignore\n')
  assert.ok(existsSync(join(out, 'review.md')))
  assert.ok(existsSync(join(out, 'sessions.json')))
  const templateFile = join(out, 'decision.template.json')
  const template = JSON.parse(readFileSync(templateFile, 'utf8'))
  assert.equal(template.source_event_ids.length, 1)
  writeFileSync(templateFile, '{"edited":true}\n')
  json(run('distill.mjs', args))
  assert.deepEqual(JSON.parse(readFileSync(templateFile, 'utf8')), { edited: true }, 'rerun must preserve user edits')
  assert.match(run('distill.mjs', ['--workspace', workspace, '--home', home, '--out', workspace]).stderr, /单独的私有子目录/)
  writeFileSync(join(out, '.gitignore'), '*\n!.gitignore\n!evidence.json\n')
  const bypass = run('distill.mjs', args)
  assert.equal(bypass.status, 2)
  assert.match(bypass.stderr, /完整忽略证据/)
  writeFileSync(join(out, '.gitignore'), '# intentionally empty\n')
  const emptyIgnore = run('distill.mjs', args)
  assert.equal(emptyIgnore.status, 2)
  assert.match(emptyIgnore.stderr, /完整忽略证据/)
  const currentDirectory = run('distill.mjs', [
    '--session', 'claude-correction', '--home', home, '--out', '.',
  ], { cwd: workspace })
  assert.equal(currentDirectory.status, 2)
  assert.equal(existsSync(join(workspace, '.gitignore')), false)
})

test('promotes only explicit decisions and never silently overwrites a card', (t) => {
  const { root, home, workspace } = setup(t)
  const out = join(root, 'private')
  const report = json(run('distill.mjs', ['--workspace', workspace, '--home', home, '--out', out, '--json']))
  const event = report.events[0]
  const decisionFile = join(root, 'decision.json')
  const decision = {
    title: '后台表格保留直接操作', type: 'project',
    when: '在当前项目已有数据表格页中修改时',
    scope: { project: workspace, task: '后台表格页', not_for: '官网' },
    rules: ['删除额外介绍，保留数据与直接操作。'],
    counterexamples: ['新增整页使用教程。'],
    source_event_ids: [event.id],
    verification: { status: 'unverified' },
  }
  writeFileSync(decisionFile, JSON.stringify(decision))
  const evidenceFile = join(out, 'evidence.json')
  const constraints = join(root, 'constraints')
  const base = ['--decision', decisionFile, '--evidence', evidenceFile, '--out', constraints]
  const preview = run('promote.mjs', base)
  assert.equal(preview.status, 0, preview.stderr)
  assert.match(preview.stdout, /status: draft/)
  assert.equal(existsSync(constraints), false, 'preview must not write')
  assert.equal(run('wiser.mjs', ['promote', ...base, '--write']).status, 0)
  const files = readdirSync(constraints)
  assert.equal(files.length, 1)
  assert.match(files[0], /\.draft\.md$/, 'an unapproved workflow must not look like an installed SKILL.md')
  const rejectedLiveSkill = run('promote.mjs', [...base.slice(0, -1), join(root, 'live', 'example', 'SKILL.md'), '--write'])
  assert.equal(rejectedLiveSkill.status, 2)
  assert.match(rejectedLiveSkill.stderr, /未批准草稿不能写入 SKILL.md/)
  const content = readFileSync(join(constraints, files[0]), 'utf8')
  assert.match(content, /status: draft/)
  assert.doesNotMatch(content, /不对|工具结果|task@example/)
  const again = run('promote.mjs', [...base, '--write'])
  assert.equal(again.status, 2)
  assert.match(again.stderr, /不要覆盖历史判断/)
  assert.equal(readFileSync(join(constraints, files[0]), 'utf8'), content)
})

test('rejects unapproved global claims and expects limits to be explicit', (t) => {
  const { root, home, workspace } = setup(t)
  const out = join(root, 'private')
  const report = json(run('distill.mjs', ['--workspace', workspace, '--home', home, '--out', out, '--limit', '2', '--json']))
  assert.equal(report.events.length, 2)
  assert.equal(report.omitted, 1)
  const decision = {
    title: '不要解释', type: 'workflow', when: '做任何看起来相似的页面时都要使用',
    scope: { task: '任何界面' }, rules: ['永远不要解释。'],
    counterexamples: ['解释。'], source_event_ids: [report.events[0].id],
    verification: { status: 'unverified' },
  }
  const decisionFile = join(root, 'decision.json')
  writeFileSync(decisionFile, JSON.stringify(decision))
  const target = join(root, 'global')
  const result = run('promote.mjs', [
    '--decision', decisionFile, '--evidence', join(out, 'evidence.json'),
    '--out', target, '--approved', '--write',
  ])
  assert.equal(result.status, 2)
  assert.match(result.stderr, /workflow 草稿/)
  assert.equal(existsSync(target), false)
  assert.equal(run('distill.mjs', ['--unknown']).status, 2)
})

test('redacts workspace metadata as well as visible transcript text', (t) => {
  const { home } = setup(t)
  makeHistory(home, '/Users/alice/secret-project', '/Users/alice/other-project')
  const report = json(run('distill.mjs', [
    '--session', 'claude-correction', '--home', home, '--redact', '--json',
  ]))
  assert.equal(report.events.length, 1)
  assert.doesNotMatch(JSON.stringify(report), /\/Users\/alice/)
  assert.equal(report.events[0].source.workspace, '[redacted-home]/secret-project')
  assert.equal(report.session_state[0].workspace, '[redacted-home]/secret-project')
})

test('returns failure and a nonempty failed count for selected corrupt sessions', (t) => {
  const { home } = setup(t)
  writeFileSync(join(home, '.claude', 'projects', 'demo', 'broken.jsonl'), '{not json}\n')
  const result = run('distill.mjs', ['--session', 'broken', '--home', home, '--json'])
  assert.equal(result.status, 1)
  const report = JSON.parse(result.stdout)
  assert.equal(report.sessions.selected, 1)
  assert.equal(report.sessions.read, 0)
  assert.equal(report.sessions.failed, 1)
  assert.equal(report.events.length, 0)
  assert.ok(report.warnings.length > 0)
})
