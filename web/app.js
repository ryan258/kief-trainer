import {
  SAVE_KEY,
  RECOVERY_KEY,
  emptyStore,
  appendEvent,
  computeSkillStats,
  pickWeakSpotTarget,
  loadStoreSafe,
  exportBackup,
  importBackup
} from './save.js';
import {
  parseVoiceTranscript,
  speechSynthesisSupported,
  speechRecognitionSupported,
  stopSpeaking,
  speakDrillText,
  startVoiceCapture
} from './voice.js';
import {
  renderSystemDiagram,
  renderSituationBoard,
  renderMoveFlow,
  formatKitSummaryParts,
  renderSystemTabs
} from './diagrams.js';

const $ = selector => document.querySelector(selector);
const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);

let config = null;
let store = null;
let recoveryRaw = null;
let corruptDetected = false;
let sessionKey = '';
let sessionPasscode = '';
let activeTopicId = '';
let currentDrill = null;
let currentFeedback = null;
let isRetry = false;
let customDraft = '';
let loadingState = null; // null | 'drill' | 'grade'
let lastError = null;
let voicePendingChoice = null; // 'A' | 'B' | 'C' | null
let voiceController = null;
let isListeningVoice = false;
let isSpeaking = false;
let speechPlayback = null;
let toastTimer = null;
let modelCatalog = null;
let drillMapOpen = false;

function activeCharacter() {
  return config.characters.find(c => c.id === store.activeCharacterId) || config.characters[0];
}

function characterTopics() {
  return config.topicsByCharacter[activeCharacter().id] || [];
}

function characterEvents() {
  return store.characters[activeCharacter().id]?.events || [];
}

function saveStore() {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(store));
    $('#saveStatus').textContent = 'Saved locally in this browser.';
  } catch {
    $('#saveStatus').textContent = 'Browser storage is unavailable. Export a backup to keep progress.';
  }
}

function showToast(message) {
  const el = $('#toast');
  el.textContent = message;
  el.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('visible'), 3600);
}

function announceError(message) {
  const alertEl = $('#alertLive');
  alertEl.textContent = '';
  requestAnimationFrame(() => { alertEl.textContent = message; });
}

function activeModel() {
  return store.prefs.model || config.defaultModel;
}

function activeVoice() {
  const voice = store.prefs.voice || config.defaultVoice || 'nadine';
  if (voice === 'browser') return 'browser';
  return config.speechVoices?.some(v => v.id === voice) ? voice : (config.defaultVoice || 'nadine');
}

function activeVoiceLabel() {
  const voice = activeVoice();
  if (voice === 'browser') return 'Browser';
  return config.speechVoices?.find(v => v.id === voice)?.name || voice;
}

function openDialog(title, html, { wide = false } = {}) {
  $('#modalTitle').textContent = title;
  $('#modalBody').innerHTML = html;
  const dialog = $('#modal');
  dialog.classList.toggle('modal-wide', wide);
  if (!dialog.open) dialog.showModal();
}

function closeDialog() {
  const dialog = $('#modal');
  dialog.classList.remove('modal-wide');
  if (dialog.open) dialog.close();
}

function renderTopbar() {
  const char = activeCharacter();
  const select = $('#characterSelect');
  select.innerHTML = config.characters
    .map(c => `<option value="${esc(c.id)}"${c.id === char.id ? ' selected' : ''}>${esc(c.name)} (Lv ${c.level})</option>`)
    .join('');
  $('#modelBtn').textContent = `Model: ${activeModel().split('/').at(-1)}`;
  $('#voiceSelectBtn').textContent = `Voice: ${activeVoiceLabel()}`;
  $('#textSizeBtn').setAttribute('aria-pressed', String(store.prefs.largeText));
  document.body.classList.toggle('large-text', store.prefs.largeText);
  const classSummary = char.classes.map(cl => `${cl.name} ${cl.level}${cl.subclass ? ` (${cl.subclass})` : ''}`).join(' / ');
  $('#characterMeta').textContent = `${char.species} · ${classSummary} · ${char.campaign.name}`;
  $('#pageHeading').textContent = char.name;
}

function renderTopics() {
  const topics = characterTopics();
  if (!topics.some(t => t.id === activeTopicId)) activeTopicId = topics[0]?.id || '';
  const stats = computeSkillStats(characterEvents(), config.skillTags);
  const weakTopics = new Set(stats.weakTags.map(t => t.topicId));

  const weakBtn = `<button type="button" class="topic-btn weak-spot-btn" data-action="weak-spots">Review my weak spots${stats.weakTags.length ? ` (${stats.weakTags.length})` : ''}</button>`;
  const topicBtns = topics.map(t => {
    const pressed = t.id === activeTopicId;
    const dot = weakTopics.has(t.id) ? '<span class="weak-dot" aria-label="has weak skills"></span>' : '';
    return `<button type="button" class="topic-btn" data-topic="${esc(t.id)}" aria-pressed="${pressed}">${esc(t.name)}${dot}</button>`;
  }).join('');

  $('#topicNav').innerHTML = weakBtn + topicBtns;
}

function updateMediaButtons() {
  const listenBtn = $('#listenBtn');
  const voiceBtn = $('#voiceBtn');
  listenBtn.disabled = !currentDrill || (activeVoice() === 'browser' && !speechSynthesisSupported());
  if (speechPlayback?.button !== listenBtn) {
    listenBtn.setAttribute('aria-pressed', String(isSpeaking));
    listenBtn.textContent = isSpeaking ? 'Stop audio (L)' : 'Listen (L)';
  }
  voiceBtn.disabled = !currentDrill || !speechRecognitionSupported() || Boolean(loadingState);
  voiceBtn.setAttribute('aria-pressed', String(isListeningVoice));
  voiceBtn.textContent = isListeningVoice ? 'Listening… (V)' : 'Speak (V)';
}

function qualityLabel(quality) {
  return {
    best: 'Strong choice',
    tempting: 'Tempting detour',
    poor: 'Costly miss',
    'dm-call': 'Ask your DM'
  }[quality] || 'Feedback';
}

