import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const EXIFTOOL = path.join(process.env.LOCALAPPDATA || '', 'Programs', 'ExifTool', 'exiftool.exe');
const WIC_SCRIPT = path.resolve('scripts/concerts/resize_photo_wic.ps1');

function findFfmpeg() {
  const pkgRoot = path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WinGet', 'Packages');
  const stack = [pkgRoot];
  while (stack.length) {
    const dir = stack.pop();
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) stack.push(full);
      else if (ent.name.toLowerCase() === 'ffmpeg.exe') return full;
    }
  }
  return 'ffmpeg';
}
const FFMPEG = findFfmpeg();
const FFPROBE = FFMPEG.replace(/ffmpeg\.exe$/i, 'ffprobe.exe');

const stageRoot = path.resolve('scripts/concerts/output/new_shows_stage');
const webRoot = path.resolve('scripts/concerts/output/web_media/concerts');

function tagFileLocal(filePath, meta) {
  const isVideo = /\.(mp4|mov)$/i.test(filePath);
  const keywords = [
    'Concert',
    meta.headliner,
    meta.venue,
    meta.cityState,
    meta.year,
    ...(meta.openers || [])
  ].filter(Boolean);

  const args = [
    '-overwrite_original',
    '-m',
    '-P',
    `-Title=${meta.title}`,
    `-Description=${meta.description}`,
    `-XMP-dc:Title=${meta.title}`,
    `-XMP-dc:Description=${meta.description}`,
    `-XMP-iptcExt:Event=${meta.title}`,
    `-XMP-iptcExt:LocationShownSublocation=${meta.venue}`,
    `-XMP-iptcExt:LocationShownCity=${meta.city}`,
    `-XMP-iptcExt:LocationShownProvinceState=${meta.state}`,
    `-XMP-dc:Subject=`
  ];
  for (const kw of keywords) {
    args.push(`-XMP-dc:Subject+=${kw}`);
    if (!isVideo) args.push(`-IPTC:Keywords+=${kw}`);
  }
  if (isVideo) {
    args.push(
      `-Keys:Title=${meta.title}`,
      `-Keys:Description=${meta.description}`,
      `-Keys:Keywords=${keywords.join(', ')}`
    );
  } else {
    args.push(
      `-ImageDescription=${meta.description}`,
      `-IPTC:ObjectName=${meta.title}`,
      `-IPTC:Caption-Abstract=${meta.description}`
    );
  }
  args.push(filePath);
  const r = spawnSync(EXIFTOOL, args, { encoding: 'utf8' });
  if (r.status !== 0) {
    throw new Error(`ExifTool tag failed on ${filePath}: ${r.stderr || r.stdout}`);
  }
  // Verify readable
  const v = spawnSync(EXIFTOOL, ['-T', '-FileType', '-XMP-dc:Title', filePath], { encoding: 'utf8' });
  if (v.status !== 0 || !v.stdout.includes(meta.headliner)) {
    throw new Error(`Post-tag verification failed on ${filePath}: ${v.stdout}`);
  }
}

function processSynologyShow({ label, srcDir, dstDir, fileNames, backupDir, meta, removeOldDirIfEmpty }) {
  console.log(`\n=== SYNOLOGY: ${label} (${fileNames.length} files) ===`);
  const workDir = path.join(stageRoot, 'tagged_' + label.toLowerCase().replace(/[^a-z0-9]+/g, '_'));
  fs.mkdirSync(backupDir, { recursive: true });
  fs.mkdirSync(workDir, { recursive: true });
  fs.mkdirSync(dstDir, { recursive: true });

  // 1. Backup & copy to local workDir
  for (const f of fileNames) {
    const src = path.join(srcDir, f);
    const bak = path.join(backupDir, f);
    const wrk = path.join(workDir, f);
    if (!fs.existsSync(bak)) fs.copyFileSync(src, bak);
    fs.copyFileSync(bak, wrk);
  }

  // 2. Tag locally on SSD + verify
  for (const f of fileNames) {
    tagFileLocal(path.join(workDir, f), meta);
  }
  console.log(`  Tagged & verified ${fileNames.length} files locally.`);

  // 3. Copy tagged files to Synology destination & verify sizes
  for (const f of fileNames) {
    const wrk = path.join(workDir, f);
    const dst = path.join(dstDir, f);
    fs.copyFileSync(wrk, dst);
    if (fs.statSync(dst).size !== fs.statSync(wrk).size) {
      throw new Error(`Size mismatch after copy to Synology: ${dst}`);
    }
  }
  console.log(`  Copied & verified ${fileNames.length} files into ${dstDir}`);

  // 4. Remove old source copies ONLY after every destination file verified
  if (path.resolve(srcDir).toLowerCase() !== path.resolve(dstDir).toLowerCase()) {
    for (const f of fileNames) {
      const src = path.join(srcDir, f);
      if (fs.existsSync(src)) fs.unlinkSync(src);
    }
    if (removeOldDirIfEmpty) {
      const left = fs.readdirSync(srcDir).filter(x => x.toLowerCase() !== 'thumbs.db');
      if (left.length === 0) {
        for (const rem of fs.readdirSync(srcDir)) fs.unlinkSync(path.join(srcDir, rem));
        fs.rmdirSync(srcDir);
        console.log(`  Removed emptied legacy folder ${srcDir}`);
      }
    }
  }
}

