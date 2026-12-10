import csv
import json
import os
import random
import re
import time
from datetime import datetime
from typing import Any, Dict, List, Optional
from urllib.parse import quote_plus

import requests

# ==============================================================================
# CONFIGURATION
# ==============================================================================
INPUT_CSV = "shows_normalized.csv"          # Export your normalized table here
OUTPUT_JSON = "shows_enriched.json"         # Rich structured record (setlists, logs)
OUTPUT_CSV = "shows_enriched_flat.csv"      # Flat table view for spreadsheet review
STATE_FILE = "enrich_state.json"            # Checkpoint file for safe resume

SETLISTFM_API_KEY = os.getenv("SETLISTFM_API_KEY", "")  # Optional; enables API lookup
USER_AGENT = "PersonalConcertArchive/1.0 (local archival enrichment script)"

# Pace settings: favor reliability & low throttling over raw speed
BASE_DELAY_SECONDS = 2.0
JITTER_SECONDS = 0.75
MAX_RETRIES = 6
BACKOFF_BASE_SECONDS = 5.0
REQUEST_TIMEOUT_SECONDS = 20


# ==============================================================================
# RESILIENT HTTP & DELAY HELPERS
# ==============================================================================
class PoliteRequester:
    def __init__(self, base_delay: float = BASE_DELAY_SECONDS, jitter: float = JITTER_SECONDS):
        self.base_delay = base_delay
        self.jitter = jitter
        self.session = requests.Session()
        self.session.headers.update({
            "User-Agent": USER_AGENT,
            "Accept": "application/json, text/html;q=0.9,*/*;q=0.8",
        })
        self._last_request_ts = 0.0

    def _wait_turn(self):
        elapsed = time.monotonic() - self._last_request_ts
        target_gap = self.base_delay + random.uniform(0.0, self.jitter)
        if elapsed < target_gap:
            time.sleep(target_gap - elapsed)

    def get(self, url: str, headers: Optional[Dict[str, str]] = None, params: Optional[Dict[str, Any]] = None) -> Optional[requests.Response]:
        for attempt in range(1, MAX_RETRIES + 1):
            self._wait_turn()
            self._last_request_ts = time.monotonic()

            try:
                resp = self.session.get(url, headers=headers, params=params, timeout=REQUEST_TIMEOUT_SECONDS)

                if resp.status_code == 200:
                    return resp

                if resp.status_code == 404:
                    return None

                if resp.status_code in (429, 500, 502, 503, 504):
                    retry_after = resp.headers.get("Retry-After")
                    if retry_after and retry_after.isdigit():
                        sleep_for = max(float(retry_after), BACKOFF_BASE_SECONDS * attempt)
                    else:
                        sleep_for = BACKOFF_BASE_SECONDS * (2 ** (attempt - 1)) + random.uniform(0.5, 2.0)
                    print(f"    [THROTTLE/SERVER {resp.status_code}] Attempt {attempt}/{MAX_RETRIES} -> sleeping {sleep_for:.1f}s")
                    time.sleep(sleep_for)
                    continue

                print(f"    [HTTP {resp.status_code}] {url}")
                return None

            except (requests.Timeout, requests.ConnectionError, requests.RequestException) as exc:
                sleep_for = BACKOFF_BASE_SECONDS * (2 ** (attempt - 1)) + random.uniform(0.5, 2.0)
                print(f"    [NETWORK ERR: {type(exc).__name__}] Attempt {attempt}/{MAX_RETRIES} -> sleeping {sleep_for:.1f}s")
                time.sleep(sleep_for)

        print(f"    [GAVE UP] Exceeded {MAX_RETRIES} retries for {url}")
        return None


# ==============================================================================
# DATA SOURCES
# ==============================================================================
def to_setlistfm_date(iso_date: str) -> Optional[str]:
    """Convert YYYY-MM-DD to DD-MM-YYYY required by setlist.fm API."""
    try:
        dt = datetime.strptime(iso_date.strip(), "%Y-%m-%d")
        return dt.strftime("%d-%m-%Y")
    except ValueError:
        return None


def clean_artist_for_query(name: str) -> str:
    """Remove bracketed flags or slash-combined festival headliners for clean querying."""
    cleaned = re.sub(r"\[[^\]]*\]", "", name or "").strip()
    cleaned = re.sub(r"\s*\([^)]*\)\s*", " ", cleaned).strip()
    return re.sub(r"\s+", " ", cleaned)


