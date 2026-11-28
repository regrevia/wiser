#!/usr/bin/env node
import { readFileSync } from 'node:fs';
const p = process.argv[2];
if (!p) { console.error('用法: check.mjs <reports/last-run.json>'); process.exit(2); }
const r = JSON.parse(readFileSync(p, 'utf8'));
const bad = [];
if (r.dumpBytes < r.prevDumpBytes * 0.8) bad.push('判据2 dump 小于上次 80%');
if (r.verifyTables !== r.prodTables) bad.push('判据4 表数量不一致');
if (r.coreRowDiffPct > 1) bad.push('判据4 核心表行数误差 > 1%');
if (r.countMs > 30000) bad.push('判据4 count 超过 30s');
if (r.archived < 7) bad.push('判据5 归档不足 7 份');
if (r.droppedVerifyDb !== true) bad.push('判据6 临时库未清理');
if (bad.length) { bad.forEach((b) => console.log('✗ ' + b)); process.exit(1); }
console.log('✓ 全部判据通过');
