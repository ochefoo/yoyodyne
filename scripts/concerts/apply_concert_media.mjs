#!/usr/bin/env node
/**
 * Zero-Data-Loss Concert Media Organizer & EXIF/XMP Tagger
 *
 * Per-file safety protocol:
 *   1. Hash original on SMB share (SHA-256).
 *   2. Copy original to local SSD staging folder & verify SHA-256 match.
 *   3. Save untouched binary copy to local SSD originals_backup/ (enabled by default).
 *   4. Read baseline critical tags (DateTimeOriginal, CreationDate, GPS, Live Photo ContentIdentifier).
 *   5. Run ExifTool LOCALLY on SSD (never in-place over SMB) to embed Immich/XMP/IPTC/EXIF/QuickTime tags.
 *   6. Verify post-tag file: ExifTool readable, critical tags preserved, new tags present.
 *   7. Copy verified tagged file to destination as `.tmp_tag`, re-hash over SMB to prove bit-exact write.
 *   8. Atomic rename `.tmp_tag` -> final destination path, preserve mtime, then remove old source path.
 *   9. Append record to apply_journal.jsonl (supports resume + full rollback).
 */

import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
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
const DEFAULT_PLAN = path.join(OUT_DIR, 'apply_plan.json');
const JOURNAL_PATH = path.join(OUT_DIR, 'apply_journal.jsonl');
const STAGE_ROOT = path.join(OUT_DIR, '.stage');
const BACKUP_ROOT = path.join(OUT_DIR, 'originals_backup');

const CRITICAL_TAGS = [
  'DateTimeOriginal',
  'CreateDate',
  'CreationDate',
  'GPSLatitude',
  'GPSLongitude',
  'ContentIdentifier',
  'MediaGroupUUID',
  'AssetIdentifier'
];

function parseArgs(argv) {
  const args = {
    plan: DEFAULT_PLAN,
    journal: JOURNAL_PATH,
    backupRoot: BACKUP_ROOT,
    stageRoot: STAGE_ROOT,
    shows: [],
    all: false,
    dryRun: false,
    keepBackup: true,
    concurrency: 4
  };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--plan' && argv[i + 1]) args.plan = argv[++i];
    else if (a === '--journal' && argv[i + 1]) args.journal = argv[++i];
    else if (a === '--backup-dir' && argv[i + 1]) args.backupRoot = argv[++i];
    else if (a === '--stage-dir' && argv[i + 1]) args.stageRoot = argv[++i];
    else if (a === '--show' && argv[i + 1]) args.shows.push(argv[++i]);
    else if (a === '--all') args.all = true;
    else if (a === '--dry-run') args.dryRun = true;
    else if (a === '--no-backup') args.keepBackup = false;
    else if (a === '--concurrency' && argv[i + 1]) args.concurrency = Math.max(1, Number(argv[++i]));
  }
  return args;
}

function findExifTool() {
  const candidates = [
    path.join(process.env.LOCALAPPDATA || '', 'Programs', 'ExifTool', 'exiftool.exe'),
    'C:\\Program Files\\ExifTool\\exiftool.exe',
    'C:\\Program Files (x86)\\ExifTool\\exiftool.exe',
    'exiftool.exe',
    'exiftool'
  ];
  for (const c of candidates) {
    if (c.includes('\\') && fs.existsSync(c)) return c;
  }
  return 'exiftool';
}

function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const rs = fs.createReadStream(filePath);
    rs.on('error', reject);
    rs.on('data', (chunk) => hash.update(chunk));
    rs.on('end', () => resolve(hash.digest('hex')));
  });
}

async function runExifTool(exiftoolPath, args) {
  const { stdout, stderr } = await execFileAsync(exiftoolPath, args, {
    windowsHide: true,
    maxBuffer: 10 * 1024 * 1024
  });
  return { stdout, stderr };
}

async function readMetadataSnapshot(exiftoolPath, filePath) {
  const tagArgs = [
    '-j',
    '-charset', 'utf8',
    '-api', 'QuickTimeUTC',
    ...CRITICAL_TAGS.map((t) => `-${t}`),
    '-XMP:Title',
    '-XMP:Description',
    '-XMP:Subject',
    '-XMP:HierarchicalSubject',
    '-EXIF:ImageDescription',
    '-IPTC:Keywords',
    '-Keys:Title',
    '-Keys:Description',
    '-Keys:Keywords',
    filePath
  ];
  const { stdout } = await runExifTool(exiftoolPath, tagArgs);
  const arr = JSON.parse(stdout);
  return arr[0] || {};
}

