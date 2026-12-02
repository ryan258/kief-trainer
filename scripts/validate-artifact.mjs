import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const projectRoot = resolve(fileURLToPath(new URL('..', import.meta.url)));
const workerPath = resolve(projectRoot, 'dist/server/index.js');
const wranglerPath = resolve(projectRoot, 'wrangler.jsonc');

const [source, wranglerRaw] = await Promise.all([
  readFile(workerPath, 'utf8'),
  readFile(wranglerPath, 'utf8')
]);

const moduleUrl = `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
const workerModule = await import(moduleUrl);
assert.equal(typeof workerModule.default?.fetch, 'function', `${pathToFileURL(workerPath)} must export default.fetch`);

const homeRes = await workerModule.default.fetch(new Request('https://example.workers.dev/'), {});
assert.equal(homeRes.status, 200);
const html = await homeRes.text();
assert.match(html, /Character Trainer/);

const cfgRes = await workerModule.default.fetch(new Request('https://example.workers.dev/api/config'), {});
assert.equal(cfgRes.status, 200);
const cfg = await cfgRes.json();
assert.ok(cfg.characters.some(c => c.id === 'kief'), '/api/config must include kief');

// Deploy guard: without LOCAL_DEV or ACCESS_MODE, AI routes must reject.
const guardRes = await workerModule.default.fetch(new Request('https://example.workers.dev/api/drill', {
  method: 'POST',
  headers: { 'content-type': 'application/json', origin: 'https://example.workers.dev' },
  body: JSON.stringify({ characterId: 'kief', topicId: 'action-economy' })
}), { OPENROUTER_API_KEY: 'sk-test-guard' });
assert.equal(guardRes.status, 403);
const guardBody = await guardRes.json();
assert.equal(guardBody.code, 'access_not_configured');

const wranglerJson = JSON.parse(wranglerRaw.replace(/^\s*\/\/.*$/gm, ''));
assert.equal(wranglerJson.main, 'dist/server/index.js');
assert.equal(wranglerJson.observability?.enabled, true);
assert.equal(wranglerJson.observability?.traces?.enabled, true);

console.log('Worker ESM bundle, deploy guard, and wrangler.jsonc verified.');
