#!/usr/bin/env node
/**
 * Pass 1 Concert Photo & Video Date-Matching Scanner (Read-Only)
 *
 * Scans a local or SMB photo/video archive against exact-date shows in
 * src/_data/concerts.json within a configurable concert time window
 * (default: 18:00 on show date through 02:00 the next morning).
 *
 * Timestamp priority:
 *   1. Embedded EXIF / QuickTime / MP4 / AVI / PNG / XMP creation metadata
 *      (read via targeted range reads — skips video `mdat` payloads over SMB)
 *   2. Date+time encoded in the filename (e.g., 20221015_213111.mp4, PXL_...)
 *   3. Filesystem timestamp (earlier of mtime / birthtime) ONLY as a flagged fallback
 *
 * Never modifies, moves, or writes anything inside the media root.
 */

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..');

const PHOTO_EXTS = new Set([
  '.jpg', '.jpeg', '.heic', '.heif', '.png', '.tif', '.tiff',
  '.dng', '.cr2', '.nef', '.arw', '.webp', '.gif'
]);

const VIDEO_EXTS = new Set([
  '.mp4', '.mov', '.m4v', '.3gp', '.avi', '.mts', '.m2ts',
  '.mkv', '.webm', '.wmv', '.mpg', '.mpeg'
]);

const SKIP_DIRS = new Set([
  'encoded-video',
  'library',
  '@eadir',
  '#recycle',
  '$recycle.bin',
  'system volume information',
  'thumbs',
  '.thumbnails',
  '.dtrash',
  'stock',
  'work_and_whiteboards',
  '_design stuff',
  'cassette labels',
  'internet',
  'risky'
]);

const STATE_TIMEZONES = {
  AZ: 'America/Phoenix',
  CA: 'America/Los_Angeles',
  OR: 'America/Los_Angeles',
  WA: 'America/Los_Angeles',
  NV: 'America/Los_Angeles',
  CO: 'America/Denver',
  UT: 'America/Denver',
  NM: 'America/Denver',
  KS: 'America/Chicago',
  MO: 'America/Chicago',
  IL: 'America/Chicago',
  WI: 'America/Chicago',
  TX: 'America/Chicago',
  MN: 'America/Chicago',
  DC: 'America/New_York',
  FL: 'America/New_York',
  GA: 'America/New_York',
  IN: 'America/New_York',
  MI: 'America/New_York',
  NC: 'America/New_York',
  OH: 'America/New_York',
  ON: 'America/Toronto',
  NY: 'America/New_York',
  PA: 'America/New_York',
  VA: 'America/New_York',
  MD: 'America/New_York',
  SC: 'America/New_York',
  TN: 'America/New_York'
};

function parseArgs(argv) {
  const args = {
    root: '\\\\THEFATMAN\\family\\Jon\\Photos',
    concerts: path.join(REPO_ROOT, 'src', '_data', 'concerts.json'),
    out: path.join(REPO_ROOT, 'scripts', 'concerts', 'output'),
    startHour: 18,
    endHour: 2,
    dayBuffer: null,
    onlyUnmatchedFrom: null,
    yearFilter: null,
    prefix: 'pass1',
    concurrency: 16,
    scanAllFolders: false,
    includeFallback: true
  };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--root' && argv[i + 1]) args.root = argv[++i];
    else if (a === '--concerts' && argv[i + 1]) args.concerts = argv[++i];
    else if (a === '--out' && argv[i + 1]) args.out = argv[++i];
    else if (a === '--start-hour' && argv[i + 1]) args.startHour = Number(argv[++i]);
    else if (a === '--end-hour' && argv[i + 1]) args.endHour = Number(argv[++i]);
    else if (a === '--day-buffer' && argv[i + 1]) args.dayBuffer = Number(argv[++i]);
    else if (a === '--only-unmatched-from' && argv[i + 1]) args.onlyUnmatchedFrom = argv[++i];
    else if (a === '--year' && argv[i + 1]) args.yearFilter = argv[++i];
    else if (a === '--prefix' && argv[i + 1]) args.prefix = argv[++i];
    else if (a === '--concurrency' && argv[i + 1]) args.concurrency = Math.max(1, Number(argv[++i]));
    else if (a === '--scan-all-folders') args.scanAllFolders = true;
    else if (a === '--no-fallback') args.includeFallback = false;
  }
  return args;
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function addDaysYmd(ymd, deltaDays) {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

/**
 * Convert a local wall-clock time (Y,M,D,h,m,s) in a given IANA timezone
 * to exact UTC milliseconds (DST-aware).
 */
const dtfCache = new Map();
function getDtf(tz) {
  let dtf = dtfCache.get(tz);
  if (!dtf) {
    dtf = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hour12: false,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });
    dtfCache.set(tz, dtf);
  }
  return dtf;
}

function formatUtcInTz(utcMs, tz) {
  const parts = getDtf(tz).formatToParts(new Date(utcMs));
  const map = {};
  for (const p of parts) map[p.type] = p.value;
  let hh = Number(map.hour);
  if (hh === 24) hh = 0;
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour: hh,
    minute: Number(map.minute),
    second: Number(map.second),
    ymd: `${map.year}-${map.month}-${map.day}`,
    isoLocal: `${map.year}-${map.month}-${map.day} ${pad2(hh)}:${map.minute}:${map.second}`
  };
}

function zonedWallToUtcMs(y, m, d, hh, mm, ss, tz) {
  let guess = Date.UTC(y, m - 1, d, hh, mm, ss);
  for (let i = 0; i < 3; i++) {
    const obs = formatUtcInTz(guess, tz);
    const obsAsUtc = Date.UTC(obs.year, obs.month - 1, obs.day, obs.hour, obs.minute, obs.second);
    const targetAsUtc = Date.UTC(y, m - 1, d, hh, mm, ss);
    const diff = targetAsUtc - obsAsUtc;
    if (diff === 0) break;
    guess += diff;
  }
  return guess;
}

function wallToComparableNum(y, m, d, hh, mm, ss) {
  return ((((y * 100 + m) * 100 + d) * 100 + hh) * 100 + mm) * 100 + ss;
}

function ymdHmsToWallNum(ymd, hh, mm, ss) {
  const [y, m, d] = ymd.split('-').map(Number);
  return wallToComparableNum(y, m, d, hh, mm, ss);
}

function buildShowWindows(concertsJson, startHour, endHour, options = {}) {
  const { dayBuffer = null, allowedShowIds = null, yearFilter = null } = options;
  let exactShows = (concertsJson.shows || []).filter((s) => /^\d{4}-\d{2}-\d{2}$/.test(s.date));
  const skippedShows = (concertsJson.shows || []).filter((s) => !/^\d{4}-\d{2}-\d{2}$/.test(s.date));
  if (allowedShowIds) {
    exactShows = exactShows.filter((s) => allowedShowIds.has(s.id));
  }
  if (yearFilter) {
    exactShows = exactShows.filter((s) => s.year === yearFilter);
  }

  const windows = exactShows.map((show) => {
    const tz = STATE_TIMEZONES[show.state] || 'America/New_York';
    let startDate, endDate, sh, eh, em, es;
    if (dayBuffer !== null && Number.isFinite(dayBuffer)) {
      startDate = addDaysYmd(show.date, -dayBuffer);
      endDate = addDaysYmd(show.date, dayBuffer);
      sh = 0; eh = 23; em = 59; es = 59;
    } else {
      const nextDate = addDaysYmd(show.date, 1);
      const endIsNextDay = endHour <= startHour;
      startDate = show.date;
      endDate = endIsNextDay ? nextDate : show.date;
      sh = startHour; eh = endHour; em = 0; es = 0;
    }

    const [sy, sm, sd] = startDate.split('-').map(Number);
    const [ey, emon, ed] = endDate.split('-').map(Number);

    const wallStart = wallToComparableNum(sy, sm, sd, sh, 0, 0);
    const wallEnd = wallToComparableNum(ey, emon, ed, eh, em, es);
    const utcStartMs = zonedWallToUtcMs(sy, sm, sd, sh, 0, 0, tz);
    const utcEndMs = zonedWallToUtcMs(ey, emon, ed, eh, em, es, tz);

    return {
      show,
      tz,
      startDate,
      endDate,
      wallStart,
      wallEnd,
      utcStartMs,
      utcEndMs
    };
  });

  // Index by candidate YYYY-MM-DD (all dates in [startDate..endDate]) for O(1) wall-clock matching
  const byWallDate = new Map();
  const validYears = new Set();
  const validYearMonths = new Set();
  const nearbyDates = new Set(); // ±2 days beyond window for safe filename pre-checks

  for (const w of windows) {
    const spanDays = dayBuffer !== null && Number.isFinite(dayBuffer) ? dayBuffer : 1;
    const dates = [];
    for (let d = -spanDays; d <= spanDays; d++) {
      const ymd = addDaysYmd(w.show.date, d);
      if (ymd >= w.startDate && ymd <= w.endDate) dates.push(ymd);
    }
    for (const d of dates) {
      if (!byWallDate.has(d)) byWallDate.set(d, []);
      if (!byWallDate.get(d).includes(w)) byWallDate.get(d).push(w);
      validYears.add(d.slice(0, 4));
      validYearMonths.add(d.slice(0, 7));
    }
    for (let delta = -(spanDays + 2); delta <= (spanDays + 2); delta++) {
      nearbyDates.add(addDaysYmd(w.show.date, delta));
    }
  }

  return { windows, skippedShows, byWallDate, validYears, validYearMonths, nearbyDates };
}

