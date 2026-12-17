import fs from 'node:fs';
import path from 'node:path';

const DATA_PATH = path.resolve('src/_data/concerts.json');
const OUT_PATH = path.resolve('scripts/concerts/output/wikimedia_cc_catalog.json');
fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });

const data = JSON.parse(fs.readFileSync(DATA_PATH, 'utf8'));

const UA = 'OchenasConcertArchive/1.0 (https://concerts.ochenas.com; personal non-commercial archive)';
const sleep = ms => new Promise(r => setTimeout(r, ms));

// Explicit Wikipedia article titles & closed/historic metadata for tricky venue names
const VENUE_WIKI_MAP = {
  '4th and B': { wiki: '4th & B', closed: 'Closed 2013' },
  'Alice Cooperstown': { wiki: "Alice Cooper'stown", closed: 'Closed 2017' },
  'America West Arena': { wiki: 'Footprint Center', aka: 'Now Footprint Center' },
  'Anthem': { wiki: 'The Anthem (music venue)' },
  'Asheville Music Hall': { wiki: null },
  'AZ State Fair': { wiki: 'Arizona Veterans Memorial Coliseum', aka: 'Arizona State Fairgrounds' },
  'Canes': { wiki: "Cane's Bar & Grill", closed: 'Closed 2009' },
  'Carolina Theatre': { wiki: 'Carolina Theatre (Durham, North Carolina)' },
  'Celebrity Theatre': { wiki: 'Celebrity Theatre', note: 'Famous rotating circular stage (opened 1964)' },
  'Centennial Hall': { wiki: 'Savage Arena', aka: 'Now Savage Arena (Univ. of Toledo)' },
  'Charlotte Metro CU Amphitheatre': { wiki: 'Skyla Credit Union Amphitheatre', aka: 'Now Skyla Credit Union Amphitheatre' },
  'Club Rio': { wiki: null, closed: 'Closed late 1990s' },
  'Compton Terrace': { wiki: 'Compton Terrace', closed: 'Closed 2010' },
  'Desert Sky Pavilion': { wiki: 'Talking Stick Resort Amphitheatre', aka: 'Now Talking Stick Resort Amphitheatre' },
  'Downtown Jazz and Blues': { wiki: 'The Social (Orlando)', aka: 'Later Sapphire Supper Club / The Social' },
  'DPAC': { wiki: 'Durham Performing Arts Center' },
  'Empire Polo Grounds': { wiki: 'Empire Polo Club' },
  'Fiesta Bowl Party': { wiki: 'Mill Avenue', aka: 'Mill Avenue Block Party' },
  "Gibson's": { wiki: null, closed: 'Closed 1998' },
  'Hellbender by the Orange Peel': { wiki: null, note: 'Outdoor venue operated by The Orange Peel' },
  'Joe Louis Arena': { wiki: 'Joe Louis Arena', closed: 'Demolished 2020' },
  'Kansas Speedway': { wiki: 'Kansas Speedway' },
  'Library Cafe': { wiki: null, closed: 'Closed 1990s' },
  'Memorial Hall': { wiki: 'Memorial Hall (Kansas City, Kansas)' },
  'Mesa Amphitheatre': { wiki: 'Mesa Amphitheatre' },
  'Missouri Theatre (The Blue Note)': { wiki: 'Missouri Theatre (Columbia, Missouri)' },
  'Orlando Arena': { wiki: 'Amway Arena', closed: 'Demolished 2012' },
  'PNC Music Pavilion': { wiki: 'PNC Music Pavilion' },
  'Pontiac Silverdome': { wiki: 'Pontiac Silverdome', closed: 'Demolished 2018' },
  'Rabbit Rabbit': { wiki: null, closed: 'Closed 2024 (reborn as Asheville Yards)' },
  'Red Hat Amphitheater': { wiki: 'Red Hat Amphitheater' },
  'River Market': { wiki: 'City Market (Kansas City, Missouri)' },
  'San Diego Street Scene': { wiki: 'Street Scene (San Diego music festival)', closed: 'Ran 1984–2009' },
  'Santa Monica Pier': { wiki: 'Santa Monica Pier' },
  'Schottenstein Center': { wiki: 'Value City Arena' },
  'Scottsdale Center for the Arts': { wiki: 'Scottsdale Center for the Performing Arts' },
  'Sound Academy': { wiki: 'Rebel (nightclub)', aka: 'Now REBEL (Polson Pier)' },
  'Sprint Center': { wiki: 'T-Mobile Center', aka: 'Now T-Mobile Center' },
  'Starlight Theater': { wiki: 'Starlight Theatre (Kansas City, Missouri)' },
  'Tabernacle': { wiki: 'Tabernacle (concert hall)' },
  'TCC Exhibit Hall': { wiki: 'Tucson Convention Center' },
  'The Beaumont': { wiki: 'Beaumont Club', closed: 'Closed 2013' },
  'The Bottleneck': { wiki: 'The Bottleneck' },
  'The Electric Ballroom': { wiki: null, closed: 'Closed 1990s' },
  'The Fillmore': { wiki: 'The Fillmore Charlotte' },
  'The Fillmore Charlotte': { wiki: 'The Fillmore Charlotte' },
  'The Orange Peel': { wiki: 'The Orange Peel' },
  'The Roxy': { wiki: null, closed: 'Closed 1995' },
  'The Underground': { wiki: 'AvidXchange Music Factory', aka: 'At AvidXchange Music Factory' },
  'The Visulite Theater': { wiki: 'Visulite Theatre' },
  'The Vogue': { wiki: 'The Vogue (Indianapolis)' },
  'The Voodoo Lounge': { wiki: "Harrah's North Kansas City", aka: "At Harrah's North Kansas City" },
  'Toledo Sports Arena': { wiki: 'Toledo Sports Arena', closed: 'Demolished 2007' },
  'Uptown Theater': { wiki: 'Uptown Theater (Kansas City, Missouri)' },
  'US Cellular Civic Center': { wiki: "Harrah's Cherokee Center – Asheville", aka: "Now Harrah's Cherokee Center" },
  'Wiltern': { wiki: 'Wiltern Theatre' },
  'Yucca Tap Room': { wiki: null }
};

