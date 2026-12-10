import csv
import json
import os
import re
from typing import Any, Dict, List

INPUT_JSON = "shows_enriched.json"
OUTPUT_JSON = "shows_enriched_clean.json"
OUTPUT_CSV = "shows_enriched_clean.csv"

HIGH_CONFIDENCE_VENUE_FILLS: Dict[str, str] = {
    "S002": "Joe Louis Arena",
    "S005": "Orlando Arena",
    "S073": "Tabernacle",
}

HIGH_CONFIDENCE_CITY_FILLS: Dict[str, str] = {
    "S021": "Tempe, AZ",
    "S023": "Scottsdale, AZ",
    "S033": "Kansas City, MO",
    "S039": "Los Angeles, CA",
    "S045": "Kansas City, KS",
    "S060": "Durham, NC",
    "S061": "Asheville, NC",
    "S063": "Charlotte, NC",
    "S067": "Asheville, NC",
    "S071": "Asheville, NC",
    "S072": "Asheville, NC",
    "S075": "Asheville, NC",
    "S077": "Asheville, NC",
    "S078": "Asheville, NC",
    "S079": "Asheville, NC",
    "S080": "Asheville, NC",
    "S081": "Asheville, NC",
    "S082": "Asheville, NC",
}

INFERRED_VENUE_FILLS: Dict[str, str] = {
    "S058": "Red Hat Amphitheater [INFERRED]",
    "S059": "The Underground [INFERRED]",
    "S065": "The Underground [INFERRED]",
    "S066": "The Underground [INFERRED]",
    "S068": "PNC Music Pavilion [INFERRED]",
    "S069": "The Underground [INFERRED]",
    "S070": "The Fillmore Charlotte [INFERRED]",
    "S076": "The Underground [INFERRED]",
}

INFERRED_CITY_FILLS: Dict[str, str] = {
    "S058": "Raleigh, NC [INFERRED]",
    "S059": "Charlotte, NC [INFERRED]",
    "S064": "Asheville, NC [INFERRED]",
    "S065": "Charlotte, NC [INFERRED]",
    "S066": "Charlotte, NC [INFERRED]",
    "S068": "Charlotte, NC [INFERRED]",
    "S069": "Charlotte, NC [INFERRED]",
    "S070": "Charlotte, NC [INFERRED]",
    "S076": "Charlotte, NC [INFERRED]",
}

TOUR_NAME_FIXES: Dict[str, str] = {
    "S055": "Now, Not Yet",
    "S066": "I Love You, I'm Trying",
}

GENERIC_VENUE_TOKENS = {
    "theatre", "theater", "pavilion", "amphitheatre", "amphitheater",
    "arena", "center", "centre", "club", "hall", "the", "coliseum",
    "memorial", "veterans", "civic",
}


def append_note(notes: str, addition: str) -> str:
    existing = [p.strip() for p in (notes or "").split(",") if p.strip()]
    if addition and addition not in existing:
        existing.append(addition)
    return ", ".join(existing)


def merge_split_notes(record: Dict[str, Any]) -> Dict[str, Any]:
    """Repair unquoted CSV comma splits that produced 'null' keys in JSON."""
    rec = dict(record)
    extra_fragments = rec.pop("null", None)

    base_notes = (rec.get("Notes_And_Flags") or "").strip()
    fragments: List[str] = []
    if base_notes:
        fragments.append(base_notes)

    if isinstance(extra_fragments, list):
        for item in extra_fragments:
            if item is not None and str(item).strip():
                fragments.append(str(item).strip())
    elif extra_fragments is not None and str(extra_fragments).strip():
        fragments.append(str(extra_fragments).strip())

    rec["Notes_And_Flags"] = ", ".join(fragments)
    return rec


