#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

function arg(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  if (index >= 0 && process.argv[index + 1]) return process.argv[index + 1];
  const eq = process.argv.find((a) => a.startsWith(`--${name}=`));
  if (eq) return eq.slice(name.length + 3);
  return fallback;
}

const dbPath = path.resolve(arg('db', process.env.DB_PATH ?? 'apps/api/data/ded.sqlite'));
const outDir = path.resolve(arg('out', process.env.BACKUP_DIR ?? 'backups'));
const keep = Math.max(1, Number(arg('keep', process.env.BACKUP_KEEP ?? 14)));

if (!fs.existsSync(dbPath)) {
  console.error(`Database not found: ${dbPath}`);
  process.exit(1);
}
fs.mkdirSync(outDir, { recursive: true });

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const target = path.join(outDir, `ded-${stamp}.sqlite`);
const db = new Database(dbPath, { readonly: true, fileMustExist: true });
try {
  const check = db.prepare('PRAGMA integrity_check').pluck().get();
  if (check !== 'ok') throw new Error(`SQLite integrity check failed: ${check}`);
  await db.backup(target);
} finally {
  db.close();
}

const files = fs.readdirSync(outDir)
  .filter((name) => /^ded-.*\.sqlite$/.test(name))
  .map((name) => ({ name, mtime: fs.statSync(path.join(outDir, name)).mtimeMs }))
  .sort((a, b) => b.mtime - a.mtime);
for (const old of files.slice(keep)) {
  fs.rmSync(path.join(outDir, old.name), { force: true });
  console.log(`Removed old backup ${old.name}`);
}
console.log(`Backup written to ${target} (${(fs.statSync(target).size / 1024).toFixed(1)} KiB); keeping ${Math.min(files.length, keep)} of ${files.length}`);