/* ============================================================================
 * Metadata Parsers (Pure Node.js, Targeted Range Reads)
 * ========================================================================== */

function parseExifDateStr(str) {
  if (!str) return null;
  const cleaned = str.replace(/\0/g, '').trim();
  const m = cleaned.match(/^(\d{4})[:\-](\d{2})[:\-](\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const hour = Number(m[4]);
  const minute = Number(m[5]);
  const second = Number(m[6]);
  if (year < 1975 || year > 2035 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  if (hour > 23 || minute > 59 || second > 59) return null;
  return {
    kind: 'wall',
    year, month, day, hour, minute, second,
    ymd: `${m[1]}-${m[2]}-${m[3]}`,
    isoLocal: `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}:${m[6]}`,
    wallNum: wallToComparableNum(year, month, day, hour, minute, second)
  };
}

function parseIsoDateStr(str) {
  if (!str) return null;
  const cleaned = str.replace(/\0/g, '').trim();
  // Example: 2023-05-27T21:14:02-0400 or 2023-05-27T21:14:02.123-04:00 or 2023-05-27T01:14:02Z
  const m = cleaned.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(Z|[+-]\d{2}:?\d{2})?/i);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const hour = Number(m[4]);
  const minute = Number(m[5]);
  const second = Number(m[6]);
  const tzPart = m[7] || '';
  if (year < 1975 || year > 2035 || month < 1 || month > 12 || day < 1 || day > 31) return null;

  if (tzPart.toUpperCase() === 'Z') {
    const utcMs = Date.UTC(year, month - 1, day, hour, minute, second);
    return { kind: 'utc', utcMs, raw: cleaned };
  }
  // If an explicit non-UTC offset like -0400 is present, the wall-clock portion IS local time!
  // Also preserve exact UTC ms if offset is present.
  let utcMs = null;
  if (tzPart) {
    const normTz = tzPart.length === 5 ? `${tzPart.slice(0, 3)}:${tzPart.slice(3)}` : tzPart;
    const parsed = Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}${normTz}`);
    if (!Number.isNaN(parsed)) utcMs = parsed;
  }
  return {
    kind: 'wall',
    year, month, day, hour, minute, second,
    ymd: `${m[1]}-${m[2]}-${m[3]}`,
    isoLocal: `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}:${m[6]}`,
    wallNum: wallToComparableNum(year, month, day, hour, minute, second),
    utcMs,
    raw: cleaned
  };
}

function parseTiffExif(buf, tiffStart) {
  if (tiffStart + 8 > buf.length) return null;
  const byteOrder = buf.toString('ascii', tiffStart, tiffStart + 2);
  const le = byteOrder === 'II';
  if (!le && byteOrder !== 'MM') return null;

  const u16 = (off) => (off + 2 <= buf.length ? (le ? buf.readUInt16LE(off) : buf.readUInt16BE(off)) : 0);
  const u32 = (off) => (off + 4 <= buf.length ? (le ? buf.readUInt32LE(off) : buf.readUInt32BE(off)) : 0);

  if (u16(tiffStart + 2) !== 42) return null;
  const ifd0Rel = u32(tiffStart + 4);

  const result = {
    dateTimeOriginal: null,
    createDate: null,
    modifyDate: null,
    offsetTimeOriginal: null,
    make: null,
    model: null,
    gps: null
  };

  function readAscii(valueOffset, count) {
    if (count <= 0 || count > 256) return null;
    const absOff = count <= 4 ? valueOffset : tiffStart + u32(valueOffset);
    if (absOff < 0 || absOff + count > buf.length) return null;
    return buf.toString('ascii', absOff, absOff + count).replace(/\0+$/, '').trim();
  }

  function readRationals(valueOffset, count) {
    const absOff = tiffStart + u32(valueOffset);
    if (absOff < 0 || absOff + count * 8 > buf.length) return null;
    const out = [];
    for (let i = 0; i < count; i++) {
      const num = u32(absOff + i * 8);
      const den = u32(absOff + i * 8 + 4);
      out.push(den ? num / den : 0);
    }
    return out;
  }

  function parseIfd(ifdRel, mode) {
    const ifdAbs = tiffStart + ifdRel;
    if (ifdRel <= 0 || ifdAbs + 2 > buf.length) return {};
    const count = u16(ifdAbs);
    if (count > 500) return {};
    const pointers = {};
    const gpsParts = {};

    for (let i = 0; i < count; i++) {
      const entry = ifdAbs + 2 + i * 12;
      if (entry + 12 > buf.length) break;
      const tag = u16(entry);
      const type = u16(entry + 2);
      const num = u32(entry + 4);
      const valField = entry + 8;

      if (mode === 'ifd0') {
        if (tag === 0x0132 && type === 2) result.modifyDate = readAscii(valField, num);
        else if (tag === 0x010f && type === 2) result.make = readAscii(valField, num);
        else if (tag === 0x0110 && type === 2) result.model = readAscii(valField, num);
        else if (tag === 0x8769) pointers.exif = u32(valField);
        else if (tag === 0x8825) pointers.gps = u32(valField);
      } else if (mode === 'exif') {
        if (tag === 0x9003 && type === 2) result.dateTimeOriginal = readAscii(valField, num);
        else if (tag === 0x9004 && type === 2) result.createDate = readAscii(valField, num);
        else if (tag === 0x9011 && type === 2) result.offsetTimeOriginal = readAscii(valField, num);
      } else if (mode === 'gps') {
        if (tag === 0x0001 && type === 2) gpsParts.latRef = readAscii(valField, num);
        else if (tag === 0x0002 && type === 5 && num === 3) gpsParts.lat = readRationals(valField, 3);
        else if (tag === 0x0003 && type === 2) gpsParts.lonRef = readAscii(valField, num);
        else if (tag === 0x0004 && type === 5 && num === 3) gpsParts.lon = readRationals(valField, 3);
      }
    }

    if (mode === 'gps' && gpsParts.lat && gpsParts.lon) {
      let lat = gpsParts.lat[0] + gpsParts.lat[1] / 60 + gpsParts.lat[2] / 3600;
      let lon = gpsParts.lon[0] + gpsParts.lon[1] / 60 + gpsParts.lon[2] / 3600;
      if (gpsParts.latRef === 'S') lat = -lat;
      if (gpsParts.lonRef === 'W') lon = -lon;
      if (Number.isFinite(lat) && Number.isFinite(lon) && (lat !== 0 || lon !== 0)) {
        result.gps = `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
      }
    }
    return pointers;
  }

  const ptrs = parseIfd(ifd0Rel, 'ifd0');
  if (ptrs.exif) parseIfd(ptrs.exif, 'exif');
  if (ptrs.gps) parseIfd(ptrs.gps, 'gps');

  return result;
}

