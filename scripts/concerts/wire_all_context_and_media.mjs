import fs from 'node:fs';
import path from 'node:path';

const DATA_PATH = path.resolve('src/_data/concerts.json');
const ctx1 = JSON.parse(fs.readFileSync(path.resolve('scripts/concerts/output/archival_context_1.json'), 'utf8'));
const ctx2 = JSON.parse(fs.readFileSync(path.resolve('scripts/concerts/output/archival_context_2.json'), 'utf8'));
const cc = JSON.parse(fs.readFileSync(path.resolve('scripts/concerts/output/wikimedia_cc_verified.json'), 'utf8'));
const newMedia = JSON.parse(fs.readFileSync(path.resolve('scripts/concerts/output/new_shows_stage/web_manifest_new_shows.json'), 'utf8'));

const data = JSON.parse(fs.readFileSync(DATA_PATH, 'utf8'));
const mergedCtx = { ...ctx1, ...ctx2 };

for (const s of data.shows) {
  // Normalize duplicate "The Fillmore" -> "The Fillmore Charlotte"
  if (s.venue === 'The Fillmore' && s.cityState === 'Charlotte, NC') {
    s.venue = 'The Fillmore Charlotte';
  }

  // Lock Lollapalooza 2 (show-008) video to winning Option A ("Spotlight Cameo")
  if (s.id === 'show-008' && s.media?.videos) {
    s.media.videos = [
      {
        key: 'concerts/show-008/01-lollapalooza-92-pearl-jam-spotlight.mp4',
        posterKey: 'concerts/show-008/posters/01-lollapalooza-92-pearl-jam-spotlight.jpg',
        durationSec: 20.0,
        w: 960,
        h: 720,
        caption: "Pearl Jam @ Lollapalooza '92 — Jon in the bandana behind Eddie Vedder (10:06)"
      }
    ];
  }

  // Wire newly curated Soundgarden (show-058) and Grandson (show-070) media
  if (newMedia[s.id]) {
    s.media = newMedia[s.id];
  }

  // Bonus verified openers discovered on show-043 Calexico Canes 2004
  if (s.id === 'show-043' && (!s.openers || s.openers.length === 0)) {
    s.openers = ['Earlimart', 'The Sleepy Jackson'];
    s.openersRaw = s.openers.join(', ');
  }

  // Merge archival context (albumEra, trivia, youtubeVideos, archiveUrl, pressLinks)
  const c = mergedCtx[s.id];
  if (c) {
    if (c.albumEra) s.albumEra = c.albumEra;
    if (c.trivia) s.trivia = c.trivia;
    if (Array.isArray(c.youtubeVideos) && c.youtubeVideos.length) s.youtubeVideos = c.youtubeVideos;
    if (c.archiveUrl && !s.archiveUrl) s.archiveUrl = c.archiveUrl;
    if (Array.isArray(c.pressLinks) && c.pressLinks.length) s.pressLinks = c.pressLinks;
  }
}

// Build clean, compact venueMeta & artistMeta (only verified fields + R2 keys)
const venueMeta = {};
for (const [venueName, v] of Object.entries(cc.venues)) {
  const keyName = venueName === 'The Fillmore' ? 'The Fillmore Charlotte' : venueName;
  if (venueMeta[keyName] && !v.photo) continue;
  venueMeta[keyName] = {
    cityState: v.cityState,
    lat: v.lat,
    lon: v.lon,
    coordPrecision: v.coordPrecision,
    closed: v.closed || '',
    aka: v.aka || '',
    summary: v.summary || '',
    wikiUrl: v.wikiUrl || '',
    photo: v.photo?.r2Key ? {
      key: v.photo.r2Key,
      credit: v.photo.credit,
      license: v.photo.license,
      sourceUrl: v.photo.descriptionUrl
    } : null
  };
}

const artistMeta = {};
for (const [artistName, a] of Object.entries(cc.artists)) {
  artistMeta[artistName] = {
    wikiUrl: a.wikiUrl || '',
    photo: a.photo?.r2Key ? {
      key: a.photo.r2Key,
      credit: a.photo.credit,
      license: a.photo.license,
      sourceUrl: a.photo.descriptionUrl
    } : null
  };
}

data.venueMeta = venueMeta;
data.artistMeta = artistMeta;

// Recompute counts & facets
const shows = data.shows;
const years = [...new Set(shows.map(s => s.year).filter(Boolean))].sort();
const headliners = [...new Set(shows.map(s => s.headliner).filter(Boolean))].sort((a, b) => a.localeCompare(b));
const venues = [...new Set(shows.map(s => s.venue).filter(Boolean))].sort((a, b) => a.localeCompare(b));
const cities = [...new Set(shows.map(s => s.cityState).filter(Boolean))].sort((a, b) => a.localeCompare(b));
const festivals = [...new Set(shows.map(s => s.festival).filter(Boolean))].sort((a, b) => a.localeCompare(b));

let totalPhotos = 0;
let totalVideos = 0;
let showsWithMedia = 0;
for (const s of shows) {
  const p = s.media?.photos?.length || 0;
  const v = s.media?.videos?.length || 0;
  totalPhotos += p;
  totalVideos += v;
  if (p > 0 || v > 0) showsWithMedia++;
}

const totalLoggedSongs = shows.reduce((acc, s) => {
  const h = s.setlist?.length || 0;
  const o = (s.openerSetlists || []).reduce((oa, op) => oa + (op.songs?.length || 0), 0);
  return acc + h + o;
}, 0);

data.counts = {
  totalShows: shows.length,
  yearsCount: years.length,
  firstYear: years[0] || '',
  lastYear: years[years.length - 1] || '',
  uniqueHeadliners: headliners.length,
  uniqueVenues: venues.length,
  uniqueCities: cities.length,
  festivalShows: shows.filter(s => Boolean(s.festival)).length,
  withSetlistfm: shows.filter(s => Boolean(s.setlistfmUrl)).length,
  withArchiveOrg: shows.filter(s => Boolean(s.archiveUrl)).length,
  withSongCounts: shows.filter(s => (s.setlist?.length || 0) > 0).length,
  totalLoggedSongs,
  showsWithSetlists: shows.filter(s => (s.setlist?.length || 0) > 0).length,
  showsWithOpenerSetlists: shows.filter(s => Array.isArray(s.openerSetlists) && s.openerSetlists.some(o => (o.songs?.length || 0) > 0)).length,
  showsWithNotes: shows.filter(s => Boolean(s.notes || s.memory)).length,
  unverifiedTbdShows: Array.isArray(data.unverifiedShows) ? data.unverifiedShows.length : 0,
  showsWithMedia,
  totalPhotos,
  totalVideos
};

data.facets = { years, headliners, venues, cities, festivals };

fs.writeFileSync(DATA_PATH, JSON.stringify(data, null, 2) + '\n', 'utf8');
console.log('Wired ALL context, CC metadata, and new media!');
console.log(JSON.stringify(data.counts, null, 2));
console.log('Stats:', {
  showsWithAlbumEra: shows.filter(s => s.albumEra).length,
  showsWithTrivia: shows.filter(s => s.trivia).length,
  showsWithPressLinks: shows.filter(s => s.pressLinks?.length).length,
  venuesWithCCPhoto: Object.values(venueMeta).filter(v => v.photo).length,
  artistsWithCCPhoto: Object.values(artistMeta).filter(a => a.photo).length
});
