/* ============================================================================
   FLUX VOICE  ·  flux-voice.js
   The one voice every Flux read-aloud uses: Lingo, Flashcards, Spell, the
   Tutor's audio overview and oral practice, and the read-aloud connector.

   Browsers ship many voices and pick a poor one by default (often a flat,
   robotic system voice). This ranks what the device has and takes the most
   human one for the language: the natural / neural / premium / enhanced
   voices first, then voices known to sound warm, and never the novelty or
   formant voices (Fred, Albert, Zarvox, the Eloquence set). It speaks a
   little slower than normal, which reads as calmer and gentler.

   Nothing is sent anywhere: these are the browser's own voices.
   ========================================================================== */
(function () {
  'use strict';
  if (window.FluxVoice) return;

  var supported = typeof window.speechSynthesis !== 'undefined' && typeof window.SpeechSynthesisUtterance === 'function';

  /* Short codes the apps pass, and the region each prefers. */
  var REGION = { en: 'en-US', es: 'es-ES', fr: 'fr-FR', de: 'de-DE', it: 'it-IT', pt: 'pt-BR', nl: 'nl-NL', ja: 'ja-JP', zh: 'zh-CN', ko: 'ko-KR' };

  /* Markers of the high-quality voices: Edge's "Natural" online voices,
     Apple's Premium / Enhanced / Siri voices, Android's neural set. */
  var HUMAN = /natural|neural|premium|enhanced|siri|wavenet|journey|studio/i;
  /* Voices that sound warm and unhurried, by name. */
  var WARM = /\b(ava|samantha|allison|susan|zoe|serena|karen|moira|tessa|fiona|aria|jenny|michelle|emma|sonia|libby|natasha|clara|m[oó]nica|paulina|marisol|elvira|dalia|helena|luc[ií]a|am[eé]lie|audrey|aur[eé]lie|marie|denise|vivienne|c[eé]line|anna|katja|alice|elsa|luciana|francisca)\b/i;
  /* Novelty, formant and Eloquence voices: always the last resort. */
  var ROBOTIC = /\b(fred|albert|zarvox|trinoids|whisper|wobble|bad news|good news|bells|boing|bubbles|cellos|jester|organ|superstar|ralph|kathy|junior|bahh|hysterical|deranged|eddy|flo|grandma|grandpa|reed|rocko|sandy|shelley|espeak|compact)\b/i;

  var voices = [];
  var chosen = Object.create(null);  // keyed by language: no inherited keys to trip on
  function refresh() {
    try { voices = window.speechSynthesis.getVoices() || []; } catch (e) { voices = []; }
    chosen = Object.create(null);
  }
  if (supported) {
    refresh();
    try { window.speechSynthesis.addEventListener('voiceschanged', refresh); } catch (e) { window.speechSynthesis.onvoiceschanged = refresh; }
  }

  function norm(lang) {
    var l = String(lang || 'en').replace('_', '-');
    return l.indexOf('-') === -1 ? (REGION[l.toLowerCase()] || l) : l;
  }

  function score(v, want) {
    var lang = String(v.lang || '').replace('_', '-').toLowerCase();
    var w = want.toLowerCase();
    if (lang.slice(0, 2) !== w.slice(0, 2)) return -Infinity;
    var s = 0;
    if (lang === w) s += 3;
    if (HUMAN.test(v.name)) s += 6;
    if (WARM.test(v.name)) s += 3;
    if (ROBOTIC.test(v.name)) s -= 20;
    if (/female|woman/i.test(v.name)) s += 1;
    if (/google/i.test(v.name)) s += 1;   // Chrome's own voices are smoother than most system ones
    if (v.localService) s += 0.5;           // keeps working offline
    return s;
  }

  /** The best voice on this device for a language ('es', 'fr-FR', …), or null. */
  function pick(lang) {
    var want = norm(lang);
    if (chosen[want] !== undefined) return chosen[want];
    if (!voices.length) refresh();
    var best = null, top = -Infinity;
    voices.forEach(function (v) { var s = score(v, want); if (s > top) { top = s; best = v; } });
    if (voices.length) chosen[want] = best;
    return best;
  }

  /**
   * Read text aloud in the warm voice.
   * opts: lang ('en', 'es-ES'…), rate (default 0.92), queue (true: add after
   * whatever is speaking instead of cutting it off), onend.
   */
  function speak(text, opts) {
    opts = opts || {};
    if (!supported || !text) return null;
    try {
      if (!opts.queue) window.speechSynthesis.cancel();
      var u = new window.SpeechSynthesisUtterance(String(text));
      var lang = norm(opts.lang || document.documentElement.lang || 'en');
      u.lang = lang;
      var v = pick(lang);
      if (v) { u.voice = v; u.lang = v.lang; }
      u.rate = typeof opts.rate === 'number' ? opts.rate : 0.92;
      u.pitch = 1;
      if (opts.onend) { u.onend = opts.onend; u.onerror = opts.onend; }
      window.speechSynthesis.speak(u);
      return u;
    } catch (e) { return null; }
  }

  function cancel() { try { if (supported) window.speechSynthesis.cancel(); } catch (e) { /* no speech */ } }

  window.FluxVoice = { supported: supported, speak: speak, cancel: cancel, pick: pick };
})();
