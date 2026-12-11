import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { zstdCompressSync } from 'node:zlib'

const write = (file, content) => {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, content)
}
const user = (cwd, index, content) => ({
  type: 'user', cwd, timestamp: `2026-12-01T09:${String(index).padStart(2, '0')}:00Z`,
  message: { role: 'user', content },
})
const assistant = (cwd, index, content, actions = []) => ({
  type: 'assistant', cwd, timestamp: `2026-12-01T09:${String(index).padStart(2, '0')}:30Z`,
  message: { role: 'assistant', content: [{ type: 'text', text: content }, ...actions] },
})
const claude = (home, id, cwd, records) => write(
  join(home, '.claude', 'projects', 'demo', `${id}.jsonl`),
  records.map((record) => JSON.stringify({ cwd, ...record })).join('\n') + '\n',
)
const codexMessages = (id, cwd, messages) => [
  { type: 'session_meta', payload: { session_id: id, cwd, timestamp: '2026-12-02T09:00:00Z' } },
  ...messages.map(([role, content], index) => ({
    type: 'response_item', payload: {
      type: 'message', role,
      content: [{ type: role === 'user' ? 'input_text' : 'output_text', text: content }],
    },
    timestamp: `2026-12-02T09:${String(index + 1).padStart(2, '0')}:00Z`,
  })),
]

export function makeHistory(home, workspace, otherWorkspace) {
  claude(home, 'claude-correction', workspace, [
    user(workspace, 0, '给已有后台表格页增加导出，task@example.com'),
    assistant(workspace, 1, '我添加了欢迎语和三项功能说明。', [
      { type: 'tool_use', name: 'Edit', input: { file_path: '/Users/alice/private/table.tsx' } },
    ]),
    user(workspace, 2, '不对，后台表格不要欢迎语，以后这类页面都别加解释。sk-abcdefghijkl'),
    assistant(workspace, 3, '已删掉欢迎语和解释，只保留导出操作。'),
    user(workspace, 4, '可以，继续'),
    { type: 'user', toolUseResult: { output: '不对，这个工具结果不是用户指令' },
      message: { content: [{ type: 'tool_result', content: '不对，这个工具结果不是用户指令' }] } },
  ])
  claude(home, 'normal-iteration', workspace, [
    user(workspace, 0, '把这个按钮改成蓝色'),
    assistant(workspace, 1, '已经改为蓝色。'),
    user(workspace, 2, '继续，把标题再缩短一点'),
    assistant(workspace, 3, '标题已缩短。'),
  ])
  claude(home, 'other-correction', otherWorkspace, [
    user(otherWorkspace, 0, '做一个管理后台首页'),
    assistant(otherWorkspace, 1, '我放了一大段产品使用教程。'),
    user(otherWorkspace, 2, '这个方向不对，这是管理后台，不要教程文案，以后直接进入数据和操作。'),
    assistant(otherWorkspace, 3, '已经换成数据和操作入口。'),
    user(otherWorkspace, 4, '好了'),
  ])
  write(
    join(home, '.codex', 'sessions', '2026', '12', '02', 'rollout-query.jsonl'),
    codexMessages('codex-correction', workspace, [
      ['user', '增加一个报表查询'],
      ['assistant', '我实现了每天定时生成的报表。'],
      ['user', '错了，我要的是即席查询，不是定时报表，别把两个需求混在一起。'],
      ['assistant', '已改成直接输入条件并立即查询。'],
      ['user', '对了，谢谢'],
    ]).map((record) => JSON.stringify(record)).join('\n') + '\n',
  )
  const dsh = [
    { id: 'dsh-correction', cwd: workspace, createdAt: '2026-12-03T09:00:00Z' },
    { type: 'user/message', data: { content: '帮我整理一个数据表格' } },
    { type: 'assistant/message', data: { content: '我会生成一张很大的介绍卡片。' } },
    { type: 'user/message', data: { content: '不需要介绍卡片，删掉，太多了，保留表格。' } },
    { type: 'assistant/message', data: { content: '已删除，只保留表格。' } },
    { type: 'user/message', data: { content: '好了' } },
  ].map((record) => JSON.stringify(record)).join('\n') + '\n'
  write(
    join(home, '.dsh', 'sessions', 'demo', 'session-dsh', 'session.v4.jsonl.zstd'),
    zstdCompressSync(Buffer.from(dsh)),
  )
}

export const evidenceFixture = (events) => ({
  schema_version: 'wiser.corrections.v1',
  events: events.map((event) => ({
    id: event.id,
    source: {
      agent: event.agent ?? 'claude', session_id: event.session,
      workspace: event.workspace, turn: 2, at: '2026-12-01T09:02:00Z',
    },
    user_correction: { text: '原始纠正不会进入约束卡' },
    ...event,
  })),
})