def apply_fixes_and_fills(rec: Dict[str, Any]) -> Dict[str, Any]:
    """Apply tour repairs, note cleanup, and high-confidence / inferred location fills."""
    show_id = (rec.get("Show_ID") or "").strip()

    if show_id == "S002":
        rec["Notes_And_Flags"] = "Venue expanded from 'Joe Louis' [VERIFY]"

    if show_id in TOUR_NAME_FIXES:
        orig_tour = (rec.get("tour_name") or "").strip()
        fixed_tour = TOUR_NAME_FIXES[show_id]
        if orig_tour != fixed_tour:
            rec["tour_name"] = fixed_tour
            rec["Notes_And_Flags"] = append_note(
                rec.get("Notes_And_Flags", ""),
                f"Tour name restored (was '{orig_tour}')",
            )

    orig_venue = (rec.get("Venue") or "").strip()
    orig_city = (rec.get("City_State") or "").strip()

    if "Original_Venue" not in rec:
        rec["Original_Venue"] = orig_venue
    if "Original_City_State" not in rec:
        rec["Original_City_State"] = orig_city

    venue = orig_venue
    city = orig_city

    if show_id in HIGH_CONFIDENCE_VENUE_FILLS and orig_venue != HIGH_CONFIDENCE_VENUE_FILLS[show_id]:
        venue = HIGH_CONFIDENCE_VENUE_FILLS[show_id]
        rec["Notes_And_Flags"] = append_note(
            rec.get("Notes_And_Flags", ""),
            f"Venue filled high-confidence (was '{orig_venue}')",
        )
    elif show_id in INFERRED_VENUE_FILLS and orig_venue != INFERRED_VENUE_FILLS[show_id]:
        venue = INFERRED_VENUE_FILLS[show_id]
        rec["Notes_And_Flags"] = append_note(
            rec.get("Notes_And_Flags", ""),
            f"Venue inferred (was '{orig_venue}')",
        )

    if show_id in HIGH_CONFIDENCE_CITY_FILLS and orig_city != HIGH_CONFIDENCE_CITY_FILLS[show_id]:
        city = HIGH_CONFIDENCE_CITY_FILLS[show_id]
        rec["Notes_And_Flags"] = append_note(
            rec.get("Notes_And_Flags", ""),
            f"City filled high-confidence (was '{orig_city}')",
        )
    elif show_id in INFERRED_CITY_FILLS and orig_city != INFERRED_CITY_FILLS[show_id]:
        city = INFERRED_CITY_FILLS[show_id]
        rec["Notes_And_Flags"] = append_note(
            rec.get("Notes_And_Flags", ""),
            f"City inferred (was '{orig_city}')",
        )

    rec["Venue"] = venue
    rec["City_State"] = city
    return rec


def normalize_word_tokens(text: str) -> List[str]:
    """Strip bracketed tags and apostrophes, then extract alphanumeric tokens."""
    stripped = re.sub(r"\[[^\]]*\]", "", text or "").lower()
    no_apos = re.sub(r"['’]", "", stripped)
    return re.findall(r"[a-z0-9]+", no_apos)


