#!/usr/bin/env node
/**
 * Optimizes 5 curated LCD Soundsystem (2026-09-17) photos + transcodes 3 videos,
 * uploads all 16 objects to Cloudflare R2 under concerts/lcd-2026-09-17/,
 * and updates src/_data/concerts.json chronologically (renumbering show-001..show-092).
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
const WEB_DIR = path.join(OUT_DIR, 'web_media', 'concerts', 'lcd-2026-09-17');
const RESIZE_PS1 = path.join(__dirname, 'resize_photo_wic.ps1');
const CONCERTS_PATH = path.join(REPO_ROOT, 'src', '_data', 'concerts.json');
const SRC_DIR = '\\\\10.0.1.2\\home\\Photos\\PhotoLibrary\\2026\\09\\2026-09-17 LCD Soundsystem';
const BUCKET = 'yoyodyne-concerts-media';

const CURATED_PHOTOS = [
  { file: '26-09-17_Photo_926.HEIC', slug: '01-sunset-lawn.jpg', takenAt: '2026-09-17 19:35:03' },
  { file: '26-09-17_Photo_931.HEIC', slug: '02-twilight-sky.jpg', takenAt: '2026-09-17 19:37:17' },
  { file: '26-09-17_Photo_932.HEIC', slug: '03-disco-ball-dusk.jpg', takenAt: '2026-09-17 19:53:10' },
  { file: '26-09-17_Photo_935.HEIC', slug: '04-wall-of-sound-red.jpg', takenAt: '2026-09-17 21:21:15' },
  { file: '26-09-17_Photo_936.HEIC', slug: '05-wall-of-sound-blue.jpg', takenAt: '2026-09-17 21:21:18' }
];

const CURATED_VIDEOS = [
  { file: '26-09-17_Photo_972.mov', slug: '01-clip-2005', takenAt: '2026-09-17 20:05:47' },
  { file: '26-09-17_Photo_973.mov', slug: '02-clip-2011', takenAt: '2026-09-17 20:11:51' },
  { file: '26-09-17_Photo_974.mov', slug: '03-clip-2041', takenAt: '2026-09-17 20:41:12' }
];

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

async function probeMedia(ffprobe, filePath) {
  const { stdout } = await execFileAsync(ffprobe, [
    '-v', 'error',
    '-select_streams', 'v:0',
    '-show_entries', 'stream=width,height:format=duration',
    '-of', 'json',
    filePath
  ], { windowsHide: true });
  const j = JSON.parse(stdout);
  const st = j.streams?.[0] || {};
  return {
    w: st.width || null,
    h: st.height || null,
    durationSec: j.format?.duration ? Math.round(Number(j.format.duration)) : null
  };
}

async function uploadToR2(key, localPath, contentType) {
  const wranglerJs = path.join(REPO_ROOT, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      await execFileAsync(process.execPath, [
        wranglerJs, 'r2', 'object', 'put', `${BUCKET}/${key}`,
        '--file', localPath,
        '--content-type', contentType,
        '--cache-control', 'public,max-age=31536000,immutable',
        '--remote'
      ], { cwd: REPO_ROOT, windowsHide: true, shell: false, maxBuffer: 10 * 1024 * 1024 });
      return;
    } catch (err) {
      if (attempt === 3) throw err;
      await new Promise((r) => setTimeout(r, 2000 * attempt));
    }
  }
}

async function main() {
  const { ffmpeg, ffprobe } = findFfmpegTools();
  const thumbDir = path.join(WEB_DIR, 'thumbs');
  const posterDir = path.join(WEB_DIR, 'posters');
  await fsp.mkdir(thumbDir, { recursive: true });
  await fsp.mkdir(posterDir, { recursive: true });

  console.log('=== 1. Optimizing 5 curated LCD Soundsystem photos ===');
  const photoEntries = [];
  const uploads = [];
  for (const p of CURATED_PHOTOS) {
    const src = path.win32.join(SRC_DIR, p.file);
    const fullOut = path.join(WEB_DIR, p.slug);
    const thumbOut = path.join(thumbDir, p.slug);
    const { stdout } = await execFileAsync('powershell', [
      '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', RESIZE_PS1,
      '-SrcPath', src, '-FullOutPath', fullOut, '-ThumbOutPath', thumbOut
    ], { windowsHide: true });
    const m = stdout.trim().match(/(\d+)x(\d+)/);
    const w = m ? Number(m[1]) : null;
    const h = m ? Number(m[2]) : null;
    const key = `concerts/lcd-2026-09-17/${p.slug}`;
    const thumbKey = `concerts/lcd-2026-09-17/thumbs/${p.slug}`;
    photoEntries.push({ key, thumbKey, takenAt: p.takenAt, w, h });
    uploads.push({ key, localPath: fullOut, contentType: 'image/jpeg' });
    uploads.push({ key: thumbKey, localPath: thumbOut, contentType: 'image/jpeg' });
    console.log(`  [PHOTO] ${p.slug} (${w}x${h}, ${(fs.statSync(fullOut).size / 1024).toFixed(0)} KB)`);
  }

  console.log('\n=== 2. Transcoding 3 LCD Soundsystem concert videos ===');
  const videoEntries = [];
  for (const v of CURATED_VIDEOS) {
    const src = path.win32.join(SRC_DIR, v.file);
    const mp4Out = path.join(WEB_DIR, `${v.slug}.mp4`);
    const posterOut = path.join(posterDir, `${v.slug}.jpg`);
    if (!fs.existsSync(mp4Out) || fs.statSync(mp4Out).size === 0) {
      const tmp = `${mp4Out}.part.mp4`;
      await execFileAsync(ffmpeg, [
        '-y', '-hide_banner', '-loglevel', 'error',
        '-i', src,
        '-map', '0:v:0', '-map', '0:a:0?',
        '-c:v', 'libx264', '-preset', 'fast', '-crf', '24', '-pix_fmt', 'yuv420p',
        '-vf', "scale='min(1280,iw)':'min(1280,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2",
        '-c:a', 'aac', '-b:a', '128k',
        '-movflags', '+faststart',
        '-map_metadata', '-1',
        tmp
      ], { windowsHide: true, maxBuffer: 10 * 1024 * 1024 });
      await fsp.rename(tmp, mp4Out);
    }
    await execFileAsync(ffmpeg, [
      '-y', '-hide_banner', '-loglevel', 'error',
      '-ss', '1.0',
      '-i', mp4Out,
      '-frames:v', '1',
      '-vf', "scale='min(640,iw)':'min(640,ih)':force_original_aspect_ratio=decrease",
      '-strict', 'unofficial', '-pix_fmt', 'yuvj420p',
      '-q:v', '4',
      posterOut
    ], { windowsHide: true });

    const pr = await probeMedia(ffprobe, mp4Out);
    const key = `concerts/lcd-2026-09-17/${v.slug}.mp4`;
    const posterKey = `concerts/lcd-2026-09-17/posters/${v.slug}.jpg`;
    videoEntries.push({ key, posterKey, takenAt: v.takenAt, w: pr.w, h: pr.h, durationSec: pr.durationSec });
    uploads.push({ key, localPath: mp4Out, contentType: 'video/mp4' });
    uploads.push({ key: posterKey, localPath: posterOut, contentType: 'image/jpeg' });
    console.log(`  [VIDEO] ${v.slug}.mp4 (${(fs.statSync(mp4Out).size / 1048576).toFixed(1)} MB, ${pr.durationSec}s)`);
  }

  console.log(`\n=== 3. Uploading ${uploads.length} objects to Cloudflare R2 ===`);
  let n = 0;
  for (const u of uploads) {
    await uploadToR2(u.key, u.localPath, u.contentType);
    n++;
    console.log(`  [R2 ${n}/${uploads.length}] ${u.key}`);
  }

  console.log('\n=== 4. Updating src/_data/concerts.json chronologically ===');
  const concerts = JSON.parse(await fsp.readFile(CONCERTS_PATH, 'utf8'));

  // Remove the mistyped 2022-09-17 LCD Soundsystem @ Hellbender placeholder (and any prior 2026-09-17 LCD entry)
  const filtered = concerts.shows.filter(
    (s) => !(s.headliner === 'LCD Soundsystem' && (s.date === '2022-09-17' || s.date === '2026-09-17'))
  );

  const lcdShow = {
    id: 'show-pending',
    date: '2026-09-17',
    year: '2026',
    festival: '',
    headliner: 'LCD Soundsystem',
    openers: ['Victoryland'],
    openersRaw: 'Victoryland',
    venue: 'Hellbender by the Orange Peel',
    cityState: 'Asheville, NC',
    city: 'Asheville',
    state: 'NC',
    companions: 'Jon, Tanya, Jasper, Simon, Sally, Doug',
    tour: 'North American Tour 2026',
    setlistfmUrl: '',
    archiveUrl: '',
    songCount: 18,
    archiveCode: 'S000',
    notes: 'Moved from mistyped 2022-09-17 entry to verified 2026-09-17 date',
    memory: "It was, by far, the best sound engineering I've heard at a concert. Very loud, very clear — able to pick out each musician in the Wall of Sound.",
    setlist: [
      'Tonite',
      "Yr City's a Sucker",
      'You Wanted a Hit',
      'Tribulations',
      'I Can Change',
      'Daft Punk Is Playing at My House',
      'Time to Get Away',
      'x-ray eyes',
      'On Repeat',
      '45:33 (Part One)',
      '45:33 (Part Two)',
      'Someone Great',
      'Home',
      'North American Scum (with Victoryland)',
      'Pow Pow',
      'Dance Yrself Clean',
      "New York, I Love You but You're Bringing Me Down",
      'All My Friends'
    ],
    openerSetlists: [
      {
        artist: 'Victoryland',
        setlistfmUrl: 'https://www.setlist.fm/setlist/victoryland/2026/hellbender-by-the-orange-peel-asheville-nc-13f5d5d1.html',
        songs: []
      }
    ],
    media: {
      photos: photoEntries,
      videos: videoEntries
    }
  };

  filtered.push(lcdShow);
  // Sort chronologically by date (preserving original relative order for any ties)
  filtered.sort((a, b) => a.date.localeCompare(b.date));

  // Renumber show IDs and archiveCodes strictly chronologically (show-001..show-NNN)
  filtered.forEach((s, idx) => {
    const num = String(idx + 1).padStart(3, '0');
    s.id = `show-${num}`;
    s.archiveCode = `S${num}`;
  });

  concerts.shows = filtered;

  // Recompute facets & counts
  const years = [...new Set(filtered.map((s) => s.year).filter(Boolean))].sort();
  const headliners = [...new Set(filtered.map((s) => s.headliner).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const venues = [...new Set(filtered.map((s) => s.venue).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const cities = [...new Set(filtered.map((s) => s.cityState).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const festivals = [...new Set(filtered.map((s) => s.festival).filter(Boolean))].sort((a, b) => a.localeCompare(b));

  concerts.facets = { years, headliners, venues, cities, festivals };
  concerts.counts.totalShows = filtered.length;
  concerts.counts.yearsCount = years.length;
  concerts.counts.firstYear = years[0] || '';
  concerts.counts.lastYear = years[years.length - 1] || '';
  concerts.counts.uniqueHeadliners = headliners.length;
  concerts.counts.uniqueVenues = venues.length;
  concerts.counts.uniqueCities = cities.length;
  concerts.counts.festivalShows = filtered.filter((s) => Boolean(s.festival)).length;
  concerts.counts.withSetlistfm = filtered.filter((s) => Boolean(s.setlistfmUrl)).length;
  concerts.counts.withArchiveOrg = filtered.filter((s) => Boolean(s.archiveUrl)).length;
  concerts.counts.withSongCounts = filtered.filter((s) => (s.songCount || 0) > 0).length;
  concerts.counts.totalLoggedSongs = filtered.reduce((acc, s) => acc + (s.songCount || 0), 0);
  concerts.counts.showsWithSetlists = filtered.filter((s) => Array.isArray(s.setlist) && s.setlist.length > 0).length;
  concerts.counts.showsWithOpenerSetlists = filtered.filter(
    (s) => Array.isArray(s.openerSetlists) && s.openerSetlists.some((o) => o.songs && o.songs.length > 0)
  ).length;
  concerts.counts.showsWithNotes = filtered.filter((s) => Boolean(s.notes || s.memory)).length;
  concerts.counts.showsWithMedia = filtered.filter(
    (s) => s.media && ((s.media.photos && s.media.photos.length) || (s.media.videos && s.media.videos.length))
  ).length;
  concerts.counts.totalPhotos = filtered.reduce((acc, s) => acc + (s.media?.photos?.length || 0), 0);
  concerts.counts.totalVideos = filtered.reduce((acc, s) => acc + (s.media?.videos?.length || 0), 0);

  await fsp.writeFile(CONCERTS_PATH, JSON.stringify(concerts, null, 2) + '\n', 'utf8');
  console.log(`Updated concerts.json: LCD Soundsystem is now ${lcdShow.id} (${lcdShow.date}), totalShows=${concerts.counts.totalShows}, showsWithMedia=${concerts.counts.showsWithMedia} (${concerts.counts.totalPhotos}p/${concerts.counts.totalVideos}v)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
