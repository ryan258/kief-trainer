export function parseVoiceTranscript(text) {
  const trimmed = String(text ?? '').trim();
  if (!trimmed) return { kind: 'empty', text: '' };
  const normalized = trimmed.toLowerCase().replace(/[.!?,;:]+$/g, '').trim();
  const match = normalized.match(/^(?:(?:option|choice|pick|answer|letter)\s+)?([abcd])$/);
  if (match) return { kind: 'choice', letter: match[1].toUpperCase(), text: trimmed };
  return { kind: 'custom', text: trimmed };
}

export function speechSynthesisSupported() {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof window.SpeechSynthesisUtterance === 'function';
}

export function speechRecognitionSupported() {
  return typeof window !== 'undefined' && Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
}

export function stopSpeaking() {
  if (!speechSynthesisSupported()) return;
  try { window.speechSynthesis.cancel(); } catch {}
}

export function speakDrillText(text, onStateChange) {
  if (!speechSynthesisSupported()) return false;
  stopSpeaking();
  const utterance = new window.SpeechSynthesisUtterance(text);
  utterance.rate = 0.98;
  utterance.onstart = () => onStateChange?.(true);
  utterance.onend = () => onStateChange?.(false);
  utterance.onerror = () => onStateChange?.(false);
  window.speechSynthesis.speak(utterance);
  return true;
}

export function startVoiceCapture({ onInterim, onResult, onError, onStateChange }) {
  const Recognition = typeof window !== 'undefined' ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;
  if (!Recognition) {
    onError?.('Voice input is not supported in this browser.');
    return null;
  }
  const recognition = new Recognition();
  recognition.lang = 'en-US';
  recognition.interimResults = true;
  recognition.maxAlternatives = 1;
  recognition.continuous = false;

  let finished = false;
  recognition.onstart = () => onStateChange?.(true);
  recognition.onresult = event => {
    let interim = '';
    let finalText = '';
    for (let i = event.resultIndex; i < event.results.length; i += 1) {
      const segment = event.results[i][0]?.transcript || '';
      if (event.results[i].isFinal) finalText += segment;
      else interim += segment;
    }
    if (interim) onInterim?.(interim.trim());
    if (finalText.trim()) {
      finished = true;
      onResult?.(parseVoiceTranscript(finalText));
    }
  };
  recognition.onerror = event => {
    onStateChange?.(false);
    if (event.error === 'no-speech') onError?.('No speech heard. Try again closer to the mic.');
    else if (event.error === 'not-allowed') onError?.('Microphone permission was denied.');
    else if (event.error !== 'aborted') onError?.(`Voice input error: ${event.error || 'unavailable'}.`);
  };
  recognition.onend = () => {
    onStateChange?.(false);
    if (!finished) onInterim?.('');
  };

  recognition.start();
  return {
    stop() {
      try { recognition.stop(); } catch {}
    }
  };
}
