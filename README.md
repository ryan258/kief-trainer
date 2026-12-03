# Character Trainer (D&D 5.5e)

A single-user turn, tactics, and character-development drill studio for D&D 5.5e (2024). Ships first with **Kief Firelight** (Forest Gnome Draconic Sorcerer 5, Candy Land campaign) and supports adding or switching between any number of characters via validated JSON sheets.

## Play locally

Requires Node.js 20+. No npm packages to install.

1. Copy `.env.example` to `.env` and add `OPENROUTER_API_KEY=...` (or paste a tab-only key inside the web app's **Model** dialog).
2. Start the local server:

```sh
npm run dev
```

3. Open http://127.0.0.1:4174 (or `npm run dev -- 4175` to pick another port). The server binds only to `127.0.0.1` and enforces loopback same-origin checks.

## Topics & practice modes

- **Tactics:** Action economy, Concentration, Reactions, Slots & resources, Companion, Exploration & utility, Social. Topics filter automatically to match each character's sheet.
- **Character development:**
  - **In character:** Graded against the sheet's personality traits, ideals, bonds, flaws, and voice.
  - **Level-up:** Graded against the sheet's goals and party gaps, and rules-checked against `nextLevel` limits and balances.
- **Visual system diagrams & scannable drills:** Character-driven system diagrams for every topic (inline on landing, via the header **Systems** tabbed modal, and via the collapsible live **System map** drawer during drills), live HP/slot/resource **Situation board**, **Move breakdown** chips on options and feedback, and a tabbed **Sheet & rulings** modal with grouped kit cards and rulings accordions.
- **Weak-skill tracking:** Results save per character in `localStorage` (`trainer.v1`) as an append-only event log with JSON export/import and corrupt-save recovery (`trainer.v1.recovery`). Use **Review my weak spots** to target topics with low recent scores.
- **Controls & Listen voice:** `A`–`C` to pick an option, `D` to write your own answer, `L` to listen (uses OpenRouter `heygen/heygen-voice-1-turbo:free` across 24 selectable voices via **Voice**, with offline Browser speech fallback), `V` to speak an answer (confirm choices before sending), `M` to toggle the live system map during a drill, `R` to retry, `Enter` for the next drill. Optional `OPENROUTER_VOICE_API_KEY` overrides `OPENROUTER_API_KEY` for audio requests.

## Rules & DM-call safety

The server validates every generated drill and custom-answer grade against the character's sheet:
- Unknown spells, features, or unaffordable spell slots/resources are rejected before reaching the browser (including Font of Magic slot/SP conversions and ritual casting).
- Combinations touching a `pending` ruling (such as Careful Spell + Web, Dragon's Breath via familiar, or Chromatic Orb's 50 GP diamond) are labeled **Ask your DM** and excluded from weak-skill penalties.

## Adding or updating characters

- **Kief:** Rebuilt from `../kief` using:
  ```sh
  npm run import:kief
  npm run check:kief
  ```
- **Other characters:** Add `characters/<id>/character.json` matching [schema/character.schema.json](schema/character.schema.json). See [docs/adding-characters.md](docs/adding-characters.md) for the full guide.

## Before deploying to Cloudflare Workers

`npm run build` outputs a self-contained ESM Worker at `dist/server/index.js` using [wrangler.jsonc](wrangler.jsonc). By default, **AI routes return 403 (`access_not_configured`)** when deployed without `LOCAL_DEV=true`, so an accidental early deploy cannot spend your OpenRouter key. Configure `ACCESS_MODE` (`cloudflare-access` or `passcode` with `TRAINER_PASSCODE`) and `OPENROUTER_API_KEY` as Worker secrets before deploying.

## Documentation & verification

- [docs/architecture.md](docs/architecture.md) — Bundler rules, validation pipeline, persistence format, and API routes.
- [docs/adding-characters.md](docs/adding-characters.md) — Schema walkthrough for adding characters.
- [roadmap.md](roadmap.md) — Current baseline, completed milestones, and planned work.
- [AGENTS.md](AGENTS.md) — Operator rules and commands.

```sh
npm run check:kief
npm test
npm run validate
```