function buildExifToolArgFileLines(ext, metadata) {
  const lines = [
    '-charset',
    'utf8',
    '-m',
    '-P',
    '-overwrite_original',
    '-api',
    'QuickTimeUTC'
  ];

  const isVideo = ['.mov', '.mp4', '.m4v', '.3gp'].includes(ext);
  const isJpegOrTiff = ['.jpg', '.jpeg', '.tif', '.tiff'].includes(ext);

  // Universal XMP tags (read natively by Immich, Lightroom, DigiKam, etc.)
  lines.push(`-XMP:Title=${metadata.title}`);
  lines.push(`-XMP:Description=${metadata.description}`);
  lines.push('-XMP:Subject=');
  for (const kw of metadata.keywords) {
    lines.push(`-XMP:Subject+=${kw}`);
  }
  lines.push('-XMP:HierarchicalSubject=');
  for (const hkw of metadata.hierarchicalKeywords) {
    lines.push(`-XMP:HierarchicalSubject+=${hkw}`);
  }

  if (isVideo) {
    // QuickTime / MP4 native keys (Apple Photos + Immich video indexing)
    lines.push(`-Keys:Title=${metadata.title}`);
    lines.push(`-Keys:Description=${metadata.description}`);
    lines.push(`-Keys:Keywords=${metadata.keywords.join(', ')}`);
    lines.push(`-ItemList:Title=${metadata.title}`);
    lines.push(`-ItemList:Description=${metadata.description}`);
  } else {
    // Photo EXIF Description
    lines.push(`-EXIF:ImageDescription=${metadata.description}`);
    if (isJpegOrTiff) {
      // IPTC + Windows Explorer XP tags for JPEG/TIFF
      lines.push(`-IPTC:ObjectName=${metadata.title.slice(0, 64)}`);
      lines.push(`-IPTC:Caption-Abstract=${metadata.description}`);
      lines.push('-IPTC:Keywords=');
      for (const kw of metadata.keywords) {
        lines.push(`-IPTC:Keywords+=${kw}`);
      }
      lines.push(`-EXIF:XPTitle=${metadata.title}`);
      lines.push(`-EXIF:XPKeywords=${metadata.keywords.join(';')}`);
    }
  }

  return lines;
}

function verifyPreservedTags(before, after, metadata) {
  const issues = [];
  for (const tag of CRITICAL_TAGS) {
    const bVal = before[tag];
    const aVal = after[tag];
    if (bVal !== undefined && bVal !== null && bVal !== '') {
      if (aVal === undefined || aVal === null || aVal === '') {
        issues.push(`Lost critical tag ${tag} (was: ${JSON.stringify(bVal)})`);
      } else if (String(aVal) !== String(bVal)) {
        issues.push(`Changed critical tag ${tag} (was: ${JSON.stringify(bVal)}, now: ${JSON.stringify(aVal)})`);
      }
    }
  }

  if (after.Title !== metadata.title && after['XMP:Title'] !== metadata.title) {
    issues.push(`Title did not verify (got: ${JSON.stringify(after.Title || after['XMP:Title'])})`);
  }

  const subj = after.Subject || after['XMP:Subject'];
  const subjArr = Array.isArray(subj) ? subj : subj ? [subj] : [];
  if (!subjArr.includes('Concert')) {
    issues.push(`XMP:Subject missing "Concert" (got: ${JSON.stringify(subj)})`);
  }

  return issues;
}

async function loadCompletedSet(journalPath) {
  const completed = new Set();
  if (!fs.existsSync(journalPath)) return completed;
  const raw = await fsp.readFile(journalPath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const rec = JSON.parse(line);
      if (rec.status === 'completed' && rec.sourceFullPath) {
        completed.add(rec.sourceFullPath.toLowerCase());
      }
    } catch {}
  }
  return completed;
}

async function appendJournal(journalPath, record) {
  await fsp.appendFile(journalPath, JSON.stringify(record) + '\n', 'utf8');
}