const ARTIST_WIKI_MAP = {
  '311': '311 (band)',
  'Alice in Chains': 'Alice in Chains',
  'Beastie Boys': 'Beastie Boys',
  'Beck': 'Beck',
  'Bo Diddley': 'Bo Diddley',
  'Calexico': 'Calexico (band)',
  'Chris Isaak': 'Chris Isaak',
  'Cypress Hill': 'Cypress Hill',
  'Danny Hoch': 'Danny Hoch',
  'David Byrne': 'David Byrne',
  'Deltron 3030': 'Deltron 3030',
  'DJ Shadow & Cut Chemist': 'DJ Shadow',
  'Dope Lemon': 'Angus Stone',
  'Dread Zeppelin': 'Dread Zeppelin',
  'Easy Star All-Stars': 'Easy Star All-Stars',
  'Eminem': 'Eminem',
  'Faith No More': 'Faith No More',
  'Fear': 'Fear (band)',
  'Fishbone': 'Fishbone',
  'G. Love & Special Sauce': 'G. Love & Special Sauce',
  'Gogol Bordello': 'Gogol Bordello',
  'Grandson': 'Grandson (musician)',
  'Greyboy Allstars': 'The Greyboy Allstars',
  'Half Alive': 'Half Alive (band)',
  'Henry Rollins': 'Henry Rollins',
  'Jack Johnson': 'Jack Johnson (musician)',
  'Khruangbin': 'Khruangbin',
  'Kings of Leon': 'Kings of Leon',
  'Kongo Shock': null,
  'LCD Soundsystem': 'LCD Soundsystem',
  'Marc Maron': 'Marc Maron',
  'Mark Farina': 'Mark Farina',
  'Metallica': 'Metallica',
  'Mike Doughty': 'Mike Doughty',
  'Morphine': 'Morphine (band)',
  'Mr. Bungle': 'Mr. Bungle',
  'Pearl Jam': 'Pearl Jam',
  'Primus': 'Primus (band)',
  'Prof': 'Prof (rapper)',
  'Radiohead': 'Radiohead',
  'Ray Charles': 'Ray Charles',
  'Red Hot Chili Peppers': 'Red Hot Chili Peppers',
  'Reverend Horton Heat': 'The Reverend Horton Heat',
  'Robert Plant': 'Robert Plant',
  'Rush': 'Rush (band)',
  'Saint Motel': 'Saint Motel',
  'Sofi Tukker': 'Sofi Tukker',
  'Soundgarden': 'Soundgarden',
  'Supersuckers': 'Supersuckers',
  'Sylvan Esso': 'Sylvan Esso',
  'Ted Nugent': 'Ted Nugent',
  'The Big F': 'The Big F',
  'The Brian Setzer Orchestra': 'The Brian Setzer Orchestra',
  'The Cure': 'The Cure',
  "The Devil's Marmalade": null,
  'The Hives': 'The Hives',
  'The National': 'The National (band)',
  'The Offspring': 'The Offspring',
  'Thievery Corporation': 'Thievery Corporation',
  'Thumpasaurus': null,
  'Vampire Weekend': 'Vampire Weekend',
  'Van Halen': 'Van Halen',
  'Viagra Boys': 'Viagra Boys',
  'Ween': 'Ween',
  'White Zombie': 'White Zombie (band)',
  'ZZ Top': 'ZZ Top'
};

