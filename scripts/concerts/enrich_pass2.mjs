#!/usr/bin/env node
/**
 * Pass 2 Enrichment & Review Gallery Generator (Read-Only)
 *
 * Combines pass1_matches.json + gap_probe_matches.json (optional),
 * cross-checks GPS coordinates against exact venue coordinates,
 * flags iPhone Live Photo .MOV companions, links cached local JPEG thumbnails,
 * and emits pass2_matches.json, pass2_matches.csv, and pass2_review.html.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..');

const OUT_DIR = path.join(REPO_ROOT, 'scripts', 'concerts', 'output');
const PASS1_PATH = path.join(OUT_DIR, 'pass1_matches.json');
const GAP_PATH = path.join(OUT_DIR, 'gap_probe_matches.json');
const THUMBS_DIR = path.join(OUT_DIR, 'thumbs');

// Exact venue coordinates (lat, lon) keyed by normalized venue name
const VENUE_COORDS = {
  'anthem': { lat: 38.8801, lon: -77.0260, label: 'The Anthem, Washington DC' },
  'asheville lil place': { lat: 35.5950, lon: -82.5531, label: 'Asheville Music Hall, Asheville NC' },
  'charlotte metro cu amphitheatre': { lat: 35.2402, lon: -80.8453, label: 'Skyla/Charlotte Metro CU Amphitheatre, Charlotte NC' },
  'dpac': { lat: 35.9926, lon: -78.9022, label: 'DPAC, Durham NC' },
  'kansas speedway': { lat: 39.1157, lon: -94.8311, label: 'Kansas Speedway, Kansas City KS' },
  'neighborhood theatre': { lat: 35.2471, lon: -80.8053, label: 'Neighborhood Theatre, Charlotte NC' },
  'pnc music pavilion': { lat: 35.3271, lon: -80.7111, label: 'PNC Music Pavilion, Charlotte NC' },
  'rabbit rabbit': { lat: 35.5921, lon: -82.5558, label: 'Rabbit Rabbit, Asheville NC' },
  'red hat amphitheater': { lat: 35.7736, lon: -78.6426, label: 'Red Hat Amphitheater, Raleigh NC' },
  'santa monica pier': { lat: 34.0094, lon: -118.4973, label: 'Santa Monica Pier, Santa Monica CA' },
  'tabernacle': { lat: 33.7589, lon: -84.3916, label: 'Tabernacle, Atlanta GA' },
  'the bottleneck': { lat: 38.9709, lon: -95.2351, label: 'The Bottleneck, Lawrence KS' },
  'the fillmore': { lat: 35.2400, lon: -80.8453, label: 'The Fillmore Charlotte, Charlotte NC' },
  'the fillmore charlotte': { lat: 35.2400, lon: -80.8453, label: 'The Fillmore Charlotte, Charlotte NC' },
  'the orange peel': { lat: 35.5914, lon: -82.5512, label: 'The Orange Peel, Asheville NC' },
  'the underground': { lat: 35.2398, lon: -80.8460, label: 'The Underground, Charlotte NC' },
  'the visulite theater': { lat: 35.2135, lon: -80.8262, label: 'Visulite Theatre, Charlotte NC' },
  'the vogue': { lat: 39.8696, lon: -86.1424, label: 'The Vogue, Indianapolis IN' },
  'the voodoo lounge': { lat: 39.1466, lon: -94.5446, label: 'Voodoo Lounge (Harrah\'s), North Kansas City MO' },
  'us cellular civic center': { lat: 35.5975, lon: -82.5553, label: 'Harrah\'s Cherokee / US Cellular Center, Asheville NC' },
  // Unmatched post-2004 venues
  'wiltern': { lat: 34.0616, lon: -118.3091, label: 'The Wiltern, Los Angeles CA' },
  'sprint center': { lat: 39.0975, lon: -94.5802, label: 'T-Mobile / Sprint Center, Kansas City MO' },
  'uptown theater': { lat: 39.0596, lon: -94.5906, label: 'Uptown Theater, Kansas City MO' },
  'yucca tap room': { lat: 33.3782, lon: -111.9613, label: 'Yucca Tap Room, Tempe AZ' },
  'sound academy': { lat: 43.6407, lon: -79.3547, label: 'Sound Academy / Rebel, Toronto ON' },
  'schottenstein center': { lat: 40.0076, lon: -83.0250, label: 'Schottenstein Center, Columbus OH' }
};

function parseGpsString(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const s = raw.trim();
  // Format 1: "35.59161, -82.55127"
  let m = s.match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
  if (m) {
    const lat = Number(m[1]), lon = Number(m[2]);
    if (Number.isFinite(lat) && Number.isFinite(lon)) return { lat, lon };
  }
  // Format 2: ISO 6709 QuickTime "+35.5915-082.5512+659.814/"
  m = s.match(/^([+-]\d+(?:\.\d+)?)([+-]\d+(?:\.\d+)?)/);
  if (m) {
    const lat = Number(m[1]), lon = Number(m[2]);
    if (Number.isFinite(lat) && Number.isFinite(lon)) return { lat, lon };
  }
  return null;
}

function haversineMiles(lat1, lon1, lat2, lon2) {
  const R = 3958.7613;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function classifyDistance(miles) {
  if (miles <= 0.5) return 'at_venue';
  if (miles <= 5.0) return 'near_venue';
  if (miles <= 25.0) return 'same_metro';
  return 'far_from_venue';
}

function thumbNameForRelPath(relPath) {
  const hash = crypto.createHash('sha1').update(relPath.toLowerCase()).digest('hex');
  return `${hash.slice(0, 16)}.jpg`;
}

function dayDiffYmd(ymdA, ymdB) {
  const a = Date.parse(`${ymdA}T00:00:00Z`);
  const b = Date.parse(`${ymdB}T00:00:00Z`);
  return Math.round((a - b) / 86400000);
}

function enrichShowMatches(showEntry, passLabel) {
  const venueKey = (showEntry.show.venue || '').trim().toLowerCase();
  const venueCoords = VENUE_COORDS[venueKey] || null;

  // Build photo stem set to detect iPhone Live Photo .MOV companions
  const photoStems = new Set();
  for (const m of showEntry.matches) {
    if (m.mediaType === 'photo') {
      const dir = path.win32.dirname(m.relPath);
      const base = path.win32.basename(m.relPath, path.win32.extname(m.relPath));
      photoStems.add(`${dir}\\${base}`.toLowerCase());
    }
  }

  const enriched = showEntry.matches.map((m) => {
    const dir = path.win32.dirname(m.relPath);
    const base = path.win32.basename(m.relPath, path.win32.extname(m.relPath));
    const stemKey = `${dir}\\${base}`.toLowerCase();
    const isLivePhotoCompanion = m.mediaType === 'video' && photoStems.has(stemKey);

    const coords = parseGpsString(m.gps);
    let distanceMiles = null;
    let gpsStatus = 'no_gps';
    if (coords) {
      if (venueCoords) {
        distanceMiles = Number(haversineMiles(coords.lat, coords.lon, venueCoords.lat, venueCoords.lon).toFixed(2));
        gpsStatus = classifyDistance(distanceMiles);
      } else {
        gpsStatus = 'no_venue_coords';
      }
    }

    const matchedDate = (m.matchedLocalTime || '').slice(0, 10);
    const dayOffset = matchedDate ? dayDiffYmd(matchedDate, showEntry.show.date) : null;
    const thumbFile = thumbNameForRelPath(m.relPath);
    const thumbExists = fs.existsSync(path.join(THUMBS_DIR, thumbFile));

    return {
      ...m,
      pass: passLabel,
      dayOffset,
      isLivePhotoCompanion,
      gpsLat: coords ? Number(coords.lat.toFixed(5)) : null,
      gpsLon: coords ? Number(coords.lon.toFixed(5)) : null,
      distanceMiles,
      gpsStatus,
      thumbFile,
      thumbExists
    };
  });

  return {
    show: {
      ...showEntry.show,
      venueCoords: venueCoords ? { lat: venueCoords.lat, lon: venueCoords.lon, label: venueCoords.label } : null
    },
    pass: passLabel,
    matches: enriched
  };
}

function csvEscape(v) {
  const s = v == null ? '' : String(v);
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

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

function gpsBadgeHtml(m) {
  if (m.gpsStatus === 'at_venue') return `<span class="badge b-venue">At venue (${m.distanceMiles} mi)</span>`;
  if (m.gpsStatus === 'near_venue') return `<span class="badge b-near">Near (${m.distanceMiles} mi)</span>`;
  if (m.gpsStatus === 'same_metro') return `<span class="badge b-metro">Metro (${m.distanceMiles} mi)</span>`;
  if (m.gpsStatus === 'far_from_venue') return `<span class="badge b-far">Far (${m.distanceMiles} mi)</span>`;
  if (m.gpsStatus === 'no_venue_coords') return `<span class="badge b-metro">GPS: ${m.gpsLat}, ${m.gpsLon}</span>`;
  return `<span class="badge b-nogps">No GPS</span>`;
}

function buildHtml(data) {
  const pass1Shows = data.shows.filter((s) => s.pass === 'pass1' && s.matches.length > 0);
  const gapShows = data.shows.filter((s) => s.pass === 'gap_probe' && s.matches.length > 0);
  const stillUnmatched = data.shows.filter((s) => s.matches.length === 0);

  function renderShowSection(entry) {
    const s = entry.show;
    const nonLive = entry.matches.filter((m) => !m.isLivePhotoCompanion);
    const photos = nonLive.filter((m) => m.mediaType === 'photo').length;
    const videos = nonLive.filter((m) => m.mediaType === 'video').length;
    const liveCount = entry.matches.filter((m) => m.isLivePhotoCompanion).length;
    const atVenue = nonLive.filter((m) => m.gpsStatus === 'at_venue').length;
    const nearVenue = nonLive.filter((m) => m.gpsStatus === 'near_venue').length;
    const farCount = nonLive.filter((m) => m.gpsStatus === 'far_from_venue').length;

    const cards = entry.matches.map((m) => {
      const url = toFileUrl(m.fullPath);
      const hasThumb = m.thumbExists;
      const thumbSrc = hasThumb ? `thumbs/${m.thumbFile}` : '';
      const vidTag = m.mediaType === 'video'
        ? `<div class="vid-pill">${m.isLivePhotoCompanion ? 'LIVE MOV' : 'VIDEO'} &middot; ${(m.sizeBytes / (1024 * 1024)).toFixed(1)} MB</div>`
        : '';

      const mediaHtml = hasThumb
        ? `<a href="${escapeHtml(url)}" target="_blank" class="thumb-link"><img src="${escapeHtml(thumbSrc)}" loading="lazy" alt="${escapeHtml(m.fileName)}">${vidTag}</a>`
        : `<a href="${escapeHtml(url)}" target="_blank" class="thumb-link"><div class="thumb-fallback">${m.mediaType === 'video' ? 'VIDEO' : 'IMG'}<br>${escapeHtml(m.ext.toUpperCase())}</div>${vidTag}</a>`;

      const offsetBadge = entry.pass === 'gap_probe' && m.dayOffset !== null
        ? `<span class="badge b-gap">${m.dayOffset === 0 ? 'Same day' : (m.dayOffset > 0 ? `+${m.dayOffset}d` : `${m.dayOffset}d`)}</span>`
        : '';

      return `<div class="card${m.isLivePhotoCompanion ? ' is-live' : ''}" data-pass="${escapeHtml(entry.pass)}" data-gps="${escapeHtml(m.gpsStatus)}" data-type="${escapeHtml(m.mediaType)}" data-live="${m.isLivePhotoCompanion ? '1' : '0'}">
        ${mediaHtml}
        <div class="card-body">
          <div class="fname" title="${escapeHtml(m.relPath)}">${escapeHtml(m.fileName)}</div>
          <div class="meta-row">
            ${gpsBadgeHtml(m)}
            ${offsetBadge}
          </div>
          <div class="meta-row">
            <span class="time">${escapeHtml(m.matchedLocalTime)}</span>
            <span class="src">${escapeHtml(m.timestampSource)}</span>
          </div>
          <div class="submeta">${escapeHtml(m.relPath)}</div>
          ${m.camera ? `<div class="submeta">${escapeHtml(m.camera)}</div>` : ''}
          ${m.gpsLat !== null ? `<div class="submeta"><a class="map-link" href="https://maps.google.com/?q=${m.gpsLat},${m.gpsLon}" target="_blank">Map (${m.gpsLat}, ${m.gpsLon})</a></div>` : ''}
          <button class="copy-btn" type="button" data-path="${escapeHtml(m.fullPath)}" onclick="copyPath(this)">Copy UNC path</button>
        </div>
      </div>`;
    }).join('\n');

    return `<section class="show-block" data-pass="${escapeHtml(entry.pass)}" id="${escapeHtml(s.id)}">
      <div class="show-header">
        <div>
          <h2>
            <span class="show-date">${escapeHtml(s.date)}</span>
            ${escapeHtml(s.headliner)}
            ${entry.pass === 'gap_probe' ? '<span class="badge b-gap">GAP PROBE (&plusmn;1d)</span>' : ''}
          </h2>
          <div class="show-sub">${escapeHtml(s.venue)}${s.cityState ? ` &mdash; ${escapeHtml(s.cityState)}` : ''}${s.openers?.length ? ` | Openers: ${escapeHtml(s.openers.join(', '))}` : ''}</div>
        </div>
        <div class="show-counts">
          <span class="pill">${photos} photos</span>
          ${videos ? `<span class="pill">${videos} videos</span>` : ''}
          ${liveCount ? `<span class="pill muted">${liveCount} live .MOV</span>` : ''}
          ${atVenue ? `<span class="pill b-venue">${atVenue} at venue</span>` : ''}
          ${nearVenue ? `<span class="pill b-near">${nearVenue} near</span>` : ''}
          ${farCount ? `<span class="pill b-far">${farCount} far (&gt;25mi)</span>` : ''}
        </div>
      </div>
      <div class="grid">${cards}</div>
    </section>`;
  }

  const jumpLinks = [...pass1Shows, ...gapShows]
    .sort((a, b) => a.show.date.localeCompare(b.show.date))
    .map((s) => `<a class="jump-pill${s.pass === 'gap_probe' ? ' jump-gap' : ''}" href="#${escapeHtml(s.show.id)}">${escapeHtml(s.show.date)} ${escapeHtml(s.show.headliner)} (${s.matches.filter((m) => !m.isLivePhotoCompanion).length})</a>`)
    .join('\n');

  const noHitRows = stillUnmatched.map((entry) => {
    const s = entry.show;
    return `<tr><td>${escapeHtml(s.date)}</td><td>${escapeHtml(s.headliner)}</td><td>${escapeHtml(s.venue)}</td><td>${escapeHtml(s.cityState)}</td></tr>`;
  }).join('\n');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Concert Media Pass 2 Review — GPS + Gap Probe + Thumbnails</title>
<style>
  :root { color-scheme: dark; --bg: #0f1318; --panel: #171c23; --card: #12161c; --border: #2a323d; --text: #e6edf3; --muted: #8b949e; --accent: #f0883e; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; background: var(--bg); color: var(--text); padding: 20px; line-height: 1.4; }
  header, main { max-width: 1480px; margin: 0 auto; }
  header { padding-bottom: 16px; border-bottom: 1px solid var(--border); margin-bottom: 20px; }
  h1 { margin: 0 0 6px; font-size: 1.55rem; }
  .stats { display: flex; flex-wrap: wrap; gap: 10px; margin: 12px 0; }
  .stat { background: var(--panel); border: 1px solid var(--border); border-radius: 8px; padding: 8px 12px; font-size: 0.88rem; }
  .controls { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; align-items: center; }
  button { background: var(--panel); color: var(--text); border: 1px solid var(--border); border-radius: 6px; padding: 6px 11px; cursor: pointer; font-size: 0.82rem; }
  button.active { background: var(--accent); color: #111; border-color: var(--accent); font-weight: 600; }
  label.chk { display: inline-flex; align-items: center; gap: 6px; font-size: 0.84rem; margin-left: 8px; color: var(--muted); cursor: pointer; }
  .jump-bar { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 14px; }
  .jump-pill { text-decoration: none; color: var(--text); background: var(--panel); border: 1px solid var(--border); border-radius: 999px; padding: 3px 9px; font-size: 0.74rem; }
  .jump-pill:hover { border-color: var(--accent); }
  .jump-gap { border-color: #8957e5; color: #d2a8ff; }
  .section-title { margin: 28px 0 12px; font-size: 1.2rem; color: var(--accent); border-bottom: 1px solid var(--border); padding-bottom: 6px; }
  .show-block { background: var(--panel); border: 1px solid var(--border); border-radius: 10px; padding: 16px; margin-bottom: 20px; }
  .show-header { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; flex-wrap: wrap; margin-bottom: 14px; }
  .show-header h2 { margin: 0; font-size: 1.12rem; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .show-date { color: var(--accent); font-family: ui-monospace, monospace; }
  .show-sub { color: var(--muted); font-size: 0.86rem; margin-top: 2px; }
  .show-counts { display: flex; flex-wrap: wrap; gap: 6px; }
  .pill, .badge { display: inline-block; font-size: 0.73rem; padding: 2px 8px; border-radius: 999px; background: #262e38; border: 1px solid var(--border); }
  .pill.muted { color: var(--muted); }
  .b-venue { background: #13311f; border-color: #2ea043; color: #7ee787; }
  .b-near { background: #142c3b; border-color: #388bfd; color: #79c0ff; }
  .b-metro { background: #36280d; border-color: #d29922; color: #f2cc60; }
  .b-far { background: #3d1418; border-color: #f85149; color: #ffa198; }
  .b-nogps { background: #22272e; border-color: #444c56; color: #adbac7; }
  .b-gap { background: #271a42; border-color: #8957e5; color: #d2a8ff; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(225px, 1fr)); gap: 12px; }
  .card { background: var(--card); border: 1px solid var(--border); border-radius: 8px; overflow: hidden; display: flex; flex-direction: column; }
  .card.hidden { display: none; }
  body.hide-live .card.is-live { display: none; }
  .thumb-link { position: relative; display: block; width: 100%; height: 180px; background: #0a0d11; text-decoration: none; color: var(--text); }
  .thumb-link img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .thumb-fallback { width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; text-align: center; font-weight: 700; color: #79c0ff; }
  .vid-pill { position: absolute; bottom: 6px; right: 6px; background: rgba(0,0,0,0.78); color: #fff; font-size: 0.7rem; font-weight: 600; padding: 2px 6px; border-radius: 4px; border: 1px solid rgba(255,255,255,0.2); }
  .card-body { padding: 9px 10px; font-size: 0.8rem; display: flex; flex-direction: column; gap: 4px; flex: 1; }
  .fname { font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .meta-row { display: flex; justify-content: space-between; align-items: center; gap: 6px; flex-wrap: wrap; }
  .time { font-family: ui-monospace, monospace; font-size: 0.74rem; }
  .src { color: var(--muted); font-size: 0.7rem; }
  .submeta { color: var(--muted); font-size: 0.72rem; word-break: break-all; }
  .map-link { color: #79c0ff; text-decoration: none; }
  .map-link:hover { text-decoration: underline; }
  .copy-btn { margin-top: auto; padding: 4px 8px; font-size: 0.72rem; align-self: flex-start; }
  details { background: var(--panel); border: 1px solid var(--border); border-radius: 10px; padding: 14px; margin-top: 24px; }
  table { width: 100%; border-collapse: collapse; margin-top: 10px; font-size: 0.84rem; }
  th, td { text-align: left; padding: 6px 8px; border-bottom: 1px solid var(--border); }
</style>
</head>
<body class="hide-live">
<header>
  <h1>Concert Media Pass 2 &mdash; GPS Cross-Check, Gap Probe &amp; Thumbnails</h1>
  <div class="show-sub">Generated: ${escapeHtml(data.generatedAt)} | Read-only review of <code>\\THEFATMAN\family\Jon\Photos</code></div>
  <div class="stats">
    <div class="stat"><strong>${data.summary.totalItems.toLocaleString()}</strong> total items (<strong>${data.summary.nonLiveItems.toLocaleString()}</strong> excl. ${data.summary.livePhotoCompanions} Live .MOVs)</div>
    <div class="stat">Pass 1 (6pm&ndash;2am): <strong>${pass1Shows.length} shows</strong> (${data.summary.pass1NonLive} items)</div>
    <div class="stat">Gap Probe (&plusmn;1d): <strong>${gapShows.length} shows</strong> (${data.summary.gapNonLive} items)</div>
    <div class="stat">GPS: <strong style="color:#7ee787">${data.summary.gpsCounts.at_venue}</strong> at venue &middot; <strong style="color:#79c0ff">${data.summary.gpsCounts.near_venue}</strong> near &middot; <strong style="color:#f2cc60">${data.summary.gpsCounts.same_metro}</strong> metro &middot; <strong style="color:#ffa198">${data.summary.gpsCounts.far_from_venue}</strong> far &middot; <strong>${data.summary.gpsCounts.no_gps}</strong> no GPS</div>
    <div class="stat">Local JPEG thumbs: <strong>${data.summary.thumbsGenerated.toLocaleString()}</strong></div>
  </div>
  <div class="controls">
    <span>Filter:</span>
    <button class="active" onclick="setFilter('all', this)">All</button>
    <button onclick="setFilter('at_venue', this)">At Venue (&le;0.5 mi)</button>
    <button onclick="setFilter('near_venue', this)">Near (0.5&ndash;5 mi)</button>
    <button onclick="setFilter('same_metro', this)">Same Metro (5&ndash;25 mi)</button>
    <button onclick="setFilter('far_from_venue', this)">Far (&gt;25 mi)</button>
    <button onclick="setFilter('no_gps', this)">No GPS</button>
    <button onclick="setFilter('photo', this)">Photos Only</button>
    <button onclick="setFilter('video', this)">Videos Only</button>
    <button onclick="setFilter('gap_probe', this)">Gap Probe Only</button>
    <label class="chk"><input type="checkbox" id="toggleLive" checked onchange="document.body.classList.toggle('hide-live', this.checked); updateVisibility();"> Hide iPhone Live Photo .MOV companions (${data.summary.livePhotoCompanions})</label>
  </div>
  <div class="jump-bar">${jumpLinks}</div>
</header>
<main>
  <h2 class="section-title">Pass 1 Matches &mdash; 6:00 PM to 2:00 AM (${pass1Shows.length} Shows)</h2>
  ${pass1Shows.map(renderShowSection).join('\n')}

  <h2 class="section-title">Gap Probe Matches &mdash; Unmatched Shows Within &plusmn;1 Full Day (${gapShows.length} Shows)</h2>
  ${gapShows.length ? gapShows.map(renderShowSection).join('\n') : '<p>No additional matches found in &plusmn;1 day gap probe.</p>'}

  <details>
    <summary><strong>Shows still at 0 matches (${stillUnmatched.length})</strong></summary>
    <table>
      <thead><tr><th>Date</th><th>Headliner</th><th>Venue</th><th>City</th></tr></thead>
      <tbody>${noHitRows}</tbody>
    </table>
  </details>
</main>
<script>
let activeMode = 'all';
function setFilter(mode, btn) {
  activeMode = mode;
  document.querySelectorAll('.controls button').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  updateVisibility();
}
function updateVisibility() {
  const hideLive = document.getElementById('toggleLive').checked;
  document.querySelectorAll('.card').forEach(c => {
    const isLive = c.dataset.live === '1';
    const matchMode =
      activeMode === 'all' ||
      c.dataset.gps === activeMode ||
      c.dataset.type === activeMode ||
      c.dataset.pass === activeMode;
    c.classList.toggle('hidden', !matchMode || (hideLive && isLive));
  });
  document.querySelectorAll('.show-block').forEach(sec => {
    const visible = sec.querySelectorAll('.card:not(.hidden)').length;
    sec.style.display = visible > 0 ? '' : 'none';
  });
}
function copyPath(btn) {
  const p = btn.dataset.path;
  navigator.clipboard?.writeText(p);
  const old = btn.textContent;
  btn.textContent = 'Copied!';
  setTimeout(() => btn.textContent = old, 1200);
}
</script>
</body>
</html>`;
}

async function main() {
  const pass1 = JSON.parse(await fsp.readFile(PASS1_PATH, 'utf8'));
  let gap = null;
  if (fs.existsSync(GAP_PATH)) {
    gap = JSON.parse(await fsp.readFile(GAP_PATH, 'utf8'));
  }

  const gapById = new Map();
  if (gap) {
    for (const s of gap.shows || []) gapById.set(s.show.id, s);
  }

  const mergedShows = [];
  for (const s of pass1.shows || []) {
    if ((s.matches || []).length > 0) {
      mergedShows.push(enrichShowMatches(s, 'pass1'));
    } else if (gapById.has(s.show.id) && (gapById.get(s.show.id).matches || []).length > 0) {
      mergedShows.push(enrichShowMatches(gapById.get(s.show.id), 'gap_probe'));
    } else {
      mergedShows.push(enrichShowMatches(s, 'unmatched'));
    }
  }

  const allItems = mergedShows.flatMap((s) => s.matches);
  const nonLive = allItems.filter((m) => !m.isLivePhotoCompanion);
  const gpsCounts = { at_venue: 0, near_venue: 0, same_metro: 0, far_from_venue: 0, no_venue_coords: 0, no_gps: 0 };
  for (const m of nonLive) gpsCounts[m.gpsStatus] = (gpsCounts[m.gpsStatus] || 0) + 1;

  const summary = {
    totalItems: allItems.length,
    nonLiveItems: nonLive.length,
    livePhotoCompanions: allItems.length - nonLive.length,
    pass1ShowsMatched: mergedShows.filter((s) => s.pass === 'pass1').length,
    pass1NonLive: mergedShows.filter((s) => s.pass === 'pass1').flatMap((s) => s.matches).filter((m) => !m.isLivePhotoCompanion).length,
    gapShowsMatched: mergedShows.filter((s) => s.pass === 'gap_probe').length,
    gapNonLive: mergedShows.filter((s) => s.pass === 'gap_probe').flatMap((s) => s.matches).filter((m) => !m.isLivePhotoCompanion).length,
    stillUnmatchedShows: mergedShows.filter((s) => s.matches.length === 0).length,
    thumbsGenerated: nonLive.filter((m) => m.thumbExists).length,
    gpsCounts
  };

  const outData = {
    generatedAt: new Date().toISOString(),
    summary,
    shows: mergedShows
  };

  const jsonPath = path.join(OUT_DIR, 'pass2_matches.json');
  const csvPath = path.join(OUT_DIR, 'pass2_matches.csv');
  const htmlPath = path.join(OUT_DIR, 'pass2_review.html');

  await fsp.writeFile(jsonPath, JSON.stringify(outData, null, 2), 'utf8');

  const csvCols = [
    'pass', 'showId', 'showDate', 'headliner', 'venue', 'cityState',
    'mediaType', 'isLivePhotoCompanion', 'matchedLocalTime', 'dayOffset',
    'gpsStatus', 'distanceMiles', 'gpsLat', 'gpsLon',
    'confidence', 'timestampSource', 'camera', 'fileName', 'relPath', 'fullPath', 'sizeBytes', 'thumbFile'
  ];
  const csvLines = [csvCols.join(',')];
  for (const s of mergedShows) {
    for (const m of s.matches) {
      csvLines.push(csvCols.map((k) => csvEscape(m[k])).join(','));
    }
  }
  await fsp.writeFile(csvPath, csvLines.join('\r\n'), 'utf8');
  await fsp.writeFile(htmlPath, buildHtml(outData), 'utf8');

  console.log('=== PASS 2 ENRICHMENT SUMMARY ===');
  console.log(JSON.stringify(summary, null, 2));

  console.log('\n--- Pass 1 GPS Breakdown per Show (excl. Live Photo .MOVs) ---');
  for (const s of mergedShows.filter((x) => x.pass === 'pass1')) {
    const items = s.matches.filter((m) => !m.isLivePhotoCompanion);
    const c = { at_venue: 0, near_venue: 0, same_metro: 0, far_from_venue: 0, no_gps: 0 };
    for (const m of items) c[m.gpsStatus] = (c[m.gpsStatus] || 0) + 1;
    const flag = c.far_from_venue > 0 || c.same_metro > 0 ? '  <-- CHECK' : '';
    console.log(`  ${s.show.date} | ${s.show.headliner} @ ${s.show.venue} (${items.length}): venue=${c.at_venue}, near=${c.near_venue}, metro=${c.same_metro}, far=${c.far_from_venue}, noGPS=${c.no_gps}${flag}`);
  }

  console.log('\n--- Gap Probe Hits (±1 Full Day on Unmatched Shows, excl. Live .MOVs) ---');
  for (const s of mergedShows.filter((x) => x.pass === 'gap_probe')) {
    const items = s.matches.filter((m) => !m.isLivePhotoCompanion);
    const c = { at_venue: 0, near_venue: 0, same_metro: 0, far_from_venue: 0, no_venue_coords: 0, no_gps: 0 };
    const offsets = {};
    for (const m of items) {
      c[m.gpsStatus] = (c[m.gpsStatus] || 0) + 1;
      const k = m.dayOffset === 0 ? '0d' : (m.dayOffset > 0 ? `+${m.dayOffset}d` : `${m.dayOffset}d`);
      offsets[k] = (offsets[k] || 0) + 1;
    }
    console.log(`  ${s.show.date} | ${s.show.headliner} @ ${s.show.venue} (${items.length}): offsets=${JSON.stringify(offsets)} | venue=${c.at_venue}, near=${c.near_venue}, metro=${c.same_metro}, far=${c.far_from_venue}, noVenue=${c.no_venue_coords}, noGPS=${c.no_gps}`);
  }
  console.log(`\nWritten:\n  ${jsonPath}\n  ${csvPath}\n  ${htmlPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