async function processItem(exiftoolPath, show, item, options) {
  const { keepBackup, stageRoot, backupRoot, journalPath } = options;
  const stageDir = path.join(stageRoot, show.showId);
  const stagedFile = path.join(stageDir, item.fileName);
  const argFile = path.join(stageDir, `${item.fileName}.exifargs.txt`);
  const backupDir = path.join(backupRoot, show.showId);
  const backupFile = path.join(backupDir, item.fileName);
  const remoteTmpPath = `${item.destFullPath}.tmp_tag`;

  await fsp.mkdir(stageDir, { recursive: true });

  try {
    // 1. Verify source exists & hash original over SMB
    const srcStat = await fsp.stat(item.sourceFullPath);
    if (srcStat.size === 0) throw new Error('Source file is 0 bytes');
    const sha256Original = await sha256File(item.sourceFullPath);

    // 2. Ensure destination doesn't collide with an unrelated existing file
    const samePath = item.sourceFullPath.toLowerCase() === item.destFullPath.toLowerCase();
    if (!samePath && fs.existsSync(item.destFullPath)) {
      throw new Error(`Destination already exists: ${item.destFullPath}`);
    }

    // 3. Stage to local SSD & verify bit-exact copy
    await fsp.copyFile(item.sourceFullPath, stagedFile);
    const stagedOrigHash = await sha256File(stagedFile);
    if (stagedOrigHash !== sha256Original) {
      throw new Error(`Staging hash mismatch (${stagedOrigHash} !== ${sha256Original})`);
    }

    // 4. Optional local SSD backup of untouched original
    let savedBackupPath = null;
    if (keepBackup) {
      await fsp.mkdir(backupDir, { recursive: true });
      if (!fs.existsSync(backupFile)) {
        await fsp.copyFile(stagedFile, backupFile);
      }
      const backupHash = await sha256File(backupFile);
      if (backupHash !== sha256Original) {
        throw new Error(`Backup hash mismatch (${backupHash} !== ${sha256Original})`);
      }
      savedBackupPath = backupFile;
    }

    // 5. Read baseline critical metadata before tagging
    const beforeMeta = await readMetadataSnapshot(exiftoolPath, stagedFile);

    // 6. Write metadata locally on SSD via ExifTool UTF-8 argfile
    const argLines = buildExifToolArgFileLines(item.ext.toLowerCase(), show.metadata);
    argLines.push(stagedFile);
    await fsp.writeFile(argFile, argLines.join('\n') + '\n', 'utf8');

    try {
      await runExifTool(exiftoolPath, ['-@', argFile]);
    } catch (err) {
      throw new Error(`ExifTool write failed: ${err.stderr || err.message}`);
    }

    // 7. Post-tag verification on SSD BEFORE touching NAS
    const taggedStat = await fsp.stat(stagedFile);
    if (taggedStat.size === 0) throw new Error('Tagged file became 0 bytes');
    const afterMeta = await readMetadataSnapshot(exiftoolPath, stagedFile);
    const issues = verifyPreservedTags(beforeMeta, afterMeta, show.metadata);
    if (issues.length > 0) {
      throw new Error(`Post-tag verification failed: ${issues.join('; ')}`);
    }
    const sha256Tagged = await sha256File(stagedFile);

    // 8. Verified commit to NAS: mkdir -> write .tmp_tag -> re-hash over SMB -> atomic rename -> remove old source
    await fsp.mkdir(show.destAbsDir, { recursive: true });
    await fsp.copyFile(stagedFile, remoteTmpPath);
    await fsp.utimes(remoteTmpPath, srcStat.atime, srcStat.mtime).catch(() => {});

    const remoteTmpHash = await sha256File(remoteTmpPath);
    if (remoteTmpHash !== sha256Tagged) {
      await fsp.unlink(remoteTmpPath).catch(() => {});
      throw new Error(`NAS write hash mismatch (${remoteTmpHash} !== ${sha256Tagged})`);
    }

    if (samePath) {
      // Atomic replace in same directory
      const oldBak = `${item.sourceFullPath}.old_orig`;
      await fsp.rename(item.sourceFullPath, oldBak);
      try {
        await fsp.rename(remoteTmpPath, item.destFullPath);
        await fsp.unlink(oldBak);
      } catch (e) {
        if (!fs.existsSync(item.sourceFullPath) && fs.existsSync(oldBak)) {
          await fsp.rename(oldBak, item.sourceFullPath).catch(() => {});
        }
        throw e;
      }
    } else {
      await fsp.rename(remoteTmpPath, item.destFullPath);
      const destStat = await fsp.stat(item.destFullPath);
      if (destStat.size !== taggedStat.size) {
        throw new Error(`Dest size mismatch after rename (${destStat.size} !== ${taggedStat.size}); old source preserved!`);
      }
      await fsp.unlink(item.sourceFullPath);
    }

    // 9. Journal completion
    await appendJournal(journalPath, {
      timestamp: new Date().toISOString(),
      status: 'completed',
      showId: show.showId,
      fileName: item.fileName,
      sourceFullPath: item.sourceFullPath,
      destFullPath: item.destFullPath,
      backupPath: savedBackupPath,
      sizeOriginal: srcStat.size,
      sizeTagged: taggedStat.size,
      sha256Original,
      sha256Tagged,
      preservedContentIdentifier: beforeMeta.ContentIdentifier || null
    });

    return {
      fileName: item.fileName,
      sizeOriginal: srcStat.size,
      sizeTagged: taggedStat.size,
      contentId: beforeMeta.ContentIdentifier || null,
      gpsPreserved: Boolean(beforeMeta.GPSLatitude && afterMeta.GPSLatitude)
    };
  } finally {
    await fsp.unlink(argFile).catch(() => {});
    await fsp.unlink(stagedFile).catch(() => {});
  }
}

