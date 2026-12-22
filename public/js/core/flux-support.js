/**
 * flux-support.js: help for a student who writes that they are in danger.
 *
 * concerning(text) is checked on the device before anything is sent to an AI
 * service. It looks for a person talking about themselves (or a friend), so
 * "Explain Durkheim's theory of suicide" is schoolwork and passes through.
 * It reads English only, and it will miss things: it adds help, it does not
 * watch anyone. Nothing is reported to a teacher, a counselor or Flux, and
 * the page says so.
 *
 * Shared by the planner (Mood, counselor messages) and Flux Tutor (chat).
 */
(function (root) {
  'use strict';

  /* US lines. Used everywhere Flux shows crisis help, so they stay the same. */
  var LINES = [
    { action: 'Call or text 988', detail: 'Suicide & Crisis Lifeline: free, private, any time', href: 'tel:988' },
    { action: 'Text HOME to 741741', detail: 'Crisis Text Line, any time', href: 'sms:741741' },
    { action: 'Call 911', detail: 'If you or someone else is in danger right now', href: 'tel:911' },
  ];

  var SELF = 'my ?self';
  var PATTERNS = [
    new RegExp('\\b(?:kill|killing|hurt|hurting|harm|harming|cut|cutting|starve|starving) ' + SELF + '\\b'),
    /\b(?:kms|unalive myself|offing myself|off myself)\b/,
    /\bi(?: just| really| do)*(?: don't| dont| do not| no longer| never)(?: really| even)? (?:want|wanna)(?: to)?(?: be)? ?(?:here any ?more|here|alive|live|living|exist|wake up)\b/,
    /\b(?:i (?:just |really |kinda |kind of )*(?:want|wanna|need|plan|hope|am going|'m going|am ready|'m ready)(?: to)? die|i(?:'d| would) rather (?:die|be dead)|wish i (?:was|were) (?:dead|never born|not alive)|wish i(?:'d| had) never been born)\b/,
    /\b(?:end(?:ing)?|take|taking) my (?:own )?life\b/,
    /\bi\b.{0,40}\bend(?:ing)? it all\b/,
    /\b(?:no reason|nothing) (?:left )?to live(?: for)?\b.{0,20}|\blife (?:is not|isn't|isnt) worth living\b/,
    /\b(?:everyone|everybody|they|people|the world|my family|my parents|my friends)(?:'d| would)? be better off (?:without me|if i)/,
    /\bbetter off dead\b/,
    /\bi(?: am|'m|m| feel|'ve been|ve been| have been)(?: \w+){0,2} suicidal\b/,
    /\bi(?: \w+){0,4} (?:suicidal thoughts|self[- ]harm(?:ing|ed)?|suicide)\b/,
    /\bmy (?:own )?suicide\b/,
    // "hopeless at maths" is about maths.
    /\bi(?: am|'m|m| feel| just feel)(?: \w+){0,2} (?:hopeless|worthless)\b(?! (?:at|with|in|about)\b)/,
    /\bmy (?:best |close )?(?:friend|brother|sister|cousin|boyfriend|girlfriend|mom|mum|dad|roommate)\b.{0,50}\b(?:(?:kill|killing|hurting|harming|cutting) (?:him|her|them) ?sel(?:f|ves)|suicidal|wants to die)\b/,
  ];

  function concerning(text) {
    var t = String(text || '').toLowerCase().replace(/[\u2018\u2019`]/g, "'").replace(/\s+/g, ' ');
    // "I have to write about suicide in Romeo and Juliet" is an assignment.
    if (/\b(?:essay|write|writing|paper|project|presentation|report|research|article|chapter|novel|book|play|poem|character)\b[^.!?]{0,30}\b(?:about|on|of|how|why)\b[^.!?]{0,30}\b(?:suicide|self[- ]harm)\b/.test(t)
      && !PATTERNS.slice(0, 10).some(function (re) { return re.test(t); })) return false;
    return PATTERNS.some(function (re) { return re.test(t); });
  }

  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; });
  }
  function linesHtml() {
    return '<ul class="flux-support-lines">' + LINES.map(function (l) {
      return '<li><a href="' + l.href + '"><strong>' + esc(l.action) + '</strong></a> <span>' + esc(l.detail) + '</span></li>';
    }).join('') + '</ul>';
  }
  /** The whole card. `lead` is the first sentence. */
  function html(lead) {
    return '<div class="flux-support" role="group" aria-label="Help right now">'
      + '<p class="flux-support-lead">' + esc(lead || 'That sounds really hard, and you deserve help with it right now.') + '</p>'
      + linesHtml()
      + '<p>At school, go to your counselor, or to any adult you trust. You can say: “I’m not okay and I need help.”</p>'
      + '<p class="flux-support-note">Flux does not tell anyone what you wrote, so please reach out to one of these people yourself.</p></div>';
  }

  root.FluxSupport = { LINES: LINES, concerning: concerning, html: html, linesHtml: linesHtml };
})(typeof window !== 'undefined' ? window : globalThis);
