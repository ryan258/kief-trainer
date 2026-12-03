const dgEsc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
const dgSigned = n => (Number(n) >= 0 ? `+${Number(n)}` : String(Number(n)));
const dgClip = (text, max = 96) => {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
};

function dgArrowDown(label = '') {
  return `<div class="dg-arrow-down" aria-hidden="true">
    <svg class="dg-arrow-svg" viewBox="0 0 24 24" width="20" height="20"><path d="M12 3v15m0 0l-5-5m5 5l5-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
    ${label ? `<span class="dg-arrow-label">${dgEsc(label)}</span>` : ''}
  </div>`;
}

function dgArrowRight() {
  return `<span class="dg-arrow-right" aria-hidden="true">
    <svg class="dg-arrow-svg" viewBox="0 0 24 24" width="18" height="18"><path d="M4 12h15m0 0l-5-5m5 5l-5 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
  </span>`;
}

function dgArrowBi() {
  return `<div class="dg-arrow-bi" aria-hidden="true">
    <svg class="dg-arrow-svg" viewBox="0 0 28 28" width="24" height="24"><path d="M5 9h17m0 0l-4-4m4 4l-4 4M23 19H6m0 0l4-4m-4 4l4 4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
  </div>`;
}

function dgPips(remaining, max) {
  const safeMax = Math.max(0, Number(max) || 0);
  const safeRem = Math.max(0, Math.min(safeMax, Number(remaining) || 0));
  if (safeMax === 0) return '<span class="dg-muted">0</span>';
  const items = [];
  for (let i = 0; i < safeMax; i += 1) {
    const on = i < safeRem;
    items.push(`<span class="pip ${on ? 'pip-on' : 'pip-off'}" aria-hidden="true">${on ? '●' : '○'}</span>`);
  }
  return `<span class="dg-pips" aria-label="${safeRem} of ${safeMax}">${items.join('')}</span>`;
}

function dgCostLabel(item) {
  const parts = [];
  if (item.level > 0) parts.push(`L${item.level}`);
  if (item.concentration) parts.push('Conc');
  if (item.ritual) parts.push('Ritual');
  if (Array.isArray(item.costs)) {
    for (const c of item.costs) {
      const unit = c.resource === 'sorcery-points' ? 'SP' : c.resource;
      parts.push(`${c.amount} ${unit}`);
    }
  }
  return parts.join(' · ');
}

function dgSlotRemaining(character, situation, level) {
  if (!situation?.slots) return character.spellcasting?.slots?.find(s => s.level === level)?.max ?? 0;
  if (Array.isArray(situation.slots)) {
    return situation.slots.find(s => s.level === level)?.remaining ?? 0;
  }
  return situation.slots[level] ?? situation.slots[String(level)] ?? 0;
}

function dgResourceRemaining(character, situation, resId) {
  if (!situation?.resources) return character.resources?.find(r => r.id === resId)?.max ?? 0;
  if (Array.isArray(situation.resources)) {
    return situation.resources.find(r => r.id === resId)?.remaining ?? 0;
  }
  return situation.resources[resId] ?? 0;
}

export function formatKitSummaryParts(summary) {
  const raw = String(summary ?? '').replace(/\s+/g, ' ').trim();
  if (!raw) return { mechanics: '', job: '', caution: '' };
  const jobIdx = raw.search(/\bJob:\s*/i);
  const cautionIdx = raw.search(/\bCaution:\s*/i);

  const points = [
    ...(jobIdx >= 0 ? [{ key: 'job', idx: jobIdx }] : []),
    ...(cautionIdx >= 0 ? [{ key: 'caution', idx: cautionIdx }] : [])
  ].sort((a, b) => a.idx - b.idx);

  const mechanics = (points.length ? raw.slice(0, points[0].idx) : raw).trim();
  let job = '';
  let caution = '';
  for (let i = 0; i < points.length; i += 1) {
    const start = points[i].idx;
    const end = i + 1 < points.length ? points[i + 1].idx : raw.length;
    const chunk = raw.slice(start, end).trim();
    if (points[i].key === 'job') job = chunk.replace(/^Job:\s*/i, '').trim();
    if (points[i].key === 'caution') caution = chunk.replace(/^Caution:\s*/i, '').trim();
  }
  return { mechanics, job, caution };
}

