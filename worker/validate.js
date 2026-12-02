import { tagsForTopic } from './topics.js';

const trimValue = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '');

export function normalizeSlotMap(slots, character) {
  const validLevels = new Set((character.spellcasting?.slots || []).map(s => s.level));
  const map = {};
  if (Array.isArray(slots)) {
    for (const entry of slots) {
      if (!entry || typeof entry !== 'object') return null;
      if (!Number.isInteger(entry.level) || !Number.isInteger(entry.remaining)) return null;
      if (Object.hasOwn(map, entry.level)) return null;
      map[entry.level] = entry.remaining;
    }
    return map;
  }
  if (slots && typeof slots === 'object') {
    for (const [k, v] of Object.entries(slots)) {
      const level = Number(k);
      if (!Number.isInteger(level) || !validLevels.has(level) || !Number.isInteger(v)) return null;
      map[level] = v;
    }
    return map;
  }
  return slots === undefined || slots === null ? {} : null;
}

export function normalizeResourceMap(resources, character) {
  const validIds = new Set((character.resources || []).map(r => r.id));
  const map = {};
  if (Array.isArray(resources)) {
    for (const entry of resources) {
      if (!entry || typeof entry !== 'object') return null;
      if (typeof entry.id !== 'string' || !Number.isInteger(entry.remaining)) return null;
      if (Object.hasOwn(map, entry.id)) return null;
      map[entry.id] = entry.remaining;
    }
    return map;
  }
  if (resources && typeof resources === 'object') {
    for (const [k, v] of Object.entries(resources)) {
      if (!validIds.has(k) || !Number.isInteger(v)) return null;
      map[k] = v;
    }
    return map;
  }
  return resources === undefined || resources === null ? {} : null;
}

export function matchingPendingRulings(character, abilityIds) {
  const idSet = new Set(Array.isArray(abilityIds) ? abilityIds : []);
  return (character.rulings || []).filter(ruling => {
    if (ruling.status !== 'pending' || !Array.isArray(ruling.triggers) || !ruling.triggers.length) return false;
    return ruling.triggers.some(group => Array.isArray(group) && group.length > 0 && group.every(id => idSet.has(id)));
  });
}

export function validateLevelUpPicks(character, choiceIds) {
  const errors = [];
  const next = character.nextLevel;
  if (!next) return { ok: false, errors: [`${character.name} has no nextLevel rules defined.`] };
  if (!Array.isArray(choiceIds)) return { ok: false, errors: ['Level-up picks must be a list of choice IDs.'] };
  const byId = new Map(next.choices.map(c => [c.id, c]));
  const seen = new Set();
  const counts = {};
  for (const id of choiceIds) {
    if (typeof id !== 'string' || !byId.has(id)) {
      errors.push(`Unknown level-up choice "${id}".`);
      continue;
    }
    if (seen.has(id)) {
      errors.push(`Level-up choice "${id}" is picked more than once.`);
      continue;
    }
    seen.add(id);
    const kind = byId.get(id).kind;
    counts[kind] = (counts[kind] || 0) + 1;
  }
  for (const [kind, count] of Object.entries(counts)) {
    const limit = next.limits?.[kind];
    if (limit !== undefined && count > limit) {
      errors.push(`Too many "${kind}" picks (${count}; maximum is ${limit}).`);
    }
  }
  for (const pair of next.balances || []) {
    const net = (counts[pair.add] || 0) - (counts[pair.remove] || 0);
    if (net < 0 || net > pair.net) {
      errors.push(`"${pair.add}" (${counts[pair.add] || 0}) minus "${pair.remove}" (${counts[pair.remove] || 0}) must be between 0 and ${pair.net}.`);
    }
  }
  return { ok: errors.length === 0, errors };
}

