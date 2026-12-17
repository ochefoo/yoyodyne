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
const workDir = path.resolve('scripts/concerts/output/lolla92_clip');
const previewDir = path.join(workDir, 'preview');
const outBase = path.resolve('scripts/concerts/output/web_media/concerts/show-008');
const postersDir = path.join(outBase, 'posters');
fs.mkdirSync(previewDir, { recursive: true });
fs.mkdirSync(postersDir, { recursive: true });

const src = path.join(workDir, 'source_slice.mp4');
const overlayPng = path.join(workDir, 'spotlight_overlay.png');
const freezeBase = path.join(workDir, 'freeze_14s.png');

const part1 = path.join(workDir, 'optA_part1.mp4');
const part2 = path.join(workDir, 'optA_part2.mp4');
const part3 = path.join(workDir, 'optA_part3.mp4');
const finalOut = path.join(outBase, '01-lollapalooza-92-pearl-jam-spotlight.mp4');
const posterOut = path.join(postersDir, '01-lollapalooza-92-pearl-jam-spotlight.jpg');

function run(bin, args, label) {
  console.log(`\n==> ${label}`);
  const r = spawnSync(bin, args, { stdio: 'inherit' });
  if (r.status !== 0) throw new Error(`${label} failed (exit ${r.status})`);
}