function stripHtml(html) {
  return String(html || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function isFreeLicense(licenseShort, usageTerms) {
  const s = `${licenseShort || ''} ${usageTerms || ''}`.toLowerCase();
  if (/fair use|non-free|copyrighted|all rights reserved|unknown/.test(s)) return false;
  return /\bcc\b|cc0|cc-by|cc by|public domain|\bpd\b|gfdl|free art/.test(s);
}

async function fetchJson(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) return null;
  return res.json();
}

async function getCommonsImageInfo(fileTitle) {
  if (!fileTitle) return null;
  const cleanTitle = fileTitle.startsWith('File:') ? fileTitle : `File:${fileTitle}`;
  // Skip SVG logos, icons, audio, PDFs
  if (/\.(svg|ogg|ogv|webm|pdf|tif|tiff|gif)$/i.test(cleanTitle)) return null;
  const url = `https://commons.wikimedia.org/w/api.php?action=query&format=json&titles=${encodeURIComponent(cleanTitle)}&prop=imageinfo&iiprop=url|extmetadata|size|mime&iiurlwidth=960`;
  const j = await fetchJson(url);
  const pages = j?.query?.pages;
  if (!pages) return null;
  const page = Object.values(pages)[0];
  if (!page || page.missing !== undefined || !page.imageinfo?.[0]) return null;
  const info = page.imageinfo[0];
  if (!/^image\/(jpeg|png|webp)$/i.test(info.mime || '')) return null;
  if ((info.width || 0) < 400 || (info.height || 0) < 280) return null;
  const meta = info.extmetadata || {};
  const license = stripHtml(meta.LicenseShortName?.value || '');
  const usage = stripHtml(meta.UsageTerms?.value || '');
  if (!isFreeLicense(license, usage)) return null;
  let artist = stripHtml(meta.Artist?.value || meta.Credit?.value || 'Wikimedia Commons contributor');
  if (artist.length > 80) artist = artist.slice(0, 77).trim() + '...';
  return {
    fileTitle: cleanTitle,
    thumbUrl: info.thumburl || info.url,
    fullUrl: info.url,
    descriptionUrl: info.descriptionurl || `https://commons.wikimedia.org/wiki/${encodeURIComponent(cleanTitle)}`,
    width: info.thumbwidth || info.width,
    height: info.thumbheight || info.height,
    license: license || 'CC / Public Domain',
    credit: artist
  };
}

async function searchCommonsPhoto(query) {
  const url = `https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search&gsrnamespace=6&gsrlimit=6&gsrsearch=${encodeURIComponent(query)}&prop=imageinfo&iiprop=url|extmetadata|size|mime&iiurlwidth=960`;
  const j = await fetchJson(url);
  const pages = Object.values(j?.query?.pages || {}).sort((a, b) => (a.index || 99) - (b.index || 99));
  for (const page of pages) {
    const title = page.title || '';
    if (/\.(svg|ogg|ogv|webm|pdf|tif|tiff|gif)$/i.test(title)) continue;
    if (/logo|map|icon|diagram|signature|autograph|poster|ticket|cover|flyer/i.test(title)) continue;
    const info = page.imageinfo?.[0];
    if (!info || !/^image\/(jpeg|png|webp)$/i.test(info.mime || '')) continue;
    if ((info.width || 0) < 480 || (info.height || 0) < 320) continue;
    const meta = info.extmetadata || {};
    const license = stripHtml(meta.LicenseShortName?.value || '');
    const usage = stripHtml(meta.UsageTerms?.value || '');
    if (!isFreeLicense(license, usage)) continue;
    let artist = stripHtml(meta.Artist?.value || meta.Credit?.value || 'Wikimedia Commons contributor');
    if (artist.length > 80) artist = artist.slice(0, 77).trim() + '...';
    return {
      fileTitle: title,
      thumbUrl: info.thumburl || info.url,
      fullUrl: info.url,
      descriptionUrl: info.descriptionurl || `https://commons.wikimedia.org/wiki/${encodeURIComponent(title)}`,
      width: info.thumbwidth || info.width,
      height: info.thumbheight || info.height,
      license: license || 'CC / Public Domain',
      credit: artist
    };
  }
  return null;
}

async function fetchWikiPage(title) {
  if (!title) return null;
  const url = `https://en.wikipedia.org/w/api.php?action=query&format=json&redirects=1&titles=${encodeURIComponent(title)}&prop=coordinates|extracts|pageimages|info&exintro=1&explaintext=1&exsentences=2&inprop=url&piprop=name`;
  const j = await fetchJson(url);
  const pages = j?.query?.pages;
  if (!pages) return null;
  const page = Object.values(pages)[0];
  if (!page || page.missing !== undefined) return null;
  return {
    title: page.title,
    url: page.fullurl || `https://en.wikipedia.org/wiki/${encodeURIComponent(page.title.replace(/ /g, '_'))}`,
    extract: (page.extract || '').replace(/\s+/g, ' ').trim(),
    lat: page.coordinates?.[0]?.lat ?? null,
    lon: page.coordinates?.[0]?.lon ?? null,
    pageimage: page.pageimage || null
  };
}

async function geocodeNominatim(query) {
  await sleep(1100); // Respect Nominatim 1 req/sec policy
  const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(query)}`;
  const j = await fetchJson(url);
  if (Array.isArray(j) && j[0]) {
    return { lat: Number(j[0].lat), lon: Number(j[0].lon) };
  }
  return null;
}

const venueCityMap = new Map();
for (const s of data.shows) {
  if (s.venue && !venueCityMap.has(s.venue)) venueCityMap.set(s.venue, s.cityState || '');
}

const catalog = { generatedAt: new Date().toISOString(), venues: {}, artists: {} };

console.log(`Fetching Wikimedia CC data for ${venueCityMap.size} venues...`);
const cityCoordCache = new Map();

for (const [venue, cityState] of [...venueCityMap.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
  const cfg = VENUE_WIKI_MAP[venue] || {};
  let wiki = null;
  if (cfg.wiki) {
    wiki = await fetchWikiPage(cfg.wiki);
    await sleep(120);
  }

  let photo = null;
  if (wiki?.pageimage) {
    photo = await getCommonsImageInfo(wiki.pageimage);
    await sleep(120);
  }
  if (!photo && !/^(Some Bar|Some Club|Bowling Alley)$/i.test(venue)) {
    const q = cfg.wiki ? cfg.wiki : `${venue} ${cityState.split(',')[0] || ''}`.trim();
    photo = await searchCommonsPhoto(q);
    await sleep(140);
  }

  let lat = wiki?.lat ?? null;
  let lon = wiki?.lon ?? null;
  let coordPrecision = lat != null ? 'venue' : null;

  if (lat == null && !/^(Some Bar|Some Club|Bowling Alley)$/i.test(venue)) {
    const geo = await geocodeNominatim(`${venue}, ${cityState}`);
    if (geo) {
      lat = geo.lat;
      lon = geo.lon;
      coordPrecision = 'venue';
    }
  }
  if (lat == null && cityState) {
    if (!cityCoordCache.has(cityState)) {
      cityCoordCache.set(cityState, await geocodeNominatim(cityState));
    }
    const cgeo = cityCoordCache.get(cityState);
    if (cgeo) {
      lat = cgeo.lat;
      lon = cgeo.lon;
      coordPrecision = 'city';
    }
  }

  catalog.venues[venue] = {
    venue,
    cityState,
    lat,
    lon,
    coordPrecision,
    closed: cfg.closed || '',
    aka: cfg.aka || '',
    summary: cfg.note || wiki?.extract || '',
    wikiUrl: wiki?.url || '',
    photo
  };
  console.log(`  [V] ${venue} (${cityState}): coords=${lat != null ? coordPrecision : 'NONE'} photo=${photo ? photo.license : 'none'}`);
}

const headliners = [...new Set(data.shows.map(s => s.headliner).filter(Boolean))].sort((a, b) => a.localeCompare(b));
console.log(`\nFetching Wikimedia CC photos for ${headliners.length} unique headliners...`);

for (const artist of headliners) {
  const wikiTitle = ARTIST_WIKI_MAP[artist] !== undefined ? ARTIST_WIKI_MAP[artist] : artist;
  let wiki = null;
  let photo = null;
  if (wikiTitle) {
    wiki = await fetchWikiPage(wikiTitle);
    await sleep(110);
    if (wiki?.pageimage) {
      photo = await getCommonsImageInfo(wiki.pageimage);
      await sleep(110);
    }
    if (!photo) {
      photo = await searchCommonsPhoto(`${artist} live concert`);
      await sleep(130);
    }
  }
  catalog.artists[artist] = {
    artist,
    wikiUrl: wiki?.url || '',
    photo
  };
  console.log(`  [A] ${artist}: photo=${photo ? photo.license : 'none'}`);
}

fs.writeFileSync(OUT_PATH, JSON.stringify(catalog, null, 2) + '\n', 'utf8');

const vWithPhoto = Object.values(catalog.venues).filter(v => v.photo).length;
const vWithCoords = Object.values(catalog.venues).filter(v => v.lat != null).length;
const aWithPhoto = Object.values(catalog.artists).filter(a => a.photo).length;
console.log(`\nDONE! Venues: ${vWithCoords}/${venueCityMap.size} geolocated, ${vWithPhoto}/${venueCityMap.size} CC photos. Artists: ${aWithPhoto}/${headliners.length} CC photos.`);
