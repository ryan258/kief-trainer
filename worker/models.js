const MODEL_ID = /^[a-zA-Z0-9][a-zA-Z0-9._-]*\/[a-zA-Z0-9][a-zA-Z0-9._:/-]*$/;
const MODEL_CACHE_MS = 5 * 60 * 1000;
let modelCache = null;
let modelRequest = null;

export function normalizeModels(data) {
  if (!Array.isArray(data)) throw new Error('Invalid model catalog');
  const seen = new Set();
  return data.flatMap(model => {
    if (!model || typeof model.id !== 'string' || !MODEL_ID.test(model.id) || model.id.length > 120 || seen.has(model.id)) return [];
    const parameters = model.supported_parameters;
    const architecture = model.architecture;
    if (!Array.isArray(parameters) || !parameters.includes('structured_outputs') || !parameters.includes('response_format') || !architecture?.input_modalities?.includes('text') || !architecture?.output_modalities?.includes('text')) return [];
    if (!model.id.startsWith('openrouter/') && architecture.output_modalities.some(modality => modality !== 'text')) return [];
    if (Array.isArray(model.endpoints) && !model.endpoints.includes('/api/v1/chat/completions')) return [];
    if (!Number.isFinite(model.context_length) || model.context_length < 8192) return [];
    if (model.expiration_date && Date.parse(model.expiration_date) <= Date.now()) return [];
    const price = value => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value)) && Number(value) >= 0 ? Number(value) * 1000000 : null;
    const inputPrice = price(model.pricing?.prompt);
    const outputPrice = price(model.pricing?.completion);
    const requestPrice = model.pricing?.request;
    const free = inputPrice === 0 && outputPrice === 0 && (requestPrice === undefined || Number(requestPrice) === 0);
    seen.add(model.id);
    return [{ id: model.id, name: typeof model.name === 'string' ? model.name.slice(0, 120) : model.id, contextLength: model.context_length, inputPrice, outputPrice, free, requestPrice: requestPrice !== undefined && Number.isFinite(Number(requestPrice)) && Number(requestPrice) >= 0 ? Number(requestPrice) : null, created: Number.isFinite(model.created) ? model.created : 0 }];
  }).sort((a, b) => a.name.localeCompare(b.name));
}

export function suggestModels(models, defaultModel) {
  const suggestions = [];
  const add = (model, reason) => {
    if (model && !suggestions.some(item => item.id === model.id)) suggestions.push({ id: model.id, reason });
  };
  add(models.find(model => model.id === 'openrouter/free'), 'Auto-select a free model');
  add(models.find(model => model.id === 'openrouter/auto'), 'Let OpenRouter choose · variable paid pricing');
  add(models.find(model => model.id === defaultModel), 'Configured default');
  const direct = models.filter(model => !model.id.startsWith('openrouter/'));
  direct.filter(model => model.free).sort((a, b) => b.created - a.created || a.id.localeCompare(b.id)).slice(0, 2).forEach(model => add(model, 'Free option · supports structured replies'));
  direct.filter(model => !model.free && model.inputPrice !== null && model.outputPrice !== null && (model.requestPrice ?? 0) === 0).sort((a, b) => (a.inputPrice + a.outputPrice) - (b.inputPrice + b.outputPrice) || a.id.localeCompare(b.id)).slice(0, 2).forEach(model => add(model, 'Low token price · supports structured replies'));
  return suggestions;
}

export async function getModelCatalog(defaultModel) {
  let stale = false;
  if (!modelCache || Date.now() - modelCache.fetchedAt > MODEL_CACHE_MS) {
    if (!modelRequest) modelRequest = (async () => {
      const response = await fetch('https://openrouter.ai/api/v1/models', { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(10000) });
      if (!response.ok) throw new Error('Model catalog unavailable');
      const models = normalizeModels((await response.json()).data);
      if (!models.length) throw new Error('No compatible models');
      modelCache = { models, fetchedAt: Date.now() };
    })().finally(() => { modelRequest = null; });
    try { await modelRequest; } catch {
      if (!modelCache) throw new Error('Model catalog unavailable');
      stale = true;
    }
  }
  return { ...modelCache, stale, suggestions: suggestModels(modelCache.models, defaultModel) };
}
