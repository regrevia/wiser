#!/usr/bin/env node
import { existsSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { buildConstraint, renderConstraint } from '../lib/constraints.js'
import { readJsonInput, writeFileAtomic } from '../lib/io.js'

const USAGE = `wiser-promote：把已经审阅的决定渲染成约束卡，原始会话不进入卡片

用法：
  wiser-promote --decision <json|-> --evidence <distill/evidence.json>
                [--out <目录或 .md 文件>] [--write] [--approved]

不写 --write 时只预览。
写草稿只用 --write；用户明确批准后才同时使用 --approved --write。
已存在的卡不会覆盖。单次 workflow 必须先获得独立会话证据，或用新会话验证。
退出码：0 完成 / 2 决定、证据或参数无效。
`

function options(argv) {
  const config = {}
  const values = new Map([['--decision', 'decision'], ['--evidence', 'evidence'], ['--out', 'out']])
  const flags = new Map([['--write', 'write'], ['--approved', 'approved'], ['--help', 'help']])
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (values.has(arg)) {
      const value = argv[++index]
      if (!value || (value.startsWith('--') && value !== '-')) throw new TypeError(`${arg} 缺参数`)
      config[values.get(arg)] = value
    } else if (flags.has(arg)) config[flags.get(arg)] = true
    else throw new TypeError(`未知参数 ${arg}`)
  }
  if (!config.help && (!config.decision || !config.evidence)) throw new TypeError('必须提供 --decision 与 --evidence')
  if (config.write && !config.out) throw new TypeError('--write 必须同时指定 --out')
  return config
}

const inside = (parent, child) => {
  const rel = relative(parent, child)
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
}

export async function promote(argv = process.argv.slice(2)) {
  const config = options(argv)
  if (config.help) { console.log(USAGE); return null }
  const [decision, evidence] = await Promise.all([
    readJsonInput(config.decision),
    readJsonInput(config.evidence),
  ])
  const card = buildConstraint(decision, evidence, { approved: Boolean(config.approved) })
  const markdown = renderConstraint(card)
  let file = null
  if (config.out) {
    if (card.status === 'draft' && basename(config.out).toLowerCase() === 'skill.md') {
      throw new TypeError('未批准草稿不能写入 SKILL.md 或宿主 skill 生效位置；请使用私有 .draft.md')
    }
    file = card.status === 'draft'
      ? config.out.endsWith('.draft.md') ? resolve(config.out) : join(resolve(config.out), `${card.name}.draft.md`)
      : config.out.endsWith('.md') ? resolve(config.out)
        : card.type === 'workflow' ? join(resolve(config.out), card.name, 'SKILL.md')
          : join(resolve(config.out), `${card.name}.md`)
    if (config.approved && inside(dirname(resolve(config.evidence)), file)) {
      throw new TypeError('批准的约束不能藏在私有证据目录里；请显式选择项目、用户或 skill 的约束目录')
    }
    if (config.write && existsSync(file)) throw new TypeError(`${file} 已存在；不要覆盖历史判断，请开新版本`)
  }
  if (config.write) {
    writeFileAtomic(file, markdown, { overwrite: false })
    console.log(`已写入 ${card.status} 约束卡：${file}`)
  } else {
    console.log(markdown)
    console.log(`预览：没有写文件。${config.approved ? '已要求 approved，仍需 --write 才落盘。' : '仍是 draft；获得用户明确批准后再加 --approved。'}`)
  }
  if (card.verification.status === 'unverified') {
    console.log('验证：unverified。请在没有用于蒸馏的新会话中验证；接受反馈不等于已经验证。')
  }
  return card
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  promote().catch((error) => {
    console.error(`× ${error.message}`)
    console.error('用 --help 查看用法')
    process.exitCode = 2
  })
}