function wireModalTabs(container) {
  const tablist = container.querySelector('[role="tablist"]');
  if (!tablist) return;
  const tabs = [...tablist.querySelectorAll('[role="tab"]')];
  const panels = [...container.querySelectorAll('[role="tabpanel"]')];

  const activate = (tab, { focus = false } = {}) => {
    const targetId = tab.dataset.tabId;
    for (const t of tabs) {
      const active = t === tab;
      t.setAttribute('aria-selected', String(active));
      t.tabIndex = active ? 0 : -1;
    }
    for (const p of panels) {
      const match = p.getAttribute('aria-labelledby') === tab.id || p.id.endsWith(`-${targetId}`);
      if (match) {
        p.hidden = false;
        p.tabIndex = 0;
      } else {
        p.hidden = 'until-found';
        p.removeAttribute('tabindex');
      }
    }
    tab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    if (focus) tab.focus();
  };

  tablist.addEventListener('click', event => {
    const tab = event.target.closest('[role="tab"]');
    if (tab) activate(tab);
  });

  tablist.addEventListener('keydown', event => {
    const idx = tabs.indexOf(document.activeElement);
    if (idx < 0) return;
    let nextIdx = -1;
    if (event.key === 'ArrowRight') nextIdx = (idx + 1) % tabs.length;
    else if (event.key === 'ArrowLeft') nextIdx = (idx - 1 + tabs.length) % tabs.length;
    else if (event.key === 'Home') nextIdx = 0;
    else if (event.key === 'End') nextIdx = tabs.length - 1;
    if (nextIdx >= 0) {
      event.preventDefault();
      activate(tabs[nextIdx], { focus: true });
    }
  });

  for (const panel of panels) {
    panel.addEventListener('beforematch', () => {
      const tab = tabs.find(t => t.id === panel.getAttribute('aria-labelledby'));
      if (tab) activate(tab);
    });
  }
}

function renderStage() {
  updateMediaButtons();
  const stage = $('#stage');
  const char = activeCharacter();
  const topics = characterTopics();
  const topic = topics.find(t => t.id === activeTopicId) || topics[0];
  const events = characterEvents();
  const stats = computeSkillStats(events, config.skillTags);

  if (loadingState) {
    const label = loadingState === 'drill' ? `Generating ${topic?.name || ''} drill for ${char.name}…` : 'Grading your answer against the sheet…';
    stage.innerHTML = `<div class="card loading-box"><p>${esc(label)}</p><progress aria-label="${esc(label)}"></progress></div>`;
    return;
  }

  const pickModelBtn = lastError && (lastError.code === 'length_limit' || lastError.code === 'upstream_error')
    ? '<button type="button" class="quiet" data-action="open-model">Pick another model</button>'
    : '';
  const errorAction = lastError
    ? (lastError.code === 'missing_key' || lastError.code === 'access_denied' || lastError.code === 'model_not_allowed'
      ? '<button type="button" class="primary" data-action="open-model">Open Model &amp; key settings</button>'
      : (lastError.kind === 'grade' && currentDrill
        ? `<button type="button" class="primary" data-action="retry-grade">Retry grading answer D</button>${pickModelBtn}<button type="button" class="quiet" data-action="dismiss-error">Dismiss</button>`
        : `<button type="button" class="primary" data-action="start-drill">Try again</button>${pickModelBtn}`))
    : '';

  const errorBanner = lastError ? `
    <div class="card error-box stack" role="alert">
      <p><strong>${esc(lastError.message)}</strong></p>
      <div class="row">${errorAction}</div>
    </div>` : '';

  const corruptBanner = corruptDetected ? `
    <div class="card error-box stack" role="alert">
      <p>Your previous browser save was unreadable. A fresh save was started, and the old data is kept in recovery.</p>
      <div class="row"><button type="button" data-action="open-data">Open Data &amp; download recovery</button></div>
    </div>` : '';

  if (!currentDrill) {
    const weakHtml = stats.weakTags.length
      ? `<p class="landing-meta">Weak spots to drill: ${stats.weakTags.slice(0, 4).map(t => `<span class="tag-pill">${esc(t.label)} (${Math.round(t.score * 100)}%)</span>`).join(' ')}</p>`
      : `<p class="landing-meta">Pick a topic above or start with <strong>${esc(topic?.name || 'Action economy')}</strong>. Completed drills: ${events.length}.</p>`;
    stage.innerHTML = `
      ${corruptBanner}
      ${errorBanner}
      <div class="card stack">
        <div class="row row-between">
          <div>
            <h2>${esc(topic?.name || 'Practice')}</h2>
            <p class="landing-desc">${esc(topic?.description || char.summary)}</p>
          </div>
          <div class="row">
            <button type="button" class="primary" data-action="start-drill">Start ${esc(topic?.name || '')} drill</button>
            ${stats.weakTags.length ? '<button type="button" class="quiet" data-action="weak-spots">Review weak spots</button>' : ''}
            <button type="button" class="quiet" data-action="open-systems">All systems</button>
          </div>
        </div>
        ${weakHtml}
      </div>
      ${topic ? renderSystemDiagram(char, topic.id) : ''}`;
    return;
  }

  const tagBadges = currentDrill.skillTags
    .map(id => `<span class="tag-pill">${esc(config.skillTags[id]?.label || id)}</span>`)
    .join('');

  const voiceBar = voicePendingChoice ? `
    <div class="voice-confirm" role="region" aria-label="Voice choice confirmation">
      <span>Heard <strong>Option ${esc(voicePendingChoice)}</strong>. Send this choice?</span>
      <div class="row">
        <button type="button" class="primary" data-action="confirm-voice-choice">Confirm ${esc(voicePendingChoice)}</button>
        <button type="button" class="quiet" data-action="cancel-voice-choice">Cancel</button>
      </div>
    </div>` : '';

  let interactionHtml = '';
  if (!currentFeedback) {
    const optionsHtml = currentDrill.options.map(opt => {
      const moveChips = renderMoveFlow(char, currentDrill.topicId, opt.abilities, opt.castAsRitual);
      return `
      <button type="button" class="choice-btn" data-choice="${esc(opt.letter)}">
        <span class="choice-letter" aria-hidden="true">${esc(opt.letter)}</span>
        <span class="choice-body">
          <strong>${esc(opt.label)}</strong>
          <span>${esc(opt.text)}</span>
          ${moveChips}
        </span>
      </button>`;
    }).join('');

    interactionHtml = `
      ${voiceBar}
      <div class="choice-list" role="group" aria-label="Drill choices">${optionsHtml}</div>
      <form id="customForm" class="custom-form">
        <label for="customAnswer"><strong>D. Your own answer</strong> (action, spell, spoken line, or level-up pick)</label>
        <textarea id="customAnswer" maxlength="1000" placeholder="Say what ${esc(char.name)} does or says…">${esc(customDraft)}</textarea>
        <div class="row">
          <button type="submit" class="primary" id="submitCustomBtn">Send answer D</button>
          ${speechRecognitionSupported() ? '<button type="button" class="quiet" data-action="voice-dictate">Speak answer</button>' : ''}
        </div>
      </form>`;
  } else {
    const fb = currentFeedback;
    const dmNotice = (fb.dmCall || fb.dmCallRulings?.length) ? `
      <div class="dm-banner">
        <strong>Ask your DM:</strong> ${esc(fb.dmCall || fb.dmCallRulings.map(r => r.text).join(' '))}
      </div>` : '';
    const moveFlowHtml = renderMoveFlow(char, currentDrill.topicId, fb.abilities, fb.castAsRitual);
    const quoteHtml = fb.quote ? `<blockquote class="quote-callout">“${esc(fb.quote)}”</blockquote>` : '';
    const legalityHtml = fb.legalityNote ? `<div class="feedback-block"><span class="feedback-label">Rules / sheet check</span><p>${esc(fb.legalityNote)}</p></div>` : '';
    const repairHtml = fb.repair ? `<div class="feedback-repair"><span class="feedback-label">Better play</span><p>${esc(fb.repair)}</p></div>` : '';
    const chosenNote = fb.answerKind === 'D' ? 'Your answer (D)' : `Option ${fb.answerKind}: ${fb.label}`;

    interactionHtml = `
      <div class="card feedback-card quality-${esc(fb.quality)} stack" role="region" aria-label="Drill feedback">
        <div class="feedback-head">
          <span class="quality-badge">${esc(qualityLabel(fb.quality))} · ${esc(chosenNote)}</span>
          ${moveFlowHtml}
        </div>
        ${quoteHtml}
        <div class="feedback-block">
          <span class="feedback-label">Why</span>
          <p>${esc(fb.feedback)}</p>
        </div>
        ${legalityHtml}
        ${dmNotice}
        ${repairHtml}
        <div class="row">
          <button type="button" class="primary" data-action="next-drill">Next drill (Enter)</button>
          <button type="button" class="quiet" data-action="retry-drill">Retry this drill (R)</button>
        </div>
      </div>`;
  }

  stage.innerHTML = `
    ${corruptBanner}
    ${errorBanner}
    <article class="card stack">
      <div class="row row-between">
        <h2>${esc(currentDrill.title)}</h2>
        <div class="tag-list">${tagBadges}</div>
      </div>
      ${renderSituationBoard(char, currentDrill.situation)}
      <details class="system-drawer" id="drillSystemMap"${drillMapOpen ? ' open' : ''}>
        <summary><span>System map: ${esc(topic?.name || currentDrill.topicId)}</span><span class="summary-hint">Live state (M)</span></summary>
        <div class="system-drawer-body">${renderSystemDiagram(char, currentDrill.topicId, currentDrill.situation)}</div>
      </details>
      <p class="scenario-prose">${esc(currentDrill.scenario)}</p>
      <div class="question-callout"><strong>${esc(currentDrill.question)}</strong></div>
      ${interactionHtml}
    </article>`;

  $('#drillSystemMap')?.addEventListener('toggle', event => {
    drillMapOpen = event.target.open;
  });
}

