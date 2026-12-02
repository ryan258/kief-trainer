import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateDrill } from '../worker/validate.js';
import { generateDrill } from '../worker/drill.js';
import { topicById } from '../worker/topics.js';

const kief = JSON.parse(readFileSync(new URL('../characters/kief/character.json', import.meta.url), 'utf8'));

function baseDrill(overrides = {}) {
  return {
    title: 'Sticky bridge ambush',
    scenario: 'Three candied brigands rush from the bridge while an ally charges forward.',
    question: 'What is Kief’s best opening move?',
    situation: {
      hp: 40,
      slots: [{ level: 1, remaining: 3 }, { level: 2, remaining: 2 }, { level: 3, remaining: 1 }],
      resources: [
        { id: 'sorcery-points', remaining: 3 },
        { id: 'innate-sorcery', remaining: 1 },
        { id: 'sorcerous-restoration', remaining: 1 },
        { id: 'speak-with-animals-free', remaining: 3 },
        { id: 'find-familiar-free', remaining: 1 }
      ],
      concentratingOn: '',
      summary: 'No allies near the brigands yet.'
    },
    skillTags: ['resource.metamagic-value'],
    dmCall: '',
    options: [
      {
        label: 'Careful Hypnotic Pattern',
        text: 'Cast Hypnotic Pattern with Careful Spell to shield your charging ally.',
        quality: 'best',
        abilities: ['spell.hypnotic-pattern', 'metamagic.careful'],
        castAsRitual: false,
        explanation: 'Protects allies while locking down the group.',
        repair: '',
        dmCall: ''
      },
      {
        label: 'Fire Bolt',
        text: 'Fire a single cantrip at the lead brigand.',
        quality: 'tempting',
        abilities: ['cantrip.fire-bolt'],
        castAsRitual: false,
        explanation: 'Saves slots, but leaves three enemies swinging.',
        repair: 'Open with control when enemies are grouped.',
        dmCall: ''
      },
      {
        label: 'Drop a 3rd-level Fireball into melee',
        text: 'Blast the bridge without Careful Spell.',
        quality: 'poor',
        abilities: ['spell.fireball'],
        castAsRitual: false,
        explanation: 'Hits your ally for full fire damage.',
        repair: 'Spend 1 SP on Careful Spell or use Hypnotic Pattern.',
        dmCall: ''
      }
    ],
    ...overrides
  };
}

test('validateDrill accepts valid drill and shuffles option positions deterministically', () => {
  const res = validateDrill(kief, 'resources', baseDrill(), () => 0.1);
  assert.equal(res.ok, true);
  assert.deepEqual(res.drill.options.map(o => o.letter), ['A', 'B', 'C']);
  assert.notEqual(res.drill.options[0].quality, 'best'); // shuffled away from index 0
});

test('validateDrill rejects unknown abilities not on sheet', () => {
  const bad = baseDrill();
  bad.options[1].abilities = ['spell.polymorph'];
  const res = validateDrill(kief, 'resources', bad);
  assert.equal(res.ok, false);
  assert.ok(res.errors.some(e => e.includes('spell.polymorph')));
});

test('validateDrill rejects wrong option count and duplicate quality', () => {
  const wrongCount = baseDrill();
  wrongCount.options = wrongCount.options.slice(0, 2);
  assert.equal(validateDrill(kief, 'resources', wrongCount).ok, false);

  const dupQuality = baseDrill();
  dupQuality.options[1].quality = 'best';
  const res = validateDrill(kief, 'resources', dupQuality);
  assert.equal(res.ok, false);
  assert.ok(res.errors.some(e => e.includes('best')));
});

test('validateDrill rejects unaffordable spell slots and resources', () => {
  const bad = baseDrill();
  bad.situation.slots = [{ level: 1, remaining: 2 }, { level: 2, remaining: 1 }, { level: 3, remaining: 0 }];
  const res = validateDrill(kief, 'resources', bad);
  assert.equal(res.ok, false);
  assert.ok(res.errors.some(e => e.includes('level 3+ slot')));
});

test('validateDrill accepts Font of Magic slot creation then casting', () => {
  const drill = baseDrill();
  drill.situation.slots = [{ level: 1, remaining: 0 }, { level: 2, remaining: 1 }, { level: 3, remaining: 1 }];
  drill.situation.resources[0].remaining = 2;
  drill.options[1] = {
    label: 'Create 1st-level slot and Shield',
    text: 'Convert 2 SP into a 1st-level slot.',
    quality: 'tempting',
    abilities: ['feature.create-slot-1', 'spell.shield'],
    castAsRitual: false,
    explanation: 'Possible, though expensive.',
    repair: 'Keep a 1st-level slot in reserve.',
    dmCall: ''
  };
  assert.equal(validateDrill(kief, 'resources', drill).ok, true);
});

