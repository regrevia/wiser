#!/usr/bin/env node
// 从各家 agent 的会话记录里读出一个工作区的历史，找出「同一句话说过 ≥2 次」的流程候选。
// 只读本地文件，不联网、不调模型。依赖：node >= 22（zstd 走 node:zlib）。
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, basename, dirname } from 'node:path';
import { homedir } from 'node:os';
import { zstdDecompressSync, createZstdDecompress } from 'node:zlib';

const HOME = homedir();
const args = process.argv.slice(2);
const opt = (name, dflt) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : dflt;
};
const flag = (name) => args.includes(`--${name}`);

// ── 会话来源适配器 ────────────────────────────────────────────────
// 每个适配器只做两件事：列出会话（带 cwd / 时间），把一条会话读成回合。
// 新 agent 接进来只需要再写一个这样的对象。

const lineJson = (file, decompress = false) => {
  let raw;
  try {
    const buf = readFileSync(file);
    raw = decompress ? zstdDecompressSync(buf).toString('utf8') : buf.toString('utf8');
  } catch {
    return [];
  }
  const out = [];
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue;
    try {
      out.push(JSON.parse(line));
    } catch {
      /* 半行、坏行跳过 */
    }
  }
  return out;
};

// 只要首行（session 元数据）时别解整份：读够一行就停
const headLine = (file) => new Promise((resolve) => {
  let buf = '';
  let done = false;
  const stream = createZstdDecompress();
  const fin = (v) => { if (!done) { done = true; resolve(v); } };
  stream.on('data', (chunk) => {
    if (done) return;
    buf += chunk.toString('utf8');
    const i = buf.indexOf('\n');
    if (i >= 0) { fin(buf.slice(0, i)); stream.destroy(); }
  });
  stream.on('end', () => fin(buf.split('\n')[0]));
  stream.on('error', () => fin(''));
  stream.end(readFileSync(file));
});

const textOf = (v) => {
  if (typeof v === 'string') return v;
  if (Array.isArray(v)) return v.map(textOf).filter(Boolean).join('\n');
  if (v && typeof v === 'object') {
    if (typeof v.text === 'string') return v.text;
    if (v.content) return textOf(v.content);
  }
  return '';
};

// Claude Code: ~/.claude/projects/<路径 slug>/<session>.jsonl，记录里带 cwd
const CLAUDE = {
  name: 'claude',
  root: join(HOME, '.claude', 'projects'),
  async list() {
    if (!existsSync(this.root)) return [];
    const out = [];
    for (const proj of readdirSync(this.root)) {
      const dir = join(this.root, proj);
      if (!statSync(dir).isDirectory()) continue;
      for (const f of readdirSync(dir)) {
        if (!f.endsWith('.jsonl')) continue;
        const file = join(dir, f);
        const recs = lineJson(file);
        if (!recs.length) continue;
        const cwd = recs.find((r) => typeof r.cwd === 'string')?.cwd ?? null;
        const ts = recs.find((r) => r.timestamp)?.timestamp;
        out.push({ agent: 'claude', id: f.replace(/\.jsonl$/, ''), file, cwd, at: ts ? Date.parse(ts) : statSync(file).mtimeMs, recs });
      }
    }
    return out;
  },
  turns(s) {
    return s.recs
      .filter((r) => r.type === 'user' || r.type === 'assistant')
      .map((r) => ({ role: r.type, text: textOf(r.message?.content ?? r.content) }))
      .filter((t) => t.text);
  },
};

// Codex CLI: ~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl，首行 session_meta 带 cwd
const CODEX = {
  name: 'codex',
  root: join(HOME, '.codex', 'sessions'),
  async list() {
    if (!existsSync(this.root)) return [];
    const files = [];
    const walk = (d) => {
      for (const e of readdirSync(d)) {
        const p = join(d, e);
        const st = statSync(p);
        if (st.isDirectory()) walk(p);
        else if (e.endsWith('.jsonl')) files.push([p, st.mtimeMs]);
      }
    };
    walk(this.root);
    const out = [];
    for (const [file, mtime] of files) {
      const recs = lineJson(file);
      const meta = recs.find((r) => r.type === 'session_meta')?.payload ?? {};
      out.push({ agent: 'codex', id: meta.session_id ?? basename(file, '.jsonl'), file, cwd: meta.cwd ?? null, at: Date.parse(meta.timestamp ?? '') || mtime, recs });
    }
    return out;
  },
  turns(s) {
    return s.recs
      .filter((r) => r.type === 'response_item' && r.payload?.type === 'message')
      .map((r) => ({ role: r.payload.role === 'user' ? 'user' : 'assistant', text: textOf(r.payload.content) }))
      .filter((t) => t.text);
  },
};

