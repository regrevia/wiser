const TYPES = new Set(['project', 'preference', 'workflow'])
const text = (value) => typeof value === 'string' ? value.trim() : ''

export const slugify = (value) => text(value)
  .toLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu, '-')
  .replace(/^-+|-+$/g, '')
  .slice(0, 80)

const uniqueSources = (events) => ({
  sessions: new Set(events.map((event) => `${event.source.agent}:${event.source.session_id}`)),
  workspaces: new Set(events.map((event) => event.source.workspace).filter((value) => value)),
})

const validateVerification = (verification, events) => {
  if (verification === undefined || verification === null) return { status: 'unverified' }
  if (typeof verification !== 'object' || Array.isArray(verification)) {
    throw new TypeError('verification 必须是对象')
  }
  const status = text(verification.status) || 'unverified'
  if (!['unverified', 'passed', 'failed'].includes(status)) {
    throw new TypeError('verification.status 只能是 unverified / passed / failed')
  }
  if (status === 'passed') {
    const sessionId = text(verification.session_id)
    if (!sessionId || !text(verification.note)) {
      throw new TypeError('passed 验证必须提供新 session_id 与具体 note')
    }
    if (events.some((event) => event.source.session_id === sessionId)) {
      throw new TypeError('验证会话不能就是蒸馏来源会话；请用未见会话验证')
    }
  }
  return {
    status,
    session_id: text(verification.session_id) || null,
    tested_at: text(verification.tested_at) || null,
    note: text(verification.note),
  }
}

/**
 * Convert a reviewed decision into a portable card. Raw transcripts stay in the private
 * evidence pack; only event IDs are carried into the constraint card.
 */
export function buildConstraint(decision, evidence, { approved = false } = {}) {
  if (!decision || typeof decision !== 'object' || Array.isArray(decision)) {
    throw new TypeError('决定必须是一个 JSON 对象')
  }
  const type = text(decision.type)
  const title = text(decision.title)
  const when = text(decision.when)
  const rules = Array.isArray(decision.rules) ? decision.rules.map(text).filter(Boolean) : []
  const counterexamples = Array.isArray(decision.counterexamples)
    ? decision.counterexamples.map(text).filter(Boolean) : []
  const ids = Array.isArray(decision.source_event_ids)
    ? [...new Set(decision.source_event_ids.map(text).filter(Boolean))] : []
  const scope = decision.scope && typeof decision.scope === 'object' && !Array.isArray(decision.scope)
    ? decision.scope : {}

  if (!TYPES.has(type)) throw new TypeError('type 必须是 project / preference / workflow')
  if (title.length < 2 || !slugify(title)) throw new TypeError('title 太短或没有可用字符，无法形成安全约束卡名')
  if (when.length < 4) throw new TypeError('必须写清 when：什么时候适用、什么时候不适用')
  if (!rules.length) throw new TypeError('rules 至少要有一条具体约束')
  if (!counterexamples.length) throw new TypeError('counterexamples 至少要有一个反例')
  if (!ids.length) throw new TypeError('必须引用至少一个 source_event_id')
  if (type === 'project' && !text(scope.project)) throw new TypeError('project 约束必须写 scope.project')
  if (type === 'workflow' && !text(scope.task)) throw new TypeError('workflow 必须写 scope.task')

  if (evidence?.schema_version !== 'wiser.corrections.v1' || !Array.isArray(evidence.events)) {
    throw new TypeError('证据文件必须是 wiser.corrections.v1 的 distill 输出')
  }
  const byId = new Map(evidence.events.map((event) => [event.id, event]))
  const sources = ids.map((id) => {
    const event = byId.get(id)
    if (!event) throw new TypeError(`找不到来源事件 ${id}；当前决定没有保存`)
    return event
  })
  const support = uniqueSources(sources)
  const verification = validateVerification(decision.verification, evidence.events)
  if (approved && verification.status === 'failed') {
    throw new TypeError('验证失败的约束不能批准；请缩小作用域或修改规则')
  }
  if (approved && type === 'preference' && (support.workspaces.size < 2 || support.sessions.size < 2)) {
    throw new TypeError('跨项目 preference 至少需要两个项目、两个独立会话的证据；否则用 project')
  }
  if (approved && type === 'workflow' && support.sessions.size < 2 && verification.status !== 'passed') {
    throw new TypeError('单次纠正只能形成 workflow 草稿；再找一个独立会话，或用新会话验证')
  }
  return {
    name: slugify(title),
    type,
    status: approved ? 'approved' : 'draft',
    title,
    when,
    rules,
    counterexamples,
    scope: {
      project: text(scope.project) || null,
      task: text(scope.task) || null,
      not_for: text(scope.not_for) || null,
    },
    source_event_ids: ids,
    support: { sessions: support.sessions.size, workspaces: support.workspaces.size },
    verification,
  }
}

