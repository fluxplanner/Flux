/* ============================================================================
   FLUX DICTIONARY  ·  flux-dictionary.js
   The data behind Flux Lingo's Dictionary tab (flux-lingo.js draws it).
   Spanish and French ↔ English, from Wiktionary: the largest open, edited
   dictionary there is, and free to reuse under CC BY-SA 4.0 (the tab says so
   under every entry).

   Two Wiktionary reads per word, both open to any web page (CORS):
   - /api/rest_v1/page/definition/{word}: the word's meanings, grouped by
     language, with example sentences and their English.
   - action=parse&prop=wikitext: the page source, for what the first leaves
     out — a noun's gender, the "see also" spellings (manana → mañana), and,
     for an English word, its translation tables into Spanish and French
     (some long ones live on a "{word}/translations" subpage).

   FluxDict.lookup(word, lang) → Promise of
     { word, lang, from?, entries: [{ pos, gender, defs: [{ text, formOf, examples: [{ ex, tr }] }] }],
       translations: [{ pos, gloss, terms: [{ word, gender }] }] }
   It rejects with { offline: true } when Wiktionary cannot be reached, or
   { busy: true } when it asks Flux to slow down.
   FluxDict.suggest(text) → Promise of page titles starting like the text.
   ========================================================================== */
(function () {
  'use strict';
  if (window.FluxDict) return;

  var BASE = 'https://en.wiktionary.org';
  var LANG_NAME = { es: 'Spanish', fr: 'French' };
  var GENDER = /^(m|f|mf|m-p|f-p|mfbysense|mfequiv|n|m-s|f-s)$/;
  var POS = 'Noun|Proper noun|Verb|Adjective|Adverb|Pronoun|Preposition|Conjunction|Interjection|Determiner|Article|Numeral|Particle|Phrase|Prepositional phrase|Proverb|Contraction|Letter|Prefix|Suffix';
  var POS_HEAD = new RegExp('^={3,6}\\s*(' + POS + ')\\s*={3,6}\\s*$', 'gm');
  var cache = {};

  /* Wikimedia asks browser apps to name themselves in Api-User-Agent; named
     apps get room that anonymous traffic (a whole school on one address)
     does not. A 429 ("too many requests") is retried once after a pause,
     then reported as { busy: true } so the page can say "try again". */
  var HEADERS = { 'Api-User-Agent': 'FluxLingo/1.0 (https://fluxplanner.app; Flux Lingo dictionary)' };
  function wait(ms) { return new Promise(function (res) { setTimeout(res, ms); }); }
  function get(url, retried) {
    return fetch(url, { headers: HEADERS }).then(function (r) {
      if (r.status === 404) return null;
      if (r.status === 429) {
        if (retried) throw { busy: true };
        var s = Number(r.headers.get('retry-after')) || 2;
        return wait(Math.min(s, 4) * 1000).then(function () { return get(url, true); });
      }
      if (!r.ok) throw { offline: true, status: r.status };
      return r.json();
    }, function () { throw { offline: true }; });
  }
  function wikitext(title) {
    return get(BASE + '/w/api.php?action=parse&prop=wikitext&format=json&formatversion=2&origin=*&page=' + encodeURIComponent(title))
      .then(function (d) { return d && d.parse ? d.parse.wikitext : null; });
  }
  function definitions(title) {
    return get(BASE + '/api/rest_v1/page/definition/' + encodeURIComponent(title));
  }

  /* ── HTML from the definition API → plain text ─────────────────────── */
  var parser = typeof DOMParser === 'function' ? new DOMParser() : null;
  function doc(html) { return parser ? parser.parseFromString('<body>' + (html || '') + '</body>', 'text/html').body : null; }
  function text(html) {
    var b = doc(html);
    var t = b ? b.textContent : String(html || '').replace(/[<>]/g, ' ');  // no parser: drop every bracket, so no tag can survive
    return t.replace(/\s+/g, ' ').trim();
  }
  /** "inflection of tener" → "tener". */
  function formOf(html) {
    var b = doc(html);
    if (!b) return null;
    var a = b.querySelector('.form-of-definition-link [lang], .form-of-definition-link a');
    return a ? a.textContent.trim() : null;
  }

  /* ── Wikitext ──────────────────────────────────────────────────────── */
  /** One language's section of a page: from ==Spanish== to the next ==X==. */
  function section(wt, name) {
    var m = new RegExp('^==\\s*' + name + '\\s*==\\s*$', 'm').exec(wt || '');
    if (!m) return '';
    var rest = wt.slice(m.index + m[0].length);
    var end = /^==[^=].*==\s*$/m.exec(rest);
    return end ? rest.slice(0, end.index) : rest;
  }
  /** Template params: "f|dim=casita" → ['f'] (positional only). */
  function positional(params) {
    return String(params || '').split('|').filter(function (p) { return p && p.indexOf('=') === -1; }).map(function (p) { return p.trim(); });
  }
  /** [[link|shown]] and [[link]] → shown text; other markup dropped. */
  function plain(s) {
    return String(s || '').replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1').replace(/\{\{[^}]*\}\}/g, '').replace(/'''?/g, '').replace(/\s+/g, ' ').trim();
  }
  function marksIn(sec) {
    var marks = [], m;
    POS_HEAD.lastIndex = 0;
    while ((m = POS_HEAD.exec(sec))) marks.push({ pos: m[1], start: m.index, at: m.index + m[0].length });
    return marks;
  }
  /** Each part of speech in a language section, in page order, with the gender its head template gives. */
  function heads(sec, lang) {
    var marks = marksIn(sec);
    return marks.map(function (k, i) {
      var body = sec.slice(k.at, i + 1 < marks.length ? marks[i + 1].start : sec.length);
      var h = new RegExp('\\{\\{' + lang + '-(?:noun|proper noun|adj|pron)\\|([^}]*)\\}\\}').exec(body);
      var g = h ? positional(h[1]).filter(function (p) { return GENDER.test(p); })[0] : null;
      return { pos: k.pos, gender: g || null };
    });
  }
  function also(wt) {
    var m = /^\{\{also\|([^}]*)\}\}/m.exec(wt || '');
    return m ? positional(m[1]) : [];
  }
  /** The Spanish or French rows of every translation table in an English section. */
  function translations(sec, lang) {
    var out = [], name = LANG_NAME[lang], marks = marksIn(sec), m;
    var re = /\{\{(?:trans-top(?:-also|-see)?|checktrans-top)((?:\|[^}]*)?)\}\}([\s\S]*?)\{\{trans-bottom\}\}/g;
    var row = new RegExp('^\\*\\s*' + name + '\\s*:');
    while ((m = re.exec(sec))) {
      var at = m.index, pos = null;
      marks.forEach(function (k) { if (k.start < at) pos = k.pos; });
      var gloss = plain(positional((m[1] || '').replace(/^\|/, ''))[0] || '');
      var line = m[2].split('\n').filter(function (l) { return row.test(l); })[0];
      if (!line) continue;
      var terms = [], t, tre = new RegExp('\\{\\{(?:t|t\\+|tt|tt\\+|t-check|t\\+check)\\|' + lang + '\\|([^|}]+)((?:\\|[^}]*)?)\\}\\}', 'g');
      while ((t = tre.exec(line))) {
        var w = t[1].trim();
        var g = positional(t[2]).filter(function (p) { return GENDER.test(p); });
        if (!terms.some(function (x) { return x.word === w; })) terms.push({ word: w, gender: g.join(' ') || null });
      }
      if (terms.length) out.push({ pos: pos, gloss: gloss, terms: terms });
    }
    return out;
  }

  /* ── Lookup ────────────────────────────────────────────────────────── */
  function one(title, lang) {
    return Promise.all([definitions(title), wikitext(title)]).then(function (res) {
      var defs = res[0], wt = res[1];
      if (!defs && !wt) return null;
      var sec = section(wt, LANG_NAME[lang]);
      var hs = sec ? heads(sec, lang) : [];
      var used = {};
      var entries = ((defs && defs[lang]) || []).map(function (e) {
        // The head with the same part of speech, taken in page order.
        var h = null;
        for (var i = 0; i < hs.length; i++) if (!used[i] && hs[i].pos === e.partOfSpeech) { used[i] = 1; h = hs[i]; break; }
        return {
          pos: e.partOfSpeech,
          gender: h ? h.gender : null,
          defs: (e.definitions || []).map(function (d) {
            var ex = (d.parsedExamples || []).map(function (x) { return { ex: text(x.example), tr: text(x.translation) }; });
            if (!ex.length && d.examples) ex = d.examples.map(function (x) { return { ex: text(x), tr: '' }; });
            return { text: text(d.definition), formOf: formOf(d.definition), examples: ex.filter(function (x) { return x.ex; }).slice(0, 3) };
          }).filter(function (d) { return d.text; }),
        };
      }).filter(function (e) { return e.defs.length; });
      var english = section(wt, 'English');
      var trs = english ? translations(english, lang) : [];
      var more = /\{\{see translation subpage/.test(english)
        ? wikitext(title + '/translations').then(function (w) { return w ? translations(w, lang) : []; }, function () { return []; })
        : Promise.resolve([]);
      return more.then(function (extra) {
        return { word: title, lang: lang, entries: entries, translations: extra.concat(trs), also: also(wt) };
      });
    });
  }

  function lookup(word, lang) {
    var w = String(word || '').trim().replace(/\s+/g, ' ');
    if (!w || !LANG_NAME[lang]) return Promise.resolve(null);
    var key = lang + '|' + w;
    if (cache[key]) return cache[key];
    var tries = [w];
    if (w.toLowerCase() !== w) tries.push(w.toLowerCase());
    var from = null;
    function found(r) { return r && (r.entries.length || r.translations.length); }
    function attempt(i) {
      if (i >= tries.length) return Promise.resolve(null);
      return one(tries[i], lang).then(function (r) {
        if (found(r)) { if (from) r.from = from; delete r.also; return r; }
        // Typed without its accents: the page points at the real word (manana → mañana).
        if (r && r.also.length && !from) { from = w; r.also.forEach(function (a) { if (tries.indexOf(a) === -1) tries.push(a); }); }
        return attempt(i + 1);
      });
    }
    var p = attempt(0);
    cache[key] = p;
    p.catch(function () { delete cache[key]; });
    return p;
  }

  function suggest(textIn) {
    var t = String(textIn || '').trim();
    if (!t) return Promise.resolve([]);
    return get(BASE + '/w/api.php?action=opensearch&namespace=0&limit=8&format=json&origin=*&search=' + encodeURIComponent(t))
      .then(function (d) { return d && Array.isArray(d[1]) ? d[1].filter(function (x) { return x.indexOf('/') === -1; }) : []; }, function () { return []; });
  }

  window.FluxDict = { lookup: lookup, suggest: suggest };
})();
