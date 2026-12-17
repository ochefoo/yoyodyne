import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const wranglerJs = path.resolve('node_modules/wrangler/bin/wrangler.js');
const bucket = 'yoyodyne-concerts-media';
const webRoot = path.resolve('scripts/concerts/output/web_media');
const manifest = JSON.parse(fs.readFileSync(path.resolve('scripts/concerts/output/new_shows_stage/web_manifest_new_shows.json'), 'utf8'));

const items = [];
for (const [showId, m] of Object.entries(manifest)) {
  for (const p of m.photos || []) {
    items.push({ key: p.key, ct: 'image/jpeg' });
    if (p.thumbKey) items.push({ key: p.thumbKey, ct: 'image/jpeg' });
  }
  for (const v of m.videos || []) {
    items.push({ key: v.key, ct: 'video/mp4' });
    if (v.posterKey) items.push({ key: v.posterKey, ct: 'image/jpeg' });
  }
}

console.log(`Uploading ${items.length} Soundgarden & Grandson objects to R2...`);
let ok = 0;
for (const item of items) {
  const filePath = path.join(webRoot, item.key);
  console.log(`  [${ok + 1}/${items.length}] ${item.key} (${(fs.statSync(filePath).size / 1024 / 1024).toFixed(2)} MB)`);
  let success = false;
  for (let attempt = 1; attempt <= 2; attempt++) {
    const r = spawnSync(
      process.execPath,
      [
        wranglerJs, 'r2', 'object', 'put', `${bucket}/${item.key}`,
        '--file', filePath,
        '--content-type', item.ct,
        '--cache-control', 'public,max-age=31536000,immutable',
        '--remote'
      ],
      { encoding: 'utf8', shell: false }
    );
    if (r.status === 0) {
      success = true;
      break;
    }
    console.warn(`    Attempt ${attempt} failed, retrying...`);
  }
  if (!success) throw new Error(`Failed uploading ${item.key}`);
  ok++;
}
console.log(`DONE! All ${ok} Soundgarden & Grandson objects uploaded to R2!`);