function dgReactionRow(item, character) {
  const parts = formatKitSummaryParts(item.summary);
  const firstClause = (parts.mechanics.split('.')[0] || '').trim();
  const triggerMatch = firstClause.match(/^Reaction:\s*([^;]+)/i);
  const trigger = triggerMatch ? triggerMatch[1].trim() : (item.companion ? 'You cast a Touch spell' : 'Trigger met');
  const payoff = parts.job || dgClip(parts.mechanics.replace(/^Reaction:\s*[^;]+;?\s*/i, ''), 82);
  const cost = item.companion
    ? `${character.companions?.find(c => c.id === item.companion)?.name || 'Companion'}'s Reaction`
    : (item.level > 0 ? `L${item.level} slot + Reaction` : 'Reaction');
  const extra = item.id === 'spell.counterspell' && character.spellcasting
    ? ` (CON save vs DC ${character.spellcasting.saveDC})`
    : '';

  return `<div class="dg-rx-row">
    <div class="dg-rx-box dg-rx-trigger"><span class="dg-micro">Trigger</span><strong>${dgEsc(dgClip(trigger, 60))}</strong></div>
    ${dgArrowRight()}
    <div class="dg-rx-box dg-rx-spell"><span class="dg-micro">${dgEsc(cost)}</span><strong>${dgEsc(item.name)}</strong></div>
    ${dgArrowRight()}
    <div class="dg-rx-box dg-rx-payoff"><span class="dg-micro">Payoff</span><span>${dgEsc(dgClip(payoff + extra, 92))}</span></div>
  </div>`;
}

function dgActionEconomyDiagram(character) {
  const kit = character.kit || [];
  const bonusItems = kit.filter(k => k.casting === 'bonus');
  const reactionItems = kit.filter(k => k.casting === 'reaction');
  const cantrips = kit.filter(k => k.kind === 'cantrip').slice(0, 4);

  const bonusSlotSpells = bonusItems.filter(k => k.spendsSlot || (k.level && k.level > 0));
  const bonusFreeOrFeatures = bonusItems.filter(k => !k.spendsSlot && (!k.level || k.level === 0));

  const bonusChips = bonusItems.length
    ? bonusItems.map(k => {
        const tag = dgCostLabel(k);
        return `<span class="dg-chip dg-chip-bonus">${dgEsc(k.name)}${tag ? ` <small>${dgEsc(tag)}</small>` : ''}</span>`;
      }).join('')
    : '<span class="dg-muted">Standard bonus actions</span>';

  const rxChips = reactionItems.length
    ? reactionItems.map(k => `<span class="dg-chip dg-chip-reaction">${dgEsc(k.name)}${k.level > 0 ? ` <small>L${k.level}</small>` : ''}</span>`).join('')
    : '<span class="dg-muted">Opportunity Attack</span>';

  const cantripHint = cantrips.length
    ? `<div class="dg-chip-row">${cantrips.map(c => `<span class="dg-chip dg-chip-action">${dgEsc(c.name)}</span>`).join('')}</div>`
    : '';

  const slotGate = character.spellcasting ? `
    ${dgArrowDown('Decision gate')}
    <div class="dg-gate">
      <div class="dg-gate-title">2024 Rule: Max 1 Leveled Spell Slot / Turn</div>
      <div class="dg-branch-row">
        <div class="dg-node dg-node-warn">
          <div class="dg-node-head"><strong>Bonus uses a Slot</strong><span class="dg-badge dg-badge-warn">Blocks leveled Action</span></div>
          <p class="dg-small">${bonusSlotSpells.length ? bonusSlotSpells.map(s => dgEsc(s.name)).join(', ') : 'Bonus spell slot'}</p>
          <div class="dg-flow-inline">${dgArrowRight()}<span>Action = Cantrip, Dodge, Dash, or Disengage</span></div>
        </div>
        <div class="dg-node dg-node-good">
          <div class="dg-node-head"><strong>Bonus is a Feature (0 slot)</strong><span class="dg-badge dg-badge-good">Leveled Action OK</span></div>
          <p class="dg-small">${bonusFreeOrFeatures.length ? bonusFreeOrFeatures.map(s => dgEsc(s.name)).join(', ') : 'Class / item feature'}</p>
          <div class="dg-flow-inline">${dgArrowRight()}<span>Action = Can cast 1 leveled spell</span></div>
        </div>
      </div>
    </div>` : '';

  return `<div class="dg-shell" data-diagram="action-economy">
    <div class="dg-title-row">
      <h3>Turn Action System</h3>
      <span class="dg-tag">Move + Action + Bonus + 1 Reaction/round</span>
    </div>
    <div class="dg-lanes dg-lanes-4">
      <div class="dg-node">
        <div class="dg-node-head"><strong>Move</strong><span class="dg-badge">${dgEsc(character.combat.speed)} ft</span></div>
        <p class="dg-small">Split freely before &amp; after your Action.</p>
      </div>
      <div class="dg-node">
        <div class="dg-node-head"><strong>Action</strong><span class="dg-badge">1 / turn</span></div>
        <p class="dg-small">Magic · Attack · Dodge · Dash · Disengage</p>
        ${cantripHint}
      </div>
      <div class="dg-node">
        <div class="dg-node-head"><strong>Bonus Action</strong><span class="dg-badge">1 / turn</span></div>
        <div class="dg-chip-row">${bonusChips}</div>
      </div>
      <div class="dg-node">
        <div class="dg-node-head"><strong>Reaction</strong><span class="dg-badge">1 / round</span></div>
        <div class="dg-chip-row">${rxChips}</div>
      </div>
    </div>
    ${slotGate}
  </div>`;
}