async function postJson(url, payload) {
  const headers = { 'content-type': 'application/json' };
  if (sessionKey) headers['x-openrouter-key'] = sessionKey;
  if (sessionPasscode) headers['x-trainer-passcode'] = sessionPasscode;
  const response = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const err = new Error(data.error || 'Request failed.');
    err.code = data.code || '';
    err.status = response.status;
    throw err;
  }
  return data;
}

async function startDrill(topicId = activeTopicId, weakTags = []) {
  if (loadingState) return;
  stopAllAudio();
  voicePendingChoice = null;
  activeTopicId = topicId;
  lastError = null;
  loadingState = 'drill';
  renderTopics();
  renderStage();

  try {
    const char = activeCharacter();
    const recentTitles = characterEvents().slice(-8).map(e => e.drillTitle);
    const result = await postJson('/api/drill', {
      characterId: char.id,
      topicId,
      weakTags,
      recentTitles,
      model: activeModel()
    });
    currentDrill = result.drill;
    currentFeedback = null;
    isRetry = false;
    customDraft = '';
    loadingState = null;
    renderStage();
  } catch (err) {
    loadingState = null;
    lastError = { message: err.message, code: err.code || '', kind: 'drill' };
    announceError(err.message);
    renderStage();
  }
}

function chooseOption(letter) {
  if (!currentDrill || currentFeedback || loadingState) return;
  const opt = currentDrill.options.find(o => o.letter === letter);
  if (!opt) return;
  stopAllAudio();
  voicePendingChoice = null;
  const hasDmCall = opt.dmCallRulings?.length > 0;
  const recordedQuality = hasDmCall ? 'dm-call' : opt.quality;

  currentFeedback = {
    answerKind: letter,
    label: opt.label,
    quality: recordedQuality,
    abilities: opt.abilities || [],
    castAsRitual: opt.castAsRitual === true,
    feedback: opt.explanation,
    repair: opt.repair,
    dmCall: opt.dmCall || (!hasDmCall ? currentDrill.dmCall : ''),
    dmCallRulings: opt.dmCallRulings || [],
    quote: '',
    legalityNote: ''
  };

  store = appendEvent(store, activeCharacter().id, {
    topicId: currentDrill.topicId,
    drillTitle: currentDrill.title,
    skillTags: currentDrill.skillTags,
    answerKind: letter,
    quality: recordedQuality,
    retry: isRetry
  });
  saveStore();
  renderTopics();
  renderStage();
}

