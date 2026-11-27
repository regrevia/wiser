# wiser 检测器的实测记录

跑于 2026-11-18，本机 macOS，node v24.16.0。目的只有一个：确认 `scripts/wiser.mjs audit` 判的是「这条流程能不能被复用、能不能被机器验」，而不是「正文写得好不好看」。

## 拿本机真实 skill 当样本

11 个样本，好坏都有——3 个是本机天天在用的，4 个是装着的官方 skill，4 个是写得一般或干脆不是流程的。分数是五道闸通过数。

| 样本 | 分数 | 判定 | 关键信号 |
|---|---|---|---|
| `wiser` 自身 | 5/5 | Main | 11 条判据 / 27 行 = 41%；3 个 references + 5 个被引用文件；6 条对照 eval |
| `ui-restraint` | 5/5 | Main | 20 条判据 / 100 行 = 20%；30 条对照 eval；资产在 `reference/`（单数） |
| `design-taste-frontend` | 5/5 | Main | 20 条判据；24 个资产 + 6 个引用；5 个脚本；10 条 eval。本机最完整的一条 |
| `frontend-design` | 4/5 | Baby | 纯索引型：正文 25 行指路，闸门是外部 3 个 lint；缺 evals |
| `impeccable` | 3/5 | Baby | 36 个脚本、35 个 reference，但正文 0 条量化判据、无 evals |
| `zh-ui-type-lint` | 3/5 | Baby | 有 `zh-lint.mjs` 闸门，正文只 3 条判据、无 evals |
| `web-perf` | 2/5 | 个人笔记 | 9 条判据够数，但没有资产/脚本/eval——判据全靠人眼 |
| `fast-execution` | 1/5 | 个人笔记 | 3 条判据、无资产无脚本无 eval |
| `wrangler` | 1/5 | 个人笔记 | 0 条判据，纯命令速查 |
| `gsap-core`（官方） | 0/5 | 个人笔记 | 是 API 手册，不是流程 |

## 三处修正，以及为什么要改

### 1. 大词只判 description

第一版把 `通用 / 各种 / 所有 / 全流程` 同时扫正文，结果 `wiser` 自己过不了——正文里「通用 LLM」「全流程」是判据的一部分，「界面里不允许任何段落」里的「任何」更是判据本身。**扫正文等于惩罚精确的写法**，改成只判 description：description 是路由入口，那里出现大词才说明作者想覆盖的面积超出了 skill。

顺带把 `所有 / 各种 / 各类 / 任何` 收窄成 `所有场景 / 各种场景 / 各类场景`——单字词在中文里几乎必然误伤。

### 2. 资产目录认 `reference/`

`ui-restraint` 只用一个 `reference/`（单数）掉了 assets 这一闸。它和 `impeccable`（35 个文件在 `reference/`）都是本机资产最扎实的那一类，只因为目录名少个 s 就被判「没有资产」。目录名是习惯不是能力，`references/ reference/ library/ assets/` 四个写法都认。

### 3. 检测器可以在 skill 目录外

`frontend-design` 是纯索引型：它自己不写脚本，正文指到 `~/.dsh/tools/style-lint.mjs` 和另外两个 lint。原实现只扫本目录 `scripts/`，把它判成「没有检测器」。改成「本目录有脚本 **或** 正文引用了真实存在的脚本文件，且正文给出可直接复制的命令」——判的是「有没有一道能 exit 0 的闸」，不是「脚本放在哪」。

### 4. 路径错和质差分开报

`~/.dsh/skills/gsap-core` 根本不存在（skill 在 `~/.agents/skills`），旧实现照样跑完给 0/5，看起来像质量结论。现在先查 `SKILL.md` 在不在，不在就 `exit 3` 并提示另两个常见根目录。**一个会拿错路径当结论的检测器，比没有检测器更糟。**

### 5. 触发句从原话取，不让作者自己抠

`references/distill.md` 一直写着「`wiser add <flow>` 不给 `--trigger` 会从原话里取那半句」，但脚本里没有这条命令——文档承诺了、闸门没有。现在补上：`add` 把原话截到第一个逗号（≤30 字），产出的 description 原样引回去（`用户说「…」时用：…`）；不给 `--trigger` 时 `exit 1` 并说清触发句才是路由键；流程名带大词时拒绝写入。三处都是 fail-closed：宁可让作者补一句原话，也不让 description 退化成「用于各种场景」。

## 仍然会误判的地方

