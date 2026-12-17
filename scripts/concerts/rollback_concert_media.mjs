#!/usr/bin/env node
/**
 * Rollback Script for apply_concert_media.mjs
 *
 * Reads scripts/concerts/output/apply_journal.jsonl in reverse order and restores
 * every completed file for a given --show <showId> (or --all) back to its exact
 * original path and untouched original bytes (from originals_backup when present).
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const OUT_DIR = path.join(REPO_ROOT, 'scripts', 'concerts', 'output');
const JOURNAL_PATH = path.join(OUT_DIR, 'apply_journal.jsonl');

function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const rs = fs.createReadStream(filePath);
    rs.on('error', reject);
    rs.on('data', (chunk) => hash.update(chunk));
    rs.on('end', () => resolve(hash.digest('hex')));
  });
}

async function main() {
  const argv = process.argv.slice(2);
  let targetShow = null;
  let all = false;
  let dryRun = false;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--show' && argv[i + 1]) targetShow = argv[++i];
    else if (argv[i] === '--all') all = true;
    else if (argv[i] === '--dry-run') dryRun = true;
  }
  if (!all && !targetShow) {
    console.error('Usage: node rollback_concert_media.mjs --show show-080 [--dry-run]  OR  --all');
    process.exit(1);
  }
  if (!fs.existsSync(JOURNAL_PATH)) {
    console.error(`No journal found at ${JOURNAL_PATH}`);
    process.exit(1);
  }

  const lines = (await fsp.readFile(JOURNAL_PATH, 'utf8')).split(/\r?\n/).filter(Boolean);
  const entries = lines
    .map((l) => JSON.parse(l))
    .filter((r) => r.status === 'completed' && (all || r.showId === targetShow))
    .reverse();

  console.log(`Found ${entries.length} completed journal entries to roll back (${dryRun ? 'DRY RUN' : 'LIVE'}).`);

  let restored = 0;
  for (const r of entries) {
    if (dryRun) {
      console.log(`  [DRY] Restore ${r.sourceFullPath} (from ${r.backupPath ? 'local backup' : r.destFullPath}) and remove ${r.destFullPath}`);
      continue;
    }

    await fsp.mkdir(path.win32.dirname(r.sourceFullPath), { recursive: true });
    if (r.backupPath && fs.existsSync(r.backupPath)) {
      const tmpRestore = `${r.sourceFullPath}.tmp_restore`;
      await fsp.copyFile(r.backupPath, tmpRestore);
      const h = await sha256File(tmpRestore);
      if (h !== r.sha256Original) {
        await fsp.unlink(tmpRestore).catch(() => {});
        throw new Error(`Rollback hash mismatch for ${r.fileName}`);
      }
      await fsp.rename(tmpRestore, r.sourceFullPath);
      if (r.destFullPath.toLowerCase() !== r.sourceFullPath.toLowerCase() && fs.existsSync(r.destFullPath)) {
        await fsp.unlink(r.destFullPath);
      }
    } else if (fs.existsSync(r.destFullPath)) {
      await fsp.rename(r.destFullPath, r.sourceFullPath);
    }
    restored++;
    console.log(`  [RESTORED] ${r.sourceFullPath}`);
  }

  console.log(`Rollback complete: ${restored} file(s) restored.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
