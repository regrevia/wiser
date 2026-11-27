#!/usr/bin/env node
// 判别力：检测器不报错不等于它有用——把一个合格的 skill 逐个注进已知缺陷，
// 看它到底抓不抓得住。抓不住的那条规则就是摆设。
// 每个变异：复制到临时目录 → 改一处 → 跑 audit/measure → 期望的规则有没有出现。
import { mkdtempSync, cpSync, readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const here = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const asJson = argv.includes('--json');
const target = argv.find((a) => !a.startsWith('--'));

if (!target) {
  console.error('用法: node scripts/mutate.mjs <skill 目录> [--json]');
  console.error('退出码: 0 全部抓到 / 1 有漏抓 / 2 参数或目录问题 / 3 基准本身不合格');
  process.exit(2);
}
if (!existsSync(join(target, 'SKILL.md'))) {
  console.error(`× ${target} 下没有 SKILL.md`);
  process.exit(3);
}

const read = (d) => readFileSync(join(d, 'SKILL.md'), 'utf8');

// 每条变异：名字、怎么改、改完期望哪个规则开口
const MUTATIONS = [
  {
    id: 'wish-criteria',
    expect: 'adjective',
    apply: (s) => s.replace(/\n\n/, '\n\n界面应该优雅简洁，注意保持美观，让用户看着舒服。\n\n'),
  },
  {
    id: 'wide-description',
    expect: 'wide-description',
    apply: (s) => s.replace(/^description: (.+)$/m, 'description: $1 适用于所有场景，是最佳实践。'),
  },
  {
    id: 'no-trigger',
    expect: 'no-trigger',
    apply: (s) => s.replace(/^description: [\s\S]*?$/m, 'description: 处理各种 skill 相关的事务。'),
  },
  {
    id: 'dead-link',
    expect: 'dead-link',
    apply: (s) => s.replace(/\n\n/, '\n\n详见 [规范](references/definitely-not-here.md)。\n\n'),
  },
  {
    id: 'no-run-command',
    expect: 'no-run-command',
    apply: (s) => s.replace(/node\s+\S*\.m?js/g, 'npx-run-it'),
  },
  {
    id: 'gate-judgeable',
    expect: 'gate',
    // 把带数字/二值的行全换成愿望句：判据从 16 条掉到 0 条，只能靠密度线或条数线过闸
    apply: (s) =>
      s
        .split('\n')
        .filter((l) => !/(\d+\s*(ms|s|px|%|pt|档|条|行|次|帧|rem|em|位|秒|分钟))|必须|不得|禁止|≤|≥|==/.test(l))
        .join('\n'),
  },
  {
    id: 'two-flows',
    expect: 'gate',
    apply: (s) => s + '\n\n## 另一条完全不同的流程\n\n## 第三条流程\n\n## 第四条流程\n',
  },
];

const run = (dir) => {
  const m = spawnSync(process.execPath, [join(here, 'measure.mjs'), dir, '--json'], { encoding: 'utf8' });
  try { return JSON.parse(m.stdout || '{}'); } catch { return { items: [] }; }
};

const base = run(target);
const baseViolations = base.violations ?? 0;
const baseGates = base.gatesPassed ?? 0;
if (baseViolations !== 0 || baseGates < 3) {
  console.error(`× ${target} 本身不合格（违背 ${baseViolations} 次 / 五闸过 ${baseGates}），先修好再验检测器`);
  process.exit(3);
}

const rows = MUTATIONS.map((m) => {
  const tmp = mkdtempSync(join(tmpdir(), 'wiser-mut-'));
  try {
    cpSync(target, tmp, { recursive: true, dereference: true });
    const before = read(tmp);
    const after = m.apply(before);
    // 变异没改到东西，说明规则原文变了，这条验不了——报出来，不静默算过
    if (after === before) return { id: m.id, expect: m.expect, caught: false, note: '变异没生效（锚点没命中）' };
    writeFileSync(join(tmp, 'SKILL.md'), after);
    const r = run(tmp);
    const kinds = [...new Set((r.items ?? []).map((v) => v.kind))];
    return { id: m.id, expect: m.expect, caught: kinds.includes(m.expect), kinds, delta: (r.violations ?? 0) - baseViolations };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

const caught = rows.filter((r) => r.caught).length;
if (asJson) {
  console.log(JSON.stringify({ target, baseViolations, baselineGates: baseGates, total: rows.length, caught, rows }, null, 2));
} else {
  console.log(`\n${target}  基准 违背 ${baseViolations} / 五闸过 ${baseGates}`);
  console.log(`注入 ${rows.length} 个已知缺陷  抓到 ${caught} 个 = ${Math.round((caught / rows.length) * 100)}%`);
  for (const r of rows) {
    console.log(`  ${r.caught ? '✓' : '✗'} ${r.id.padEnd(17)} 期望 ${r.expect}${r.caught ? '' : `  实际 [${(r.kinds || []).join(', ') || '无'} ]${r.note ? '  ' + r.note : ''}`}`);
  }
}
process.exit(caught === rows.length ? 0 : 1);