export function validateOptionAffordability(character, situation, option) {
  const errors = [];
  const kitById = new Map((character.kit || []).map(item => [item.id, item]));
  const resourceMax = new Map((character.resources || []).map(r => [r.id, r.max]));
  const resourceNames = new Map((character.resources || []).map(r => [r.id, r.name]));
  const abilityIds = Array.isArray(option?.abilities) ? option.abilities : [];

  const items = [];
  for (const id of abilityIds) {
    const item = kitById.get(id);
    if (!item) errors.push(`Unknown ability "${id}" is not on ${character.name}'s sheet.`);
    else items.push(item);
  }
  if (errors.length) return { ok: false, errors };

  const slots = { ...(situation?.slots || {}) };
  const resources = { ...(situation?.resources || {}) };

  // 1. Slot-to-resource conversions (e.g. Font of Magic converting a slot into SP)
  for (const item of items) {
    if (item.spendsSlot !== undefined) {
      const avail = slots[item.spendsSlot] || 0;
      if (avail < 1) {
        errors.push(`${item.name} needs a level ${item.spendsSlot} slot, which is unavailable in this situation.`);
      } else {
        slots[item.spendsSlot] = avail - 1;
        if (item.gains) {
          const cur = resources[item.gains.resource] || 0;
          const cap = resourceMax.get(item.gains.resource) ?? cur + item.gains.amount;
          resources[item.gains.resource] = Math.min(cap, cur + item.gains.amount);
        }
      }
    }
  }

  // 2. Non-spell resource costs and slot creation
  for (const item of items) {
    for (const cost of item.costs || []) {
      const avail = resources[cost.resource] || 0;
      if (avail < cost.amount) {
        const label = resourceNames.get(cost.resource) || cost.resource;
        errors.push(`${item.name} costs ${cost.amount} ${label}, but only ${avail} remain.`);
      } else {
        resources[cost.resource] = avail - cost.amount;
      }
    }
    if (item.grantsSlot !== undefined && !errors.length) {
      slots[item.grantsSlot] = (slots[item.grantsSlot] || 0) + 1;
    }
  }

  // 3. Spell slot / freeUse / ritual expenditure
  const slotLevels = Object.keys(slots).map(Number).filter(Number.isInteger).sort((a, b) => a - b);
  for (const item of items) {
    if (item.kind !== 'spell') continue;
    if (option.castAsRitual === true && item.ritual === true) continue;
    if (item.freeUse && (resources[item.freeUse] || 0) >= 1) {
      resources[item.freeUse] -= 1;
      continue;
    }
    const requested = Number.isInteger(option.slotLevel) && option.slotLevel >= item.level ? option.slotLevel : null;
    if (requested !== null) {
      if ((slots[requested] || 0) >= 1) {
        slots[requested] -= 1;
      } else {
        errors.push(`${item.name} requested a level ${requested} slot, which is unavailable in this situation.`);
      }
      continue;
    }
    const chosenLevel = slotLevels.find(lvl => lvl >= item.level && (slots[lvl] || 0) >= 1);
    if (chosenLevel === undefined) {
      errors.push(`${item.name} needs a level ${item.level}+ slot, which is unavailable in this situation.`);
    } else {
      slots[chosenLevel] -= 1;
    }
  }

  return { ok: errors.length === 0, errors };
}

export function validateSituation(character, situation) {
  const errors = [];
  if (!situation || typeof situation !== 'object') {
    return { ok: false, errors: ['Situation must be an object.'], normalized: null };
  }
  const hp = situation.hp;
  if (!Number.isInteger(hp) || hp < 0 || hp > character.combat.hp) {
    errors.push(`Situation HP must be a whole number from 0 to ${character.combat.hp}.`);
  }

  const slotMax = new Map((character.spellcasting?.slots || []).map(s => [s.level, s.max]));
  const slotMap = normalizeSlotMap(situation.slots, character);
  if (!slotMap) {
    errors.push('Situation spell slots are malformed.');
  } else {
    for (const [lvlStr, rem] of Object.entries(slotMap)) {
      const lvl = Number(lvlStr);
      if (!slotMax.has(lvl)) errors.push(`Situation lists unknown spell slot level ${lvl}.`);
      else if (rem < 0 || rem > slotMax.get(lvl)) errors.push(`Level ${lvl} slots remaining (${rem}) must be between 0 and ${slotMax.get(lvl)}.`);
    }
    for (const [lvl] of slotMax) {
      if (!Object.hasOwn(slotMap, lvl)) slotMap[lvl] = 0;
    }
  }

  const resMax = new Map((character.resources || []).map(r => [r.id, r.max]));
  const resMap = normalizeResourceMap(situation.resources, character);
  if (!resMap) {
    errors.push('Situation resources are malformed.');
  } else {
    for (const [id, rem] of Object.entries(resMap)) {
      if (!resMax.has(id)) errors.push(`Situation lists unknown resource "${id}".`);
      else if (rem < 0 || rem > resMax.get(id)) errors.push(`Resource "${id}" remaining (${rem}) must be between 0 and ${resMax.get(id)}.`);
    }
    for (const [id] of resMax) {
      if (!Object.hasOwn(resMap, id)) resMap[id] = 0;
    }
  }

  let concentratingOn = '';
  if (situation.concentratingOn !== undefined && situation.concentratingOn !== null) {
    if (typeof situation.concentratingOn !== 'string') {
      errors.push('concentratingOn must be a string or empty.');
    } else {
      const rawConc = situation.concentratingOn.trim();
      if (rawConc && rawConc.toLowerCase() !== 'none') {
        const concItems = (character.kit || []).filter(k => k.concentration);
        const match = concItems.find(k => k.id === rawConc || k.name.toLowerCase() === rawConc.toLowerCase());
        if (!match) errors.push(`concentratingOn ("${rawConc}") is not a concentration spell on ${character.name}'s sheet.`);
        else concentratingOn = match.name;
      }
    }
  }

  const summary = trimValue(situation.summary, 400);
  const normalized = errors.length ? null : {
    hp,
    slots: slotMap,
    resources: resMap,
    concentratingOn,
    ...(summary ? { summary } : {})
  };
  return { ok: errors.length === 0, errors, normalized };
}

