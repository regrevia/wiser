---
name: wiser
description: 把本机真实做过的一条流程沉淀成窄 skill（一个 skill 只装一条流程），并判定它够不够格发布。用于「以后都按这个来」「同一个做法我已经教过第三次」「把这次的流程沉淀下来」「这个 skill 值不值得发出去」「哪些事我说过两次以上」「这条判据怎么变成可执行的」「把 v1 更新一下」「违背项指到哪一行」。
version: v7
---

# wiser：约束沉淀器

沉淀的不是知识，是**约束**：一条流程里哪些做法必须这样、哪些数字不能超、怎么用机器判出来。管道照 TeamSkill 的提取流程（Session → Atom → Filter → Baby → Main → 人工审查 → 发布 → 回退），只保留判定环节，不建服务端、不做分发。

## 硬闸门

```bash
node ~/.dsh/skills/wiser/scripts/wiser.mjs import [--since 30d]   # 先看当前目录里说过 ≥2 次的是什么（别的工作区加 --workspace）
node ~/.dsh/skills/wiser/scripts/wiser.mjs audit <skill 目录>
node ~/.dsh/skills/wiser/scripts/wiser.mjs add "<流程>" --trigger "用户原话" [--dir <目录> --write]
node ~/.dsh/skills/wiser/scripts/measure.mjs <skill 目录>      # 违背条数，双跑两边用同一把尺
node ~/.dsh/skills/wiser/scripts/score.mjs <skill 目录> --peers ~/.dsh/skills   # 五轴一起量
node ~/.dsh/skills/wiser/scripts/effect.mjs               # 带 skill / 不带 skill 同题两臂，只报差值
node ~/.dsh/skills/wiser/scripts/wiser.mjs freeze <skill 目录> --note "这一版改了什么"
```

五轴各自有门槛，不合成一个总分：**结构**五闸全过、**克制** 0 次违背、**触发**自己那几条 prompt 一条不错、**效果**成对两臂里每一例带 skill 都严格更好、**判别**注入的 7 个已知缺陷全抓到。合成总分会让「哪一轴弱」消失，而强弱判断恰恰在那一轴上。

「带 skill 之后模型有没有变强」就在**效果**这一轴：`effect` 拿同题两臂的产物用同一把尺量，报 `带 skill 0 次 vs 对照 10 次 差 -10`。它不评「写得好不好看」——那要判官，判官原文留在 `evals/runs/<日期>/`；它量的是可复现的那部分：形容词、大词、欠触发、死链、不讲命令这几类是否真的少了。

`audit` exit 0 = 五道全过可发布；1 = 差一两件（还能自己用，不能发）；2 = 个人笔记；3 = 路径下没有 SKILL.md（不是质量结论）。加 `--json` 给机器读。`measure` exit 0 = 0 次违背，1 = 逐条列出。`score` exit 0 = 五轴全过。`effect` exit 0 = 每一例都更强，1 = 有例没更好或没有成对产物。`trigger` 用每个 skill 自己 evals 里的 prompt 当「应该路由到它」的样本，按 description 词面 + 引号原话 + 「说的是 skill 本身」三种信号去猜归属 skill，猜错就是 description 没区分度。`mutate` 把 7 个已知缺陷逐个注进一个副本，看对应规则开不开口——检测器不报错不等于它有用。`freeze` 把整份拷进 `versions/vN/` 再升 `version`，同一版本号不覆盖。

## 会话从哪来

`import` 读本机已有的会话记录，按工作区归类，把用户说过 ≥2 次的话挑出来当候选。三家 agent 的记录格式不同，适配器各写一段、共用一个骨架：

| 来源 | 记录在哪 | 判工作区靠 |
|---|---|---|
| `dsh` | `~/.dsh/sessions/<slug>/session-*/session.v4.jsonl.zstd` | 首行 `cwd`（zstd 只解首行） |
| `claude` | `~/.claude/projects/<slug>/*.jsonl` | 记录里的 `cwd` 字段 |
| `codex` | `~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl` | 首行 `session_meta.payload.cwd` |

接第四个 agent 只写一个对象：`list()` 给会话与 cwd，`turns()` 给 `{role, text}`。已经这么接过三家，实测 2713 条会话 2 秒内扫完，不联网、不调模型。

筛选只认用户本人说的话：宿主注入的调度提示、时间戳、目录清单、系统提醒都是 `user` 角色但不是指令，按前缀与「无中文且多行」剔掉。剩下的话压成骨架（去路径、数字、标点、虚词）再比，同一件事换个说法也撞得上。**同一会话说 10 次的价值低于三个会话各说一次**，排序按会话数优先。