// DSH: ~/.dsh/sessions/<slug>/<session-*>/session.v4.jsonl.zstd，首行 session 带 cwd
const DSH = {
  name: 'dsh',
  root: join(HOME, '.dsh', 'sessions'),
  async list() {
    if (!existsSync(this.root)) return [];
    const out = [];
    for (const ws of readdirSync(this.root)) {
      const wsDir = join(this.root, ws);
      if (!statSync(wsDir).isDirectory()) continue;
      for (const sd of readdirSync(wsDir)) {
        const file = join(wsDir, sd, 'session.v4.jsonl.zstd');
        if (!existsSync(file)) continue;
        let head;
        try {
          head = JSON.parse(await headLine(file));
        } catch {
          continue;
        }
        out.push({ agent: 'dsh', id: head.id ?? sd, file, cwd: head.cwd ?? null, at: head.createdAt ?? statSync(file).mtimeMs, head, file2: file });
      }
    }
    return out;
  },
  turns(s) {
    const recs = lineJson(s.file, true);
    const out = [];
    for (const r of recs) {
      if (r.type === 'user/message' || r.type === 'assistant/message') {
        const t = textOf(r.data?.message?.content ?? r.data?.content ?? r.data);
        if (t) out.push({ role: r.type.startsWith('user') ? 'user' : 'assistant', text: t });
      }
    }
    return out;
  },
};

const AGENTS = { claude: CLAUDE, codex: CODEX, dsh: DSH };

// ── 归一化与筛选 ──────────────────────────────────────────────────

const norm = (p) => (p ? p.replace(/\/+$/, '') : '');
const sameDir = (a, b) => {
  const A = norm(a);
  const B = norm(b);
  if (!A || !B) return false;
  return A === B || A.startsWith(B + '/') || B.startsWith(A + '/');
};

const SINCE = (() => {
  const v = opt('since', '');
  const m = /^(\d+)([dhm])$/.exec(v);
  if (!m) return 0;
  const n = Number(m[1]);
  return Date.now() - n * ({ d: 86400e3, h: 3600e3, m: 60e3 }[m[2]]);
})();