async function submitCustomAnswer(text) {
  const answer = String(text ?? '').trim();
  if (!answer) {
    showToast('Write or speak an answer first.');
    $('#customAnswer')?.focus();
    return;
  }
  if (!currentDrill || currentFeedback || loadingState) return;
  stopAllAudio();
  voicePendingChoice = null;
  customDraft = answer;
  lastError = null;
  loadingState = 'grade';
  renderStage();

  try {
    const grade = await postJson('/api/grade', {
      characterId: activeCharacter().id,
      drill: currentDrill,
      answer,
      model: activeModel()
    });
    loadingState = null;
    currentFeedback = {
      answerKind: 'D',
      label: 'Your answer',
      quality: grade.quality,
      abilities: grade.usedAbilities || [],
      castAsRitual: false,
      feedback: grade.feedback,
      repair: grade.repair,
      dmCall: grade.dmCall,
      dmCallRulings: grade.dmCallRulings || [],
      quote: grade.quote,
      legalityNote: grade.legalityNote
    };
    const loggedTags = grade.skillTag ? [grade.skillTag] : currentDrill.skillTags;
    store = appendEvent(store, activeCharacter().id, {
      topicId: currentDrill.topicId,
      drillTitle: currentDrill.title,
      skillTags: loggedTags,
      answerKind: 'D',
      quality: grade.quality,
      retry: isRetry
    });
    saveStore();
    renderTopics();
    renderStage();
  } catch (err) {
    loadingState = null;
    lastError = { message: err.message, code: err.code || '', kind: 'grade' };
    announceError(err.message);
    renderStage();
  }
}

function stopAudioPlayback() {
  if (!speechPlayback) return;
  const { button, idleLabel, controller, audio, url } = speechPlayback;
  speechPlayback = null;
  controller.abort();
  audio?.pause();
  if (url) URL.revokeObjectURL(url);
  if (button) {
    button.textContent = idleLabel;
    button.setAttribute('aria-pressed', 'false');
  }
}

function stopAllAudio() {
  stopAudioPlayback();
  stopSpeaking();
  isSpeaking = false;
  updateMediaButtons();
}

async function playAudioElement(playback) {
  playback.button.textContent = playback.stopLabel;
  playback.button.setAttribute('aria-pressed', 'true');
  try {
    await playback.audio.play();
  } catch (err) {
    if (speechPlayback !== playback) return;
    if (err.name === 'NotAllowedError') {
      playback.needsClick = true;
      playback.button.textContent = playback.playLabel;
      return;
    }
    stopAudioPlayback();
    showToast('The browser could not play the audio.');
  }
}

async function playHeyGenAudio(text, voiceId, button, labels = {}) {
  if (speechPlayback?.button === button) {
    if (!speechPlayback.needsClick) {
      stopAudioPlayback();
      return;
    }
    speechPlayback.needsClick = false;
    return playAudioElement(speechPlayback);
  }
  stopAllAudio();
  const playback = {
    button,
    idleLabel: labels.idle || button.textContent,
    stopLabel: labels.stop || 'Stop audio',
    playLabel: labels.play || 'Play audio',
    controller: new AbortController()
  };
  speechPlayback = playback;
  button.textContent = labels.cancel || 'Cancel audio';
  button.setAttribute('aria-pressed', 'true');

  try {
    const headers = { 'content-type': 'application/json' };
    if (sessionKey) headers['x-openrouter-key'] = sessionKey;
    if (sessionPasscode) headers['x-trainer-passcode'] = sessionPasscode;
    const response = await fetch('/api/speech', {
      method: 'POST',
      headers,
      signal: playback.controller.signal,
      body: JSON.stringify({ text: text.slice(0, 2400), voice: voiceId })
    });
    if (!response.ok) {
      const errData = await response.json().catch(() => ({}));
      throw new Error(errData.error || 'HeyGen voice could not load audio.');
    }
    if (!response.headers.get('content-type')?.startsWith('audio/wav')) {
      throw new Error('The voice service returned an unreadable audio stream.');
    }
    const blob = await response.blob();
    if (speechPlayback !== playback) return;
    playback.url = URL.createObjectURL(blob);
    playback.audio = new Audio(playback.url);
    playback.audio.addEventListener('ended', () => {
      if (speechPlayback === playback) stopAudioPlayback();
    }, { once: true });
    playback.audio.addEventListener('error', () => {
      if (speechPlayback !== playback) return;
      stopAudioPlayback();
      showToast('The browser could not play the audio. Try again.');
    }, { once: true });
    await playAudioElement(playback);
  } catch (err) {
    if (speechPlayback !== playback) return;
    const aborted = err?.name === 'AbortError';
    stopAudioPlayback();
    if (!aborted) {
      showToast(err.message);
      announceError(err.message);
    }
  }
}

function toggleListen() {
  if (!currentDrill) return;
  if (speechPlayback?.button === $('#listenBtn') && speechPlayback.needsClick) {
    speechPlayback.needsClick = false;
    playAudioElement(speechPlayback);
    return;
  }
  if (speechPlayback || isSpeaking) {
    stopAllAudio();
    return;
  }
  const text = currentFeedback
    ? `${qualityLabel(currentFeedback.quality)}. ${currentFeedback.feedback} ${currentFeedback.repair ? `Repair: ${currentFeedback.repair}.` : ''} ${currentFeedback.dmCall ? `Ask your DM: ${currentFeedback.dmCall}` : ''}`
    : `${currentDrill.title}. ${currentDrill.scenario} ${currentDrill.question} ${currentDrill.options.map(o => `Option ${o.letter}: ${o.label}. ${o.text}`).join(' ')}`;

  const voice = activeVoice();
  if (voice === 'browser') {
    if (!speechSynthesisSupported()) return;
    speakDrillText(text, speaking => {
      isSpeaking = speaking;
      updateMediaButtons();
    });
    return;
  }
  playHeyGenAudio(text, voice, $('#listenBtn'), {
    idle: 'Listen (L)',
    cancel: 'Cancel audio (L)',
    stop: 'Stop audio (L)',
    play: 'Play audio (L)'
  });
}