## 五道闸

| 闸 | 门槛 | 反例（这样写就过不了） |
|---|---|---|
| `narrow-one-flow` | 一个 skill 只覆盖一条流程：有 name/description、正文二级标题 ≤9 节、description 无大词 | 「前端设计规范」「各种场景通用」——这是书，不是 skill |
| `judgeable-criteria` | ≥8 条带数字的判据，或 ≥5 条且占正文非标题行 ≥20% | 「要优雅」「注意留白」「避免拥挤」——形容词 |
| `assets-enumerable` | ≥1 个资产：`references/` `reference/` `library/` `assets/` 里的文件，或正文链接指向的真实文件 | 判据、语料、模板全塞在正文里，正文 400 行 |
| `detector-executable` | ≥1 个脚本（本目录 `scripts/` 或正文指向的外部脚本都算），且正文给出可直接复制的命令行 | 「请自行检查」——没有 exit code 的判据等于没有判据 |
| `eval-blind` | ≥3 条 eval，带对照（control / baseline / bad_sample / must_absent） | 只有「期望效果优秀」——自己夸自己 |

## 只沉淀用户想要的

- **两遍法则**：同一做法用户实际做过、或纠正过 agent **≥2 次**才立草稿。agent 自己觉得好用不算，写进 skill 就是替用户做决定。次数从会话记录和已经落地的存点里数，不靠回忆——`import.mjs --workspace <目录>` 给前者，`--stores` 给后者，跨 agent 合并计数。
- **一条流程一个 skill**：狭义的才叫 superpower。写「导出备份并校验」不写「数据库」；写「中文后台表格页」不写「界面设计」。
- **大词黑名单**：description 出现 通用 / 所有场景 / 各种场景 / 全流程 / 一站式 / 最佳实践 判 `narrow-one-flow` 失败。只判 description：正文里的大词常是判据本身（「界面里不允许任何段落」），不能当广度证据。
- **不收不属于流程的**：用户的口味偏好、项目专属路径、一次性的参数，不进 skill，进项目 `AGENTS.md`。

## 晋升四条

对齐 TeamSkill 的 Main 晋升门槛（100 / 20 / 5 三项同时满足），四条全中才算 Main：

1. 判据 ≥5 条带数字，每条写清 **触发条件 + 阈值 + 反例**
2. 检测器跑得起来，`exit 0`，耗时 ≤5 秒
3. 双跑盲评：同题两个新会话（±skill），**`measure` 违背数下降且盲评总分上升**，只满足一项不算；两边产物与判官原文留在 `evals/runs/<日期>/`。带 skill 的那一边必须同时满足 `score` 五轴门槛：结构、克制、效果、判别四条纯离线（`audit` 单次 0.04 秒、零网络依赖、`effect` 只读两臂正文），触发需要同类 skill 一起量；「句子是否更耐读」这一层要判官，不进闸门但结论留档
4. 至少一次真实返工：按这个 skill 做出来的东西被退回过（用户或盲评判官都算），改对了，改法进了判据

Baby 状态就留在本地草稿，不进 `~/.dsh/skills`；四缺一不发布，继续积累证据，不硬凑。

## 冻结与回退

批准即冻结：写进 `SKILL.md` 的数字和反例不能事后暗改。要改就 `freeze` 出新版本、留旧版本；新版本没下结论前，旧版本继续可用。删掉旧版本等于把用户的返工记录一起删了。

## 五步

收语料（`import.mjs` 数次数）→ 抽约束 → 建资产 → 写检测器 → 双跑盲评。细节与语料来源见 [蒸馏五步](references/distill.md)；判据怎么分级、什么不能当判据见 [判据范式](references/paradigm.md)；哪条管道是从 TeamSkill 拿的、哪些故意没拿见 [同源说明](references/teamskill.md)。

## 反模式

- **把文档改名叫 skill**：把一份说明拆成 `references/`，判据和检测器一个没有。
- **判据写成愿望**：「应该简洁」不可判；「一屏 ≤1 个主按钮、设置页 ≤7 行」可判。
- **eval 自评**：agent 知道自己被考，就会照判据写。必须双跑 + 随机盲评。
- **广度换分数**：为了显得丰富，一个 skill 塞五条流程，每条都浅——这是最贵的失败。

## 范例

`~/.dsh/skills/ui-restraint`（判据 + 实测数字 + lint 闸门）、`~/.agents/skills/taste-skill`（247 站点语料 → 发牌 → 实测 → 双跑盲评）。抄形状抄这两个。本仓库自己的双跑记录在 `evals/runs/2026-11-27/`（违背 10 → 0，盲评 2 → 9，一次返工）。