// ===== 1. SOUNDGARDEN 2013-01-26 =====
const sgSrcDir = '\\\\10.0.1.2\\home\\Photos\\PhotoLibrary\\2013\\Soundgarden';
const sgDstDir = '\\\\10.0.1.2\\home\\Photos\\PhotoLibrary\\2013\\01\\2013-01-26 Soundgarden';
const sgBackupDir = path.join(stageRoot, 'soundgarden_2013');
const sgAllFiles = fs.existsSync(sgSrcDir)
  ? fs.readdirSync(sgSrcDir).filter(f => /\.(jpg|jpeg|mp4|mov)$/i.test(f)).sort()
  : fs.readdirSync(sgBackupDir).filter(f => /\.(jpg|jpeg|mp4|mov)$/i.test(f)).sort();

if (fs.existsSync(sgSrcDir) && sgAllFiles.length > 0) {
  processSynologyShow({
    label: 'Soundgarden 2013-01-26',
    srcDir: sgSrcDir,
    dstDir: sgDstDir,
    fileNames: sgAllFiles,
    backupDir: sgBackupDir,
    removeOldDirIfEmpty: true,
    meta: {
      headliner: 'Soundgarden',
      openers: [],
      venue: 'Sound Academy',
      city: 'Toronto',
      state: 'ON',
      cityState: 'Toronto, ON',
      year: '2013',
      title: '2013-01-26 Soundgarden @ Sound Academy',
      description: 'Soundgarden live at Sound Academy, Toronto, ON on 2013-01-26 (King Animal Tour, Night 2).'
    }
  });
}

// ===== 2. GRANDSON 2022-03-22 =====
const grSrcDir = '\\\\10.0.1.2\\home\\Photos\\PhotoLibrary\\2022\\03';
const grDstDir = '\\\\10.0.1.2\\home\\Photos\\PhotoLibrary\\2022\\03\\2022-03-22 Grandson';
const grBackupDir = path.join(stageRoot, 'grandson_2022');
const grAllFiles = JSON.parse(fs.readFileSync(path.join(stageRoot, 'grandson_manifest.json'), 'utf8'));
const grStillAtRoot = grAllFiles.filter(f => fs.existsSync(path.join(grSrcDir, f)));
if (grStillAtRoot.length > 0) {
  processSynologyShow({
    label: 'Grandson 2022-03-22',
    srcDir: grSrcDir,
    dstDir: grDstDir,
    fileNames: grStillAtRoot,
    backupDir: grBackupDir,
    removeOldDirIfEmpty: false,
    meta: {
      headliner: 'Grandson',
      openers: ['Oxymorrons', 'Royal & the Serpent'],
      venue: 'The Underground',
      city: 'Charlotte',
      state: 'NC',
      cityState: 'Charlotte, NC',
      year: '2022',
      title: '2022-03-22 Grandson @ The Underground',
      description: 'Grandson live at The Underground, Charlotte, NC on 2022-03-22 (Death of a Tour) with Oxymorrons and Royal & the Serpent.'
    }
  });
}