async function main() {
  const args = parseArgs(process.argv);
  if (!args.all && args.shows.length === 0) {
    console.error('Usage: node apply_concert_media.mjs --show show-080 [--dry-run] [--no-backup]  OR  --all');
    process.exit(1);
  }

  const exiftoolPath = findExifTool();
  const { stdout: verOut } = await runExifTool(exiftoolPath, ['-ver']);
  console.log(`ExifTool ${verOut.trim()} (${exiftoolPath})`);

  const plan = JSON.parse(await fsp.readFile(args.plan, 'utf8'));
  const selectedShows = args.all
    ? plan.shows
    : plan.shows.filter((s) => args.shows.includes(s.showId));

  if (selectedShows.length === 0) {
    console.error('No matching shows found in plan.');
    process.exit(1);
  }

  const completedSet = await loadCompletedSet(args.journal);
  const totalSelectedFiles = selectedShows.reduce((acc, s) => acc + s.items.length, 0);
  console.log(`Selected ${selectedShows.length} show(s) (${totalSelectedFiles} files). Previously completed in journal: ${completedSet.size}`);
  console.log(`Mode: ${args.dryRun ? 'DRY RUN (no writes)' : 'LIVE'} | Concurrency: ${args.concurrency} | Local originals backup: ${args.keepBackup ? args.backupRoot : 'OFF'}`);

  let okCount = 0;
  let skippedCount = 0;
  let failCount = 0;
  const failures = [];
  const tStart = Date.now();

  for (const show of selectedShows) {
    const pendingItems = [];
    for (const item of show.items) {
      if (completedSet.has(item.sourceFullPath.toLowerCase())) {
        skippedCount++;
      } else {
        pendingItems.push(item);
      }
    }

    if (pendingItems.length === 0) {
      console.log(`[SKIP SHOW] ${show.showId} | ${show.destRelDir} (all ${show.fileCount} files already completed)`);
      continue;
    }

    console.log(`\n=== ${show.showId} | ${show.date} ${show.headliner} @ ${show.venue} (${pendingItems.length}/${show.fileCount} pending) ===`);
    console.log(`  Dest: ${show.destAbsDir}`);

    if (args.dryRun) {
      for (const item of pendingItems) {
        console.log(`  [DRY] ${item.sourceRelPath} -> ${item.destRelPath}`);
        okCount++;
      }
      continue;
    }

    let nextIdx = 0;
    let showOk = 0;
    let showFail = 0;
    const workers = Array.from({ length: Math.min(args.concurrency, pendingItems.length) }, async () => {
      while (true) {
        const i = nextIdx++;
        if (i >= pendingItems.length) break;
        const item = pendingItems[i];
        try {
          const res = await processItem(exiftoolPath, show, item, {
            keepBackup: args.keepBackup,
            stageRoot: args.stageRoot,
            backupRoot: args.backupRoot,
            journalPath: args.journal
          });
          okCount++;
          showOk++;
          if (pendingItems.length <= 25 || showOk % 25 === 0 || showOk + showFail === pendingItems.length) {
            const extra = [
              res.gpsPreserved ? 'GPS ok' : null,
              res.contentId ? 'LiveID ok' : null
            ].filter(Boolean).join(', ');
            console.log(`  [OK ${showOk}/${pendingItems.length}] ${item.fileName} (${(res.sizeOriginal / 1024).toFixed(0)}KB -> ${(res.sizeTagged / 1024).toFixed(0)}KB${extra ? ` | ${extra}` : ''})`);
          }
        } catch (err) {
          failCount++;
          showFail++;
          failures.push({ showId: show.showId, fileName: item.fileName, source: item.sourceFullPath, error: err.message });
          console.error(`  [FAIL] ${item.fileName}: ${err.message}`);
          await appendJournal(args.journal, {
            timestamp: new Date().toISOString(),
            status: 'failed',
            showId: show.showId,
            fileName: item.fileName,
            sourceFullPath: item.sourceFullPath,
            destFullPath: item.destFullPath,
            error: err.message
          });
        }
      }
    });
    await Promise.all(workers);
    const elapsedMin = ((Date.now() - tStart) / 60000).toFixed(1);
    console.log(`  Show done: ${showOk} ok, ${showFail} failed | Total progress: ${okCount + skippedCount}/${totalSelectedFiles} (${elapsedMin}m elapsed)`);
  }

  const totalSec = ((Date.now() - tStart) / 1000).toFixed(1);
  console.log(`\n=== SUMMARY (${totalSec}s) ===`);
  console.log(`Succeeded: ${okCount} | Skipped (already done): ${skippedCount} | Failed: ${failCount}`);
  if (failures.length > 0) {
    console.log('Failures:', failures);
    process.exit(2);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
