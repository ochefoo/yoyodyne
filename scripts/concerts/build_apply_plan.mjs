#!/usr/bin/env node
/**
 * Builds the deterministic dry-run move + metadata plan (apply_plan.json)
 * from pass2_matches.json.
 *
 * Rules locked in by user:
 *   - 32 Pass 1 shows (including the 3 GPS outliers, including Live Photo .MOV companions)
 *   - Gap Probe items excluded (visually verified as non-concert family/home photos)
 *   - Folder layout: YYYY\MM\YYYY-MM-DD <Headliner> (creating MM folders when needed)
 *   - Venue corrections:
 *       show-074 (2023-03-09 Thumpasaurus) -> Asheville Music Hall
 *       show-073 (2022-10-15 Calexico)     -> The Visulite Theater
 */

import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..');

const OUT_DIR = path.join(REPO_ROOT, 'scripts', 'concerts', 'output');
const PASS2_PATH = path.join(OUT_DIR, 'pass2_matches.json');
const PLAN_PATH = path.join(OUT_DIR, 'apply_plan.json');
const MEDIA_ROOT = '\\\\THEFATMAN\\family\\Jon\\Photos';

const VENUE_OVERRIDES = {
  'show-070': { venue: 'Carolina Theatre', cityState: 'Durham, NC' },
  'show-073': { venue: 'The Visulite Theater', cityState: 'Charlotte, NC' },
  'show-074': { venue: 'Asheville Music Hall', cityState: 'Asheville, NC' },
  'show-076': { venue: 'The Fillmore Charlotte', cityState: 'Charlotte, NC' }
};

function sanitizeFolderName(name) {
  return name
    .replace(/[<>:"/\\|?*]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/, '');
}

function uniqueNonEmpty(arr) {
  const seen = new Set();
  const out = [];
  for (const item of arr) {
    const v = String(item || '').trim();
    if (!v) continue;
    const key = v.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(v);
  }
  return out;
}

async function main() {
  const pass2 = JSON.parse(await fsp.readFile(PASS2_PATH, 'utf8'));
  const targetShows = (pass2.shows || []).filter((s) => s.pass === 'pass1' && (s.matches || []).length > 0);

  const destPathsSeen = new Map();
  const collisions = [];
  const planShows = [];
  let totalFiles = 0;
  let totalBytes = 0;

  for (const entry of targetShows) {
    const origShow = entry.show;
    const override = VENUE_OVERRIDES[origShow.id] || {};
    const venue = override.venue || origShow.venue;
    const cityState = override.cityState || origShow.cityState || '';
    const headliner = origShow.headliner;
    const date = origShow.date;
    const [year, month] = date.split('-');
    const openers = origShow.openers || [];

    const showFolderName = sanitizeFolderName(`${date} ${headliner}`);
    const destRelDir = path.win32.join(year, month, showFolderName);
    const destAbsDir = path.win32.join(MEDIA_ROOT, destRelDir);

    const title = `${date} — ${headliner} @ ${venue}`;
    const descParts = [
      `${headliner} @ ${venue}${cityState ? `, ${cityState}` : ''} (${date})`
    ];
    if (openers.length) descParts.push(`Openers: ${openers.join(', ')}`);
    descParts.push(`Archive: ${origShow.id}`);
    const description = descParts.join(' | ');

    const keywords = uniqueNonEmpty([
      'Concert',
      headliner,
      ...openers,
      venue,
      cityState,
      origShow.id
    ]);

    const hierarchicalKeywords = uniqueNonEmpty([
      'Concert',
      `Concert|${headliner}`,
      ...openers.map((o) => `Concert|${o}`),
      `Venue|${venue}`,
      cityState ? `Location|${cityState}` : '',
      `Show|${origShow.id}`
    ]);

    const items = [];
    for (const m of entry.matches) {
      const destRelPath = path.win32.join(destRelDir, m.fileName);
      const destFullPath = path.win32.join(destAbsDir, m.fileName);
      const destKey = destFullPath.toLowerCase();

      if (destPathsSeen.has(destKey)) {
        collisions.push({
          destFullPath,
          firstSource: destPathsSeen.get(destKey),
          secondSource: m.fullPath
        });
      } else {
        destPathsSeen.set(destKey, m.fullPath);
      }

      totalFiles++;
      totalBytes += m.sizeBytes || 0;

      items.push({
        showId: origShow.id,
        fileName: m.fileName,
        ext: m.ext,
        mediaType: m.mediaType,
        isLivePhotoCompanion: Boolean(m.isLivePhotoCompanion),
        sizeBytes: m.sizeBytes,
        sourceRelPath: m.relPath,
        sourceFullPath: m.fullPath,
        destRelPath,
        destFullPath,
        matchedLocalTime: m.matchedLocalTime,
        gpsStatus: m.gpsStatus,
        distanceMiles: m.distanceMiles
      });
    }

    planShows.push({
      showId: origShow.id,
      date,
      year,
      month,
      headliner,
      openers,
      venue,
      cityState,
      destRelDir,
      destAbsDir,
      metadata: {
        title,
        description,
        keywords,
        hierarchicalKeywords
      },
      fileCount: items.length,
      livePhotoCompanions: items.filter((i) => i.isLivePhotoCompanion).length,
      totalBytes: items.reduce((acc, i) => acc + (i.sizeBytes || 0), 0),
      items
    });
  }

  const plan = {
    generatedAt: new Date().toISOString(),
    mediaRoot: MEDIA_ROOT,
    totalShows: planShows.length,
    totalFiles,
    totalBytes,
    totalGB: Number((totalBytes / (1024 ** 3)).toFixed(2)),
    collisions,
    shows: planShows
  };

  await fsp.writeFile(PLAN_PATH, JSON.stringify(plan, null, 2), 'utf8');

  console.log(`=== APPLY PLAN GENERATED ===`);
  console.log(`Shows: ${plan.totalShows} | Files: ${plan.totalFiles} | Total Size: ${plan.totalGB} GB | Collisions: ${collisions.length}`);
  for (const s of planShows) {
    const mb = (s.totalBytes / (1024 * 1024)).toFixed(1);
    console.log(`  ${s.showId} | ${s.destRelDir} (${s.fileCount} files, ${s.livePhotoCompanions} live .MOV, ${mb} MB) -> Venue: ${s.venue}`);
  }
  if (collisions.length > 0) {
    console.error('\nCOLLISIONS DETECTED:', collisions);
    process.exit(1);
  }
  console.log(`\nPlan written to: ${PLAN_PATH}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
