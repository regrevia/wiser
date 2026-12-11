#!/usr/bin/env node
import { existsSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { loadSessions } from '../lib/sessions.js'
import { extractCorrectionEvents, isUserInstruction, redactText, summarizeEvents } from '../lib/corrections.js'
import { decisionTemplate, reviewMarkdown } from '../lib/constraints.js'
import { writeFileAtomic, writeJsonAtomic } from '../lib/io.js'

const USAGE = `wiser-distill：从原始会话抽取“跑偏→纠正→后续”的证据，不直接生成长期约束

用法：
  wiser-distill [--workspace <目录>] [--session <id 片段>] [--from claude|codex|dsh|auto]
                [--since 30d] [--limit 50] [--redact] [--json]
                [--out <私有证据目录>] [--include-subprojects] [--home <记录根目录>]

默认只读取当前工作区的同目录会话，不写文件、不联网、不调用模型。
--session 用于审阅某条会话；--out 才写 evidence/review/state，并自动在目录内忽略 Git。
--redact 只按明确模式遮罩，不保证发现所有秘密；原始会话仍需按敏感材料处理。
退出码：0 完成（包括零候选） / 1 读取失败 / 2 参数错误。
`

function options(argv) {
  const values = new Map([
    ['--workspace', 'workspace'], ['--session', 'session'], ['--from', 'from'],
    ['--since', 'since'], ['--limit', 'limit'], ['--out', 'out'], ['--home', 'home'],
  ])
  const flags = new Map([
    ['--json', 'json'], ['--redact', 'redact'], ['--help', 'help'],
    ['--include-subprojects', 'includeSubprojects'],
  ])
  const result = { from: 'auto', limit: 50, home: homedir() }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (values.has(arg)) {
      const value = argv[++index]
      if (!value || value.startsWith('--')) throw new TypeError(`${arg} 缺参数`)
      result[values.get(arg)] = value
    } else if (flags.has(arg)) result[flags.get(arg)] = true
    else throw new TypeError(`未知参数 ${arg}`)
  }
  if (result.help) return result
  if (!result.session && !result.workspace) result.workspace = process.cwd()
  if (result.workspace) result.workspace = resolve(result.workspace)
  if (result.workspace && (!existsSync(result.workspace) || !statSync(result.workspace).isDirectory())) {
    throw new TypeError(`工作区不是存在的目录：${result.workspace}`)
  }
  if (!['claude', 'codex', 'dsh', 'auto'].includes(result.from)) throw new TypeError('--from 来源不支持')
  result.limit = Number(result.limit)
  if (!Number.isInteger(result.limit) || result.limit < 1 || result.limit > 1000) {
    throw new TypeError('--limit 必须是 1–1000 的整数')
  }
  if (result.since && !/^\d+[dhm]$/.test(result.since)) throw new TypeError('--since 形如 30d / 12h / 45m')
  return result
}

const sinceTime = (value) => {
  if (!value) return 0
  const match = /^(\d+)([dhm])$/.exec(value)
  return Date.now() - Number(match[1]) * { d: 86400e3, h: 3600e3, m: 60e3 }[match[2]]
}

const normalize = (file) => resolve(file).replace(/[\\/]+$/, '')
const selectedByScope = (session, config, since) => {
  if (session.at && session.at < since) return false
  if (config.workspace) {
    if (!session.cwd) return false
    const actual = normalize(session.cwd)
    const expected = normalize(config.workspace)
    if (actual !== expected && !(config.includeSubprojects && actual.startsWith(`${expected}/`))) return false
  }
  if (config.session) return session.id.includes(config.session)
  return Boolean(config.workspace)
}

function privateDirectory(out, protectedDirectories) {
  if (!out) return null
  const directory = resolve(out)
  const protectedPaths = new Set([...protectedDirectories]
    .filter(Boolean).map((file) => resolve(file)))
  protectedPaths.add(homedir())
  protectedPaths.add(resolve('/'))
  if (protectedPaths.has(directory)) {
    throw new TypeError('--out 必须是单独的私有子目录，不能是工作区、cwd、home、来源工作区或根目录')
  }
  const ignore = join(directory, '.gitignore')
  if (existsSync(ignore)) {
    const content = readFileSync(ignore, 'utf8')
    const rules = content.split('\n').map((line) => line.trim()).filter((line) => line && !line.startsWith('#'))
    if (!rules.includes('*') || rules.some((line) => line !== '*' && line !== '!.gitignore')) {
      throw new TypeError('--out 的 .gitignore 必须完整忽略证据；只允许 * 和 !.gitignore，请换空目录')
    }
  } else writeFileAtomic(ignore, '*\n!.gitignore\n', { overwrite: false })
  return directory
}

