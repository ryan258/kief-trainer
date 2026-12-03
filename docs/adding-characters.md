# Adding Characters

Character Trainer supports any D&D 2014 or 2024 character by dropping a validated JSON sheet at `characters/<id>/character.json`.

## 1. Create the character file

Create `characters/<id>/character.json` matching [schema/character.schema.json](../schema/character.schema.json). Required top-level sections:

- **Identity & build:** `schemaVersion` (`1`), `id` (lowercase slug, matches directory name cleanly), `name`, `summary`, `edition` (`"2014"` or `"2024"`), `level`, `classes`, `species`, `background`.
- **Stats:** `abilities`, `saves`, `proficiencyBonus`, `skills`, `traits`, `combat` (`hp`, `ac`, `initiative`, `speed`, optional `hitDice`, `notes`).
- **Magic & resources:**
  - `spellcasting` (optional — omit for non-casters like a Fighter or Barbarian).
  - `resources` (e.g., Sorcery Points, Second Wind, Action Surge, Ki/Focus Points) with `id`, `name`, `max`, `recharge`.
- **Kit (`kit`):** Every spell, cantrip, class feature, metamagic, standard combat action, companion action, or item gets a unique `id` matching `^[a-z]+\.[a-z0-9.-]+$` (for example `spell.shield`, `feature.second-wind`, `action.dodge`, `companion.mr-big.hide`).
  - Use `costs`, `freeUse`, `spendsSlot`, `grantsSlot`, `gains`, `concentration`, and `ritual` so the drill validator can simulate affordability accurately.
- **Companions (`companions`):** Empty array `[]` if none; otherwise list `id`, `name`, `summary`, `stats`, `notes` (and add matching `kind: "companion"` entries to `kit`).
- **Roleplay & development:** `personality` (`traits`, `ideals`, `bonds`, `flaws`, optional `voice`, `backstory`), `goals`, `partyGaps`, `campaign` (`name`, `tone`, `premise`).
- **DM rulings (`rulings`):** Array of `{ id, topic, status, text, triggers? }`.
  - `status`: `"confirmed"`, `"guidance"`, or `"pending"`.
  - `triggers`: list of `kit` ID combinations (for example `[["metamagic.careful", "spell.web"]]`). When an option or custom answer uses any matching set for a `pending` ruling, the trainer flags it as **Ask your DM** and excludes it from weak-skill penalties.
- **Level-up (`nextLevel`, optional):** Define `level` (`character.level + 1`), `gains`, `rules`, `choices` (`levelup.*` IDs), `limits` (max picks per `kind`), and optional `balances` (`add` minus `remove` bounds).
- **Sources (`sources`):** `[]` for hand-authored sheets, or `{ path, sha256 }` records for imported characters.

## 2. Topic filtering & visual diagrams are automatic

`worker/topics.js` shows topics dynamically per character:
- `concentration` appears only if `kit` has at least one `concentration: true` entry.
- `reactions` appears only if `kit` has at least one `casting: "reaction"` entry.
- `resources` appears only if `spellcasting` is present or `resources.length > 0`.
- `companion` appears only if `companions.length > 0`.
- `level-up` appears only if `nextLevel` is present.

`web/diagrams.js` also generates all topic system diagrams, live HP/slot/resource situation boards, move-flow chips, and grouped **Sheet** kit cards directly from `character.json` (and handles non-casters and companion-less characters gracefully). Two optional text conventions enrich those layouts:
- Include `Job: ...` and `Caution: ...` in `kit[].summary` so **Sheet** kit cards and reaction/metamagic diagrams highlight tactical purpose and warnings separately from mechanics.
- Include a `Signals: <cue>=<meaning>; ...` entry in `companions[].notes` to render a silent-signal grid in the companion diagram.

## 3. Validate and build

```sh
npm run build
npm test
npm run validate
```

`npm run build` runs `validateCharacter()` on every `characters/*/character.json` file, fails with plain-language error messages on any schema or cross-reference mistake, and bundles all valid characters into `dist/server/index.js` so they appear in the header **Character** switcher.

For Kief Firelight specifically, do not hand-edit `characters/kief/character.json`; update `../kief` or `importers/kief.curated.json` and run `npm run import:kief`.
