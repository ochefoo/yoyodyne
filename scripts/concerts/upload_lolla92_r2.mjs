import { spawnSync } from 'node:child_process';
import path from 'node:path';

const wranglerJs = path.resolve('node_modules/wrangler/bin/wrangler.js');
const bucket = 'yoyodyne-concerts-media';
const base = path.resolve('scripts/concerts/output/web_media');

const files = [
  { key: 'concerts/show-008/01-lollapalooza-92-pearl-jam-cameo.mp4', ct: 'video/mp4' },
  { key: 'concerts/show-008/posters/01-lollapalooza-92-pearl-jam-cameo.jpg', ct: 'image/jpeg' },
  { key: 'concerts/show-008/01-lollapalooza-92-jon-bandana.jpg', ct: 'image/jpeg' },
  { key: 'concerts/show-008/thumbs/01-lollapalooza-92-jon-bandana.jpg', ct: 'image/jpeg' }
];

for (const f of files) {
  const localPath = path.join(base, f.key);
  console.log(`Uploading ${f.key} ...`);
  const res = spawnSync(
    process.execPath,
    [
      wranglerJs,
      'r2',
      'object',
      'put',
      `${bucket}/${f.key}`,
      '--file',
      localPath,
      '--content-type',
      f.ct,
      '--cache-control',
      'public,max-age=31536000,immutable',
      '--remote'
    ],
    { stdio: 'inherit', shell: false }
  );
  if (res.status !== 0) {
    throw new Error(`Failed uploading ${f.key} (exit ${res.status})`);
  }
}
console.log('All 4 Lollapalooza 92 objects uploaded to R2!');
