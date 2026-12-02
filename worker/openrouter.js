export const DEFAULT_MODEL = 'google/gemini-3-flash-preview';
export const DRILL_TOKEN_LIMIT = 4500;
export const GRADE_TOKEN_LIMIT = 3000;
export const SERVER_KEY_LIMIT = { requests: 60, windowMs: 10 * 60 * 1000 };

export class TrainerError extends Error {
  constructor(message, status, code) {
    super(message);
    this.status = status;
    this.code = code;
    this.userFacing = true;
  }
}

export function serverKeyAllowsModel(model, env = {}) {
  const allowed = [
    env.OPENROUTER_MODEL || DEFAULT_MODEL,
    'openrouter/free',
    ...String(env.OPENROUTER_SERVER_MODELS || '').split(',').map(id => id.trim()).filter(Boolean)
  ];
  return allowed.includes(model) || model.endsWith(':free');
}

export function assertAccessAllowed(request, env = {}) {
  if (env.LOCAL_DEV === 'true') return;
  const mode = env.ACCESS_MODE?.trim();
  if (!mode) {
    throw new TrainerError('AI routes are locked on this deployed Worker until ACCESS_MODE is configured.', 403, 'access_not_configured');
  }
  if (mode === 'cloudflare-access') {
    const email = request.headers.get('cf-access-authenticated-user-email')?.trim();
    const jwt = request.headers.get('cf-access-jwt-assertion')?.trim();
    if (!email && !jwt) {
      throw new TrainerError('Sign in through Cloudflare Access to use AI drills.', 401, 'access_denied');
    }
    return;
  }
  if (mode === 'passcode') {
    const expected = env.TRAINER_PASSCODE?.trim();
    const given = request.headers.get('x-trainer-passcode')?.trim();
    if (!expected || !given || given !== expected) {
      throw new TrainerError('Enter the trainer passcode to use AI drills.', 401, 'access_denied');
    }
    return;
  }
  if (mode === 'open') return;
  throw new TrainerError('AI routes are locked on this deployed Worker until ACCESS_MODE is configured.', 403, 'access_not_configured');
}

const serverKeyUse = new Map();
async function allowServerKey(request, env) {
  const visitor = request.headers.get('cf-connecting-ip') || 'unknown';
  if (typeof env.SERVER_KEY_LIMITER?.limit === 'function') {
    return (await env.SERVER_KEY_LIMITER.limit({ key: visitor }))?.success === true;
  }
  const now = Date.now();
  const recent = (serverKeyUse.get(visitor) || []).filter(time => now - time < SERVER_KEY_LIMIT.windowMs);
  const allowed = recent.length < SERVER_KEY_LIMIT.requests;
  if (allowed) recent.push(now);
  serverKeyUse.delete(visitor);
  serverKeyUse.set(visitor, recent);
  while (serverKeyUse.size > 5000) serverKeyUse.delete(serverKeyUse.keys().next().value);
  return allowed;
}

export async function resolveAI(request, env = {}, body = {}) {
  assertAccessAllowed(request, env);
  const tabKey = request.headers.get('x-openrouter-key')?.trim();
  const key = tabKey || env.OPENROUTER_API_KEY?.trim();
  if (!key) throw new TrainerError('Add an OpenRouter API key in Model settings (or configure .env) to generate AI drills.', 503, 'missing_key');
  if (key.length > 512 || /[\r\n]/.test(key)) throw new TrainerError('That OpenRouter key is not valid.', 400, 'invalid_key');
  if (body.model !== undefined && (typeof body.model !== 'string' || !/^[a-zA-Z0-9._-]+\/[a-zA-Z0-9._:/-]+$/.test(body.model) || body.model.length > 120)) {
    throw new TrainerError('Use an OpenRouter model ID such as google/gemini-3-flash-preview.', 400, 'invalid_model');
  }
  const model = body.model || env.OPENROUTER_MODEL || DEFAULT_MODEL;
  if (!tabKey) {
    if (request.headers.get('origin') !== new URL(request.url).origin) {
      throw new TrainerError('Open the trainer directly to use the server’s OpenRouter key.', 403, 'origin_forbidden');
    }
    if (!serverKeyAllowsModel(model, env)) {
      throw new TrainerError(`The server key runs ${env.OPENROUTER_MODEL || DEFAULT_MODEL}, free models, and owner-allowed models. Pick one under Model or add your own OpenRouter key.`, 403, 'model_not_allowed');
    }
    if (!await allowServerKey(request, env)) {
      throw new TrainerError('Shared AI allowance reached for now. Wait a few minutes or add your own OpenRouter key under Model.', 429, 'rate_limited');
    }
  }
  return { key, model };
}

function openRouterFailure(status) {
  const message = status === 401 || status === 403
    ? 'OpenRouter did not accept that key or model access. Check your OpenRouter settings.'
    : status === 402
      ? 'Your OpenRouter account needs credits.'
      : status === 429
        ? 'OpenRouter is busy or rate-limited. Wait a moment and retry.'
        : 'OpenRouter could not answer with this model. Try again or choose another model under Model.';
  return new TrainerError(message, status === 429 ? 429 : 502, 'upstream_error');
}

export async function structuredCompletion(request, { key, model }, messages, name, schema, maxTokens) {
  const upstream = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    signal: AbortSignal.timeout(55000),
    headers: {
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': new URL(request.url).origin,
      'X-Title': 'Character Trainer'
    },
    body: JSON.stringify({
      model,
      messages,
      max_tokens: maxTokens,
      provider: { require_parameters: true },
      response_format: { type: 'json_schema', json_schema: { name, strict: true, schema } }
    })
  });
  if (!upstream.ok) throw openRouterFailure(upstream.status);
  const data = await upstream.json();
  const choice = data.choices?.[0];
  if (!choice?.message?.content && choice?.finish_reason === 'length') {
    throw new TrainerError('The model ran out of tokens before answering (reasoning models can use them up). Try again or pick another model.', 502, 'length_limit');
  }
  try {
    return JSON.parse(choice?.message?.content);
  } catch {
    throw new TrainerError('The AI reply was not valid JSON. Retry in a moment.', 502, 'bad_json');
  }
}
