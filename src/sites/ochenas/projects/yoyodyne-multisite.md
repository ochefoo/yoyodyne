---
order: 6
title: "Yoyodyne Multisite"
domainLabel: "ochenas.com · Yoyodyne"
channel: hub
status: Active
updated: "Dec 2026"
pageLayout: editorial
pillars:
  - Digital
liveUrl: "https://ochenas.com/"
liveLabel: "Open Hub"
thumb: /assets/images/ochenas/projects/yoyodyne-thumb.svg
hero: /assets/images/ochenas/projects/yoyodyne-hero.svg
heroCaption: "Single-repo static pipeline — Eleventy v3 + shared tokens.css deployed to Cloudflare Workers serving six custom domains."
summary: "One unified static build and shared design system serving six custom domains with zero bloat."
specs:
  - label: "Generator"
    value: "Eleventy v3"
  - label: "Hosting"
    value: "Cloudflare Workers"
  - label: "Domains"
    value: "6 Custom Sites"
  - label: "Design System"
    value: "1 Shared tokens.css"
---
## Six Sites, One Architecture, Zero Framework Drag

Most personal web ecosystems splinter over time—one WordPress install here, a React boilerplate there, five outdated lockfiles, and inconsistent typography everywhere. **Yoyodyne Multisite** takes the opposite route: a single Eleventy v3 repository and one shared token stylesheet (`tokens.css`) deployed to Cloudflare Workers, routing six custom domains at the edge.

{% callout "Non-Overlapping Palette Rule", "Each property earns a distinct, locked color palette—Warm Chalk for the Hub, 70s Orange for WKRP, Stage Purple/Magenta for Concerts, Blueprint Blue for Werkstatt, Deep Hickory for Coachwright RV, and Appalachian Pine for Camp Silvia—so switching domains feels intentional without duplicating CSS architecture." %}

## Key Architectural Decisions

- **Static-First Speed:** Pure HTML, CSS, and tiny vanilla JS islands—sub-second builds and instant page loads without heavy runtime bundles.
- **Build-Time Privacy Where Needed:** Career case studies under `/work/` encrypt at build time with PBKDF2-SHA256 + AES-256-GCM and unlock seamlessly via a session-persistent Warm Chalk popup modal.
- **Brain-Dump to Distilled Project Flow:** Raw observations and trade-offs land fast in `/journal/`, then condense over time into structured Markdown project pages under `/projects/` that automatically link back to their underlying journal entries.
