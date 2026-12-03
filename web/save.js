export const SAVE_KEY = 'trainer.v1';
export const RECOVERY_KEY = 'trainer.v1.recovery';

const MAX_EVENTS_PER_CHARACTER = 500;
const QUALITY_VALUES = ['best', 'tempting', 'poor', 'dm-call'];
const ANSWER_KINDS = ['A', 'B', 'C', 'D'];
const QUALITY_SCORES = { best: 1, tempting: 0.4, poor: 0 };

export function emptyStore(defaultCharacterId = 'kief') {
  return {
    version: 1,
    activeCharacterId: defaultCharacterId,
    prefs: {
      model: '',
      voice: 'nadine',
      largeText: false
    },
    characters: {}
  };
}

function cleanEvent(raw, validTagIds) {
  if (!raw || typeof raw !== 'object') return null;
  if (typeof raw.id !== 'string' || !raw.id || raw.id.length > 80) return null;
  if (typeof raw.ts !== 'string' || !raw.ts || Number.isNaN(Date.parse(raw.ts))) return null;
  if (typeof raw.topicId !== 'string' || !raw.topicId || raw.topicId.length > 60) return null;
  if (typeof raw.drillTitle !== 'string' || !raw.drillTitle) return null;
  if (!ANSWER_KINDS.includes(raw.answerKind)) return null;
  if (!QUALITY_VALUES.includes(raw.quality)) return null;
  if (!Array.isArray(raw.skillTags)) return null;
  const skillTags = [...new Set(raw.skillTags.filter(t => typeof t === 'string' && (!validTagIds || validTagIds.has(t))))].slice(0, 3);
  if (!skillTags.length) return null;
  return {
    id: raw.id,
    ts: raw.ts,
    topicId: raw.topicId,
    drillTitle: raw.drillTitle.slice(0, 120),
    skillTags,
    answerKind: raw.answerKind,
    quality: raw.quality,
    retry: raw.retry === true
  };
}

export function cleanStore(raw, validCharacterIds, validTagIds) {
  if (!raw || typeof raw !== 'object' || raw.version !== 1) return null;
  const charSet = new Set(validCharacterIds || []);
  const tagSet = validTagIds ? new Set(validTagIds) : null;
  const activeCharacterId = typeof raw.activeCharacterId === 'string' && charSet.has(raw.activeCharacterId)
    ? raw.activeCharacterId
    : (validCharacterIds?.[0] || 'kief');
  const prefs = {
    model: typeof raw.prefs?.model === 'string' ? raw.prefs.model.slice(0, 120) : '',
    voice: typeof raw.prefs?.voice === 'string' ? raw.prefs.voice.slice(0, 40) : '',
    largeText: raw.prefs?.largeText === true
  };
  const characters = {};
  if (raw.characters && typeof raw.characters === 'object') {
    for (const [charId, charData] of Object.entries(raw.characters)) {
      if (charSet.size && !charSet.has(charId)) continue;
      if (!charData || typeof charData !== 'object' || !Array.isArray(charData.events)) continue;
      const events = charData.events.map(evt => cleanEvent(evt, tagSet)).filter(Boolean).slice(-MAX_EVENTS_PER_CHARACTER);
      characters[charId] = { events };
    }
  }
  return { version: 1, activeCharacterId, prefs, characters };
}

export function makeEventId(now = Date.now(), rand = Math.random) {
  return `evt_${now}_${Math.floor(rand() * 1e9).toString(36)}`;
}

export function appendEvent(store, characterId, event, now = Date.now(), rand = Math.random) {
  const next = structuredClone(store);
  if (!next.characters[characterId]) next.characters[characterId] = { events: [] };
  const entry = {
    id: event.id || makeEventId(now, rand),
    ts: event.ts || new Date(now).toISOString(),
    topicId: event.topicId,
    drillTitle: String(event.drillTitle || '').slice(0, 120),
    skillTags: [...event.skillTags].slice(0, 3),
    answerKind: event.answerKind,
    quality: event.quality,
    retry: event.retry === true
  };
  next.characters[characterId].events = [...next.characters[characterId].events, entry].slice(-MAX_EVENTS_PER_CHARACTER);
  return next;
}

export function mergeStores(localStore, remoteStore) {
  const merged = structuredClone(localStore);
  const allCharIds = new Set([
    ...Object.keys(localStore?.characters || {}),
    ...Object.keys(remoteStore?.characters || {})
  ]);
  for (const charId of allCharIds) {
    const byId = new Map();
    for (const evt of localStore?.characters?.[charId]?.events || []) byId.set(evt.id, evt);
    for (const evt of remoteStore?.characters?.[charId]?.events || []) if (!byId.has(evt.id)) byId.set(evt.id, evt);
    const events = [...byId.values()]
      .sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts) || a.id.localeCompare(b.id))
      .slice(-MAX_EVENTS_PER_CHARACTER);
    merged.characters[charId] = { events };
  }
  return merged;
}

