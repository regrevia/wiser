import { createReadStream, existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { basename, join } from 'node:path'
import { homedir } from 'node:os'
import { createZstdDecompress, zstdDecompressSync } from 'node:zlib'

export const SOURCE_NAMES = ['claude', 'codex', 'dsh']
const MAX_ACTION_LENGTH = 1200

const directoryEntries = (dir) => {
  try {
    return readdirSync(dir, { withFileTypes: true })
  } catch {
    return []
  }
}

const fileStat = (file) => {
  try {
    return statSync(file)
  } catch {
    return null
  }
}

const clip = (value, max = MAX_ACTION_LENGTH) => String(value ?? '').slice(0, max)

const action = (part) => {
  const name = part.name ?? part.tool_name ?? part.call_id
  if (!name) return null
  const input = part.input ?? part.arguments ?? part.action ?? ''
  let detail = input
  if (typeof input !== 'string') {
    try { detail = JSON.stringify(input) } catch { detail = '' }
  }
  return { name: clip(name, 120), input: clip(detail) }
}

/** Split authored text from tool actions. Tool-result blocks are not user instructions. */
export const messageParts = (content) => {
  if (typeof content === 'string') return { text: content, actions: [] }
  if (content && typeof content === 'object' && content.content) return messageParts(content.content)
  if (!Array.isArray(content)) content = [content]
  if (!Array.isArray(content)) return { text: '', actions: [] }
  const texts = []
  const actions = []
  for (const part of content) {
    if (typeof part === 'string') texts.push(part)
    if (!part || typeof part !== 'object') continue
    if (typeof part.text === 'string' && (!part.type || ['text', 'input_text', 'output_text'].includes(part.type))) {
      texts.push(part.text)
    }
    if (['tool_use', 'function_call', 'local_shell_call', 'custom_tool_call'].includes(part.type) || part.tool_name) {
      const item = action(part)
      if (item) actions.push(item)
    }
  }
  return { text: texts.filter(Boolean).join('\n'), actions }
}

const lineJson = (file, { decompress = false, onWarning = () => {} } = {}) => {
  const issues = []
  let raw
  try {
    const buf = readFileSync(file)
    raw = decompress ? zstdDecompressSync(buf).toString('utf8') : buf.toString('utf8')
  } catch (error) {
    const issue = `${file}: ${error.message}`
    issues.push(issue)
    onWarning(issue)
    return Object.defineProperty([], 'issues', { value: issues })
  }
  const records = []
  for (const [index, line] of raw.split('\n').entries()) {
    if (!line.trim()) continue
    try { records.push(JSON.parse(line)) } catch {
      const issue = `${file}:${index + 1}: invalid JSON`
      issues.push(issue)
      onWarning(issue)
    }
  }
  return Object.defineProperty(records, 'issues', { value: issues })
}

/** Read only through the first decompressed newline instead of decompressing the whole log. */
const headLine = (file) => new Promise((resolve) => {
  let buffer = ''
  let finished = false
  const unzip = createZstdDecompress()
  const input = createReadStream(file)
  const finish = (value) => {
    if (finished) return
    finished = true
    input.destroy()
    unzip.destroy()
    resolve(value)
  }
  input.on('error', () => finish(''))
  unzip.on('error', () => finish(''))
  unzip.on('data', (chunk) => {
    buffer += chunk.toString('utf8')
    const index = buffer.indexOf('\n')
    if (index >= 0) finish(buffer.slice(0, index))
  })
  unzip.on('end', () => finish(buffer.split('\n')[0]))
  input.pipe(unzip)
})

const claudeTurns = (session) => session.records.flatMap((record, index) => {
  if (record.isMeta || record.toolUseResult || !['user', 'assistant'].includes(record.type)) return []
  const parts = messageParts(record.message?.content ?? record.content)
  if (!parts.text && !parts.actions.length) return []
  return [{ role: record.type, text: parts.text, actions: parts.actions, index, at: record.timestamp ?? null }]
})

const codexTurns = (session) => session.records.flatMap((record, index) => {
  if (record.type !== 'response_item' || !record.payload) return []
  const payload = record.payload
  if (payload.type === 'message' && ['user', 'assistant'].includes(payload.role)) {
    const parts = messageParts(payload.content)
    return parts.text || parts.actions.length
      ? [{ role: payload.role, text: parts.text, actions: parts.actions, index, at: record.timestamp ?? null }]
      : []
  }
  if (['function_call', 'local_shell_call', 'custom_tool_call'].includes(payload.type)) {
    const item = action(payload)
    return item ? [{ role: 'assistant', text: '', actions: [item], index, at: record.timestamp ?? null }] : []
  }
  return []
})

const dshTurns = (session, onWarning = () => {}) => {
  const records = lineJson(session.file, { decompress: true, onWarning })
  if (!records.length && records.issues.length) throw new Error(records.issues[0])
  return records.flatMap((record, index) => {
  if (!['user/message', 'assistant/message'].includes(record.type)) return []
  const parts = messageParts(record.data?.message?.content ?? record.data?.content ?? '')
  if (!parts.text && !parts.actions.length) return []
  return [{
    role: record.type.startsWith('user') ? 'user' : 'assistant',
    text: parts.text,
    actions: parts.actions,
    index,
    at: record.createdAt ?? record.timestamp ?? null,
  }]
  })
}

const makeAdapters = (home, onWarning) => ({
  claude: {
    async list() {
      const root = join(home, '.claude', 'projects')
      const sessions = []
      for (const project of directoryEntries(root)) {
        if (!project.isDirectory()) continue
        for (const entry of directoryEntries(join(root, project.name))) {
          if (!entry.isFile() || !entry.name.endsWith('.jsonl')) continue
          const file = join(root, project.name, entry.name)
          const records = lineJson(file, { onWarning })
          if (!records.length && !records.issues.length) continue
          const stat = fileStat(file)
          sessions.push({
            agent: 'claude', id: basename(file, '.jsonl'), file,
            cwd: records.find((r) => typeof r.cwd === 'string')?.cwd ?? null,
            at: Date.parse(records.find((r) => r.timestamp)?.timestamp ?? '') || stat?.mtimeMs || 0,
            size: stat?.size ?? 0, mtimeMs: stat?.mtimeMs ?? 0, records,
            readError: records.length === 0 ? records.issues[0] : null,
          })
        }
      }
      return sessions
    },
    turns: claudeTurns,
  },
  codex: {
    async list() {
      const root = join(home, '.codex', 'sessions')
      const files = []
      const walk = (dir) => {
        for (const entry of directoryEntries(dir)) {
          const file = join(dir, entry.name)
          if (entry.isDirectory()) walk(file)
          else if (entry.isFile() && entry.name.endsWith('.jsonl')) files.push(file)
        }
      }
      walk(root)
      return files.flatMap((file) => {
        const records = lineJson(file, { onWarning })
        if (!records.length && !records.issues.length) return []
        const meta = records.find((r) => r.type === 'session_meta')?.payload ?? {}
        const stat = fileStat(file)
        return [{
          agent: 'codex', id: meta.session_id ?? basename(file, '.jsonl'), file,
          cwd: meta.cwd ?? null, at: Date.parse(meta.timestamp ?? '') || stat?.mtimeMs || 0,
          size: stat?.size ?? 0, mtimeMs: stat?.mtimeMs ?? 0, records,
          readError: records.length === 0 ? records.issues[0] : null,
        }]
      })
    },
    turns: codexTurns,
  },
  dsh: {
    async list() {
      const root = join(home, '.dsh', 'sessions')
      const sessions = []
      for (const workspace of directoryEntries(root)) {
        if (!workspace.isDirectory()) continue
        for (const entry of directoryEntries(join(root, workspace.name))) {
          if (!entry.isDirectory()) continue
          const file = join(root, workspace.name, entry.name, 'session.v4.jsonl.zstd')
          if (!existsSync(file)) continue
          const stat = fileStat(file)
          try {
            const head = JSON.parse(await headLine(file))
            sessions.push({
              agent: 'dsh', id: head.id ?? entry.name, file, cwd: head.cwd ?? null,
              at: (typeof head.createdAt === 'number' ? head.createdAt : Date.parse(head.createdAt ?? '')) || stat?.mtimeMs || 0,
              size: stat?.size ?? 0, mtimeMs: stat?.mtimeMs ?? 0, head,
            })
          } catch (error) {
            const issue = `${file}: missing or invalid session header (${error.message})`
            onWarning(issue)
            sessions.push({
              agent: 'dsh', id: entry.name, file, cwd: null,
              at: stat?.mtimeMs ?? 0, size: stat?.size ?? 0, mtimeMs: stat?.mtimeMs ?? 0,
              readError: issue,
            })
          }
        }
      }
      return sessions
    },
    turns: (session) => dshTurns(session, onWarning),
  },
})

/**
 * List local sessions without sending their content anywhere.
 * Each returned session has a lazy read() method for normalized turns.
 */
export async function loadSessions({ from = 'auto', home = homedir(), onWarning = () => {} } = {}) {
  const names = from === 'auto' ? SOURCE_NAMES : [from]
  if (names.some((name) => !SOURCE_NAMES.includes(name))) {
    throw new Error(`未知来源 ${from}，可选：${SOURCE_NAMES.join(' / ')} 或 auto`)
  }
  const adapters = makeAdapters(home, onWarning)
  const sessions = []
  for (const name of names) {
    const adapter = adapters[name]
    for (const session of await adapter.list()) {
      sessions.push({
        ...session,
        read: () => {
          if (session.readError) throw new Error(session.readError)
          return adapter.turns(session)
        },
      })
    }
  }
  return sessions
}