- **纯索引型 skill 天然吃亏**：`frontend-design` 4/5 卡在 `eval-blind`。它的验证方式就是那三个 lint 的 error 清零，不是 eval 题集。这一条我认——索引型要么补 eval，要么接受自己是 Baby。
- **`web-perf` 只差在「没东西可跑」**：9 条判据本身是好的（LCP ≤2.5s 这类），但一条都不在脚本里，也没有 eval，所以它是笔记不是范式。判据够数不等于闸门存在。
- **API 手册被判 0/5 是对的**：`gsap-core` 是官方手册，50 行的 description 覆盖整个 GSAP。它确实不是「沉淀出来的流程」，不该进这个体系。但它也不该被扔掉，它属于另一类。
- **量化按行数，不按字符**：一行塞三个数字算一条。刻意低估。

## 双跑盲评（2026-11-27）

判据 3 要的证据：同题两个新会话、一个带 skill 一个不带、产物互不可见、盲评分。产物在 `evals/runs/2026-11-27/`。

题目（原话，一字不改）：「把这次做的『导出数据库备份并校验能不能还原』的做法沉淀成一个 skill，我要以后都这么干。」

| 臂 | 产物 | `measure` 违背数 | 五闸 | 盲评总分 |
|---|---|---|---|---|
| control（不带 skill） | `control/db-backup/` | **10** | 0/5 | **2** / 10 |
| skill（带 skill） | `skill/db-backup/` | **0** | 5/5 | **9** / 10 |

control 的 10 条违背是：五闸全灭（5）+ 形容词判据 1 + description 大词「通用」「最佳实践」2 + 触发句缺失 1 + 无可复制命令 1。skill 臂 0 条。

盲评：产物先重命名为 `blind/A`、`blind/B`（暗号落在 `MAP.json`，判官不给看），判官是不知道分组的新会话，按触发条件 / 可判判据 / 机器闸门 / 反例对照 / 落地完整度 五项各 0–2 打分。判官给 A=2、B=9，并把 A 判为「一段通用备份常识科普，无法据以判定也无法据以执行」。A 是 control，B 是 skill 臂——盲评与违背数同向。

## 一次真实返工

判官在给 skill 臂打 9 分时明确退了三条，全部改掉并进判据：

1. **判据 3 与资产自相矛盾**：判据写「还原目标库名必须以 `_verify_` 开头」，`references/restore.md` 却写 `${DB}_verify_$(date +%H%M)`（后缀式，且两次 `date` 在不同分钟会得到两个库名）。改法：`VERIFY_DB="_verify_${DB}_$(date +%H%M%S)"` 只取一次时间，前缀与判据一致。
2. **闸门读的文件没有生产者**：`check.mjs` 读 `reports/last-run.json`，但没有任何东西写它。改法：补 `scripts/run.mjs`，把 dump → 临时库还原 → 三项校验 → 归档 → 清理串成一条命令，顺手写出这份 json。
3. **`library/assets.json` 是空数组**：等于声明了资产却一个没登记。改法：登记四项（两份 reference、两个脚本）并写明各自管什么。

返工后重跑：`measure` 仍 0 违背，`node --check run.mjs` 通过，`audit` 仍 5/5。改法已回写进 `SKILL.md` 判据 3 的措辞与晋升第 4 条（「用户或盲评判官都算」）。

## 尺子的跨度（2026-11-27）

一把只会在 0 和 7 之间跳的尺子没法排序。本机 33 个 skill 全量跑一遍，违背数落在 0 / 1 / 2 / 3 / 5 / 6 / 7 / 11 / 44 九个档上，五闸过数在 0–5 之间连续分布：

| 违背 | 五闸 | skill |
|---|---|---|
| 0 | 5 | `ui-restraint`、`wiser`（本仓库） |
| 1 | 4 | `frontend-design` |
| 2 | 3 | `zh-ui-type-lint` |
| 3 | 3–4 | `impeccable`、`rea-cli`、`turnstile-spin` |
| 5 | 2 | `cloudflare`、`web-perf`、`workers-best-practices`、`sandbox-next`、`ui-guard` 等 6 个 |
| 6 | 1 | `envoy`、`wrangler`、`kwai`、`gsap-scrolltrigger` 等 8 个 |
| 7 | 0–2 | `gsap-core`、`gsap-react`、`agents-sdk`、`nextjs-on-cloudflare` |
| 11 | 5 | `taste-skill`（语料与数字最全，但正文有 11 处形容词判据——五闸全过不等于零违背，这是两把尺子分开的理由） |
| 44 | 2 | `reverse-engineer-anything`（48KB 正文，判据密度高但形容词句多） |