function dgConcentrationDiagram(character, situation) {
  const concSpells = (character.kit || []).filter(k => k.concentration);
  const active = situation?.concentratingOn || '';
  const conSave = character.saves?.con ?? 0;
  const ac = character.combat?.ac ?? 10;
  const hasShield = (character.kit || []).some(k => k.id === 'spell.shield');

  const spellChips = concSpells.length
    ? concSpells.map(s => {
        const isCurrent = active && s.name.toLowerCase() === active.toLowerCase();
        return `<span class="dg-chip ${isCurrent ? 'dg-chip-active' : 'dg-chip-action'}">${dgEsc(s.name)}${s.level ? ` <small>L${s.level}</small>` : ''}</span>`;
      }).join('')
    : '<span class="dg-muted">No concentration spells on sheet</span>';

  return `<div class="dg-shell" data-diagram="concentration">
    <div class="dg-title-row">
      <h3>Concentration State Machine</h3>
      <span class="dg-tag">CON save ${dgEsc(dgSigned(conSave))} · AC ${dgEsc(ac)}${hasShield ? ` (Shield → ${ac + 5})` : ''}</span>
    </div>
    <div class="dg-node ${active ? 'dg-node-accent' : ''}">
      <div class="dg-node-head">
        <strong>Stage 1 · Active Slot (Max 1)</strong>
        <span class="dg-badge ${active ? 'dg-badge-accent' : 'dg-badge-good'}">${active ? `Holding: ${dgEsc(active)}` : 'Open / Ready'}</span>
      </div>
      <div class="dg-chip-row">${spellChips}</div>
    </div>
    ${dgArrowDown('Can break via 3 triggers')}
    <div class="dg-lanes dg-lanes-3">
      <div class="dg-node dg-node-warn">
        <div class="dg-node-head"><strong>1. Cast New Conc Spell</strong><span class="dg-badge dg-badge-warn">Instant</span></div>
        <p class="dg-small">Previous spell ends the moment you start casting.</p>
      </div>
      <div class="dg-node dg-node-accent">
        <div class="dg-node-head"><strong>2. Take Damage</strong><span class="dg-badge dg-badge-accent">CON ${dgEsc(dgSigned(conSave))}</span></div>
        <p class="dg-small">DC = max(10, half damage)</p>
        <div class="dg-dc-strip">
          <span>≤20 dmg → DC 10</span>
          <span>30 dmg → DC 15</span>
          <span>40 dmg → DC 20</span>
        </div>
      </div>
      <div class="dg-node dg-node-bad">
        <div class="dg-node-head"><strong>3. Incapacitated / 0 HP</strong><span class="dg-badge dg-badge-bad">Auto-drop</span></div>
        <p class="dg-small">No save allowed — spell ends at once.</p>
      </div>
    </div>
    ${dgArrowDown('Protection stack')}
    <div class="dg-flow-row">
      <div class="dg-flow-step"><strong>1. Distance &amp; Cover</strong><span>Break line of sight</span></div>
      ${dgArrowRight()}
      <div class="dg-flow-step"><strong>2. AC ${dgEsc(ac)}${hasShield ? ` → ${ac + 5}` : ''}</strong><span>${hasShield ? `Shield blocks ${ac}–${ac + 4}` : 'Avoid hits first'}</span></div>
      ${dgArrowRight()}
      <div class="dg-flow-step"><strong>3. CON ${dgEsc(dgSigned(conSave))}</strong><span>Fail only on low roll</span></div>
    </div>
  </div>`;
}

