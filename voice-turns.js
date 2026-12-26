(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ScoldVoiceTurns = api;
})(globalThis, function () {
'use strict';
// Local, instant decisions about spoken turns. None of these call a model.
const key = text => String(text || '').toLowerCase().replace(/[’]/g, "'").replace(/[\s.,!?۔।]+/g, ' ').trim();
const filler = /^(?:(?:um+|uh+|er+|hmm+|mm+|mhm|ah+|oh|okay|ok|right|yeah|thanks|thank you|cool|nice|great|good|alright|well|so|you know|اچھا|شکریہ|अच्छा|धन्यवाद)\s?)+$/;
const dangling = /(?:^|\s)(?:and|or|but|then|to|the|a|an|of|for|with|in|on|at|from|by|about|into|that|which|my|your|his|her|their|is|are|because|so|if|when|called|named|titled|saying|اور|کو|میں|کا|और|को|में|का)$/;
const cutOff = /(?:^|\s)(?:um+|uh+|er+|hmm+)$/;
function isFiller(text) { return filler.test(key(text)); }
// How long to wait after a final transcript before treating the request as finished.
function turnDelay(text) {
  const raw = String(text || '').trim(), value = key(raw), count = value ? value.split(' ').length : 0;
  if (dangling.test(value) || cutOff.test(value) || /[,;:—-]$/.test(raw)) return 1900;
  if (/[.!?۔।]$/.test(raw) && count >= 3) return 350;
  if (count <= 2) return 950;
  return count >= 6 ? 600 : 750;
}
// Time already spent silent while online speech was transcribed counts toward the wait.
function remainingDelay(text, quietMs = 0) {
  return Math.max(120, turnDelay(text) - (Number.isFinite(quietMs) ? Math.max(0, quietMs) : 0));
}
// Returns what follows "Hey Scold", an empty string for the name alone, or null
// when the speech was not addressed to Scold. Recognizers often mishear the name.
function wakeCommand(text) {
  const match = String(text || '').trim().match(/^(?:(?:hey|hi|hello|ok|okay)[\s,]+(?:fluffy scold|scold|scolds|scald|skold|scolled|fluffy))(?=$|[\s,.!?:])[\s,.!?:]*/i);
  return match ? String(text).trim().slice(match[0].length).trim() : null;
}
// The best installed voice for the language a reply is written in.
function pickVoice(voices, text, fallback = 'en') {
  const value = String(text || '');
  const language = /[\u0600-\u06ff]/.test(value) ? 'ur' : /[\u0900-\u097f]/.test(value) ? 'hi' : String(fallback).slice(0, 2).toLowerCase();
  const matching = (Array.isArray(voices) ? voices : []).filter(item => item.localService && item.lang.toLowerCase().startsWith(language));
  return matching.find(item => /natural|neural|premium|enhanced/i.test(item.name || '')) || matching.find(item => item.default) || matching[0] || null;
}
function approvalAnswer(text) {
  const value = key(text);
  if (/^(?:yes|yeah|yep|sure|confirm|confirmed|approve|approved|go ahead|do it|send it|delete it|yes (?:please|confirm|go ahead|do it|send it|delete it)|جی ہاں|ہاں|haan|हाँ|हां)$/.test(value)) return 'yes';
  if (/^(?:no|nope|don't|do not|no (?:thanks|thank you|don't|stop|wait)|don't (?:send|delete|do) (?:it|that)|not yet|نہیں|nahi|नहीं)$/.test(value)) return 'no';
  return null;
}
// Notices a person talking over Scold's own voice. The first moments of playback
// measure how loudly the speakers reach the microphone, then a clear, sustained
// rise above both that level and the room noise counts as an interruption.
function createBargeInDetector({ minimum = 0.02, calibrationMs = 450, sustainMs = 200 } = {}) {
  let floor = 0.004, echo = 0, startedAt = null, loudSince = null, fired = false;
  return {
    feed(level, speaking, now) {
      const value = Number.isFinite(level) ? Math.max(0, level) : 0;
      if (!speaking) {
        floor = floor * 0.95 + Math.min(value, 0.05) * 0.05;
        startedAt = loudSince = null; echo = 0; fired = false;
        return false;
      }
      if (startedAt === null) startedAt = now;
      if (now - startedAt < calibrationMs) { echo = Math.max(echo * 0.97, value); return false; }
      if (value > Math.max(minimum, floor * 3, echo * 1.8)) loudSince ??= now;
      else { loudSince = null; echo = echo * 0.98 + value * 0.02; }
      if (fired || loudSince === null || now - loudSince < sustainMs) return false;
      return fired = true;
    }
  };
}
// The microphone often mishears Scold's own voice, so compare how similar the
// letters are to any part of the spoken text instead of requiring the same words.
function soundsLike(heard, spoken) {
  const wanted = key(heard), words = key(spoken).split(' ').filter(Boolean), count = wanted.split(' ').length;
  if (wanted.length < 8 || !words.length) return false;
  const pairs = value => { const map = new Map(); for (let i = 0; i < value.length - 1; i++) { const pair = value.slice(i, i + 2); map.set(pair, (map.get(pair) || 0) + 1); } return map; };
  const target = pairs(wanted.replace(/ /g, ''));
  for (let size = Math.max(1, count - 1); size <= count + 1; size++) {
    for (let start = 0; start === 0 || start + size <= words.length; start++) {
      const part = words.slice(start, start + size).join(''), other = pairs(part);
      let shared = 0;
      for (const [pair, total] of target) shared += Math.min(total, other.get(pair) || 0);
      if (2 * shared / Math.max(1, wanted.replace(/ /g, '').length + part.length - 2) >= 0.6) return true;
    }
  }
  return false;
}
// Finds speech above the room's own noise. The quietest moment of the last three
// seconds is the room, so a fan does not count as talking and a quiet voice does.
function createSpeechDetector() {
  const recent = [];
  return level => {
    const value = Number.isFinite(level) ? Math.max(0, level) : 0;
    recent.push(value); if (recent.length > 30) recent.shift();
    const floor = recent.length < 10 ? 0.004 : Math.min(...recent);
    return value > Math.min(0.05, Math.max(0.008, floor * 2.5));
  };
}
return { createSpeechDetector, soundsLike, isFiller, turnDelay, remainingDelay, wakeCommand, pickVoice, approvalAnswer, createBargeInDetector };
});
