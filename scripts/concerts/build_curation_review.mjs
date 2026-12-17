#!/usr/bin/env node
/**
 * Builds curated_selection.json and interactive curated_review.html
 * combining AI visual curation picks (from contact-sheet review of all 32 shows),
 * all standalone concert videos, and the new organized NAS paths from apply_plan.json.
 */

import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const OUT_DIR = path.join(REPO_ROOT, 'scripts', 'concerts', 'output');

// Hand-curated cluster indices (1-based, matching contact sheet #labels) from visual review of all 32 shows
const CURATED_CLUSTERS = {
  'show-046': { clusters: [3], note: 'Family portrait at Santa Monica Pier evening show' },
  'show-049': { clusters: [1, 6, 7], note: 'Opener + dual-screen DJ Shadow & Cut Chemist close-up and wide views' },
  'show-054': {
    files: [
      'IMAG0019 (2).jpg', 'IMAG0020 (2).jpg', 'IMAG0021 (2).jpg',
      'IMAG0025 (2).jpg', 'IMAG0027.jpg', 'IMAG0030 (2).jpg', 'IMAG0031.jpg'
    ],
    note: 'Kanrocksas festival main stage, Ferris wheel, Ween side stage, lighting moods, and Eminem night stage'
  },
  'show-056': { clusters: [1, 3], note: 'Crisp full-band stage views at The Bottleneck' },
  'show-058': { clusters: [2, 3, 5], note: 'Opener + giant Howlin\' Pelle backdrop angles (dropped car-shirt outlier)' },
  'show-059': { clusters: [1, 4, 6, 8, 9, 10, 11, 12], note: '8 diverse moments from 320 burst frames: couple selfie + Boognish lighting variations' },
  'show-061': { clusters: [1, 2, 4, 8, 9, 10], note: '6 crisp highlights from 331 burst frames: venue, portraits, chevron fog, starburst & red wash' },
  'show-062': { clusters: [1, 3, 5, 7, 8], note: 'Visulite marquee, opener, lyric poster, and full Mike Doughty band shots' },
  'show-063': { clusters: [2, 6, 10, 11, 14, 15, 16], note: 'Music Factory sign, pre-show portrait, Fillmore hall & chandeliers, group selfies, vivid stage' },
  'show-064': { clusters: [2, 4, 5, 7], note: 'Sunset clouds over lawn, dusk crowd, green stage, and Father of the Bride globe backdrop' },
  'show-065': { clusters: [1, 3, 4, 5], note: 'Floor stage view, crew portrait, balcony angle, and vibrant crowd/stage lighting' },
  'show-066': { clusters: [2, 4, 8, 9, 10, 12, 13], note: 'Side-stage gear, dramatic red angle, front-row band, laser beams, acoustic spotlight & finale' },
  'show-067': { clusters: [1, 2, 3, 4], note: 'All 4 distinct DPAC lighting & LED grid moments including ensemble bow' },
  'show-068': { clusters: [1], includeCompanionVideo: true, note: 'Wide Red Hat Amphitheater neon stage + Samsung motion video clip' },
  'show-070': { clusters: [3, 6, 7, 8, 9], note: 'Ornate theater wide shot, blue/red/fire curtain close-ups of Chris Isaak, blue finale' },
  'show-071': { clusters: [1, 3, 6, 7, 8], note: 'Dusk & rainbow Rabbit Rabbit stage shots, couple selfie with stage, Asheville mural' },
  'show-073': { clusters: [1, 4, 5, 6], note: 'Visulite marquee ("SAT CALEXICO"), full band angles, and original stage paper setlist' },
  'show-074': { clusters: [1, 2, 4, 8, 11, 12], note: 'Mirror selfie, SMPTE color bars, psychedelic backdrop, red wash, THUMP banner & band portrait' },
  'show-075': { clusters: [1, 5, 6, 7], note: 'Couple selfie, packed Underground floor, gold & green spotlight Prof shots' },
  'show-076': { clusters: [10, 13, 14, 15, 17, 18, 19], note: 'Chandelier stage lighting moods + B-stage close-up of Grandson in the crowd' },
  'show-077': { clusters: [3, 4, 6, 7, 8, 14, 15, 17], note: '8 vivid Rabbit Rabbit highlights (dropped ticket barcode, Reddit screenshot & highway car)' },
  'show-078': { clusters: [1, 2, 3, 5, 6, 8, 9], note: 'Pavilion opener, Simple Plan, Offspring ring visuals, piano spotlight, blimp & confetti' },
  'show-079': { clusters: [1, 7, 9, 10, 11], note: 'Underground DOPE LEMON neon marquee + red, amber, cyan, and emerald stage moods' },
  'show-080': { clusters: [2, 3, 4], note: 'Couple selfie under Fillmore chandeliers, blue beams & finale hands (dropped CarPlay screenshot)' },
  'show-081': { clusters: [2, 3, 8, 14, 15, 21, 24, 28], note: 'Opening lights, crowd selfie, PROF podium & mid-jump action shots, solo spotlight' },
  'show-082': { clusters: [2, 3, 6, 7, 13, 17, 19, 20], note: 'SOLIDARITINE banner, Eugene Hütz close-ups, acoustic duet, accordion solo & bow (dropped ParkMobile screenshot)' },
  'show-083': { clusters: [2, 3, 4, 7, 8, 10], note: 'Tabernacle ceiling & balcony, red HIVES stage, crowd selfies, monochrome finale' },
  'show-084': { clusters: [1, 2, 3, 5, 6, 7, 8], note: 'Anthem floor, neon lasers, spiral & lotus stage sets, balcony DJ booth & outdoor portrait' },
  'show-085': { clusters: [3], note: 'Sharp Marc Maron stage profile (dropped ParkMobile receipt screenshot & blurry shot)' },
  'show-086': { clusters: [2, 5, 6, 7, 8, 13, 14], note: 'Opener, purple/amber/cyan band shots, psychedelic eyes backdrop & pink finale (dropped blank frame)' },
  'show-087': { clusters: [1, 3, 4, 7, 11, 12, 13, 14, 17, 18], note: 'Willie Wonka & Reeves Junya openers, PEEL sign, couple selfies, Prof porch set & finale (dropped Google screenshot)' },
  'show-088': { clusters: [1, 6, 8, 10, 11, 12], note: 'Pre-show portrait, opener, red amp wall, jagged purple backdrop, crimson crowd & iconic blue silhouette' },
  'show-089': {
    files: ['26-03-14_Photo_221.HEIC', '26-03-14_Photo_228.HEIC', '26-03-14_Photo_234.HEIC'],
    note: 'Red inflatable HIVES stage, Howlin\' Pelle tuxedo close-up, and wide golden/blue Orange Peel crowd'
  },
  'show-090': {
    files: [
      '26-09-22_Photo_939.HEIC', '26-09-22_Photo_949.HEIC', '26-09-22_Photo_952.HEIC',
      '26-09-22_Photo_959.HEIC', '26-09-22_Photo_963.HEIC'
    ],
    note: 'Kid Koala blue logo, green turntable overhead projection, Fantabulous Rap Battle poster, sunburst & full trio'
  },
  'show-091': {
    files: ['26-10-03_Photo_1141.HEIC', '26-10-03_Photo_1142.HEIC', '26-10-03_Photo_1146.HEIC'],
    note: '3 distinct lighting moods at The Orange Peel: crimson, electric lime-gold starburst & blue-magenta'
  },
  'show-092': {
    files: [
      '26-10-20_Photo_1167.HEIC', '26-10-20_Photo_1169.HEIC', '26-10-20_Photo_1171.HEIC',
      '26-10-20_Photo_1172.HEIC', '26-10-20_Photo_1175.HEIC', '26-10-20_Photo_1176.HEIC',
      '26-10-20_Photo_1180.HEIC'
    ],
    note: 'Opener, blue lemon graphics, cool blue stage, crimson guitar, golden costumed dancers, red finale & blue encore'
  }
};

