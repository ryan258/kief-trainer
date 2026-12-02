export const TOPICS = [
  {
    id: 'action-economy',
    name: 'Action economy',
    category: 'tactics',
    description: 'Pair actions, bonus actions, movement, and the one-slot-per-turn rule.',
    available: () => true,
    tags: [
      { id: 'action.one-slot-rule', label: 'One spell slot per turn' },
      { id: 'action.bonus-action-pairing', label: 'Bonus action pairing' },
      { id: 'action.positioning-and-cover', label: 'Positioning and cover' },
      { id: 'action.cantrip-vs-slot', label: 'Cantrip vs. leveled spell' }
    ]
  },
  {
    id: 'concentration',
    name: 'Concentration',
    category: 'tactics',
    description: 'Decide when to hold, swap, or protect an active concentration spell.',
    available: c => Array.isArray(c.kit) && c.kit.some(k => k.concentration),
    tags: [
      { id: 'concentration.drop-vs-keep', label: 'Drop vs. keep concentration' },
      { id: 'concentration.protect-caster', label: 'Protect concentration' },
      { id: 'concentration.landing-and-risk', label: 'Landing and end-of-spell risk' }
    ]
  },
  {
    id: 'reactions',
    name: 'Reactions',
    category: 'tactics',
    description: 'Time defensive and disruptive reactions without wasting your Reaction or slots.',
    available: c => Array.isArray(c.kit) && c.kit.some(k => k.casting === 'reaction'),
    tags: [
      { id: 'reaction.shield-timing', label: 'Shield and defense timing' },
      { id: 'reaction.counterspell-timing', label: 'Counterspell timing' },
      { id: 'reaction.feather-fall-rescue', label: 'Fall rescue reaction' },
      { id: 'reaction.turn-limit', label: 'Reaction on your turn vs. others' }
    ]
  },
  {
    id: 'resources',
    name: 'Slots & resources',
    category: 'tactics',
    description: 'Manage spell slots, Metamagic, Font of Magic, and rest pacing across a day.',
    available: c => Boolean(c.spellcasting) || (Array.isArray(c.resources) && c.resources.length > 0),
    tags: [
      { id: 'resource.metamagic-value', label: 'Metamagic value' },
      { id: 'resource.font-of-magic', label: 'Font of Magic trades' },
      { id: 'resource.pacing-long-day', label: 'Long-day pacing' },
      { id: 'resource.rest-recovery', label: 'Short and Long Rest recovery' }
    ]
  },
  {
    id: 'companion',
    name: 'Companion',
    category: 'tactics',
    description: 'Coordinate scouting, signals, touch delivery, and staying alive.',
    available: c => Array.isArray(c.companions) && c.companions.length > 0,
    tags: [
      { id: 'companion.safety-and-exit', label: 'Companion safety and exit' },
      { id: 'companion.scouting-signals', label: 'Scouting and signals' },
      { id: 'companion.action-and-delivery', label: 'Actions and touch delivery' }
    ]
  },
  {
    id: 'exploration',
    name: 'Exploration & utility',
    category: 'tactics',
    description: 'Use rituals, cantrips, and party handoffs outside direct combat.',
    available: () => true,
    tags: [
      { id: 'exploration.utility-spells', label: 'Utility and ritual choices' },
      { id: 'exploration.party-handoff', label: 'Party handoffs for weak skills' },
      { id: 'exploration.whimsy-creativity', label: 'Creative environmental play' }
    ]
  },
  {
    id: 'social',
    name: 'Social',
    category: 'tactics',
    description: 'Navigate conversations with skills, subtle magic, and table-friendly pacing.',
    available: () => true,
    tags: [
      { id: 'social.persuasion-and-insight', label: 'Persuasion and Insight' },
      { id: 'social.subtle-magic', label: 'Subtle or non-intrusive magic' },
      { id: 'social.table-flow', label: 'Leave room for teammates' }
    ]
  },
  {
    id: 'in-character',
    name: 'In character',
    category: 'development',
    description: 'Respond in the character’s voice, honoring bonds, ideals, and flaws.',
    available: () => true,
    tags: [
      { id: 'character.voice-and-delivery', label: 'Voice and delivery' },
      { id: 'character.bonds-and-ideals', label: 'Bonds and ideals' },
      { id: 'character.flaws-and-restraint', label: 'Flaws and restraint' }
    ]
  },
  {
    id: 'level-up',
    name: 'Level-up',
    category: 'development',
    description: 'Evaluate legal next-level choices against character goals and party gaps.',
    available: c => Boolean(c.nextLevel),
    tags: [
      { id: 'levelup.goal-fit', label: 'Fit with character goals' },
      { id: 'levelup.party-gaps', label: 'Covering party gaps' },
      { id: 'levelup.rules-legality', label: 'Level-up rules legality' }
    ]
  }
];

export function topicsForCharacter(character) {
  return TOPICS.filter(topic => topic.available(character)).map(({ available, ...rest }) => rest);
}

export function topicById(id) {
  const found = TOPICS.find(topic => topic.id === id);
  if (!found) return null;
  const { available, ...rest } = found;
  return rest;
}

export function allSkillTags() {
  const map = {};
  for (const topic of TOPICS) {
    for (const tag of topic.tags) {
      map[tag.id] = { id: tag.id, label: tag.label, topicId: topic.id };
    }
  }
  return map;
}

export function tagsForTopic(topicId) {
  const topic = TOPICS.find(t => t.id === topicId);
  return topic ? topic.tags.map(tag => tag.id) : [];
}
