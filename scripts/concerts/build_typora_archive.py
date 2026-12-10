import html
import json
import os
import re

INPUT_JSON = "shows_with_openers.json"
OUTPUT_MD = "Concert_Archive.md"
IMAGE_DIR_WIN = r"C:\Users\jon\Desktop\Concert Archive\images"


def esc(val: str) -> str:
    return html.escape((val or "").strip())


def slug_id(show_id: str) -> str:
    return re.sub(r"[^A-Za-z0-9_-]", "", (show_id or "").strip().lower())


def render_song_list(songs: list) -> str:
    if not songs:
        return "<p class=\"empty-setlist\"><em>No setlist logged.</em></p>"
    items = "\n".join(f"      <li>{esc(s)}</li>" for s in songs)
    return f"    <ol class=\"setlist\">\n{items}\n    </ol>"


def render_openers_html(rec: dict) -> str:
    raw_openers = (rec.get("Openers") or "").strip()
    opener_setlists = rec.get("opener_setlists") or []
    if not raw_openers and not opener_setlists:
        return ""

    blocks = []
    if opener_setlists:
        for op in opener_setlists:
            artist = esc(op.get("artist") or "")
            status = op.get("status") or ""
            songs = op.get("songs") or []
            url = (op.get("setlistfm_url") or "").strip()
            link_html = f' — <a href="{esc(url)}">Setlist.fm</a>' if url else ""
            if status == "MATCHED" and songs:
                song_items = "".join(f"<li>{esc(s)}</li>" for s in songs)
                blocks.append(
                    f"<div class=\"opener-block\">"
                    f"<strong>{artist}</strong> ({len(songs)} songs){link_html}"
                    f"<ol class=\"setlist opener-setlist\">{song_items}</ol>"
                    f"</div>"
                )
            elif status == "MATCHED":
                blocks.append(
                    f"<div class=\"opener-block\">"
                    f"<strong>{artist}</strong> <em>(matched, 0 songs logged)</em>{link_html}"
                    f"</div>"
                )
            elif status == "SKIPPED_NON_SETLIST_ACT":
                blocks.append(
                    f"<div class=\"opener-block\">"
                    f"<strong>{artist}</strong> <em>(non-setlist / host act)</em>"
                    f"</div>"
                )
            else:
                blocks.append(
                    f"<div class=\"opener-block\">"
                    f"<strong>{artist}</strong> <em>(no setlist match)</em>"
                    f"</div>"
                )
    else:
        blocks.append(f"<p><strong>Openers:</strong> {esc(raw_openers)}</p>")

    return "    <div class=\"openers-section\">\n      <h4>Openers</h4>\n      " + "\n      ".join(blocks) + "\n    </div>"


def render_links_html(rec: dict) -> str:
    links = []
    sl_url = (rec.get("setlistfm_url") or "").strip()
    ar_url = (rec.get("archive_url") or "").strip()
    if sl_url:
        links.append(f'<a href="{esc(sl_url)}">Setlist.fm</a>')
    if ar_url:
        links.append(f'<a href="{esc(ar_url)}">Internet Archive</a>')
    if rec.get("brownbase_verified"):
        links.append('<span class="badge-verified">Brownbase Verified</span>')
    if not links:
        return ""
    return f'    <p class="show-links"><strong>Sources:</strong> {" · ".join(links)}</p>'


def render_show_card(rec: dict, is_not_sure: bool = False) -> str:
    show_id = esc(rec.get("Show_ID") or "")
    sid_slug = slug_id(rec.get("Show_ID") or "")
    date_iso = esc(rec.get("Date_ISO") or "Date TBD")
    headliner = esc(rec.get("Headliner") or "")
    festival = (rec.get("Show_Or_Festival") or "").strip()
    venue = esc(rec.get("Venue") or "")
    city_state = esc(rec.get("City_State") or "")
    crew = esc(rec.get("Who_Was_There") or "")
    tour = (rec.get("tour_name") or "").strip()
    notes = (rec.get("Notes_And_Flags") or "").strip()
    songs = rec.get("songs") or []

    fest_badge = f' <span class="fest-tag">({esc(festival)})</span>' if festival else ""
    img_path = os.path.join(IMAGE_DIR_WIN, f"{sid_slug}.jpg")
    img_html = (
        f'      <img src="{esc(img_path)}" alt="{headliner} — {date_iso}" '
        f'style="width:160px;height:160px;object-fit:cover;border-radius:6px;" />'
    )

    meta_lines = [
        f"<li><strong>Venue:</strong> {venue} — {city_state}</li>",
        f"<li><strong>Crew:</strong> {crew}</li>",
    ]
    if tour:
        meta_lines.append(f"<li><strong>Tour:</strong> {esc(tour)}</li>")
    if (rec.get("Openers") or "").strip():
        meta_lines.append(f"<li><strong>Openers:</strong> {esc(rec.get('Openers'))}</li>")
    if notes:
        meta_lines.append(f"<li><strong>Notes:</strong> {esc(notes)}</li>")

    card_cls = "show-card not-sure-card" if is_not_sure else "show-card"
    songs_heading = (
        f"Headliner Setlist ({len(songs)} songs)" if songs else "Headliner Setlist"
    )

    return f"""<div class="{card_cls}" id="{sid_slug}">
  <div class="card-header" style="display:flex;justify-content:space-between;align-items:flex-start;gap:16px;">
    <div class="card-meta">
      <div class="card-eyebrow"><code>{show_id}</code> · <strong>{date_iso}</strong></div>
      <h3 style="margin:4px 0 8px 0;">{headliner}{fest_badge}</h3>
      <ul style="margin:0;padding-left:18px;">
        {"".join(meta_lines)}
      </ul>
{render_links_html(rec)}
    </div>
    <div class="card-media" style="flex:0 0 160px;text-align:right;">
{img_html}
    </div>
  </div>
  <div class="card-body" style="margin-top:12px;">
    <h4>{songs_heading}</h4>
{render_song_list(songs)}
{render_openers_html(rec)}
  </div>
</div>

---
"""


def main():
    script_dir = os.path.dirname(os.path.abspath(__file__))
    input_path = os.path.join(script_dir, INPUT_JSON)
    output_path = os.path.join(script_dir, OUTPUT_MD)

    with open(input_path, "r", encoding="utf-8") as f:
        records = json.load(f)

    confirmed = [r for r in records if (r.get("Section") or "").strip() != "Not Sure"]
    not_sure = [r for r in records if (r.get("Section") or "").strip() == "Not Sure"]

    lines = [
        "# Live Show Archive",
        "",
        f"**Confirmed Shows:** {len(confirmed)} · **Not Sure / Unverified:** {len(not_sure)} · **Total:** {len(records)}",
        "",
        "## Confirmed Shows",
        "",
    ]

    for rec in confirmed:
        lines.append(render_show_card(rec, is_not_sure=False))

    lines.extend([
        "## Not Sure & Unverified Shows",
        "",
    ])

    for rec in not_sure:
        lines.append(render_show_card(rec, is_not_sure=True))

    with open(output_path, "w", encoding="utf-8") as f:
        f.write("\n".join(lines))

    print(f"Generated {output_path} ({len(confirmed)} confirmed, {len(not_sure)} not sure).")


if __name__ == "__main__":
    main()