function toggleVoice() {
  if (!currentDrill || loadingState) return;
  if (isListeningVoice && voiceController) {
    voiceController.stop();
    return;
  }
  stopAllAudio();
  voiceController = startVoiceCapture({
    onStateChange(listening) {
      isListeningVoice = listening;
      updateMediaButtons();
    },
    onInterim(text) {
      const box = $('#customAnswer');
      if (box && !currentFeedback && text) box.value = text;
    },
    onResult(parsed) {
      if (parsed.kind === 'choice') {
        if (parsed.letter === 'D') {
          $('#customAnswer')?.focus();
          showToast('Option D ready — type or speak your answer.');
        } else if (!currentFeedback) {
          voicePendingChoice = parsed.letter;
          renderStage();
        }
      } else if (parsed.kind === 'custom') {
        customDraft = parsed.text;
        const box = $('#customAnswer');
        if (box) {
          box.value = parsed.text;
          $('#submitCustomBtn')?.focus();
        }
        showToast('Transcript ready — review and press Send answer D.');
      }
    },
    onError(msg) {
      showToast(msg);
      announceError(msg);
    }
  });
}

async function openModelModal() {
  const keyNote = config.aiConfigured
    ? 'The local server already has an OpenRouter key configured. You can also enter a tab-only override below.'
    : 'No server key is configured. Paste a tab-only OpenRouter key below to run drills.';
  const passcodeField = config.accessMode === 'passcode'
    ? `<label for="passcodeInput">Trainer passcode</label><input class="text-input" id="passcodeInput" type="password" value="${esc(sessionPasscode)}" autocomplete="off">`
    : '';
  openDialog('Model & OpenRouter key', `
    <p>${esc(keyNote)}</p>
    <label for="modelSelect">Suggested models</label>
    <select id="modelSelect" class="select-input"><option value="${esc(activeModel())}">${esc(activeModel())} (current)</option></select>
    <label for="customModelInput">Or enter any OpenRouter model ID</label>
    <input class="text-input" id="customModelInput" type="text" value="${esc(activeModel())}" spellcheck="false">
    <label for="apiKeyInput">Tab-only OpenRouter API key (optional override)</label>
    <input class="text-input" id="apiKeyInput" type="password" value="${esc(sessionKey)}" autocomplete="off" spellcheck="false">
    ${passcodeField}
    <div class="row">
      <button type="button" class="primary" data-action="save-model">Save settings</button>
      <button type="button" class="quiet" data-action="clear-key">Clear tab key</button>
    </div>
  `);

  try {
    if (!modelCatalog) {
      const res = await fetch('/api/models');
      if (res.ok) modelCatalog = await res.json();
    }
    const selectEl = $('#modelSelect');
    if (modelCatalog && selectEl && $('#modal').open) {
      const seen = new Set();
      const opts = [];
      for (const s of modelCatalog.suggestions || []) {
        seen.add(s.id);
        opts.push(`<option value="${esc(s.id)}"${s.id === activeModel() ? ' selected' : ''}>${esc(s.id)} — ${esc(s.reason)}</option>`);
      }
      for (const m of (modelCatalog.models || []).slice(0, 60)) {
        if (seen.has(m.id)) continue;
        seen.add(m.id);
        opts.push(`<option value="${esc(m.id)}"${m.id === activeModel() ? ' selected' : ''}>${esc(m.name)} (${esc(m.id)})${m.free ? ' · free' : ''}</option>`);
      }
      if (!seen.has(activeModel())) {
        opts.unshift(`<option value="${esc(activeModel())}" selected>${esc(activeModel())} (current)</option>`);
      }
      selectEl.innerHTML = opts.join('');
      selectEl.addEventListener('change', () => {
        if ($('#customModelInput')) $('#customModelInput').value = selectEl.value;
      });
    }
  } catch { /* fallback to manual input */ }
}

function openVoiceModal() {
  const selected = activeVoice();
  const hasVoiceKey = Boolean(sessionKey || config.voiceConfigured || config.aiConfigured);
  const voiceHint = hasVoiceKey
    ? 'Listen uses OpenRouter HeyGen Voice Turbo (free tier) or Browser speech as an offline fallback.'
    : 'HeyGen voices need an OpenRouter API key (set in Model settings or .env). Browser speech works offline without a key.';
  const heygenOpts = (config.speechVoices || []).map(v =>
    `<option value="${esc(v.id)}"${v.id === selected ? ' selected' : ''}>${esc(v.name)}</option>`
  ).join('');
  const browserOpt = speechSynthesisSupported()
    ? `<optgroup label="Local fallback"><option value="browser"${selected === 'browser' ? ' selected' : ''}>Browser speech (offline)</option></optgroup>`
    : '';
  openDialog('Listen voice', `
    <p>${esc(voiceHint)}</p>
    <label for="speechVoiceSelect">Speaking voice</label>
    <select id="speechVoiceSelect" class="select-input">
      <optgroup label="HeyGen (heygen/heygen-voice-1-turbo:free)">${heygenOpts}</optgroup>
      ${browserOpt}
    </select>
    <div class="row">
      <button type="button" class="quiet" id="previewVoiceBtn" data-action="preview-voice">Preview voice</button>
      <button type="button" class="primary" data-action="save-voice">Use this voice</button>
    </div>
  `);
}

function openSystemsModal(initialTopicId = activeTopicId) {
  const char = activeCharacter();
  const topics = characterTopics();
  const sit = currentDrill?.characterId === char.id ? currentDrill.situation : null;
  openDialog(`${char.name} — System diagrams`, renderSystemTabs(char, topics, initialTopicId, sit), { wide: true });
  wireModalTabs($('#modalBody'));
}