function dgReactionsDiagram(character) {
  const rxItems = (character.kit || []).filter(k => k.casting === 'reaction');
  const rows = rxItems.length
    ? rxItems.map(item => dgReactionRow(item, character)).join('')
    : '<div class="dg-node"><p class="dg-small">Opportunity Attack when a hostile creature leaves your reach.</p></div>';

  const selfRxNames = rxItems.filter(k => !k.companion).map(k => k.name);
  const lockedOut = selfRxNames.length > 1
    ? `${selfRxNames.slice(0, -1).join(', ')}, and ${selfRxNames.at(-1)}`
    : (selfRxNames[0] || 'other Reactions');

  return `<div class="dg-shell" data-diagram="reactions">
    <div class="dg-title-row">
      <h3>Reaction Timing &amp; Triggers</h3>
      <span class="dg-tag">1 Reaction / round · Resets on your turn</span>
    </div>
    <div class="dg-flow-row">
      <div class="dg-flow-step"><strong>Trigger Happens</strong><span>On any turn</span></div>
      ${dgArrowRight()}
      <div class="dg-flow-step"><strong>Spend Reaction</strong><span>1 per round</span></div>
      ${dgArrowRight()}
      <div class="dg-flow-step"><strong>Resets</strong><span>Start of your next turn</span></div>
    </div>
    <div class="dg-rx-list">${rows}</div>
    <div class="dg-node dg-node-warn">
      <strong>Tradeoff:</strong> Spending your Reaction early locks out ${dgEsc(lockedOut)} until your next turn starts.
    </div>
  </div>`;
}

function dgResourcesDiagram(character, situation) {
  const slots = character.spellcasting?.slots || [];
  const resources = character.resources || [];
  const kit = character.kit || [];
  const spRes = resources.find(r => r.id === 'sorcery-points');
  const spMax = spRes?.max ?? 5;

  const slotRows = slots.map(s => {
    const rem = dgSlotRemaining(character, situation, s.level);
    return `<div class="dg-pool-row">
      <span class="dg-pool-name">Level ${s.level}</span>
      ${dgPips(rem, s.max)}
      <span class="dg-pool-count">${rem}/${s.max}</span>
    </div>`;
  }).join('');

  const resRows = resources.map(r => {
    const rem = dgResourceRemaining(character, situation, r.id);
    return `<div class="dg-pool-row">
      <span class="dg-pool-name">${dgEsc(r.name)}</span>
      ${dgPips(rem, r.max)}
      <span class="dg-pool-count">${rem}/${r.max}</span>
    </div>`;
  }).join('');

  const createItems = kit.filter(k => k.grantsSlot);
  const convertItems = kit.filter(k => k.spendsSlot);
  const metamagic = kit.filter(k => k.kind === 'metamagic');
  const shortRestItems = [
    ...resources.filter(r => r.recharge === 'short').map(r => r.name),
    ...kit.filter(k => k.id === 'feature.sorcerous-restoration').map(() => 'Sorcerous Restoration (up to 2 SP, 1/Long Rest)')
  ];

  const exchangeHtml = (createItems.length || convertItems.length) ? `
    <div class="dg-exchange">
      <div class="dg-node dg-node-accent">
        <div class="dg-node-head"><strong>SP → Slot</strong><span class="dg-badge dg-badge-accent">Bonus Action</span></div>
        <ul class="dg-compact-list">
          ${createItems.map(i => `<li>${i.costs?.[0]?.amount ?? '?'} SP → <strong>L${i.grantsSlot} slot</strong></li>`).join('')}
        </ul>
      </div>
      ${dgArrowBi()}
      <div class="dg-node">
        <div class="dg-node-head"><strong>Slot → SP</strong><span class="dg-badge">Free · Max ${spMax} SP</span></div>
        <ul class="dg-compact-list">
          ${convertItems.map(i => `<li>L${i.spendsSlot} slot → <strong>+${i.gains?.amount ?? i.spendsSlot} SP</strong></li>`).join('')}
        </ul>
      </div>
    </div>` : '';

  const mmHtml = metamagic.length ? `
    <div class="dg-node">
      <div class="dg-node-head"><strong>Metamagic</strong><span class="dg-badge">Free on cast</span></div>
      <div class="dg-chip-row">
        ${metamagic.map(m => {
          const parts = formatKitSummaryParts(m.summary);
          const cost = dgCostLabel(m);
          return `<span class="dg-chip dg-chip-free">${dgEsc(m.name)}${cost ? ` <small>${dgEsc(cost)}</small>` : ''} · ${dgEsc(dgClip(parts.job || parts.mechanics, 68))}</span>`;
        }).join('')}
      </div>
    </div>` : '';

  return `<div class="dg-shell" data-diagram="resources">
    <div class="dg-title-row">
      <h3>Resource Pools &amp; Conversion Loop</h3>
      <span class="dg-tag">${situation ? 'Live drill state' : 'Full rest capacity'}</span>
    </div>
    <div class="dg-lanes dg-lanes-2">
      ${slots.length ? `<div class="dg-node"><strong>Spell Slots</strong><div class="dg-pool-list">${slotRows}</div></div>` : ''}
      ${resources.length ? `<div class="dg-node"><strong>Class &amp; Lineage Pools</strong><div class="dg-pool-list">${resRows}</div></div>` : ''}
    </div>
    ${exchangeHtml}
    ${mmHtml}
    <div class="dg-lanes dg-lanes-2">
      <div class="dg-node"><strong>Short Rest</strong><p class="dg-small">${shortRestItems.length ? dgEsc(shortRestItems.join(' · ')) : 'Hit Dice healing only'}</p></div>
      <div class="dg-node dg-node-good"><strong>Long Rest</strong><p class="dg-small">Refills all Spell Slots and all daily resources.</p></div>
    </div>
  </div>`;
}

