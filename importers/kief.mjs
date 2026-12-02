#!/usr/bin/env node
// Rebuilds characters/kief/character.json from the canonical ../kief notes plus importers/kief.curated.json.
//   npm run import:kief            write the file
//   npm run check:kief             report drift; never writes (exit 1 on drift)
//   --source <dir>                 use another copy of the kief repository
import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateCharacter } from '../worker/schema.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUTPUT = resolve(ROOT, 'characters/kief/character.json');
const CURATED = 'importers/kief.curated.json';
const SOURCE_FILES = ['kief-firelight-character.md', 'rules-arbitration.md', 'spell-reference.json', 'update-plan.md', 'findings.md'];

class ImportError extends Error {}
const fail = message => { throw new ImportError(message); };

export const slug = text => text.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const normName = text => text.replace(/[’]/g, "'").trim();
const plain = text => text.replace(/\*\*|__/g, '').replace(/(^|[^*])\*([^*]+)\*/g, '$1$2').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/\$\\le\s*21\$/g, '≤ 21').replace(/\$[^$]*\$/g, m => m.replace(/[\\${}]|mathbf|text/g, '')).replace(/\s+/g, ' ').trim();
const clip = (text, max) => (text.length <= max ? text : text.slice(0, max - 1).replace(/\s+\S*$/, '') + '…');