function extractXmpTimestamp(buf) {
  const txt = buf.toString('latin1');
  const patterns = [
    /exif:DateTimeOriginal="([^"]+)"/i,
    /<exif:DateTimeOriginal>([^<]+)<\/exif:DateTimeOriginal>/i,
    /xmp:CreateDate="([^"]+)"/i,
    /<xmp:CreateDate>([^<]+)<\/xmp:CreateDate>/i,
    /photoshop:DateCreated="([^"]+)"/i,
    /<photoshop:DateCreated>([^<]+)<\/photoshop:DateCreated>/i
  ];
  for (const re of patterns) {
    const m = txt.match(re);
    if (m) {
      const parsed = parseIsoDateStr(m[1]) || parseExifDateStr(m[1]);
      if (parsed) return { parsed, source: 'xmp_metadata' };
    }
  }
  return null;
}

function exifObjToResult(exif) {
  if (!exif) return null;
  const camera = [exif.make, exif.model]
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim() || null;

  const candidates = [
    ['exif_datetime_original', exif.dateTimeOriginal],
    ['exif_create_date', exif.createDate],
    ['exif_modify_date', exif.modifyDate]
  ];
  for (const [source, raw] of candidates) {
    const parsed = parseExifDateStr(raw);
    if (parsed) {
      return { parsed, source, camera, gps: exif.gps };
    }
  }
  return { parsed: null, source: null, camera, gps: exif.gps };
}

async function readRange(fh, offset, length) {
  const buf = Buffer.allocUnsafe(length);
  const { bytesRead } = await fh.read(buf, 0, length, offset);
  return bytesRead === length ? buf : buf.subarray(0, bytesRead);
}

async function extractJpegMetadata(fh, fileSize) {
  const maxRead = Math.min(fileSize, 131072);
  let buf = await readRange(fh, 0, maxRead);
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;

  let pos = 2;
  let xmpResult = null;

  while (pos + 4 <= buf.length) {
    if (buf[pos] !== 0xff) break;
    while (pos < buf.length && buf[pos] === 0xff) pos++;
    if (pos >= buf.length) break;
    const marker = buf[pos++];
    if (marker === 0xda || marker === 0xd9) break; // SOS / EOI
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (pos + 2 > buf.length) break;

    const segLen = buf.readUInt16BE(pos);
    if (segLen < 2) break;
    const segEnd = pos + segLen;

    // If APP1 extends past current buffer (e.g. big ICC profile before EXIF), expand up to 512KB
    if (segEnd > buf.length && fileSize > buf.length && buf.length < 524288) {
      const nextRead = Math.min(fileSize, 524288);
      buf = await readRange(fh, 0, nextRead);
    }

    if (marker === 0xe1 && pos + 8 <= buf.length) {
      const payloadStart = pos + 2;
      if (buf.toString('ascii', payloadStart, payloadStart + 6) === 'Exif\0\0') {
        const exif = parseTiffExif(buf, payloadStart + 6);
        const res = exifObjToResult(exif);
        if (res && res.parsed) return res;
      } else if (
        !xmpResult &&
        segEnd <= buf.length &&
        buf.toString('ascii', payloadStart, Math.min(buf.length, payloadStart + 29)).startsWith('http://ns.adobe.com/xap/1.0/')
      ) {
        xmpResult = extractXmpTimestamp(buf.subarray(payloadStart, segEnd));
      }
    }
    pos = segEnd;
  }

  return xmpResult;
}

async function extractTiffMetadata(fh, fileSize) {
  const buf = await readRange(fh, 0, Math.min(fileSize, 262144));
  const exif = parseTiffExif(buf, 0);
  const res = exifObjToResult(exif);
  if (res && res.parsed) return res;
  return extractXmpTimestamp(buf);
}

async function extractPngMetadata(fh, fileSize) {
  const buf = await readRange(fh, 0, Math.min(fileSize, 262144));
  if (buf.length < 8 || buf.readUInt32BE(0) !== 0x89504e47) return null;

  let pos = 8;
  while (pos + 12 <= buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('ascii', pos + 4, pos + 8);
    const dataStart = pos + 8;
    const dataEnd = Math.min(buf.length, dataStart + len);

    if (type === 'eXIf' && dataEnd > dataStart + 8) {
      const exif = parseTiffExif(buf, dataStart);
      const res = exifObjToResult(exif);
      if (res && res.parsed) return res;
    } else if ((type === 'tEXt' || type === 'iTXt') && dataEnd > dataStart) {
      const chunk = buf.subarray(dataStart, dataEnd);
      const xmp = extractXmpTimestamp(chunk);
      if (xmp) return xmp;
      const str = chunk.toString('latin1');
      if (str.startsWith('Creation Time\0')) {
        const val = str.slice('Creation Time\0'.length).trim();
        const parsed = parseIsoDateStr(val) || parseExifDateStr(val);
        if (parsed) return { parsed, source: 'png_creation_time' };
        const dt = Date.parse(val);
        if (!Number.isNaN(dt) && dt > 315532800000) {
          return { parsed: { kind: 'utc', utcMs: dt, raw: val }, source: 'png_creation_time' };
        }
      }
    } else if (type === 'IDAT' || type === 'IEND') {
      break;
    }
    pos = dataStart + len + 4;
  }
  return null;
}

/**
 * ISO BMFF box walker (for MP4, MOV, M4V, 3GP, HEIC, HEIF).
 * Walks top-level boxes via 16-byte header reads, skipping `mdat` completely!
 */
async function listTopLevelBoxes(fh, fileSize) {
  const boxes = [];
  let offset = 0;
  let guard = 0;
  while (offset + 8 <= fileSize && guard++ < 256) {
    const hdr = await readRange(fh, offset, Math.min(16, fileSize - offset));
    if (hdr.length < 8) break;
    let size = hdr.readUInt32BE(0);
    const type = hdr.toString('ascii', 4, 8);
    let headerSize = 8;

    if (size === 1) {
      if (hdr.length < 16) break;
      size = Number(hdr.readBigUInt64BE(8));
      headerSize = 16;
    } else if (size === 0) {
      size = fileSize - offset;
    }
    if (size < headerSize || offset + size > fileSize + 8) break;
    boxes.push({ type, offset, size, headerSize });
    offset += size;
  }
  return boxes;
}

function parseSubBoxes(buf, start, end) {
  const out = [];
  let pos = start;
  while (pos + 8 <= end) {
    let size = buf.readUInt32BE(pos);
    const type = buf.toString('ascii', pos + 4, pos + 8);
    let hdr = 8;
    if (size === 1 && pos + 16 <= end) {
      size = Number(buf.readBigUInt64BE(pos + 8));
      hdr = 16;
    } else if (size === 0) {
      size = end - pos;
    }
    if (size < hdr || pos + size > end) break;
    out.push({ type, start: pos, dataStart: pos + hdr, end: pos + size, size });
    pos += size;
  }
  return out;
}

function parseQuickTimeMeta(metaBuf, start, end) {
  // Try both fullbox (skip 4 bytes version+flags) and non-fullbox layout
  let children = parseSubBoxes(metaBuf, start + 4, end);
  if (!children.some((c) => c.type === 'keys' || c.type === 'ilst' || c.type === 'hdlr')) {
    children = parseSubBoxes(metaBuf, start, end);
  }
  const keysBox = children.find((c) => c.type === 'keys');
  const ilstBox = children.find((c) => c.type === 'ilst');
  if (!keysBox || !ilstBox) return null;

  // keys box: version(1) + flags(3) + entry_count(4) + entries
  const keys = [];
  if (keysBox.dataStart + 8 <= keysBox.end) {
    const entryCount = metaBuf.readUInt32BE(keysBox.dataStart + 4);
    let kpos = keysBox.dataStart + 8;
    for (let i = 0; i < entryCount && kpos + 8 <= keysBox.end; i++) {
      const ksize = metaBuf.readUInt32BE(kpos);
      if (ksize < 8 || kpos + ksize > keysBox.end) break;
      const keyVal = metaBuf.toString('utf8', kpos + 8, kpos + ksize);
      keys.push(keyVal);
      kpos += ksize;
    }
  }

  let creationDate = null;
  let camera = null;
  let gps = null;

  const ilstItems = parseSubBoxes(metaBuf, ilstBox.dataStart, ilstBox.end);
  for (const item of ilstItems) {
    const idx = metaBuf.readUInt32BE(item.start + 4); // 1-based index into keys
    const keyName = idx >= 1 && idx <= keys.length ? keys[idx - 1] : null;
    if (!keyName) continue;

    const dataBoxes = parseSubBoxes(metaBuf, item.dataStart, item.end);
    const dataBox = dataBoxes.find((b) => b.type === 'data');
    if (!dataBox || dataBox.dataStart + 8 > dataBox.end) continue;
    const strVal = metaBuf.toString('utf8', dataBox.dataStart + 8, dataBox.end).replace(/\0/g, '').trim();

    if (keyName === 'com.apple.quicktime.creationdate') creationDate = strVal;
    else if (keyName === 'com.apple.quicktime.model') camera = strVal;
    else if (keyName === 'com.apple.quicktime.location.ISO6709') gps = strVal;
  }

  return { creationDate, camera, gps };
}

