import { sheetPromptContext } from './characters.js';
import { structuredCompletion, DRILL_TOKEN_LIMIT, TrainerError } from './openrouter.js';
import { validateDrill } from './validate.js';

export function drillJsonSchema(character, topic) {
  const slotLevels = (character.spellcasting?.slots || []).map(s => s.level);
  const resourceIds = (character.resources || []).map(r => r.id);
  const topicTagIds = topic.tags.map(t => t.id);
  const validAbilityIds = topic.id === 'level-up' && character.nextLevel
    ? character.nextLevel.choices.map(c => c.id)
    : character.kit.map(k => k.id);

  const slotItemSchema = {
    type: 'object',
    additionalProperties: false,
    properties: {
      level: slotLevels.length ? { type: 'integer', enum: slotLevels } : { type: 'integer' },
      remaining: { type: 'integer' }
    },
    required: ['level', 'remaining']
  };

  const resourceItemSchema = {
    type: 'object',
    additionalProperties: false,
    properties: {
      id: resourceIds.length ? { type: 'string', enum: resourceIds } : { type: 'string' },
      remaining: { type: 'integer' }
    },
    required: ['id', 'remaining']
  };

  return {
    type: 'object',
    additionalProperties: false,
    properties: {
      title: { type: 'string' },
      scenario: { type: 'string' },
      question: { type: 'string' },
      situation: {
        type: 'object',
        additionalProperties: false,
        properties: {
          hp: { type: 'integer' },
          slots: slotLevels.length ? { type: 'array', items: slotItemSchema } : { type: 'array', maxItems: 0, items: slotItemSchema },
          resources: resourceIds.length ? { type: 'array', items: resourceItemSchema } : { type: 'array', maxItems: 0, items: resourceItemSchema },
          concentratingOn: { type: 'string' },
          summary: { type: 'string' }
        },
        required: ['hp', 'slots', 'resources', 'concentratingOn', 'summary']
      },
      skillTags: {
        type: 'array',
        items: { type: 'string', enum: topicTagIds }
      },
      dmCall: { type: 'string' },
      options: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            label: { type: 'string' },
            text: { type: 'string' },
            quality: { type: 'string', enum: ['best', 'tempting', 'poor'] },
            abilities: { type: 'array', items: { type: 'string', enum: validAbilityIds } },
            castAsRitual: { type: 'boolean' },
            explanation: { type: 'string' },
            repair: { type: 'string' },
            dmCall: { type: 'string' }
          },
          required: ['label', 'text', 'quality', 'abilities', 'castAsRitual', 'explanation', 'repair', 'dmCall']
        }
      }
    },
    required: ['title', 'scenario', 'question', 'situation', 'skillTags', 'dmCall', 'options']
  };
}

export function drillMessages(character, topic, { weakTags = [], recentTitles = [] } = {}) {
  const sheet = sheetPromptContext(character, topic.id);
  const slotList = (character.spellcasting?.slots || []).map(s => `level ${s.level} (max ${s.max})`).join(', ') || 'none';
  const resList = (character.resources || []).map(r => `${r.id} (max ${r.max})`).join(', ') || 'none';

  let topicRules = 'For tactics drills, every option must list the exact kit IDs used in `abilities`, and the situation must have enough HP, spell slots, and resources to afford EVERY option.';
  if (topic.id === 'in-character') {
    topicRules = 'For in-character drills, build a vivid scene testing the character’s traits, ideals, bonds, flaws, and voice. Grade options on how authentically they fit the sheet’s personality, bonds, and flaws. List any kit IDs used (or `["action.talk"]` when purely speaking).';
  } else if (topic.id === 'level-up') {
    topicRules = `For level-up drills, every option must list valid \`nextLevel.choices\` IDs in \`abilities\` obeying all \`nextLevel.limits\` and \`nextLevel.balances\`. Set situation HP/slots/resources to current full values or 0/appropriate state. Judge picks against \`goals\`, \`partyGaps\`, and \`nextLevel.rules\`.`;
  }

  const system = `You are the D&D ${character.edition} tactical trainer for ${character.name}.
Ground EVERY rule, number, spell, feature, companion detail, and DM ruling strictly in the provided character JSON. Never invent spells, magic items, gear, feats, or higher-level features not on the sheet.

Rules to enforce strictly:
1. \`options\` MUST have exact length 3: one \`best\`, one \`tempting\` (plausible mistake/suboptimal habit), and one \`poor\` (wasteful, illegal/dangerous, or out-of-character).
2. \`situation.slots\` must include entries for every slot level (${slotList}) with \`0 <= remaining <= max\`. \`situation.resources\` must include entries for every resource (${resList}) with \`0 <= remaining <= max\`. \`situation.hp\` must be \`0 <= hp <= ${character.combat.hp}\`.
3. \`situation.concentratingOn\` must be \`""\` or the exact name of one concentration spell from \`kit\`.
4. ${topicRules}
5. Check \`rulings\`: if any option uses a combination matching a \`pending\` ruling's \`triggers\`, you MUST explain the open DM question in \`dmCall\` (for that option or the drill). Never treat a pending ruling as confirmed approval.
6. Keep \`skillTags\` to 1–3 IDs from this topic's tags: ${topic.tags.map(t => `${t.id} (${t.label})`).join(', ')}.
7. Keep every field crisp and scannable (no walls of text, no markdown or HTML), grounded in the campaign tone (${character.campaign.name}: ${character.campaign.tone}):
   - \`scenario\`: 2–3 short punchy sentences (35–55 words max) stating immediate tactical positions and stakes.
   - \`question\`: 1 direct question under 14 words.
   - \`options[].label\`: 2–5 words; \`options[].text\`: 1 short sentence under 20 words.
   - \`options[].explanation\`: 1–2 crisp sentences under 35 words leading with the mechanical rule; \`options[].repair\`: 1 short actionable sentence under 20 words (or "" for \`best\`).`;

  const userPayload = {
    topic: { id: topic.id, name: topic.name, description: topic.description, tags: topic.tags },
    focusWeakTags: weakTags.slice(0, 3),
    avoidRepeatingTitles: recentTitles.slice(-8),
    character: sheet
  };

  return [
    { role: 'system', content: system },
    { role: 'user', content: JSON.stringify(userPayload) }
  ];
}

export async function generateDrill(request, ai, character, topic, opts = {}, completionFn = structuredCompletion) {
  const schema = drillJsonSchema(character, topic);
  const messages = drillMessages(character, topic, opts);
  const firstRaw = await completionFn(request, ai, messages, 'trainer_drill', schema, DRILL_TOKEN_LIMIT);
  const firstCheck = validateDrill(character, topic.id, firstRaw, opts.rng);
  if (firstCheck.ok) return firstCheck.drill;

  const retryMessages = [
    ...messages,
    { role: 'assistant', content: JSON.stringify(firstRaw) },
    {
      role: 'user',
      content: `Your drill failed server validation:\n- ${firstCheck.errors.join('\n- ')}\nFix every listed issue using only IDs and limits from the character sheet, and return valid JSON.`
    }
  ];
  const secondRaw = await completionFn(request, ai, retryMessages, 'trainer_drill', schema, DRILL_TOKEN_LIMIT);
  const secondCheck = validateDrill(character, topic.id, secondRaw, opts.rng);
  if (secondCheck.ok) return secondCheck.drill;

  throw new TrainerError('Could not generate a valid drill for this character sheet. Try again or pick another model.', 502, 'invalid_drill');
}
