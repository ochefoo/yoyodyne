import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const wranglerJs = path.resolve('node_modules/wrangler/bin/wrangler.js');
const bucket = 'yoyodyne-concerts-media';
const webRoot = path.resolve('scripts/concerts/output/web_media');
const cat = JSON.parse(fs.readFileSync(path.resolve('scripts/concerts/output/wikimedia_cc_verified.json'), 'utf8'));

const items = [];
for (const v of Object.values(cat.venues)) {
  if (v.photo?.r2Key) items.push(v.photo.r2Key);
}
for (const a of Object.values(cat.artists)) {
  if (a.photo?.r2Key) items.push(a.photo.r2Key);
}

function contentType(k) {
  if (/\.png$/i.test(k)) return 'image/png';
  if (/\.webp$/i.test(k)) return 'image/webp';
  return 'image/jpeg';
}

console.log(`Uploading ${items.length} verified CC photos to R2...`);
let ok = 0;
for (let i = 0; i < items.length; i++) {
  const key = items[i];
  const filePath = path.join(webRoot, key);
  if (!fs.existsSync(filePath)) {
    console.warn(`Missing local file for ${key}`);
    continue;
  }
  const r = spawnSync(
    process.execPath,
    [
      wranglerJs, 'r2', 'object', 'put', `${bucket}/${key}`,
      '--file', filePath,
      '--content-type', contentType(key),
      '--cache-control', 'public,max-age=31536000,immutable',
      '--remote'
    ],
    { encoding: 'utf8', shell: false }
  );
  if (r.status !== 0) {
    console.error(`Retry 1 for ${key}...`);
    const r2 = spawnSync(
      process.execPath,
      [
        wranglerJs, 'r2', 'object', 'put', `${bucket}/${key}`,
        '--file', filePath,
        '--content-type', contentType(key),
        '--cache-control', 'public,max-age=31536000,immutable',
        '--remote'
      ],
      { encoding: 'utf8', shell: false }
    );
    if (r2.status !== 0) throw new Error(`Failed uploading ${key}: ${r2.stderr}`);
  }
  ok++;
  if (ok % 15 === 0 || ok === items.length) {
    console.log(`  Uploaded ${ok}/${items.length} CC photos`);
  }
}
console.log(`DONE! All ${ok} CC photos live on R2!`);
