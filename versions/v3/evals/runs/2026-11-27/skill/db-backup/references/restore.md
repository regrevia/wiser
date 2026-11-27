# 临时库还原

```bash
VERIFY_DB="_verify_${DB}_$(date +%H%M%S)"   # 前缀式，且只取一次时间
createdb "$VERIFY_DB"
pg_restore -d "$VERIFY_DB" --no-owner --no-privileges -j 4 backups/.tmp/x.dump
psql -d "$VERIFY_DB" -Atc "select count(*) from information_schema.tables where table_schema='public'"
```
表数不一致就是 dump 不完整，直接按 `failure.md` 第 3 条处理，不要重试第二次。