const VENUE_DISPLAY_FIXES = {
  'show-070': 'Carolina Theatre',
  'show-073': 'The Visulite Theater',
  'show-074': 'Asheville Music Hall',
  'show-076': 'The Fillmore Charlotte'
};

function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function toFileUrl(winPath) {
  if (winPath.startsWith('\\\\')) {
    const rest = winPath.slice(2).split('\\').map(encodeURIComponent).join('/');
    return `file://${rest}`;
  }
  return `file:///${winPath.replace(/\\/g, '/').split('/').map(encodeURIComponent).join('/')}`;
}

async function main() {
  const readJson = async (p) => JSON.parse((await fsp.readFile(p, 'utf8')).replace(/^\uFEFF/, ''));
  const plan = await readJson(path.join(OUT_DIR, 'apply_plan.json'));
  const clustersData = await readJson(path.join(OUT_DIR, 'curation_clusters.json'));
  const pass2 = await readJson(path.join(OUT_DIR, 'pass2_matches.json'));
  let pass2_2026 = null;
  try {
    pass2_2026 = await readJson(path.join(OUT_DIR, 'pass2_2026_matches.json'));
  } catch {}

  // Map original sourceRelPath -> thumbFile
  const thumbByOrigRel = new Map();
  for (const s of pass2.shows || []) {
    for (const m of s.matches || []) {
      thumbByOrigRel.set(m.relPath.toLowerCase(), m.thumbFile);
    }
  }
  for (const s of pass2_2026?.shows || []) {
    for (const m of s.matches || []) {
      thumbByOrigRel.set(m.relPath.toLowerCase(), m.thumbFile);
    }
  }

  // Combine 2005-2025 shows from apply_plan.json + 2026 shows from pass2_2026_matches.json
  const combinedShows = [...plan.shows];
  for (const s of pass2_2026?.shows || []) {
    if (!s.matches || s.matches.length === 0) continue;
    if (combinedShows.some((x) => x.showId === s.show.id)) continue;
    const [yr, mo] = s.show.date.split('-');
    combinedShows.push({
      showId: s.show.id,
      date: s.show.date,
      headliner: s.show.headliner,
      openers: s.show.openers || [],
      venue: s.show.venue,
      cityState: s.show.cityState || '',
      destRelDir: `\\\\10.0.1.2\\home\\Photos\\PhotoLibrary\\2026\\${mo}`,
      items: s.matches.map((m) => ({
        showId: s.show.id,
        fileName: m.fileName,
        ext: m.ext,
        mediaType: m.mediaType,
        isLivePhotoCompanion: Boolean(m.isLivePhotoCompanion),
        sizeBytes: m.sizeBytes,
        sourceRelPath: m.relPath,
        destRelPath: m.relPath,
        destFullPath: m.fullPath,
        matchedLocalTime: m.matchedLocalTime,
        gpsStatus: m.gpsStatus,
        distanceMiles: m.distanceMiles
      }))
    });
  }
  combinedShows.sort((a, b) => a.date.localeCompare(b.date));

  const clusterByShowId = new Map();
  for (const s of clustersData.shows || []) {
    clusterByShowId.set(s.showId, s);
  }

  const curatedShows = [];
  let totalSelectedPhotos = 0;
  let totalSelectedVideos = 0;
  let totalAllPhotos = 0;
  let totalVideoBytes = 0;

  for (const show of combinedShows) {
    const venueDisplay = VENUE_DISPLAY_FIXES[show.showId] || show.venue;
    const cInfo = clusterByShowId.get(show.showId);
    const rule = CURATED_CLUSTERS[show.showId] || { clusters: [1], note: '' };

    const selectedFileSet = new Set();
    const repFileSet = new Set();

    if (rule.files) {
      for (const fn of rule.files) selectedFileSet.add(fn.toLowerCase());
    }
    if (cInfo) {
      for (const cl of cInfo.clusters || []) {
        repFileSet.add(cl.repFileName.toLowerCase());
      }
      if (!rule.files && rule.clusters) {
        for (const idx of rule.clusters) {
          const cl = (cInfo.clusters || []).find((x) => x.idx === idx);
          if (cl) selectedFileSet.add(cl.repFileName.toLowerCase());
        }
      }
    }

    // Build photo list (using NEW organized destFullPath / destRelPath on THEFATMAN!)
    const photos = [];
    const videos = [];
    const metricByFile = new Map();
    for (const ap of cInfo?.allPhotos || []) {
      metricByFile.set(ap.fileName.toLowerCase(), ap);
    }

    for (const item of show.items) {
      const thumbFile = thumbByOrigRel.get(item.sourceRelPath.toLowerCase()) || null;
      if (item.mediaType === 'photo') {
        totalAllPhotos++;
        const fnLower = item.fileName.toLowerCase();
        const isSelected = selectedFileSet.has(fnLower);
        const isClusterRep = repFileSet.has(fnLower);
        const met = metricByFile.get(fnLower);
        if (isSelected) totalSelectedPhotos++;
        photos.push({
          id: `${show.showId}/${item.fileName}`,
          fileName: item.fileName,
          ext: item.ext,
          mediaType: 'photo',
          nasRelPath: item.destRelPath,
          nasFullPath: item.destFullPath,
          thumbFile,
          matchedLocalTime: item.matchedLocalTime,
          sizeBytes: item.sizeBytes,
          gpsStatus: item.gpsStatus,
          distanceMiles: item.distanceMiles,
          qualityScore: met?.qualityScore ?? null,
          isClusterRep,
          selected: isSelected
        });
      } else if (item.mediaType === 'video') {
        const includeVideo = !item.isLivePhotoCompanion || Boolean(rule.includeCompanionVideo);
        if (!includeVideo) continue; // skip iPhone Live Photo .MOV companions
        totalSelectedVideos++;
        totalVideoBytes += item.sizeBytes || 0;
        videos.push({
          id: `${show.showId}/${item.fileName}`,
          fileName: item.fileName,
          ext: item.ext,
          mediaType: 'video',
          nasRelPath: item.destRelPath,
          nasFullPath: item.destFullPath,
          thumbFile,
          matchedLocalTime: item.matchedLocalTime,
          sizeBytes: item.sizeBytes,
          gpsStatus: item.gpsStatus,
          distanceMiles: item.distanceMiles,
          selected: true
        });
      }
    }

    // Guarantee at least 1 photo per show
    if (photos.length > 0 && !photos.some((p) => p.selected)) {
      photos[0].selected = true;
      totalSelectedPhotos++;
    }

    curatedShows.push({
      showId: show.showId,
      date: show.date,
      headliner: show.headliner,
      openers: show.openers,
      venue: venueDisplay,
      cityState: show.cityState,
      nasFolder: show.destRelDir,
      curationNote: rule.note || '',
      selectedPhotoCount: photos.filter((p) => p.selected).length,
      totalPhotoCount: photos.length,
      selectedVideoCount: videos.filter((v) => v.selected).length,
      photos,
      videos
    });
  }

  const selectionJson = {
    generatedAt: new Date().toISOString(),
    summary: {
      showsCovered: curatedShows.length,
      selectedPhotos: totalSelectedPhotos,
      totalPhotos: totalAllPhotos,
      selectedVideos: totalSelectedVideos,
      rawVideoGB: Number((totalVideoBytes / (1024 ** 3)).toFixed(2)),
      estimatedWebPhotosMB: Math.round(totalSelectedPhotos * 0.22),
      estimatedTranscodedVideoGB: Number(((totalVideoBytes / (1024 ** 3)) * 0.25).toFixed(2))
    },
    shows: curatedShows
  };

  const jsonPath = path.join(OUT_DIR, 'curated_selection.json');
  await fsp.writeFile(jsonPath, JSON.stringify(selectionJson, null, 2), 'utf8');

  // Build interactive HTML curation gallery
  const html = buildReviewHtml(selectionJson);
  const htmlPath = path.join(OUT_DIR, 'curated_review.html');
  await fsp.writeFile(htmlPath, html, 'utf8');

  console.log('=== CURATION COMPLETE ===');
  console.log(JSON.stringify(selectionJson.summary, null, 2));
  console.log('\nPer-show curated counts:');
  for (const s of curatedShows) {
    console.log(`  ${s.showId} | ${s.date} ${s.headliner} @ ${s.venue}: ${s.selectedPhotoCount}/${s.totalPhotoCount} photos, ${s.selectedVideoCount} videos — ${s.curationNote}`);
  }
  console.log(`\nWritten:\n  ${jsonPath}\n  ${htmlPath}`);
}

