import { TOPICS, topicsForCharacter, topicById, allSkillTags } from './topics.js';
import { getModelCatalog } from './models.js';
import { DEFAULT_MODEL, SPEECH_MODEL, SPEECH_VOICES, GRADE_TOKEN_LIMIT, TrainerError, serverVoiceKey, resolveAI, resolveSpeechKey, structuredCompletion, wavFromPcm } from './openrouter.js';
import { findCharacter, characterForClient } from './characters.js';
import { generateDrill } from './drill.js';
import { parseGradeRequest, gradeJsonSchema, gradeMessages, cleanGradeResult } from './grade.js';
/* BUNDLED_ASSETS */

const securityHeaders = {
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'content-security-policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; media-src 'self' blob:; connect-src 'self'; base-uri 'none'; form-action 'self'"
};

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...securityHeaders, 'content-type': 'application/json; charset=utf-8' }
  });
}

function assetResponse(text, type) {
  return new Response(text, {
    headers: { ...securityHeaders, 'content-type': type }
  });
}

async function readBoundedPayload(request, limit, tooLarge) {
  if (Number(request.headers.get('content-length')) > limit) throw tooLarge;
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array();
  let size = 0;
  const chunks = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      await reader.cancel();
      throw tooLarge;
    }
    chunks.push(value);
  }
  const combined = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.length;
  }
  return combined;
}

async function readJsonBody(request, limit) {
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(request.url).origin) {
    throw new TrainerError('Open the trainer directly to practice.', 403, 'origin_forbidden');
  }
  if (!request.headers.get('content-type')?.startsWith('application/json')) {
    throw new TrainerError('Send the request as JSON.', 415, 'bad_content_type');
  }
  const bytes = await readBoundedPayload(request, limit, new TrainerError('The request is too large.', 413, 'too_large'));
  if (!bytes.length) throw new TrainerError('Send a JSON body.', 400, 'empty_body');
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new TrainerError('The request JSON could not be read.', 400, 'bad_json');
  }
}

async function handleDrill(request, env) {
  const body = await readJsonBody(request, 32768);
  const character = findCharacter(CHARACTERS, body.characterId);
  if (!character) throw new TrainerError('Character not found.', 400, 'unknown_character');
  const allowedTopics = topicsForCharacter(character);
  const topic = allowedTopics.find(t => t.id === body.topicId);
  if (!topic) throw new TrainerError('Choose an available topic for this character.', 400, 'unknown_topic');

  const validTagIds = new Set(topic.tags.map(t => t.id));
  const weakTags = Array.isArray(body.weakTags)
    ? body.weakTags.filter(id => typeof id === 'string' && validTagIds.has(id)).slice(0, 4)
    : [];
  const recentTitles = Array.isArray(body.recentTitles)
    ? body.recentTitles.filter(t => typeof t === 'string').map(t => t.slice(0, 120)).slice(-8)
    : [];

  const ai = await resolveAI(request, env, body);
  const drill = await generateDrill(request, ai, character, topicById(topic.id), { weakTags, recentTitles });
  return jsonResponse({ drill, source: 'openrouter' });
}

async function handleGrade(request, env) {
  const body = await readJsonBody(request, 49152);
  const parsed = parseGradeRequest(body, CHARACTERS);
  const ai = await resolveAI(request, env, body);
  const result = await structuredCompletion(
    request,
    ai,
    gradeMessages(parsed.character, parsed.drill, parsed.answer),
    'trainer_grade',
    gradeJsonSchema(parsed.character, parsed.topic.id),
    GRADE_TOKEN_LIMIT
  );
  return jsonResponse(cleanGradeResult(result, parsed.character, parsed.drill, parsed.answer));
}