export function section(text, heading, file) {
  const start = text.indexOf(heading + '\n') >= 0 ? text.indexOf(heading + '\n') : text.indexOf(heading + '\r\n');
  if (start < 0) fail(`${file}: heading "${heading}" not found. The notes changed; update importers/kief.mjs.`);
  const level = heading.match(/^#+/)[0].length;
  const rest = text.slice(start + heading.length);
  const next = rest.search(new RegExp(`\\n#{1,${level}} `));
  return next < 0 ? rest : rest.slice(0, next);
}

export function tableRows(body) {
  return body.split(/\r?\n/).filter(line => line.trim().startsWith('|'))
    .map(line => line.trim().replace(/^\||\|$/g, '').split('|').map(cell => cell.trim()))
    .filter(cells => !cells.every(cell => /^:?-{3,}:?$/.test(cell)))
    .slice(1);
}

const bullets = body => body.split(/\r?\n/).filter(line => /^\s*[-*] /.test(line)).map(line => plain(line.replace(/^\s*[-*] /, '')));
const paragraphs = body => body.split(/\r?\n\s*\r?\n/).map(p => p.trim()).filter(p => p && !p.startsWith('|') && !p.startsWith('#'));
function labeled(text, label, file) {
  const match = text.match(new RegExp(`\\*\\*${label}:\\*\\*\\s*(.+)`));
  if (!match) fail(`${file}: "**${label}:**" not found.`);
  return plain(match[1]);
}
function need(value, what) { if (value === null || value === undefined || Number.isNaN(value)) fail(`Could not read ${what} from the character record.`); return value; }

function castingOf(text) {
  const value = text.toLowerCase();
  if (value.startsWith('bonus')) return 'bonus';
  if (value.startsWith('reaction')) return 'reaction';
  if (value.startsWith('action')) return 'action';
  if (value.startsWith('1 minute')) return 'minute';
  if (value.startsWith('1 hour')) return 'hour';
  return 'special';
}

export function buildKief(files, curated) {
  const char = files['kief-firelight-character.md'];
  const rules = files['rules-arbitration.md'];
  const plan = files['update-plan.md'];
  const findings = files['findings.md'];
  const spellRef = JSON.parse(files['spell-reference.json']);
  for (const value of curated.expected) if (!char.includes(value)) fail(`kief-firelight-character.md no longer contains "${value}". Review the curated file before importing.`);

  const C = 'kief-firelight-character.md';
  const build = Object.fromEntries(tableRows(section(char, '## Build and numbers', C)).filter(row => row.length === 2));
  const field = name => build[name] ?? fail(`${C}: build row "${name}" not found.`);
  const classMatch = field('Class').match(/^(\w+) (\d+) — (.+?)(?: \((\d{4})\))?$/) || fail(`${C}: class row unreadable.`);
  const [species, background] = field('Species / background').split('/').map(s => s.trim());
  const hp = field('HP / Hit Dice').match(/\*\*(\d+) \/ (\d+d\d+)\*\*/) || fail(`${C}: HP row unreadable.`);
  const ac = Number(need(field('AC').match(/\*\*(\d+)\*\* unarmored/), 'AC')[1]);
  const initSpeed = field('Initiative / speed').match(/([+-]\d+) \/ (\d+) feet/) || fail(`${C}: initiative/speed unreadable.`);
  const prof = Number(field('Proficiency').replace('+', ''));
  const dc = field('Spell save / attack').match(/\*\*DC (\d+) \/ \+(\d+)\*\*/) || fail(`${C}: spell save row unreadable.`);
  const spSlots = field('Sorcery Points / slots');
  const sp = Number(need(spSlots.match(/(\d+) SP/), 'Sorcery Points')[1]);
  const ordinals = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9 };
  const slots = [...spSlots.matchAll(/(\d+) (first|second|third|fourth|fifth|sixth|seventh|eighth|ninth)/g)].map(m => ({ level: ordinals[m[2]], max: Number(m[1]) }));
  if (!slots.length) fail(`${C}: spell slots unreadable.`);
  const innate = Number(need(field('Innate Sorcery').match(/(\d+) uses/), 'Innate Sorcery uses')[1]);
  const level = Number(classMatch[2]);

  const abilityNames = { Strength: 'str', Dexterity: 'dex', Constitution: 'con', Intelligence: 'int', Wisdom: 'wis', Charisma: 'cha' };
  const abilities = {}, saves = {};
  for (const row of tableRows(section(char, '## Build and numbers', C))) {
    if (row.length === 4 && abilityNames[row[0]]) { abilities[abilityNames[row[0]]] = Number(row[1]); saves[abilityNames[row[0]]] = Number(row[3].replace('+', '')); }
  }
  if (Object.keys(abilities).length !== 6) fail(`${C}: ability table unreadable.`);

  // Spells: cantrips, preparations, always prepared.
  const refByName = new Map(spellRef.map(spell => [normName(spell.name), spell]));
  const spellEntry = (name, kind, spellLevel, source, purpose, concentrationHint) => {
    const ref = refByName.get(normName(name)) || fail(`spell-reference.json has no entry for "${name}".`);
    const id = `${kind === 'cantrip' ? 'cantrip' : 'spell'}.${slug(name)}`;
    const concentration = concentrationHint ?? /concentration/i.test(ref.duration);
    const details = [`${ref.casting}; ${ref.range}; ${ref.duration}.`, ref.effect, purpose ? `Job: ${plain(purpose)}.` : '', ref.caution ? `Caution: ${ref.caution}` : ''].filter(Boolean).join(' ');
    const entry = { id, kind, name: normName(name), level: spellLevel, casting: castingOf(ref.casting), concentration };
    if (curated.rituals.includes(id)) entry.ritual = true;
    if (curated.freeUses[id]) entry.freeUse = curated.freeUses[id];
    return { ...entry, source, summary: clip(plain(details), 600) };
  };
  const kit = [];
  for (const [name, source, job] of tableRows(section(char, '## Cantrips — 8 total', C))) kit.push(spellEntry(name, 'cantrip', 0, source, job));
  const preparations = tableRows(section(char, '## Sorcerer preparations — exactly 9', C));
  for (const [spellLevel, name, conc, purpose] of preparations) kit.push(spellEntry(name, 'spell', Number(spellLevel), 'Sorcerer', purpose, conc === 'Yes'));
  for (const [source, list] of tableRows(section(char, '## Always prepared — do not spend the nine choices', C))) {
    for (const raw of list.replace(/ — .*/, '').split(',')) {
      const name = normName(raw);
      const spellLevel = curated.spellLevels[name] ?? fail(`Add a spell level for "${name}" to ${CURATED} (spellLevels).`);
      kit.push(spellEntry(name, 'spell', spellLevel, `${plain(source)} (always prepared)`));
    }
  }
  kit.push(...curated.kit);

  // Character voice and story.
  const story = section(char, '## The character', C);
  const storyParas = paragraphs(story).filter(p => !p.startsWith('**'));
  const personality = {
    traits: [labeled(char, 'Personality', C)],
    ideals: [labeled(char, 'Ideal', C)],
    bonds: [labeled(char, 'Bond', C)],
    flaws: [labeled(char, 'Flaw', C)],
    voice: [labeled(char, 'Ambiguity', C)],
    backstory: [...storyParas.map(plain), labeled(char, 'Why he took the road', C)].map(text => clip(text, 1200))
  };

  // Companion stats.
  const statBlock = bullets(section(rules, '### Provisional mechanical stat block (2024 Cat; DM confirmation pending)', 'rules-arbitration.md'));
  if (!statBlock.length) fail('rules-arbitration.md: Mr. Big stat block has no bullets.');
  const companions = curated.companions.map(companion => (companion.id === 'mr-big' ? { ...companion, stats: statBlock.map(line => `${line} (provisional 2024 Cat)`) } : companion));

  // Rulings.
  const R = 'rules-arbitration.md';
  const rulings = [];
  const add = (id, topic, status, text) => rulings.push({ id, topic, status, text: clip(plain(text), 1200), ...(curated.rulingTriggers[id] ? { triggers: curated.rulingTriggers[id] } : {}) });
  const startsWith = (body, label) => paragraphs(body).find(p => p.startsWith(label)) || fail(`${R}: paragraph starting "${label}" not found.`);
  const shape = section(rules, '## Shape Water: campaign liquid ruling', R);
  add('confirmed.shape-water-liquids', 'Shape Water on liquids', 'confirmed', startsWith(shape, 'Use the published'));
  const whimsy = section(rules, '## Campaign direction: wit and whimsy', R);
  add('guidance.wit-and-whimsy', 'Campaign direction', 'guidance', `${startsWith(whimsy, '**What the DM said:**')} ${startsWith(whimsy, '**Practical direction')}`);
  const flow = section(rules, '## Spell use and table flow: DM guidance', R);
  add('guidance.no-spam', 'Spell use and table flow', 'guidance', `${startsWith(flow, '**What the DM said:**')} ${startsWith(flow, '**Practical play guidance')}`);
  add('confirmed.one-slot-per-turn', 'One spell slot per turn', 'confirmed', bullets(section(rules, '### One Spell Slot Per Turn', R)).join(' '));
  add('confirmed.counterspell', 'Counterspell (2024)', 'confirmed', bullets(section(rules, '### Counterspell Adjudication (2024 Revision)', R)).join(' '));
  add('confirmed.metamagic', 'Metamagic at level 5', 'confirmed', bullets(section(rules, '### Metamagic Options (Level 5)', R)).join(' '));
  add('confirmed.concentration', 'Concentration', 'confirmed', bullets(section(rules, '### Concentration Management', R)).join(' '));
  const override = section(rules, '### Confirmed campaign override', R);
  add('confirmed.familiar-override', 'Mr. Big is a real companion', 'confirmed', bullets(override).join(' '));
  add('pending.familiar-mechanics', 'Mr. Big mechanics still to clarify', 'pending', startsWith(override, '**Still to clarify:**'));
  for (const line of bullets(section(rules, '## 6. Consistent table decisions', R))) {
    const [label, ...rest] = line.split(':');
    add(`confirmed.table-${slug(label)}`, label.trim(), 'confirmed', rest.join(':'));
  }
  add('confirmed.condition-immunities', 'Condition immunities and creature types', 'confirmed', paragraphs(section(rules, '### Condition Immunities and Creature Types', R)).join(' '));
  for (const [question, status] of tableRows(section(rules, '## 7. Pending campaign rulings', R))) {
    if (/^Inactive/i.test(status)) continue;
    const key = Object.keys(curated.pendingQuestionIds).find(prefix => normName(question).startsWith(prefix));
    if (!key) fail(`${R}: new pending ruling "${question}". Add an id for it to pendingQuestionIds in ${CURATED}.`);
    add(curated.pendingQuestionIds[key], plain(question), 'pending', status);
  }
  for (const extra of curated.extraRulings) add(extra.id, extra.topic, extra.status, extra.text);

  // Next level.
  const levelSix = section(plan, `## Level ${level + 1} — next milestone`, 'update-plan.md');
  const known = new Set(kit.map(item => item.name.toLowerCase()));
  const choice = (kind, name, summary) => ({ id: `levelup.${kind}.${slug(name)}`, kind, name, summary });
  const sorcererCantrips = kit.filter(item => item.kind === 'cantrip' && item.source === 'Sorcerer');
  const choices = [
    ...curated.nextLevel.addPreparation.filter(([name]) => !known.has(name.toLowerCase())).map(([name, lvl, summary]) => choice('add-preparation', name, `Level ${lvl}. ${summary}`)),
    ...preparations.map(([lvl, name, , purpose]) => choice('swap-out', name, `Drop level ${lvl} ${name}: ${plain(purpose)}.`)),
    ...curated.nextLevel.cantripIn.filter(([name]) => !known.has(name.toLowerCase())).map(([name, summary]) => choice('cantrip-in', name, summary)),
    ...sorcererCantrips.map(item => choice('cantrip-out', item.name, `Drop ${item.name}.`)),
    ...curated.nextLevel.affinity.map(type => choice('affinity', type, `Elemental Affinity: ${type}. Resistance to ${type.toLowerCase()} and +Charisma to one damage roll of a spell dealing ${type.toLowerCase()} damage.`))
  ];

  const premise = paragraphs(section(findings, '## What the DM has given us', 'findings.md'))[0];
  const character = {
    schemaVersion: 1,
    id: curated.id,
    name: plain(char.match(/^# (.+?) —/m)?.[1] || fail(`${C}: title not found.`)),
    summary: curated.summary,
    edition: classMatch[4] || '2024',
    level,
    classes: [{ name: classMatch[1], subclass: classMatch[3], level }],
    species, background, abilities, saves,
    proficiencyBonus: prof,
    skills: curated.skills,
    traits: curated.traits,
    combat: { hp: Number(hp[1]), ac, initiative: Number(initSpeed[1]), speed: Number(initSpeed[2]), hitDice: hp[2], notes: ['Shield raises AC to 20 until the start of his next turn.', 'Constitution save +7 for concentration.'] },
    spellcasting: { ability: 'cha', saveDC: Number(dc[1]), attack: Number(dc[2]), slots, notes: ['Innate Sorcery: DC +1 and advantage on Sorcerer spell attacks for 1 minute.', 'Only one leveled spell slot per turn.', 'Sorcerers do not swap preparations after a rest; changes happen at level-up.'] },
    resources: curated.resources.map(resource => ({ ...resource, max: resource.max ?? (resource.id === 'sorcery-points' ? sp : resource.id === 'innate-sorcery' ? innate : fail(`No maximum for resource ${resource.id}.`)) })).map(({ id, name, max, recharge, notes }) => ({ id, name, max, recharge, ...(notes ? { notes } : {}) })),
    kit,
    companions,
    personality,
    goals: curated.goals,
    partyGaps: curated.partyGaps,
    campaign: { ...curated.campaign, premise: clip(plain(premise), 800) },
    rulings,
    nextLevel: {
      level: level + 1,
      gains: bullets(levelSix).map(text => clip(text, 600)),
      rules: curated.nextLevel.rules,
      choices,
      limits: { 'add-preparation': 2, 'swap-out': 1, 'cantrip-in': 1, 'cantrip-out': 1, affinity: 1 },
      balances: [{ add: 'add-preparation', remove: 'swap-out', net: 1 }, { add: 'cantrip-in', remove: 'cantrip-out', net: 0 }]
    },
    sources: []
  };
  return character;
}

const sha = text => createHash('sha256').update(text).digest('hex');

export async function importKief({ source = resolve(ROOT, '../kief') } = {}) {
  const files = {};
  for (const name of SOURCE_FILES) {
    try { files[name] = (await readFile(resolve(source, name), 'utf8')).replace(/\r\n/g, '\n'); }
    catch (error) { fail(error.code === 'ENOENT' ? `Missing ${resolve(source, name)}. Pass --source <kief repo>.` : error.message); }
  }
  const curatedText = await readFile(resolve(ROOT, CURATED), 'utf8');
  const character = buildKief(files, JSON.parse(curatedText));
  character.sources = [...SOURCE_FILES.map(name => ({ path: `kief/${name}`, sha256: sha(files[name]) })), { path: CURATED, sha256: sha(curatedText) }];
  const schema = JSON.parse(await readFile(resolve(ROOT, 'schema/character.schema.json'), 'utf8'));
  const errors = validateCharacter(character, schema);
  if (errors.length) fail(`The imported sheet does not pass the schema:\n- ${errors.join('\n- ')}`);
  return character;
}

async function main(argv) {
  const check = argv.includes('--check');
  const sourceIndex = argv.indexOf('--source');
  const source = sourceIndex >= 0 ? resolve(argv[sourceIndex + 1] || fail('--source needs a directory.')) : undefined;
  const character = await importKief({ source });
  const text = JSON.stringify(character, null, 2) + '\n';
  if (!check) {
    await mkdir(dirname(OUTPUT), { recursive: true });
    await writeFile(OUTPUT, text);
    console.log(`Imported Kief: ${character.kit.length} kit entries, ${character.rulings.length} rulings, ${character.nextLevel.choices.length} level-up choices.`);
    return;
  }
  let current = null;
  try { current = await readFile(OUTPUT, 'utf8'); } catch { /* reported below */ }
  if (current === text) { console.log('Kief sheet is in sync with ../kief.'); return; }
  const old = current ? JSON.parse(current) : { sources: [] };
  const oldHashes = new Map(old.sources.map(entry => [entry.path, entry.sha256]));
  const changed = character.sources.filter(entry => oldHashes.get(entry.path) !== entry.sha256).map(entry => entry.path);
  const fields = Object.keys(character).filter(key => key !== 'sources' && JSON.stringify(character[key]) !== JSON.stringify(old[key]));
  console.error(current ? 'Kief sheet has drifted from its sources.' : 'characters/kief/character.json does not exist yet.');
  if (changed.length) console.error(`Changed sources: ${changed.join(', ')}`);
  if (fields.length) console.error(`Fields that would change: ${fields.join(', ')}`);
  console.error('Run `npm run import:kief` after reviewing the change.');
  process.exitCode = 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch(error => {
    console.error(error instanceof ImportError ? error.message : error);
    process.exitCode = 1;
  });
}
