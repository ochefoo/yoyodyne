# Project Authoring Template (`src/sites/ochenas/projects/<slug>.md`)

Copy everything below the horizontal rule into a new file at:
`src/sites/ochenas/projects/<your-slug>.md`

Store images for the project under:
`src/assets/images/ochenas/projects/<your-slug>/`

### Available `pageLayout` Options
- `editorial` *(default)* — Full-width 16:9 hero banner + specs strip + clean `68ch` reading column. Best for essays, archives, and software architecture notes.
- `build-log` — Split top header (specs & summary left, hero visual right) + milestone sections. Best for physical builds, workshop fabrication, and RV systems.
- `visual-essay` — Wider `64rem` photo-first canvas with big hero framing and gallery spacing. Best for land stewardship, live photography, and visual retrospectives.

### Available `channel` Accent Options
`hub` (Warm Chalk) · `wkrp` (`#FF7A1A`) · `concerts` (`#A855F7`) · `werkstatt` (`#3B82F6`) · `coachwright` (Deep Hickory) · `campsilvia` (Appalachian Pine)

### Bi-Directional Journal Linking
Any Journal entry in `src/sites/ochenas/journal/*.md` with `<your-slug>` listed under `projects: [...]` (or `project: <your-slug>`) in its frontmatter will automatically appear in the **Decision Log & Related Journal Notes** section at the bottom of this project page—and will link back up to this project page.

---

```markdown
---
order: 7
title: "Your Project Title"
domainLabel: "ochenas.com · Build"
channel: hub
status: Active                  # Active | Ongoing | Completed | Archived
updated: "Dec 2026"
pageLayout: build-log           # editorial | build-log | visual-essay
pillars:
  - Physical                    # Human | Physical | Digital | Property
  - Property
liveUrl: ""                     # Optional external URL (omit or leave blank if none)
liveLabel: "Visit Site"
thumb: /assets/images/ochenas/projects/<your-slug>/thumb.jpg
hero: /assets/images/ochenas/projects/<your-slug>/hero.jpg
heroCaption: "One-line caption describing the hero image."
summary: "Concise 1–2 sentence summary shown on /projects/ cards and in Omnisearch."
specs:
  - label: "Location"
    value: "Ellenboro, NC"
  - label: "Timeline"
    value: "2026 – Present"
  - label: "Materials / Stack"
    value: "Key materials or tools"
  - label: "Status"
    value: "In Progress"
---
## Overview & Goal

Write your distilled narrative here in clean Markdown. Standard Markdown images (`![Alt text](/assets/images/...)`) are automatically styled and click-to-zoom enabled.

## Inline Image Shortcodes

Single figure (`default`, `wide`, `left`, `right`, or `light` background):
{% figure "/assets/images/ochenas/projects/<your-slug>/detail-01.jpg", "Caption for your inline photo.", "wide" %}

Floated image wrapped by text:
{% figure "/assets/images/ochenas/projects/<your-slug>/detail-02.jpg", "Right-floated detail photo.", "right" %}

Side-by-side 2-up (or 3-up by passing a 5th & 6th argument):
{% figurePair "/assets/images/ochenas/projects/<your-slug>/before.jpg", "Before state.", "/assets/images/ochenas/projects/<your-slug>/after.jpg", "After state." %}

Callout box:
{% callout "Key Takeaway", "Highlight a trade-off, measurement, or lesson learned." %}
```
