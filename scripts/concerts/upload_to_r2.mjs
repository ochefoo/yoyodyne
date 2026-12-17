#!/usr/bin/env node
/**
 * Uploads all prepared web media (photos, thumbnails, transcoded H.264 MP4s, posters)
 * from scripts/concerts/output/web_media/ to Cloudflare R2 bucket `yoyodyne-concerts-media`.
 *
 * Uses `wrangler r2 object put --remote` with immutable Cache-Control headers and
 * tracks uploaded keys in r2_upload_journal.jsonl for instant resume.
 */

import { execFile } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..');

const OUT_DIR = path.join(REPO_ROOT, 'scripts', 'concerts', 'output');
const WEB_ROOT = path.join(OUT_DIR, 'web_media');
const MANIFEST_PATH = path.join(OUT_DIR, 'web_media_manifest.json');
const JOURNAL_PATH = path.join(OUT_DIR, 'r2_upload_journal.jsonl');
const BUCKET = 'yoyodyne-concerts-media';

function parseArgs(argv) {
  const args = { concurrency: 6, dryRun: false };
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === '--concurrency' && argv[i + 1]) args.concurrency = Math.max(1, Number(argv[++i]));
    else if (argv[i] === '--dry-run') args.dryRun = true;
  }
  return args;
}

async function loadUploadedSet() {
  const set = new Set();
  if (!fs.existsSync(JOURNAL_PATH)) return set;
  const raw = await fsp.readFile(JOURNAL_PATH, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const rec = JSON.parse(line);
      if (rec.status === 'uploaded' && rec.key) set.add(rec.key);
    } catch {}
  }
  return set;
}

async function uploadOne(item) {
  const wranglerJs = path.join(REPO_ROOT, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
  const args = [
    wranglerJs,
    'r2', 'object', 'put', `${BUCKET}/${item.key}`,
    '--file', item.localPath,
    '--content-type', item.contentType,
    '--cache-control', 'public,max-age=31536000,immutable',
    '--remote'
  ];
  await execFileAsync(process.execPath, args, {
    cwd: REPO_ROOT,
    windowsHide: true,
    shell: false,
    maxBuffer: 10 * 1024 * 1024
  });
}

async function main() {
  const args = parseArgs(process.argv);
  const manifest = JSON.parse(await fsp.readFile(MANIFEST_PATH, 'utf8'));
  const uploaded = await loadUploadedSet();

  const tasks = [];
  for (const show of manifest.shows) {
    for (const p of show.photos) {
      tasks.push({ key: p.key, localPath: path.join(WEB_ROOT, ...p.key.split('/')), contentType: 'image/jpeg' });
      tasks.push({ key: p.thumbKey, localPath: path.join(WEB_ROOT, ...p.thumbKey.split('/')), contentType: 'image/jpeg' });
    }
    for (const v of show.videos) {
      tasks.push({ key: v.key, localPath: path.join(WEB_ROOT, ...v.key.split('/')), contentType: 'video/mp4' });
      tasks.push({ key: v.posterKey, localPath: path.join(WEB_ROOT, ...v.posterKey.split('/')), contentType: 'image/jpeg' });
    }
  }

  const pending = tasks.filter((t) => !uploaded.has(t.key) && fs.existsSync(t.localPath));
  console.log(`R2 Upload (${BUCKET}): ${tasks.length} total objects, ${uploaded.size} already uploaded, ${pending.length} pending.`);
  if (args.dryRun) return;

  let idx = 0, done = 0, failed = 0;
  const t0 = Date.now();
  const failures = [];

  const workers = Array.from({ length: Math.min(args.concurrency, pending.length) }, async () => {
    while (true) {
      const i = idx++;
      if (i >= pending.length) break;
      const item = pending[i];
      let attempt = 0;
      let ok = false;
      let lastErr = null;
      while (attempt < 3 && !ok) {
        attempt++;
        try {
          await uploadOne(item);
          ok = true;
        } catch (err) {
          lastErr = err;
          await new Promise((r) => setTimeout(r, 1500 * attempt));
        }
      }
      if (ok) {
        done++;
        await fsp.appendFile(JOURNAL_PATH, JSON.stringify({
          timestamp: new Date().toISOString(),
          status: 'uploaded',
          key: item.key,
          sizeBytes: fs.statSync(item.localPath).size
        }) + '\n', 'utf8');
        if (done <= 10 || done % 25 === 0 || done === pending.length) {
          console.log(`  Uploaded: ${done}/${pending.length} (${((Date.now() - t0) / 1000).toFixed(0)}s) [${item.key}]`);
        }
      } else {
        failed++;
        failures.push({ key: item.key, error: lastErr?.message || String(lastErr) });
        console.error(`  [FAIL] ${item.key}: ${lastErr?.message}`);
      }
    }
  });

  await Promise.all(workers);
  console.log(`\n=== R2 UPLOAD COMPLETE (${((Date.now() - t0) / 1000).toFixed(1)}s) ===`);
  console.log(`Uploaded: ${done} | Already done: ${uploaded.size} | Failed: ${failed}`);
  if (failed > 0) {
    console.error('Failures:', failures);
    process.exit(2);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