function renderKitCardHtml(item) {
  const parts = formatKitSummaryParts(item.summary);
  const badges = [];
  if (item.level > 0) badges.push(`L${item.level}`);
  if (item.casting) badges.push(item.casting);
  if (item.concentration) badges.push('Conc');
  if (item.ritual) badges.push('Ritual');
  if (Array.isArray(item.costs)) {
    for (const c of item.costs) badges.push(`${c.amount} ${c.resource === 'sorcery-points' ? 'SP' : c.resource}`);
  }
  const badgeHtml = badges.map(b => `<span class="tag-pill">${esc(b)}</span>`).join('');
  return `<div class="kit-card">
    <div class="kit-card-head"><strong>${esc(item.name)}</strong><div class="tag-list">${badgeHtml}</div></div>
    ${parts.job ? `<p class="kit-job">${esc(parts.job)}</p>` : ''}
    ${parts.caution ? `<p class="kit-caution"><strong>Watch out:</strong> ${esc(parts.caution)}</p>` : ''}
    ${parts.mechanics ? `<p class="kit-mech">${esc(parts.mechanics)}</p>` : ''}
  </div>`;
}

function openSheetModal() {
  const char = activeCharacter();
  const abilities = Object.entries(char.abilities).map(([k, v]) =>
    `<div class="stat-cell"><strong>${v}</strong><span>${k.toUpperCase()} (save ${char.saves[k] >= 0 ? `+${char.saves[k]}` : char.saves[k]})</span></div>`
  ).join('');
  const slots = (char.spellcasting?.slots || []).map(s => `L${s.level}: ${s.max}`).join(' · ') || 'None';
  const goalsHtml = char.goals.map(g => `<li>${esc(g)}</li>`).join('');
  const gapsHtml = char.partyGaps.map(g => `<li>${esc(g)}</li>`).join('');
  const companionsHtml = char.companions.map(comp => `<li><strong>${esc(comp.name)}:</strong> ${esc(comp.summary)}</li>`).join('') || '<li>None</li>';

  const kitGroups = [
    { title: 'Bonus Actions', open: true, items: char.kit.filter(k => k.casting === 'bonus') },
    { title: 'Reactions', open: true, items: char.kit.filter(k => k.casting === 'reaction') },
    { title: 'Concentration Spells', open: false, items: char.kit.filter(k => k.concentration && k.casting !== 'bonus' && k.casting !== 'reaction') },
    { title: 'Other Spells & Cantrips', open: false, items: char.kit.filter(k => (k.kind === 'spell' || k.kind === 'cantrip') && !k.concentration && k.casting !== 'bonus' && k.casting !== 'reaction') },
    { title: 'Metamagic & Features', open: false, items: char.kit.filter(k => (k.kind === 'metamagic' || k.kind === 'feature') && k.casting !== 'bonus' && k.casting !== 'reaction') },
    { title: 'Standard Actions & Companion', open: false, items: char.kit.filter(k => (k.kind === 'action' || k.kind === 'companion' || k.kind === 'item') && k.casting !== 'bonus' && k.casting !== 'reaction') }
  ].filter(g => g.items.length > 0);

  const kitAccordions = kitGroups.map(g => `
    <details class="sheet-accordion"${g.open ? ' open' : ''}>
      <summary><span>${esc(g.title)}</span><span class="tag-pill">${g.items.length}</span></summary>
      <div class="kit-grid">${g.items.map(renderKitCardHtml).join('')}</div>
    </details>`).join('');

  const rulingStatuses = [
    { status: 'pending', title: 'Pending (Ask your DM)', open: true },
    { status: 'guidance', title: 'Table Guidance', open: true },
    { status: 'confirmed', title: 'Confirmed Rules', open: false }
  ];
  const rulingsAccordions = rulingStatuses.map(group => {
    const items = char.rulings.filter(r => r.status === group.status);
    if (!items.length) return '';
    return `<details class="sheet-accordion"${group.open ? ' open' : ''}>
      <summary><span>${esc(group.title)}</span><span class="tag-pill">${items.length}</span></summary>
      <ul class="sheet-list">${items.map(r => `<li><strong>${esc(r.topic)}:</strong> ${esc(r.text)}</li>`).join('')}</ul>
    </details>`;
  }).join('');

  openDialog(`${char.name} — Sheet & rulings`, `
    <div class="tabs-shell" data-tabs-root="sheet">
      <div role="tablist" class="tablist" aria-label="Character sheet sections">
        <button type="button" role="tab" class="tab-btn" id="sheet-tab-overview" data-tab-id="overview" aria-selected="true" tabindex="0">Overview</button>
        <button type="button" role="tab" class="tab-btn" id="sheet-tab-kit" data-tab-id="kit" aria-selected="false" tabindex="-1">Kit (${char.kit.length})</button>
        <button type="button" role="tab" class="tab-btn" id="sheet-tab-rulings" data-tab-id="rulings" aria-selected="false" tabindex="-1">Rulings (${char.rulings.length})</button>
      </div>
      <div class="tab-panels">
        <div role="tabpanel" class="tab-panel" id="sheet-panel-overview" aria-labelledby="sheet-tab-overview" tabindex="0">
          <div class="tab-panel-inner stack">
            <p>${esc(char.summary)}</p>
            <div class="stat-grid">
              <div class="stat-cell"><strong>${char.combat.hp}</strong><span>HP (${esc(char.combat.hitDice || '')})</span></div>
              <div class="stat-cell"><strong>${char.combat.ac}</strong><span>AC</span></div>
              <div class="stat-cell"><strong>${char.combat.speed} ft</strong><span>Speed</span></div>
              ${char.spellcasting ? `<div class="stat-cell"><strong>DC ${char.spellcasting.saveDC} / +${char.spellcasting.attack}</strong><span>Spellcasting</span></div>` : ''}
            </div>
            <div class="stat-grid">${abilities}</div>
            <p><strong>Spell slots:</strong> ${esc(slots)} · <strong>Skills:</strong> ${char.skills.map(s => `${esc(s.name)} ${s.bonus >= 0 ? `+${s.bonus}` : s.bonus}`).join(', ')}</p>
            <div class="dg-lanes dg-lanes-2">
              <div class="dg-node"><h3>Goals</h3><ul class="sheet-list">${goalsHtml}</ul></div>
              <div class="dg-node"><h3>Party gaps</h3><ul class="sheet-list">${gapsHtml}</ul></div>
            </div>
            <div class="dg-node"><h3>Companions</h3><ul class="sheet-list">${companionsHtml}</ul></div>
          </div>
        </div>
        <div role="tabpanel" class="tab-panel" id="sheet-panel-kit" aria-labelledby="sheet-tab-kit" hidden="until-found">
          <div class="tab-panel-inner stack">${kitAccordions}</div>
        </div>
        <div role="tabpanel" class="tab-panel" id="sheet-panel-rulings" aria-labelledby="sheet-tab-rulings" hidden="until-found">
          <div class="tab-panel-inner stack">${rulingsAccordions}</div>
        </div>
      </div>
    </div>
  `, { wide: true });
  wireModalTabs($('#modalBody'));
}

