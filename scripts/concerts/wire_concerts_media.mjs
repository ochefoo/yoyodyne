#!/usr/bin/env node
/**
 * Wires web_media_manifest.json into src/_data/concerts.json with the configured
 * R2 public base URL (default: https://media.ochenas.com).
 */

import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..');

const MANIFEST_PATH = path.join(REPO_ROOT, 'scripts', 'concerts', 'output', 'web_media_manifest.json');
const CONCERTS_PATH = path.join(REPO_ROOT, 'src', '_data', 'concerts.json');

async function main() {
  const argv = process.argv.slice(2);
  let baseUrl = 'https://media.ochenas.com';
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--base-url' && argv[i + 1]) baseUrl = argv[++i].replace(/\/+$/, '');
  }

  const manifest = JSON.parse(await fsp.readFile(MANIFEST_PATH, 'utf8'));
  const concerts = JSON.parse(await fsp.readFile(CONCERTS_PATH, 'utf8'));

  const byShowId = new Map(manifest.shows.map((s) => [s.showId, s]));

  let showsWithMedia = 0;
  let totalPhotos = 0;
  let totalVideos = 0;

  concerts.mediaBaseUrl = baseUrl;

  for (const show of concerts.shows) {
    const m = byShowId.get(show.id);
    if (m && ((m.photos && m.photos.length) || (m.videos && m.videos.length))) {
      const photos = (m.photos || []).filter((p) => p.sizeBytes > 0).map((p) => ({
        key: p.key,
        thumbKey: p.thumbKey,
        takenAt: p.takenAt,
        w: p.width,
        h: p.height
      }));
      const videos = (m.videos || []).filter((v) => v.sizeBytes > 0).map((v) => ({
        key: v.key,
        posterKey: v.posterKey,
        takenAt: v.takenAt,
        w: v.width,
        h: v.height,
        durationSec: v.durationSec
      }));
      show.media = { photos, videos };
      if (photos.length || videos.length) showsWithMedia++;
      totalPhotos += photos.length;
      totalVideos += videos.length;
    } else {
      delete show.media;
    }
  }

  concerts.counts.showsWithMedia = showsWithMedia;
  concerts.counts.totalPhotos = totalPhotos;
  concerts.counts.totalVideos = totalVideos;

  await fsp.writeFile(CONCERTS_PATH, JSON.stringify(concerts, null, 2) + '\n', 'utf8');
  console.log(`Wired media into concerts.json (baseUrl=${baseUrl}): ${showsWithMedia} shows, ${totalPhotos} photos, ${totalVideos} videos.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
