// Find a form: one box that lists every form, annexure, schedule and appendix of every law in the library.
// A combobox (arrow keys, Enter, Escape) shows the best matches under the box; choosing one opens a card with where to read it.
(function () {
  'use strict';
  var input = document.getElementById('ff-q');
  if (!input) return;
  var BASE = document.body.dataset.base || '';
  var list = document.getElementById('ff-list'), count = document.getElementById('ff-count'), pick = document.getElementById('ff-pick');
  var results = document.getElementById('ff-results'), more = document.getElementById('ff-more');
  var rows = [], shown = 40, kind = '', itype = '', law = '', active = -1, options = [];
  function filtered() { return !!(kind || itype || law); }
  var ROMAN = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, x: 10, xi: 11, xii: 12, xiii: 13, xiv: 14, xv: 15, xvi: 16, xvii: 17, xviii: 18, xix: 19, xx: 20 };
  var TYPEWORDS = { form: 'Form', forms: 'Form', annexure: 'Annexure', annex: 'Annexure', annexes: 'Annexure', annexures: 'Annexure', schedule: 'Schedule', schedules: 'Schedule', appendix: 'Appendix', appendices: 'Appendix' };
  var STOP = { of: 1, the: 1, in: 1, to: 1, a: 1, an: 1, and: 1, for: 1, no: 1, number: 1 };

  function esc(t) { return String(t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  // "IX", "9" and "ix" are the same number; "EE-II", "EE 2", "ee2" are the same code
  function key(x) {
    var u = String(x).replace(/l/g, 'i').toLowerCase().replace(/[\s\-–.]/g, '');
    var m = /^([a-z]*?)(xviii|xvii|xvi|xiv|xiii|xii|xix|xv|xi|xx|x|ix|viii|vii|vi|iv|v|iii|ii|i)$/.exec(u);
    return m && ROMAN[m[2]] ? m[1] + ROMAN[m[2]] : u;
  }
  function parse(q) {
    var toks = q.toLowerCase().replace(/[^a-z0-9؀-ۿ]+/g, ' ').trim().split(' ').filter(Boolean);
    var ty = '', words = [], codes = [];
    toks.forEach(function (t, i) {
      if (TYPEWORDS[t]) { ty = ty || TYPEWORDS[t]; return; }
      if (STOP[t]) return;
      // a number, a Roman numeral or a single letter standing next to "form"/"annexure", or a code such as p28 or ee2, is the form's own number
      if (/^[0-9]{1,3}[a-z]?$/.test(t) || /^[a-z]{1,3}[0-9]{1,3}$/.test(t) || ((ROMAN[t] || /^[a-z]$/.test(t)) && (ty || toks.length <= 2))) codes.push(key(t));
      words.push(t);
    });
    // adjacent letters and numbers make one code: "ee ii" and "ee 2" are EE-2
    var joined = [];
    for (var i = 0; i < words.length - 1; i++) if (/^[a-z]{1,3}$/.test(words[i]) && (/^[0-9]{1,2}$/.test(words[i + 1]) || ROMAN[words[i + 1]])) joined.push(key(words[i] + words[i + 1]));
    return { ty: ty, words: words, codes: codes, joined: joined };
  }
  function score(r, p) {
    if (kind && r.ty !== kind) return -1000;
    if (itype && r.it !== itype) return -1000;
    if (law && ('|' + law + '|').indexOf('|' + r.i + '|') < 0) return -1000;
    if (p.ty && !kind && r.ty !== p.ty) return -1000;
    var hay = r._h, s = 0, i;
    for (i = 0; i < p.words.length; i++) {
      var w = p.words[i];
      if (new RegExp('(^|[^a-z0-9])' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).test(hay)) s += 1; else if (!(codes_has(p, w))) return -1000; else s += 0;
    }
    if (p.joined.length && p.joined.indexOf(r.nk) >= 0) s += 60;
    else if (p.codes.length) {
      var hit = p.codes.some(function (c) { return r.nk === c; });
      var prefix = p.codes.some(function (c) { return c && r.nk.indexOf(c) === 0 && r.nk.length === c.length + 1 && /[a-z]/.test(r.nk.charAt(c.length)); });
      if (hit) s += 50; else if (prefix) s += 15; else return -1000;
    }
    if (p.ty && r.ty === p.ty) s += 10;
    if (r.h.indexOf('#sched') >= 0) s += 1;      // a form printed on its law's page ahead of a table of forms
    if (!p.words.length && !p.ty) s += 1;
    // the form in use now comes first: forms of older rules matched to the Act next, repealed instruments' forms last
    if (r.old) s -= 2;
    if (r.st === 'r') s -= 30;
    return s;
  }
  function codes_has(p, w) { return p.codes.indexOf(key(w)) >= 0; }
  function find(q) {
    var p = parse(q), out = [];
    rows.forEach(function (r) { var sc = score(r, p); if (sc > -1000) out.push([sc, r]); });
    out.sort(function (a, b) { return b[0] - a[0] || a[1].lt.localeCompare(b[1].lt) || (parseInt(a[1].nk, 10) || 0) - (parseInt(b[1].nk, 10) || 0); });
    return out.map(function (x) { return x[1]; });
  }
  // the form's name without its repeated "Form 9 —" prefix
  // no printed name: what the instrument says it is for (tools/forms_purpose.py), shown apart from a printed name
  function purpose(r) { return r.pu ? ' <span class="ff-pu"><span>Used for</span>: ' + esc(r.pu) + (r.pf ? ' (' + esc(r.pf) + ')' : '') + '</span>' : ''; }
  function name(r) { return r.t.replace(/^(form|annexure|annex|appendix|schedule)[\s\-–:.]*(no\.?\s*)?[A-Za-z0-9\-]*\s*(—\s*)?/i, '') || r.t; }
  function label(r) { return (r.ty === 'Schedule' && !r.no ? 'Schedule' : r.ty + (r.no ? ' ' + r.no : '')); }
  function lawLine(r) { return r.lt + (r.pt && r.pt !== r.lt ? ' · under ' + r.pt : ''); }
  function link(href) { return /^https?:/.test(href) ? href : BASE + href; }

  function renderOptions(found) {
    options = found.slice(0, 8);
    active = -1;
    if (!options.length || !input.value.trim()) { list.innerHTML = ''; list.hidden = true; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); return; }
    list.innerHTML = options.map(function (r, i) {
      return '<li role="option" id="ff-o' + i + '" data-i="' + i + '" aria-selected="false"><strong>' + esc(label(r)) + '</strong> <span class="ff-t">' + esc(name(r).slice(0, 90)) + '</span>' + purpose(r) + '<span class="ff-l">' + esc(lawLine(r)) + (r.st === 'r' ? ' · <span class="badge bad">Repealed</span>' + (r.nw ? ' now ' + esc(r.nw.l) + (r.rb ? ' (' + esc(r.rb) + ')' : '') : '') : '') + '</span></li>';
    }).join('');
    list.hidden = false; input.setAttribute('aria-expanded', 'true');
  }
  function setActive(n) {
    var items = list.querySelectorAll('[role=option]');
    if (!items.length) return;
    active = (n + items.length) % items.length;
    items.forEach(function (li, i) { li.setAttribute('aria-selected', i === active ? 'true' : 'false'); li.classList.toggle('on', i === active); });
    input.setAttribute('aria-activedescendant', 'ff-o' + active);
    items[active].scrollIntoView({ block: 'nearest' });
  }
  function actions(r) {
    var a = ['<a class="btn-sm primary" href="' + esc(link(r.h)) + '">' + (r.h.indexOf('#sched') >= 0 ? 'Read it on the law page' : r.h.indexOf('forms-') >= 0 ? 'Open the form table' : 'Open the law’s schedules') + '</a>'];
    if (r.dp) a.push('<a class="btn-sm" href="' + esc(link(r.dp)) + '" download>PDF of this form</a>');
    if (r.dd) a.push('<a class="btn-sm" href="' + esc(link(r.dd)) + '" download>Word</a>');
    if (r.o) a.push('<a class="btn-sm" href="' + esc(link(r.o)) + '" target="_blank" rel="noopener">Official PDF' + (r.pg ? (r.pe && r.pe > r.pg ? ', pages ' + r.pg + '\u2013' + r.pe : ', page ' + r.pg) : '') + '</a>');
    a.push('<button type="button" class="btn-sm" data-cite="' + esc(label(r) + ', ' + r.lt) + '">Copy reference</button>');
    return a.join(' ');
  }
  function choose(r) {
    pick.hidden = false;
    pick.innerHTML = '<h2>' + esc(label(r)) + '</h2><p class="ff-pt">' + esc(r.t) + purpose(r) + '</p><p class="muted small">' + esc(lawLine(r)) + '</p>' + (r.st === 'r' ? '<p class="ff-repealed"><span class="badge bad">Repealed</span> ' + (r.nw ? 'Use <a href="' + link(r.nw.h) + '">' + esc(r.nw.l + ' — ' + r.nw.t) + '</a> of the ' + esc(r.rb) + ' instead.' : r.rb ? 'Replaced by the ' + esc(r.rb) + '.' : 'Kept for matters of earlier periods.') + '</p>' : '') + '<p class="ff-actions">' + actions(r) + '</p>';
    var c = pick.querySelector('[data-cite]');
    if (c) c.addEventListener('click', function () { if (navigator.clipboard) navigator.clipboard.writeText(c.dataset.cite); c.textContent = 'Copied'; setTimeout(function () { c.textContent = 'Copy reference'; }, 1500); });
    list.hidden = true; input.setAttribute('aria-expanded', 'false');
    pick.scrollIntoView({ block: 'nearest' });
    pick.tabIndex = -1; pick.focus({ preventScroll: true });
  }
  function renderResults(found, q) {
    var n = found.length;
    count.textContent = q.trim() || filtered() ? n.toLocaleString('en') + ' match' + (n === 1 ? '' : 'es') + (n > shown ? ', showing the first ' + shown : '') : rows.length.toLocaleString('en') + ' forms, annexures, schedules and appendices: start typing to narrow them down.';
    results.innerHTML = found.slice(0, shown).map(function (r, i) {
      return '<li class="ff-res"><div><strong>' + esc(label(r)) + '</strong> <span class="ff-t">' + esc(name(r).slice(0, 200)) + '</span>' + purpose(r) + '<br><span class="muted small">' + esc(lawLine(r)) + '</span>' + (r.st === 'r' ? '<br><span class="small"><span class="badge bad">Repealed</span> ' + (r.nw ? 'now <a href="' + link(r.nw.h) + '">' + esc(r.nw.l + ' — ' + r.nw.t) + '</a>' : r.rb ? 'replaced by the ' + esc(r.rb) : '') + '</span>' : '') + '</div><div class="ff-actions">' + actions(r) + '</div></li>';
    }).join('');
    Array.prototype.forEach.call(results.querySelectorAll('[data-cite]'), function (b) { b.addEventListener('click', function () { if (navigator.clipboard) navigator.clipboard.writeText(b.dataset.cite); b.textContent = 'Copied'; setTimeout(function () { b.textContent = 'Copy reference'; }, 1500); }); });
    more.hidden = n <= shown;
  }
  var last = [];
  function run(fromTyping) {
    var q = input.value;
    last = (q.trim() || filtered()) ? find(q) : [];
    if (!q.trim() && !filtered()) { results.innerHTML = ''; count.textContent = rows.length.toLocaleString('en') + ' forms, annexures, schedules and appendices: start typing to narrow them down.'; more.hidden = true; }
    else renderResults(last, q);
    if (fromTyping) renderOptions(last); else { list.hidden = true; input.setAttribute('aria-expanded', 'false'); }
    try { var u = new URL(location.href); if (q.trim()) u.searchParams.set('q', q.trim()); else u.searchParams.delete('q'); history.replaceState(null, '', u); } catch (e) {}
  }

  input.addEventListener('input', function () { shown = 40; run(true); });
  input.addEventListener('focus', function () { if (input.value.trim()) run(true); });
  input.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowDown') { e.preventDefault(); if (list.hidden) run(true); setActive(active + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(active - 1); }
    else if (e.key === 'Enter') { e.preventDefault(); var r = options[active >= 0 ? active : 0]; if (r) choose(r); }
    else if (e.key === 'Escape') { list.hidden = true; input.setAttribute('aria-expanded', 'false'); }
  });
  list.addEventListener('mousedown', function (e) { e.preventDefault(); });
  list.addEventListener('click', function (e) { var li = e.target.closest('[role=option]'); if (li) choose(options[+li.dataset.i]); });
  document.addEventListener('click', function (e) { if (!e.target.closest('.ff-box')) { list.hidden = true; input.setAttribute('aria-expanded', 'false'); } });
  Array.prototype.forEach.call(document.querySelectorAll('.ff-types [data-ty]'), function (b) {
    b.addEventListener('click', function () {
      kind = b.dataset.ty;
      Array.prototype.forEach.call(document.querySelectorAll('.ff-types [data-ty]'), function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
      shown = 40; run(false);
    });
  });
  // searchable choice of one law, rule or regulation (type to narrow the list; arrows, Enter, Escape)
  var lawIn = document.getElementById('ff-law'), lawList = document.getElementById('ff-law-list'), lawClear = document.getElementById('ff-law-clear');
  var lawOpts = [], lawShown = [], lawAt = -1;
  function lawTitle(id) { for (var k = 0; k < lawOpts.length; k++) if (lawOpts[k][1] === id) return lawOpts[k][0]; return ''; }
  function fillLaws() {
    if (!lawIn) return;
    var seen = {}, byTitle = {}; lawOpts = [];
    // one entry per title: a law and the separate table of its forms (e.g. the Companies (Court) Rules, 1997) are listed once
    rows.forEach(function (r) {
      if (itype && r.it !== itype) return;
      var o = byTitle[r.lt];
      if (!o) { o = byTitle[r.lt] = [r.lt, r.i]; lawOpts.push(o); seen[r.i] = 1; }
      else if (('|' + o[1] + '|').indexOf('|' + r.i + '|') < 0) { o[1] += '|' + r.i; seen[r.i] = 1; }
    });
    lawOpts.sort(function (a, b) { return a[0].localeCompare(b[0]); });
    if (law && !seen[law.split('|')[0]]) law = '';
    lawIn.value = law ? lawTitle(law) : '';
    if (lawClear) lawClear.hidden = !law;
  }
  function lawClose() { lawList.hidden = true; lawIn.setAttribute('aria-expanded', 'false'); lawAt = -1; }
  function lawRender() {
    var qs = lawIn.value.toLowerCase().split(/\s+/).filter(Boolean);
    if (law && lawIn.value === lawTitle(law)) qs = [];
    lawShown = [['Any (all of them)', '']].concat(lawOpts.filter(function (o) { var h = o[0].toLowerCase(); return qs.every(function (w) { return h.indexOf(w) > -1; }); }).slice(0, 80));
    lawList.innerHTML = lawShown.map(function (o, k) { return '<li role="option" id="ff-law-o' + k + '" data-k="' + k + '"' + (o[1] === law ? ' aria-selected="true"' : '') + '><span class="ff-t">' + esc(o[0]) + '</span></li>'; }).join('') || '<li class="muted">No match</li>';
    lawList.hidden = false; lawIn.setAttribute('aria-expanded', 'true'); lawAt = -1;
  }
  function lawPick(k) {
    var o = lawShown[k]; if (!o) return;
    law = o[1]; lawIn.value = law ? o[0] : ''; if (lawClear) lawClear.hidden = !law;
    lawClose(); shown = 40; run(false);
  }
  function lawMove(d) {
    var items = lawList.querySelectorAll('li[data-k]'); if (!items.length) return;
    lawAt = (lawAt + d + items.length) % items.length;
    Array.prototype.forEach.call(items, function (li, k) { li.classList.toggle('on', k === lawAt); });
    items[lawAt].scrollIntoView({ block: 'nearest' }); lawIn.setAttribute('aria-activedescendant', items[lawAt].id);
  }
  if (lawIn) {
    lawIn.addEventListener('focus', function () { lawIn.select(); lawRender(); });
    lawIn.addEventListener('input', function () { lawRender(); if (!lawIn.value && law) { law = ''; if (lawClear) lawClear.hidden = true; shown = 40; run(false); } });
    lawIn.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') { e.preventDefault(); if (lawList.hidden) lawRender(); lawMove(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); lawMove(-1); }
      else if (e.key === 'Enter') { if (!lawList.hidden) { e.preventDefault(); lawPick(lawAt > -1 ? lawAt : (lawShown.length === 2 ? 1 : 0)); } }
      else if (e.key === 'Escape') { lawClose(); lawIn.value = law ? lawTitle(law) : ''; }
    });
    lawList.addEventListener('mousedown', function (e) { var li = e.target.closest('li[data-k]'); if (li) { e.preventDefault(); lawPick(+li.dataset.k); } });
    lawIn.addEventListener('blur', function () { lawClose(); lawIn.value = law ? lawTitle(law) : ''; });
    if (lawClear) lawClear.addEventListener('click', function () { law = ''; lawIn.value = ''; lawClear.hidden = true; shown = 40; run(false); lawIn.focus(); });
  }
  Array.prototype.forEach.call(document.querySelectorAll('.ff-types [data-it]'), function (b) {
    b.addEventListener('click', function () {
      itype = b.dataset.it;
      Array.prototype.forEach.call(document.querySelectorAll('.ff-types [data-it]'), function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
      fillLaws(); shown = 40; run(false);
    });
  });
  more.addEventListener('click', function () { shown += 80; renderResults(last, input.value); });

  // loading the list: spinner, busy flag and the top bar; a failure offers a retry
  results.setAttribute('aria-busy', 'true');
  count.innerHTML = '<span class="ldb-spin" aria-hidden="true"></span> Loading the list of forms\u2026';
  if (window.LDBBusy) window.LDBBusy.start();
  var loadList = function () {
    return fetch(BASE + 'forms-index.json').then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
  };
  loadList().then(function (d) {
    results.setAttribute('aria-busy', 'false'); if (window.LDBBusy) window.LDBBusy.stop();
    rows = d.rows;
    // complete the form's number or name (the page keeps its own list below the box)
    (function (f) { if (window.LDBSuggest) f(window.LDBSuggest); else (window.LDBSuggestQ = window.LDBSuggestQ || []).push(f); })(function (S) { S.attachLocal(input, { panel: false, items: function () { var out = []; rows.forEach(function (r) { out.push({ t: label(r) }); var n = name(r).slice(0, 70); if (n && n !== r.t) out.push({ t: n }); }); return out; } }); });
    rows.forEach(function (r) { r._h = (r.ty + ' ' + r.no + ' ' + r.t + ' ' + r.lt + ' ' + r.pt + ' ' + r.al + ' ' + (r.pu || '')).toLowerCase(); });
    fillLaws();
    var q0 = new URL(location.href).searchParams.get('q');
    if (q0) { input.value = q0; run(false); } else run(false);
  }).catch(function () {
    results.setAttribute('aria-busy', 'false'); if (window.LDBBusy) window.LDBBusy.stop();
    count.innerHTML = 'The list of forms could not be loaded. Check your connection and <button type="button" class="linkish" id="ff-retry">try again</button>.';
    var rb = document.getElementById('ff-retry'); if (rb) rb.addEventListener('click', function () { location.reload(); });
  });
})();
