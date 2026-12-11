import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildConstraint, renderConstraint, slugify } from '../lib/constraints.js'
import { evidenceFixture } from './helpers.js'

const decision = (overrides = {}) => ({
  title: '后台表格不添加解释文案',
  type: 'project',
  when: '在已有后台的数据表格页中增加操作时',
  scope: { project: 'demo', task: '后台表格页', not_for: '产品官网和新手引导页' },
  rules: ['只保留数据与直接操作，不额外添加功能说明。'],
  counterexamples: ['在表格顶部添加“轻松管理你的数据”欢迎语。'],
  source_event_ids: ['ce_a'],
  verification: { status: 'unverified' },
  ...overrides,
})
const one = evidenceFixture([{ id: 'ce_a', session: 'source-a', workspace: '/work/a' }])
const twoProjects = evidenceFixture([
  { id: 'ce_a', session: 'source-a', workspace: '/work/a' },
  { id: 'ce_b', session: 'source-b', workspace: '/work/b' },
])

test('keeps single corrections as scoped evidence and never copies raw chat into a card', () => {
  const card = buildConstraint(decision(), one)
  assert.equal(card.status, 'draft')
  assert.equal(card.support.sessions, 1)
  assert.equal(card.verification.status, 'unverified')
  const markdown = renderConstraint(card)
  assert.match(markdown, /status: draft/)
  assert.match(markdown, /ce_a/)
  assert.doesNotMatch(markdown, /原始纠正不会进入约束卡/)
  assert.match(markdown, /不适用于/)
})

test('does not make a user-level preference from one project', () => {
  const candidate = decision({ type: 'preference' })
  assert.throws(() => buildConstraint(candidate, one, { approved: true }), /两个项目、两个独立会话/)
})

test('supports a preference only across independent projects and sessions', () => {
  const candidate = decision({ type: 'preference', source_event_ids: ['ce_a', 'ce_b'] })
  const card = buildConstraint(candidate, twoProjects, { approved: true })
  assert.equal(card.support.workspaces, 2)
  assert.equal(card.status, 'approved')
})

test('requires another session or holdout verification for a portable workflow', () => {
  const candidate = decision({ type: 'workflow', scope: { task: '后台表格页' } })
  assert.throws(() => buildConstraint(candidate, one, { approved: true }), /workflow 草稿/)
  const verified = decision({
    type: 'workflow', scope: { task: '后台表格页' },
    verification: { status: 'passed', session_id: 'new-session', note: '新会话直接保留单一主操作' },
  })
  assert.equal(buildConstraint(verified, one, { approved: true }).verification.status, 'passed')
})

test('rejects self-validation and failed validation', () => {
  const self = decision({ verification: { status: 'passed', session_id: 'source-a', note: '同会话' } })
  assert.throws(() => buildConstraint(self, one), /不能就是蒸馏来源会话/)
  const reusedFromEvidencePacket = decision({
    type: 'workflow', scope: { task: '后台表格页' },
    verification: { status: 'passed', session_id: 'source-b', note: '看似另一会话' },
  })
  assert.throws(() => buildConstraint(reusedFromEvidencePacket, twoProjects, { approved: true }), /来源会话/)
  const failed = decision({ verification: { status: 'failed', note: '用户再次纠正' } })
  assert.throws(() => buildConstraint(failed, one, { approved: true }), /验证失败/)
})

test('requires provenance and refuses ambiguous output names', () => {
  assert.throws(() => buildConstraint(decision({ source_event_ids: ['missing'] }), one), /找不到来源事件/)
  assert.throws(() => buildConstraint(decision({ counterexamples: [] }), one), /反例/)
  assert.equal(slugify('../ 后台 / Table'), '后台-table')
  assert.throws(() => buildConstraint(decision({ title: '../' }), one), /安全约束卡名/)
})
