import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SAVE_KEY,
  RECOVERY_KEY,
  emptyStore,
  appendEvent,
  mergeStores,
  computeSkillStats,
  pickWeakSpotTarget,
  loadStoreSafe,
  exportBackup,
  importBackup
} from '../web/save.js';
import { parseVoiceTranscript } from '../web/voice.js';
import { TOPICS, allSkillTags } from '../worker/topics.js';

const TAGS = allSkillTags();
const VALID_TAGS = new Set(Object.keys(TAGS));

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: k => map.delete(k)
  };
}

test('appendEvent and mergeStores support conflict-free sync by event id', () => {
  let a = emptyStore('kief');
  a = appendEvent(a, 'kief', { id: 'e1', ts: '2026-12-02T10:00:00.000Z', topicId: 'reactions', drillTitle: 'One', skillTags: ['reaction.shield-timing'], answerKind: 'A', quality: 'best', retry: false });
  let b = emptyStore('kief');
  b = appendEvent(b, 'kief', { id: 'e1', ts: '2026-12-02T10:00:00.000Z', topicId: 'reactions', drillTitle: 'One', skillTags: ['reaction.shield-timing'], answerKind: 'A', quality: 'best', retry: false });
  b = appendEvent(b, 'kief', { id: 'e2', ts: '2026-12-02T10:01:00.000Z', topicId: 'reactions', drillTitle: 'Two', skillTags: ['reaction.shield-timing'], answerKind: 'B', quality: 'poor', retry: false });

  const merged = mergeStores(a, b);
  assert.deepEqual(merged.characters.kief.events.map(e => e.id), ['e1', 'e2']);
});

test('computeSkillStats ignores dm-call and pickWeakSpotTarget selects weakest topic', () => {
  let store = emptyStore('kief');
  store = appendEvent(store, 'kief', { topicId: 'concentration', drillTitle: 'D1', skillTags: ['concentration.drop-vs-keep'], answerKind: 'B', quality: 'poor', retry: false });
  store = appendEvent(store, 'kief', { topicId: 'concentration', drillTitle: 'D2', skillTags: ['concentration.drop-vs-keep'], answerKind: 'C', quality: 'tempting', retry: false });
  store = appendEvent(store, 'kief', { topicId: 'resources', drillTitle: 'D3', skillTags: ['resource.metamagic-value'], answerKind: 'A', quality: 'dm-call', retry: false });

  const stats = computeSkillStats(store.characters.kief.events, TAGS);
  assert.equal(stats.byTag['concentration.drop-vs-keep'].weak, true);
  assert.equal(stats.byTag['resource.metamagic-value'].attempts, 0);
  assert.equal(stats.byTag['resource.metamagic-value'].dmCallCount, 1);

  const target = pickWeakSpotTarget(store.characters.kief.events, TOPICS, TAGS);
  assert.equal(target.topicId, 'concentration');
  assert.deepEqual(target.weakTags, ['concentration.drop-vs-keep']);
});

test('loadStoreSafe preserves corrupt JSON in recovery slot and backup export/import round-trips', () => {
  const storage = memoryStorage({ [SAVE_KEY]: '{not valid json' });
  const loaded = loadStoreSafe(storage, ['kief'], VALID_TAGS, 'kief');
  assert.equal(loaded.corrupt, true);
  assert.equal(storage.getItem(RECOVERY_KEY), '{not valid json');

  let store = appendEvent(loaded.store, 'kief', { topicId: 'social', drillTitle: 'Tea talk', skillTags: ['social.persuasion-and-insight'], answerKind: 'A', quality: 'best', retry: false });
  store.prefs.voice = 'bram';
  const json = exportBackup(store, loaded.recoveryRaw);
  const restored = importBackup(json, ['kief'], VALID_TAGS);
  assert.equal(restored.characters.kief.events.length, 1);
  assert.equal(restored.prefs.voice, 'bram');
});

test('parseVoiceTranscript separates A-D choices from spoken custom answers', () => {
  assert.deepEqual(parseVoiceTranscript('b'), { kind: 'choice', letter: 'B', text: 'b' });
  assert.deepEqual(parseVoiceTranscript('Option C.'), { kind: 'choice', letter: 'C', text: 'Option C.' });
  assert.deepEqual(parseVoiceTranscript('Answer d'), { kind: 'choice', letter: 'D', text: 'Answer d' });
  assert.deepEqual(parseVoiceTranscript('Cast Ray of Frost and back up'), { kind: 'custom', text: 'Cast Ray of Frost and back up' });
});
