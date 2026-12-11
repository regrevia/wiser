#!/usr/bin/env node
// wiser · 约束沉淀器：判一条流程沉淀得够不够格发布
// 用法:
//   node wiser.mjs distill [--workspace <目录> | --session <id>] [--out <私有目录>]
//   node wiser.mjs promote --decision <json> --evidence <evidence.json> [--approved --write --out <目录>]
//   node wiser.mjs audit <skill 目录> [--json]
//   node wiser.mjs new <目录> <name>                生成骨架
//   node wiser.mjs add "<流程>" [--trigger "原话"] [--dir <目录> --write]   从原话生 description
//   node wiser.mjs freeze <技能目录> [--note "…"]     整份存进 versions/vN/ 并升 version
//   node wiser.mjs import [--workspace <目录>] …      数本地会话记录里「同一件事说过 ≥2 次」的流程（不给 --workspace 就量当前目录）
// exit: 0 五项静态结构声明齐全 / 1 部分齐全 / 2 少量匹配 / 3 路径不对（均非发布认证）

import { readFileSync, readdirSync, statSync, existsSync, mkdirSync, mkdtempSync, writeFileSync, renameSync, rmSync } from 'node:fs';
import { join, basename, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { copyTree } from '../lib/fs-tree.js';

const [cmd, target, ...rest] = process.argv.slice(2);
const asJson = rest.includes('--json');

if (cmd === 'distill' || cmd === 'promote') {
  const argv = [target, ...rest].filter((a) => typeof a === 'string');
  const r = spawnSync(process.execPath, [
    fileURLToPath(new URL(`./${cmd}.mjs`, import.meta.url)), ...argv,
  ], { stdio: 'inherit' });
  process.exit(r.status ?? 1);
}

if (cmd === 'import') {
  // 目录作用域写死成「你正站的地方」：不给 --workspace/--session/--list-workspaces/--stores 就量 cwd，
  // 不让人靠记忆手打一条长路径，也不悄悄扫全盘。
  const scoped = [target, ...rest].filter((a) => typeof a === 'string');  // target 也是第一个旗标位
  const hasScope = scoped.some((a) => /^--(workspace|session|list-workspaces|stores|help)$/.test(a));
  const argv = hasScope ? scoped : ['--workspace', process.cwd(), ...scoped];
  const r = spawnSync(process.execPath, [fileURLToPath(new URL('./import.mjs', import.meta.url)), ...argv], { stdio: 'inherit' });
  process.exit(r.status ?? 1);
}

if (cmd === 'new') {
  const dir = target, name = rest.find((a) => !a.startsWith('--'));
  if (!dir || !name) {
    console.error('用法: wiser.mjs new <目录> <name>');
    process.exit(2);
  }
  for (const d of ['references', 'scripts', 'evals', 'library']) mkdirSync(join(dir, d), { recursive: true });
  writeFileSync(join(dir, 'SKILL.md'), `---
name: ${name}
description: 待填——这条流程做什么，用户说什么话时该用（照着真实说过的话写，别概括成类别）
---

# ${name}

## 硬闸门

\`\`\`bash
node ${join(dir, 'scripts', 'check.mjs')} <目标>
\`\`\`

## 判据

| 判据 | 触发条件 | 阈值 | 反例 |
|---|---|---|---|

## 资产

## 反模式
`);
  writeFileSync(join(dir, 'scripts', 'check.mjs'), `#!/usr/bin/env node
// 每条能机械判的判据写成这里，违反就 exit 1，命中项打印行号
`);
  writeFileSync(join(dir, 'evals', 'evals.json'), JSON.stringify({
    how_to_run: '同一 prompt 两份：带 skill / 不带 skill；同模型同输入；产出用同一检测器量违背数；再随机打乱标签盲评',
    evals: [{
      id: 'flow-happy-path',
      prompt: '待填：这条流程最典型的一次请求',
      check: '待填：产出里必须成立的判据',
      control: '不带 skill 时通常会怎么答（写你自己预判的基线，别写「效果更差」）',
      expect: 'audit 通过数 ≥4/5，或检测器 exit 0',
      bad_sample: '待填：一句反例，带上最常见的错法',
    }],
  }, null, 2));
  writeFileSync(join(dir, 'library', 'assets.json'), JSON.stringify([], null, 2));
  console.log(`已生成骨架: ${dir}`);
  process.exit(0);
}

// add：从用户原话生成 description 的触发句，不替用户抠字
// 用法: node wiser.mjs add "<流程一句话>" [--trigger "用户原话"] [--dir <skill 目录>] [--write]
if (cmd === 'add') {
  const opt = (k) => { const i = rest.indexOf(k); return i >= 0 ? (rest[i + 1] ?? '') : undefined; };
  const flow = (target || '').trim();
  const trigger = (opt('--trigger') ?? '').trim();
  const dir = opt('--dir');
  const write = rest.includes('--write');
  if (!flow) {
    console.error('用法: wiser.mjs add "<流程一句话>" [--trigger "用户原话"] [--dir <skill 目录>] [--write]');
    process.exit(2);
  }
  const WIDE = /通用|所有场景|各种场景|各类场景|全流程|一站式|最佳实践|大全/;
  // 取原话里的半句指令：截到第一个逗号/句号，超 30 字再截断，不去改写措辞
  const clause = (s) => s.replace(/^[「『"'\s]+|[」』"'\s]+$/g, '').split(/[，,。；;！!？?]/)[0].trim().slice(0, 30);
  const picked = trigger ? clause(trigger) : '';
  const desc = picked
    ? `用户说「${picked}」时用：${flow}。`
    : `${flow}。用于「以后都按这个来」这类明确要求复用同一条流程时。`;
  const problems = [];
  if (WIDE.test(flow)) problems.push(`流程名出现大词：${flow.match(new RegExp(WIDE, 'g')).join('、')}——拆成一条具体流程`);
  if (!picked) problems.push('没给 --trigger：触发句退回套话，用户原话里的那半句指令才是路由键');
  if (/[，。]{2,}/.test(flow)) problems.push('流程名里有标点堆叠，写一句动作就行');
  const out = { flow, trigger: picked || null, description: desc, problems };
  if (write && dir) {
    const sp = join(dir, 'SKILL.md');
    if (problems.length) {
      console.error(`拒绝写入：${problems.join('；')}`);
      process.exit(1);
    }
    if (!existsSync(sp)) {
      console.error(`× ${dir} 下没有 SKILL.md——先 wiser.mjs new <目录> <name>`);
      process.exit(3);
    }
    const src = readFileSync(sp, 'utf8');
    const next = src.replace(/^description:.*$/m, `description: ${desc}`);
    writeFileSync(sp, next);
    console.log(`已写入 description: ${desc}`);
    process.exit(0);
  }
  console.log(asJson ? JSON.stringify(out, null, 2) : `description: ${desc}${problems.length ? `\n问题: ${problems.join('；')}` : ''}`);
  process.exit(problems.length ? 1 : 0);
}

// freeze：批准即冻结。把当前内容整份存进 versions/vN/，再升 frontmatter 的 version
// 用法: node wiser.mjs freeze <skill 目录> [--note "这一版改了什么"]
if (cmd === 'freeze') {
  const dir = target;
  const opt = (k) => { const i = rest.indexOf(k); return i >= 0 ? (rest[i + 1] ?? '') : undefined; };
  if (!dir || !existsSync(join(dir, 'SKILL.md'))) {
    console.error(`× ${dir ?? '(空)'} 下没有 SKILL.md——冻结的是内容，不是目录名`);
    process.exit(3);
  }
  const sp = join(dir, 'SKILL.md');
  const src = readFileSync(sp, 'utf8');
  // 语义：freeze 存的是「刚批准的这一版」，SKILL.md 的 version 与最新冻结版一致
  // 没有 version 字段 = 第一次发布，记 v1；已冻结过同号 = 内容又变了，升号再存
  const cur = src.match(/^version:\s*(\S+)\s*$/m)?.[1] ?? 'v1';
  const n = Number(cur.replace(/^v/, '')) || 1;
  const next = existsSync(join(dir, 'versions', cur)) ? `v${n + 1}` : cur;
  const vsDir = join(dir, 'versions');
  const outDir = join(vsDir, next);
  mkdirSync(vsDir, { recursive: true });
  // 先在同一文件系统内的临时目录完整复制，再原子改名。cp 失败时不能留下半个版本。
  const stageDir = mkdtempSync(join(vsDir, `.staging-${next}-`));
  try {
    // 只冻结内容：versions/ 自己（每版翻倍）和 .git（把仓库塞进快照，体积翻十倍、
    // 外层仓库还会当成子模块）都不是内容
    const SKIP = new Set(['versions', '.git', 'node_modules']);
    for (const entry of readdirSync(dir)) {
      if (SKIP.has(entry)) continue;
      const from = join(dir, entry);
      const to = join(stageDir, entry);
      copyTree(from, to);
    }
    writeFileSync(join(stageDir, 'FROZEN.md'), [
      `# 冻结 ${next}`,
      '',
      `- 时间：${new Date().toISOString().slice(0, 19).replace('T', ' ')}`,
      `- 来源：${dir}`,
      `- 说明：${opt('--note') ?? '（未写）'}`,
      '',
      '这一版里的数字与反例不得事后修改。要改就冻结出新版本，旧版本留着可回退。',
    ].join('\n') + '\n');
    renameSync(stageDir, outDir);  // outDir 已存在才拒绝；已经复制好的旧版本不会被覆盖
  } catch (error) {
    rmSync(stageDir, { recursive: true, force: true });
    console.error(`× 冻结 ${next} 未完成：${error.message}；临时副本已清理，原版本未修改`);
    process.exit(1);
  }
  const numbered = /^version:\s*(\S+)\s*$/m.test(src)
    ? src.replace(/^version:.*$/m, `version: ${next}`)
    : src.replace(/^---\n([\s\S]*?)\n---/, (_m, fm) => `---\n${fm}\nversion: ${next}\n---`);
  writeFileSync(sp, numbered);
  const files = readdirSync(outDir).length;
  console.log(`已冻结 ${next} → ${outDir}（${files} 项）；SKILL.md version: ${next}`);
  process.exit(0);
}

if (cmd !== 'audit' || !target) {
  console.error('用法: wiser.mjs distill [--workspace <目录> | --session <id>] [--out <私有目录>] / promote --decision <json> --evidence <json> [--approved --write --out <目录>] / audit <skill 目录> / new <目录> <name> / add "<流程>" [--trigger "原话"] / freeze <技能目录> [--note "…"] / import [--workspace <目录>]');
  process.exit(2);
}

const has = (p) => existsSync(join(target, p));
const ls = (p) => (has(p) ? readdirSync(join(target, p)) : []);
const sizeOf = (p) => { try { return statSync(join(target, p)).size; } catch { return 0; } };

// 目录给错和真没有 SKILL.md 要分开报，不然 0/5 会被当成质量结论
if (!has('SKILL.md')) {
  console.error(`× ${target} 下没有 SKILL.md——先确认路径（skill 也可能在 ~/.agents/skills 或 ~/.dsh/skills）`);
  process.exit(3);
}
const skillPath = join(target, 'SKILL.md');
const skill = readFileSync(skillPath, 'utf8');
const fm = skill.match(/^---\n([\s\S]*?)\n---/);
const name = fm?.[1].match(/^name:\s*(.+)$/m)?.[1].trim() ?? '';
const desc = fm?.[1].match(/^description:\s*(.+)$/m)?.[1].trim() ?? '';
const body = skill.replace(/^---\n[\s\S]*?\n---/, '');

// 1. 窄：一条流程，名字是动词短语，description 里没有大词
// 只判 description：大词出现在正文里常是判据本身（「界面里不允许任何段落」），不能当广度证据
const WIDE = /通用|所有场景|各种场景|各类场景|全流程|一站式|最佳实践|大全|everything|all[- ]purpose|general[- ]purpose/i;
const wideHits = desc.match(new RegExp(WIDE, 'gi')) || [];
const sections = (body.match(/^## /gm) || []).length;
const narrow = !!name && !!desc && wideHits.length === 0 && sections <= 9 && sections > 0;
const narrowDetail = !name || !desc
  ? 'frontmatter 缺 name 或 description'
  : wideHits.length
    ? `description 出现大词：${[...new Set(wideHits)].slice(0, 4).join('、')}——这是书不是 skill`
    : sections > 9
      ? `正文 ${sections} 个二级标题，说明不止一条流程`
      : `一条流程（${sections} 节），无大词`;

// 2. 判据可判：带数字/二值的行够多
const QUANT = /(\d+\s*(ms|s|px|%|pt|档|条|行|次|帧|rem|em|位|秒|分钟))|必须|不得|禁止|≤|≥|==/;
const lines = body.split('\n').filter((l) => l.trim() && !l.startsWith('#') && !l.startsWith('```'));
const quant = lines.filter((l) => QUANT.test(l));
const ratio = lines.length ? quant.length / lines.length : 0;
const judgeable = (quant.length >= 5 && ratio >= 0.2) || quant.length >= 8;
const judgeableDetail = `${quant.length} 条可判判据 / ${lines.length} 行正文 = ${(ratio * 100).toFixed(0)}%（门槛：≥8 条，或 ≥5 条且 ≥20%）${judgeable && ratio < 0.2 ? '，走条数线' : ''}`;

// 3. 资产可枚举：references|library|assets 里的文件，或正文指向的真实文件
const assetDirs = ['references', 'reference', 'library', 'assets'].filter(has);
const assetFiles = assetDirs.flatMap((d) => ls(d).filter((f) => /\.(md|json|css|js|mjs|yaml|txt)$/.test(f)).map((f) => join(d, f)));
const linkRe = /\]\(([^)\s]+)\)|(?<![\w/])((?:~|\/)[/\w.\-]+\.[a-z]{2,4})/g;
let m0;
const linkedFiles = new Set();
while ((m0 = linkRe.exec(skill))) {
  const f = (m0[1] || m0[2] || '').trim();
  if (!f || /^https?:/.test(f)) continue;
  const abs = f.startsWith('~/') ? join(process.env.HOME || '', f.slice(2)) : f;
  if (existsSync(abs) || existsSync(join(target, f))) linkedFiles.add(f);
}
const assets = assetFiles.length + linkedFiles.size >= 1;
const assetBits = [
  assetFiles.length ? `${assetFiles.length} 个在 ${assetDirs.join('/, ')}/` : '',
  linkedFiles.size ? `${linkedFiles.size} 个被正文引用` : '',
].filter(Boolean);
const assetsDetail = assets ? assetBits.join(' + ') : '没有 references/ reference/ library/ assets/，正文也没引用任何存在文件';

// 4. 检测器可执行：有脚本，且正文给了能直接复制的命令
const scriptFiles = ls('scripts').filter((f) => /\.(mjs|js|py|sh)$/.test(f));
// 闸门命令：bash 代码块，或正文里一条带绝对/家目录路径、可直接复制的 node|python 命令
const hasGate = /```bash[\s\S]*?(node |python3? |bash |sh |\.\/scripts\/)/.test(skill)
  || /(?:^|[\s`(])(?:node|python3?)\s+[~\/.]?[\w./~-]*\/[\w./~-]+\.(?:mjs|js|py|sh)\b/.test(body);
// 检测器可以在 skill 目录外（字体/样式 lint 集中在 ~/.dsh/tools 这类地方），正文引用了且文件真实存在就算
const extScripts = [...linkedFiles].filter((f) => /\.(mjs|js|py|sh)$/.test(f) && !scriptFiles.some((x) => f.endsWith('/' + x)));
const detector = (scriptFiles.length > 0 || extScripts.length > 0) && hasGate;
const detectorDetail = (() => {
  const own = scriptFiles.length ? `scripts/ 下 ${scriptFiles.length} 个` : '';
  const ext = extScripts.length ? `外部 ${extScripts.length} 个（${extScripts.slice(0, 2).join(', ')}）` : '';
  const where = [own, ext].filter(Boolean).join(' + ');
  if (!where) return '没有 scripts/，正文也没引用任何存在的脚本';
  return hasGate ? where : `${where}（正文没有可直接复制的运行命令）`;
})();

// 5. eval 可盲评：≥3 条且带对照字段
let evalsOk = false, evalCount = 0;
if (has('evals')) {
  const CTRL = /control|baseline|before|bad_sample|must_absent|mustAbsent/i;
  for (const f of ls('evals').filter((x) => /\.jsonl?$/.test(x))) {
    try {
      const raw = readFileSync(join(target, 'evals', f), 'utf8');
      let list = [], meta = {};
      if (f.endsWith('.jsonl')) {
        list = raw.split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
      } else {
        const j = JSON.parse(raw);
        list = Array.isArray(j) ? j : j.evals ?? [];
        meta = Array.isArray(j) ? {} : j;
      }
      evalCount = Math.max(evalCount, list.length);
      if (list.length >= 3 && list.every((e) => e && typeof e.prompt === 'string'
        && (typeof e.check === 'string' || typeof e.expect === 'string') && CTRL.test(JSON.stringify(e)))) evalsOk = true;
    } catch { /* 坏文件不算 */ }
  }
}
const evalDetail = evalsOk
  ? `${evalCount} 条 eval，声明了 prompt、检查项与对照字段（未执行）`
  : has('evals') ? `有 evals/ 但不足 3 条或缺对照字段（现 ${evalCount} 条）` : '没有 evals/';

const checks = [
  { id: 'narrow-one-flow', ok: narrow, detail: narrowDetail },
  { id: 'judgeable-criteria', ok: judgeable, detail: judgeableDetail },
  { id: 'assets-enumerable', ok: assets, detail: assetsDetail },
  { id: 'detector-executable', ok: detector, detail: detectorDetail },
  { id: 'eval-blind', ok: evalsOk, detail: evalDetail },
];

const pass = checks.filter((c) => c.ok).length;
const verdict = pass === 5 ? '结构声明齐全（非质量认证）' : pass >= 3 ? '结构声明不完整' : '仅少量匹配本规则';
const exitCode = pass === 5 ? 0 : pass >= 3 ? 1 : 2;

if (asJson) {
  console.log(JSON.stringify({ skill: name || basename(target), description: desc, pass, total: 5, verdict, checks }, null, 2));
} else {
  console.log(`\n${name || basename(target)}  ${pass}/5  ${verdict}\n`);
  for (const c of checks) console.log(`  ${c.ok ? '✓' : '✗'} ${c.id.padEnd(20)} ${c.detail}`);
  console.log(`\n正文 ${body.split('\n').length} 行 / ${sizeOf('SKILL.md')}B\n`);
}
process.exit(exitCode);