function dgCompanionDiagram(character) {
  const comp = character.companions?.[0];
  if (!comp) {
    return `<div class="dg-shell" data-diagram="companion">
      <div class="dg-title-row"><h3>Companion System</h3><span class="dg-tag">None on sheet</span></div>
      <div class="dg-node"><p class="dg-small">This character currently has no active companion or familiar.</p></div>
    </div>`;
  }

  const statPills = (comp.stats || []).map(st => {
    const clean = st.replace(/\s*\([^)]*\)\s*$/g, '').trim();
    return `<span class="dg-chip">${dgEsc(dgClip(clean, 36))}</span>`;
  });

  const signalNote = (comp.notes || []).find(n => /^signals:/i.test(n));
  const signals = signalNote
    ? signalNote.replace(/^signals:\s*/i, '').replace(/\.$/, '').split(';').map(pair => {
        const [cue, meaning] = pair.split('=').map(s => s.trim());
        return cue && meaning ? { cue, meaning } : null;
      }).filter(Boolean)
    : [];

  const canDeliverTouch = (character.kit || []).some(k => k.companion === comp.id && k.casting === 'reaction');

  return `<div class="dg-shell" data-diagram="companion">
    <div class="dg-title-row">
      <h3>${dgEsc(comp.name)} · Two-Turn Companion Loop</h3>
      <span class="dg-tag">Separate Initiative · Separate Reaction</span>
    </div>
    <div class="dg-lanes dg-lanes-2">
      <div class="dg-node">
        <div class="dg-node-head"><strong>${dgEsc(character.name)}'s Turn</strong><span class="dg-badge">Master</span></div>
        <p class="dg-small">Telepathic command (free) · Bonus action to see/hear through ${dgEsc(comp.name)} (blinds/deafens you).</p>
      </div>
      <div class="dg-node dg-node-accent">
        <div class="dg-node-head"><strong>${dgEsc(comp.name)}'s Turn</strong><span class="dg-badge dg-badge-accent">Own Init</span></div>
        <div class="dg-chip-row">${statPills.slice(0, 4).join('')}</div>
      </div>
    </div>
    <div class="dg-lanes dg-lanes-2">
      <div class="dg-node dg-node-good">
        <strong>Allowed Actions</strong>
        <p class="dg-small">Dodge · Dash · Disengage · Hide · Help${canDeliverTouch ? ` · Reaction: deliver Touch spell (≤100 ft)` : ''}</p>
      </div>
      <div class="dg-node dg-node-bad">
        <strong>Hard Limits</strong>
        <p class="dg-small">Cannot attack. Not expendable — real companion, fragile HP.</p>
      </div>
    </div>
    ${signals.length ? `<div class="dg-node">
      <div class="dg-node-head"><strong>Signal Code</strong><span class="dg-badge">Silent comms</span></div>
      <div class="dg-signal-grid">
        ${signals.map(s => `<div class="dg-signal-tile"><strong>${dgEsc(s.cue)}</strong><span>${dgEsc(s.meaning)}</span></div>`).join('')}
      </div>
    </div>` : ''}
    <div class="dg-node dg-node-warn">
      <strong>Safety Gate:</strong> ${dgEsc(dgClip(comp.summary, 140))}
    </div>
  </div>`;
}