export async function distill(argv = process.argv.slice(2)) {
  const config = options(argv)
  if (config.help) { console.log(USAGE); return null }
  const warnings = []
  const all = await loadSessions({
    from: config.from,
    home: config.home,
    onWarning: (warning) => warnings.push(warning),
  })
  const since = sinceTime(config.since)
  const selected = all.filter((session) => selectedByScope(session, config, since)).sort((a, b) => a.at - b.at)
  const events = []
  let readCount = 0
  let failedCount = 0
  let instructionCount = 0
  for (const session of selected) {
    try {
      const turns = session.read()
      readCount += 1
      instructionCount += turns.filter((turn) => turn.role === 'user' && isUserInstruction(turn.text)).length
      events.push(...extractCorrectionEvents(session, turns, { redact: config.redact }))
    } catch (error) {
      failedCount += 1
      warnings.push(`${session.file}: ${error.message}`)
    }
  }
  events.sort((a, b) => b.priority - a.priority
    || String(a.source.at ?? '').localeCompare(String(b.source.at ?? '')) || a.id.localeCompare(b.id))
  if (config.redact) warnings.splice(0, warnings.length, ...warnings.map(redactText))
  const usedEvents = events.slice(0, config.limit)
  const report = {
    schema_version: 'wiser.corrections.v1',
    generated_at: new Date().toISOString(),
    scope: {
      workspace: config.redact ? redactText(config.workspace) : (config.workspace ?? null),
      include_subprojects: Boolean(config.includeSubprojects),
      session: config.session ?? null,
      from: config.from,
      since: config.since ?? null,
    },
    privacy: { local_only: true, redacted: Boolean(config.redact), constraint_written: false },
    sessions: {
      scanned: all.length, selected: selected.length, read: readCount, failed: failedCount,
      user_instructions: instructionCount,
    },
    semantics: {
      mode: 'evidence-only',
      meaning: '规则匹配抽取待审证据；不判断意图是否稳定，不生成用户画像，不自动晋升。',
    },
    summary: summarizeEvents(usedEvents),
    omitted: Math.max(0, events.length - usedEvents.length),
    warnings,
    events: usedEvents,
    session_state: selected.map((session) => ({
      agent: session.agent, id: session.id, workspace: config.redact ? redactText(session.cwd) : session.cwd,
      size: session.size, mtime_ms: session.mtimeMs, at: session.at,
    })),
  }
  const out = privateDirectory(config.out, [config.workspace, process.cwd(), ...selected.map((session) => session.cwd)])
  if (out) {
    writeJsonAtomic(join(out, 'evidence.json'), report)
    writeJsonAtomic(join(out, 'sessions.json'), report.session_state)
    writeFileAtomic(join(out, 'review.md'), reviewMarkdown(report))
    const template = join(out, 'decision.template.json')
    if (!existsSync(template)) writeJsonAtomic(template, decisionTemplate(usedEvents[0] ? [usedEvents[0].id] : []))
  }
  if (config.json) console.log(JSON.stringify(report, null, 2))
  else {
    console.log(`\n扫描 ${all.length} 条会话，选中 ${selected.length}，成功读取 ${readCount}，失败 ${failedCount}`)
    if (config.workspace) console.log(`工作区：${config.workspace}${config.includeSubprojects ? '（含子目录）' : '（不含父子目录）'}`)
    console.log(`抽取 ${events.length} 条待审纠正事件，本次输出 ${usedEvents.length}，略过 ${report.omitted}`)
    console.log(`读取警告 ${warnings.length}；没有调用模型，没有生成或启用长期约束`)
    if (out) {
      console.log(`\n证据：${join(out, 'evidence.json')}\n审阅：${join(out, 'review.md')}`)
      console.log('下一步：在宿主里调用 wiser skill 审阅，再复制 decision.template.json 形成决定。')
    } else console.log('\n用 --out <新私有目录> 保存证据；默认不写文件。')
  }
  return report
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  distill().then((report) => {
    if (report?.sessions.failed) process.exitCode = 1
  }).catch((error) => {
    console.error(`× ${error.message}`)
    console.error('用 --help 查看用法')
    process.exitCode = error instanceof TypeError ? 2 : 1
  })
}
