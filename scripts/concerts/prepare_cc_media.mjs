import fs from 'node:fs';
import path from 'node:path';

const CAT_PATH = path.resolve('scripts/concerts/output/wikimedia_cc_catalog.json');
const OUT_CAT = path.resolve('scripts/concerts/output/wikimedia_cc_verified.json');
const WEB_CC_VENUES = path.resolve('scripts/concerts/output/web_media/cc/venues');
const WEB_CC_ARTISTS = path.resolve('scripts/concerts/output/web_media/cc/artists');
fs.mkdirSync(WEB_CC_VENUES, { recursive: true });
fs.mkdirSync(WEB_CC_ARTISTS, { recursive: true });

const UA = 'OchenasConcertArchive/1.0 (https://concerts.ochenas.com; personal non-commercial archive)';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const cat = JSON.parse(fs.readFileSync(CAT_PATH, 'utf8'));

// Drop confirmed false Wikimedia search matches
const DROP_VENUE_PHOTOS = new Set([
  'Compton Terrace',
  'Library Cafe',
  'PNC Music Pavilion',
  'Rabbit Rabbit',
  'Scottsdale Center for the Arts',
  'The Bottleneck',
  'The Roxy',
  'Charlotte Metro CU Amphitheatre'
]);

for (const v of DROP_VENUE_PHOTOS) {
  if (cat.venues[v]) cat.venues[v].photo = null;
}

// Drop White Zombie mismatch (matched The Cranberries "Zombie")
if (cat.artists['White Zombie']) cat.artists['White Zombie'].photo = null;

function stripHtml(html) {
  return String(html || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
}
function isFreeLicense(lic, terms) {
  const s = `${lic || ''} ${terms || ''}`.toLowerCase();
  if (/fair use|non-free|copyrighted|all rights reserved|unknown/.test(s)) return false;
  return /\bcc\b|cc0|cc-by|cc by|public domain|\bpd\b|gfdl|free art/.test(s);
}
async function fetchJson(url) {
  const r = await fetch(url, { headers: { 'User-Agent': UA } });
  return r.ok ? r.json() : null;
}
async function fetchWikiPageImage(title) {
  const j = await fetchJson(`https://en.wikipedia.org/w/api.php?action=query&format=json&redirects=1&titles=${encodeURIComponent(title)}&prop=pageimages|info&inprop=url&piprop=name`);
  const page = Object.values(j?.query?.pages || {})[0];
  if (!page || page.missing !== undefined || !page.pageimage) return null;
  const cleanTitle = `File:${page.pageimage}`;
  if (/\.(svg|ogg|ogv|webm|pdf|tif|tiff|gif)$/i.test(cleanTitle)) return null;
  const cj = await fetchJson(`https://commons.wikimedia.org/w/api.php?action=query&format=json&titles=${encodeURIComponent(cleanTitle)}&prop=imageinfo&iiprop=url|extmetadata|size|mime&iiurlwidth=960`);
  const cpage = Object.values(cj?.query?.pages || {})[0];
  const info = cpage?.imageinfo?.[0];
  if (!info || !/^image\/(jpeg|png|webp)$/i.test(info.mime || '')) return null;
  const meta = info.extmetadata || {};
  const license = stripHtml(meta.LicenseShortName?.value || '');
  const usage = stripHtml(meta.UsageTerms?.value || '');
  if (!isFreeLicense(license, usage)) return null;
  let credit = stripHtml(meta.Artist?.value || meta.Credit?.value || 'Wikimedia Commons contributor');
  if (credit.length > 80) credit = credit.slice(0, 77).trim() + '...';
  return {
    wikiUrl: page.fullurl || '',
    photo: {
      fileTitle: cleanTitle,
      thumbUrl: info.thumburl || info.url,
      fullUrl: info.url,
      descriptionUrl: info.descriptionurl || `https://commons.wikimedia.org/wiki/${encodeURIComponent(cleanTitle)}`,
      width: info.thumbwidth || info.width,
      height: info.thumbheight || info.height,
      license: license || 'CC / Public Domain',
      credit
    }
  };
}

// Fill the 6 missed / corrected artists cleanly via exact Wikipedia pageimage
const ARTIST_FIXES = {
  'Rush (Hold your fire)': 'Rush (band)',
  'Offspring': 'The Offspring',
  'White Zombie': 'Rob Zombie',
  'Easy Star All Stars': 'Easy Star All-Stars',
  'Deltron 3030': 'Del the Funky Homosapien',
  'Morphine': 'Mark Sandman'
};
for (const [k, wikiTitle] of Object.entries(ARTIST_FIXES)) {
  if (!cat.artists[k]) continue;
  const res = await fetchWikiPageImage(wikiTitle);
  await sleep(250);
  if (res?.photo) {
    cat.artists[k].photo = res.photo;
    if (res.wikiUrl && !cat.artists[k].wikiUrl) cat.artists[k].wikiUrl = res.wikiUrl;
    console.log(`  Fixed artist ${k} -> ${res.photo.fileTitle} (${res.photo.license})`);
  }
}

// Fill Carolina Theatre Durham via exact Wikimedia filename search if available
const VENUE_FIXES = {
  'Carolina Theatre': 'Carolina Theatre (Durham, North Carolina)'
};
for (const [k, wikiTitle] of Object.entries(VENUE_FIXES)) {
  if (!cat.venues[k] || cat.venues[k].photo) continue;
  const res = await fetchWikiPageImage(wikiTitle);
  await sleep(250);
  if (res?.photo) {
    cat.venues[k].photo = res.photo;
    console.log(`  Fixed venue ${k} -> ${res.photo.fileTitle}`);
  }
}

// Download all verified CC photos locally so we self-host on R2 (zero Wikimedia hotlinking!)
function slugify(s) {
  return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

async function downloadPhoto(url, destBase) {
  const ext = /\.png(\?|$)/i.test(url) ? '.png' : (/\.webp(\?|$)/i.test(url) ? '.webp' : '.jpg');
  const filePath = destBase + ext;
  if (fs.existsSync(filePath) && fs.statSync(filePath).size > 4000) {
    return { filePath, ext, cached: true };
  }
  await sleep(300);
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) return null;
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 3000) return null;
  fs.writeFileSync(filePath, buf);
  return { filePath, ext, cached: false };
}

console.log('\nDownloading verified CC venue photos...');
let vDl = 0;
for (const [name, v] of Object.entries(cat.venues)) {
  if (!v.photo?.thumbUrl) continue;
  const slug = slugify(name);
  const res = await downloadPhoto(v.photo.thumbUrl, path.join(WEB_CC_VENUES, slug));
  if (res) {
    v.photo.r2Key = `cc/venues/${slug}${res.ext}`;
    vDl++;
  } else {
    console.log(`  WARN download failed for venue ${name}, dropping photo`);
    v.photo = null;
  }
}

console.log('\nDownloading verified CC artist photos...');
let aDl = 0;
for (const [name, a] of Object.entries(cat.artists)) {
  if (!a.photo?.thumbUrl) continue;
  const slug = slugify(name);
  const res = await downloadPhoto(a.photo.thumbUrl, path.join(WEB_CC_ARTISTS, slug));
  if (res) {
    a.photo.r2Key = `cc/artists/${slug}${res.ext}`;
    aDl++;
  } else {
    console.log(`  WARN download failed for artist ${name}, dropping photo`);
    a.photo = null;
  }
}

fs.writeFileSync(OUT_CAT, JSON.stringify(cat, null, 2) + '\n', 'utf8');
console.log(`\nDONE! Downloaded ${vDl} verified CC venue photos + ${aDl} verified CC artist photos.`);
