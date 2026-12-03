# AGENTS.md — Character Trainer

## Operating intent
Production-quality personal tool: local, single-user, zero external dependencies, fast keyboard/voice interaction, reliable browser persistence with JSON backup/export and corrupt-save recovery. Leave multi-user accounts, billing, and unrequested deploys out of scope.

## Commands
- `npm run dev` — build and run local server on `127.0.0.1:4174`
- `npm run import:kief` — rebuild `characters/kief/character.json` from `../kief`
- `npm run check:kief` — fail on drift from `../kief` without writing
- `npm test` — build (`pretest`) and run `node --test tests/*.test.mjs`
- `npm run validate` — verify `dist/server/index.js` ESM bundle, deploy guard, and `wrangler.jsonc`

## Bundler rules
- `scripts/build.mjs` concatenates `worker/*.js` into `dist/server/index.js` and `web/{save,voice,diagrams,app}.js` into `CLIENT`.
- Keep top-level identifiers unique across all `worker/*.js` files and across all `web/*.js` files.
- Never import `node:*` inside `worker/` (except `worker/schema.js`, which runs only at build/import time).
- Do not deploy or commit unless explicitly asked.
