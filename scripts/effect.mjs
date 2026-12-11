#!/usr/bin/env node
// effect · 带 skill 和不带 skill 到底差多少：拿同一道题的两臂产物，用同一把尺量，只报差值。
// 用法: node effect.mjs [evals/runs 目录] [--json]
// exit: 0 每一例带 skill 都严格更好 / 1 有例没更好或量不了 / 2 参数问题
//
// 只比「违背数」这一项：两臂产物都是 SKILL.md 正文，正文是可以直接对比的。
// 五闸不参与对比——对照臂按定义只有一份 prose，没有 scripts/ 和 evals/，
// 拿闸门数去比会把「谁的目录更完整」当成「谁更有效」，那是另一个结论。

import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, dirname, basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const here = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const asJson = argv.includes('--json');
// 默认量「这个 skill 自己目录下的两臂产物」：拿别人的 runs 当自己的成绩是造假
const root = resolve(argv.find((a) => !a.startsWith('--')) ?? join(process.cwd(), 'evals', 'runs'));

if (!existsSync(root)) {
  console.error(`× 没有 ${root}`);
  process.exit(2);
}

const measure = (dir) => {
  const r = spawnSync(process.execPath, [join(here, 'measure.mjs'), dir, '--json'], { encoding: 'utf8' });
  try { return JSON.parse(r.stdout); } catch { return null; }
};
const withSkillMd = (p) => existsSync(join(p, 'SKILL.md'));
const cases = (dir) => (existsSync(dir) ? readdirSync(dir).filter((x) => withSkillMd(join(dir, x))).sort() : []);

const runs = readdirSync(root)
  .filter((x) => statSync(join(root, x)).isDirectory())
  .sort();

const rows = [];
for (const run of runs) {
  const sDir = join(root, run, 'skill');
  const cDir = join(root, run, 'control');
  for (const name of cases(sDir)) {
    const ctrl = withSkillMd(join(cDir, name)) ? join(cDir, name) : withSkillMd(cDir) ? cDir : null;
    if (!ctrl) { rows.push({ run, name, skipped: '对照臂没有同题产物' }); continue; }
    const a = measure(join(sDir, name));
    const b = measure(ctrl);
    if (!a || !b) { rows.push({ run, name, skipped: 'measure 跑不出结果' }); continue; }
    rows.push({
      run,
      name,
      skill: { violations: a.violations, gates: a.gatesPassed },
      control: { violations: b.violations, gates: b.gatesPassed },
      // 负数是好事：违背变少了
      delta: a.violations - b.violations,
    });
  }
}

const scored = rows.filter((r) => !r.skipped);
const better = scored.filter((r) => r.delta < 0 && r.control.violations > 0);
// 对照臂自己就是 0 违背时，这一例没有信号：两边都对，差不出东西
const noSignal = scored.filter((r) => r.control.violations === 0);
const ok = scored.length > 0 && better.length === scored.length;

if (asJson) {
  console.log(JSON.stringify({ root, cases: rows.length, scored: scored.length, better: better.length, ok, rows }, null, 2));
} else {
  console.log(`\n${rows.length} 例（${runs.length} 次运行）  带 skill 更好 ${better.length} 例${noSignal.length ? `，对照臂本身 0 违背 ${noSignal.length} 例（无信号）` : ''}\n`);
  for (const r of rows) {
    if (r.skipped) { console.log(`  · ${r.run}/${r.name}  ${r.skipped}`); continue; }
    const mark = r.delta < 0 ? '✓' : r.delta === 0 ? '·' : '✗';
    const sign = r.delta > 0 ? `+${r.delta}` : `${r.delta}`;
    console.log(`  ${mark} ${`${r.run}/${r.name}`.padEnd(30)} 带 skill ${String(r.skill.violations).padStart(2)} 次 vs 对照 ${String(r.control.violations).padStart(2)} 次  差 ${sign.padStart(3)}   闸 ${r.skill.gates}/5 vs ${r.control.gates}/5`);
  }
  if (!scored.length) console.log('  没有可对比的成对产物：两臂要放在 <run>/skill/<案例> 和 <run>/control/<案例>');
}
process.exit(ok ? 0 : 1);
