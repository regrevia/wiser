# wiser

从本机真实会话里找出：**模型哪里跑偏、用户怎么纠正、后续有没有改对**，经人工确认后形成有作用域、有证据、可撤回的窄约束。

不是统计“同一句话说过几次”，也不是生成用户人格画像。

```text
一组会话 / 一条会话
→ 原任务 → 模型行为 → 用户纠正 → 修正结果
→ Agent 审阅 + 人工批准
→ 项目约束 / 跨项目偏好 / 窄 SKILL
→ 到未见会话里验证
```

## 为什么是 skill + CLI

wiser 本身是一个 skill：Agent 负责判断纠正语义、归并同类偏差、写清适用范围。按需启动的 CLI 负责读取和截取三类记录，不需要网络、模型 key 或常驻进程：

- Claude Code：`~/.claude/projects/**/*.jsonl`
- Codex CLI：`~/.codex/sessions/**/*.jsonl`
- DSH：`~/.dsh/sessions/**/session.v4.jsonl.zstd`

它不替宿主加载一个不存在的“pstack 运行时”。项目与偏好产物是 Markdown；可迁移 workflow 会写成标准的 `<目录>/<name>/SKILL.md`，是否填写实际加载目录由用户决定。

## 装

```sh
dsh plugin --profile desktop add dsh-skill-wiser   # 桌面版
dsh plugin --profile web add dsh-skill-wiser       # dsh web
```

## 取出一个项目的纠正证据

需要 Node `>=22.15`。运行开发版不需要安装依赖：

```bash
git clone https://github.com/regrevia/wiser.git
cd wiser

node scripts/wiser.mjs distill \
  --workspace /path/to/project \
  --out /path/to/project/.wiser/review
```

只看一条会话，并遮罩常见敏感模式：

```bash
node scripts/wiser.mjs distill \
  --session <id 或片段> --out <新的私有目录> --redact
```

默认只看指定工作区的同级记录，不包含父子项目。需要子项目时显式加 `--include-subprojects`。`--from claude|codex|dsh|auto`、`--since 30d` 可以缩小范围；`--json` 输出结构化报告。

生成四份材料：

- `evidence.json`：待审事件窗口。每条含原任务、前一轮模型行为与工具动作、用户纠正、下一轮结果，以及稳定的 `ce_*` 来源 ID。
- `review.md`：供 wiser skill 与用户逐段审阅。
- `decision.template.json`：决定模板，不是已经成立的规则；重复扫描不会覆盖它。
- `sessions.json`：会话签名，供以后显式增量整理复用。

**此阶段不产生或启用长期约束。** 候选仍可能是普通改稿，CLI 只做高召回证据截取；语义判断交给宿主 Agent 和用户。

## 从证据到约束

在支持 skill 的宿主中加载 wiser，审阅 `review.md`，把决定写入单独的 JSON。然后：

```bash
# 预览：不写文件
node scripts/wiser.mjs promote \
  --decision <decision.json> --evidence <.../evidence.json>

# 保存 draft：仍未批准
node scripts/wiser.mjs promote \
  --decision <decision.json> --evidence <.../evidence.json> \
  --out <私有草稿目录> --write

# 用户看完规则、反例、作用域并明确批准后，才写到所选生效目录
node scripts/wiser.mjs promote \
  --decision <decision.json> --evidence <.../evidence.json> \
  --out <用户指定的约束目录> --approved --write
```

机器检查与人工审阅共同守住三条边界：单次事件不能直接批准成 workflow；跨项目 preference 至少需要两个工作区和两个独立会话；`passed` 验证不能使用证据包中的任何来源会话。已有卡不会被覆盖。未批准草稿默认使用 `.draft.md`，不会冒名成可加载的 `SKILL.md`。

`approved` 只是用户允许在该作用域使用，并不等于效果好。要标为验证通过，必须在新任务中观察旧偏差是否真的减少，填写不同的验证会话 ID 与结果。

完整字段和例子见 [纠正数据模型](references/correction-model.md)。

## 为“梦境式整理”预留，但暂不后台运行

当前没有 daemon、文件监听或定时任务。未来可以让安静时运行的进程增量读取会话、归并待审候选，但后台只能补充证据，不能自行批准、改写长期行为或用来源会话自证效果。

## 隐私边界

读取与摘要都在本机进行，默认不写文件。新证据目录会自带覆盖全部内容的 `.gitignore`；如果已有目录不满足该条件，CLI 会拒绝写入。

`--redact` 只遮罩常见邮箱、home 路径、Bearer token 和明显密钥模式，**不是完整脱敏**。证据可能包含代码和私有会话，不要直接分享。约束卡只引用事件 ID，不复制原对话，发布前仍需人工审阅。

## 旧静态 lint 仍保留，但不再代表“可发布”

```bash
node scripts/wiser.mjs audit <skill 目录>     # 结构声明 lint，非质量认证
node scripts/measure.mjs <skill 目录>        # 作者自定的文本规则
node scripts/import.mjs --workspace <目录>   # 旧：重复原话计数，不做语义聚类
```

`trigger` 是词法匹配模拟，不是宿主模型触发率；`effect`、`score` 是旧辅助指标，不再作为 wiser 主工作流的效果证据。早期实验保留在 `evidence/report.md`，不是新纠正蒸馏流程的用户采用或能力证明。

## 开发与验证

```bash
npm test
npm run check
```

测试使用合成的 Claude、Codex、DSH 会话，覆盖纠正窗口、工具结果过滤、普通迭代、作用域、脱敏、隐私输出、审批门禁与 CLI 集成；无需读取开发者真实会话。CI 跑 Node 22 和 24。

当前局限：抽取信号以中文为主；隐晦纠正和纯编辑 diff 可能漏掉；语义归并质量需要在真实外部使用中继续验证。wiser 不靠自身评分证明这一点。