function openDataModal() {
  const char = activeCharacter();
  const events = characterEvents();
  const stats = computeSkillStats(events, config.skillTags);
  const practiced = Object.values(stats.byTag).filter(t => t.attempts > 0 || t.dmCallCount > 0);
  const rows = practiced.length
    ? practiced.map(t => `<li><strong>${esc(t.label)}:</strong> ${t.score !== null ? `${Math.round(t.score * 100)}%` : 'DM-call only'} (${t.attempts} graded${t.dmCallCount ? `, ${t.dmCallCount} DM-call` : ''})${t.weak ? ' — weak spot' : ''}</li>`).join('')
    : '<li>No completed drills for this character yet.</li>';

  openDialog('Progress & backup', `
    <p><strong>${esc(char.name)}</strong>: ${events.length} saved drill events.</p>
    <div><h3>Skill breakdown</h3><ul class="sheet-list">${rows}</ul></div>
    <div class="row">
      <button type="button" class="primary" data-action="export-backup">Export JSON backup</button>
      <label class="file-btn">
        Import JSON backup
        <input type="file" id="importFileInput" accept="application/json,.json" class="visually-hidden">
      </label>
    </div>
    ${recoveryRaw ? `<div class="row"><button type="button" class="quiet" data-action="download-recovery">Download corrupt save recovery</button></div>` : ''}
    <div class="row">
      <button type="button" class="danger" data-action="erase-char">Erase ${esc(char.name)} progress</button>
      <button type="button" class="danger" data-action="erase-all">Erase all saved data</button>
    </div>
  `);
}