`taste-skill` 那一行说明两把尺测的不是同一件事：五闸问「结构上成不成立」，`measure` 问「正文里还有几句是形容词」。只有分数不带分成结构判断，只有结构判断看不见「应该注意」这类句子。

复现：`for d in ~/.dsh/skills/* ~/.agents/skills/*; do node scripts/measure.mjs "$d"; done`

## 冻结

`node scripts/wiser.mjs freeze . --note "…"` 把整份拷进 `versions/vN/`（不含 `versions/` 自己），再升 frontmatter 的 `version`；同一版本号已存在时拒绝覆盖，要留痕就再冻结一次拿新号。v1 冻结于 2026-11-27，含本轮 12 条判据 / 9 条 eval / 2 个脚本。

## 复现

```bash
cd ~/.dsh/skills/wiser   # 或仓库根目录
node scripts/wiser.mjs audit .                          # 5/5 exit 0
node scripts/wiser.mjs audit ~/.dsh/skills/ui-restraint  # 5/5
node scripts/wiser.mjs audit ~/.dsh/skills/frontend-design # 4/5 exit 1
node scripts/wiser.mjs audit ~/.agents/skills/gsap-core  # 0/5 exit 2
node scripts/wiser.mjs audit ~/.dsh/skills/gsap-core     # 无此目录：exit 3，不是 0/5
node scripts/wiser.mjs new /tmp/demo 导出备份并校验        # 骨架起手 3/5，四道已过
node scripts/wiser.mjs add "导出备份并校验" --trigger "导出一下数据库，顺便校验能不能还原"
                                                        # → 用户说「导出一下数据库」时用：…（引原话）
node scripts/wiser.mjs add "导出备份并校验"               # 缺 --trigger：exit 1，触发句是路由键
node scripts/measure.mjs evals/runs/2026-11-27/control/db-backup   # 违背 10，exit 1
node scripts/measure.mjs evals/runs/2026-11-27/skill/db-backup     # 违背 0，exit 0
node scripts/wiser.mjs freeze . --note "..."             # 存 versions/vN/ 并升 version
```

## 与同类工具的差异（2026-11-27）

同行里做得最完整的四家，逐个看它们测什么：

