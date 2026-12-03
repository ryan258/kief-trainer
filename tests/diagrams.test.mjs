import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  renderSystemDiagram,
  renderSituationBoard,
  renderMoveFlow,
  formatKitSummaryParts,
  renderSystemTabs
} from '../web/diagrams.js';
import { topicsForCharacter } from '../worker/topics.js';

const kief = JSON.parse(readFileSync(new URL('../characters/kief/character.json', import.meta.url), 'utf8'));

const minimalFighter = {
  id: 'fighter',
  name: 'Bram',
  background: 'Soldier',
  level: 3,
  combat: { hp: 28, ac: 17, speed: 30 },
  saves: { str: 5, dex: 1, con: 4, int: 0, wis: 1, cha: 0 },
  skills: [{ name: 'Athletics', bonus: 5 }, { name: 'Stealth', bonus: -1 }],
  resources: [],
  companions: [],
  goals: ['Protect the vanguard'],
  partyGaps: ['Arcane utility'],
  personality: { traits: ['Direct'], ideals: ['Duty'], bonds: ['Squad'], flaws: ['Impatient'] },
  kit: [
    { id: 'action.attack', kind: 'action', name: 'Longsword', casting: 'action', summary: 'Melee weapon attack.' },
    { id: 'feature.second-wind', kind: 'feature', name: 'Second Wind', casting: 'bonus', summary: 'Heal 1d10 + 3.' }
  ]
};

test('renderSystemDiagram renders all 9 topics for Kief with zero inline styles', () => {
  const topicIds = [
    'action-economy',
    'concentration',
    'reactions',
    'resources',
    'companion',
    'exploration',
    'social',
    'in-character',
    'level-up'
  ];

  for (const topicId of topicIds) {
    const html = renderSystemDiagram(kief, topicId);
    assert.ok(html.includes(`data-diagram="${topicId}"`), `missing data-diagram for ${topicId}`);
    assert.equal(/\bstyle="/.test(html), false, `inline style attribute found in ${topicId}`);
  }

  assert.match(renderSystemDiagram(kief, 'action-economy'), /Max 1 Leveled Spell Slot/);
  assert.match(renderSystemDiagram(kief, 'reactions'), /Counterspell/);
  assert.match(renderSystemDiagram(kief, 'reactions'), /Mr\. Big/);
  assert.match(renderSystemDiagram(kief, 'resources'), /SP → Slot/);
  assert.match(renderSystemDiagram(kief, 'companion'), /Signal Code/);
  assert.match(renderSystemDiagram(kief, 'level-up'), /Level 5 → Level 6/);
});

test('renderSystemDiagram reflects live situation state (concentration & depleted pools)', () => {
  const liveSit = {
    hp: 21,
    slots: { 1: 2, 2: 0, 3: 1 },
    resources: { 'sorcery-points': 2, 'innate-sorcery': 0 },
    concentratingOn: 'Web',
    summary: 'Pinned behind the cart.'
  };

  const concHtml = renderSystemDiagram(kief, 'concentration', liveSit);
  assert.match(concHtml, /Holding: Web/);
  assert.match(concHtml, /dg-chip-active/);

  const resHtml = renderSystemDiagram(kief, 'resources', liveSit);
  assert.match(resHtml, /Live drill state/);
  assert.match(resHtml, /pip-off/);
  assert.match(resHtml, /2\/5/);
});

test('renderSystemDiagram handles minimal non-caster character gracefully', () => {
  for (const topicId of ['action-economy', 'concentration', 'reactions', 'resources', 'companion', 'exploration', 'social', 'in-character', 'level-up']) {
    const html = renderSystemDiagram(minimalFighter, topicId);
    assert.ok(html.length > 0);
    assert.equal(/\bstyle="/.test(html), false);
  }
  assert.match(renderSystemDiagram(minimalFighter, 'companion'), /no active companion/i);
  assert.match(renderSystemDiagram(minimalFighter, 'level-up'), /No next-level build choices/i);
});

test('renderSituationBoard, renderMoveFlow, formatKitSummaryParts, and renderSystemTabs produce scannable markup', () => {
  const board = renderSituationBoard(kief, {
    hp: 30,
    slots: { 1: 3, 2: 2, 3: 1 },
    resources: { 'sorcery-points': 4, 'innate-sorcery': 1 },
    concentratingOn: 'Hypnotic Pattern',
    summary: 'Two guards remain standing.'
  });
  assert.match(board, /HP 30\/47/);
  assert.match(board, /sit-conc-active/);
  assert.match(board, /Two guards remain standing/);
  assert.equal(/\bstyle="/.test(board), false);

  const flow = renderMoveFlow(kief, 'action-economy', ['spell.web', 'feature.innate-sorcery']);
  assert.match(flow, /Innate Sorcery/);
  assert.match(flow, /Web/);
  assert.equal(flow.indexOf('Innate Sorcery') < flow.indexOf('Web'), true, 'Bonus action should sort before Action');
  assert.equal(/\bstyle="/.test(flow), false);

  const ritualFlow = renderMoveFlow(kief, 'exploration', ['spell.detect-magic'], true);
  assert.match(ritualFlow, /Ritual \+10m/);
  assert.match(ritualFlow, /0 slot/);

  const parts = formatKitSummaryParts('Action; 60 ft. Job: Lock down bridge. Caution: Needs DM call.');
  assert.equal(parts.mechanics, 'Action; 60 ft.');
  assert.equal(parts.job, 'Lock down bridge.');
  assert.equal(parts.caution, 'Needs DM call.');

  const tabs = renderSystemTabs(kief, topicsForCharacter(kief), 'concentration');
  assert.match(tabs, /role="tablist"/);
  assert.match(tabs, /id="sys-tab-concentration"[^>]*aria-selected="true"/);
  assert.match(tabs, /hidden="until-found"/);
  assert.equal(/\bstyle="/.test(tabs), false);
});
