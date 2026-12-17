#!/usr/bin/env node
/**
 * Builds the deterministic dry-run Synology organize + EXIF plan (apply_plan_synology.json)
 * by merging synology_pass1_matches.json + pass1_2026_matches.json against the updated
 * venue details in src/_data/concerts.json.
 */

import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const OUT_DIR = path.join(REPO_ROOT, 'scripts', 'concerts', 'output');

const SYNOLOGY_ROOT = '\\\\10.0.1.2\\home\\Photos\\PhotoLibrary';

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
    const k = v.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(v);
  }
  return out;
}

async function main() {
  const syn = JSON.parse(await fsp.readFile(path.join(OUT_DIR, 'synology_pass1_matches.json'), 'utf8'));
  const p26 = JSON.parse(await fsp.readFile(path.join(OUT_DIR, 'pass1_2026_matches.json'), 'utf8'));
  const concerts = JSON.parse(await fsp.readFile(path.join(REPO_ROOT, 'src', '_data', 'concerts.json'), 'utf8'));
  const concertById = new Map(concerts.shows.map((s) => [s.id, s]));

  const mergedMap = new Map();
  for (const s of syn.shows || []) {
    if ((s.matches || []).length > 0) {
      mergedMap.set(s.show.id, { show: s.show, matches: [...s.matches] });
    }
  }
  for (const s of p26.shows || []) {
    if ((s.matches || []).length > 0 && !mergedMap.has(s.show.id)) {
      const fixedMatches = s.matches.map((m) => ({
        ...m,
        relPath: m.relPath.startsWith('2026\\') ? m.relPath : `2026\\${m.relPath}`
      }));
      mergedMap.set(s.show.id, { show: s.show, matches: fixedMatches });
    }
  }

  const shows = [...mergedMap.values()].sort((a, b) => a.show.date.localeCompare(b.show.date));
  const planShows = [];
  const seenDest = new Map();
  const collisions = [];
  let totalFiles = 0;
  let totalBytes = 0;

  for (const entry of shows) {
    const cShow = concertById.get(entry.show.id) || entry.show;
    const showId = cShow.id;
    const date = cShow.date;
    const headliner = cShow.headliner;
    const venue = cShow.venue;
    const cityState = cShow.cityState || '';
    const openers = cShow.openers || [];
    const [year, month] = date.split('-');

    const folder = sanitizeFolderName(`${date} ${headliner}`);
    const destRelDir = path.win32.join(year, month, folder);
    const destAbsDir = path.win32.join(SYNOLOGY_ROOT, destRelDir);

    const title = `${date} — ${headliner} @ ${venue}`;
    const descParts = [`${headliner} @ ${venue}${cityState ? `, ${cityState}` : ''} (${date})`];
    if (openers.length) descParts.push(`Openers: ${openers.join(', ')}`);
    descParts.push(`Archive: ${showId}`);
    const description = descParts.join(' | ');

    const keywords = uniqueNonEmpty(['Concert', headliner, ...openers, venue, cityState, showId]);
    const hierarchicalKeywords = uniqueNonEmpty([
      'Concert',
      `Concert|${headliner}`,
      ...openers.map((o) => `Concert|${o}`),
      `Venue|${venue}`,
      cityState ? `Location|${cityState}` : '',
      `Show|${showId}`
    ]);

    const photoStems = new Set();
    for (const m of entry.matches) {
      if (m.mediaType === 'photo') {
        const dir = path.win32.dirname(m.relPath);
        const base = path.win32.basename(m.relPath, path.win32.extname(m.relPath));
        photoStems.add(`${dir}\\${base}`.toLowerCase());
      }
    }

    const items = [];
    for (const m of entry.matches) {
      const dir = path.win32.dirname(m.relPath);
      const base = path.win32.basename(m.relPath, path.win32.extname(m.relPath));
      const isLive = m.mediaType === 'video' && photoStems.has(`${dir}\\${base}`.toLowerCase());
      const destRelPath = path.win32.join(destRelDir, m.fileName);
      const destFullPath = path.win32.join(destAbsDir, m.fileName);
      const k = destFullPath.toLowerCase();
      if (seenDest.has(k)) {
        collisions.push({ destFullPath, firstSource: seenDest.get(k), secondSource: m.fullPath });
      } else {
        seenDest.set(k, m.fullPath);
      }
      totalFiles++;
      totalBytes += m.sizeBytes || 0;
      items.push({
        showId,
        fileName: m.fileName,
        ext: m.ext,
        mediaType: m.mediaType,
        isLivePhotoCompanion: isLive,
        sizeBytes: m.sizeBytes,
        sourceRelPath: m.relPath,
        sourceFullPath: m.fullPath,
        destRelPath,
        destFullPath,
        matchedLocalTime: m.matchedLocalTime
      });
    }

    planShows.push({
      showId,
      date,
      year,
      month,
      headliner,
      openers,
      venue,
      cityState,
      destRelDir,
      destAbsDir,
      metadata: { title, description, keywords, hierarchicalKeywords },
      fileCount: items.length,
      livePhotoCompanions: items.filter((i) => i.isLivePhotoCompanion).length,
      totalBytes: items.reduce((a, i) => a + (i.sizeBytes || 0), 0),
      items
    });
  }

  const plan = {
    generatedAt: new Date().toISOString(),
    mediaRoot: SYNOLOGY_ROOT,
    totalShows: planShows.length,
    totalFiles,
    totalBytes,
    totalGB: Number((totalBytes / (1024 ** 3)).toFixed(2)),
    collisions,
    shows: planShows
  };

  const outPath = path.join(OUT_DIR, 'apply_plan_synology.json');
  await fsp.writeFile(outPath, JSON.stringify(plan, null, 2), 'utf8');

  console.log(`=== SYNOLOGY PLAN GENERATED ===`);
  console.log(`Shows: ${plan.totalShows} | Files: ${plan.totalFiles} | Total Size: ${plan.totalGB} GB | Collisions: ${collisions.length}`);
  for (const s of planShows) {
    const srcDirs = [...new Set(s.items.map((i) => path.win32.dirname(i.sourceRelPath)))].join(', ');
    console.log(`  ${s.showId} | ${srcDirs} -> ${s.destRelDir} (${s.fileCount} files, ${(s.totalBytes / 1048576).toFixed(1)} MB)`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
