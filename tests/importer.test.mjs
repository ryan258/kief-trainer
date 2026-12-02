import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, cpSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { importKief } from '../importers/kief.mjs';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));

test('importKief builds valid Kief sheet matching committed JSON', async () => {
  const imported = await importKief();
  const committed = JSON.parse(readFileSync(join(ROOT, 'characters/kief/character.json'), 'utf8'));
  assert.deepEqual(imported, committed);
});

test('npm run check:kief exits 0 when in sync', () => {
  const out = execFileSync(process.execPath, ['importers/kief.mjs', '--check'], { cwd: ROOT, encoding: 'utf8' });
  assert.match(out, /in sync/);
});

test('importers/kief.mjs --check detects source drift without modifying character.json', () => {
  const tempSource = mkdtempSync(join(tmpdir(), 'kief-drift-'));
  try {
    cpSync(resolve(ROOT, '../kief'), tempSource, { recursive: true });
    const findingsPath = join(tempSource, 'findings.md');
    writeFileSync(findingsPath, readFileSync(findingsPath, 'utf8') + '\n');

    const before = readFileSync(join(ROOT, 'characters/kief/character.json'), 'utf8');
    let failed = false;
    let stderr = '';
    try {
      execFileSync(process.execPath, ['importers/kief.mjs', '--check', '--source', tempSource], {
        cwd: ROOT,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe']
      });
    } catch (err) {
      failed = true;
      stderr = err.stderr || '';
    }
    assert.equal(failed, true);
    assert.match(stderr, /drifted/i);
    assert.match(stderr, /findings\.md/);
    const after = readFileSync(join(ROOT, 'characters/kief/character.json'), 'utf8');
    assert.equal(after, before);
  } finally {
    rmSync(tempSource, { recursive: true, force: true });
  }
});
