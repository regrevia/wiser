#!/usr/bin/env node
// measure · 双跑盲评的量化端：把一个产出的「违背数」数出来，两边用同一把尺
// 用法: node measure.mjs <skill 目录> [--json]
// exit: 0 无违背 / 1 有违背（条目逐条打印）

import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const target = process.argv[2];
const asJson = process.argv.slice(3).includes('--json');
if (!target) {
  console.error('用法: measure.mjs <skill 目录> [--json]');
  process.exit(2);
}
if (!existsSync(join(target, 'SKILL.md'))) {
  console.error(`× ${target} 下没有 SKILL.md`);
  process.exit(3);
}

const V = [];
const add = (kind, line, detail) => V.push({ kind, line, detail });

// 1. 五闸：直接复用 audit，未过的闸每条算 1 次违背
const here = new URL('.', import.meta.url).pathname;
const audit = spawnSync(process.execPath, [join(here, 'wiser.mjs'), 'audit', target, '--json'], { encoding: 'utf8' });
const a = JSON.parse(audit.stdout || '{}');
for (const c of a.checks ?? []) if (!c.ok) add('gate', null, `${c.id}: ${c.detail}`);

const skill = readFileSync(join(target, 'SKILL.md'), 'utf8');
const fm = skill.match(/^---\n([\s\S]*?)\n---/);
const desc = fm?.[1].match(/^description:\s*(.+)$/m)?.[1] ?? '';
const body = skill.replace(/^---\n[\s\S]*?\n---/, '');
const bodyLines = body.split('\n').map((l, i) => [i + 1, l]);

// 2. 形容词判据：句式词 + 评价词同时出现且不带数字，才算「写成愿望」
//    单看评价词会误伤名词用法（「高级（默认折叠）」是界面位置，不是判据）
const MODAL = /应该|应当|尽量|注意|请|务必|要/;
const ADJ = /优雅|简洁|专业|高级感|合理|清晰|美观|好看|克制|精致/;
const NUM = /\d|≤|≥|必须|不得|禁止|==/;
for (const [n, l] of bodyLines) {
  const t = l.trim();
  if (!t || t.startsWith('#') || t.startsWith('```') || t.startsWith('|')) continue;
  if (MODAL.test(t) && ADJ.test(t) && !NUM.test(t)) add('adjective', n, t.slice(0, 60));
}

// 违背要能点开改：能给行号的一律给行号
const allLines = skill.split('\n');
const lineOf = (needle) => {
  const i = allLines.findIndex((l) => l.includes(needle));
  return i >= 0 ? i + 1 : null;
};

// 3. description 既是路由入口又是广度声明：出现大词算违背
const WIDE = /通用|所有场景|各种场景|各类场景|全流程|一站式|最佳实践|大全/g;
for (const m of desc.match(WIDE) || []) add('wide-description', lineOf(m), `description 出现「${m}」`);

// 4. 触发句：description 必须引一段括号里的原话（用户说「…」时用 / 用于「…」），否则路由键缺失
if (!/[「『"].+?[」』"]/.test(desc)) add('no-trigger', lineOf('description'), `description 没有引用用户原话：${desc.slice(0, 60)}`);

// 5. 检测器必须给得出 exit code：正文要有可直接复制的 node 命令行
if (!/node\s+\S*\.m?js/.test(body)) add('no-run-command', null, '正文没有可复制的 node 命令行');

// 6. eval 对照字段：每条 eval 至少一个对照键
let evalCount = 0;
const ep = join(target, 'evals', 'evals.json');
if (existsSync(ep) && statSync(ep).isFile()) {
  try {
    const j = JSON.parse(readFileSync(ep, 'utf8'));
    const list = Array.isArray(j) ? j : j.evals ?? [];
    evalCount = list.length;
    const CTRL = ['control', 'baseline', 'bad_sample', 'must_absent'];
    list.forEach((e, i) => {
      if (!CTRL.some((k) => k in (e || {}))) add('eval-no-control', null, `eval[${i}] ${e?.id ?? '?'} 缺对照字段`);
    });
  } catch { add('eval-unparsable', null, 'evals.json 解析失败'); }
} else {
  // 有的 skill 用 jsonl 存 case（每行一条）；同样只数条数，不算违背
  const ed = join(target, 'evals');
  if (existsSync(ed) && statSync(ed).isDirectory()) {
    for (const f of readdirSync(ed).filter((x) => x.endsWith('.jsonl') && !/hard/.test(x))) {
      try { evalCount += readFileSync(join(ed, f), 'utf8').split('\n').filter((l) => l.trim()).length; } catch {}
    }
  }
}

// 7. 资产必须存在：正文引用的 references/*.md 要真在
for (const m of body.matchAll(/\]\(([^)]+\.md)\)/g)) {
  if (!existsSync(join(target, m[1]))) add('dead-link', lineOf(m[1]), `正文链接指向不存在的 ${m[1]}`);
}

const out = { target, violations: V.length, gatesPassed: a.pass ?? null, evalCount, items: V };
if (asJson) console.log(JSON.stringify(out, null, 2));
else {
  console.log(`\n${target}  违背 ${V.length} 次 / 五闸过 ${a.pass ?? '?'} / eval ${evalCount} 条\n`);
  for (const v of V) console.log(`  ✗ ${v.kind.padEnd(16)} ${v.line ? `L${v.line} ` : ''}${v.detail}`);
}
process.exit(V.length ? 1 : 0);