// ===== 3. SAINT MOTEL 2024-04-15 (Rename from 2024-04-15 Calexico) =====
const smOldDir = '\\\\10.0.1.2\\home\\Photos\\PhotoLibrary\\2024\\04\\2024-04-15 Calexico';
const smNewDir = '\\\\10.0.1.2\\home\\Photos\\PhotoLibrary\\2024\\04\\2024-04-15 Saint Motel';
const smBackupDir = path.join(stageRoot, 'saint_motel_2024');
if (fs.existsSync(smOldDir)) {
  const smFiles = fs.readdirSync(smOldDir).filter(f => /\.(png|heic|jpg|jpeg|mov|mp4)$/i.test(f)).sort();
  processSynologyShow({
    label: 'Saint Motel 2024-04-15',
    srcDir: smOldDir,
    dstDir: smNewDir,
    fileNames: smFiles,
    backupDir: smBackupDir,
    removeOldDirIfEmpty: true,
    meta: {
      headliner: 'Saint Motel',
      openers: ['Steinza', 'Loud Music Company'],
      venue: 'The Fillmore Charlotte',
      city: 'Charlotte',
      state: 'NC',
      cityState: 'Charlotte, NC',
      year: '2024',
      title: '2024-04-15 Saint Motel @ The Fillmore Charlotte',
      description: 'Saint Motel live at The Fillmore Charlotte, Charlotte, NC on 2024-04-15 (The Awards Show Tour) with Steinza and Loud Music Company.'
    }
  });
}

// ===== 4. PREPARE WEB MEDIA FOR R2: SOUNDGARDEN (6 photos + 5 videos) & GRANDSON (10 photos) =====
const sgCuratedPhotos = [
  'IMG_20130126_190619.jpg',
  'IMG_20130126_202427.jpg',
  'IMG_20130126_203043.jpg',
  'IMG_20130126_210246.jpg',
  'IMG_20130126_214033.jpg',
  'IMG_20130126_221031.jpg'
];
const sgVideos = [
  'VID_20130126_203131.mp4',
  'VID_20130126_204308.mp4',
  'VID_20130126_205240.mp4',
  'VID_20130126_210726.mp4',
  'VID_20130126_222102.mp4'
];
const grCuratedPhotos = [
  'IMG_0260.HEIC',
  'IMG_0269.HEIC',
  'IMG_0271.HEIC',
  'IMG_0274.HEIC',
  'IMG_0277.HEIC',
  'IMG_0282.HEIC',
  'IMG_0290.HEIC',
  'IMG_0291.HEIC',
  'IMG_0297.HEIC',
  'IMG_0303.HEIC'
];

