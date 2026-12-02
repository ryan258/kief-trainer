import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cleanGradeResult, parseGradeRequest } from '../worker/grade.js';

const kief = JSON.parse(readFileSync(new URL('../characters/kief/character.json', import.meta.url), 'utf8'));

function sampleDrill(topicId = 'resources') {
  return {
    title: 'Bridge check',
    topicId,
    scenario: 'A caster raises a wand across the licorice bridge.',
    question: 'What do you do?',
    situation: {
      hp: 40,
      slots: { 1: 2, 2: 0, 3: 0 },
      resources: { 'sorcery-points': 2, 'innate-sorcery': 1, 'sorcerous-restoration': 1, 'speak-with-animals-free': 3, 'find-familiar-free': 1 },
      concentratingOn: ''
    },
    skillTags: topicId === 'level-up' ? ['levelup.rules-legality'] : ['resource.metamagic-value']
  };
}

test('parseGradeRequest validates character, topic, situation, and answer', () => {
  const parsed = parseGradeRequest({
    characterId: 'kief',
    drill: sampleDrill(),
    answer: 'I cast Fire Bolt and step behind cover.'
  }, [kief]);
  assert.equal(parsed.character.id, 'kief');
  assert.equal(parsed.answer, 'I cast Fire Bolt and step behind cover.');

  assert.throws(() => parseGradeRequest({ characterId: 'kief', drill: sampleDrill(), answer: '   ' }, [kief]), err => err.code === 'empty_answer');
});

test('cleanGradeResult keeps verbatim quote and drops invented quotes', () => {
  const drill = sampleDrill();
  const answer = 'I cast Fire Bolt and tell everyone to take cover behind the cart.';
  const kept = cleanGradeResult({
    quality: 'best',
    dmCall: '',
    usedAbilities: ['cantrip.fire-bolt'],
    quote: 'take cover behind the cart',
    feedback: 'Good conservation of slots.',
    repair: '',
    legalityNote: '',
    skillTag: 'resource.metamagic-value'
  }, kief, drill, answer);
  assert.equal(kept.quote, 'take cover behind the cart');

  const dropped = cleanGradeResult({
    quality: 'best',
    dmCall: '',
    usedAbilities: ['cantrip.fire-bolt'],
    quote: 'I summon a dragon to eat them',
    feedback: 'Good choice.',
    repair: '',
    legalityNote: '',
    skillTag: 'resource.metamagic-value'
  }, kief, drill, answer);
  assert.equal(dropped.quote, '');
});

test('cleanGradeResult forces dm-call when custom answer uses pending ruling abilities', () => {
  const drill = sampleDrill();
  const result = cleanGradeResult({
    quality: 'best',
    dmCall: '',
    usedAbilities: ['spell.web', 'metamagic.careful'],
    quote: 'Careful Spell on Web',
    feedback: 'Protects allies.',
    repair: '',
    legalityNote: '',
    skillTag: 'resource.metamagic-value'
  }, kief, drill, 'I use Careful Spell on Web so our fighter stays safe.');
  assert.equal(result.quality, 'dm-call');
  assert.match(result.dmCall, /Ask your DM/i);
  assert.equal(result.dmCallRulings[0].id, 'pending.careful-web');
});

test('cleanGradeResult flags unaffordable spell slot and illegal level-up picks', () => {
  const drill = sampleDrill();
  const unaffordable = cleanGradeResult({
    quality: 'best',
    dmCall: '',
    usedAbilities: ['spell.fireball'],
    quote: 'cast Fireball',
    feedback: 'Big burst.',
    repair: '',
    legalityNote: '',
    skillTag: 'resource.metamagic-value'
  }, kief, drill, 'I cast Fireball at the cluster.');
  assert.notEqual(unaffordable.quality, 'best');
  assert.match(unaffordable.legalityNote, /level 3\+ slot/);

  const levelDrill = sampleDrill('level-up');
  const illegalLevelUp = cleanGradeResult({
    quality: 'best',
    dmCall: '',
    usedAbilities: ['levelup.add-preparation.slow', 'levelup.add-preparation.haste'],
    quote: 'Slow and Haste',
    feedback: 'Strong picks.',
    repair: '',
    legalityNote: '',
    skillTag: 'levelup.rules-legality'
  }, kief, levelDrill, 'I want both Slow and Haste without dropping anything.');
  assert.equal(illegalLevelUp.quality, 'poor');
  assert.match(illegalLevelUp.legalityNote, /add-preparation/);
});

test('parseGradeRequest rejects topic unavailable for character and cleanGradeResult allows ritual casting', () => {
  const noLevelUp = structuredClone(kief);
  delete noLevelUp.nextLevel;
  assert.throws(
    () => parseGradeRequest({ characterId: 'kief', drill: sampleDrill('level-up'), answer: 'Add Slow.' }, [noLevelUp]),
    err => err.code === 'unknown_topic' && err.status === 400
  );

  const emptySlotDrill = sampleDrill('exploration');
  emptySlotDrill.situation.slots = { 1: 0, 2: 0, 3: 0 };
  emptySlotDrill.skillTags = ['exploration.utility-spells'];
  const ritualResult = cleanGradeResult({
    quality: 'best',
    dmCall: '',
    usedAbilities: ['spell.detect-magic'],
    quote: 'cast Detect Magic as a ritual',
    feedback: 'Saves a slot when time permits.',
    repair: '',
    legalityNote: '',
    skillTag: 'exploration.utility-spells'
  }, kief, emptySlotDrill, 'I cast Detect Magic as a ritual over 10 minutes.');
  assert.equal(ritualResult.quality, 'best');
  assert.equal(ritualResult.legalityNote, '');
});