async function extractHeicMetadata(fh, fileSize) {
  const boxes = await listTopLevelBoxes(fh, fileSize);
  const metaBox = boxes.find((b) => b.type === 'meta');
  if (!metaBox) return null;

  const readLen = Math.min(metaBox.size, 524288);
  const metaBuf = await readRange(fh, metaBox.offset, readLen);

  // Fast direct scan if Exif header is embedded inside meta
  const directIdx = metaBuf.indexOf(Buffer.from('Exif\0\0', 'ascii'));
  if (directIdx !== -1) {
    const exif = parseTiffExif(metaBuf, directIdx + 6);
    const res = exifObjToResult(exif);
    if (res && res.parsed) return res;
  }

  // Parse iinf + iloc inside meta (fullbox: +4 bytes version/flags after meta header)
  const metaChildren = parseSubBoxes(metaBuf, metaBox.headerSize + 4, metaBuf.length);
  const iinf = metaChildren.find((c) => c.type === 'iinf');
  const iloc = metaChildren.find((c) => c.type === 'iloc');
  if (!iinf || !iloc) return extractXmpTimestamp(metaBuf);

  // Find Exif item_ID in iinf -> infe boxes
  let exifItemId = null;
  const iinfVer = metaBuf[iinf.dataStart];
  const entryCountOff = iinf.dataStart + 4;
  const firstInfeOff = iinfVer === 0 ? entryCountOff + 2 : entryCountOff + 4;
  const infes = parseSubBoxes(metaBuf, firstInfeOff, iinf.end);
  for (const infe of infes) {
    if (infe.type !== 'infe' || infe.dataStart + 12 > infe.end) continue;
    const ver = metaBuf[infe.dataStart];
    if (ver === 2 && infe.dataStart + 12 <= infe.end) {
      const itemId = metaBuf.readUInt16BE(infe.dataStart + 4);
      const itemType = metaBuf.toString('ascii', infe.dataStart + 8, infe.dataStart + 12);
      if (itemType === 'Exif') {
        exifItemId = itemId;
        break;
      }
    } else if (ver === 3 && infe.dataStart + 14 <= infe.end) {
      const itemId = metaBuf.readUInt32BE(infe.dataStart + 4);
      const itemType = metaBuf.toString('ascii', infe.dataStart + 10, infe.dataStart + 14);
      if (itemType === 'Exif') {
        exifItemId = itemId;
        break;
      }
    }
  }
  if (exifItemId === null) return extractXmpTimestamp(metaBuf);

  // Parse iloc to find file offset & length for exifItemId
  let p = iloc.dataStart;
  if (p + 8 > iloc.end) return null;
  const ilocVer = metaBuf[p];
  p += 4;
  const sizeByte1 = metaBuf[p++];
  const sizeByte2 = metaBuf[p++];
  const offsetSize = (sizeByte1 >> 4) & 0xf;
  const lengthSize = sizeByte1 & 0xf;
  const baseOffsetSize = (sizeByte2 >> 4) & 0xf;
  const indexSize = ilocVer === 1 || ilocVer === 2 ? sizeByte2 & 0xf : 0;

  const readN = (n) => {
    if (n === 0) return 0;
    if (p + n > iloc.end) return 0;
    let val = 0;
    for (let i = 0; i < n; i++) val = val * 256 + metaBuf[p++];
    return val;
  };

  const itemCount = ilocVer < 2 ? readN(2) : readN(4);
  for (let i = 0; i < itemCount && p < iloc.end; i++) {
    const itemId = ilocVer < 2 ? readN(2) : readN(4);
    const constructionMethod = ilocVer === 1 || ilocVer === 2 ? readN(2) & 0xf : 0;
    p += 2; // data_reference_index
    const baseOffset = readN(baseOffsetSize);
    const extentCount = readN(2);
    for (let e = 0; e < extentCount; e++) {
      if ((ilocVer === 1 || ilocVer === 2) && indexSize > 0) readN(indexSize);
      const extOffset = readN(offsetSize);
      const extLen = readN(lengthSize);
      if (itemId === exifItemId && constructionMethod === 0 && extLen > 10 && extLen < 524288) {
        const exifBuf = await readRange(fh, baseOffset + extOffset, extLen);
        if (exifBuf.length >= 10) {
          const skip = exifBuf.readUInt32BE(0);
          const tiffStart = 4 + skip;
          if (tiffStart + 8 <= exifBuf.length) {
            const exif = parseTiffExif(exifBuf, tiffStart);
            const res = exifObjToResult(exif);
            if (res && res.parsed) return res;
          }
          const idx = exifBuf.indexOf(Buffer.from('Exif\0\0', 'ascii'));
          if (idx !== -1) {
            const exif = parseTiffExif(exifBuf, idx + 6);
            const res = exifObjToResult(exif);
            if (res && res.parsed) return res;
          }
        }
      }
    }
  }
  return extractXmpTimestamp(metaBuf);
}

async function extractIsoVideoMetadata(fh, fileSize) {
  const boxes = await listTopLevelBoxes(fh, fileSize);
  const moov = boxes.find((b) => b.type === 'moov');
  if (!moov) return null;

  // Read moov box (cap at 16 MB for safety)
  const readLen = Math.min(moov.size, 16 * 1024 * 1024);
  const moovBuf = await readRange(fh, moov.offset, readLen);
  const children = parseSubBoxes(moovBuf, moov.headerSize, moovBuf.length);

  let qtMeta = null;
  let udtaDay = null;
  let mvhdUtcMs = null;

  for (const child of children) {
    if (child.type === 'meta') {
      qtMeta = parseQuickTimeMeta(moovBuf, child.dataStart, child.end);
    } else if (child.type === 'udta') {
      const udtaChildren = parseSubBoxes(moovBuf, child.dataStart, child.end);
      for (const uc of udtaChildren) {
        if (uc.type === 'meta' && !qtMeta) {
          qtMeta = parseQuickTimeMeta(moovBuf, uc.dataStart, uc.end);
        } else if (uc.type === '\xa9day' && uc.dataStart + 4 <= uc.end) {
          // QuickTime string atom: 2B length + 2B lang + text
          const strLen = moovBuf.readUInt16BE(uc.dataStart);
          if (strLen > 0 && uc.dataStart + 4 + strLen <= uc.end) {
            udtaDay = moovBuf.toString('utf8', uc.dataStart + 4, uc.dataStart + 4 + strLen).trim();
          }
        }
      }
      // Also scan udta for QuickTime ©xyz GPS string
      if (!qtMeta?.gps) {
        const xyzIdx = moovBuf.indexOf(Buffer.from([0xa9, 0x78, 0x79, 0x7a]), child.dataStart);
        if (xyzIdx !== -1 && xyzIdx + 8 < child.end) {
          const slen = moovBuf.readUInt16BE(xyzIdx + 4);
          if (slen > 4 && slen < 64 && xyzIdx + 8 + slen <= child.end) {
            const loc = moovBuf.toString('utf8', xyzIdx + 8, xyzIdx + 8 + slen).trim();
            if (/^[+-]\d/.test(loc)) {
              qtMeta = qtMeta || {};
              qtMeta.gps = loc;
            }
          }
        }
      }
    } else if (child.type === 'mvhd') {
      const version = moovBuf[child.dataStart];
      let secs1904 = 0;
      if (version === 0 && child.dataStart + 12 <= child.end) {
        secs1904 = moovBuf.readUInt32BE(child.dataStart + 4);
      } else if (version === 1 && child.dataStart + 20 <= child.end) {
        secs1904 = Number(moovBuf.readBigUInt64BE(child.dataStart + 4));
      }
      // 1904-01-01 to 1970-01-01 = 2082844800 seconds
      if (secs1904 > 2082844800 + 315532800 && secs1904 < 2082844800 + 2051222400) {
        mvhdUtcMs = (secs1904 - 2082844800) * 1000;
      }
    }
  }

  // 1. Best: com.apple.quicktime.creationdate (explicit local time + timezone offset)
  if (qtMeta?.creationDate) {
    const parsed = parseIsoDateStr(qtMeta.creationDate);
    if (parsed) {
      return {
        parsed,
        source: 'video_qt_creationdate',
        camera: qtMeta.camera || null,
        gps: qtMeta.gps || null
      };
    }
  }

  // 2. Next: udta ©day
  if (udtaDay) {
    const parsed = parseIsoDateStr(udtaDay) || parseExifDateStr(udtaDay);
    if (parsed) {
      return {
        parsed,
        source: 'video_udta_day',
        camera: qtMeta?.camera || null,
        gps: qtMeta?.gps || null
      };
    }
  }

  // 3. Standard MP4/MOV mvhd creation_time (UTC)
  if (mvhdUtcMs !== null) {
    return {
      parsed: { kind: 'utc', utcMs: mvhdUtcMs, raw: new Date(mvhdUtcMs).toISOString() },
      source: 'video_mvhd_utc',
      camera: qtMeta?.camera || null,
      gps: qtMeta?.gps || null
    };
  }

  return null;
}

