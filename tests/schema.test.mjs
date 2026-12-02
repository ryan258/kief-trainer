import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateCharacter } from '../worker/schema.js';

const schema = JSON.parse(readFileSync(new URL('../schema/character.schema.json', import.meta.url), 'utf8'));
const kief = JSON.parse(readFileSync(new URL('../characters/kief/character.json', import.meta.url), 'utf8'));

test('Kief character sheet passes schema and cross-check validation', () => {
  assert.deepEqual(validateCharacter(kief, schema), []);
});

test('Minimal non-caster Fighter sheet passes schema validation', () => {
  const fighter = {
    schemaVersion: 1,
    id: 'pippa-fighter',
    name: 'Brynn Stone',
    summary: 'Level 3 Fighter holding the front line.',
    edition: '2024',
    level: 3,
    classes: [{ name: 'Fighter', subclass: 'Battle Master', level: 3 }],
    species: 'Human',
    background: 'Soldier',
    abilities: { str: 16, dex: 14, con: 14, int: 10, wis: 12, cha: 8 },
    saves: { str: 5, dex: 2, con: 4, int: 0, wis: 1, cha: -1 },
    proficiencyBonus: 2,
    skills: [{ name: 'Athletics', bonus: 5 }],
    traits: ['Second Wind'],
    combat: { hp: 28, ac: 17, initiative: 2, speed: 30, hitDice: '3d10' },
    resources: [{ id: 'second-wind', name: 'Second Wind', max: 2, recharge: 'long' }],
    kit: [
      { id: 'action.attack', kind: 'action', name: 'Longsword Attack', casting: 'action', summary: 'Melee weapon attack.' },
      { id: 'feature.second-wind', kind: 'feature', name: 'Second Wind', casting: 'bonus', costs: [{ resource: 'second-wind', amount: 1 }], summary: 'Regain 1d10+3 HP.' }
    ],
    companions: [],
    personality: { traits: ['Direct'], ideals: ['Protect the squad'], bonds: ['My shieldmates'], flaws: ['Impatient'] },
    goals: ['Keep allies upright'],
    partyGaps: ['No ranged AoE'],
    campaign: { name: 'Borderlands', tone: 'Gritty', premise: 'Holding a frontier keep.' },
    rulings: [],
    sources: []
  };
  assert.deepEqual(validateCharacter(fighter, schema), []);
});

test('Schema rejects missing required field and invalid edition', () => {
  const bad = structuredClone(kief);
  delete bad.name;
  bad.edition = '3.5';
  const errors = validateCharacter(bad, schema);
  assert.ok(errors.some(e => e.includes('missing "name"')));
  assert.ok(errors.some(e => e.includes('edition')));
});

test('Cross-check catches unknown resource cost, duplicate kit id, and bad ruling trigger', () => {
  const bad = structuredClone(kief);
  bad.kit[0] = { ...bad.kit[0], costs: [{ resource: 'ghost-points', amount: 1 }] };
  bad.kit.push({ ...bad.kit[1] });
  bad.rulings[0] = { ...bad.rulings[0], triggers: [['spell.not-on-sheet']] };
  const errors = validateCharacter(bad, schema);
  assert.ok(errors.some(e => e.includes('unknown resource "ghost-points"')));
  assert.ok(errors.some(e => e.includes('used more than once')));
  assert.ok(errors.some(e => e.includes('unknown kit id "spell.not-on-sheet"')));
});