export function validateDrill(character, topicId, raw, rng = Math.random) {
  const errors = [];
  if (!raw || typeof raw !== 'object') return { ok: false, errors: ['Drill must be a JSON object.'] };

  const title = trimValue(raw.title, 120);
  const scenario = trimValue(raw.scenario, 1600);
  const question = trimValue(raw.question, 400);
  if (!title) errors.push('Drill needs a title.');
  if (!scenario) errors.push('Drill needs a scenario.');
  if (!question) errors.push('Drill needs a question.');

  const sit = validateSituation(character, raw.situation);
  if (!sit.ok) errors.push(...sit.errors);

  const validTopicTags = new Set(tagsForTopic(topicId));
  const rawTags = Array.isArray(raw.skillTags) ? raw.skillTags : [];
  const skillTags = [...new Set(rawTags.filter(t => typeof t === 'string' && validTopicTags.has(t)))];
  if (skillTags.length !== rawTags.length || skillTags.length < 1 || skillTags.length > 3) {
    errors.push(`skillTags must list 1 to 3 unique tags belonging to topic "${topicId}".`);
  }

  if (!Array.isArray(raw.options) || raw.options.length !== 3) {
    errors.push('Drill must provide exactly 3 options.');
    return { ok: false, errors };
  }

  const qualities = raw.options.map(o => o?.quality);
  const expectedQualities = ['best', 'tempting', 'poor'];
  if (!expectedQualities.every(q => qualities.includes(q)) || new Set(qualities).size !== 3) {
    errors.push('Options must include exactly one "best", one "tempting", and one "poor" quality.');
  }

  const drillDmCall = trimValue(raw.dmCall, 600);
  const cleanedOptions = [];

  for (let i = 0; i < raw.options.length; i += 1) {
    const opt = raw.options[i];
    if (!opt || typeof opt !== 'object') {
      errors.push(`Option ${i + 1} must be an object.`);
      continue;
    }
    const label = trimValue(opt.label, 120);
    const text = trimValue(opt.text, 500);
    const explanation = trimValue(opt.explanation, 800);
    const repair = trimValue(opt.repair, 500);
    const optDmCall = trimValue(opt.dmCall, 600);
    if (!label) errors.push(`Option ${i + 1} needs a short label.`);
    if (!text) errors.push(`Option ${i + 1} needs action text.`);
    if (!explanation) errors.push(`Option ${i + 1} needs an explanation.`);
    if (!Array.isArray(opt.abilities) || !opt.abilities.every(a => typeof a === 'string')) {
      errors.push(`Option ${i + 1} abilities must be an array of IDs.`);
      continue;
    }
    const abilities = [...opt.abilities];
    let dmCallRulings = [];

    if (topicId === 'level-up') {
      if (!abilities.length) errors.push(`Option "${label || i + 1}" must name at least one level-up choice ID.`);
      else {
        const lvlCheck = validateLevelUpPicks(character, abilities);
        if (!lvlCheck.ok) errors.push(...lvlCheck.errors);
      }
    } else {
      if (topicId !== 'in-character' && !abilities.length) {
        errors.push(`Option "${label || i + 1}" must name at least one sheet ability ID.`);
      } else if (abilities.length && sit.ok) {
        const aff = validateOptionAffordability(character, sit.normalized, {
          abilities,
          castAsRitual: opt.castAsRitual === true,
          ...(Number.isInteger(opt.slotLevel) ? { slotLevel: opt.slotLevel } : {})
        });
        if (!aff.ok) errors.push(...aff.errors);
      }
      const pending = matchingPendingRulings(character, abilities);
      if (pending.length) {
        if (!optDmCall && !drillDmCall) {
          errors.push(`Option uses abilities touching pending DM ruling (${pending.map(r => r.topic).join(', ')}) without a dmCall note.`);
        }
        dmCallRulings = pending.map(({ id, topic, text: rulingText }) => ({ id, topic, text: rulingText }));
      }
    }

    cleanedOptions.push({
      label,
      text,
      quality: opt.quality,
      abilities,
      castAsRitual: opt.castAsRitual === true,
      explanation,
      repair,
      dmCall: optDmCall,
      dmCallRulings
    });
  }

  if (errors.length) return { ok: false, errors };

  // Fisher-Yates shuffle so best/tempting/poor vary position
  const shuffled = [...cleanedOptions];
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  const letters = ['A', 'B', 'C'];
  const options = shuffled.map((opt, idx) => ({ ...opt, letter: letters[idx] }));

  return {
    ok: true,
    drill: {
      characterId: character.id,
      topicId,
      title,
      scenario,
      question,
      situation: sit.normalized,
      skillTags,
      dmCall: drillDmCall,
      options
    }
  };
}
