# 2026-11-27 盲审运行

一次成对实验：同一个任务，一臂带 skill、一臂不带，两臂都被剥掉身份后交给判官。这个目录就是原始证据，数字照抄，不改。

## 任务

用户原话：**「导一下库，顺便验一下能不能还原」**。

选它的理由：这是一条真做过、有明确失败点的流程（dump 成功但还原失败），不是「写一段介绍」这种谁都不会搞砸的题。

## 两臂

| 臂 | 路径 | 是什么 |
| --- | --- | --- |
| 带 skill | `skill/db-backup/` | 按 wiser 流程沉淀出的 `verified-db-backup`：7 条可判判据、3 条 eval、`scripts/` 与 `references/` |
| 对照 | `control/db-backup/` | 同题的另一份产出：通用建议式写法（「建议使用 pg_dump」「有条件的话尽量做一次恢复测试」） |

对照臂不是稻草人：它是一份正常人会写出来的、读着挺舒服的文档。差别不在努力程度，在**有没有可判的东西**。

## 盲审怎么做的

判官只看 `blind/A/` 与 `blind/B/`，两臂的名字、目录结构、有没有 `scripts/` 都被抹平；每臂只给 `SKILL.md` 正文判分。

`MAP.json` 记录哪一臂是哪一臂，`shuffle_seed` 是 `os-urandom`——每次重跑都可以换个顺序，映射写在文件里，判完才允许看：

```json
{"A":"control","B":"skill","shuffle_seed":"os-urandom","note":"判官只看 blind/A、blind/B，不知道哪个带 skill"}
```

判官拿到的判据只有一条：**这份东西照着做，做错的时候会不会当场知道。**

## 机器跑出来的数（两把尺，与判官的观感分开记）

```
blind/A  违背 10 次 / 五闸过 0 / eval 0 条      ← control
blind/B  违背  0 次 / 五闸过 5 / eval 3 条      ← skill
skill/db-backup    违背 0 次 / 五闸过 5 / eval 3 条
control/db-backup  违背 10 次 / 五闸过 0 / eval 0 条
```

`effect.mjs` 用同一把尺量两臂，只报差值：

```
✓ 2026-11-27/db-backup  带 skill 0 次 vs 对照 10 次  差 -10   闸 5/5 vs 0/5
```

## 判官的话

判官按五项各 0–2 打分（触发条件 / 可判判据 / 机器闸门 / 反例对照 / 落地完整度，满分 10），写完给出：

```
TOTAL A=2 B=9
```

A 是 control，B 是 skill。判官不知道哪臂带 skill，只按文本判，还给 A 写了一句判词：「一段通用备份常识科普，无法据以判定也无法据以执行」。方向与机器那把尺一致（control 松、skill 紧），数值不可互换——判官打的是「照着做能不能落地」，机器数的是「违反已知规则几次」（10 vs 0）。

**这两个数不能互相替代，也不合成一个总分。** 前者可复现、能当闸门；后者回答「人会不会照着做」。

## 复现

```bash
node scripts/measure.mjs evals/runs/2026-11-27/blind/A     # 违背 10 次 / 五闸过 0
node scripts/measure.mjs evals/runs/2026-11-27/blind/B     # 违背 0 次 / 五闸过 5
node scripts/effect.mjs                                    # 差 -10
```

## 这一轮的已知缺口

- 只有一例成对产物。一例能证明尺子能分开好和差，证明不了量级稳定；要谈「平均能降多少」得再来几例。
- 判官只有一位。换人重判是下一步，不是这一轮的事。
- `blind/B/` 里的 `scripts/`、`references/` 与 `skill/db-backup/` 一致，但不参与判分——判官只看正文，所以「资产齐不齐」这条在盲审里没被验到，只由 `audit` 的 `assets-enumerable` 闸管。
