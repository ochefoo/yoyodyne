# Journal Entry Template (`src/sites/ochenas/journal/<slug>.md`)

Use Journal entries for fresh brain-dumps, option comparisons, trade-off logs, and in-progress updates while ideas are hot. Each entry can be tagged with **any combination** of `Property`, `Physical`, `Digital`, and `Human`, and can connect to **zero, one, or multiple** distilled project pages via `projects: [...]`.

Copy everything below the horizontal rule into:
`src/sites/ochenas/journal/<your-slug>.md`

---

```markdown
---
title: "Working Title of the Journal Entry or Decision"
date: 2026-12-13
dateString: "2026-12-13"
pillars:                        # Any combination of Property | Physical | Digital | Human
  - Property
  - Physical
pinned: false                   # Set true to feature in the top editorial spotlight on /journal/
projects:                       # Optional list of project slugs from src/sites/ochenas/projects/*.md
  - werkstatt-3d
  - camp-silvia
thumb: /assets/images/ochenas/projects/werkstatt-thumb.svg
hero: ""                        # Optional hero photo at top of this journal entry
heroCaption: ""
summary: "One-sentence summary shown on /journal/ cards and in linked Project decision logs."
relatedLabel: "werkstatt.ochenas.com"
relatedUrl: "https://werkstatt.ochenas.com/"
---
Capture the context, options on the table, and what you decided here.

You can also use the same `{% figure %}`, `{% figurePair %}`, and `{% callout %}` shortcodes or standard Markdown images—all images automatically zoom on click.
```
