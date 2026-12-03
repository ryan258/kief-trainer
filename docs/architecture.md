# Architecture

Character Trainer is a zero-dependency Node.js + Cloudflare Worker application for D&D 5.5e (2024) tactical and character-development drills, adapted from the architecture of `../closer`.

## Repository layout

- `schema/character.schema.json` — Canonical character JSON schema (`schemaVersion: 1`).
- `worker/schema.js` — Subset JSON Schema validator + cross-reference checks (`validateCharacter`, `crossCheck`), executed at import/build time.
- `importers/` — `kief.mjs` and `kief.curated.json` rebuild `characters/kief/character.json` from `../kief` with SHA-256 drift checking (`--check`).
- `characters/<id>/character.json` — One validated JSON file per playable character.
- `worker/` — Runtime modules concatenated into `dist/server/index.js`:
  - `topics.js` — 9 topics (7 tactics, `in-character`, `level-up`) and fixed `skillTags`.
  - `characters.js` — Character lookup, client projection, and prompt context shaping (`sheetPromptContext`).
  - `validate.js` — Server-side drill verification (`validateSituation`, `validateOptionAffordability`, `validateLevelUpPicks`, `matchingPendingRulings`, `validateDrill`).
  - `drill.js` — OpenRouter JSON Schema + prompt builder (`generateDrill`, with 1 automatic validation retry).
  - `grade.js` — Custom answer D parsing, prompt builder, verbatim quote verification, pending-ruling `dm-call` enforcement, ritual/affordability check, and `level-up` legality check (`cleanGradeResult`).
  - `openrouter.js` — Access control (`assertAccessAllowed`), key/model allowlist (`resolveAI`, `serverKeyAllowsModel`), voice key resolution (`resolveSpeechKey`, `SPEECH_VOICES`, `wavFromPcm`), per-visitor rate limiting, AI token limits (`DRILL_TOKEN_LIMIT = 16000`, `GRADE_TOKEN_LIMIT = 12000`), and `structuredCompletion` (90s timeout).
  - `models.js` — Cached OpenRouter model catalog (`getModelCatalog`).
  - `index.js` — Worker `fetch` router, security headers / strict CSP, and `/* BUNDLED_ASSETS */` marker.
- `web/` — Vanilla HTML/CSS/ESM client bundled into `CLIENT` in `dist/server/index.js`:
  - `save.js` — `trainer.v1` append-only event log, `mergeStores`, `computeSkillStats`, `pickWeakSpotTarget`, `loadStoreSafe` (`trainer.v1.recovery`), and JSON export/import.
  - `voice.js` — Browser `speechSynthesis` (`speakDrillText`) and `SpeechRecognition` (`startVoiceCapture`, `parseVoiceTranscript`).
  - `diagrams.js` — Character-driven SVG/CSS system diagrams for all 9 topics (`renderSystemDiagram`), live **Situation board** (`renderSituationBoard`), **Move breakdown** chips (`renderMoveFlow`), `formatKitSummaryParts`, and tabbed system switcher (`renderSystemTabs`) with zero inline styles.
  - `app.js`, `index.html`, `style.css` — Accessible single-page UI, native `<dialog closedby="any">` modals with Safari pointer fallback, **Voice** selector modal with audio preview, wide tabbed **Systems** and **Sheet & rulings** modals (`role="tablist"`, `hidden="until-found"`, native `<details>` accordions), live situation board, move-flow chips, collapsible in-drill system map drawer (`M`), keyboard shortcuts, and responsive phone layout.
- `scripts/` — `build.mjs`, `dev.mjs` (loopback `127.0.0.1:4174`), `env.mjs`, `preview.mjs`, `validate-artifact.mjs`.
- `tests/` — `node:test` suites (`schema`, `importer`, `drill`, `grade`, `save`, `diagrams`, `server`) using mocked OpenRouter responses.

## Bundler rules

`scripts/build.mjs` validates every `characters/*/character.json` file against `schema/character.schema.json`, then concatenates `worker/{topics,models,openrouter,characters,validate,drill,grade}.js` + `worker/index.js` into `dist/server/index.js`, and concatenates `web/{save,voice,diagrams,app}.js` into `CLIENT`:

1. Keep top-level `const`/`let`/`function`/`class` identifiers unique across all `worker/*.js` files and across all `web/*.js` files.
2. Never import `node:*` inside `worker/` (except `worker/schema.js`, which runs only at build/import time).
3. Use single-block `import { ... } from './module.js';` syntax for local imports so the bundler can inline them cleanly.

## Server API & validation pipeline

- `GET /`, `GET /style.css`, `GET /app.js` — Served with `cache-control: no-store`, `x-content-type-options: nosniff`, `referrer-policy: no-referrer`, and strict CSP (`style-src 'self'`, `script-src 'self'`, `media-src 'self' blob:`).
- `GET /api/config` — Returns characters (without internal `sources`), character-filtered topics, skill tags, `speechVoices` (24 HeyGen voices), `defaultVoice`, `voiceConfigured`, `aiConfigured`, `accessMode`, and `defaultModel`.
- `GET /api/models` — Returns normalized OpenRouter models supporting `structured_outputs` and `response_format`.
- `POST /api/drill` — Generates a drill with OpenRouter strict `json_schema`, validates every option against `character.kit` / `character.nextLevel` and `situation` affordability, ensures any `pending` DM ruling trigger includes a `dmCall` note, shuffles `best` / `tempting` / `poor` into `A` / `B` / `C`, and retries once on validation failure before returning `502 invalid_drill`.
- `POST /api/grade` — Grades custom answer `D`, drops any `quote` not verbatim in the player's answer, enforces `dm-call` when pending ruling triggers match, checks `level-up` limits/balances, and checks slot/resource affordability (allowing ritual casting when applicable).
- `POST /api/speech` — Proxies text-to-speech (1–2,400 chars across 24 HeyGen voices) to OpenRouter `heygen/heygen-voice-1-turbo:free` (`response_format: "pcm"`, optional `OPENROUTER_VOICE_API_KEY`, `OPENROUTER_API_KEY`, or tab key) and wraps 44.1 kHz 16-bit mono PCM into `audio/wav`. Protected by the same `ACCESS_MODE` deploy guard as `/api/drill` and `/api/grade`.

## Persistence & sync readiness

Progress saves in `localStorage` under `trainer.v1` as `{ version: 1, activeCharacterId, prefs, characters: { [id]: { events } } }`, where `prefs` stores `{ model, voice, largeText }` (defaulting `voice` to `'nadine'`, with `'browser'` for offline speech synthesis fallback). Each event stores `{ id, ts, topicId, drillTitle, skillTags, answerKind, quality, retry }` (capped at 500 per character). `mergeStores()` deduplicates by `event.id` and sorts chronologically so remote sync can be added later without schema changes. Corrupt JSON saves are preserved verbatim under `trainer.v1.recovery` and downloadable from the **Data** dialog.

## Worker deploy guard

Outside local development (`env.LOCAL_DEV === 'true'`), `assertAccessAllowed` in `worker/openrouter.js` rejects all AI routes with `403` (`access_not_configured`) unless `ACCESS_MODE` is configured (`cloudflare-access`, `passcode` with `TRAINER_PASSCODE`, or `open`).
