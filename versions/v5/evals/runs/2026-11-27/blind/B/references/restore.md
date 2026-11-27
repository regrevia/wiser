# 临时库还原

```bash
createdb ${DB}_verify_$(date +%H%M)
pg_restore -d ${DB}_verify_$(date +%H%M) --no-owner --no-privileges -j 4 backups/.tmp/x.dump
psql -d ${DB}_verify_$(date +%H%M) -Atc "select count(*) from information_schema.tables where table_schema='public'"
```
表数不一致就是 dump 不完整，直接按 `failure.md` 第 3 条处理，不要重试第二次。
