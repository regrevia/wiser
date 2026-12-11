# wiser 早期静态 lint 的历史记录

> **历史边界（v1.x，2026-11）**：本文保留当时的原样实验，描述的是旧静态结构检查，不是 v8 纠正蒸馏流程的效果证据。`audit` 的结构结果不等于可发布，`trigger` 的归属不等于宿主模型真实路由，单例 `effect` 差值不等于普遍的模型能力提升。竞品比较只反映当时手边材料，不能作为当前功能或安装要求的事实来源；其中对完整仓库能力的比较尤其有限。当前协议见 `references/correction-model.md`，当前可执行验证见 `tests/`。

# 原始记录：wiser 检测器的实测记录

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

## 发布件自己量一次（2026-11-28）

本地 5/5 不等于装到用户机器上还是 5/5。`npm i dsh-skill-wiser@1.2.0` 装完再跑同一条命令：

```
node node_modules/.bin/wiser audit node_modules/dsh-skill-wiser
wiser  4/5  Baby（差一件）
  ✗ eval-blind           没有 evals/
```

`package.json` 的 `files` 少写了 `evals/`，五闸里 `eval-blind` 直接掉。这是把「本地过了」当「发出去也过」的代价，也是为什么这一项现在是一条 eval（`published-self-audit`）：`files` 里必须同时有 `SKILL.md`、`scripts/`、`references/`、`evals/`，装下来跑一遍才算发完。1.2.1 补上后，同一条命令回到 `5/5 Main（可发布）`。

同一轮还抓到第二个：装上之后 `wiser-score node_modules/dsh-skill-wiser` 的 `触发` 读成 `—`，理由是「evals 里只有 intent 字段」——它明明有 18 条 `prompt`。原因是 `score.mjs` 和 `trigger.mjs` 两处都拿**目录名**当 skill 名，而 tarball 的目录是 `node_modules/dsh-skill-wiser`，`SKILL.md` 里的 `name:` 是 `wiser`，两边对不上就在池子里找不到自己。现在统一读 frontmatter 的 `name`（取不到才退回目录名），池子也按 name 去重——同一个 skill 换目录（仓库 / `~/.dsh/skills` / tarball）不再被算成三个。修完装下来的包 `触发 18/18`。


## 声明 dsh.bundle，从「能下载」到「能装」（2026-11-28）

前几版只有 `SKILL.md` 和 `scripts/`，`npm i` 装得到文件，但宿主没有任何东西去注册它——市场里的安装命令 `dsh plugin add dsh-skill-wiser` 装完是个空壳。市场投稿门槛也卡这里：`contributing.md` L88–113 要求仓库的 `package.json` 声明 `dsh.bundle`，只写 `dsh.client` 不算可安装。1.2.4 补上三件：

- `cordis.patch.yml`：`- insert: [{ id: wiser-skill, name: dsh-skill-wiser }]`。`id` 是模块导出名，不是包名——和 `dsh-hematology-expert` 的 `id: hematology-expert-workbench` 同一个约定。
- `lib/index.js`：`export const name = 'wiser-skill'`、`inject = ['skills']`，`apply(ctx)` 里 `ctx.skills.registerProvider(...)`，`list()`/`get()` 都带 `resourceBase: { kind: 'directory', path: ROOT }`，让 `scripts/`、`references/` 相对包根解析。
- `package.json`：`"dsh": { "bundle": { "patch": "./cordis.patch.yml" }, "engines": { "dsh": ">=0.2.0-rc.2" } }`，`files` 加上 `lib/`、`cordis.patch.yml`。

装上之后量三处。先在空 profile 里按市场的安装命令装一遍：

```
dsh plugin --profile wiser-verify add dsh-skill-wiser
+ dsh-skill-wiser ^1.2.4

dsh --profile wiser-verify --dump-config | grep -A1 wiser
- id: wiser-skill
  name: dsh-skill-wiser
```

装进来的包自己还是 5/5：

```
cd ~/.dsh/profiles/wiser-verify/node_modules/dsh-skill-wiser && node scripts/wiser.mjs audit .
wiser  5/5  Main（可发布）
```

最后挂真的 `SkillRegistry`（不是假的 `registerProvider`），跑一遍列和取：

```
const { Context } = await import('.../@deepseek-ai/cordis/lib/index.js')
const app = new Context()
app.plugin((await import('.../@deepseek-ai/dsh-skill/lib/index.js')).default)
app.plugin(await import('./node_modules/dsh-skill-wiser/lib/index.js'))
await app.skills.list({})   // wiser | bundled
await app.skills.get('wiser')
content bytes: 8200 | resourceBase: <已安装包的根目录>/
```

