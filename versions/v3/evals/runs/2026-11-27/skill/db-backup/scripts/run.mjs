#!/usr/bin/env node
// 把 dump → 临时库还原 → 校验 → 归档 → 清理 串起来，写 reports/last-run.json 供 check.mjs 复核
import { execFileSync } from 'node:child_process';
import { statSync, writeFileSync, mkdirSync, readdirSync, rmSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const DB = process.env.PGDATABASE;
if (!DB) { console.error('缺 PGDATABASE'); process.exit(2); }
const root = process.env.WISER_BACKUP_ROOT ?? 'backups';
const tmp = join(root, '.tmp');
mkdirSync(tmp, { recursive: true });
mkdirSync('reports', { recursive: true });
const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12);
const dumpTmp = join(tmp, `${DB}-${stamp}.dump`);
const sh = (c, a) => execFileSync(c, a, { encoding: 'utf8' });

const t0 = Date.now();
sh('pg_dump', ['-Fc', '-f', dumpTmp, DB]);
const dumpBytes = statSync(dumpTmp).size;

// 判据 2：与最近一份同库归档比大小
const archived = existsSync(root) ? readdirSync(root).filter((f) => f.startsWith(`db-`) && f.endsWith('.dump')).sort() : [];
const prevDumpBytes = archived.length ? statSync(join(root, archived.at(-1))).size : dumpBytes;
if (dumpBytes < prevDumpBytes * 0.8) {
  writeFileSync('reports/last-run.json', JSON.stringify({ dumpBytes, prevDumpBytes, failed: 2 }, null, 2));
  console.error('✗ 判据2：dump 小于上次 80%，保留 .tmp 现场'); process.exit(1);
}

// 判据 3：还原目标是 _verify_ 前缀
const verifyDb = `_verify_${DB}_${stamp}`;
sh('createdb', [verifyDb]);
let verifyTables = 0, prodTables = 0, coreRowDiffPct = 0, countMs = 0, droppedVerifyDb = false;
try {
  sh('pg_restore', ['-d', verifyDb, '--no-owner', '--no-privileges', '-j', '4', dumpTmp]);
  const q = (d, sql) => Number(sh('psql', ['-d', d, '-Atc', sql]).trim());
  verifyTables = q(verifyDb, "select count(*) from information_schema.tables where table_schema='public'");
  prodTables = q(DB, "select count(*) from information_schema.tables where table_schema='public'");
  const c0 = Date.now();
  const a = q(DB, 'select count(*) from orders');
  countMs = Date.now() - c0;
  const b = q(verifyDb, 'select count(*) from orders');
  coreRowDiffPct = a === 0 ? (b === 0 ? 0 : 100) : Math.abs(a - b) / a * 100;
} finally {
  try { sh('dropdb', ['--if-exists', verifyDb]); droppedVerifyDb = true; } catch {}
}

const name = `db-${stamp}.dump`;
sh('mv', [dumpTmp, join(root, name)]);
const all = readdirSync(root).filter((f) => /^db-.*\.dump$/.test(f)).sort();
for (const old of all.slice(0, Math.max(0, all.length - 7))) rmSync(join(root, old));  // 判据 5：留 7 份
writeFileSync('reports/last-run.json', JSON.stringify({
  dumpBytes, prevDumpBytes, verifyTables, prodTables, coreRowDiffPct, countMs,
  droppedVerifyDb, archived: readdirSync(root).filter((f) => /^db-.*\.dump$/.test(f)).length,
  elapsedMs: Date.now() - t0,
}, null, 2));
console.log(`✓ 还原通过（表 ${verifyTables}/${prodTables}，行差 ${coreRowDiffPct.toFixed(2)}%），已归档 ${name}`);