def audit_venue_and_city(rec: Dict[str, Any]) -> Dict[str, Any]:
    """Compare normalized Venue/City_State against matched Setlist.fm URL slug."""
    venue = (rec.get("Venue") or "").strip()
    city = (rec.get("City_State") or "").strip()
    headliner = (rec.get("Headliner") or "").strip()
    section = (rec.get("Section") or "").strip()
    sl_url = (rec.get("setlistfm_url") or "").strip().lower()

    has_inferred = (
        ("[INFERRED]" in venue)
        or ("[INFERRED]" in city)
        or ("[TENTATIVE]" in headliner)
    )
    has_missing = (
        "[MISSING" in venue.upper()
        or "[MISSING" in city.upper()
        or not venue
        or not city
        or section == "Not Sure"
    )

    sl_slug = ""
    m = re.search(r"/\d{4}/([a-z0-9-]+)-[0-9a-f]+\.html$", sl_url)
    if m:
        sl_slug = m.group(1)

    slug_tokens = set(sl_slug.split("-")) if sl_slug else set()
    mismatch_reasons: List[str] = []

    if sl_slug:
        city_part = re.sub(r"\[[^\]]*\]", "", city).split(",")[0].strip()
        city_toks = [t for t in normalize_word_tokens(city_part) if len(t) >= 4]
        if city_toks and not set(city_toks).issubset(slug_tokens):
            mismatch_reasons.append(f"City '{city}' not in slug '{sl_slug}'")

        venue_clean = re.sub(r"\[[^\]]*\]", "", venue).strip()
        v_toks = [
            t for t in normalize_word_tokens(venue_clean)
            if len(t) >= 5 and t not in GENERIC_VENUE_TOKENS
        ]
        alias_ok = (
            ("underground" in venue_clean.lower() and "fillmore" in slug_tokens)
            or ("dpac" in venue_clean.lower() and "carolina" in slug_tokens)
            or ("neighborhood" in venue_clean.lower() and "visulite" in slug_tokens)
            or ("tcc" in venue_clean.lower() and "tcc" in slug_tokens)
            or ("gibsons" in "".join(normalize_word_tokens(venue_clean)) and "gibsons" in slug_tokens)
            or ("schottenstein" in venue_clean.lower() and "value" in slug_tokens and "city" in slug_tokens)
            or ("state" in venue_clean.lower() and "fair" in slug_tokens and "coliseum" in slug_tokens)
            or ("civic" in venue_clean.lower() and "us" in slug_tokens and "cellular" in slug_tokens)
        )
        if v_toks and not alias_ok and not set(v_toks).issubset(slug_tokens):
            mismatch_reasons.append(f"Venue '{venue}' not in slug '{sl_slug}'")

    if mismatch_reasons:
        audit_status = "MISMATCH_REVIEW"
    elif has_inferred or has_missing:
        audit_status = "INFERRED_OR_MISSING"
    elif sl_url:
        audit_status = "MATCHED_OK"
    else:
        audit_status = "NO_SETLIST_MATCH"

    return {
        "audit_status": audit_status,
        "setlistfm_slug": sl_slug,
        "mismatch_reasons": mismatch_reasons,
    }


def main():
    if not os.path.exists(INPUT_JSON):
        print(f"Missing {INPUT_JSON}")
        return

    with open(INPUT_JSON, mode="r", encoding="utf-8") as f:
        raw_records = json.load(f)

    cleaned: List[Dict[str, Any]] = []
    for raw in raw_records:
        rec = merge_split_notes(raw)
        rec = apply_fixes_and_fills(rec)
        rec["venue_audit"] = audit_venue_and_city(rec)
        cleaned.append(rec)

    with open(OUTPUT_JSON, mode="w", encoding="utf-8") as f:
        json.dump(cleaned, f, indent=2, ensure_ascii=False)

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
        "tour_name",
        "setlistfm_url",
        "archive_url",
        "Song_Count",
        "Audit_Status",
        "Mismatch_Reasons",
        "Notes_And_Flags",
    ]
    with open(OUTPUT_CSV, mode="w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        for rec in cleaned:
            va = rec.get("venue_audit") or {}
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
                "tour_name": rec.get("tour_name", ""),
                "setlistfm_url": rec.get("setlistfm_url", ""),
                "archive_url": rec.get("archive_url", ""),
                "Song_Count": len(rec.get("songs") or []),
                "Audit_Status": va.get("audit_status", ""),
                "Mismatch_Reasons": " | ".join(va.get("mismatch_reasons") or []),
                "Notes_And_Flags": rec.get("Notes_And_Flags", ""),
            })

    counts: Dict[str, int] = {}
    for rec in cleaned:
        st = rec["venue_audit"]["audit_status"]
        counts[st] = counts.get(st, 0) + 1

    print(f"Wrote {OUTPUT_JSON} and {OUTPUT_CSV} ({len(cleaned)} records).")
    print("Audit breakdown:", counts)
    print("\nRecords still flagged MISMATCH_REVIEW:")
    for rec in cleaned:
        va = rec["venue_audit"]
        if va["audit_status"] == "MISMATCH_REVIEW":
            print(f"  - {rec['Show_ID']} ({rec['Date_ISO']}) {rec['Headliner']}: {', '.join(va['mismatch_reasons'])}")


if __name__ == "__main__":
    main()