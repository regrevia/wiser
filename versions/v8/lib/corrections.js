import { createHash } from 'node:crypto'

const STRONG_DEVIATION = /理解错|搞错|弄错|会错意|跑偏|不对|错了|重做|重新来|回滚|撤回|我(?:刚才|之前)?(?:说|要)的是|不是(?:让|要|叫|我说)|没(?:生效|成功|跑起来)|跑不起来|报错|失败/
const FRICTION = /不要再|别再|不要|别再用|不需要|不用|去掉|删掉|太多了|太多余|多余|过度|精简|收敛|停下来|先停|取消/
const REPEATED = /(?:上次|之前|前面).*(?:说过|讲过|提过|纠正)|(?:说过|讲过|提过).*(?:\d+\s*[次遍]|几次|很多次)|(?:怎么|为什么)?又(?:这样|这样来|犯|出现)|还是(?:这样|没|不)|每次.*(?:都|还是)/
const STABLE = /以后|每次都|都要|统一按|照这个|按这个来|我喜欢|我更喜欢|我的习惯|别再/
const ACCEPTED = /^(?:好|好了|可以|可以的|对了|没错|这样就对了|这样就够了|谢谢|感谢|继续)(?:[，。!！\s]|$)/

/** Host-injected context and tool results are not authored instructions. */
export const isUserInstruction = (value) => {
  const text = String(value ?? '').trim()
  if (text.length < 2 || text.length > 12000) return false
  if (/^<(?:system|system-reminder|bash|tool|functions|environment|environment_context|user_context|user_instructions|available_skills|command-message)/i.test(text)) return false
  if (/^(?:Auto schedule|Auto map|Time sampled|Fast mode reminder|Your working directory|Continuing from|Context low|This session|\[Request interrupted|\[MODE:|\[Exit code:)/i.test(text)) return false
  return true
}

export const correctionSignals = (text) => {
  const signals = []
  if (STRONG_DEVIATION.test(text)) signals.push('model-deviation')
  if (FRICTION.test(text)) signals.push('friction')
  if (REPEATED.test(text)) signals.push('repeated-correction')
  if (STABLE.test(text)) signals.push('stable-intent')
  return signals
}

export const redactText = (text) => String(text ?? '')
  .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[redacted-email]')
  .replace(/\b(?:sk|key|token|secret|password)[-_][A-Za-z0-9_-]{8,}\b/gi, '[redacted-secret]')
  .replace(/(?:Bearer\s+)[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [redacted]')
  .replace(/\/(?:Users|home)\/[^/\s]+/g, '[redacted-home]')

const visible = (text, redact) => {
  const value = redact ? redactText(text) : String(text ?? '').trim()
  return value.slice(0, 2400)
}

const priorOfKind = (turns, start, role, textOnly = false) => {
  for (let index = start; index >= 0; index -= 1) {
    const turn = turns[index]
    if (turn.role !== role) continue
    if (role === 'user' && !isUserInstruction(turn.text)) continue
    if (role === 'assistant' && textOnly && !turn.text) continue
    if (role === 'assistant' && !turn.text && !turn.actions?.length) continue
    return turn
  }
  return null
}

const nextOfKind = (turns, start, role) => {
  for (let index = start; index < turns.length; index += 1) {
    const turn = turns[index]
    if (turn.role !== role) continue
    if (role === 'user' && !isUserInstruction(turn.text)) continue
    if (role === 'assistant' && !turn.text && !turn.actions?.length) continue
    return turn
  }
  return null
}

const snapshot = (turn, redact) => turn ? {
  turn: turn.index,
  at: turn.at ?? null,
  text: visible(turn.text, redact),
  actions: (turn.actions ?? []).map((item) => ({
    name: item.name,
    input: redact ? redactText(item.input).slice(0, 1200) : String(item.input ?? '').slice(0, 1200),
  })),
} : null

const outcomeFor = (followingUser, followingAgent) => {
  if (!followingAgent) return 'unobserved'
  if (!followingUser) return 'unobserved'
  if (correctionSignals(followingUser.text).includes('model-deviation')) return 're-corrected'
  return ACCEPTED.test(followingUser.text.trim()) ? 'accepted' : 'continued'
}

/**
 * Extract evidence windows, not rules. Semantic interpretation belongs to the reviewing agent
 * and every event stays pending until a human approves a separate decision.
 */
export function extractCorrectionEvents(session, turns, { redact = false } = {}) {
  const events = []
  for (let index = 0; index < turns.length; index += 1) {
    const turn = turns[index]
    if (turn.role !== 'user' || !isUserInstruction(turn.text)) continue
    const signals = correctionSignals(turn.text)
    if (!signals.length) continue
    const previousAgent = priorOfKind(turns, index - 1, 'assistant')
    if (!previousAgent) continue
    const previousUser = priorOfKind(turns, turns.indexOf(previousAgent) - 1, 'user', true)
    const followingAgent = nextOfKind(turns, index + 1, 'assistant')
    const followingUser = followingAgent
      ? nextOfKind(turns, turns.indexOf(followingAgent) + 1, 'user')
      : null
    const id = createHash('sha256')
      .update(`${session.agent}\0${session.id}\0${turn.index}\0${turn.text}`)
      .digest('hex').slice(0, 16)
    events.push({
      id: `ce_${id}`,
      extraction: 'correction-window-v1',
      review_status: 'pending',
      signals,
      priority: signals.length + (signals.includes('repeated-correction') ? 1 : 0),
      source: {
        agent: session.agent,
        session_id: session.id,
        workspace: redact ? redactText(session.cwd) : session.cwd,
        file: redact ? null : session.file,
        turn: turn.index,
        at: turn.at ?? session.at ?? null,
      },
      original_task: snapshot(previousUser, redact),
      previous_agent: snapshot(previousAgent, redact),
      user_correction: snapshot(turn, redact),
      following_agent: snapshot(followingAgent, redact),
      following_user: snapshot(followingUser, redact),
      observed_outcome: outcomeFor(followingUser, followingAgent),
      verification: 'unverified',
      interpretation: null,
    })
  }
  return events
}

export const summarizeEvents = (events) => ({
  count: events.length,
  model_deviation: events.filter((event) => event.signals.includes('model-deviation')).length,
  repeated_correction: events.filter((event) => event.signals.includes('repeated-correction')).length,
  accepted: events.filter((event) => event.observed_outcome === 'accepted').length,
  re_corrected: events.filter((event) => event.observed_outcome === 're-corrected').length,
  sessions: new Set(events.map((event) => `${event.source.agent}:${event.source.session_id}`)).size,
  workspaces: new Set(events.map((event) => event.source.workspace).filter(Boolean)).size,
})
