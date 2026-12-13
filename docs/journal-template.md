# Journal Entry Template (`src/sites/ochenas/journal/<slug>.md`)

Use Journal entries for fresh brain-dumps, option comparisons, trade-off logs, and in-progress updates while ideas are hot. As notes stack up around a topic, condense them into a dedicated project page under `src/sites/ochenas/projects/<project-slug>.md` and point these entries at it via `project: <project-slug>`.

Copy everything below the horizontal rule into:
`src/sites/ochenas/journal/<your-slug>.md`

---

```markdown
---
title: "Working Title of the Field Note or Decision"
date: 2026-12-13
dateString: "2026-12-13"
category: Property              # Property | Physical | Digital | Human
pinned: false                   # Set true to feature in the top editorial spotlight on /journal/
project: werkstatt-3d           # Optional slug matching src/sites/ochenas/projects/<slug>.md
thumb: /assets/images/ochenas/projects/werkstatt-thumb.svg
hero: ""                        # Optional hero photo at top of this journal entry
heroCaption: ""
summary: "One-sentence summary shown on /journal/ cards and in the linked Project decision log."
relatedLabel: "werkstatt.ochenas.com"
relatedUrl: "https://werkstatt.ochenas.com/"
---
Capture the context, options on the table, and what you decided here.

You can also use the same `{% figure %}`, `{% figurePair %}`, and `{% callout %}` shortcodes or standard Markdown images—all images automatically zoom on click.
```