def fetch_setlistfm(requester: PoliteRequester, artist: str, iso_date: str, city: str = "") -> Dict[str, Any]:
    result = {
        "setlistfm_url": "",
        "tour_name": "",
        "openers": [],
        "songs": [],
        "source_status": "skipped_no_api_key" if not SETLISTFM_API_KEY else "not_found",
    }
    if not SETLISTFM_API_KEY:
        return result

    api_date = to_setlistfm_date(iso_date)
    if not api_date or not artist:
        result["source_status"] = "skipped_missing_date_or_artist"
        return result

    # If combined like "The Cure / Radiohead", query primary first
    primary_artist = artist.split("/")[0].strip()
    params: Dict[str, Any] = {
        "artistName": primary_artist,
        "date": api_date,
    }
    city_clean = re.sub(r"\[[^\]]*\]", "", city or "").split(",")[0].strip()
    if city_clean and city_clean.lower() not in ("florida", ""):
        params["cityName"] = city_clean

    headers = {"x-api-key": SETLISTFM_API_KEY}
    resp = requester.get("https://api.setlist.fm/rest/1.0/search/setlists", headers=headers, params=params)
    if not resp:
        return result

    try:
        data = resp.json()
    except ValueError:
        result["source_status"] = "parse_error"
        return result

    setlists = data.get("setlist") or []
    if not setlists:
        return result

    best = setlists[0]
    result["source_status"] = "ok"
    result["setlistfm_url"] = best.get("url", "")
    tour = best.get("tour") or {}
    result["tour_name"] = tour.get("name", "")

    songs: List[str] = []
    for s_set in (best.get("sets") or {}).get("set") or []:
        for song in s_set.get("song") or []:
            title = (song.get("name") or "").strip()
            if title:
                cover_artist = ((song.get("cover") or {}).get("name") or "").strip()
                info = (song.get("info") or "").strip()
                entry = title
                if cover_artist:
                    entry += f" [{cover_artist} cover]"
                if info:
                    entry += f" ({info})"
                songs.append(entry)
    result["songs"] = songs
    return result


def check_internet_archive(requester: PoliteRequester, artist: str, iso_date: str) -> Dict[str, Any]:
    """Search Archive.org Live Music Archive for matching artist + date."""
    out = {"archive_url": "", "archive_matches": []}
    if not artist or not iso_date or len(iso_date) < 10:
        return out

    artist_q = clean_artist_for_query(artist).split("/")[0].strip()
    if not artist_q:
        return out

    query = f'collection:etree AND date:{iso_date} AND creator:("{artist_q}")'
    params = {
        "q": query,
        "fl[]": ["identifier", "title", "date"],
        "rows": 5,
        "output": "json",
    }
    resp = requester.get("https://archive.org/advancedsearch.php", params=params)
    if not resp:
        return out

    try:
        docs = ((resp.json().get("response") or {}).get("docs")) or []
    except ValueError:
        return out

    if docs:
        matches = [{"identifier": d.get("identifier"), "title": d.get("title")} for d in docs]
        out["archive_matches"] = matches
        out["archive_url"] = f"https://archive.org/details/{docs[0].get('identifier')}"
    return out


def check_brownbase_page(requester: PoliteRequester, existing_url: str) -> Dict[str, Any]:
    """Fetch existing Brownbase page if present to verify accessibility and title."""
    info = {"brownbase_verified": False, "brownbase_title": ""}
    if not existing_url or "brownbase.org" not in existing_url:
        return info

    resp = requester.get(existing_url)
    if resp and resp.text:
        info["brownbase_verified"] = True
        m = re.search(r"<title>(.*?)</title>", resp.text, re.IGNORECASE | re.DOTALL)
        if m:
            info["brownbase_title"] = re.sub(r"\s+", " ", m.group(1)).strip()
    return info


# ==============================================================================
# MAIN ENRICHMENT LOOP
# ==============================================================================
def load_rows(csv_path: str) -> List[Dict[str, str]]:
    with open(csv_path, mode="r", encoding="utf-8", newline="") as f:
        rows = list(csv.DictReader(f))
    # Sort chronologically by Date_ISO (empty dates go to the end)
    rows.sort(key=lambda r: (r.get("Date_ISO", "").strip() == "", r.get("Date_ISO", "").strip()))
    return rows


def load_state() -> Dict[str, Any]:
    if os.path.exists(STATE_FILE):
        with open(STATE_FILE, mode="r", encoding="utf-8") as f:
            return json.load(f)
    return {"completed_ids": [], "records": {}}


