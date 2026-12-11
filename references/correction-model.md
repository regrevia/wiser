# 纠正数据模型与审阅协议

## 不是用户画像

wiser 的可信产物是一条**有边界的判断**：在哪个任务上下文，模型做了什么，用户纠正了什么，这个纠正被多少独立证据支持。它不从会话推断人格、身份、情绪或与工作无关的属性。

CLI 负责确定性取证，Agent 负责人机协同的语义判断。两者都不因“候选次数多”获得写入长期记忆的权力。

## `wiser.corrections.v1`

`distill` 产出以下顶层字段：

- `scope`：工作区、是否含子项目、会话筛选、来源和时间范围。默认工作区精确匹配，避免误读邻近项目。
- `privacy`：是否只本地、是否请求了常见模式脱敏，以及是否写入长期约束；蒸馏阶段最后一项固定为 `false`。
- `sessions`：发现、选中、读取、失败的会话数。失败不能悄悄从分母消失。
- `events`：待审纠正窗口。
- `session_state`：会话 ID、大小、mtime、工作区等签名，供以后显式增量扫描使用。
- `warnings`：损坏行、不可读文件等；有上限的脱敏不能保证移除全部敏感信息。

事件的核心形状：

```json
{
  "id": "ce_<稳定散列>",
  "review_status": "pending",
  "signals": ["model-deviation", "friction", "stable-intent"],
  "source": { "agent": "claude", "session_id": "...", "turn": 2 },
  "original_task": {},
  "previous_agent": {},
  "user_correction": {},
  "following_agent": {},
  "following_user": {},
  "observed_outcome": "accepted | continued | re-corrected | unobserved",
  "verification": "unverified",
  "interpretation": null
}
```

`observed_outcome` 只描述这条会话的后续，不等于约束得到验证。`interpretation` 初始为空，因为 CLI 不会伪造语义判断。

## 已知召回边界

当前信号主要覆盖中文的明确否定、理解错误、返工、重复纠正和长期意图。普通迭代不当然属于摩擦；同样，隐晦失望、表情反馈、英文纠正、纯编辑 diff 可能漏掉。

证据窗口从最近的任务与模型行为截取，长正文与工具输入会截断，来源文件及 turn 用于回看原文。来源记录损坏、格式变化或用户消息与工具结果混合时，要回到原始会话复核。

## 作用域晋升不是只数次数

- **project**：单条强纠正可以成立，但必须写具体项目与排除范围；批准后可以用于该项目，仍可保持未验证。
- **preference**：至少两个不同工作区、两个独立会话，并且语义上的协作判断一致。相同原话被宿主重复注入不算证据。
- **workflow**：至少两个独立会话支持同一窄流程，或者用一条完全不同的新会话完成验证。单次强纠正默认只能留草稿。

会话数是最低检查，不表示语义支持成立。Agent 合并事件时必须保留全部 `source_event_ids`；遇到冲突先考虑作用域不同，不做多数投票。

## 决定文件

```json
{
  "title": "已有后台表格页不添加产品介绍",
  "type": "workflow",
  "when": "在用户已有后台的数据表格页中增加或调整操作时",
  "scope": {
    "project": null,
    "task": "后台表格页的直接操作",
    "not_for": "产品官网、新手引导页、用户明确要求讲解时"
  },
  "rules": [
    "保留数据与直接操作，不自行添加产品功能介绍。",
    "存在多个主操作时先指出冲突，不把所有操作都改成主按钮。"
  ],
  "counterexamples": [
    "在表格上方加入“轻松管理你的数据”欢迎语和三段功能教程。"
  ],
  "source_event_ids": ["ce_第一个真实事件", "ce_第二个真实事件"],
  "verification": {
    "status": "unverified",
    "session_id": null,
    "tested_at": null,
    "note": ""
  }
}
```

要记录成功验证，把 `status` 改为 `passed`，并填写未参与蒸馏的新 `session_id`、时间和可观察结果。CLI 拒绝把来源会话当验证会话。失败写 `failed` 后不能批准。

## 卡片与原始证据分离

证据包保存原文并默认被本地 `.gitignore` 遮罩；卡片只引用事件 ID。批准表示“用户允许在该作用域采用”，不是“科学证明这条规则普遍适用”。

部署在 skill 目录的已批准 workflow 会写成 `<目录>/<name>/SKILL.md`，description 来自显式 `when`。未批准草稿落成 `.draft.md`，即使显式把输出指向 `SKILL.md` 也会被拒绝。项目卡与偏好卡是 Markdown，宿主怎么加载由用户决定；wiser 不声称注册了一个不存在的全局 `pstack` 运行时。

## 梦境式整理的安全边界

第一版没有 daemon、文件监听或定时任务。未来增量整理可以复用 `session_state`，但新会话和变更会话仍必须进入同一待审协议。后台进程不得直接切换 `status=approved`，不得用来源会话自证 `verification=passed`，也不得删除冲突证据。
