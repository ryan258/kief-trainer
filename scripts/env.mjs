import { readFile } from 'node:fs/promises';

const ALLOWED_KEYS = /^(OPENROUTER_API_KEY|OPENROUTER_VOICE_API_KEY|OPENROUTER_MODEL|OPENROUTER_SERVER_MODELS|ACCESS_MODE|TRAINER_PASSCODE)$/;

export function parseLocalEnv(content) {
  const values = {};
  for (const line of content.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const match = line.match(/^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*)$/);
    if (!match || !ALLOWED_KEYS.test(match[1])) continue;
    const value = match[2].trim();
    if (value.startsWith('"') || value.startsWith("'")) {
      const end = value.indexOf(value[0], 1);
      if (end < 0 || !/^\s*(?:#.*)?$/.test(value.slice(end + 1))) {
        throw new Error(`Invalid quoted setting for ${match[1]} in local environment file.`);
      }
      values[match[1]] = value.slice(1, end);
    } else {
      values[match[1]] = value.replace(/\s+#.*$/, '').trim();
    }
  }
  return values;
}

export async function loadLocalEnv(root = new URL('../', import.meta.url), inherited = process.env) {
  let values = {};
  for (const name of ['.env', '.env.local']) {
    try {
      values = { ...values, ...parseLocalEnv(await readFile(new URL(name, root), 'utf8')) };
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  return { ...values, ...inherited };
}
