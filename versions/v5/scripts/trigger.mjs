#!/usr/bin/env node
// 触发准确率：一个 skill 好不好，第一件事是「该用的时候会不会被想起来」。
// 这条可以离线量：拿每个 skill 自己 evals 里的 prompt 当「应该路由到它」的样本，
// 按 description 的词面匹配去猜，猜错就说明 description 写得没有区分度。
// 不需要模型、不需要网络、不需要 key。
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, basename } from 'node:path';

const argv = process.argv.slice(2);
const asJson = argv.includes('--json');
const verbose = argv.includes('--verbose');
const dirs = argv.filter((a) => !a.startsWith('--'));

if (!dirs.length) {
  console.error('用法: node scripts/trigger.mjs <skill 目录...> [--json] [--verbose]');
  console.error('退出码: 0 全部路由正确 / 1 有错路由 / 2 没有可判样本');
  process.exit(2);
}

// 中文没有空格，按「二元片段」切；英文按单词。同一套切法两边都用，才比得了。
const CJK = /[\u4e00-\u9fa5]/;
const STOP = new Set(['的', '了', '是', '在', '和', '就', '都', '把', '一个', '这个', '那个', '我', '你', '他', '要', '会', '不', '有', '也', '很', '到', '说', '用', 'the', 'a', 'an', 'to', 'of', 'for', 'and', 'or', 'is', 'it', 'when', 'use', 'this', 'that', 'with', 'on', 'in', 'be', 'you', 'your']);

const tokens = (s) =>
  (s || '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .flatMap((w) => {
      if (!w) return [];
      if (!CJK.test(w)) return w.length > 1 ? [w] : [];
      const out = [];
      for (let i = 0; i < w.length - 1; i++) out.push(w.slice(i, i + 2));
      if (w.length === 1) out.push(w);
      return out;
    })
    .filter((t) => !STOP.has(t));

