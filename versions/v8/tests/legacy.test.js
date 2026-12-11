import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const run = (args) => spawnSync(process.execPath, args, { encoding: 'utf8', timeout: 15000 })

function shellSkill(t, checked) {
  const dir = mkdtempSync(join(tmpdir(), 'wiser-lint-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  mkdirSync(join(dir, 'scripts'))
  mkdirSync(join(dir, 'references'))
  mkdirSync(join(dir, 'evals'))
  writeFileSync(join(dir, 'SKILL.md'), `---
name: shell-check
description: 用户说「检查一下」时用：检查声明。
---
# 静态 lint fixture

## 硬闸门
\`\`\`bash
node scripts/check.mjs
\`\`\`

## 判据
必须让结果合适。
必须让内容正确。
必须让结构清楚。
必须让体验良好。
必须让输出专业。
必须让操作可靠。
必须让用户满意。
必须让流程完整。
`)
  writeFileSync(join(dir, 'scripts', 'check.mjs'), 'process.exit(1)\n')
  writeFileSync(join(dir, 'references', 'empty.md'), '')
  const entry = checked
    ? { prompt: '检查一下', check: '检查命令存在', control: '不检查' }
    : { prompt: '检查一下', bad_sample: '只有字段名' }
  writeFileSync(join(dir, 'evals', 'evals.json'), JSON.stringify({
    how_to_run: '顶层运行说明不能替代每条 eval 的可检查声明',
    evals: [entry, { ...entry, prompt: '再检查' }, { ...entry, prompt: '还检查' }],
  }))
  return dir
}

test('audit accurately reports declaration-only scope and rejects vacuous eval metadata', (t) => {
  const invalid = shellSkill(t, false)
  const first = run([join(ROOT, 'scripts', 'wiser.mjs'), 'audit', invalid, '--json'])
  const a = JSON.parse(first.stdout)
  assert.equal(a.pass, 4)
  assert.equal(a.checks.find((check) => check.id === 'eval-blind').ok, false)
  assert.doesNotMatch(a.verdict, /Main|可发布/)

  const complete = shellSkill(t, true)
  const second = run([join(ROOT, 'scripts', 'wiser.mjs'), 'audit', complete, '--json'])
  const b = JSON.parse(second.stdout)
  assert.equal(b.pass, 5)
  assert.match(b.verdict, /非质量认证/)
  assert.match(b.checks.find((check) => check.id === 'eval-blind').detail, /未执行/)
})

test('score accepts a target without optional peers and marks unsupported axes honestly', (t) => {
  const dir = shellSkill(t, true)
  const result = run([join(ROOT, 'scripts', 'score.mjs'), dir, '--json'])
  assert.notEqual(result.status, 2, result.stderr)
  const report = JSON.parse(result.stdout)
  assert.equal(report.target, dir)
  assert.equal(report.axes.length, 5)
  const trigger = report.axes.find((axis) => axis.id === '触发')
  assert.equal(trigger.value, null)
  assert.equal(trigger.ok, null)
  assert.match(trigger.note, /量不了/)
})
