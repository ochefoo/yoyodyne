#!/usr/bin/env node
/**
 * Prepares all curated photos (1600px + 480px JPEGs, auto-rotated, GPS stripped)
 * and curated videos (web H.264 MP4 max 1280px + faststart + poster JPG, GPS stripped)
 * into scripts/concerts/output/web_media/ and writes web_media_manifest.json.
 *
 * Processes 2026 shows FIRST so Synology's 2026 source files are read before any
 * chronological move batch reaches 2026. Resumable: skips already-built outputs.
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
const SELECTION_PATH = path.join(OUT_DIR, 'curated_selection.json');
const WEB_ROOT = path.join(OUT_DIR, 'web_media');
const MANIFEST_PATH = path.join(OUT_DIR, 'web_media_manifest.json');
const RESIZE_PS1 = path.join(__dirname, 'resize_photo_wic.ps1');

function findFfmpegTools() {
  const base = path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WinGet', 'Packages');
  if (fs.existsSync(base)) {
    for (const d of fs.readdirSync(base)) {
      if (!d.startsWith('Gyan.FFmpeg')) continue;
      const pkgDir = path.join(base, d);
      for (const sub of fs.readdirSync(pkgDir)) {
        const ff = path.join(pkgDir, sub, 'bin', 'ffmpeg.exe');
        const fp = path.join(pkgDir, sub, 'bin', 'ffprobe.exe');
        if (fs.existsSync(ff)) return { ffmpeg: ff, ffprobe: fs.existsSync(fp) ? fp : 'ffprobe' };
      }
    }
  }
  return { ffmpeg: 'ffmpeg', ffprobe: 'ffprobe' };
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function slugStem(fileName) {
  const base = path.win32.basename(fileName, path.win32.extname(fileName));
  return base
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'media';
}

async function probeMedia(ffprobe, filePath) {
  try {
    const { stdout } = await execFileAsync(ffprobe, [
      '-v', 'error',
      '-select_streams', 'v:0',
      '-show_entries', 'stream=width,height:format=duration',
      '-of', 'json',
      filePath
    ], { windowsHide: true });
    const j = JSON.parse(stdout);
    const st = j.streams?.[0] || {};
    const dur = j.format?.duration ? Math.round(Number(j.format.duration)) : null;
    return { width: st.width || null, height: st.height || null, durationSec: dur };
  } catch {
    return { width: null, height: null, durationSec: null };
  }
}

async function runPool(items, concurrency, fn) {
  let idx = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (true) {
      const i = idx++;
      if (i >= items.length) break;
      await fn(items[i], i);
    }
  });
  await Promise.all(workers);
}

async function main() {
  const argv = process.argv.slice(2);
  let concurrency = 3;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--concurrency' && argv[i + 1]) concurrency = Math.max(1, Number(argv[++i]));
  }

  const { ffmpeg, ffprobe } = findFfmpegTools();
  console.log(`Using FFmpeg: ${ffmpeg}`);

  const selection = JSON.parse(await fsp.readFile(SELECTION_PATH, 'utf8'));

  // Order 2026 shows FIRST (so Synology 2026 originals are read before any move reaches 2026), then chronological
  const orderedShows = [
    ...selection.shows.filter((s) => s.date.startsWith('2026')),
    ...selection.shows.filter((s) => !s.date.startsWith('2026'))
  ];

  const photoTasks = [];
  const videoTasks = [];
  const manifestByShow = new Map();

  for (const show of orderedShows) {
    const showDir = path.join(WEB_ROOT, 'concerts', show.showId);
    const thumbDir = path.join(showDir, 'thumbs');
    const posterDir = path.join(showDir, 'posters');
    await fsp.mkdir(thumbDir, { recursive: true });
    await fsp.mkdir(posterDir, { recursive: true });

    const selPhotos = (show.photos || []).filter((p) => p.selected);
    const selVideos = (show.videos || []).filter((v) => v.selected);

    const photoManifestEntries = [];
    selPhotos.forEach((p, idx) => {
      const fileSlug = `${pad2(idx + 1)}-${slugStem(p.fileName)}.jpg`;
      const fullOut = path.join(showDir, fileSlug);
      const thumbOut = path.join(thumbDir, fileSlug);
      const entry = {
        key: `concerts/${show.showId}/${fileSlug}`,
        thumbKey: `concerts/${show.showId}/thumbs/${fileSlug}`,
        fileName: p.fileName,
        takenAt: p.matchedLocalTime,
        width: null,
        height: null,
        sizeBytes: null
      };
      photoManifestEntries.push(entry);
      photoTasks.push({ showId: show.showId, src: p.nasFullPath, fullOut, thumbOut, entry });
    });

    const videoManifestEntries = [];
    selVideos.forEach((v, idx) => {
      const baseSlug = `${pad2(idx + 1)}-${slugStem(v.fileName)}`;
      const mp4Out = path.join(showDir, `${baseSlug}.mp4`);
      const posterOut = path.join(posterDir, `${baseSlug}.jpg`);
      const entry = {
        key: `concerts/${show.showId}/${baseSlug}.mp4`,
        posterKey: `concerts/${show.showId}/posters/${baseSlug}.jpg`,
        fileName: v.fileName,
        takenAt: v.matchedLocalTime,
        width: null,
        height: null,
        durationSec: null,
        sizeBytes: null
      };
      videoManifestEntries.push(entry);
      videoTasks.push({ showId: show.showId, src: v.nasFullPath, mp4Out, posterOut, entry });
    });

    manifestByShow.set(show.showId, {
      showId: show.showId,
      date: show.date,
      headliner: show.headliner,
      venue: show.venue,
      photos: photoManifestEntries,
      videos: videoManifestEntries
    });
  }

  console.log(`\n=== STEP 1: Optimizing ${photoTasks.length} photos (1600px + 480px JPEGs, GPS stripped) ===`);
  let pDone = 0, pSkipped = 0, pFailed = 0;
  const t0 = Date.now();

  await runPool(photoTasks, Math.min(4, concurrency + 1), async (t) => {
    try {
      const exists = fs.existsSync(t.fullOut) && fs.existsSync(t.thumbOut) && fs.statSync(t.fullOut).size > 0;
      if (exists) {
        pSkipped++;
      } else {
        const { stdout } = await execFileAsync('powershell', [
          '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', RESIZE_PS1,
          '-SrcPath', t.src, '-FullOutPath', t.fullOut, '-ThumbOutPath', t.thumbOut
        ], { windowsHide: true });
        const m = stdout.trim().match(/(\d+)x(\d+)/);
        if (m) {
          t.entry.width = Number(m[1]);
          t.entry.height = Number(m[2]);
        }
      }
      if (!t.entry.width) {
        const pr = await probeMedia(ffprobe, t.fullOut);
        t.entry.width = pr.width;
        t.entry.height = pr.height;
      }
      t.entry.sizeBytes = fs.statSync(t.fullOut).size;
      pDone++;
      if (pDone % 25 === 0 || pDone === photoTasks.length) {
        console.log(`  Photos: ${pDone}/${photoTasks.length} (cached: ${pSkipped}, failed: ${pFailed})`);
      }
    } catch (err) {
      pFailed++;
      console.error(`  [PHOTO FAIL] ${t.showId}/${t.entry.fileName}: ${err.message}`);
    }
  });

  console.log(`Photos done in ${((Date.now() - t0) / 1000).toFixed(1)}s (${pDone} ok, ${pFailed} failed).`);

  console.log(`\n=== STEP 2: Transcoding ${videoTasks.length} videos (H.264 max 1280px + faststart + poster) ===`);
  let vDone = 0, vSkipped = 0, vFailed = 0;
  const t1 = Date.now();

  await runPool(videoTasks, concurrency, async (t) => {
    try {
      const mp4Ok = fs.existsSync(t.mp4Out) && fs.statSync(t.mp4Out).size > 0;
      const posterOk = fs.existsSync(t.posterOut) && fs.statSync(t.posterOut).size > 0;
      if (mp4Ok && posterOk) {
        vSkipped++;
      } else {
        if (!mp4Ok) {
          const tmpMp4 = `${t.mp4Out}.part.mp4`;
          await execFileAsync(ffmpeg, [
            '-y', '-hide_banner', '-loglevel', 'error',
            '-i', t.src,
            '-map', '0:v:0', '-map', '0:a:0?',
            '-c:v', 'libx264', '-preset', 'fast', '-crf', '24', '-pix_fmt', 'yuv420p',
            '-vf', "scale='min(1280,iw)':'min(1280,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2",
            '-c:a', 'aac', '-b:a', '128k',
            '-movflags', '+faststart',
            '-map_metadata', '-1',
            tmpMp4
          ], { windowsHide: true, maxBuffer: 10 * 1024 * 1024 });
          await fsp.rename(tmpMp4, t.mp4Out);
        }
        if (!posterOk) {
          await execFileAsync(ffmpeg, [
            '-y', '-hide_banner', '-loglevel', 'error',
            '-ss', '0.5',
            '-i', t.mp4Out,
            '-frames:v', '1',
            '-vf', "scale='min(640,iw)':'min(640,ih)':force_original_aspect_ratio=decrease",
            '-strict', 'unofficial', '-pix_fmt', 'yuvj420p',
            '-q:v', '4',
            t.posterOut
          ], { windowsHide: true });
          // Fallback if video is shorter than 0.5s
          if (!fs.existsSync(t.posterOut) || fs.statSync(t.posterOut).size === 0) {
            await execFileAsync(ffmpeg, [
              '-y', '-hide_banner', '-loglevel', 'error',
              '-i', t.mp4Out,
              '-frames:v', '1',
              '-vf', "scale='min(640,iw)':'min(640,ih)':force_original_aspect_ratio=decrease",
              '-strict', 'unofficial', '-pix_fmt', 'yuvj420p',
              '-q:v', '4',
              t.posterOut
            ], { windowsHide: true });
          }
        }
      }

      const pr = await probeMedia(ffprobe, t.mp4Out);
      t.entry.width = pr.width;
      t.entry.height = pr.height;
      t.entry.durationSec = pr.durationSec;
      t.entry.sizeBytes = fs.statSync(t.mp4Out).size;
      vDone++;
      const mb = (t.entry.sizeBytes / 1048576).toFixed(1);
      if (vDone <= 10 || vDone % 10 === 0 || vDone === videoTasks.length) {
        console.log(`  Videos: ${vDone}/${videoTasks.length} [${t.showId} ${t.entry.fileName} -> ${mb} MB, ${pr.durationSec ?? '?'}s] (cached: ${vSkipped}, failed: ${vFailed})`);
      }
    } catch (err) {
      vFailed++;
      console.error(`  [VIDEO FAIL] ${t.showId}/${t.entry.fileName}: ${err.message}`);
    }
  });

  const orderedManifestShows = [...manifestByShow.values()].sort((a, b) => a.date.localeCompare(b.date));
  let totalPhotoBytes = 0, totalVideoBytes = 0;
  for (const s of orderedManifestShows) {
    for (const p of s.photos) totalPhotoBytes += p.sizeBytes || 0;
    for (const v of s.videos) totalVideoBytes += v.sizeBytes || 0;
  }

  const manifest = {
    generatedAt: new Date().toISOString(),
    stats: {
      shows: orderedManifestShows.length,
      photos: photoTasks.length,
      photosFailed: pFailed,
      videos: videoTasks.length,
      videosFailed: vFailed,
      totalPhotosMB: Number((totalPhotoBytes / 1048576).toFixed(1)),
      totalVideosGB: Number((totalVideoBytes / (1024 ** 3)).toFixed(2)),
      totalWebGB: Number(((totalPhotoBytes + totalVideoBytes) / (1024 ** 3)).toFixed(2))
    },
    shows: orderedManifestShows
  };

  await fsp.writeFile(MANIFEST_PATH, JSON.stringify(manifest, null, 2), 'utf8');
  console.log(`\n=== WEB MEDIA PREP COMPLETE (${((Date.now() - t0) / 60000).toFixed(1)}m) ===`);
  console.log(JSON.stringify(manifest.stats, null, 2));
  console.log(`Manifest: ${MANIFEST_PATH}`);
  if (pFailed > 0 || vFailed > 0) process.exit(2);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
