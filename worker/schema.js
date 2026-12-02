// Validates a character file against schema/character.schema.json (a small JSON Schema subset)
// and then checks the cross-references the schema cannot express. Returns plain-language errors.

function typeOf(value) {
  if (Array.isArray(value)) return 'array';
  if (value === null) return 'null';
  if (Number.isInteger(value)) return 'integer';
  return typeof value;
}

function resolveRef(root, ref) {
  if (!ref.startsWith('#/')) throw new Error(`Unsupported $ref ${ref}`);
  return ref.slice(2).split('/').reduce((node, key) => node[key], root);
}

function walk(root, schema, value, path, errors) {
  if (schema.$ref) return walk(root, resolveRef(root, schema.$ref), value, path, errors);
  const where = path || 'the file';
  if ('const' in schema && value !== schema.const) { errors.push(`${where} must be ${JSON.stringify(schema.const)}.`); return; }
  if (schema.enum && !schema.enum.includes(value)) { errors.push(`${where} must be one of: ${schema.enum.join(', ')}.`); return; }
  if (schema.type) {
    const actual = typeOf(value);
    const ok = schema.type === actual || (schema.type === 'number' && actual === 'integer');
    if (!ok) { errors.push(`${where} must be ${schema.type === 'integer' ? 'a whole number' : `a${/^[aeiou]/.test(schema.type) ? 'n' : ''} ${schema.type}`}.`); return; }
  }
  if (typeof value === 'string') {
    if (schema.minLength !== undefined && value.length < schema.minLength) errors.push(`${where} must not be empty.`);
    if (schema.maxLength !== undefined && value.length > schema.maxLength) errors.push(`${where} is longer than ${schema.maxLength} characters.`);
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) errors.push(`${where} ("${value}") has the wrong format (${schema.pattern}).`);
  }
  if (typeof value === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) errors.push(`${where} must be at least ${schema.minimum}.`);
    if (schema.maximum !== undefined && value > schema.maximum) errors.push(`${where} must be at most ${schema.maximum}.`);
  }
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) errors.push(`${where} needs at least ${schema.minItems} item(s).`);
    if (schema.items) value.forEach((item, index) => walk(root, schema.items, item, `${path}[${index}]`, errors));
  }
  if (typeOf(value) === 'object') {
    for (const key of schema.required || []) if (!(key in value)) errors.push(`${where} is missing "${key}".`);
    for (const [key, child] of Object.entries(value)) {
      const childPath = path ? `${path}.${key}` : key;
      if (schema.properties && key in schema.properties) walk(root, schema.properties[key], child, childPath, errors);
      else if (schema.additionalProperties === false) errors.push(`${where} has an unknown field "${key}".`);
      else if (schema.additionalProperties && typeof schema.additionalProperties === 'object') walk(root, schema.additionalProperties, child, childPath, errors);
    }
  }
}

function duplicates(values) {
  const seen = new Set();
  return [...new Set(values.filter(value => seen.has(value) || !seen.add(value)))];
}

export function crossCheck(character) {
  const errors = [];
  const kitIds = new Set(character.kit.map(item => item.id));
  const resourceIds = new Set(character.resources.map(item => item.id));
  const companionIds = new Set(character.companions.map(item => item.id));
  for (const id of duplicates(character.kit.map(item => item.id))) errors.push(`kit id "${id}" is used more than once.`);
  for (const id of duplicates(character.resources.map(item => item.id))) errors.push(`resource id "${id}" is used more than once.`);
  for (const id of duplicates(character.rulings.map(item => item.id))) errors.push(`ruling id "${id}" is used more than once.`);
  const slotLevels = (character.spellcasting?.slots || []).map(slot => slot.level);
  for (const level of duplicates(slotLevels)) errors.push(`spell slot level ${level} is listed more than once.`);
  const maxSlot = Math.max(0, ...(character.spellcasting?.slots || []).filter(slot => slot.max > 0).map(slot => slot.level));
  for (const item of character.kit) {
    const label = `kit "${item.id}"`;
    if (item.kind === 'spell') {
      if (!Number.isInteger(item.level) || item.level < 1) errors.push(`${label} is a spell and needs a level from 1 to 9.`);
      else if (!character.spellcasting) errors.push(`${label} is a spell but the character has no spellcasting section.`);
      else if (item.level > maxSlot && !item.freeUse && !item.ritual) errors.push(`${label} is level ${item.level} but the highest slot is ${maxSlot}.`);
    }
    if (item.kind === 'cantrip' && item.level !== undefined && item.level !== 0) errors.push(`${label} is a cantrip, so its level must be 0 or omitted.`);
    for (const cost of item.costs || []) if (!resourceIds.has(cost.resource)) errors.push(`${label} costs unknown resource "${cost.resource}".`);
    if (item.freeUse && !resourceIds.has(item.freeUse)) errors.push(`${label} has freeUse "${item.freeUse}", which is not a resource.`);
    if (item.gains && !resourceIds.has(item.gains.resource)) errors.push(`${label} gains unknown resource "${item.gains.resource}".`);
    for (const level of [item.spendsSlot, item.grantsSlot]) if (level !== undefined && !slotLevels.includes(level)) errors.push(`${label} refers to spell slot level ${level}, which the character does not list.`);
    if (item.kind === 'companion' && !companionIds.has(item.companion)) errors.push(`${label} must name a companion id from companions.`);
  }
  for (const ruling of character.rulings) {
    for (const set of ruling.triggers || []) for (const id of set) if (!kitIds.has(id)) errors.push(`ruling "${ruling.id}" triggers on unknown kit id "${id}".`);
  }
  const next = character.nextLevel;
  if (next) {
    if (next.level !== character.level + 1) errors.push(`nextLevel.level must be ${character.level + 1}.`);
    for (const id of duplicates(next.choices.map(choice => choice.id))) errors.push(`nextLevel choice id "${id}" is used more than once.`);
    const kinds = new Set(next.choices.map(choice => choice.kind));
    for (const kind of Object.keys(next.limits)) if (!kinds.has(kind)) errors.push(`nextLevel.limits names kind "${kind}" but no choice has it.`);
    for (const kind of kinds) if (!(kind in next.limits)) errors.push(`nextLevel.limits needs a maximum for kind "${kind}".`);
    for (const pair of next.balances || []) for (const kind of [pair.add, pair.remove]) if (!kinds.has(kind)) errors.push(`nextLevel.balances names unknown kind "${kind}".`);
  }
  return errors;
}

export function validateCharacter(character, schema) {
  const errors = [];
  walk(schema, schema, character, '', errors);
  if (errors.length) return errors;
  return crossCheck(character);
}