// 0. Generate crisp anti-aliased spotlight overlay PNG
run('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.resolve('scripts/concerts/make_spotlight_overlay.ps1')], 'Generate spotlight overlay PNG');

// Shared archival cinema grade
const grade = [
  'crop=624:468:8:6',
  'scale=960:720:flags=lanczos',
  'hqdn3d=1.4:1.4:3:3',
  'eq=contrast=1.06:saturation=1.08:gamma=0.98',
  'unsharp=3:3:0.45:3:3:0.0',
  'vignette=PI/5'
].join(',');

// 1. Part 1: Live lead-in (source 4.8s -> 14.0s, duration 9.2s) with lower-third title card
const alphaExpr = "if(lt(t,0.8),0,if(lt(t,1.3),(t-0.8)/0.5,if(lt(t,3.9),1,if(lt(t,4.5),(4.5-t)/0.6,0))))";
const vfPart1 = [
  grade,
  `drawbox=x=36:y=612:w=520:h=72:color=black@0.58:t=fill:enable='between(t,0.8,4.5)'`,
  `drawbox=x=36:y=612:w=4:h=72:color=0xC084FC@0.95:t=fill:enable='between(t,0.8,4.5)'`,
  `drawtext=fontfile='C\\:/Windows/Fonts/arialbd.ttf':text='PEARL JAM  ·  LOLLAPALOOZA 92':x=54:y=624:fontsize=22:fontcolor=white:alpha='${alphaExpr}'`,
  `drawtext=fontfile='C\\:/Windows/Fonts/consola.ttf':text='DESERT SKY PAVILION · PHOENIX, AZ · SEPT 8, 1992':x=54:y=654:fontsize=14:fontcolor=0xE9D5FF:alpha='${alphaExpr}'`,
  'fade=t=in:st=0:d=0.8',
  'fps=30000/1001'
].join(',');

run(ffmpeg, [
  '-y', '-ss', '4.8', '-t', '9.2', '-i', src,
  '-vf', vfPart1,
  '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11,afade=t=in:st=0:d=0.8,afade=t=out:st=9.05:d=0.15',
  '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p',
  '-c:a', 'aac', '-ar', '48000', '-b:a', '192k',
  part1
], 'Render Part 1 (Live Lead-In)');

// 2. Extract exact graded freeze frame from the very last frame of Part 1 (zero jump!)
run(ffmpeg, [
  '-y', '-sseof', '-0.05', '-i', part1,
  '-frames:v', '1', '-update', '1',
  freezeBase
], 'Extract exact freeze frame from Part 1 end');

// 3. Part 2: 3.6s (108 frames @ 29.97fps) smooth zoom-in -> hold with spotlight overlay -> zoom-out!
// Upscale freezeBase 2x before zoompan so zoom interpolation is silky smooth (zero jitter!)
// Frames 0..23 (0.8s): smooth ease 1.0 -> 1.42
// Frames 24..83 (2.0s): hold at 1.42
// Frames 84..107 (0.8s): smooth ease 1.42 -> 1.0
// Target crop at z=1.42: top-left (x=0, y=60) in 960x720 -> (x=0, y=120) in 1920x1440
const zExpr = "if(lt(on,24),1+0.42*(0.5-0.5*cos(PI*on/24)),if(lt(on,84),1.42,1+0.42*(0.5+0.5*cos(PI*(on-84)/24))))";
const yExpr = "120*((zoom-1)/0.42)";

const filterComplexPart2 = [
  `[0:v]scale=1920:1440:flags=lanczos,zoompan=z='${zExpr}':x='0':y='${yExpr}':d=108:s=960x720:fps=30000/1001,format=rgba[bg]`,
  `[1:v]format=rgba,fade=t=in:st=0.7:d=0.35:alpha=1,fade=t=out:st=2.55:d=0.35:alpha=1[ov]`,
  `[bg][ov]overlay=0:0:shortest=1,format=yuv420p[vout]`,
  // Dreamy muffled crowd-roar audio bed stretched 2x to 3.6s so Part 3 resumes in exact sync!
  `[2:a]atrim=start=13.1:duration=1.8,asetpts=PTS-STARTPTS,atempo=0.5,lowpass=f=720,aecho=0.8:0.75:55:0.28,loudnorm=I=-21:TP=-2:LRA=11,afade=t=in:st=0:d=0.2,afade=t=out:st=3.4:d=0.2[aout]`
].join(';');

run(ffmpeg, [
  '-y',
  '-i', freezeBase,
  '-loop', '1', '-t', '3.6036', '-r', '30000/1001', '-i', overlayPng,
  '-i', src,
  '-filter_complex', filterComplexPart2,
  '-map', '[vout]', '-map', '[aout]',
  '-t', '3.6036',
  '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p',
  '-c:a', 'aac', '-ar', '48000', '-b:a', '192k',
  part2
], 'Render Part 2 (3.6s Spotlight Freeze-Frame Cameo)');

// 4. Part 3: Resume live motion cleanly from source 14.0s -> 21.2s (7.2s) and fade out!
const vfPart3 = [
  grade,
  'fade=t=out:st=6.0:d=1.2',
  'fps=30000/1001'
].join(',');

run(ffmpeg, [
  '-y', '-ss', '14.0', '-t', '7.2', '-i', src,
  '-vf', vfPart3,
  '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11,afade=t=in:st=0:d=0.15,afade=t=out:st=6.0:d=1.2',
  '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p',
  '-c:a', 'aac', '-ar', '48000', '-b:a', '192k',
  part3
], 'Render Part 3 (Live Resume & Fade Out)');

// 5. Concat all 3 parts cleanly into final web-optimized H.264 MP4
run(ffmpeg, [
  '-y',
  '-i', part1,
  '-i', part2,
  '-i', part3,
  '-filter_complex', '[0:v][0:a][1:v][1:a][2:v][2:a]concat=n=3:v=1:a=1[v][a]',
  '-map', '[v]', '-map', '[a]',
  '-c:v', 'libx264', '-preset', 'slow', '-crf', '23', '-pix_fmt', 'yuv420p',
  '-c:a', 'aac', '-ar', '48000', '-b:a', '160k',
  '-movflags', '+faststart',
  finalOut
], 'Assemble final Option A Spotlight Cameo MP4 (~20s)');

// 6. Extract poster & visual verification frame right at peak spotlight hold (t = 11.0s)
run(ffmpeg, [
  '-y', '-ss', '11.0', '-i', finalOut, '-frames:v', '1', '-update', '1',
  '-strict', 'unofficial', '-pix_fmt', 'yuvj420p', '-q:v', '2',
  posterOut
], 'Extract Option A Spotlight poster');

run(ffmpeg, [
  '-y', '-ss', '11.0', '-i', finalOut, '-frames:v', '1', '-update', '1',
  '-strict', 'unofficial', '-pix_fmt', 'yuvj420p', '-q:v', '2',
  path.join(previewDir, 'check_option_a_spotlight.jpg')
], 'Extract Option A verification still');

const st = fs.statSync(finalOut);
console.log(`\nDONE! ${path.basename(finalOut)}: ${(st.size / 1024).toFixed(1)} KB`);
