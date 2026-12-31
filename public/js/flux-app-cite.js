/* Flux Cite (cite.html): citations built here from what the student types.
   Nothing is looked up online — the page promises to work offline — so
   "Quick fill" only sorts a pasted DOI, ISBN or address into its box.
   The citations themselves are built by flux-cite-format.js. */
(function () {
  'use strict';
  var T = window.FluxTool, $ = T.$, $$ = T.$$;
  var KEY = 'flux_cite_v1';
  var list = T.load(KEY, []);
  var F = ['Type', 'Style', 'Authors', 'Title', 'Container', 'Publisher', 'Year', 'Date', 'Vol', 'Issue', 'Pages', 'Url', 'Doi', 'Isbn', 'Accessed'];
  function read() { var o = {}; F.forEach(function (k) { o[k.toLowerCase()] = $('#ci' + k).value.trim(); }); return o; }
  var C = window.fluxCite, people = C.people, format = C.format, intext = C.intext, html = C.html, plain = C.plain;
  var sortKey = function (c) { return plain(c).replace(/^[“‘"']/, '').toLowerCase(); };

  // The student's own date: toISOString() is a day out in the evening or early morning.
  function today() { var d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 101).slice(1) + '-' + String(d.getDate() + 100).slice(1); }
  // Which source in the list the form is changing; null when the form is a new one.
  var editing = null, submit = $('#ciForm button[type=submit]'), addLabel = submit.textContent;
  function setEditing(i) { editing = i; submit.textContent = i == null ? addLabel : 'Save changes'; }

  function syncFields() {
    var t = $('#ciType').value;
    $$('[data-for]').forEach(function (l) { l.hidden = l.getAttribute('data-for').split(' ').indexOf(t) < 0; });
  }
  function preview() {
    syncFields();
    var s = read();
    $('#ciPreview').innerHTML = html(format(s));
    $('#ciIntext').textContent = intext(s);
  }
  function drawList() {
    var style = $('#ciStyle').value;
    var items = list.map(function (s, i) { var x = Object.assign({}, s, { style: style }); return { i: i, c: format(x) }; })
      .sort(function (a, b) { return sortKey(a.c) < sortKey(b.c) ? -1 : 1; });
    $('#ciCount').textContent = list.length ? '(' + list.length + ')' : '';
    $('#ciList').innerHTML = items.length ? items.map(function (it) {
      return '<li><div style="padding-left:2em;text-indent:-2em">' + html(it.c) + '</div><div class="ft-row" style="margin-top:6px">'
        + '<button type="button" class="ft-btn small" data-copy="' + it.i + '">Copy</button>'
        + '<button type="button" class="ft-btn small" data-edit="' + it.i + '">Edit</button>'
        + '<button type="button" class="ft-btn small" data-del="' + it.i + '">Remove</button></div></li>';
    }).join('') : '<li class="ft-muted">Nothing here yet.</li>';
    return items;
  }
  function all() { return drawList().map(function (it) { return plain(it.c); }).join('\n\n'); }

  $('#ciQuick').addEventListener('change', function () {
    var v = this.value.trim(); if (!v) return;
    var doi = v.match(/10\.\d{4,9}\/\S+/), isbn = v.replace(/[\s-]/g, '').match(/^(97[89])?\d{9}[\dXx]$/);
    if (doi) { $('#ciType').value = 'journal'; $('#ciDoi').value = doi[0].replace(/[.,;]$/, ''); }
    else if (isbn) { $('#ciType').value = 'book'; $('#ciIsbn').value = v; }
    else if (/^https?:\/\//.test(v)) {
      $('#ciType').value = 'web'; $('#ciUrl').value = v;
      try { var h = new URL(v).hostname.replace(/^www\./, ''); if (!$('#ciContainer').value) $('#ciContainer').value = h; } catch (e) { /* not a URL after all */ }
      if (!$('#ciAccessed').value) $('#ciAccessed').value = today();
    } else { T.toast('That is not a DOI, ISBN or web address.'); return; }
    this.value = ''; preview();
  });
  $('#ciForm').addEventListener('input', preview);
  $('#ciForm').addEventListener('change', function () { preview(); drawList(); T.save('flux_cite_style', $('#ciStyle').value); });
  $('#ciForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var s = read();
    if (!s.title) { T.toast('Add a title first.'); $('#ciTitle').focus(); return; }
    delete s.style;
    var changed = editing != null;
    if (changed) list[editing] = s; else list.push(s);
    setEditing(null);
    T.save(KEY, list); drawList(); T.toast(changed ? 'Changes saved' : 'Added');
  });
  $('#ciClear').addEventListener('click', function () { F.forEach(function (k) { if (k !== 'Type' && k !== 'Style') $('#ci' + k).value = ''; }); setEditing(null); preview(); });
  $('#ciCopyOne').addEventListener('click', function () { T.copy(plain(format(read()))); });
  $('#ciCopyIn').addEventListener('click', function () { T.copy(intext(read())); });
  $('#ciList').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    var style = $('#ciStyle').value;
    if (b.hasAttribute('data-copy')) T.copy(plain(format(Object.assign({}, list[+b.getAttribute('data-copy')], { style: style }))));
    if (b.hasAttribute('data-del')) {
      var gone = +b.getAttribute('data-del');
      list.splice(gone, 1);
      if (editing === gone) setEditing(null); else if (editing > gone) setEditing(editing - 1);
      T.save(KEY, list); drawList();
    }
    if (b.hasAttribute('data-edit')) {
      // The saved source stays in the list until the changes are submitted.
      setEditing(+b.getAttribute('data-edit'));
      var s = list[editing];
      F.forEach(function (k) { if (k !== 'Style') $('#ci' + k).value = s[k.toLowerCase()] || (k === 'Type' ? 'web' : ''); });
      preview(); $('#ciTitle').focus();
    }
  });
  $('#ciCopyAll').addEventListener('click', function () { T.copy(all(), 'Bibliography copied'); });
  $('#ciTxt').addEventListener('click', function () { T.download('bibliography.txt', all()); });
  $('#ciBib').addEventListener('click', function () {
    var bib = list.map(function (s, i) {
      var a = people(s), key = ((a[0] && a[0].last) || 'source').replace(/[^A-Za-z]/g, '') + (s.year || '') + (i ? String.fromCharCode(97 + i % 26) : '');
      var f = { title: s.title, year: s.year,
        journal: s.type === 'journal' ? s.container : '', howpublished: s.type === 'web' && s.container ? s.container : '', publisher: s.publisher,
        volume: s.vol, number: s.issue, pages: s.pages && s.pages.replace(/–/g, '--'), doi: s.doi, isbn: s.isbn, url: s.url, urldate: s.accessed };
      return '@' + (s.type === 'journal' ? 'article' : s.type === 'book' ? 'book' : 'misc') + '{' + key + ',\n'
        // Braces round a whole name stop BibTeX splitting it into first and last.
        + (a.length ? '  author = {' + a.map(function (p) { var w = function (x) { return x.replace(/[{}]/g, ''); }; return p.first ? w(p.last) + ', ' + w(p.first) : '{' + w(p.last) + '}'; }).join(' and ') + '},\n' : '')
        + Object.keys(f).filter(function (k) { return f[k]; }).map(function (k) { return '  ' + k + ' = {' + String(f[k]).replace(/[{}]/g, '') + '}'; }).join(',\n') + '\n}';
    }).join('\n\n');
    T.download('bibliography.bib', bib + '\n');
  });
  $('#ciStyle').value = T.load('flux_cite_style', 'mla');
  preview(); drawList();
})();