export function computeSkillStats(events, tagMeta, windowSize = 10) {
  const byTag = {};
  for (const [tagId, meta] of Object.entries(tagMeta || {})) {
    byTag[tagId] = {
      id: tagId,
      label: meta.label,
      topicId: meta.topicId,
      attempts: 0,
      bestCount: 0,
      temptingCount: 0,
      poorCount: 0,
      dmCallCount: 0,
      score: null,
      weak: false
    };
  }
  const scoredByTag = new Map();
  for (const evt of events || []) {
    for (const tagId of evt.skillTags || []) {
      if (!byTag[tagId]) continue;
      if (evt.quality === 'dm-call') {
        byTag[tagId].dmCallCount += 1;
        continue;
      }
      if (!Object.hasOwn(QUALITY_SCORES, evt.quality)) continue;
      byTag[tagId].attempts += 1;
      if (evt.quality === 'best') byTag[tagId].bestCount += 1;
      else if (evt.quality === 'tempting') byTag[tagId].temptingCount += 1;
      else if (evt.quality === 'poor') byTag[tagId].poorCount += 1;
      const list = scoredByTag.get(tagId) || [];
      list.push(QUALITY_SCORES[evt.quality]);
      scoredByTag.set(tagId, list);
    }
  }
  for (const [tagId, scores] of scoredByTag) {
    const recent = scores.slice(-windowSize);
    const avg = recent.reduce((sum, val) => sum + val, 0) / recent.length;
    byTag[tagId].score = Number(avg.toFixed(2));
    byTag[tagId].weak = recent.length > 0 && avg < 0.75;
  }
  const weakTags = Object.values(byTag)
    .filter(stat => stat.weak)
    .sort((a, b) => a.score - b.score || b.attempts - a.attempts || a.id.localeCompare(b.id));
  return { byTag, weakTags };
}

export function pickWeakSpotTarget(events, topics, tagMeta) {
  if (!topics?.length) return { topicId: '', weakTags: [] };
  const allowedTopicIds = new Set(topics.map(t => t.id));
  const stats = computeSkillStats(events, tagMeta);
  const eligibleWeak = stats.weakTags.filter(tag => allowedTopicIds.has(tag.topicId));
  if (eligibleWeak.length) {
    const targetTopicId = eligibleWeak[0].topicId;
    const topicWeakTags = eligibleWeak.filter(t => t.topicId === targetTopicId).map(t => t.id);
    return { topicId: targetTopicId, weakTags: topicWeakTags };
  }
  const counts = Object.fromEntries(topics.map(t => [t.id, 0]));
  for (const evt of events || []) {
    if (Object.hasOwn(counts, evt.topicId)) counts[evt.topicId] += 1;
  }
  const leastPracticed = [...topics].sort((a, b) => counts[a.id] - counts[b.id])[0];
  return { topicId: leastPracticed.id, weakTags: [] };
}

export function loadStoreSafe(storage, validCharacterIds, validTagIds, defaultCharacterId) {
  let rawText = null;
  try {
    rawText = storage.getItem(SAVE_KEY);
  } catch {
    return { store: emptyStore(defaultCharacterId), corrupt: false, recoveryRaw: null, storageUnavailable: true };
  }
  if (!rawText) {
    let existingRecovery = null;
    try { existingRecovery = storage.getItem(RECOVERY_KEY); } catch {}
    return { store: emptyStore(defaultCharacterId), corrupt: false, recoveryRaw: existingRecovery, storageUnavailable: false };
  }
  try {
    const parsed = JSON.parse(rawText);
    const cleaned = cleanStore(parsed, validCharacterIds, validTagIds);
    if (cleaned) {
      let existingRecovery = null;
      try { existingRecovery = storage.getItem(RECOVERY_KEY); } catch {}
      return { store: cleaned, corrupt: false, recoveryRaw: existingRecovery, storageUnavailable: false };
    }
  } catch {
    // Fall through to recovery handling
  }
  try { storage.setItem(RECOVERY_KEY, rawText); } catch {}
  return { store: emptyStore(defaultCharacterId), corrupt: true, recoveryRaw: rawText, storageUnavailable: false };
}

export function exportBackup(store, recoveryRaw = null) {
  return JSON.stringify({
    exportedAt: new Date().toISOString(),
    store,
    ...(recoveryRaw ? { recoveryRaw } : {})
  }, null, 2);
}

export function importBackup(jsonText, validCharacterIds, validTagIds) {
  let parsed;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('Backup file is not valid JSON.');
  }
  const candidate = parsed && typeof parsed === 'object' && parsed.store ? parsed.store : parsed;
  const cleaned = cleanStore(candidate, validCharacterIds, validTagIds);
  if (!cleaned) throw new Error('Backup data does not match the trainer format.');
  return cleaned;
}
