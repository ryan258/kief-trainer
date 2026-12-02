export function findCharacter(characters, id) {
  if (typeof id !== 'string') return null;
  return characters.find(character => character.id === id) || null;
}

export function characterForClient(character) {
  const { sources, ...rest } = character;
  return rest;
}

export function sheetPromptContext(character, topicId) {
  const base = {
    id: character.id,
    name: character.name,
    summary: character.summary,
    edition: character.edition,
    level: character.level,
    classes: character.classes,
    species: character.species,
    background: character.background,
    abilities: character.abilities,
    saves: character.saves,
    proficiencyBonus: character.proficiencyBonus,
    skills: character.skills,
    traits: character.traits,
    combat: character.combat,
    spellcasting: character.spellcasting || null,
    resources: character.resources,
    kit: character.kit.map(({ id, kind, name, level, casting, concentration, ritual, freeUse, costs, spendsSlot, grantsSlot, gains, companion, summary }) => ({
      id, kind, name,
      ...(level !== undefined ? { level } : {}),
      casting,
      ...(concentration !== undefined ? { concentration } : {}),
      ...(ritual !== undefined ? { ritual } : {}),
      ...(freeUse ? { freeUse } : {}),
      ...(costs ? { costs } : {}),
      ...(spendsSlot !== undefined ? { spendsSlot } : {}),
      ...(grantsSlot !== undefined ? { grantsSlot } : {}),
      ...(gains ? { gains } : {}),
      ...(companion ? { companion } : {}),
      summary
    })),
    companions: character.companions,
    campaign: character.campaign,
    goals: character.goals,
    partyGaps: character.partyGaps,
    rulings: character.rulings.map(({ id, topic, status, text, triggers }) => ({
      id, topic, status, text,
      ...(triggers ? { triggers } : {})
    }))
  };
  if (topicId === 'in-character' || topicId === 'social') {
    base.personality = character.personality;
  } else {
    base.personality = {
      traits: character.personality.traits,
      bonds: character.personality.bonds,
      flaws: character.personality.flaws
    };
  }
  if (topicId === 'level-up' && character.nextLevel) {
    base.nextLevel = character.nextLevel;
  }
  return base;
}
