/* Citation formatter: a source's typed fields in, a finished MLA, APA, Chicago
   or Harvard citation out. No page needed, so Flux Cite (cite.html) and the
   planner's English citation builder give the same answer.
   Italics are written *like this*; html() draws them as <i>, plain() drops them.

     s = { type: 'web' | 'book' | 'journal', style, authors: 'Last, First\n…',
           title, container, publisher, year, date, vol, issue, pages, url, doi, accessed } */
(function () {
  'use strict';
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  // MLA shortens every month but May, June and July.
  var MLA_MONTHS = ['Jan.', 'Feb.', 'Mar.', 'Apr.', 'May', 'June', 'July', 'Aug.', 'Sept.', 'Oct.', 'Nov.', 'Dec.'];

  function people(s) {
    return String(s.authors || '').split(/\n+/).map(function (l) { return l.trim(); }).filter(Boolean).map(function (l) {
      // No comma: a whole name, so "World Health Organization" is not turned round.
      var p = l.split(',');
      return { last: p[0].trim(), first: (p[1] || '').trim() };
    });
  }
  var initials = function (f) { return f.split(/[\s-]+/).filter(Boolean).map(function (n) { return n[0].toUpperCase() + '.'; }).join(' '); };
  function authors(a, style) {
    if (!a.length) return '';
    if (style === 'mla') {
      var lead = a[0].last + (a[0].first ? ', ' + a[0].first : '');
      if (a.length === 1) return lead;
      if (a.length === 2) return lead + ', and ' + (a[1].first ? a[1].first + ' ' : '') + a[1].last;
      return lead + ', et al';
    }
    if (style === 'apa') {
      var x = a.slice(0, 20).map(function (p) { return p.last + (p.first ? ', ' + initials(p.first) : ''); });
      return x.length === 1 ? x[0] : x.slice(0, -1).join(', ') + ', & ' + x[x.length - 1];
    }
    if (style === 'chicago') {
      var y = a.map(function (p, i) { return i === 0 ? p.last + (p.first ? ', ' + p.first : '') : (p.first ? p.first + ' ' : '') + p.last; });
      return y.length === 1 ? y[0] : y.slice(0, -1).join(', ') + ', and ' + y[y.length - 1];
    }
    var z = a.map(function (p) { return p.last + (p.first ? ', ' + initials(p.first) : ''); });
    return z.length === 1 ? z[0] : z.slice(0, -1).join(', ') + ' and ' + z[z.length - 1];
  }
  var end = function (s) { return s && !/[.?!]\*?$/.test(s) ? s + '.' : s; };
  var join = function (parts, sep) { return parts.filter(Boolean).join(sep == null ? ' ' : sep); };
  function accessed(s, style) {
    if (!s.accessed) return '';
    var d = new Date(s.accessed + 'T12:00:00');
    return style === 'mla' ? d.getDate() + ' ' + MLA_MONTHS[d.getMonth()] + ' ' + d.getFullYear() : d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear();
  }
  var doiUrl = function (d) { return d ? (/^https?:/.test(d) ? d : 'https://doi.org/' + d.replace(/^doi:\s*/i, '')) : ''; };

  function format(s) {
    var a = people(s), st = s.style, A = authors(a, st), y = s.year || 'n.d.';
    var t = s.title || 'Untitled';
    if (st === 'mla') {
      if (s.type === 'book') return join([end(A), end('*' + t + '*'), end(join([s.publisher, s.year], ', '))]);
      if (s.type === 'journal') return join([end(A), '“' + end(t) + '”', end(join([s.container && '*' + s.container + '*', s.vol && 'vol. ' + s.vol, s.issue && 'no. ' + s.issue, s.year, s.pages && 'pp. ' + s.pages, s.doi ? doiUrl(s.doi) : s.url], ', '))]);
      return join([end(A), '“' + end(t) + '”', end(join([s.container && '*' + s.container + '*', s.publisher, join([s.date, s.year]), s.url], ', ')), s.accessed && 'Accessed ' + accessed(s, st) + '.']);
    }
    if (st === 'apa') {
      // No author: the title takes the author's place, in the type it always has.
      var who = A || (s.type === 'journal' ? t : '*' + t + '*');
      if (s.type === 'book') return join([end(who), '(' + y + ').', A ? end('*' + t + '*') : '', end(s.publisher)]);
      if (s.type === 'journal') return join([end(who), '(' + y + ').', A ? end(t) : '', end(join([s.container && '*' + s.container + '*', s.vol && ('*' + s.vol + '*' + (s.issue ? '(' + s.issue + ')' : '')), s.pages], ', ')), s.doi ? doiUrl(s.doi) : s.url]);
      return join([end(who), '(' + y + (s.date ? ', ' + s.date : '') + ').', A ? end('*' + t + '*') : '', end(s.container), s.url]);
    }
    if (st === 'chicago') {
      if (s.type === 'book') return join([end(A), end('*' + t + '*'), end(join([s.publisher, s.year], ', '))]);
      if (s.type === 'journal') return join([end(A), '“' + end(t) + '”', s.container && '*' + s.container + '*', join([s.vol, s.issue && 'no. ' + s.issue]), '(' + y + ')' + (s.pages ? ': ' + s.pages : '') + '.', end(s.doi ? doiUrl(s.doi) : s.url)]);
      return join([end(A), '“' + end(t) + '”', end(s.container), end(join([s.date, s.year], ', ')), end(s.url)]);
    }
    if (s.type === 'book') return join(A ? [A, '(' + y + ')', end('*' + t + '*'), end(s.publisher)] : ['*' + t + '*', '(' + y + ').', end(s.publisher)]);
    if (s.type === 'journal') return join([A, '(' + y + ')', '‘' + t + '’,', end(join([s.container && '*' + s.container + '*', s.vol && s.vol + (s.issue ? '(' + s.issue + ')' : ''), s.pages && 'pp. ' + s.pages], ', ')), s.doi && 'doi: ' + s.doi.replace(/^doi:\s*/i, '') + '.']);
    return join([A ? A + ' (' + y + ') ' + end('*' + t + '*') : '*' + t + '*' + ' (' + y + ').', s.url && 'Available at: ' + s.url, s.accessed && '(Accessed: ' + accessed(s, st) + ').']);
  }
  function intext(s) {
    var a = people(s), y = s.year || 'n.d.';
    var who = !a.length ? '“' + (s.title || 'Untitled').split(/\s+/).slice(0, 4).join(' ') + '”'
      : a.length === 1 ? a[0].last : a.length === 2 ? a[0].last + (s.style === 'apa' ? ' & ' : ' and ') + a[1].last : a[0].last + ' et al.';
    if (s.style === 'mla') return '(' + who + (s.pages ? ' ' + s.pages.split(/[–-]/)[0] : '') + ')';
    if (s.style === 'chicago') return '(' + who + ' ' + y + (s.pages ? ', ' + s.pages : '') + ')';
    return '(' + who + ', ' + y + (s.pages ? ', p. ' + s.pages.split(/[–-]/)[0] : '') + ')';
  }
  var esc = function (c) { return String(c).replace(/[&<>"']/g, function (x) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[x]; }); };
  var html = function (c) { return esc(c).replace(/\*([^*]+)\*/g, '<i>$1</i>').replace(/\*\*/g, ''); };
  var plain = function (c) { return c.replace(/\*/g, ''); };

  window.fluxCite = { format: format, intext: intext, people: people, html: html, plain: plain };
})();