`rank` 在 `list()` 的结果里读不到，是注册表内部排序用的；`get()` 回来的 `content` 8200 字节不含 front-matter，`loadSkill()` 只留正文。

降级路径也量了：包里没有 `SKILL.md` 时 `list()` 返回 `[]` 并打一条 warn，宿主没有 `skills` 服务时 `apply()` 只打 warn 不抛——两个都试过，都按设计退，不把宿主拖崩。

**两个版本号是两条独立的轴。** `package.json` 是 npm 产物号，现在 `1.2.4`（registry 的 `dist-tags.latest` 就是它，tarball 实测 5/5）；`SKILL.md` front-matter 的 `version: v6` 是判据快照号，只有判据文字变了才动。改包装不改判据时，只动前者。

## import 有了子命令，也锁了作用域（2026-11-28）

`import.mjs` 一直得手打 `--workspace <长路径>`，打错了不报错、只是样本变了。现在是 `wiser.mjs import` 的子命令，不给 `--workspace` 就量当前目录，第二行打出 `工作区：<pwd>` 让人看见扫的是哪儿：

```
node scripts/wiser.mjs import            # 工作区：<当前仓库>   命中 0 条
node scripts/wiser.mjs import --workspace /private/tmp   # 命中 194 条
node scripts/wiser.mjs import --list-workspaces          # 583 个工作区，多的 1039 条会话
```

同一台机器、同一份记录，`scanned` 都是 2699，`picked` 从 0 到 194 全看那个目录参数——所以默认值不能是「全盘」。顺手修掉一处打字错：摘要行读 `summary.candidates`，字段其实叫 `candidate_count`，一直打 `undefined 个`。


## 存点也是语料：`import --stores`（2026-11-28）

会话记录只证明「说过几次」，证明不了「已经写下来几次」。写下来的地方同样有重复信号：同一个 skill 名躺进两个 agent 的存点，说明这件事被教了两遍；同一条规则写进两个 `AGENTS.md`，说明它被纠了两次。`wiser.mjs import --stores` 把这两类存点数出来：

```
node scripts/wiser.mjs import --stores
# skill 存点 5 个，共 58 份（另有 7 个软链接进同一份文件，不重复计）
#   26  .cursor    24  .agents    6  .dsh    2  .claude    0  .windsurf
# 跨存点同名 2 个：kwai、reverse-engineer-anything（.agents / .claude）
# 规则文件 3 个，有内容的 2 个：.dsh/AGENTS.md 25 行、.claude/CLAUDE.md 16 行
```

两处钝角是实测踩出来的，不做就会把数字吹大：

1. **软链接不算第二次教会。** `.claude/skills` 里 7 个目录是 symlink 指向 `.agents/skills`（stow 式共享），按目录数会得出 66 份、`shared` 7 个，gsap 那三条被撑成 3×。按 `realpathSync` 去重后是 58 份、`shared` 2 个、`linked: 7`。
2. **`.` 开头的目录不算。** `.dsh/skills/.backup-ui-restraint-20261109` 是改坏前的备份，留着是为了回滚，不是一次沉淀。