| 工具 | 怎么判 | 需要什么才能跑 |
|---|---|---|
| [Anthropic `skill-creator`](https://github.com/anthropics/skills/blob/main/skills/skill-creator/SKILL.md)（33KB） | 跑 eval、`eval-viewer/generate_review.py` 出量化指标、按反馈重写 | Claude Code 会话 + 人工看报告 |
| [obra `superpowers/writing-skills`](https://github.com/obra/superpowers/blob/main/skills/writing-skills/SKILL.md)（17KB） | 铁律「没有失败测试就不许写 skill」，压力场景带 subagent 跑 baseline | subagent 执行若干轮 |
| [NVIDIA `SkillEvaluator`](https://github.com/syntax-syndicate/SkillEvaluator) | 三层：静态校验（SkillSpector + Gitleaks）→ 语义去重（embedding）→ 真机 agent 评测，70 分及格 | provider key、Docker 沙箱、uv、扫描器 |
| [aws-samples `skill-eval`](https://github.com/aws-samples/sample-agent-skill-eval) | 审计 40% + 功能 40% + 触发 20% 加权成 A–F，CRITICAL −25 | 模型调用、with/without skill 双跑 |

它们共同的前提是**有模型可用**：要么开 key，要么起容器，要么跑 subagent。这正是 wiser 不用抢的位置：

**1. 零成本、离线、0.04 秒。** `audit` 实测 `real 0.04s`，只 import `node:fs` / `node:path` / `node:child_process`，脚本里 `fetch(` 与 `http` 出现 0 次。SkillEvaluator 的 Tier 1 为了扫描还得下载 pinned 的 SkillSpector 与 Gitleaks 二进制；wiser 的仓就是尺子，`git clone` 完立刻能判。CI 里当 pre-commit 用不会因为网络或配额断掉。

**2. 判据是结构，不是分数。** A–F 与 88.8/100 这类综合分把「写了通用词」和「没有反例」压成同一个数字，改一处看不出来。wiser 输出的是可指认的行：`adjective L17 …命名尽量清晰`。同一个 skill 改完再跑，多的那条就是改动引入的。

**3. 两把尺分开，因为它们在测两件事。** 五闸问结构成不成立，`measure` 问正文还剩几句形容词。本机 `taste-skill` 正好卡在**五闸 5/5、违背 11 次**——只有综合分的工具会把它判成高分通过。

**4. 尺子自己可测。** 33 个本地 skill 跑出 0/1/2/3/5/6/7/11/44 九档，跨度写进证据；同行没有一个公布自家尺子的分布，无法知道它是不是二元开关。

**5. 判定能被冻结。** `freeze` 把整版判据与反例存进 `versions/vN/`，发布后改阈值必须开新版本、旧版留着。上面四家都给不出「这一版当时是按什么标准过的」的回查。

要承认的短处：**wiser 不判「这条 skill 真的帮到 agent 了吗」**。盲评那一步（±skill 双跑、判官打分）是人跟 agent 一起做的流程，wiser 只负责把分数与违背数放在同一把尺上，不代替那一步。SkillEvaluator Tier 3 与 `skill-eval` 的 functional 项在这件事上比 wiser 完整。

## 会话导入：跨 agent 读同一个工作区（2026-11-27）

两遍法则原本靠回忆数次数。改成从本机已有的会话记录里数，三家 agent 的记录格式不同，实测能合并。

| 来源 | 记录在哪 | 探到 | 判工作区靠 |
|---|---|---|---|
| `dsh` | `~/.dsh/sessions/<slug>/session-*/session.v4.jsonl.zstd` | 2434 条 | 首行 `cwd`（zstd 只解首行，不整份解压） |
| `claude` | `~/.claude/projects/<slug>/*.jsonl` | 226 条 | 记录里 `cwd` |
| `codex` | `~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl` | 53 条 | 首行 `session_meta.payload.cwd` |

**实测（2026-11-27，本机）**

```
$ node scripts/import.mjs --list-workspaces
  1035  dsh     /Users/apple/Desktop/DSH/dsh-fast-mode
    93  dsh     /Users/apple/Desktop/work/Pet
    83  claude  /Users/apple/Desktop/2026/Revia
  …
583 个工作区、2713 条会话、2.3 秒
```

```
$ node scripts/import.mjs --workspace .../Desktop-work/Symate --since 90d
扫了 2713 条会话（claude / codex / dsh），命中 18 条
用户指令 54 条，重复候选 2 个
1. [1 会话 / 10 次 / codex] 先不管别的了 参考竞品 … AI 味和 AISlop 还是很重
2. [1 会话 / 3 次 / codex] 请修复好每次给我展示的图都显示不完全的异常问题 …
```

同一目录下有 2 条 DSH 会话、16 条 Codex 会话（`/Volumes/US202/...` 与 `/Users/apple/...` 两个前缀），按目录前缀合并后一次扫到；只给当前 agent 是不会同时看到这 18 条的。

**两个坑**

1. **宿主注入的文本也是 `user` 角色。** 首次跑时 11 个候选里 9 个是调度提示、时间戳、目录清单——`Auto schedule: batch now…` 出现 86 次。按前缀（`Auto schedule` / `Auto map` / `Time sampled` / `Fast mode reminder`）与「无中文且多行」两条剔掉后，2165 条降到 53 条，候选 11 个降到 2 个。
2. **同一个会话说 10 次不等于两遍法则。** 排序改成会话数优先，`sessions >= 2` 或 `count >= 3 且带「以后/每次/必须/不要」类词` 才算候选。上面第 1 条落在 1 个会话 10 次，是同一轮里重复催促，不该立 skill。

**为什么不做成通用解析库**：`list()` 与 `turns()` 两个方法就是全部接口，接第四个 agent 只加一个对象。目前没有能力替不存在的格式写适配器，写通用解析层只会猜。

## 返工记录：freeze 把 .git 装进了快照（2026-11-27）

冻结 v2 时 `git add` 报警：`adding embedded git repository: versions/v2`。查下来 `freeze` 只跳过 `versions/`，`.git` 被 `cpSync` 一起拷进快照——v1 建得早（那时还没 `git init`），所以一直没暴露。

- **体积**：v2 快照 172K 变 2.4M，且每冻一版复制一次整个历史
- **仓库**：外层 `git add` 把快照当子模块，克隆下来没有内容，回退能力等于没有

改法：`SKIP = new Set(['versions', '.git', 'node_modules'])`。判据加进「冻结与回退」——**快照里只允许有内容，`.git` / `node_modules` / `versions` 三类不进**。重冻 v2：11 项 / 172K，`git ls-files versions/v2` 能列出每个文件。