const loadSkill = (dir) => {
  const f = join(dir, 'SKILL.md');
  if (!existsSync(f)) return null;
  const raw = readFileSync(f, 'utf8');
  const fm = raw.match(/^---\n([\s\S]*?)\n---/);
  const name = fm?.[1].match(/^name:\s*(.+)$/m)?.[1]?.trim().replace(/^["']|["']$/g, '') || basename(dir);
  // description 可能写成 >- 折行块，把续行拼回来
  const dLine = fm?.[1].match(/^description:\s*(>-?|\|)?\s*([\s\S]*?)(?=\n[a-z_-]+:|\n?$)/m);
  const description = (dLine?.[2] || '').replace(/\n\s*/g, ' ').trim();
  const ev = join(dir, 'evals', 'evals.json');
  let prompts = [];
  if (existsSync(ev)) {
    try {
      const d = JSON.parse(readFileSync(ev, 'utf8'));
      const arr = Array.isArray(d) ? d : d.evals || [];
      // 只认 prompt：intent 是第三人称的意图总结，不是用户会说的话，拿它算路由会被人家的措辞带偏
      prompts = arr.map((e) => e?.prompt).filter((p) => typeof p === 'string' && p.trim());
    } catch {}
  }
  if (!prompts.length) {
    // 各家把 case 存在 evals/*.jsonl 里，文件名不统一（cases.jsonl、evals.jsonl）：都认
    const ed = join(dir, 'evals');
    if (existsSync(ed) && statSync(ed).isDirectory()) {
      for (const f of readdirSync(ed).filter((x) => x.endsWith('.jsonl') && !/hard/.test(x))) {
        prompts.push(...readFileSync(join(ed, f), 'utf8').split('\n').filter((l) => l.trim())
          .map((l) => { try { return JSON.parse(l)?.prompt; } catch { return null; } })
          .filter((p) => typeof p === 'string' && p.trim()));
      }
    }
  }
  // description 里引号包住的是「用户原话」，命中它比命中普通词强得多：
  // 路由本来就看用户怎么开口，不是看词表覆盖了多少。
  const quotes = [...description.matchAll(/[「『"“]([^」』"”]{2,40})[」』"”]/g)].map((m) => m[1].trim());
  // 自我介绍式的词：description 反复提到的那件事，就是它的领域。
  // 「我想做一个…skill」这种句子靠词表平票，但「关于 skill 本身」的 skill 只有一个。
  const about = (description.match(/\bskill\b/gi) || []).length;
  return { dir, name, description, prompts, quotes, about, doc: tokens(`${name} ${description}`) };
};

const skills = dirs.flatMap((d) => {
  if (!existsSync(d)) return [];
  if (statSync(d).isDirectory() && existsSync(join(d, 'SKILL.md'))) return [d];
  return readdirSync(d).map((x) => join(d, x)).filter((p) => existsSync(join(p, 'SKILL.md')));
}).map(loadSkill).filter(Boolean);

const samples = skills.flatMap((s) => s.prompts.map((p) => ({ owner: s.name, prompt: p })));
if (!samples.length) {
  console.error('× 这些 skill 都没有 evals 里的 prompt，没有可判样本');
  process.exit(2);
}

// 词表太小会让高频词吃掉信号，用 IDF 压一下
const df = new Map();
for (const s of skills) for (const t of new Set(s.doc)) df.set(t, (df.get(t) || 0) + 1);
const idf = (t) => Math.log((skills.length + 1) / ((df.get(t) || 0) + 0.5));

const score = (promptTokens, skillDoc) => {
  const set = new Set(skillDoc);
  let sum = 0;
  for (const t of new Set(promptTokens)) if (set.has(t)) sum += idf(t);
  return sum;
};

const QUOTE_BONUS = 1000; // 原话命中一票否决词表分数
const ABOUT_BONUS = 200; // 这句话说的是「skill 本身」时，自我介绍里反复提 skill 的那个更该接
const results = samples.map(({ owner, prompt }) => {
  const pt = tokens(prompt);
  const ranked = skills
    .map((s) => {
      const q = s.quotes.filter((t) => prompt.includes(t) || t.includes(prompt)).length;
      const aboutHit = /skill/i.test(prompt) ? Math.min(s.about, 3) * ABOUT_BONUS : 0;
      return { name: s.name, score: score(pt, s.doc) + q * QUOTE_BONUS + aboutHit };
    })
    .sort((a, b) => b.score - a.score);
  const top = ranked[0];
  return { owner, prompt, got: top?.name ?? null, top: top?.score ?? 0, second: ranked[1]?.score ?? 0 };
});

const hit = results.filter((r) => r.got === r.owner).length;
const miss = results.filter((r) => r.got !== r.owner);
const rate = hit / results.length;

if (asJson) {
  // 按归属 skill 分开算：池子整体命中率里有别人的分，只有「自己那些 prompt 全对」才是它的成绩
  const owners = skills.map((s) => {
    const rs = results.filter((r) => r.owner === s.name);
    return { name: s.name, samples: rs.length, hit: rs.filter((r) => r.got === r.owner).length };
  });
  console.log(JSON.stringify({ skill_count: skills.length, names: skills.map((s) => s.name), samples: results.length, hit, rate, owners, misses: miss }, null, 2));
} else {
  console.log(`\n${skills.length} 个 skill / ${results.length} 条 prompt  路由正确 ${hit} 条 = ${(rate * 100).toFixed(0)}%`);
  for (const m of miss.slice(0, verbose ? 99 : 8)) {
    console.log(`  ✗ 「${m.prompt.slice(0, 34)}」应到 ${m.owner}，却路由到 ${m.got}`);
  }
  if (miss.length > 8 && !verbose) console.log(`  …… 另 ${miss.length - 8} 条用 --verbose 看`);
  const noEval = skills.filter((s) => !s.prompts.length).map((s) => s.name);
  if (noEval.length) console.log(`\n  · 没有 prompt 样本（量不了触发）：${noEval.join('、')}`);
}

process.exit(rate === 1 ? 0 : 1);