function downloadText(filename, content) {
  const blob = new Blob([content], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function wireEvents() {
  $('#characterSelect').addEventListener('change', event => {
    if (loadingState) return;
    stopAllAudio();
    if (isListeningVoice && voiceController) voiceController.stop();
    store.activeCharacterId = event.target.value;
    currentDrill = null;
    currentFeedback = null;
    lastError = null;
    voicePendingChoice = null;
    saveStore();
    renderTopbar();
    renderTopics();
    renderStage();
  });

  $('#topicNav').addEventListener('click', event => {
    const btn = event.target.closest('button');
    if (!btn || loadingState) return;
    if (btn.dataset.action === 'weak-spots') {
      const target = pickWeakSpotTarget(characterEvents(), characterTopics(), config.skillTags);
      startDrill(target.topicId, target.weakTags);
      return;
    }
    if (btn.dataset.topic) {
      stopAllAudio();
      if (isListeningVoice && voiceController) voiceController.stop();
      activeTopicId = btn.dataset.topic;
      currentDrill = null;
      currentFeedback = null;
      lastError = null;
      voicePendingChoice = null;
      renderTopics();
      renderStage();
    }
  });

  $('#stage').addEventListener('click', event => {
    const choiceBtn = event.target.closest('[data-choice]');
    if (choiceBtn) {
      chooseOption(choiceBtn.dataset.choice);
      return;
    }
    const actionBtn = event.target.closest('[data-action]');
    if (!actionBtn) return;
    const action = actionBtn.dataset.action;
    if (action === 'start-drill') startDrill(activeTopicId);
    else if (action === 'next-drill') startDrill(activeTopicId);
    else if (action === 'weak-spots') {
      const target = pickWeakSpotTarget(characterEvents(), characterTopics(), config.skillTags);
      startDrill(target.topicId, target.weakTags);
    } else if (action === 'retry-drill') {
      stopAllAudio();
      currentFeedback = null;
      isRetry = true;
      renderStage();
    } else if (action === 'retry-grade') submitCustomAnswer(customDraft);
    else if (action === 'dismiss-error') {
      lastError = null;
      renderStage();
    } else if (action === 'open-model') openModelModal();
    else if (action === 'open-systems') openSystemsModal(activeTopicId);
    else if (action === 'open-sheet') openSheetModal();
    else if (action === 'open-data') openDataModal();
    else if (action === 'voice-dictate') toggleVoice();
    else if (action === 'confirm-voice-choice' && voicePendingChoice) chooseOption(voicePendingChoice);
    else if (action === 'cancel-voice-choice') {
      voicePendingChoice = null;
      renderStage();
    }
  });

  $('#stage').addEventListener('submit', event => {
    if (event.target.id === 'customForm') {
      event.preventDefault();
      submitCustomAnswer($('#customAnswer')?.value);
    }
  });

  $('#stage').addEventListener('input', event => {
    if (event.target.id === 'customAnswer') customDraft = event.target.value;
  });

  $('#modelBtn').addEventListener('click', openModelModal);
  $('#voiceSelectBtn').addEventListener('click', openVoiceModal);
  $('#systemsBtn').addEventListener('click', () => openSystemsModal(activeTopicId));
  $('#sheetBtn').addEventListener('click', openSheetModal);
  $('#dataBtn').addEventListener('click', openDataModal);
  $('#textSizeBtn').addEventListener('click', () => {
    store.prefs.largeText = !store.prefs.largeText;
    saveStore();
    renderTopbar();
  });
  $('#listenBtn').addEventListener('click', toggleListen);
  $('#voiceBtn').addEventListener('click', toggleVoice);
  $('#closeModal').addEventListener('click', closeDialog);

  $('#modal').addEventListener('click', event => {
    const btn = event.target.closest('[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;
    if (action === 'save-model') {
      const modelVal = $('#customModelInput')?.value?.trim();
      if (modelVal) store.prefs.model = modelVal;
      const keyVal = $('#apiKeyInput')?.value?.trim() || '';
      sessionKey = keyVal;
      if ($('#passcodeInput')) sessionPasscode = $('#passcodeInput').value.trim();
      saveStore();
      renderTopbar();
      closeDialog();
      showToast('Model settings saved.');
    } else if (action === 'clear-key') {
      sessionKey = '';
      if ($('#apiKeyInput')) $('#apiKeyInput').value = '';
      showToast('Tab API key cleared.');
    } else if (action === 'preview-voice') {
      const selected = $('#speechVoiceSelect')?.value || activeVoice();
      const char = activeCharacter();
      const sample = `${char.name} takes a slow breath, checks the battlefield, and picks a steady move.`;
      if (selected === 'browser') {
        if (isSpeaking) stopAllAudio();
        else speakDrillText(sample, speaking => {
          isSpeaking = speaking;
          if ($('#previewVoiceBtn')) $('#previewVoiceBtn').textContent = speaking ? 'Stop preview' : 'Preview voice';
        });
      } else {
        playHeyGenAudio(sample, selected, $('#previewVoiceBtn'), {
          idle: 'Preview voice',
          cancel: 'Cancel audio',
          stop: 'Stop preview',
          play: 'Play preview'
        });
      }
    } else if (action === 'save-voice') {
      const selected = $('#speechVoiceSelect')?.value;
      if (selected) {
        store.prefs.voice = selected;
        saveStore();
        renderTopbar();
        updateMediaButtons();
      }
      closeDialog();
      showToast(`Listen voice set to ${activeVoiceLabel()}.`);
    } else if (action === 'export-backup') {
      downloadText(`character-trainer-backup-${new Date().toISOString().slice(0, 10)}.json`, exportBackup(store, recoveryRaw));
    } else if (action === 'download-recovery' && recoveryRaw) {
      downloadText('character-trainer-recovery.json', recoveryRaw);
    } else if (action === 'erase-char') {
      const id = activeCharacter().id;
      delete store.characters[id];
      currentDrill = null;
      currentFeedback = null;
      saveStore();
      renderTopics();
      renderStage();
      closeDialog();
      showToast(`Erased progress for ${activeCharacter().name}.`);
    } else if (action === 'erase-all') {
      store = emptyStore(config.defaultCharacterId);
      recoveryRaw = null;
      corruptDetected = false;
      try { localStorage.removeItem(RECOVERY_KEY); } catch {}
      currentDrill = null;
      currentFeedback = null;
      saveStore();
      renderTopbar();
      renderTopics();
      renderStage();
      closeDialog();
      showToast('All local trainer progress erased.');
    }
  });

  $('#modal').addEventListener('change', async event => {
    if (event.target.id === 'importFileInput') {
      const file = event.target.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const validIds = config.characters.map(c => c.id);
        const validTags = Object.keys(config.skillTags);
        store = importBackup(text, validIds, validTags);
        saveStore();
        currentDrill = null;
        currentFeedback = null;
        renderTopbar();
        renderTopics();
        renderStage();
        closeDialog();
        showToast('Backup imported.');
      } catch (err) {
        showToast(err.message);
      }
    }
  });

  // Stop any voice preview if the modal closes.
  $('#modal').addEventListener('close', () => {
    $('#modal').classList.remove('modal-wide');
    stopAllAudio();
  });

  // Safari fallback for <dialog closedby="any">
  const modal = $('#modal');
  if (!('closedBy' in HTMLDialogElement.prototype)) {
    const outside = (e, dialog) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let pressedOutside = false;
    modal.addEventListener('pointerdown', e => { pressedOutside = outside(e, modal); });
    modal.addEventListener('pointerup', e => { if (pressedOutside && outside(e, modal)) modal.close(); });
  }

  document.addEventListener('keydown', event => {
    if ($('#modal').open || event.metaKey || event.ctrlKey || event.altKey) return;
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    const key = event.key.toLowerCase();
    if (key === 'a' || key === 'b' || key === 'c') {
      if (currentDrill && !currentFeedback && !loadingState) {
        event.preventDefault();
        chooseOption(key.toUpperCase());
      }
    } else if (key === 'd') {
      if (currentDrill && !currentFeedback && !loadingState) {
        event.preventDefault();
        $('#customAnswer')?.focus();
      }
    } else if (key === 'l') {
      if (currentDrill) {
        event.preventDefault();
        toggleListen();
      }
    } else if (key === 'v') {
      if (currentDrill && !loadingState && speechRecognitionSupported()) {
        event.preventDefault();
        toggleVoice();
      }
    } else if (key === 'm') {
      const mapEl = $('#drillSystemMap');
      if (currentDrill && mapEl) {
        event.preventDefault();
        mapEl.open = !mapEl.open;
      }
    } else if (key === 'r') {
      if (currentDrill && currentFeedback && !loadingState) {
        event.preventDefault();
        stopAllAudio();
        currentFeedback = null;
        isRetry = true;
        renderStage();
      }
    } else if (event.key === 'Enter' && tag !== 'BUTTON' && tag !== 'A') {
      if (currentFeedback && !loadingState) {
        event.preventDefault();
        startDrill(activeTopicId);
      } else if (!currentDrill && !loadingState) {
        event.preventDefault();
        startDrill(activeTopicId);
      }
    }
  });
}

async function init() {
  const res = await fetch('/api/config');
  if (!res.ok) throw new Error('Could not load trainer configuration.');
  config = await res.json();
  const validCharIds = config.characters.map(c => c.id);
  const validTagIds = new Set(Object.keys(config.skillTags));
  const loaded = loadStoreSafe(localStorage, validCharIds, validTagIds, config.defaultCharacterId);
  store = loaded.store;
  recoveryRaw = loaded.recoveryRaw;
  corruptDetected = loaded.corrupt;
  activeTopicId = (config.topicsByCharacter[store.activeCharacterId] || [])[0]?.id || '';
  renderTopbar();
  renderTopics();
  renderStage();
  wireEvents();
}

init().catch(err => {
  $('#stage').innerHTML = `<div class="card error-box" role="alert"><p>${esc(err.message)}</p></div>`;
});
