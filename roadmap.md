# Character Trainer — Roadmap

Tracks completed v1 foundations, active pre-deploy/live-key verifications, and planned multi-character and sync milestones.

---

## Current Baseline (2026-12-02)

- **Seed character:** **Kief Firelight** (Forest Gnome · Draconic Sorcerer 5 · Sage · D&D 2024), imported from `../kief` with 52 `kit` entries, 25 `rulings` (confirmed, guidance, and pending), and 62 `nextLevel` choices.
- **Topics:** 7 tactics topics (`action-economy`, `concentration`, `reactions`, `resources`, `companion`, `exploration`, `social`) + 2 character-development topics (`in-character`, `level-up`), filtered per character.
- **Verification:** `npm run check:kief`, `npm test` (mocked OpenRouter), and `npm run validate` verify schema, drift detection, drill validation, quote checking, save recovery, and Worker deploy guard.

---

## Completed Milestones

### Milestone: v1 Core Trainer & Code Review Hardening (2026-12-02)
- **Multi-character schema & Kief importer:** Created `schema/character.schema.json`, `worker/schema.js`, `importers/kief.mjs` (with `--check` drift detection), and `importers/kief.curated.json`.
- **Validated AI drills & grading:** Built `worker/drill.js`, `worker/validate.js`, and `worker/grade.js` enforcing sheet-only kit IDs, slot/SP/Font-of-Magic affordability, ritual casting, pending DM ruling `Ask your DM` flagging, verbatim quote checking, and `nextLevel` legality checks.
- **Accessible web app & sync-ready saves:** Built `web/` with keyboard shortcuts (`A`–`D`, `L`, `V`, `R`, `Enter`), browser TTS/speech recognition with voice confirmation, single-column phone layout, light/dark tokens, strict CSP compliance (`style-src 'self'`), `trainer.v1` append-only event logs (`mergeStores`), and `trainer.v1.recovery` corrupt-save preservation.
- **Cloudflare Worker build & deploy guard:** Built `scripts/build.mjs`, `scripts/dev.mjs` (`127.0.0.1:4174`), `scripts/validate-artifact.mjs`, and `wrangler.jsonc` with `ACCESS_MODE` locking AI routes (`403 access_not_configured`) until explicitly configured.

---

## Active & Pending Verifications (Before First Phone Deploy)

1. **Live OpenRouter smoke test:** Copy `.env.example` to `.env` with `OPENROUTER_API_KEY`, run `npm run dev`, and test one drill per topic (including `in-character`, `level-up`, Option `D` grading, and voice input).
2. **Automated Chrome smoke test:** Enable Chrome remote debugging (`chrome://inspect/#remote-debugging`) and verify the live DOM, modal dialogs, and mobile (`390x844`) layout in Chrome.
3. **Worker access lock decision:** Choose and configure `ACCESS_MODE` (`cloudflare-access` or `passcode` + `TRAINER_PASSCODE`) and Worker secrets before running `wrangler deploy`.

---

## Planned Future Milestones (v2+)

### Multi-Character Expansion
- Add a second character sheet (for example Pippa Licorice from `../kief/pippa-licorice-character-proposal.md` or another party member) under `characters/<id>/character.json` to exercise the character switcher across different classes.

### Cross-Device Progress Sync
- Add optional Cloudflare KV or D1 sync endpoints backed by `mergeStores()` in `web/save.js` so laptop and phone event logs merge conflict-free by `event.id`.

### Sheet Import Helpers & Extended Practice
- Add an optional helper to draft `character.json` from D&D Beyond text/PDF exports for human review.
- Consider an optional multi-turn in-character scene mode if single-turn drills prove too brief.
