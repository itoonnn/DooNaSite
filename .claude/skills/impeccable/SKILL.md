---
name: impeccable
description: Use when designing, critiquing, auditing, polishing or otherwise improving DooNaSite's frontend UI (login, foreman mobile flow, chief dashboard, forms, empty and error states), including accessibility, responsive behaviour, typography, colour, UX copy and i18n layout. Not for backend-only work.
---

# Impeccable (DooNaSite entry point)

The full skill lives at `.agents/skills/impeccable/` because its scripts use that path. Read `.agents/skills/impeccable/SKILL.md` and follow it, running its scripts from the repo root.

Project rules that take precedence over the skill's defaults:

- DooNaSite already has a committed brand (colours, IBM Plex Sans Thai, 48 px touch targets, status = text + icon + colour) in `BUILD_PROMPT.md`. Treat it as "existing brand": skip the palette script and preserve the identity.
- When the skill asks for `PRODUCT.md` / `DESIGN.md`, derive them from `PRD.md` and the CI section of `BUILD_PROMPT.md`, and show the user before saving.
- The update check is disabled in `.impeccable/config.json`. Do not run `npx impeccable update` or install hooks (`hook-admin`) without the user's approval.
