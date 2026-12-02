import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import worker, { CHARACTERS } from '../dist/server/index.js';

const ORIGIN = 'http://127.0.0.1:4174';

function validMockDrill() {
  return {
    title: 'Mock bridge fight',
    scenario: 'Two bandits block the bridge.',
    question: 'What is Kief’s best opening?',
    situation: {
      hp: 47,
      slots: [{ level: 1, remaining: 4 }, { level: 2, remaining: 3 }, { level: 3, remaining: 2 }],
      resources: [
        { id: 'sorcery-points', remaining: 5 },
        { id: 'innate-sorcery', remaining: 2 },
        { id: 'sorcerous-restoration', remaining: 1 },
        { id: 'speak-with-animals-free', remaining: 3 },
        { id: 'find-familiar-free', remaining: 1 }
      ],
      concentratingOn: '',
      summary: 'Full resources.'
    },
    skillTags: ['action.one-slot-rule'],
    dmCall: '',
    options: [
      { label: 'Innate Sorcery + Web', text: 'Activate Innate Sorcery as a bonus action and cast Web.', quality: 'best', abilities: ['feature.innate-sorcery', 'spell.web'], castAsRitual: false, explanation: 'Innate Sorcery is not a spell.', repair: '', dmCall: '' },
      { label: 'Fire Bolt', text: 'Shoot Fire Bolt.', quality: 'tempting', abilities: ['cantrip.fire-bolt'], castAsRitual: false, explanation: 'Leaves them moving.', repair: 'Use Web.', dmCall: '' },
      { label: 'Dash into melee', text: 'Run right up to them.', quality: 'poor', abilities: ['action.dash'], castAsRitual: false, explanation: 'Exposes concentration.', repair: 'Keep distance.', dmCall: '' }
    ]
  };
}

test('Bundled Worker serves valid HTML, CSS, JS, and /api/config', async () => {
  const htmlRes = await worker.fetch(new Request(`${ORIGIN}/`), {});
  assert.equal(htmlRes.status, 200);
  const htmlText = await htmlRes.text();
  assert.match(htmlText, /Character Trainer/);
  assert.equal(/\bstyle="/.test(htmlText), false, 'HTML must not contain inline style attributes under strict CSP');

  const cssRes = await worker.fetch(new Request(`${ORIGIN}/style.css`), {});
  assert.equal(cssRes.status, 200);

  const jsRes = await worker.fetch(new Request(`${ORIGIN}/app.js`), {});
  assert.equal(jsRes.status, 200);
  const jsText = await jsRes.text();
  assert.equal(/\bstyle="/.test(jsText), false, 'Client JS must not emit inline style attributes under strict CSP');
  new vm.Script(jsText); // verifies bundled browser script parses without syntax/duplicate-declaration errors

  const cfgRes = await worker.fetch(new Request(`${ORIGIN}/api/config`), {});
  const cfg = await cfgRes.json();
  assert.equal(cfg.defaultCharacterId, 'kief');
  assert.equal(CHARACTERS.length >= 1, true);
});

test('Deploy guard locks AI routes without ACCESS_MODE and enforces passcode / Cloudflare Access', async () => {
  const req = () => new Request(`${ORIGIN}/api/drill`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: ORIGIN },
    body: JSON.stringify({ characterId: 'kief', topicId: 'action-economy' })
  });

  const locked = await worker.fetch(req(), { OPENROUTER_API_KEY: 'sk-test' });
  assert.equal(locked.status, 403);
  assert.equal((await locked.json()).code, 'access_not_configured');

  const badPass = await worker.fetch(req(), { OPENROUTER_API_KEY: 'sk-test', ACCESS_MODE: 'passcode', TRAINER_PASSCODE: 'secret' });
  assert.equal(badPass.status, 401);

  const badCf = await worker.fetch(req(), { OPENROUTER_API_KEY: 'sk-test', ACCESS_MODE: 'cloudflare-access' });
  assert.equal(badCf.status, 401);
});

test('Same-origin check blocks cross-origin server-key usage', async () => {
  const cross = await worker.fetch(new Request(`${ORIGIN}/api/drill`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'https://evil.example' },
    body: JSON.stringify({ characterId: 'kief', topicId: 'action-economy' })
  }), { LOCAL_DEV: 'true', OPENROUTER_API_KEY: 'sk-test' });
  assert.equal(cross.status, 403);
});

test('Mocked OpenRouter handles drill success, model allowlist, and upstream failures', async () => {
  const realFetch = globalThis.fetch;
  try {
    // Disallowed paid model with server key
    const disallowed = await worker.fetch(new Request(`${ORIGIN}/api/drill`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: ORIGIN },
      body: JSON.stringify({ characterId: 'kief', topicId: 'action-economy', model: 'anthropic/claude-opus-4' })
    }), { LOCAL_DEV: 'true', OPENROUTER_API_KEY: 'sk-test' });
    assert.equal(disallowed.status, 403);
    assert.equal((await disallowed.json()).code, 'model_not_allowed');

    // Successful mocked OpenRouter drill
    globalThis.fetch = async () => new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify(validMockDrill()) } }]
    }), { status: 200, headers: { 'content-type': 'application/json' } });

    const okRes = await worker.fetch(new Request(`${ORIGIN}/api/drill`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: ORIGIN },
      body: JSON.stringify({ characterId: 'kief', topicId: 'action-economy' })
    }), { LOCAL_DEV: 'true', OPENROUTER_API_KEY: 'sk-test' });
    assert.equal(okRes.status, 200);
    const okJson = await okRes.json();
    assert.equal(okJson.drill.options.length, 3);

    // Upstream 429
    globalThis.fetch = async () => new Response('rate limited', { status: 429 });
    const rateRes = await worker.fetch(new Request(`${ORIGIN}/api/drill`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: ORIGIN },
      body: JSON.stringify({ characterId: 'kief', topicId: 'action-economy' })
    }), { LOCAL_DEV: 'true', OPENROUTER_API_KEY: 'sk-test' });
    assert.equal(rateRes.status, 429);

    // Upstream invalid JSON
    globalThis.fetch = async () => new Response(JSON.stringify({
      choices: [{ message: { content: 'not json' } }]
    }), { status: 200 });
    const badJsonRes = await worker.fetch(new Request(`${ORIGIN}/api/drill`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: ORIGIN },
      body: JSON.stringify({ characterId: 'kief', topicId: 'action-economy' })
    }), { LOCAL_DEV: 'true', OPENROUTER_API_KEY: 'sk-test' });
    assert.equal(badJsonRes.status, 502);
  } finally {
    globalThis.fetch = realFetch;
  }
});