async function handleSpeech(request, env) {
  const body = await readJsonBody(request, 12000);
  const input = typeof body?.text === 'string' ? body.text.trim() : '';
  if (!input || input.length > 2400) {
    throw new TrainerError('Choose text of 1 to 2,400 characters to speak.', 400, 'invalid_speech_text');
  }
  const voice = body.voice === undefined ? SPEECH_VOICES[0].id : body.voice;
  if (!SPEECH_VOICES.some(option => option.id === voice)) {
    throw new TrainerError('Choose one of the available voices.', 400, 'invalid_voice');
  }
  const key = await resolveSpeechKey(request, env);
  const unavailable = new TrainerError('The free HeyGen voice is unavailable right now. Try Listen again later or switch to Browser speech.', 502, 'speech_unavailable');
  try {
    const origin = new URL(request.url).origin;
    const upstream = await fetch('https://openrouter.ai/api/v1/audio/speech', {
      method: 'POST',
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(45000)]),
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': origin,
        'X-Title': 'Character Trainer'
      },
      body: JSON.stringify({
        model: SPEECH_MODEL,
        voice,
        input,
        response_format: 'pcm',
        provider: { only: ['heygen'], allow_fallbacks: false }
      })
    });
    if (upstream.status === 401 || upstream.status === 403) {
      throw new TrainerError('OpenRouter did not accept that key or allow voice access. Check OpenRouter settings.', 502, 'upstream_error');
    }
    if (upstream.status === 429) {
      throw new TrainerError('The free voice hit its request limit. Try again later or switch to Browser speech.', 429, 'rate_limited');
    }
    if (!upstream.ok || !upstream.headers.get('content-type')?.startsWith('audio/pcm')) throw unavailable;
    const pcm = await readBoundedPayload(upstream, 20 * 1024 * 1024, unavailable);
    if (!pcm.length || pcm.length % 2) throw unavailable;
    return assetResponse(wavFromPcm(pcm), 'audio/wav');
  } catch (error) {
    if (error?.userFacing) throw error;
    throw unavailable;
  }
}

function buildConfig(env) {
  const defaultCharacterId = CHARACTERS.some(c => c.id === 'kief') ? 'kief' : (CHARACTERS[0]?.id || '');
  const topicsByCharacter = Object.fromEntries(CHARACTERS.map(c => [c.id, topicsForCharacter(c)]));
  return {
    characters: CHARACTERS.map(characterForClient),
    defaultCharacterId,
    topicsByCharacter,
    allTopics: TOPICS.map(({ available, ...rest }) => rest),
    skillTags: allSkillTags(),
    aiConfigured: Boolean(env.OPENROUTER_API_KEY?.trim()),
    voiceConfigured: Boolean(serverVoiceKey(env)),
    speechVoices: SPEECH_VOICES,
    defaultVoice: SPEECH_VOICES[0].id,
    accessMode: env.LOCAL_DEV === 'true' ? 'local' : (env.ACCESS_MODE?.trim() || 'locked'),
    defaultModel: env.OPENROUTER_MODEL || DEFAULT_MODEL
  };
}

export default {
  async fetch(request, env = {}) {
    try {
      const path = new URL(request.url).pathname;
      if (request.method === 'GET') {
        if (path === '/') return assetResponse(HTML, 'text/html; charset=utf-8');
        if (path === '/style.css') return assetResponse(CSS, 'text/css; charset=utf-8');
        if (path === '/app.js') return assetResponse(CLIENT, 'text/javascript; charset=utf-8');
        if (path === '/api/config') return jsonResponse(buildConfig(env));
        if (path === '/api/models') {
          try {
            return jsonResponse(await getModelCatalog(env.OPENROUTER_MODEL || DEFAULT_MODEL));
          } catch {
            return jsonResponse({ error: 'OpenRouter’s model list is unavailable. Retry or enter a model ID below.' }, 503);
          }
        }
        if (path === '/favicon.ico') return new Response(null, { status: 204 });
      }
      if (path === '/api/drill' && request.method === 'POST') return await handleDrill(request, env);
      if (path === '/api/grade' && request.method === 'POST') return await handleGrade(request, env);
      if (path === '/api/speech' && request.method === 'POST') return await handleSpeech(request, env);
      return jsonResponse({ error: 'Not found' }, 404);
    } catch (error) {
      if (!error?.userFacing && error?.name !== 'TimeoutError') console.error('Trainer request failed', error);
      const status = error?.userFacing ? error.status : 502;
      const message = error?.userFacing
        ? error.message
        : error?.name === 'TimeoutError'
          ? 'OpenRouter took too long to reply. Try again in a moment.'
          : 'The request could not be completed. Please try again.';
      return jsonResponse({ error: message, ...(error?.code ? { code: error.code } : {}) }, status);
    }
  }
};