function buildReviewHtml(data) {
  const jumpLinks = data.shows
    .map((s) => `<a class="jump-pill" href="#${escapeHtml(s.showId)}">${escapeHtml(s.date)} ${escapeHtml(s.headliner)} (<span class="jp-cnt" data-show="${escapeHtml(s.showId)}">${s.selectedPhotoCount}p/${s.selectedVideoCount}v</span>)</a>`)
    .join('\n');

  const showBlocks = data.shows.map((s) => {
    const selectedPhotos = s.photos.filter((p) => p.selected);
    const otherPhotos = s.photos
      .filter((p) => !p.selected)
      .sort((a, b) => Number(b.isClusterRep) - Number(a.isClusterRep) || a.matchedLocalTime.localeCompare(b.matchedLocalTime));

    function cardHtml(item, kind) {
      const url = toFileUrl(item.nasFullPath);
      const mb = (item.sizeBytes / (1024 * 1024)).toFixed(1);
      const timeOnly = (item.matchedLocalTime || '').slice(11, 16);
      const thumbHtml = item.thumbFile
        ? `<img src="thumbs/${escapeHtml(item.thumbFile)}" loading="lazy" alt="${escapeHtml(item.fileName)}">`
        : `<div class="thumb-fallback">${escapeHtml(item.ext.toUpperCase())}</div>`;
      const badge = kind === 'video'
        ? `<div class="vid-pill">VIDEO &middot; ${mb} MB</div>`
        : (!item.selected && item.isClusterRep ? `<div class="rep-pill">Unique moment</div>` : '');

      return `<div class="card${item.selected ? ' selected' : ''}${kind === 'video' ? ' is-video' : ''}"
        data-id="${escapeHtml(item.id)}"
        data-show="${escapeHtml(s.showId)}"
        data-kind="${kind}"
        data-size="${item.sizeBytes || 0}"
        onclick="toggleCard(this, event)">
        <div class="thumb-wrap">
          ${thumbHtml}
          <div class="check-badge">${item.selected ? '&#10003; KEEP' : '+ ADD'}</div>
          ${badge}
        </div>
        <div class="card-body">
          <div class="fname" title="${escapeHtml(item.fileName)}">${escapeHtml(item.fileName)}</div>
          <div class="meta">
            <span>${escapeHtml(timeOnly)}</span>
            <a class="open-link" href="${escapeHtml(url)}" target="_blank" onclick="event.stopPropagation()">Open file &nearr;</a>
          </div>
        </div>
      </div>`;
    }

    return `<section class="show-block" id="${escapeHtml(s.showId)}" data-show="${escapeHtml(s.showId)}">
      <div class="show-header">
        <div>
          <h2><span class="show-date">${escapeHtml(s.date)}</span> ${escapeHtml(s.headliner)}</h2>
          <div class="show-sub">${escapeHtml(s.venue)}${s.cityState ? ` &mdash; ${escapeHtml(s.cityState)}` : ''} &middot; <code>${escapeHtml(s.nasFolder)}</code></div>
          ${s.curationNote ? `<div class="curation-note">${escapeHtml(s.curationNote)}</div>` : ''}
        </div>
        <div class="show-counts">
          <span class="pill p-photo"><strong class="s-photo-cnt">${selectedPhotos.length}</strong> / ${s.totalPhotoCount} photos kept</span>
          <span class="pill p-video"><strong class="s-video-cnt">${s.videos.length}</strong> videos kept</span>
        </div>
      </div>

      <h3 class="subhead">Selected Photo Highlights</h3>
      <div class="grid selected-grid">${selectedPhotos.map((p) => cardHtml(p, 'photo')).join('\n')}</div>

      ${s.videos.length ? `
        <h3 class="subhead">Included Videos (${s.videos.length})</h3>
        <div class="grid video-grid">${s.videos.map((v) => cardHtml(v, 'video')).join('\n')}</div>
      ` : ''}

      ${otherPhotos.length ? `
        <details class="rejected-drawer">
          <summary>Not selected / bursts &amp; duplicates (${otherPhotos.length} photos — click any to add)</summary>
          <div class="grid other-grid">${otherPhotos.map((p) => cardHtml(p, 'photo')).join('\n')}</div>
        </details>
      ` : ''}
    </section>`;
  }).join('\n');

  // Embed lean state map for export
  const exportSeed = data.shows.map((s) => ({
    showId: s.showId,
    date: s.date,
    headliner: s.headliner,
    venue: s.venue,
    cityState: s.cityState,
    nasFolder: s.nasFolder,
    items: [...s.photos, ...s.videos].map((i) => ({
      id: i.id,
      fileName: i.fileName,
      mediaType: i.mediaType,
      nasRelPath: i.nasRelPath,
      nasFullPath: i.nasFullPath,
      matchedLocalTime: i.matchedLocalTime,
      sizeBytes: i.sizeBytes,
      defaultSelected: i.selected
    }))
  }));

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Concert Media Curation Review — ${data.summary.showsCovered} Shows</title>
<style>
  :root { color-scheme: dark; --bg: #0e1217; --panel: #161b22; --card: #11151b; --border: #2a333f; --text: #e6edf3; --muted: #8b949e; --accent: #f0883e; --green: #2ea043; --blue: #388bfd; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; background: var(--bg); color: var(--text); padding: 0 20px 40px; line-height: 1.4; }
  .sticky-bar { position: sticky; top: 0; z-index: 50; background: rgba(14,18,23,0.95); backdrop-filter: blur(8px); border-bottom: 1px solid var(--border); margin: 0 -20px 20px; padding: 14px 20px; }
  .bar-inner, main { max-width: 1480px; margin: 0 auto; }
  .bar-top { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; }
  h1 { margin: 0; font-size: 1.35rem; }
  .stats { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
  .stat { background: var(--panel); border: 1px solid var(--border); border-radius: 7px; padding: 5px 10px; font-size: 0.83rem; }
  .actions { display: flex; gap: 8px; flex-wrap: wrap; }
  button { background: var(--panel); color: var(--text); border: 1px solid var(--border); border-radius: 6px; padding: 7px 12px; cursor: pointer; font-size: 0.83rem; font-weight: 600; }
  button.primary { background: var(--accent); color: #111; border-color: var(--accent); }
  button:hover { filter: brightness(1.1); }
  .jump-bar { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 10px; max-height: 76px; overflow-y: auto; }
  .jump-pill { text-decoration: none; color: var(--text); background: var(--panel); border: 1px solid var(--border); border-radius: 999px; padding: 2px 8px; font-size: 0.72rem; }
  .jump-pill:hover { border-color: var(--accent); }
  .show-block { background: var(--panel); border: 1px solid var(--border); border-radius: 10px; padding: 16px; margin-bottom: 22px; scroll-margin-top: 155px; }
  .show-header { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; flex-wrap: wrap; border-bottom: 1px solid var(--border); padding-bottom: 10px; margin-bottom: 12px; }
  .show-header h2 { margin: 0; font-size: 1.15rem; }
  .show-date { color: var(--accent); font-family: ui-monospace, monospace; margin-right: 6px; }
  .show-sub { color: var(--muted); font-size: 0.83rem; margin-top: 2px; }
  .curation-note { color: #a5d6ff; font-size: 0.82rem; margin-top: 4px; }
  .show-counts { display: flex; gap: 6px; flex-wrap: wrap; }
  .pill { font-size: 0.76rem; padding: 3px 9px; border-radius: 999px; border: 1px solid var(--border); background: #212832; }
  .p-photo { border-color: var(--green); color: #7ee787; background: #132c1d; }
  .p-video { border-color: var(--blue); color: #79c0ff; background: #13263d; }
  .subhead { margin: 12px 0 8px; font-size: 0.85rem; text-transform: uppercase; letter-spacing: 0.05em; color: var(--muted); }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(195px, 1fr)); gap: 10px; }
  .card { background: var(--card); border: 2px solid var(--border); border-radius: 8px; overflow: hidden; cursor: pointer; transition: border-color 0.12s, opacity 0.12s; user-select: none; }
  .card:hover { border-color: #6e7681; }
  .card.selected { border-color: var(--green); }
  .card.selected.is-video { border-color: var(--blue); }
  .card:not(.selected) { opacity: 0.65; }
  .card:not(.selected):hover { opacity: 1; }
  .thumb-wrap { position: relative; width: 100%; height: 155px; background: #090c10; }
  .thumb-wrap img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .thumb-fallback { width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; font-weight: 700; color: #79c0ff; }
  .check-badge { position: absolute; top: 6px; left: 6px; font-size: 0.68rem; font-weight: 700; padding: 2px 7px; border-radius: 999px; background: rgba(0,0,0,0.75); color: #ccc; border: 1px solid rgba(255,255,255,0.2); }
  .card.selected .check-badge { background: var(--green); color: #fff; border-color: var(--green); }
  .card.selected.is-video .check-badge { background: var(--blue); color: #fff; border-color: var(--blue); }
  .vid-pill, .rep-pill { position: absolute; bottom: 6px; right: 6px; font-size: 0.67rem; font-weight: 600; padding: 2px 6px; border-radius: 4px; background: rgba(0,0,0,0.8); color: #fff; }
  .rep-pill { background: rgba(240,136,62,0.88); color: #111; }
  .card-body { padding: 7px 9px; font-size: 0.76rem; }
  .fname { font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .meta { display: flex; justify-content: space-between; align-items: center; color: var(--muted); margin-top: 3px; font-family: ui-monospace, monospace; font-size: 0.71rem; }
  .open-link { color: #79c0ff; text-decoration: none; font-family: system-ui, sans-serif; }
  .open-link:hover { text-decoration: underline; }
  .rejected-drawer { margin-top: 14px; border-top: 1px solid var(--border); padding-top: 10px; }
  .rejected-drawer summary { cursor: pointer; color: var(--muted); font-size: 0.84rem; margin-bottom: 10px; }
  .rejected-drawer summary:hover { color: var(--text); }
</style>
</head>
<body>
<div class="sticky-bar">
  <div class="bar-inner">
    <div class="bar-top">
      <h1>Concert Archive Curation Review (${data.summary.showsCovered} Shows &middot; 2005&ndash;2026)</h1>
      <div class="actions">
        <button type="button" onclick="resetDefaults()">Reset to AI Picks</button>
        <button type="button" class="primary" onclick="downloadSelection()">Download curated_selection.json</button>
      </div>
    </div>
    <div class="stats">
      <div class="stat">Shows covered: <strong id="statShows">${data.summary.showsCovered} / ${data.summary.showsCovered}</strong></div>
      <div class="stat">Curated photos: <strong id="statPhotos">${data.summary.selectedPhotos}</strong> / ${data.summary.totalPhotos} (~<span id="statPhotoMB">${data.summary.estimatedWebPhotosMB}</span> MB web)</div>
      <div class="stat">Included videos: <strong id="statVideos">${data.summary.selectedVideos}</strong> (<span id="statVidRaw">${data.summary.rawVideoGB}</span> GB raw &rarr; ~<span id="statVidWeb">${data.summary.estimatedTranscodedVideoGB}</span> GB H.264)</div>
      <div class="stat">Click any card to keep / remove (changes auto-save locally)</div>
    </div>
    <div class="jump-bar">${jumpLinks}</div>
  </div>
</div>
<main>
  ${showBlocks}
</main>
<script>
const SEED = ${JSON.stringify(exportSeed)};
const STORAGE_KEY = 'yoyodyne_concert_curation_v1';

const state = {};
for (const s of SEED) {
  for (const i of s.items) state[i.id] = i.defaultSelected;
}

// Restore any prior user tweaks from localStorage
try {
  const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
  for (const [k, v] of Object.entries(saved)) {
    if (k in state) state[k] = Boolean(v);
  }
} catch {}

function syncDom() {
  let photosKept = 0, videosKept = 0, vidBytes = 0, showsWithMedia = 0;
  const perShow = {};
  for (const s of SEED) perShow[s.showId] = { p: 0, v: 0 };

  document.querySelectorAll('.card').forEach(el => {
    const id = el.dataset.id;
    const sel = Boolean(state[id]);
    el.classList.toggle('selected', sel);
    el.querySelector('.check-badge').innerHTML = sel ? '&#10003; KEEP' : '+ ADD';
    if (sel) {
      if (el.dataset.kind === 'video') {
        videosKept++;
        vidBytes += Number(el.dataset.size || 0);
        perShow[el.dataset.show].v++;
      } else {
        photosKept++;
        perShow[el.dataset.show].p++;
      }
    }
  });

  for (const [sid, cnt] of Object.entries(perShow)) {
    if (cnt.p > 0 || cnt.v > 0) showsWithMedia++;
    const sec = document.querySelector('.show-block[data-show="' + sid + '"]');
    if (sec) {
      const sp = sec.querySelector('.s-photo-cnt');
      const sv = sec.querySelector('.s-video-cnt');
      if (sp) sp.textContent = cnt.p;
      if (sv) sv.textContent = cnt.v;
    }
    const jp = document.querySelector('.jp-cnt[data-show="' + sid + '"]');
    if (jp) jp.textContent = cnt.p + 'p/' + cnt.v + 'v';
  }

  document.getElementById('statShows').textContent = showsWithMedia + ' / ' + SEED.length;
  document.getElementById('statPhotos').textContent = photosKept;
  document.getElementById('statPhotoMB').textContent = Math.round(photosKept * 0.22);
  document.getElementById('statVideos').textContent = videosKept;
  const rawGB = vidBytes / (1024 ** 3);
  document.getElementById('statVidRaw').textContent = rawGB.toFixed(2);
  document.getElementById('statVidWeb').textContent = (rawGB * 0.25).toFixed(2);
}

function toggleCard(el, ev) {
  const id = el.dataset.id;
  state[id] = !state[id];
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch {}
  syncDom();
}

function resetDefaults() {
  for (const s of SEED) {
    for (const i of s.items) state[i.id] = i.defaultSelected;
  }
  try { localStorage.removeItem(STORAGE_KEY); } catch {}
  syncDom();
}

function downloadSelection() {
  const out = {
    exportedAt: new Date().toISOString(),
    shows: SEED.map(s => ({
      showId: s.showId,
      date: s.date,
      headliner: s.headliner,
      venue: s.venue,
      cityState: s.cityState,
      nasFolder: s.nasFolder,
      photos: s.items.filter(i => i.mediaType === 'photo' && state[i.id]),
      videos: s.items.filter(i => i.mediaType === 'video' && state[i.id])
    }))
  };
  const blob = new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'curated_selection.json';
  a.click();
  URL.revokeObjectURL(a.href);
}

syncDom();
</script>
</body>
</html>`;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