function dgExplorationSocialDiagram(character, topicId) {
  const skills = character.skills || [];
  const lead = skills.filter(s => s.bonus >= 3);
  const assist = skills.filter(s => s.bonus >= 1 && s.bonus < 3);
  const handoff = skills.filter(s => s.bonus <= 0);

  const kit = character.kit || [];
  const zeroSlotTools = kit.filter(k => k.kind === 'cantrip' || k.ritual || k.freeUse);
  const subtle = kit.find(k => k.id === 'metamagic.subtle');

  const formatSkillChips = list => list.length
    ? list.map(s => `<span class="dg-chip">${dgEsc(s.name)} <strong>${dgSigned(s.bonus)}</strong></span>`).join('')
    : '<span class="dg-muted">None</span>';

  const toolChips = zeroSlotTools.slice(0, 10).map(k => {
    const tag = k.ritual ? 'Ritual' : (k.freeUse ? 'Free use' : 'Cantrip');
    return `<span class="dg-chip dg-chip-free">${dgEsc(k.name)} <small>${tag}</small></span>`;
  }).join('');

  const extraCard = topicId === 'social'
    ? `<div class="dg-node dg-node-accent">
        <div class="dg-node-head"><strong>Social Guardrails</strong>${subtle ? '<span class="dg-badge dg-badge-accent">Subtle Spell (1 SP)</span>' : ''}</div>
        <p class="dg-small">Lead with Persuasion/Insight; hide V/S components with Subtle Spell when casting nearby; leave spotlight room for allies.</p>
      </div>`
    : `<div class="dg-node">
        <div class="dg-node-head"><strong>Zero-Slot Utility Kit</strong><span class="dg-badge">0 spell slots</span></div>
        <div class="dg-chip-row">${toolChips || '<span class="dg-muted">Standard exploration actions</span>'}</div>
      </div>`;

  return `<div class="dg-shell" data-diagram="${dgEsc(topicId)}">
    <div class="dg-title-row">
      <h3>${topicId === 'social' ? 'Social Leverage &amp; Subtlety' : 'Skill Spectrum &amp; Zero-Slot Kit'}</h3>
      <span class="dg-tag">Lead strong checks · Hand off weak ones</span>
    </div>
    <div class="dg-lanes dg-lanes-3">
      <div class="dg-node dg-node-good">
        <div class="dg-node-head"><strong>Lead (≥ +3)</strong><span class="dg-badge dg-badge-good">Step up</span></div>
        <div class="dg-chip-row">${formatSkillChips(lead)}</div>
      </div>
      <div class="dg-node">
        <div class="dg-node-head"><strong>Assist (+1 to +2)</strong><span class="dg-badge">Help / Backup</span></div>
        <div class="dg-chip-row">${formatSkillChips(assist)}</div>
      </div>
      <div class="dg-node dg-node-warn">
        <div class="dg-node-head"><strong>Hand Off (≤ 0)</strong><span class="dg-badge dg-badge-warn">Ask party</span></div>
        <div class="dg-chip-row">${formatSkillChips(handoff)}</div>
      </div>
    </div>
    ${extraCard}
  </div>`;
}

function dgInCharacterDiagram(character) {
  const p = character.personality || {};
  const listHtml = (items, empty) => {
    const arr = (items || []).slice(0, 3);
    if (!arr.length) return `<p class="dg-small">${dgEsc(empty)}</p>`;
    return `<ul class="dg-compact-list">${arr.map(x => `<li>${dgEsc(dgClip(x, 120))}</li>`).join('')}</ul>`;
  };

  return `<div class="dg-shell" data-diagram="in-character">
    <div class="dg-title-row">
      <h3>Character Compass</h3>
      <span class="dg-tag">${dgEsc(character.name)} · ${dgEsc(character.background)}</span>
    </div>
    <div class="dg-quad-grid">
      <div class="dg-node dg-node-accent"><strong>Voice &amp; Manner</strong>${listHtml(p.voice?.length ? p.voice : p.traits, 'Unhurried, grounded delivery.')}</div>
      <div class="dg-node dg-node-good"><strong>Ideals</strong>${listHtml(p.ideals, 'Protect allies and honor craft.')}</div>
      <div class="dg-node"><strong>Bonds</strong>${listHtml(p.bonds, 'Loyal to party and companions.')}</div>
      <div class="dg-node dg-node-warn"><strong>Flaws &amp; Edges</strong>${listHtml(p.flaws, 'Overthinks or hesitates.')}</div>
    </div>
  </div>`;
}

