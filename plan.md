# Character Trainer — plan (Kief first, any character later)

> [!NOTE]
> **Status (2026-12-02):** v1 is implemented and verified (`npm run check:kief`, `npm test`, `npm run validate`). See [README.md](README.md), [roadmap.md](roadmap.md), and [docs/architecture.md](docs/architecture.md) for current docs; this file preserves the initial design decisions.

## Decisions you made

| # | Decision |
|---|---|
| 1 | Main job: **turn and tactics drills**. Pick the right action, spell, or reaction. |
| 2 | Drills are **AI-generated from the character sheet**, so they work for any character. |
| 3 | Characters live as **one JSON file each in the repo**. Kief's file is built from `../kief`. |
| 4 | Answer format matches Closer: **A–C authored by the AI, D for your own answer**. The AI grades D. |
| 5 | Rules: the AI works only from the **sheet plus DM rulings**. The server **rejects options that use abilities not on the sheet**. Rulings that are the DM's call get the label **"ask your DM"** and are not graded. |
| 6 | Practice: **pick a topic** each time, plus **weak-skill tracking** and a **Review my weak spots** button. |
| 7 | Character development in v1 adds two topics: **Level-up** and **In character**. |
| 8 | In-character answers are graded on how well they **fit the sheet's personality, bonds, and flaws**. |
| 9 | Level-up picks are graded **against the goals and party gaps in the sheet**. They are also **rules-checked** to confirm the pick is allowed. |
| 10 | Stack: **same as Closer**. Zero-dependency Node, a local server, and OpenRouter. It also builds a **Cloudflare Worker** for phone use. |
| 11 | The Worker gets built now. **How it is locked gets decided before the first deploy.** |
| 12 | Controls: **A–D keys, Listen (read aloud), voice answers, and a big-tap phone layout.** |
| 13 | Progress is **saved per browser**. The save format is designed so syncing can be added later. |
| 14 | Kief's JSON is **rebuilt by an import script from `../kief`, with a drift check** (same pattern as kief-site). |

## Architecture

```mermaid
flowchart LR
  K["../kief notes + rules-arbitration.md + spell-reference.json"] -->|"npm run import:kief"| J["characters/kief/character.json"]
  O["characters/other/character.json (hand-written)"] --> B
  J --> B["build: validate schema, bundle all characters"]
  B --> S["Local server / Worker"]
  S -->|"sheet + topic + weak skills"| AI["OpenRouter"]
  AI -->|"drill JSON"| V["Drill validator"]
  V -->|"valid, shuffled"| W["Web app"]
  W -->|"A–D or own answer"| S
  W --> L["localStorage: per-character progress"]
```

### Character file (`characters/<id>/character.json`)
One schema covers every character. Its sections:

- identity
- class and level
- ability scores, saves, and skills
- HP, AC, and speed
- spellcasting: DC, attack bonus, slots, cantrips, prepared, and always-prepared spells
- resources: Sorcery Points, Innate Sorcery, and so on
- features and metamagic
- **companions** (Mr. Big as a 2024 Cat stat block)
- **personality**: traits, ideals, bonds, flaws, and voice
- **goals** and **party gaps**
- **campaign tone**: Sugar & Shadow
- **rulings**, each marked `confirmed` or `dm-call`
- **nextLevel**: the choices allowed at the next level, used for the level-up legality check
- **sources** with SHA-256 fingerprints

Every spell, feature, and companion action has a stable ID. The drill validator checks options against those IDs.

To add a character, drop in a JSON file. The build validates it and reports each problem in plain language. A character switcher sits in the header and remembers the last one you used.

### Kief importer (`importers/kief.mjs`)
- Reads the canonical files in `../kief` (character record, rulings, spell reference, playbook, update-plan for level 6).
- Fields that can't be parsed from markdown come from a small curated file, `importers/kief.curated.json`. kief-site handles this the same way.
- `--check` fails on drift between the sources and the built JSON. It never writes files.

### Drills
- **Topics:**
  1. Action economy
  2. Concentration
  3. Reactions
  4. Slots and Sorcery Points
  5. Companion
  6. Exploration and utility
  7. Social
  8. In character
  9. Level-up
- **Skill tags:** each topic has a fixed set of tags, such as `concentration.drop-vs-keep` or `reaction.counterspell-timing`. Tags drive weak-skill tracking.
- **Drill shape:**
  - the scenario
  - the current situation (HP, slots, concentration, positions)
  - the question
  - three options, each with the abilities it uses, a quality rating (best, tempting, or poor), an explanation, and a repair
  - skill tags
  - an optional `dmCall`
- **Server checks:**
  - exactly 3 options with one best, one tempting, and one poor
  - only abilities that are on the sheet
  - slot and resource costs the situation can afford
  - option positions shuffled on the server
  - one retry, then a clear error
- **Your own answer (D):** the AI grades it the same way. It quotes your words, and the server drops any quote you didn't actually write. DM-call topics get "ask your DM" and no grade.
- **Retry this drill** lets you try again. Ordinary misses never end a session.

### Progress and saves
- One localStorage key, `trainer.v1`, holds data for each character.
- Results are stored as an **append-only event log**, with an ID and timestamp on every event. Later sync can then merge logs without conflicts.
- Weak-skill scores are recomputed from the last N results for each tag.
- Export and import a JSON backup. Erase the current character's data or all data. Corrupt saves are kept in a recovery slot.

### Accessibility
- Keys:
  - **A–D** to answer
  - **Enter** to continue
  - **R** to retry
  - **L** to Listen, which reads the drill aloud using browser speech
- Voice answers through browser speech recognition. Say "B", or say your own answer. The text appears in the box so you can confirm before sending.
- Tap targets of at least 44px, one column on phones, and a large-text toggle. Reduced motion is respected. There are no timers.

### Server and Worker
- `npm run dev` serves on **127.0.0.1:4174**, so it doesn't clash with Closer's port 4173. It accepts loopback addresses only.
- `npm run build` writes `dist/server/index.js`, a self-contained Worker. `wrangler.jsonc` is included but **not deployed**.
- **Deploy guard:** the Worker rejects AI routes unless an `ACCESS_MODE` secret is set. A deploy before you choose a lock therefore can't spend your key.
- The model selector and the server-side key work the same as in Closer (`.env`, `.env.local`).

## Files to create
```
package.json  README.md  AGENTS.md  .gitignore  .env.example  wrangler.jsonc
schema/character.schema.json
characters/kief/character.json
importers/kief.mjs  importers/kief.curated.json
worker/{index,drill,validate,grade,characters,openrouter,topics}.js
web/{index.html,app.js,save.js,voice.js,style.css}
scripts/{build,dev,env,validate-artifact}.mjs
tests/{schema,importer,drill,grade,save,server}.test.mjs
```

## Verification
- `npm test` uses mocked OpenRouter calls and covers:
  - schema errors
  - importer drift
  - the drill validator (unknown ability, wrong option count, unaffordable slot, missing DM flag)
  - grading quote checks
  - save migration and corrupt-save recovery
  - provider failures
  - the Worker deploy guard
- `npm run import:kief -- --check` passes against the current `../kief`.
- A manual smoke test with a real key: one drill from each topic, plus a custom answer and a voice answer.

## Out of scope for v1
- Live AI roleplay chat
- Sync
- Deployment
- A PDF or D&D Beyond importer
- Any commit (I won't stage or commit unless you ask)

> [!IMPORTANT]
> Open item: the Worker lock method (Cloudflare Access, a passcode, or something else). This blocks the first deploy, not the build.