async function extractAviMetadata(fh, fileSize) {
  const buf = await readRange(fh, 0, Math.min(fileSize, 65536));
  if (buf.length < 12 || buf.toString('ascii', 0, 4) !== 'RIFF') return null;
  const txt = buf.toString('latin1');
  // IDIT chunk format: "Sat Oct 15 21:31:11 2022"
  const iditIdx = buf.indexOf(Buffer.from('IDIT', 'ascii'));
  if (iditIdx !== -1 && iditIdx + 12 < buf.length) {
    const len = buf.readUInt32LE(iditIdx + 4);
    if (len > 8 && len < 64 && iditIdx + 8 + len <= buf.length) {
      const raw = buf.toString('ascii', iditIdx + 8, iditIdx + 8 + len).replace(/\0/g, '').trim();
      const dt = new Date(raw);
      if (!Number.isNaN(dt.getTime()) && dt.getFullYear() >= 1980 && dt.getFullYear() <= 2035) {
        return {
          parsed: {
            kind: 'wall',
            year: dt.getFullYear(),
            month: dt.getMonth() + 1,
            day: dt.getDate(),
            hour: dt.getHours(),
            minute: dt.getMinutes(),
            second: dt.getSeconds(),
            ymd: `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`,
            isoLocal: `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())} ${pad2(dt.getHours())}:${pad2(dt.getMinutes())}:${pad2(dt.getSeconds())}`,
            wallNum: wallToComparableNum(dt.getFullYear(), dt.getMonth() + 1, dt.getDate(), dt.getHours(), dt.getMinutes(), dt.getSeconds())
          },
          source: 'video_avi_idit'
        };
      }
    }
  }
  const m = txt.match(/\b(19\d{2}|20\d{2})[:\-](\d{2})[:\-](\d{2})[ T](\d{2}):(\d{2}):(\d{2})\b/);
  if (m) {
    const parsed = parseExifDateStr(m[0]);
    if (parsed) return { parsed, source: 'video_avi_header' };
  }
  return null;
}

function parseFilenameTimestamp(fileName) {
  // 1. Google Pixel PXL_YYYYMMDD_HHMMSS... (UTC!)
  let m = fileName.match(/\bPXL_(19\d{2}|20\d{2})(\d{2})(\d{2})_(\d{2})(\d{2})(\d{2})/i);
  if (m) {
    const utcMs = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6]));
    if (!Number.isNaN(utcMs)) {
      return { parsed: { kind: 'utc', utcMs, raw: m[0] }, source: 'filename_pxl_utc' };
    }
  }

  // 2. Standard local camera/phone filenames:
  //    20221015_213111.mp4, IMG_20210809_202418_01.jpg, VID_20220915_200710.mp4, 2022-10-15 21.31.11.jpg
  m = fileName.match(/(?:^|[^0-9])(19\d{2}|20\d{2})[-_.]?(\d{2})[-_.]?(\d{2})[-_ T.](\d{2})[-_.]?(\d{2})[-_.]?(\d{2})(?:[^0-9]|$)/);
  if (m) {
    const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
    const hh = Number(m[4]), mm = Number(m[5]), ss = Number(m[6]);
    if (y >= 1980 && y <= 2035 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31 && hh <= 23 && mm <= 59 && ss <= 59) {
      return {
        parsed: {
          kind: 'wall',
          year: y, month: mo, day: d, hour: hh, minute: mm, second: ss,
          ymd: `${m[1]}-${m[2]}-${m[3]}`,
          isoLocal: `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}:${m[6]}`,
          wallNum: wallToComparableNum(y, mo, d, hh, mm, ss)
        },
        source: 'filename_datetime'
      };
    }
  }

  // 3. 10-digit Unix epoch filename (e.g., 1611081756.jpg)
  m = fileName.match(/^(\d{10})(?:\D|$)/);
  if (m) {
    const sec = Number(m[1]);
    // 1995-01-01 to 2030-01-01
    if (sec >= 788918400 && sec <= 1893456000) {
      return { parsed: { kind: 'utc', utcMs: sec * 1000, raw: m[1] }, source: 'filename_epoch_utc' };
    }
  }

  return null;
}

async function extractEmbeddedMetadata(filePath, ext, fileSize) {
  let fh;
  try {
    fh = await fsp.open(filePath, 'r');
    if (ext === '.jpg' || ext === '.jpeg') return await extractJpegMetadata(fh, fileSize);
    if (ext === '.heic' || ext === '.heif') return await extractHeicMetadata(fh, fileSize);
    if (ext === '.mp4' || ext === '.mov' || ext === '.m4v' || ext === '.3gp') return await extractIsoVideoMetadata(fh, fileSize);
    if (ext === '.tif' || ext === '.tiff' || ext === '.dng' || ext === '.cr2' || ext === '.nef' || ext === '.arw') {
      return await extractTiffMetadata(fh, fileSize);
    }
    if (ext === '.png') return await extractPngMetadata(fh, fileSize);
    if (ext === '.avi') return await extractAviMetadata(fh, fileSize);
    return null;
  } catch {
    return null;
  } finally {
    if (fh) await fh.close().catch(() => {});
  }
}

/* ============================================================================
 * Matching & Directory Walking
 * ========================================================================== */

function matchTimestampToShow(parsed, index) {
  if (!parsed) return null;

  if (parsed.kind === 'wall') {
    const candidates = index.byWallDate.get(parsed.ymd);
    if (!candidates) return null;
    for (const w of candidates) {
      if (parsed.wallNum >= w.wallStart && parsed.wallNum <= w.wallEnd) {
        return { window: w, matchedLocalTime: parsed.isoLocal };
      }
    }
    return null;
  }

  if (parsed.kind === 'utc') {
    for (const w of index.windows) {
      if (parsed.utcMs >= w.utcStartMs && parsed.utcMs <= w.utcEndMs) {
        const local = formatUtcInTz(parsed.utcMs, w.tz);
        return { window: w, matchedLocalTime: local.isoLocal };
      }
    }
    return null;
  }

  return null;
}

