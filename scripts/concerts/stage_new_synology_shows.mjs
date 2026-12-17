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

const stageRoot = path.resolve('scripts/concerts/output/new_shows_stage');
const sgDir = path.join(stageRoot, 'soundgarden_2013');
const sgThumbDir = path.join(stageRoot, 'soundgarden_thumbs');
const grDir = path.join(stageRoot, 'grandson_2022');
const grThumbDir = path.join(stageRoot, 'grandson_thumbs');
for (const d of [sgDir, sgThumbDir, grDir, grThumbDir]) fs.mkdirSync(d, { recursive: true });

// 1. Copy Soundgarden 2013-01-26 (9 photos + 5 videos)
const sgSrc = '\\\\10.0.1.2\\home\\Photos\\PhotoLibrary\\2013\\Soundgarden';
const sgFiles = fs.readdirSync(sgSrc).filter(f => /\.(jpg|jpeg|mp4|mov)$/i.test(f)).sort();
console.log(`Copying ${sgFiles.length} Soundgarden files...`);
for (const f of sgFiles) {
  const dst = path.join(sgDir, f);
  if (!fs.existsSync(dst)) fs.copyFileSync(path.join(sgSrc, f), dst);
}

// Make labeled 320px thumbs for Soundgarden photos
const sgPhotos = sgFiles.filter(f => /\.(jpg|jpeg)$/i.test(f));
sgPhotos.forEach((f, i) => {
  const out = path.join(sgThumbDir, `${String(i + 1).padStart(2, '0')}.jpg`);
  spawnSync(FFMPEG, [
    '-y', '-i', path.join(sgDir, f),
    '-vf', `scale=360:-1,pad=360:360:(ow-iw)/2:(oh-ih)/2:black,drawtext=fontfile='C\\:/Windows/Fonts/arialbd.ttf':text='${i + 1} ${f.slice(13, 19)}':x=6:y=6:fontsize=20:fontcolor=yellow:box=1:boxcolor=black@0.75`,
    '-frames:v', '1', '-update', '1', '-strict', 'unofficial', '-pix_fmt', 'yuvj420p', '-q:v', '3', out
  ], { stdio: 'pipe' });
});
spawnSync(FFMPEG, [
  '-y', '-i', path.join(sgThumbDir, '%02d.jpg'),
  '-vf', 'tile=3x3', '-frames:v', '1', '-update', '1', '-strict', 'unofficial', '-pix_fmt', 'yuvj420p', '-q:v', '3',
  path.join(stageRoot, 'soundgarden_sheet.jpg')
], { stdio: 'pipe' });
console.log('Built soundgarden_sheet.jpg');

// 2. Find and copy Grandson 2022-03-22 HEICs via ExifTool
const grSrc = '\\\\10.0.1.2\\home\\Photos\\PhotoLibrary\\2022\\03';
const et = spawnSync(EXIFTOOL, ['-T', '-FileName', '-DateTimeOriginal', grSrc], { encoding: 'utf8' });
const grFiles = et.stdout.split(/\r?\n/)
  .map(l => l.trim().split('\t'))
  .filter(([name, dt]) => name && /^2022:03:22/.test(dt || '') && /\.(heic|jpg|jpeg|mov|mp4)$/i.test(name))
  .map(([name]) => name)
  .sort();

console.log(`Found ${grFiles.length} Grandson 2022-03-22 files. Copying...`);
fs.writeFileSync(path.join(stageRoot, 'grandson_manifest.json'), JSON.stringify(grFiles, null, 2));
for (const f of grFiles) {
  const dst = path.join(grDir, f);
  if (!fs.existsSync(dst)) fs.copyFileSync(path.join(grSrc, f), dst);
}

// Convert Grandson HEICs to 360px JPEG thumbnails via WIC
console.log('Converting Grandson HEICs to thumbnails via WIC...');
for (let i = 0; i < grFiles.length; i++) {
  const f = grFiles[i];
  const rawJpg = path.join(grThumbDir, `raw_${String(i + 1).padStart(2, '0')}.jpg`);
  const labeledJpg = path.join(grThumbDir, `${String(i + 1).padStart(2, '0')}.jpg`);
  if (!fs.existsSync(rawJpg)) {
    spawnSync('powershell.exe', [
      '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', WIC_SCRIPT,
      '-InputPath', path.join(grDir, f),
      '-OutputPath', rawJpg,
      '-MaxDim', '360',
      '-Quality', '82'
    ], { stdio: 'pipe' });
  }
  if (fs.existsSync(rawJpg)) {
    spawnSync(FFMPEG, [
      '-y', '-i', rawJpg,
      '-vf', `scale=320:320:force_original_aspect_ratio=decrease,pad=320:320:(ow-iw)/2:(oh-ih)/2:black,drawtext=fontfile='C\\:/Windows/Fonts/arialbd.ttf':text='${i + 1} ${f.replace(/\.heic$/i, '')}':x=6:y=6:fontsize=18:fontcolor=yellow:box=1:boxcolor=black@0.75`,
      '-frames:v', '1', '-update', '1', '-strict', 'unofficial', '-pix_fmt', 'yuvj420p', '-q:v', '3', labeledJpg
    ], { stdio: 'pipe' });
  }
}

// Tile Grandson thumbs into 2 crisp sheets (1-24 and 25-47)
spawnSync(FFMPEG, [
  '-y', '-start_number', '1', '-i', path.join(grThumbDir, '%02d.jpg'),
  '-vf', 'select=lt(n\\,24),tile=6x4', '-frames:v', '1', '-update', '1', '-strict', 'unofficial', '-pix_fmt', 'yuvj420p', '-q:v', '3',
  path.join(stageRoot, 'grandson_sheet_1.jpg')
], { stdio: 'pipe' });

spawnSync(FFMPEG, [
  '-y', '-start_number', '25', '-i', path.join(grThumbDir, '%02d.jpg'),
  '-vf', 'tile=6x4', '-frames:v', '1', '-update', '1', '-strict', 'unofficial', '-pix_fmt', 'yuvj420p', '-q:v', '3',
  path.join(stageRoot, 'grandson_sheet_2.jpg')
], { stdio: 'pipe' });

console.log('ALL STAGING & CONTACT SHEETS COMPLETE!');
