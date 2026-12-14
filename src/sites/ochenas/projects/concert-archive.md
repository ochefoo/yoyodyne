---
order: 4
title: "Ochenas Concert Archive"
domainLabel: "concerts.ochenas.com"
channel: concerts
status: Ongoing
updated: "Dec 2026"
pageLayout: visual-essay
pillars:
  - Human
  - Digital
liveUrl: "https://concerts.ochenas.com/"
liveLabel: "Open Concert Archive"
thumb: /assets/images/ochenas/projects/concerts-thumb.svg
hero: /assets/images/ochenas/projects/concerts-hero.svg
heroCaption: "Four decades of live shows from the Pontiac Silverdome to The Orange Peel — mapped by decade, venue, and full setlist."
eleventyComputed:
  summary: "Personal {{ concerts.counts.firstYear }}–{{ concerts.counts.lastYear }} gigography spanning {{ concerts.counts.totalShows }} shows, {{ concerts.counts.uniqueVenues }} venues, {{ concerts.counts.uniqueCities }} cities, and {{ concerts.counts.totalLoggedSongs }} logged setlist songs."
  specs:
    - label: "Shows Logged"
      value: "{{ concerts.counts.totalShows }} Concerts"
    - label: "Span"
      value: "{{ concerts.counts.firstYear }} – {{ concerts.counts.lastYear }}"
    - label: "Venues / Cities"
      value: "{{ concerts.counts.uniqueVenues }} / {{ concerts.counts.uniqueCities }}"
    - label: "Setlist Songs"
      value: "{{ concerts.counts.totalLoggedSongs }} Tracks"
---
## Turning Old Ticket Stubs Into a Living Timeline

Every live show leaves fragments behind—a faded ticket stub, a half-remembered opening band, or one song that still gives you goosebumps thirty years later. The **Ochenas Concert Archive** stitches **{{ concerts.counts.totalShows }} shows** across **{{ concerts.counts.uniqueVenues }} venues** and **{{ concerts.counts.uniqueCities }} cities** into a single searchable gigography.

{% figure "/assets/images/ochenas/projects/concerts-thumb.svg", "Club Stage & Ticket Stub visual language — purple/magenta stage lighting tokens scoped strictly to concerts.ochenas.com.", "wide" %}

## Built for Memory & Discovery

- **Decade & Venue Rollups:** Jump straight into 1980s stadium nights, 1990s club runs, or recent Western North Carolina sets at The Orange Peel.
- **Slide-Over Show Drawer:** Inspect headliners, openers, festival bills, and **{{ concerts.counts.totalLoggedSongs }} logged songs** without losing your scroll position.
- **Cross-Archive Omnisearch:** Every venue, city, band, and tour is indexed directly in the main `ochenas.com` hub search bar.