// 用户说的话才是指令；把工具结果、系统提示、注入的上下文剔掉
const isInstruction = (t) => {
  const s = t.trim();
  if (s.length < 6 || s.length > 4000) return false;
  if (/^<(system|bash|tool|functions|environment|user_context)/i.test(s)) return false;
  if (/^\[Request interrupted/i.test(s)) return false;
  // 宿主注入的调度/时间/清单文本也是 user 角色，但不是用户说的话
  if (/^(Auto schedule|Auto map|Time sampled|Fast mode reminder|Your working directory|Continuing from|Context low|This session)/i.test(s)) return false;
  if (/^\s*<(system-reminder|user_context|available_skills|environment)/i.test(s)) return false;
  if (/^\[MODE:|^\[Exit code:/i.test(s)) return false;
  // 整段英文清单式注入（无中文、多行、含 markdown 表格）不是用户本人打的
  if (!/[\u4e00-\u9fa5]/.test(s) && s.split('\n').length > 2) return false;
  return true;
};

// 归一成「意图骨架」：去掉路径、数字、标点与虚词后比较，同一件事换个说法也能撞上
const skeleton = (t) =>
  t
    .toLowerCase()
    .replace(/`[^`]*`/g, ' ')
    .replace(/\/[\w./-]+/g, ' ')
    .replace(/\d+/g, ' ')
    .replace(/[，。！？、；：「」『』（）()\[\]{}<>:;,."'!?*\n\r\t]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const KEYWORDS = ['以后', '每次', '都要', '必须', '不要', '别再', '统一', '一下都', '照这个', '按这个', '还是', '又', '重复', '改成', '不要再'];

const load = async () => {
  const from = opt('from', 'auto');
  const names = from === 'auto' ? Object.keys(AGENTS) : [from];
  const sessions = [];
  for (const n of names) {
    const a = AGENTS[n];
    if (!a) {
      console.error(`未知来源 ${n}，可选：${Object.keys(AGENTS).join(' / ')} 或 auto`);
      process.exit(2);
    }
    for (const s of await a.list()) sessions.push({ ...s, read: () => a.turns(s) });
  }
  return sessions;
};

const main = async () => {
  if (args.length === 0 || flag('help')) {
    console.log(`用法：
  import.mjs --workspace <目录> [--from claude|codex|dsh|auto] [--since 30d] [--min 2] [--json]
  import.mjs --session <会话 id> [--json]
  import.mjs --list-workspaces [--json]

只读本地会话记录，不联网。找出「同一件事说过 ≥2 次」的流程候选。`);
    process.exit(2);
  }

  const all = await load();
  const wsArg = opt('workspace', '');
  const sessionArg = opt('session', '');
  const min = Number(opt('min', '2'));

  if (flag('list-workspaces')) {
    const map = new Map();
    for (const s of all) {
      if (!s.cwd) continue;
      const k = `${s.agent}\u0000${norm(s.cwd)}`;
      const cur = map.get(k) ?? { agent: s.agent, workspace: norm(s.cwd), sessions: 0, last: 0 };
      cur.sessions += 1;
      cur.last = Math.max(cur.last, s.at || 0);
      map.set(k, cur);
    }
    const rows = [...map.values()].sort((a, b) => b.sessions - a.sessions);
    if (flag('json')) return console.log(JSON.stringify(rows, null, 2));
    for (const r of rows) console.log(`${String(r.sessions).padStart(4)}  ${r.agent.padEnd(7)} ${r.workspace}`);
    return;
  }

  let picked = all;
  if (sessionArg) picked = picked.filter((s) => s.id && s.id.includes(sessionArg));
  else if (wsArg) picked = picked.filter((s) => sameDir(s.cwd, wsArg));
  if (SINCE) picked = picked.filter((s) => (s.at || 0) >= SINCE);
  picked.sort((a, b) => (a.at || 0) - (b.at || 0));

  const instructions = [];
  for (const s of picked) {
    for (const t of s.read()) {
      if (t.role !== 'user' || !isInstruction(t.text)) continue;
      instructions.push({ agent: s.agent, session: s.id, at: s.at, workspace: s.cwd, text: t.text.trim(), key: skeleton(t.text) });
    }
  }

  // 同一骨架出现 ≥2 次 = 用户在这件事上重复要求过，符合两遍法则
  const buckets = new Map();
  for (const ins of instructions) {
    if (ins.key.length < 8) continue;
    const b = buckets.get(ins.key) ?? { key: ins.key, count: 0, sessions: new Set(), items: [] };
    b.count += 1;
    b.sessions.add(ins.session);
    b.items.push(ins);
    buckets.set(ins.key, b);
  }
  const repeats = [...buckets.values()]
    .filter((b) => b.count >= min)
    .map((b) => ({
      count: b.count,
      sessions: b.sessions.size,
      agents: [...new Set(b.items.map((i) => i.agent))],
      said: b.items[0].text.slice(0, 200),
      variants: [...new Set(b.items.map((i) => i.text.slice(0, 120)))].slice(0, 4),
      at: b.items.map((i) => i.at).filter(Boolean).sort(),
    }))
    // 同一个会话里说 10 次，价值低于三个会话各说一次
    .filter((b) => b.sessions >= 2 || (b.count >= 3 && KEYWORDS.some((k) => b.said.includes(k))))
    .sort((a, b) => b.sessions - a.sessions || b.count - a.count);

  const summary = {
    sources: [...new Set(all.map((s) => s.agent))],
    scanned: all.length,
    picked: picked.length,
    workspace: wsArg || null,
    session: sessionArg || null,
    instructions: instructions.length,
    candidate_count: repeats.length,
  };

  if (flag('json')) {
    console.log(JSON.stringify({ ...summary, candidates: repeats }, null, 2));
    return;
  }

  console.log(`扫了 ${summary.scanned} 条会话（${summary.sources.join(' / ')}），命中 ${summary.picked} 条`);
  if (wsArg) console.log(`工作区：${norm(wsArg)}`);
  console.log(`用户指令 ${summary.instructions} 条，重复候选 ${summary.candidate_count} 个\n`);
  if (!repeats.length) {
    console.log('没有说过 ≥2 次的事——按两遍法则，这里还不该立 skill。');
    return;
  }
  for (const [i, c] of repeats.entries()) {
    console.log(`${i + 1}. [${c.sessions} 会话 / ${c.count} 次 / ${c.agents.join('+')}] ${c.said.replace(/\s+/g, ' ')}`);
    for (const v of c.variants.slice(1)) console.log(`     ↳ ${v.replace(/\s+/g, ' ')}`);
  }
  console.log(`\n下一步：挑一条候选，node scripts/wiser.mjs add "<流程>" --trigger "<上面那句话>" --dir <目标目录> --write`);
};

main();
