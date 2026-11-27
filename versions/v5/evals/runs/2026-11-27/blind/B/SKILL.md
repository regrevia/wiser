---
name: verified-db-backup
description: 用户说「导一下库，顺便验一下能不能还原」时用：Postgres 备份并在临时库里真还原一次，通过才落到备份目录。
---

# 可还原验证的数据库备份

一条流程：dump → 临时库还原 → 三项校验 → 通过才归档 → 清理。

## 判据（缺一条就不算做完）

1. 备份一律 `pg_dump -Fc` 到 `backups/.tmp/` 临时名，跑完才 `mv`；中途不得写正式文件名。
2. dump 文件大小必须 ≥ 上一次同库备份的 80%，低于即中止并 exit 1（疑似连错库或空库）。
3. 还原目标库名必须以 `_verify_` 开头，禁止还原到生产库名；库里已有同名库时先 drop。
4. 还原后校验三项，全过才算通过：表数量 == 生产库 `information_schema.tables` 计数；三张核心表行数误差 ≤ 1%；单条 `count(*)` 耗时 ≤ 30s。
5. 归档名固定 `db-YYYYMMDD-HHmm.dump`，目录里保留 ≥ 7 份，第 8 份起删最旧的。
6. 任一步失败：drop 临时库、保留 `.tmp` 现场、写 `logs/backup-YYYYMMDD.log`、exit 1。
7. 全流程硬超时 300s，超时 kill 后按第 6 条处理。
8. 定时任务每天 03:00 触发，stdout 进日志，只有 exit 1 时才发通知。

## 怎么跑

```bash
node scripts/check.mjs reports/last-run.json      # 判据 2/4/5 的机器检查，exit 0 才算通过
```

`scripts/check.mjs` 读本次运行写的 json（dump 字节数、上次同库字节数、临时库表数、生产库表数、三张表行数、备份目录份数），逐条核对上面带数字的判据；任一条不满足打印行号并 exit 1。

## 资产

- `references/restore.md`：临时库怎么建、`pg_restore` 参数、行数对比 SQL。
- `references/failure.md`：六种失败现场的处置（磁盘满、连错库、dump 截断、还原超时、权限、版本不兼容）。
