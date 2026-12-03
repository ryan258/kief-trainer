import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { validateCharacter } from '../worker/schema.js';

const root = new URL('../', import.meta.url);
const schema = JSON.parse(await readFile(new URL('schema/character.schema.json', root), 'utf8'));

const characterDirs = (await readdir(new URL('characters/', root), { withFileTypes: true }))
  .filter(entry => entry.isDirectory())
  .map(entry => entry.name)
  .sort();

const characters = [];
const seenIds = new Set();

for (const dir of characterDirs) {
  const relPath = `characters/${dir}/character.json`;
  let parsed;
  try {
    parsed = JSON.parse(await readFile(new URL(relPath, root), 'utf8'));
  } catch (error) {
    throw new Error(`${relPath}: could not read/parse JSON (${error.message})`);
  }
  const errors = validateCharacter(parsed, schema);
  if (errors.length) {
    throw new Error(`${relPath} failed schema validation:\n- ${errors.join('\n- ')}`);
  }
  if (seenIds.has(parsed.id)) {
    throw new Error(`${relPath}: duplicate character id "${parsed.id}".`);
  }
  seenIds.add(parsed.id);
  characters.push(parsed);
}

if (!characters.length) {
  throw new Error('No character files found under characters/*/character.json.');
}

const workerModules = ['topics', 'models', 'openrouter', 'characters', 'validate', 'drill', 'grade'];
const workerSources = await Promise.all(workerModules.map(name => readFile(new URL(`worker/${name}.js`, root), 'utf8')));
const workerIndex = await readFile(new URL('worker/index.js', root), 'utf8');

const [html, css, saveClient, voiceClient, diagramsClient, appClient] = await Promise.all([
  readFile(new URL('web/index.html', root), 'utf8'),
  readFile(new URL('web/style.css', root), 'utf8'),
  readFile(new URL('web/save.js', root), 'utf8'),
  readFile(new URL('web/voice.js', root), 'utf8'),
  readFile(new URL('web/diagrams.js', root), 'utf8'),
  readFile(new URL('web/app.js', root), 'utf8')
]);

const localImportRegex = /^import\s+\{[\s\S]*?\}\s+from\s+'\.\/[a-z]+\.js';\r?\n?/gm;

const clientBundle =
  saveClient.replaceAll('export ', '') + '\n' +
  voiceClient.replaceAll('export ', '') + '\n' +
  diagramsClient.replaceAll('export ', '') + '\n' +
  appClient.replace(localImportRegex, '');

const bundledWorker =
  workerSources
    .map(src => src.replace(localImportRegex, '').replaceAll('export ', ''))
    .join('\n') +
  '\n' +
  workerIndex
    .replace(localImportRegex, '')
    .replace('/* BUNDLED_ASSETS */', () =>
      `export const CHARACTERS = ${JSON.stringify(characters)};\n` +
      `const HTML = ${JSON.stringify(html)};\n` +
      `const CSS = ${JSON.stringify(css)};\n` +
      `const CLIENT = ${JSON.stringify(clientBundle)};`
    );

if (/^import /m.test(bundledWorker)) {
  throw new Error('A worker import was not inlined. Import local modules as: import { name } from \'./module.js\';');
}

await mkdir(new URL('dist/server/', root), { recursive: true });
await writeFile(new URL('dist/server/index.js', root), bundledWorker);
await writeFile(new URL('dist/server/wrangler.json', root), JSON.stringify({
  name: 'character-trainer',
  main: 'index.js',
  compatibility_date: '2026-12-02',
  observability: {
    enabled: true,
    traces: { enabled: true }
  }
}, null, 2) + '\n');

console.log(`Built Character Trainer: ${characters.length} character(s) (${characters.map(c => c.id).join(', ')}).`);