async function collectFiles(rootDir, index, scanAllFolders) {
  const files = [];
  const scannedTopLevel = [];
  const skippedTopLevel = [];
  const skippedMonthDirs = [];

  const rootEntries = await fsp.readdir(rootDir, { withFileTypes: true });

  async function walk(dirPath, topFolder, folderYear) {
    let entries;
    try {
      entries = await fsp.readdir(dirPath, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const fullPath = path.join(dirPath, entry.name);
      if (entry.isDirectory()) {
        const lower = entry.name.toLowerCase();
        if (SKIP_DIRS.has(lower)) continue;

        // Smart month pruning inside YYYY/MM folders when not scanning all folders
        if (!scanAllFolders && folderYear && dirPath === path.join(rootDir, folderYear) && /^(0[1-9]|1[0-2])$/.test(entry.name)) {
          const ym = `${folderYear}-${entry.name}`;
          if (!index.validYearMonths.has(ym)) {
            skippedMonthDirs.push(`${folderYear}/${entry.name}`);
            continue;
          }
        }
        await walk(fullPath, topFolder, folderYear);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        const mediaType = PHOTO_EXTS.has(ext) ? 'photo' : VIDEO_EXTS.has(ext) ? 'video' : null;
        if (!mediaType) continue;
        files.push({
          fullPath,
          relPath: path.relative(rootDir, fullPath),
          fileName: entry.name,
          ext,
          mediaType,
          topFolder,
          folderYear
        });
      }
    }
  }

  // First: loose files in root
  let rootLooseCount = 0;
  for (const entry of rootEntries) {
    if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      const mediaType = PHOTO_EXTS.has(ext) ? 'photo' : VIDEO_EXTS.has(ext) ? 'video' : null;
      if (!mediaType) continue;
      rootLooseCount++;
      files.push({
        fullPath: path.join(rootDir, entry.name),
        relPath: entry.name,
        fileName: entry.name,
        ext,
        mediaType,
        topFolder: '(root)',
        folderYear: null
      });
    }
  }
  scannedTopLevel.push(`(root loose media: ${rootLooseCount})`);

  // Next: top-level subdirectories
  for (const entry of rootEntries) {
    if (!entry.isDirectory()) continue;
    const name = entry.name;
    const lower = name.toLowerCase();
    if (SKIP_DIRS.has(lower)) {
      skippedTopLevel.push(`${name} (excluded system/non-archive folder)`);
      continue;
    }

    const isFourDigitYear = /^(19\d{2}|20\d{2})$/.test(name);
    if (!scanAllFolders && isFourDigitYear && !index.validYears.has(name)) {
      skippedTopLevel.push(`${name} (no exact-date shows in year)`);
      continue;
    }

    scannedTopLevel.push(name);
    await walk(path.join(rootDir, name), name, isFourDigitYear ? name : null);
  }

  return { files, scannedTopLevel, skippedTopLevel, skippedMonthDirs };
}

async function runPool(items, concurrency, worker) {
  let idx = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (true) {
      const current = idx++;
      if (current >= items.length) break;
      await worker(items[current], current);
    }
  });
  await Promise.all(runners);
}

/* ============================================================================
 * Report Generation (JSON, CSV, HTML Review Gallery)
 * ========================================================================== */