function dgLevelUpDiagram(character) {
  const nl = character.nextLevel;
  if (!nl) {
    return `<div class="dg-shell" data-diagram="level-up">
      <div class="dg-title-row"><h3>Level-Up Planner</h3><span class="dg-tag">No pending level</span></div>
      <div class="dg-node"><p class="dg-small">No next-level build choices defined on this sheet.</p></div>
    </div>`;
  }
  const limitPills = Object.entries(nl.limits || {}).map(([k, v]) => `<span class="dg-chip">${dgEsc(k)}: max ${v}</span>`);
  const balancePills = (nl.balances || []).map(b => `<span class="dg-chip dg-chip-warn">${dgEsc(b.add)} − ${dgEsc(b.remove)} ≤ ${b.net}</span>`);

  return `<div class="dg-shell" data-diagram="level-up">
    <div class="dg-title-row">
      <h3>Level ${character.level} → Level ${nl.level} Gate</h3>
      <span class="dg-tag">${nl.choices.length} legal candidates</span>
    </div>
    <div class="dg-lanes dg-lanes-3">
      <div class="dg-node dg-node-good">
        <strong>Automatic Gains</strong>
        <ul class="dg-compact-list">${(nl.gains || []).slice(0, 4).map(g => `<li>${dgEsc(dgClip(g, 90))}</li>`).join('')}</ul>
      </div>
      <div class="dg-node dg-node-accent">
        <strong>Legal Pick Limits</strong>
        <div class="dg-chip-row">${[...limitPills, ...balancePills].join('')}</div>
      </div>
      <div class="dg-node">
        <strong>Goals &amp; Party Gaps</strong>
        <ul class="dg-compact-list">${[...(character.goals || []).slice(0, 2), ...(character.partyGaps || []).slice(0, 2)].map(g => `<li>${dgEsc(dgClip(g, 85))}</li>`).join('')}</ul>
      </div>
    </div>
  </div>`;
}

export function renderSystemDiagram(character, topicId, situation = null) {
  if (!character) return '';
  switch (topicId) {
    case 'action-economy': return dgActionEconomyDiagram(character);
    case 'concentration': return dgConcentrationDiagram(character, situation);
    case 'reactions': return dgReactionsDiagram(character);
    case 'resources': return dgResourcesDiagram(character, situation);
    case 'companion': return dgCompanionDiagram(character);
    case 'exploration':
    case 'social': return dgExplorationSocialDiagram(character, topicId);
    case 'in-character': return dgInCharacterDiagram(character);
    case 'level-up': return dgLevelUpDiagram(character);
    default: return dgActionEconomyDiagram(character);
  }
}

export function renderSituationBoard(character, situation) {
  if (!character || !situation) return '';
  const maxHp = character.combat?.hp || 1;
  const hp = Math.max(0, Math.min(maxHp, Number(situation.hp) || 0));
  const ac = character.combat?.ac ?? 10;

  const slotItems = (character.spellcasting?.slots || []).map(s => {
    const rem = dgSlotRemaining(character, situation, s.level);
    return `<div class="sit-slot-row"><span class="sit-slot-lbl">L${s.level}</span>${dgPips(rem, s.max)}</div>`;
  }).join('');

  const resList = character.resources || [];
  const primaryRes = resList.slice(0, 2);
  const secondaryRes = resList.slice(2);
  const resHtml = primaryRes.map(r => {
    const rem = dgResourceRemaining(character, situation, r.id);
    const shortName = r.id === 'sorcery-points' ? 'SP' : r.name.replace(/\s+uses$/i, '');
    return `<div class="sit-slot-row"><span class="sit-slot-lbl">${dgEsc(shortName)}</span>${dgPips(rem, r.max)}</div>`;
  }).join('') + (secondaryRes.length
    ? `<div class="sit-extra-res">${secondaryRes.map(r => {
        const rem = dgResourceRemaining(character, situation, r.id);
        return `<span class="sit-mini-pill">${dgEsc(r.name.replace(/^Free\s+/i, ''))}: ${rem}/${r.max}</span>`;
      }).join('')}</div>`
    : '');

  const conc = situation.concentratingOn;

  return `<div class="sit-board" aria-label="Current situation">
    <div class="sit-cell">
      <div class="sit-cell-head"><strong>HP ${hp}/${maxHp}</strong><span class="sit-ac">AC ${ac}</span></div>
      <progress class="hp-meter" value="${hp}" max="${maxHp}" aria-label="Hit points ${hp} of ${maxHp}"></progress>
    </div>
    ${slotItems ? `<div class="sit-cell"><div class="sit-cell-head"><strong>Spell Slots</strong></div>${slotItems}</div>` : ''}
    ${resList.length ? `<div class="sit-cell"><div class="sit-cell-head"><strong>Resources</strong></div>${resHtml}</div>` : ''}
    <div class="sit-cell ${conc ? 'sit-conc-active' : ''}">
      <div class="sit-cell-head"><strong>Concentration</strong></div>
      <div class="sit-conc-val">${conc ? dgEsc(conc) : 'Open / Free'}</div>
    </div>
  </div>
  ${situation.summary ? `<p class="sit-note">${dgEsc(situation.summary)}</p>` : ''}`;
}

