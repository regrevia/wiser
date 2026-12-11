import assert from 'node:assert/strict'
import { test } from 'node:test'
import { correctionSignals, extractCorrectionEvents, isUserInstruction, redactText } from '../lib/corrections.js'

const turn = (role, text, index, actions = []) => ({ role, text, index, actions })
const fixture = [
  turn('user', '帮我做一个表格导出功能', 0),
  turn('assistant', '我会加一段欢迎语。', 1, [{ name: 'Edit', input: '/Users/alice/private/a.ts' }]),
  turn('user', '不对，不要欢迎语，以后表格都不要解释。', 2),
  turn('assistant', '已经删掉。', 3),
  turn('user', '可以，继续', 4),
]
const session = { agent: 'claude', id: 'unit-session', cwd: '/tmp/project', file: '/tmp/private.jsonl' }

test('captures the whole correction window without claiming proof', () => {
  const [event] = extractCorrectionEvents(session, fixture)
  assert.match(event.id, /^ce_[a-f0-9]{16}$/)
  assert.equal(event.original_task.text, '帮我做一个表格导出功能')
  assert.equal(event.previous_agent.text, '我会加一段欢迎语。')
  assert.equal(event.following_agent.text, '已经删掉。')
  assert.equal(event.observed_outcome, 'accepted')
  assert.equal(event.verification, 'unverified')
  assert.equal(event.review_status, 'pending')
  assert.equal(event.interpretation, null)
  assert.ok(event.signals.includes('model-deviation'))
  assert.ok(event.signals.includes('stable-intent'))
})

test('does not treat ordinary design iteration as model deviation', () => {
  const turns = [
    turn('user', '做一个小按钮', 0),
    turn('assistant', '已完成', 1),
    turn('user', '继续，把按钮改成蓝色', 2),
    turn('assistant', '已改', 3),
  ]
  assert.deepEqual(extractCorrectionEvents(session, turns), [])
  assert.deepEqual(correctionSignals('继续，把按钮改成蓝色'), [])
})

test('requires an actual preceding agent behavior', () => {
  const [event] = extractCorrectionEvents(session, [
    turn('user', '以后都先跑测试', 0),
    ...fixture.slice(1),
  ])
  assert.equal(event.user_correction.turn, 2)
})

test('marks another correction instead of interpreting it as acceptance', () => {
  const [event] = extractCorrectionEvents(session, fixture.map((item, index) =>
    index === 4 ? turn('user', '还是不对，删掉得太多了', 4) : item))
  assert.equal(event.observed_outcome, 're-corrected')
})

test('filters injected contexts and masks common secrets without promising full redaction', () => {
  assert.equal(isUserInstruction('<system-reminder>不要</system-reminder>'), false)
  assert.equal(isUserInstruction('Auto schedule: 不对'), false)
  assert.equal(isUserInstruction('this is a genuine multiline\nuser correction'), true)
  const redacted = redactText('task@example.com /Users/alice/x sk-abcdefghijkl Bearer abc.def')
  assert.doesNotMatch(redacted, /task@example|alice|abcdefghijkl|abc\.def/)
  const [event] = extractCorrectionEvents({ ...session, cwd: '/Users/alice/secret-project' }, [
    ...fixture.slice(0, 2),
    turn('user', '不对，不要写下 task@example.com 或 sk-abcdefghijkl', 2),
  ], { redact: true })
  assert.doesNotMatch(JSON.stringify(event), /task@example|alice|abcdefghijkl/)
  assert.equal(event.source.file, null)
})