const indent = (value) => text(value).split('\n').map((line) => `  ${line}`).join('\n')
const bullets = (values) => values.map((value) => `- ${value}`).join('\n')

export function renderConstraint(card) {
  const verificationLines = [
    `- 状态：${card.verification.status}`,
    `- 新会话：${card.verification.session_id ?? '未验证'}`,
  ]
  if (card.verification.tested_at) verificationLines.push(`- 时间：${card.verification.tested_at}`)
  if (card.verification.note) verificationLines.push(`- 结果：${card.verification.note}`)
  return `---
name: ${card.name}
description: ${JSON.stringify(card.when)}
constraint_type: ${card.type}
status: ${card.status}
verification: ${card.verification.status}
---

# ${card.title}

## 适用范围

${card.when}

- 项目：${card.scope.project ?? '未限定；由适用范围约束'}
- 任务：${card.scope.task ?? '仅上述适用范围'}
- 不适用于：${card.scope.not_for ?? '超出上述上下文时不要套用'}

## 约束

${bullets(card.rules)}

## 反例

${bullets(card.counterexamples)}

## 验证

${verificationLines.join('\n')}

## 来源与边界

- 证据：${card.source_event_ids.join('、')}
- 独立会话：${card.support.sessions}；独立工作区：${card.support.workspaces}
- 原始会话只留在本地证据包；本卡只保留事件 ID。
- status=approved 表示用户已批准在这个作用域使用，不表示它是普适偏好。
- 遇到相反证据时开新版本，不静默覆盖这条判断。
`
}

export const decisionTemplate = (eventIds = []) => ({
  title: '填写一个具体、可撤回的约束标题',
  type: 'project',
  when: '在什么任务、什么上下文中适用',
  scope: { project: '项目名', task: null, not_for: '哪些相似场景不适用' },
  rules: ['从纠正证据中归纳出的具体行为'],
  counterexamples: ['一个真实的跑偏动作或不适用情况'],
  source_event_ids: eventIds,
  verification: { status: 'unverified' },
})

export const reviewMarkdown = (report) => {
  const parts = [
    '# wiser 纠正证据审阅',
    '',
    '> 这只是候选证据，不是用户画像，也尚未产生任何长期约束。',
    '> 正常迭代也可能被召回。先读上下文，再选择 project / preference / workflow / reject。',
    '',
    `- 扫描会话：${report.sessions.selected}`,
    `- 候选事件：${report.events.length}`,
    `- 因 --limit 未进入本次审阅：${report.omitted}`,
    `- 读取警告：${report.warnings.length}`,
    '',
    '## 审阅步骤',
    '',
    '1. 区分任务迭代、模型跑偏、重复纠正和明确长期意图。',
    '2. 语义相近的事件可以合并，但必须保留每一个 source_event_id。',
    '3. 写清触发条件、不适用情况、约束、反例；不要写“用户就是这样的人”。',
    '4. 初次只生成草稿。向用户展示草稿，得到明确批准后才使用 --approved。',
    '5. 新会话验证不能复用来源会话；验证失败时缩小作用域，而不是替规则辩解。',
    '',
  ]
  for (const event of report.events) {
    parts.push(`## ${event.id}`, '')
    parts.push(`- 信号：${event.signals.join('、')}`)
    parts.push(`- 来源：${event.source.agent} / ${event.source.session_id} / turn ${event.source.turn}`)
    parts.push(`- 会话内结果：${event.observed_outcome}（不等于新会话验证）`, '')
    for (const [label, turn] of [
      ['原任务', event.original_task],
      ['模型之前', event.previous_agent],
      ['用户纠正', event.user_correction],
      ['模型随后', event.following_agent],
      ['用户随后', event.following_user],
    ]) {
      parts.push(`### ${label}`, '')
      if (!turn) parts.push('（无）', '')
      else {
        if (turn.text) parts.push(indent(turn.text), '')
        for (const item of turn.actions) parts.push(`- 工具：${item.name}`, indent(item.input || '(no input)'), '')
      }
    }
    parts.push('---', '')
  }
  return parts.join('\n')
}