function csvEscape(v) {
  const s = v == null ? '' : String(v);
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function toFileUrl(winPath) {
  // \\THEFATMAN\family\Jon\Photos\foo.jpg -> file://THEFATMAN/family/Jon/Photos/foo.jpg
  if (winPath.startsWith('\\\\')) {
    const rest = winPath.slice(2).split('\\').map(encodeURIComponent).join('/');
    return `file://${rest}`;
  }
  return `file:///${winPath.replace(/\\/g, '/').split('/').map(encodeURIComponent).join('/')}`;
}

function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildHtmlReport(report) {
  const showsWithHits = report.shows.filter((s) => s.matches.length > 0);
  const showsWithoutHits = report.shows.filter((s) => s.matches.length === 0);

  const showSections = showsWithHits.map((entry) => {
    const s = entry.show;
    const exifCount = entry.matches.filter((m) => m.confidence === 'exif').length;
    const fnCount = entry.matches.filter((m) => m.confidence === 'filename').length;
    const fbCount = entry.matches.filter((m) => m.confidence === 'fallback').length;
    const photoCount = entry.matches.filter((m) => m.mediaType === 'photo').length;
    const videoCount = entry.matches.filter((m) => m.mediaType === 'video').length;

    const cards = entry.matches.map((m) => {
      const url = toFileUrl(m.fullPath);
      const badgeClass = m.confidence === 'exif' ? 'badge-exif' : m.confidence === 'filename' ? 'badge-fn' : 'badge-fb';
      const mediaPreview = m.mediaType === 'photo'
        ? `<a href="${escapeHtml(url)}" target="_blank" class="thumb-link"><img src="${escapeHtml(url)}" loading="lazy" alt="${escapeHtml(m.fileName)}" onerror="this.style.display='none';this.nextElementSibling.style.display='flex'"><div class="thumb-fallback" style="display:none">IMG<br>${escapeHtml(m.ext)}</div></a>`
        : `<a href="${escapeHtml(url)}" target="_blank" class="thumb-link"><div class="thumb-video">VIDEO<br>${escapeHtml(m.ext.toUpperCase())}<br><span class="small">${(m.sizeBytes / (1024 * 1024)).toFixed(1)} MB</span></div></a>`;

      return `<div class="card" data-conf="${escapeHtml(m.confidence)}" data-type="${escapeHtml(m.mediaType)}">
        ${mediaPreview}
        <div class="card-body">
          <div class="fname" title="${escapeHtml(m.relPath)}">${escapeHtml(m.fileName)}</div>
          <div class="meta-row">
            <span class="badge ${badgeClass}">${escapeHtml(m.timestampSource)}</span>
            <span class="time">${escapeHtml(m.matchedLocalTime)}</span>
          </div>
          <div class="submeta">${escapeHtml(m.relPath)}</div>
          ${m.camera ? `<div class="submeta">Camera: ${escapeHtml(m.camera)}</div>` : ''}
          ${m.gps ? `<div class="submeta">GPS: ${escapeHtml(m.gps)}</div>` : ''}
          ${m.notes ? `<div class="submeta warn">${escapeHtml(m.notes)}</div>` : ''}
        </div>
      </div>`;
    }).join('\n');

    return `<section class="show-block" id="${escapeHtml(s.id)}">
      <div class="show-header">
        <div>
          <h2><span class="show-date">${escapeHtml(s.date)}</span> ${escapeHtml(s.headliner)}</h2>
          <div class="show-sub">${escapeHtml(s.venue)} &mdash; ${escapeHtml(s.cityState)} ${s.openers?.length ? `| Openers: ${escapeHtml(s.openers.join(', '))}` : ''}</div>
        </div>
        <div class="show-counts">
          <span class="pill">${entry.matches.length} total</span>
          ${photoCount ? `<span class="pill">${photoCount} photos</span>` : ''}
          ${videoCount ? `<span class="pill">${videoCount} videos</span>` : ''}
          ${exifCount ? `<span class="pill badge-exif">${exifCount} EXIF/meta</span>` : ''}
          ${fnCount ? `<span class="pill badge-fn">${fnCount} filename</span>` : ''}
          ${fbCount ? `<span class="pill badge-fb">${fbCount} fallback</span>` : ''}
        </div>
      </div>
      <div class="grid">${cards}</div>
    </section>`;
  }).join('\n');

  const noHitRows = showsWithoutHits.map((entry) => {
    const s = entry.show;
    return `<tr><td>${escapeHtml(s.date)}</td><td>${escapeHtml(s.headliner)}</td><td>${escapeHtml(s.venue)}</td><td>${escapeHtml(s.cityState)}</td></tr>`;
  }).join('\n');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Concert Media Pass 1 Review</title>
<style>
  :root { color-scheme: dark; --bg: #111418; --panel: #191e24; --border: #2b333d; --text: #e6edf3; --muted: #8b949e; --accent: #f0883e; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; background: var(--bg); color: var(--text); padding: 24px; line-height: 1.45; }
  header { max-width: 1400px; margin: 0 auto 24px; padding-bottom: 16px; border-bottom: 1px solid var(--border); }
  h1 { margin: 0 0 8px; font-size: 1.6rem; }
  .stats { display: flex; flex-wrap: wrap; gap: 10px; margin: 12px 0; }
  .stat { background: var(--panel); border: 1px solid var(--border); border-radius: 8px; padding: 8px 12px; font-size: 0.9rem; }
  .controls { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 12px; align-items: center; }
  button { background: var(--panel); color: var(--text); border: 1px solid var(--border); border-radius: 6px; padding: 6px 12px; cursor: pointer; font-size: 0.85rem; }
  button.active { background: var(--accent); color: #111; border-color: var(--accent); font-weight: 600; }
  main { max-width: 1400px; margin: 0 auto; }
  .show-block { background: var(--panel); border: 1px solid var(--border); border-radius: 10px; padding: 16px; margin-bottom: 20px; }
  .show-header { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; flex-wrap: wrap; margin-bottom: 14px; }
  .show-header h2 { margin: 0; font-size: 1.15rem; }
  .show-date { color: var(--accent); font-family: ui-monospace, monospace; margin-right: 8px; }
  .show-sub { color: var(--muted); font-size: 0.88rem; margin-top: 2px; }
  .show-counts { display: flex; flex-wrap: wrap; gap: 6px; }
  .pill, .badge { display: inline-block; font-size: 0.75rem; padding: 2px 8px; border-radius: 999px; background: #262e38; border: 1px solid var(--border); }
  .badge-exif { background: #163322; border-color: #2ea043; color: #7ee787; }
  .badge-fn { background: #172b4d; border-color: #388bfd; color: #79c0ff; }
  .badge-fb { background: #3b260b; border-color: #d29922; color: #f2cc60; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 12px; }
  .card { background: #12161b; border: 1px solid var(--border); border-radius: 8px; overflow: hidden; display: flex; flex-direction: column; }
  .card.hidden { display: none; }
  .thumb-link { display: block; width: 100%; height: 170px; background: #0b0e12; text-decoration: none; color: var(--text); }
  .thumb-link img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .thumb-fallback, .thumb-video { width: 100%; height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; font-weight: 700; color: #79c0ff; letter-spacing: 0.04em; }
  .thumb-video .small { font-size: 0.78rem; font-weight: 400; color: var(--muted); margin-top: 4px; }
  .card-body { padding: 10px; font-size: 0.82rem; }
  .fname { font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-bottom: 6px; }
  .meta-row { display: flex; justify-content: space-between; align-items: center; gap: 6px; margin-bottom: 6px; flex-wrap: wrap; }
  .time { font-family: ui-monospace, monospace; font-size: 0.76rem; color: var(--text); }
  .submeta { color: var(--muted); font-size: 0.74rem; word-break: break-all; margin-top: 2px; }
  .submeta.warn { color: #f2cc60; }
  details { background: var(--panel); border: 1px solid var(--border); border-radius: 10px; padding: 14px; margin-top: 24px; }
  table { width: 100%; border-collapse: collapse; margin-top: 10px; font-size: 0.85rem; }
  th, td { text-align: left; padding: 6px 8px; border-bottom: 1px solid var(--border); }
</style>
</head>
<body>
<header>
  <h1>Concert Media Pass 1 &mdash; Date-Matching Review</h1>
  <div class="show-sub">Root: <code>${escapeHtml(report.config.root)}</code> | Window: ${report.config.startHour}:00 &rarr; ${pad2(report.config.endHour)}:00 next day | Generated: ${escapeHtml(report.generatedAt)}</div>
  <div class="stats">
    <div class="stat"><strong>${report.stats.filesScanned.toLocaleString()}</strong> files scanned</div>
    <div class="stat"><strong>${report.stats.totalMatches.toLocaleString()}</strong> matches (${report.stats.photoMatches} photos, ${report.stats.videoMatches} videos)</div>
    <div class="stat"><strong>${showsWithHits.length} / ${report.shows.length}</strong> exact-date shows matched</div>
    <div class="stat">EXIF/Meta: <strong>${report.stats.byConfidence.exif}</strong> | Filename: <strong>${report.stats.byConfidence.filename}</strong> | Fallback: <strong>${report.stats.byConfidence.fallback}</strong></div>
  </div>
  <div class="controls">
    <span>Filter:</span>
    <button class="active" onclick="setFilter('all', this)">All</button>
    <button onclick="setFilter('exif', this)">EXIF / Video Meta Only</button>
    <button onclick="setFilter('filename', this)">Filename Only</button>
    <button onclick="setFilter('fallback', this)">File Properties Fallback</button>
    <button onclick="setFilter('photo', this)">Photos Only</button>
    <button onclick="setFilter('video', this)">Videos Only</button>
  </div>
</header>
<main>
  ${showSections || '<p>No matches found.</p>'}
  <details>
    <summary><strong>Shows with 0 matches (${showsWithoutHits.length})</strong></summary>
    <table>
      <thead><tr><th>Date</th><th>Headliner</th><th>Venue</th><th>City</th></tr></thead>
      <tbody>${noHitRows}</tbody>
    </table>
  </details>
</main>
<script>
function setFilter(mode, btn) {
  document.querySelectorAll('.controls button').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  document.querySelectorAll('.card').forEach(c => {
    const show =
      mode === 'all' ||
      c.dataset.conf === mode ||
      c.dataset.type === mode;
    c.classList.toggle('hidden', !show);
  });
  document.querySelectorAll('.show-block').forEach(sec => {
    const visible = sec.querySelectorAll('.card:not(.hidden)').length;
    sec.style.display = visible > 0 ? '' : 'none';
  });
}
</script>
</body>
</html>`;
}

/* ============================================================================
 * Main
 * ========================================================================== */

async function main() {
  const args = parseArgs(process.argv);
  const t0 = Date.now();

  console.log(`Loading shows from ${args.concerts}...`);
  const concertsJson = JSON.parse(await fsp.readFile(args.concerts, 'utf8'));
  let allowedShowIds = null;
  if (args.onlyUnmatchedFrom) {
    const prev = JSON.parse(await fsp.readFile(args.onlyUnmatchedFrom, 'utf8'));
    allowedShowIds = new Set((prev.shows || []).filter((s) => (s.matches || []).length === 0).map((s) => s.show.id));
    console.log(`Filtering to ${allowedShowIds.size} unmatched shows from ${args.onlyUnmatchedFrom}`);
  }
  const index = buildShowWindows(concertsJson, args.startHour, args.endHour, {
    dayBuffer: args.dayBuffer,
    allowedShowIds,
    yearFilter: args.yearFilter
  });
  console.log(`Loaded ${index.windows.length} target exact-date shows (${index.skippedShows.length} non-exact skipped).`);
  if (args.dayBuffer !== null && Number.isFinite(args.dayBuffer)) {
    console.log(`Window: full-day ±${args.dayBuffer} day(s) around each show date`);
  } else {
    console.log(`Window: ${pad2(args.startHour)}:00 -> ${pad2(args.endHour)}:00 next day`);
  }

  console.log(`\nEnumerating media files in ${args.root}...`);
  const { files, scannedTopLevel, skippedTopLevel, skippedMonthDirs } = await collectFiles(
    args.root,
    index,
    args.scanAllFolders
  );
  console.log(`Found ${files.length.toLocaleString()} candidate media files across ${scannedTopLevel.length} top-level locations.`);
  console.log(`Skipped ${skippedTopLevel.length} top-level folders and ${skippedMonthDirs.length} non-concert YYYY/MM folders.`);

  const stats = {
    filesScanned: files.length,
    exifReadCount: 0,
    filenameFastSkipped: 0,
    totalMatches: 0,
    photoMatches: 0,
    videoMatches: 0,
    byConfidence: { exif: 0, filename: 0, fallback: 0 },
    bySource: {},
    fallbackSkippedYearMismatch: 0,
    errors: 0
  };

  const matchesByShowId = new Map();
  for (const w of index.windows) matchesByShowId.set(w.show.id, []);

  let processed = 0;
  let lastLog = Date.now();

  await runPool(files, args.concurrency, async (item) => {
    try {
      const fnInfo = parseFilenameTimestamp(item.fileName);

      // Fast-path: if filename clearly encodes a date more than ±2 days from ANY concert,
      // skip opening the file over SMB (cameras generate IMG_/PXL_/YYYYMMDD from EXIF date).
      if (fnInfo) {
        let fnYmd = null;
        if (fnInfo.parsed.kind === 'wall') fnYmd = fnInfo.parsed.ymd;
        else if (fnInfo.parsed.kind === 'utc') {
          const d = new Date(fnInfo.parsed.utcMs);
          fnYmd = `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
        }
        if (fnYmd && !index.nearbyDates.has(fnYmd)) {
          stats.filenameFastSkipped++;
          return;
        }
      }

      const st = await fsp.stat(item.fullPath);
      stats.exifReadCount++;
      const embedded = await extractEmbeddedMetadata(item.fullPath, item.ext, st.size);

      let chosenParsed = null;
      let chosenSource = null;
      let confidence = null;
      let notes = '';
      const camera = embedded?.camera || null;
      const gps = embedded?.gps || null;

      if (embedded && embedded.parsed) {
        chosenParsed = embedded.parsed;
        chosenSource = embedded.source;
        confidence = 'exif';
      } else if (fnInfo && fnInfo.parsed) {
        chosenParsed = fnInfo.parsed;
        chosenSource = fnInfo.source;
        confidence = 'filename';
      } else if (args.includeFallback) {
        // Fallback to file properties ONLY when neither embedded metadata nor filename timestamp exists
        const times = [st.mtimeMs, st.birthtimeMs].filter((t) => Number.isFinite(t) && t > 315532800000);
        if (times.length > 0) {
          const bestMs = Math.min(...times);
          const sourceLabel = bestMs === st.birthtimeMs && st.birthtimeMs !== st.mtimeMs ? 'file_birthtime' : 'file_mtime';
          chosenParsed = { kind: 'utc', utcMs: bestMs, raw: new Date(bestMs).toISOString() };
          chosenSource = sourceLabel;
          confidence = 'fallback';
        }
      }

      let match = matchTimestampToShow(chosenParsed, index);

      // Edge case for older pre-2013 MP4/MOV cameras that wrote local time directly into mvhd instead of UTC
      if (!match && chosenSource === 'video_mvhd_utc' && chosenParsed?.kind === 'utc') {
        const dt = new Date(chosenParsed.utcMs);
        if (dt.getUTCFullYear() <= 2013) {
          const asWall = {
            kind: 'wall',
            year: dt.getUTCFullYear(),
            month: dt.getUTCMonth() + 1,
            day: dt.getUTCDate(),
            hour: dt.getUTCHours(),
            minute: dt.getUTCMinutes(),
            second: dt.getUTCSeconds(),
            ymd: `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`,
            isoLocal: `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())} ${pad2(dt.getUTCHours())}:${pad2(dt.getUTCMinutes())}:${pad2(dt.getUTCSeconds())}`,
            wallNum: wallToComparableNum(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate(), dt.getUTCHours(), dt.getUTCMinutes(), dt.getUTCSeconds())
          };
          const wallMatch = matchTimestampToShow(asWall, index);
          if (wallMatch) {
            match = wallMatch;
            chosenSource = 'video_mvhd_local_assumed';
            notes = 'Pre-2014 mvhd treated as local camera time (not UTC)';
          }
        }
      }

      // If embedded metadata did NOT match, but filename DOES match (e.g. stripped/re-encoded file with wrong EXIF ModifyDate)
      if (!match && confidence === 'exif' && chosenSource === 'exif_modify_date' && fnInfo?.parsed) {
        const fnMatch = matchTimestampToShow(fnInfo.parsed, index);
        if (fnMatch) {
          match = fnMatch;
          chosenSource = `${fnInfo.source} (overrode exif_modify_date)`;
          confidence = 'filename';
          notes = `EXIF ModifyDate was ${chosenParsed.isoLocal || chosenParsed.raw}`;
        }
      }

      if (!match) return;

      // Guard against bulk-copy mtime false positives when inside a different YYYY folder
      if (confidence === 'fallback' && item.folderYear && match.window.show.year !== item.folderYear) {
        const nextY = String(Number(item.folderYear) + 1);
        if (match.window.show.year !== nextY) {
          stats.fallbackSkippedYearMismatch++;
          return;
        }
      }

      if (item.folderYear && match.window.show.year !== item.folderYear) {
        notes = notes ? `${notes}; ` : '';
        notes += `Stored in folder ${item.folderYear}`;
      }

      const rec = {
        showId: match.window.show.id,
        showDate: match.window.show.date,
        headliner: match.window.show.headliner,
        venue: match.window.show.venue,
        cityState: match.window.show.cityState,
        fullPath: item.fullPath,
        relPath: item.relPath,
        fileName: item.fileName,
        ext: item.ext,
        mediaType: item.mediaType,
        sizeBytes: st.size,
        matchedLocalTime: match.matchedLocalTime,
        timestampSource: chosenSource,
        confidence,
        camera,
        gps,
        notes
      };

      matchesByShowId.get(match.window.show.id).push(rec);
      stats.totalMatches++;
      if (item.mediaType === 'photo') stats.photoMatches++;
      else stats.videoMatches++;
      stats.byConfidence[confidence]++;
      stats.bySource[chosenSource] = (stats.bySource[chosenSource] || 0) + 1;
    } catch {
      stats.errors++;
    } finally {
      processed++;
      const now = Date.now();
      if (now - lastLog > 3000 || processed === files.length) {
        lastLog = now;
        const pct = files.length ? ((processed / files.length) * 100).toFixed(1) : '100.0';
        console.log(`  Progress: ${processed.toLocaleString()} / ${files.length.toLocaleString()} (${pct}%) | Matches so far: ${stats.totalMatches}`);
      }
    }
  });

  // Sort matches chronologically within each show
  const showsOutput = index.windows.map((w) => {
    const list = matchesByShowId.get(w.show.id) || [];
    list.sort((a, b) => a.matchedLocalTime.localeCompare(b.matchedLocalTime) || a.fileName.localeCompare(b.fileName));
    return {
      show: {
        id: w.show.id,
        date: w.show.date,
        headliner: w.show.headliner,
        openers: w.show.openers || [],
        venue: w.show.venue,
        cityState: w.show.cityState,
        timezone: w.tz
      },
      matches: list
    };
  });

  const elapsedSec = ((Date.now() - t0) / 1000).toFixed(1);
  const report = {
    generatedAt: new Date().toISOString(),
    elapsedSeconds: Number(elapsedSec),
    config: {
      root: args.root,
      concerts: args.concerts,
      startHour: args.startHour,
      endHour: args.endHour,
      scanAllFolders: args.scanAllFolders,
      includeFallback: args.includeFallback
    },
    coverage: {
      scannedTopLevel,
      skippedTopLevel,
      skippedMonthDirsCount: skippedMonthDirs.length,
      nonExactShowsSkipped: index.skippedShows.map((s) => ({ id: s.id, date: s.date, headliner: s.headliner }))
    },
    stats,
    shows: showsOutput
  };

  await fsp.mkdir(args.out, { recursive: true });
  const jsonPath = path.join(args.out, `${args.prefix}_matches.json`);
  const csvPath = path.join(args.out, `${args.prefix}_matches.csv`);
  const htmlPath = path.join(args.out, `${args.prefix}_review.html`);

  await fsp.writeFile(jsonPath, JSON.stringify(report, null, 2), 'utf8');

  const csvHeader = [
    'showId', 'showDate', 'headliner', 'venue', 'cityState',
    'mediaType', 'matchedLocalTime', 'confidence', 'timestampSource',
    'fileName', 'relPath', 'fullPath', 'sizeBytes', 'camera', 'gps', 'notes'
  ];
  const csvLines = [csvHeader.join(',')];
  for (const s of showsOutput) {
    for (const m of s.matches) {
      csvLines.push(csvHeader.map((k) => csvEscape(m[k])).join(','));
    }
  }
  await fsp.writeFile(csvPath, csvLines.join('\r\n'), 'utf8');
  await fsp.writeFile(htmlPath, buildHtmlReport(report), 'utf8');

  // Print concise console summary
  const matchedShows = showsOutput.filter((s) => s.matches.length > 0);
  console.log(`\n=== PASS 1 COMPLETE (${elapsedSec}s) ===`);
  console.log(`Files scanned: ${stats.filesScanned.toLocaleString()} (opened for header read: ${stats.exifReadCount.toLocaleString()}, filename-pruned: ${stats.filenameFastSkipped.toLocaleString()})`);
  console.log(`Matches: ${stats.totalMatches} (${stats.photoMatches} photos, ${stats.videoMatches} videos) across ${matchedShows.length} / ${showsOutput.length} exact-date shows`);
  console.log(`Sources:`, stats.bySource);
  console.log(`\nShows with matches:`);
  for (const s of matchedShows) {
    const p = s.matches.filter((m) => m.mediaType === 'photo').length;
    const v = s.matches.filter((m) => m.mediaType === 'video').length;
    const e = s.matches.filter((m) => m.confidence === 'exif').length;
    const f = s.matches.filter((m) => m.confidence === 'filename').length;
    const fb = s.matches.filter((m) => m.confidence === 'fallback').length;
    console.log(`  ${s.show.date} | ${s.show.headliner} @ ${s.show.venue} -> ${s.matches.length} (${p}p/${v}v | exif:${e}, fn:${f}, fb:${fb})`);
  }
  console.log(`\nReports written to:`);
  console.log(`  JSON: ${jsonPath}`);
  console.log(`  CSV:  ${csvPath}`);
  console.log(`  HTML: ${htmlPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
