#!/usr/bin/env node
// score · 一个 skill「好不好」的四条可测轴，各自给数、各自有门槛，不合成一个总分。
//   结构  五闸过几条（wiser.mjs audit）
//   克制  还剩几次违背（measure.mjs）
//   触发  该想起它的时候想不想得起来（trigger.mjs，需要同类 skill 一起量）
//   判别  检测器抓不抓得住已知缺陷（mutate.mjs）
// 五轴独立：合成一个分会让「哪一轴弱」消失，而强弱的判断恰恰在那一轴上。
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, dirname, basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const here = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const asJson = argv.includes('--json');
const peersIdx = argv.indexOf('--peers');
const peers = peersIdx >= 0 ? argv[peersIdx + 1] : null;
const target = argv.find((a, i) => !a.startsWith('--') && (peersIdx < 0 || i !== peersIdx + 1));

if (!target) {
  console.error('用法: node scripts/score.mjs <skill 目录> [--peers <同级 skill 目录>] [--json]');
  console.error('退出码: 0 四轴全过 / 1 有轴未过 / 2 参数问题');
  process.exit(2);
}
if (!existsSync(join(target, 'SKILL.md'))) {
  console.error(`× ${target} 下没有 SKILL.md`);
  process.exit(2);
}

const call = (script, args) => {
  const r = spawnSync(process.execPath, [join(here, script), ...args], { encoding: 'utf8' });
  let json = null;
  try { json = JSON.parse(r.stdout); } catch {}
  return { code: r.status, json, text: r.stdout || r.stderr || '' };
};

// 轴 1+2：结构、克制
const audit = call('wiser.mjs', ['audit', target, '--json']);
const measure = call('measure.mjs', [target, '--json']);

// 轴 3：触发。把目标和同级目录放在一起量，看 prompt 会不会被别的 skill 抢走
const pool = [target];
// 同名目录是同一个 skill 的另一份拷贝（仓库 + ~/.dsh/skills 各一份），只算一次
const skillName = (d) => {
  try {
    const head = readFileSync(join(d, 'SKILL.md'), 'utf8').split('\n---\n')[0];
    return head.match(/^name:\s*(.+)$/m)?.[1]?.trim().replace(/^["']|["']$/g, '') || basename(resolve(d));
  } catch { return basename(resolve(d)); }
};
const seen = new Set([resolve(target)]);
// 同一个 skill 换目录（仓库 / ~/.dsh/skills / node_modules 里的 tarball）还是同一个，按 SKILL.md 的 name 去重
const seenName = new Set([skillName(target)]);
const addDir = (d) => {
  const r = resolve(d);
  // 同级目录里常包含目标自己：重复进来会把同一条 prompt 数两遍，命中率跟着变形
  if (seen.has(r) || !existsSync(join(r, 'SKILL.md')) || seenName.has(skillName(r))) return;
  seen.add(r);
  seenName.add(skillName(r));
  pool.push(d);
};
if (peers && existsSync(peers)) {
  const p = resolve(peers);
  if (existsSync(join(p, 'SKILL.md'))) addDir(p);
  else for (const x of readdirSync(p)) { const d = join(p, x); if (statSync(d).isDirectory()) addDir(d); }
}
const trigger = pool.length > 1 ? call('trigger.mjs', [...pool, '--json']) : { code: null, json: null, text: '' };
const selfName = skillName(target);
// 池子整体命中率里有别人的分，只有「自己那些 prompt 全对」才是它的触发成绩
const ownRow = trigger.json?.owners?.find((o) => o.name === selfName) ?? null;
const mine = Boolean(ownRow && ownRow.samples > 0);
const ownMisses = trigger.json ? trigger.json.misses.filter((m) => m.owner === selfName) : [];

// 轴 4：判别
const mutate = call('mutate.mjs', [target, '--json']);

// 轴 5：效果。要成对产物（带 skill / 不带 skill 同题各一份），没有就量不了，不算过
const effect = call('effect.mjs', [join(target, 'evals', 'runs'), '--json']);

const axes = [
  {
    id: '结构',
    value: audit.json?.pass ?? null,
    of: audit.json?.total ?? 5,
    ok: (audit.json?.pass ?? 0) === (audit.json?.total ?? 5),
    threshold: '五闸全过',
    note: (audit.json?.checks ?? []).filter((c) => !c.ok).map((c) => c.id).join('、') || '无缺口',
  },
  {
    id: '克制',
    value: measure.json?.violations ?? null,
    of: null,
    ok: (measure.json?.violations ?? 1) === 0,
    threshold: '0 次违背',
    note: `eval ${measure.json?.evalCount ?? '?'} 条`,
  },
  {
    id: '触发',
    // 显示的是「自己那几条 prompt 的中率」，不是池子整体率：整体率会被别人的好坏带偏
    value: mine ? Math.round((ownRow.hit / ownRow.samples) * 100) : null,
    of: 100,
    // 只看自己那几条：池子里别的 skill 写得好不好不是它的成绩
    ok: mine ? ownMisses.length === 0 : null,
    threshold: '自己那几条 prompt 一条不错',
    // 没有 eval prompt 就没有「该想起我」的样本：整体命中率是别人贡献的，不能算它的成绩
    note: !trigger.json
      ? '没给 --peers，量不了被别的 skill 抢占的情况'
      : !mine
        ? `自己那几条不是用户原话（evals 里只有 intent 字段或没有 eval），触发量不了；池子 ${trigger.json.skill_count} 个 skill / ${trigger.json.samples} 条 prompt 全是别人的`
        : `自己 ${ownRow.hit}/${ownRow.samples} 中，错 ${ownMisses.length} 条；池子整体 ${Math.round(trigger.json.rate * 100)}%（${trigger.json.skill_count} 个 skill / ${trigger.json.samples} 条）`,
  },
  {
    id: '效果',
    value: effect.json?.scored ? Math.round((effect.json.better / effect.json.scored) * 100) : null,
    of: 100,
    ok: effect.json ? effect.json.ok === true : null,
    threshold: '每一例带 skill 都严格更好',
    note: effect.json?.scored
      ? `${effect.json.scored} 例成对产物，更好 ${effect.json.better} 例`
      : existsSync(join(target, 'evals', 'runs'))
        ? 'evals/runs 下没有成对的 skill/control 产物'
        : '这个 skill 目录没有 evals/runs，效果量不了',
  },
  {
    id: '判别',
    value: mutate.json ? Math.round((mutate.json.caught / mutate.json.total) * 100) : null,
    of: 100,
    ok: mutate.json ? mutate.json.caught === mutate.json.total : null,
    threshold: '注入的缺陷全抓到',
    note: mutate.json ? `${mutate.json.caught}/${mutate.json.total}` : mutate.text.slice(0, 80),
  },
];

const verdict = axes.every((a) => a.ok === true) ? 'Main（五轴全过）' : axes.some((a) => a.ok === false) ? 'Baby（有轴未过）' : '…（有轴量不了）';

if (asJson) {
  console.log(JSON.stringify({ target, verdict, axes }, null, 2));
} else {
  console.log(`\n${basename(resolve(target))}  ${verdict}\n`);
  for (const a of axes) {
    const mark = a.ok === true ? '✓' : a.ok === false ? '✗' : '·';
    const val = a.value === null ? '—' : a.id === '结构' ? `${a.value}/${a.of}` : a.id === '克制' ? `${a.value} 次` : `${a.value}%`;
    console.log(`  ${mark} ${a.id}  ${val.padEnd(8)} 门槛 ${a.threshold}  ${a.note}`);
  }
}
process.exit(axes.every((a) => a.ok === true) ? 0 : 1);