function getDimAndTaken(filePath, fallbackTaken) {
  const r = spawnSync(FFPROBE, ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height:format=duration', '-of', 'json', filePath], { encoding: 'utf8' });
  let w = 0, h = 0, dur = 0;
  try {
    const j = JSON.parse(r.stdout);
    w = j.streams?.[0]?.width || 0;
    h = j.streams?.[0]?.height || 0;
    dur = Number(j.format?.duration || 0);
  } catch {}
  return { w, h, dur, takenAt: fallbackTaken || '' };
}

function getTakenAt(filePath) {
  const r = spawnSync(EXIFTOOL, ['-T', '-DateTimeOriginal', '-CreateDate', filePath], { encoding: 'utf8' });
  const parts = (r.stdout || '').trim().split('\t');
  const raw = parts.find(p => /^\d{4}:\d{2}:\d{2}/.test(p)) || '';
  return raw ? raw.replace(/^(\d{4}):(\d{2}):(\d{2})/, '$1-$2-$3').slice(0, 19) : '';
}

const manifest = { 'show-058': { photos: [], videos: [] }, 'show-070': { photos: [], videos: [] } };

// Soundgarden web media
const sgOut = path.join(webRoot, 'show-058');
fs.mkdirSync(path.join(sgOut, 'thumbs'), { recursive: true });
fs.mkdirSync(path.join(sgOut, 'posters'), { recursive: true });

console.log('\n=== PREPARING SOUNDGARDEN WEB MEDIA ===');
sgCuratedPhotos.forEach((f, idx) => {
  const num = String(idx + 1).padStart(2, '0');
  const slug = f.replace(/\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const fullName = `${num}-${slug}.jpg`;
  const src = path.join(sgBackupDir, f);
  const fullPath = path.join(sgOut, fullName);
  const thumbPath = path.join(sgOut, 'thumbs', fullName);
  const takenAt = getTakenAt(src);
  spawnSync('powershell.exe', [
    '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', WIC_SCRIPT,
    '-SrcPath', src, '-FullOutPath', fullPath, '-ThumbOutPath', thumbPath,
    '-FullMax', '1600', '-ThumbMax', '480'
  ], { stdio: 'pipe' });
  const info = getDimAndTaken(fullPath, takenAt);
  manifest['show-058'].photos.push({
    key: `concerts/show-058/${fullName}`,
    thumbKey: `concerts/show-058/thumbs/${fullName}`,
    takenAt: info.takenAt,
    w: info.w,
    h: info.h
  });
  console.log(`  Photo ${fullName} (${info.w}x${info.h})`);
});

sgVideos.forEach((f, idx) => {
  const num = String(idx + 1).padStart(2, '0');
  const slug = f.replace(/\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const vidName = `${num}-${slug}.mp4`;
  const posterName = `${num}-${slug}.jpg`;
  const src = path.join(sgBackupDir, f);
  const vidPath = path.join(sgOut, vidName);
  const posterPath = path.join(sgOut, 'posters', posterName);
  const takenAt = getTakenAt(src) || `2013-01-26 ${f.slice(13, 15)}:${f.slice(15, 17)}:${f.slice(17, 19)}`;
  console.log(`  Transcoding ${f} -> ${vidName}...`);
  spawnSync(FFMPEG, [
    '-y', '-i', src,
    '-map_metadata', '-1',
    '-vf', "scale='min(1280,iw)':-2",
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '24', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-ar', '48000', '-b:a', '128k',
    '-movflags', '+faststart',
    vidPath
  ], { stdio: 'pipe' });
  spawnSync(FFMPEG, [
    '-y', '-ss', '2', '-i', vidPath,
    '-frames:v', '1', '-update', '1',
    '-vf', "scale='min(640,iw)':-2",
    '-strict', 'unofficial', '-pix_fmt', 'yuvj420p', '-q:v', '3',
    posterPath
  ], { stdio: 'pipe' });
  const info = getDimAndTaken(vidPath, takenAt);
  manifest['show-058'].videos.push({
    key: `concerts/show-058/${vidName}`,
    posterKey: `concerts/show-058/posters/${posterName}`,
    takenAt: info.takenAt,
    durationSec: Math.round(info.dur * 10) / 10,
    w: info.w,
    h: info.h
  });
  console.log(`    -> ${(fs.statSync(vidPath).size / 1024 / 1024).toFixed(1)} MB (${info.w}x${info.h}, ${info.dur.toFixed(1)}s)`);
});

// Grandson web media
const grOut = path.join(webRoot, 'show-070');
fs.mkdirSync(path.join(grOut, 'thumbs'), { recursive: true });

console.log('\n=== PREPARING GRANDSON WEB MEDIA ===');
grCuratedPhotos.forEach((f, idx) => {
  const num = String(idx + 1).padStart(2, '0');
  const slug = f.replace(/\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const fullName = `${num}-${slug}.jpg`;
  const src = path.join(grBackupDir, f);
  const fullPath = path.join(grOut, fullName);
  const thumbPath = path.join(grOut, 'thumbs', fullName);
  const takenAt = getTakenAt(src);
  spawnSync('powershell.exe', [
    '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', WIC_SCRIPT,
    '-SrcPath', src, '-FullOutPath', fullPath, '-ThumbOutPath', thumbPath,
    '-FullMax', '1600', '-ThumbMax', '480'
  ], { stdio: 'pipe' });
  const info = getDimAndTaken(fullPath, takenAt);
  manifest['show-070'].photos.push({
    key: `concerts/show-070/${fullName}`,
    thumbKey: `concerts/show-070/thumbs/${fullName}`,
    takenAt: info.takenAt,
    w: info.w,
    h: info.h
  });
  console.log(`  Photo ${fullName} (${info.w}x${info.h})`);
});

fs.writeFileSync(path.join(stageRoot, 'web_manifest_new_shows.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');
console.log('\nALL SYNOLOGY TAGGING & WEB MEDIA PREP COMPLETE!');
