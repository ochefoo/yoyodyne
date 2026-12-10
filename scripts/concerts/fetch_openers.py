import json
import os
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime
from typing import Any, Dict, List, Optional

INPUT_JSON = "shows_enriched_clean.json"
OUTPUT_JSON = "shows_with_openers.json"

SETLISTFM_API_KEY = "q3lPBtlMXQDiJj1y2bEj2jYcUycF5sNwhvpY"
HEADERS = {
    "x-api-key": SETLISTFM_API_KEY,
    "Accept": "application/json",
    "User-Agent": "ConcertArchiveEnricher/1.0",
}

SKIP_ACTS = {
    "battery club - rikki rachtman",
}


def clean_tag(val: str) -> str:
    return re.sub(r"\[[^\]]*\]", "", val or "").strip()


def iso_to_sl_date(date_iso: str) -> str:
    dt = datetime.strptime(date_iso.strip(), "%Y-%m-%d")
    return dt.strftime("%d-%m-%Y")


def http_get_json(url: str, params: Dict[str, str], headers: Dict[str, str]) -> Optional[Dict[str, Any]]:
    query = urllib.parse.urlencode(params)
    full_url = f"{url}?{query}"
    req = urllib.request.Request(full_url, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            if resp.status != 200:
                return None
            return json.loads(resp.read().decode("utf-8"))
    except Exception:
        return None


def extract_songs_from_setlist_obj(sl_obj: Dict[str, Any]) -> List[str]:
    songs: List[str] = []
    sets_container = sl_obj.get("sets") or {}
    for s in sets_container.get("set") or []:
        for song in s.get("song") or []:
            name = (song.get("name") or "").strip()
            if not name:
                continue
            info = (song.get("info") or "").strip()
            cover = song.get("cover") or {}
            cover_artist = (cover.get("name") or "").strip()
            parts = [name]
            if cover_artist:
                parts.append(f"[{cover_artist} cover]")
            if info:
                parts.append(f"({info})")
            songs.append(" ".join(parts))
    return songs


def search_setlistfm(artist: str, date_iso: str, city_state: str) -> Optional[Dict[str, Any]]:
    sl_date = iso_to_sl_date(date_iso)
    city_clean = clean_tag(city_state).split(",")[0].strip()

    params: Dict[str, str] = {
        "artistName": artist,
        "date": sl_date,
    }
    if city_clean and "MISSING" not in city_clean.upper() and city_clean.lower() != "florida":
        params["cityName"] = city_clean

    data = http_get_json("https://api.setlist.fm/rest/1.0/search/setlists", params, HEADERS)
    if not data and "cityName" in params:
        params.pop("cityName", None)
        data = http_get_json("https://api.setlist.fm/rest/1.0/search/setlists", params, HEADERS)

    if not data:
        return None

    items = data.get("setlist") or []
    if not items:
        return None

    best = items[0]
    venue_info = best.get("venue") or {}
    city_info = venue_info.get("city") or {}
    state_code = (city_info.get("stateCode") or city_info.get("state") or "").strip()
    matched_loc = ", ".join(
        p for p in [(city_info.get("name") or "").strip(), state_code] if p
    )

    return {
        "artist": artist,
        "matched_artist": ((best.get("artist") or {}).get("name") or artist).strip(),
        "date_iso": date_iso,
        "venue": (venue_info.get("name") or "").strip(),
        "city_state": matched_loc,
        "tour_name": ((best.get("tour") or {}).get("name") or "").strip(),
        "setlistfm_url": (best.get("url") or "").strip(),
        "songs": extract_songs_from_setlist_obj(best),
    }


def search_archive_ween(date_iso: str) -> List[Dict[str, str]]:
    data = http_get_json(
        "https://archive.org/advancedsearch.php",
        {
            "q": f'collection:Ween AND date:"{date_iso}"',
            "fl[]": "identifier,title",
            "output": "json",
            "rows": "5",
        },
        {"User-Agent": "ConcertArchiveEnricher/1.0"},
    )
    if not data:
        return []
    docs = ((data.get("response") or {}).get("docs")) or []
    return [
        {
            "identifier": d.get("identifier", ""),
            "title": d.get("title", ""),
            "url": f"https://archive.org/details/{d.get('identifier', '')}",
        }
        for d in docs
        if d.get("identifier")
    ]


def main():
    script_dir = os.path.dirname(os.path.abspath(__file__))
    input_path = os.path.join(script_dir, INPUT_JSON)
    output_path = os.path.join(script_dir, OUTPUT_JSON)

    if not os.path.exists(input_path):
        print(f"Missing {input_path}")
        return

    with open(input_path, "r", encoding="utf-8") as f:
        records = json.load(f)

    total_opener_queries = 0
    matched_opener_setlists = 0

    for rec in records:
        date_iso = (rec.get("Date_ISO") or "").strip()
        raw_openers = (rec.get("Openers") or "").strip()
        city_state = rec.get("City_State") or ""

        opener_results: List[Dict[str, Any]] = []
        if date_iso and raw_openers:
            acts = [a.strip() for a in re.split(r"[;,]", raw_openers) if a.strip()]
            for act in acts:
                if act.lower() in SKIP_ACTS:
                    opener_results.append({
                        "artist": act,
                        "status": "SKIPPED_NON_SETLIST_ACT",
                        "songs": [],
                    })
                    continue

                total_opener_queries += 1
                match = search_setlistfm(act, date_iso, city_state)
                if match:
                    matched_opener_setlists += 1
                    match["status"] = "MATCHED"
                    if "ween" in act.lower():
                        match["archive_matches"] = search_archive_ween(date_iso)
                    opener_results.append(match)
                else:
                    entry: Dict[str, Any] = {
                        "artist": act,
                        "status": "NO_MATCH",
                        "songs": [],
                    }
                    if "ween" in act.lower():
                        entry["archive_matches"] = search_archive_ween(date_iso)
                    opener_results.append(entry)

                time.sleep(0.55)

        rec["opener_setlists"] = opener_results

    with open(output_path, "w", encoding="utf-8") as f:
        json.dump(records, f, indent=2, ensure_ascii=False)

    print(f"Wrote {output_path}. Opener queries: {total_opener_queries}, Setlists matched: {matched_opener_setlists}")


if __name__ == "__main__":
    main()