def save_state(state: Dict[str, Any]):
    tmp_path = f"{STATE_FILE}.tmp"
    with open(tmp_path, mode="w", encoding="utf-8") as f:
        json.dump(state, f, indent=2, ensure_ascii=False)
    os.replace(tmp_path, STATE_FILE)


def write_outputs(records: List[Dict[str, Any]]):
    with open(OUTPUT_JSON, mode="w", encoding="utf-8") as f:
        json.dump(records, f, indent=2, ensure_ascii=False)

    fieldnames = [
        "Show_ID",
        "Date_ISO",
        "Section",
        "Show_Or_Festival",
        "Headliner",
        "Openers",
        "Venue",
        "City_State",
        "Who_Was_There",
        "Tour_Name",
        "Setlist_URL",
        "Archive_URL",
        "Song_Count",
        "Notes_And_Flags",
    ]
    with open(OUTPUT_CSV, mode="w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        for rec in records:
            existing_setlist = (rec.get("Original_Link") or "").strip()
            best_setlist = rec.get("setlistfm_url") or existing_setlist
            best_archive = rec.get("archive_url") or (existing_url if "archive.org" in (existing_url := existing_setlist) else "")
            writer.writerow({
                "Show_ID": rec.get("Show_ID", ""),
                "Date_ISO": rec.get("Date_ISO", ""),
                "Section": rec.get("Section", ""),
                "Show_Or_Festival": rec.get("Show_Or_Festival", ""),
                "Headliner": rec.get("Headliner", ""),
                "Openers": rec.get("Openers", ""),
                "Venue": rec.get("Venue", ""),
                "City_State": rec.get("City_State", ""),
                "Who_Was_There": rec.get("Who_Was_There", ""),
                "Tour_Name": rec.get("tour_name", ""),
                "Setlist_URL": best_setlist,
                "Archive_URL": best_archive,
                "Song_Count": len(rec.get("songs") or []),
                "Notes_And_Flags": rec.get("Notes_And_Flags", ""),
            })


def run():
    if not os.path.exists(INPUT_CSV):
        print(f"Missing {INPUT_CSV}. Export your normalized table to CSV first.")
        return

    rows = load_rows(INPUT_CSV)
    state = load_state()
    completed = set(state.get("completed_ids", []))
    requester = PoliteRequester()

    total = len(rows)
    print(f"Loaded {total} shows ({len(completed)} already checkpointed). Delay ~{BASE_DELAY_SECONDS}s/request.")

    for idx, row in enumerate(rows, start=1):
        show_id = (row.get("Show_ID") or f"row_{idx:03d}").strip()
        iso_date = (row.get("Date_ISO") or "").strip()
        headliner = (row.get("Headliner") or "").strip()
        city_state = (row.get("City_State") or "").strip()
        orig_link = (row.get("Setlist_Link") or "").strip()

        if show_id in completed and show_id in state["records"]:
            continue

        print(f"[{idx}/{total}] {iso_date or 'NO-DATE'} | {headliner or '?'} ({city_state or 'NO-CITY'})")

        rec = dict(row)
        rec["Show_ID"] = show_id
        rec["Original_Link"] = orig_link
        rec["tour_name"] = ""
        rec["setlistfm_url"] = ""
        rec["songs"] = []
        rec["archive_url"] = ""
        rec["archive_matches"] = []
        rec["brownbase_verified"] = False

        # 1. Setlist.fm (if API key configured and date/artist present)
        sl_data = fetch_setlistfm(requester, headliner, iso_date, city_state)
        rec["tour_name"] = sl_data["tour_name"]
        rec["setlistfm_url"] = sl_data["setlistfm_url"]
        rec["songs"] = sl_data["songs"]

        # 2. Internet Archive Live Music Archive check
        if iso_date and headliner and headliner != "?":
            ia_data = check_internet_archive(requester, headliner, iso_date)
            rec["archive_url"] = ia_data["archive_url"]
            rec["archive_matches"] = ia_data["archive_matches"]

        # 3. Verify existing Brownbase link if present
        if "brownbase.org" in orig_link:
            bb_data = check_brownbase_page(requester, orig_link)
            rec["brownbase_verified"] = bb_data["brownbase_verified"]

        state["records"][show_id] = rec
        completed.add(show_id)
        state["completed_ids"] = sorted(completed)
        save_state(state)

    ordered_records = [state["records"][(r.get("Show_ID") or f"row_{i:03d}").strip()] for i, r in enumerate(rows, start=1)]
    write_outputs(ordered_records)
    print(f"Done. Wrote {OUTPUT_JSON} and {OUTPUT_CSV}.")


if __name__ == "__main__":
    run()