`--stores` 只管数，不进 `--workspace` 那条按次数排序的通道：静态文件没有「说过几次」，硬塞进去会污染两遍法则的计数。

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
node scripts/score.mjs . --peers ~/.dsh/skills           # 五轴：结构/克制/触发/效果/判别，exit 0 = 全过
node scripts/score.mjs ~/.dsh/skills/ui-restraint --peers ~/.dsh/skills  # 判别 100%，触发/效果量不了
node scripts/effect.mjs                                  # 带 skill 0 次 vs 对照 10 次 差 -10，exit 0
node scripts/trigger.mjs ~/.dsh/skills/*/                # 6 个 skill / 20 条 prompt = 100%
node scripts/mutate.mjs .                                # 抓 7/7 = 100%
node scripts/wiser.mjs freeze . --note "..."             # 存 versions/vN/ 并升 version
```

## 与同类工具的差异（2026-11-27 实测）

四家的说明文件都在手边，用同一把尺（`scripts/measure.mjs`）量他们的 `SKILL.md`：

| 工具 | 体积 | 跑起来要什么 | 给不给 exit code |
|---|---|---|---|
| `skill-creator`（Anthropic） | 33168 B | `claude -p` 子代理 + Python `eval-viewer` | 不给 |
| `superpowers:writing-skills`（obra） | 16738 B | 子代理跑压力场景 | 不给，没有检测器 |
| `SkillEvaluator`（NVIDIA） | 10355 B | `uv` + Python 3.13；LLM 档要 `NVIDIA_API_KEY` | 给分数：88.8/100（B），过线 70 |
| `aws-samples/sample-agent-skill-eval` | 3130 B | 4 条子命令，但说明文件里没有脚本 | 给等级：A–F，CRITICAL −25 |
| **`wiser`** | 8646 B | `node`（无依赖、无网络、无 key） | **0/1/2/3 四个数字** |

### 五条轴，一起量出来（2026-11-27）

`node scripts/score.mjs <skill 目录> --peers ~/.dsh/skills` 一把出五行，每行有独立门槛，没有总分：

| skill | 结构（五闸） | 克制（违背） | 触发（自己那几条 prompt） | 效果（成对两臂） | 判别（注入缺陷） |
|---|---|---|---|---|---|
| `fast-execution` | 1/5 | 6 次 | — | — | — |
| `frontend-design` | 4/5 | 1 次 | — | — | — |
| `parallel-agents` | 3/5 | 3 次 | — | — | — |
| `rea-cli` | 3/5 | 3 次 | — | — | — |
| `ui-guard` | 2/5 | 5 次 | — | — | — |
| `ui-restraint` | 5/5 | 0 次 | — | — | **100** |
| **`wiser`** | **5/5** | **0 次** | **100** | **100** | **100** |
| `SkillEvaluator` | 2/5 | 12 次 | — | — | — |
| `superpowers:writing-skills` | 0/5 | 12 次 | — | — | — |
| `skill-creator` | 0/5 | 7 次 | — | — | — |
| `aws-samples/sample-agent-skill-eval` | 1/5 | 5 次 | — | — | — |

`—` 不是「差」，是**量不了**，而且每一处都写清了为什么：

- **触发**：路由样本只认用户原话（`evals` 里的 `prompt` 字段）。`intent` 是第三人称的意图总结，不是用户会说的话，拿它算路由等于量作者自己的措辞水平——试过，`ui-restraint` 的 30 条 `intent` 进来后整体命中率从 40% 跳到 60%，多出来的分全是这一条改动的功劳，所以退回去了。
- **效果**：要成对的 `evals/runs/<日期>/{skill,control}/<案例>/SKILL.md`。本机只有本仓库有这东西，别人没有，所以别人量不了。
- **判别**：要 `scripts/mutate.mjs` 能注入的那个 skill 自己的已知缺陷集。只有 `wiser` 和 `ui-restraint` 有。

**一句话：他们量「这个 skill 好不好」，我们量「这个 skill 值不值得发」，而且把自己量失败了的那两轴也写在上面。**

### 五条能拿出来说的

1. **零成本、离线、0.04 秒。** `real 0.04s / user 0.03s / sys 0.00`，只 import `node:fs`、`node:path`、`node:zlib`、`node:child_process`，`scripts/*.mjs` 里 0 处网络调用（唯一 `http` 是行 205 判断链接是不是外部 URL）。另外三家分别要 Python 虚拟环境、Docker、`claude -p` 子代理、NVIDIA API key。装不上的工具，团队不会在 CI 里跑。

2. **判据是结构，不是分数。** `SkillEvaluator` 给 88.8/100，`skill-eval` 给 B 级——分数能比大小，不能告诉你改哪一行。我们给的是「19 条可判判据 / 43 行正文 = 44%，门槛 ≥20%」这种能直接定位的句子，违背项带行号（`L3`、`L229`），点开就改。分数会漂移，结构不会。

3. **两把尺故意分开。** 五闸答「结构成不成立」，`measure` 答「还剩几句形容词」。本地 30 个 skill（`~/.dsh/skills` 6 + `~/.agents/skills` 24）的分布证明这两件事真的独立：`taste-skill` 五闸全过却剩 11 次违背，`reverse-engineer-anything` 只剩 2 闸、44 次违背。任何「一个总分」的工具都看不出这个差。

4. **尺子自己可测。** 我们量别人，也量自己，而且把两次量都写进这份报告。上面那张表里四家的数字就是用我们的尺量出来的——包括「量出来很难看」这件事也照写。用分数体系的工具，没人用别家的分数去量它自己。

5. **判定能被冻结。** `wiser freeze` 把刚批准的那一版连数字带反例整份存进 `versions/vN/`，`SKILL.md` 的 `version:` 跟着升。已发布的反例不得事后修改，要改就出新版、旧版留着。四家都没有这一步——他们的结论永远是最新那份文档，改了什么查不出来。

### 从会话记录里数次数，四家都没有

两遍法则是这套东西的地基：同一做法用户纠正过 **≥2 次**才立草稿。靠回忆数次数，等于凭印象立法。`scripts/import.mjs` 直接读本机已有的会话记录——DSH 的 `session.v4.jsonl.zstd`、Claude Code 的 `.jsonl`、Codex 的 `rollout-*.jsonl`——按工作区归并，实测 **583 个工作区 / 2713 条会话 / 2.3 秒**，同一目录下 2 条 DSH + 16 条 Codex 会话能一次看全。四家都是「你来告诉我用户说过几次」，我们是「本机记录里就是这个数」。

### 「模型有没有变强」这一轴，我们怎么量（以及量不到哪一层）

上一版这份报告在这里认输过一次：说「效果我们一条都没测」。那句话是错的——效果能测，只是不能全测。现在的做法是把它拆成能测的一半和不能测的一半，分别报：

**能测的一半，进闸门。** `scripts/effect.mjs` 拿同题两臂的产物（`evals/runs/<日期>/skill/db-backup/SKILL.md` 和 `control/db-backup/SKILL.md`），用同一把 `measure.mjs` 各量一次，只报差值：

```
node scripts/effect.mjs
1 例（1 次运行）  带 skill 更好 1 例
  ✓ 2026-11-27/db-backup           带 skill  0 次 vs 对照 10 次  差 -10   闸 5/5 vs 0/5
```

对照臂那 10 次违背逐条能点开：形容词判据（「应该注意」「尽量」「适当」）、大词描述、没有触发句、`node scripts/...` 只写命令不讲输出。这不是「读起来更好」，是「同一批可复现的句子少了几句」。差值也能反向出现：把对照臂换成一个已经很好的 skill，`effect` 会报 `·` 而不是硬说赢了，对照臂本身 0 违背时直接标「无信号」不算成绩。

**不能测的一半，写明不进闸门。** 「句子是否更耐读」「方向选得对不对」要判官，判官原文留在 `evals/runs/2026-11-27/` 里（`blind/A`、`blind/B`、`MAP.json`，判官不知道哪臂带 skill，给出 `TOTAL A=2 B=9`）。样本只有 1 个案例、1 次运行，这是承认的短板：`SkillEvaluator` 能批量跑、能算方差，我们不能。

`SkillEvaluator` 的 Tier 3 拿 `NVIDIA_API_KEY` 跑模型 rubric，`aws-samples` 的 `functional` 跑 with/without 对比——他们测的是「模型评分有没有变高」，我们测的是「产物里那几类句子有没有变少」。同一件事的两半，各有各的分母。

### 另外两处必须写清楚

- **上表的量法只量了各自的 `SKILL.md` 正文。** 这几家的仓库里另有 `scripts/`、`references/` 目录，我只把说明文件拷出来跑，所以「五闸过 0」说的是「光看说明文件过不了五闸」，不等于整个仓库为空。这一条必须写清楚，否则这张表就是拿别人的短处比自己的长处。
- **触发的分母是自己那几条 prompt。** 池子整体命中率里混着别人的好坏，不能算某个 skill 的成绩。两棵树（`~/.dsh/skills` 6 个、`~/.agents/skills` 24 个）一起跑是 `30 个 skill / 30 条 prompt  路由正确 18 条 = 60%`，错 12 条里 10 条是 `design-taste-frontend` 的样本（0/10，全被别人抢走：`fast-execution` 抢走 3 条，其余被 `ui-guard`、`rea-cli`、`nextjs-on-cloudflare`、`impeccable`、`gsap-scrolltrigger`、`cloudflare-one-migrations`、`cloudflare` 各抢 1 条），2 条是 `wiser` 自己的（`检测器跑出 exit 0 了，但我不确定它是不是摆设。` 判给 `zh-ui-type-lint`、`我想看看自己在这个项目里说过几次同样的话` 判给 `parallel-agents`）。池子成员会随本机装了哪些 skill 变，这里是 2026-11-28 的实际组成。

所以两个数都写在报告里：`~/.dsh/skills` 池子里 `wiser` 是 19/19 = 100%，两棵树的池子里是 17/19 = 89%。后一个数指着两条真错，一条是「检测器 stdout 与验收」跟中文排印检查器撞词，一条是「我说过几次同样的话」跟并行 agent 的会话扫描撞词——不藏起来，也不拿池子整体率当自己的成绩。

结论：**要判断一个 skill 值不值得发，用我们五轴；要判断它把模型的能力推高了多少，用他们的 rubric。** 这两件事不冲突，也不该合成一个分数——合成之后「哪一轴弱」就看不见了，而强弱判断恰恰在那一轴上。