test('validateDrill enforces dmCall note when using pending ruling triggers (Careful + Web)', () => {
  const noNote = baseDrill();
  noNote.options[0] = {
    label: 'Careful Web',
    text: 'Cast Web with Careful Spell over the ally.',
    quality: 'best',
    abilities: ['spell.web', 'metamagic.careful'],
    castAsRitual: false,
    explanation: 'Tries to protect the ally in Web.',
    repair: '',
    dmCall: ''
  };
  const rejected = validateDrill(kief, 'resources', noNote);
  assert.equal(rejected.ok, false);
  assert.ok(rejected.errors.some(e => e.includes('pending DM ruling')));

  noNote.options[0].dmCall = 'Careful Spell with Web delayed saves is pending DM approval.';
  const accepted = validateDrill(kief, 'resources', noNote);
  assert.equal(accepted.ok, true);
  assert.ok(accepted.drill.options[0].dmCallRulings.length + accepted.drill.options[1].dmCallRulings.length + accepted.drill.options[2].dmCallRulings.length >= 1);
});

test('validateDrill supports level-up and in-character topics', () => {
  const lvl = baseDrill({
    skillTags: ['levelup.goal-fit', 'levelup.party-gaps'],
    options: [
      {
        label: 'Take Slow + Fire affinity',
        text: 'Add Slow as the 10th preparation and choose Fire for Elemental Affinity.',
        quality: 'best',
        abilities: ['levelup.add-preparation.slow', 'levelup.affinity.fire'],
        castAsRitual: false,
        explanation: 'Adds non-charm selective control and boosts fire spells.',
        repair: '',
        dmCall: ''
      },
      {
        label: 'Take Mage Armor',
        text: 'Add Mage Armor.',
        quality: 'poor',
        abilities: ['levelup.add-preparation.mage-armor'],
        castAsRitual: false,
        explanation: 'Redundant with Draconic Resilience AC 15.',
        repair: 'Pick a control or utility spell like Slow or Dispel Magic.',
        dmCall: ''
      },
      {
        label: 'Swap Web for Hold Person',
        text: 'Add Hold Person and drop Web.',
        quality: 'tempting',
        abilities: ['levelup.add-preparation.hold-person', 'levelup.swap-out.web'],
        castAsRitual: false,
        explanation: 'Only works on Humanoids; Web is broader.',
        repair: 'Keep Web and add Slow instead.',
        dmCall: ''
      }
    ]
  });
  assert.equal(validateDrill(kief, 'level-up', lvl).ok, true);

  // Exceeding swap-out limit (2 swaps) fails
  lvl.options[2].abilities = ['levelup.swap-out.web', 'levelup.swap-out.shield'];
  assert.equal(validateDrill(kief, 'level-up', lvl).ok, false);

  const ic = baseDrill({
    skillTags: ['character.voice-and-delivery'],
    options: [
      { label: 'Consult Mr. Big', text: 'Pause, examine the tea leaf, and ask Mr. Big for a blink.', quality: 'best', abilities: ['action.talk'], castAsRitual: false, explanation: 'Fits Kief’s unhurried tea-merchant voice.', repair: '', dmCall: '' },
      { label: 'Lecture briskly', text: 'Snap orders like a drill sergeant.', quality: 'poor', abilities: [], castAsRitual: false, explanation: 'Out of character.', repair: 'Take your time and include Mr. Big.', dmCall: '' },
      { label: 'Offer tea silently', text: 'Brew tea without addressing the crisis.', quality: 'tempting', abilities: ['cantrip.prestidigitation'], castAsRitual: false, explanation: 'Right vibe, misses helping the teammate.', repair: 'Help the ally while keeping the calm pace.', dmCall: '' }
    ]
  });
  assert.equal(validateDrill(kief, 'in-character', ic).ok, true);
});

test('generateDrill retries once on validation failure and fails cleanly after second invalid reply', async () => {
  const bad = baseDrill();
  bad.options[0].abilities = ['spell.wish'];
  const good = baseDrill();

  let calls = 0;
  const drill = await generateDrill(
    new Request('http://127.0.0.1:4174/api/drill'),
    { key: 'k', model: 'm' },
    kief,
    topicById('resources'),
    {},
    async () => {
      calls += 1;
      return calls === 1 ? bad : good;
    }
  );
  assert.equal(calls, 2);
  assert.equal(drill.title, good.title);

  let alwaysBadCalls = 0;
  await assert.rejects(
    () => generateDrill(
      new Request('http://127.0.0.1:4174/api/drill'),
      { key: 'k', model: 'm' },
      kief,
      topicById('resources'),
      {},
      async () => {
        alwaysBadCalls += 1;
        return bad;
      }
    ),
    err => err.code === 'invalid_drill' && err.status === 502
  );
  assert.equal(alwaysBadCalls, 2);
});
