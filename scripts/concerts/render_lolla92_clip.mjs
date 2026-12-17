import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

function findFfmpeg() {
  const pkgRoot = path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WinGet', 'Packages');
  if (fs.existsSync(pkgRoot)) {
    const stack = [pkgRoot];
    while (stack.length) {
      const dir = stack.pop();
      for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, ent.name);
        if (ent.isDirectory()) stack.push(full);
        else if (ent.name.toLowerCase() === 'ffmpeg.exe') return full;
      }
    }
  }
  return 'ffmpeg';
}

const ffmpeg = findFfmpeg();
const src = path.resolve('scripts/concerts/output/lolla92_clip/source_slice.mp4');
const outBase = path.resolve('scripts/concerts/output/web_media/concerts/show-008');
const thumbsDir = path.join(outBase, 'thumbs');
const postersDir = path.join(outBase, 'posters');
const previewDir = path.resolve('scripts/concerts/output/lolla92_clip/preview');

fs.mkdirSync(thumbsDir, { recursive: true });
fs.mkdirSync(postersDir, { recursive: true });
fs.mkdirSync(previewDir, { recursive: true });

const videoOut = path.join(outBase, '01-lollapalooza-92-pearl-jam-cameo.mp4');
const posterOut = path.join(postersDir, '01-lollapalooza-92-pearl-jam-cameo.jpg');
const photoOut = path.join(outBase, '01-lollapalooza-92-jon-bandana.jpg');
const thumbOut = path.join(thumbsDir, '01-lollapalooza-92-jon-bandana.jpg');

function run(args, label) {
  console.log(`\n==> ${label}`);
  const r = spawnSync(ffmpeg, args, { stdio: 'inherit' });
  if (r.status !== 0) {
    throw new Error(`${label} failed with exit code ${r.status}`);
  }
}

// Smooth alpha expression for lower-third title card: fades in 0.8..1.3, holds 1.3..3.9, fades out 3.9..4.5
const alphaExpr = "if(lt(t,0.8),0,if(lt(t,1.3),(t-0.8)/0.5,if(lt(t,3.9),1,if(lt(t,4.5),(4.5-t)/0.6,0))))";

const vfVideo = [
  'crop=624:468:8:6',
  'scale=960:720:flags=lanczos',
  'hqdn3d=1.4:1.4:3:3',
  'eq=contrast=1.06:saturation=1.08:gamma=0.98',
  'unsharp=3:3:0.45:3:3:0.0',
  'vignette=PI/5',
  // Subtle lower-third archival card (disappears before the 10:06 pit closeup!)
  `drawbox=x=36:y=612:w=520:h=72:color=black@0.58:t=fill:enable='between(t,0.8,4.5)'`,
  `drawbox=x=36:y=612:w=4:h=72:color=0xC084FC@0.95:t=fill:enable='between(t,0.8,4.5)'`,
  `drawtext=fontfile='C\\:/Windows/Fonts/arialbd.ttf':text='PEARL JAM  ·  LOLLAPALOOZA 92':x=54:y=624:fontsize=22:fontcolor=white:alpha='${alphaExpr}'`,
  `drawtext=fontfile='C\\:/Windows/Fonts/consola.ttf':text='DESERT SKY PAVILION · PHOENIX, AZ · SEPT 8, 1992':x=54:y=654:fontsize=14:fontcolor=0xE9D5FF:alpha='${alphaExpr}'`,
  'fade=t=in:st=0:d=0.8',
  'fade=t=out:st=15.2:d=1.2'
].join(',');

const afAudio = [
  'loudnorm=I=-16:TP=-1.5:LRA=11',
  'afade=t=in:st=0:d=0.8',
  'afade=t=out:st=15.2:d=1.2'
].join(',');

run([
  '-y',
  '-ss', '4.8',
  '-t', '16.4',
  '-i', src,
  '-vf', vfVideo,
  '-af', afAudio,
  '-c:v', 'libx264',
  '-preset', 'slow',
  '-crf', '23',
  '-pix_fmt', 'yuv420p',
  '-c:a', 'aac',
  '-ar', '48000',
  '-b:a', '160k',
  '-movflags', '+faststart',
  videoOut
], 'Render Option B Clean Cinema Cut (16.4s)');

const vfStill = [
  'crop=624:468:8:6',
  'scale=1200:900:flags=lanczos',
  'hqdn3d=1.2:1.2:2:2',
  'eq=contrast=1.06:saturation=1.08:gamma=0.98',
  'unsharp=3:3:0.5:3:3:0.0',
  'vignette=PI/6'
].join(',');

run([
  '-y',
  '-ss', '14.0',
  '-i', src,
  '-frames:v', '1',
  '-update', '1',
  '-vf', vfStill,
  '-strict', 'unofficial',
  '-pix_fmt', 'yuvj420p',
  '-q:v', '2',
  photoOut
], 'Extract clean archival still photo (1200x900)');

run([
  '-y',
  '-i', photoOut,
  '-frames:v', '1',
  '-update', '1',
  '-vf', 'scale=480:360:flags=lanczos',
  '-strict', 'unofficial',
  '-pix_fmt', 'yuvj420p',
  '-q:v', '3',
  thumbOut
], 'Generate still thumbnail (480x360)');

run([
  '-y',
  '-i', photoOut,
  '-frames:v', '1',
  '-update', '1',
  '-vf', 'scale=960:720:flags=lanczos',
  '-strict', 'unofficial',
  '-pix_fmt', 'yuvj420p',
  '-q:v', '3',
  posterOut
], 'Generate video poster (960x720)');

// Extract two verification preview stills from the final rendered MP4 (title card @ 2.2s and cameo @ 9.2s)
run([
  '-y', '-ss', '2.2', '-i', videoOut, '-frames:v', '1', '-update', '1',
  '-strict', 'unofficial', '-pix_fmt', 'yuvj420p', '-q:v', '2',
  path.join(previewDir, 'check_title.jpg')
], 'Extract title card check frame');

run([
  '-y', '-ss', '9.2', '-i', videoOut, '-frames:v', '1', '-update', '1',
  '-strict', 'unofficial', '-pix_fmt', 'yuvj420p', '-q:v', '2',
  path.join(previewDir, 'check_cameo.jpg')
], 'Extract cameo check frame');

for (const f of [videoOut, posterOut, photoOut, thumbOut]) {
  const st = fs.statSync(f);
  console.log(`  OK ${path.basename(f)}: ${(st.size / 1024).toFixed(1)} KB`);
}