export function renderMoveFlow(character, topicId, abilityIds, castAsRitual = false) {
  if (!character || !Array.isArray(abilityIds) || !abilityIds.length) return '';
  const isLevelUp = topicId === 'level-up' && character.nextLevel;
  const lookup = new Map((isLevelUp ? character.nextLevel.choices : character.kit || []).map(item => [item.id, item]));
  const order = { bonus: 0, action: 1, reaction: 2, free: 3, minute: 4, hour: 5, special: 6 };

  const items = abilityIds
    .map(id => lookup.get(id))
    .filter(Boolean)
    .sort((a, b) => (order[a.casting] ?? 9) - (order[b.casting] ?? 9));

  if (!items.length) return '';

  const chips = items.map(item => {
    if (isLevelUp) {
      return `<span class="dg-chip dg-chip-levelup"><small>${dgEsc(item.kind)}</small> ${dgEsc(item.name)}</span>`;
    }
    const casting = castAsRitual && item.ritual ? 'ritual' : item.casting;
    const slotClass = ['bonus', 'action', 'reaction', 'free'].includes(casting) ? `dg-chip-${casting}` : 'dg-chip-free';
    const slotLabel = casting === 'ritual' ? 'Ritual +10m' : (casting === 'bonus' ? 'Bonus' : casting.charAt(0).toUpperCase() + casting.slice(1));
    const meta = castAsRitual && item.ritual ? '0 slot' : dgCostLabel(item);
    return `<span class="dg-chip ${slotClass}"><small>${dgEsc(slotLabel)}</small> <strong>${dgEsc(item.name)}</strong>${meta ? ` <small>${dgEsc(meta)}</small>` : ''}</span>`;
  });

  return `<div class="move-flow" aria-label="Move breakdown">${chips.join('<span class="move-plus" aria-hidden="true">+</span>')}</div>`;
}

export function renderSystemTabs(character, topics, activeTabId, situation = null) {
  if (!character || !topics?.length) return '';
  const currentId = topics.some(t => t.id === activeTabId) ? activeTabId : topics[0].id;

  const tabsHtml = topics.map(t => {
    const selected = t.id === currentId;
    return `<button type="button" role="tab" class="tab-btn" id="sys-tab-${dgEsc(t.id)}" data-tab-id="${dgEsc(t.id)}" aria-selected="${selected}" tabindex="${selected ? '0' : '-1'}">${dgEsc(t.name)}</button>`;
  }).join('');

  const panelsHtml = topics.map(t => {
    const selected = t.id === currentId;
    const hiddenAttr = selected ? '' : ' hidden="until-found"';
    const tabIndex = selected ? ' tabindex="0"' : '';
    return `<div role="tabpanel" class="tab-panel" id="sys-panel-${dgEsc(t.id)}" aria-labelledby="sys-tab-${dgEsc(t.id)}"${tabIndex}${hiddenAttr}>
      <div class="tab-panel-inner">
        <p class="tab-desc">${dgEsc(t.description)}</p>
        ${renderSystemDiagram(character, t.id, situation)}
      </div>
    </div>`;
  }).join('');

  return `<div class="tabs-shell" data-tabs-root="systems">
    <div role="tablist" class="tablist" aria-label="System diagrams">${tabsHtml}</div>
    <div class="tab-panels">${panelsHtml}</div>
  </div>`;
}
