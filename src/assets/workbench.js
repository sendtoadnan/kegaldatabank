// Legal Databank: command palette, reading history, pinned laws, collections (Workspace) and the Compare page.
// Everything personal is kept in this browser only (localStorage); nothing is sent anywhere.
(function () {
  'use strict';
  var BASE = document.body.dataset.base || '';
  var PAGE = document.body.dataset.page || '';
  var K = { pins: 'ldb-pins', cols: 'ldb-collections', hist: 'ldb-history', shelf: 'ldb-shelf', searches: 'ldb-searches', splits: 'ldb-splits', notes: 'ldb-notes', size: 'ldb-size', lang: 'ldb-lang' };

  function load(key, dflt) {
    try { var v = JSON.parse(localStorage.getItem(key) || 'null'); return v == null ? dflt : v; } catch (_) { return dflt; }
  }
  function save(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch (_) { /* private mode */ } }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function ago(ts) {
    var m = Math.round((Date.now() - ts) / 60000);
    if (m < 1) return 'just now';
    if (m < 60) return m + ' min ago';
    var h = Math.round(m / 60);
    if (h < 24) return h + ' h ago';
    var d = Math.round(h / 24);
    return d === 1 ? 'yesterday' : d + ' days ago';
  }
  var paletteData = null;
  function loadActs() {
    if (paletteData) return paletteData;
    paletteData = fetch(BASE + 'palette-index.json').then(function (r) { return r.json(); }).then(function (list) {
      lifeMap = {}; list.forEach(function (a) { lifeMap[a.id] = a; });
      document.dispatchEvent(new Event('ldb:life'));   // pinned laws, collections and history redraw with their tags
      return list;
    });
    return paletteData;
  }
  // Repealed (with its year) or Amended beside a law's name, from the palette index (the Inspector's data)
  var lifeMap = null;
  function lifeHtml(id) {
    var a = lifeMap && lifeMap[id]; if (!a) return '';
    if (a.st === 'repealed') return ' <span class="badge bad life-tag">Repealed' + (a.rd ? ' ' + esc(a.rd.slice(0, 4)) : '') + '</span>';
    return a.am ? ' <span class="badge soft life-tag">Amended</span>' : '';
  }
  function lifeText(a) { return a.st === 'repealed' ? ' (repealed' + (a.rd ? ' ' + a.rd.slice(0, 4) : '') + ')' : a.am ? ' (amended)' : ''; }
  function actUrl(id, anchor) { return BASE + 'acts/' + encodeURIComponent(id) + '/index.html' + (anchor ? '#' + encodeURIComponent(anchor) : ''); }
  var ID_OK = /^[a-z0-9][a-z0-9-]{0,120}$/;

  // header height for sticky offsets (it grows with text size, wrapping and Urdu)
  function setBar() { var t = $('.topbar'); if (t) document.documentElement.style.setProperty('--topbar-h', t.offsetHeight + 'px'); }
  setBar(); window.addEventListener('resize', setBar); window.addEventListener('load', setBar);

  // ---------- pins ----------
  function pins() { return load(K.pins, []); }
  function isPinned(id) { return pins().some(function (p) { return p.id === id; }); }
  function togglePin(id, title) {
    var list = pins(), on = list.some(function (p) { return p.id === id; });
    list = on ? list.filter(function (p) { return p.id !== id; }) : [{ id: id, title: title, ts: Date.now() }].concat(list);
    save(K.pins, list);
    return !on;
  }

  // ---------- reading history (instrument pages) ----------
  var layoutEl = $('.act-layout[data-act]');
  if (layoutEl) {
    var actId = layoutEl.dataset.act, actTitle = layoutEl.dataset.actTitle;
    var record = function (anchor, label) {
      var h = load(K.hist, []).filter(function (x) { return x.act !== actId; });
      h.unshift({ act: actId, title: actTitle, anchor: anchor || '', label: label || '', ts: Date.now() });
      save(K.hist, h.slice(0, 20));
    };
    record(location.hash.slice(1), '');
    var timer = null;
    window.addEventListener('scroll', function () {
      clearTimeout(timer);
      timer = setTimeout(function () {
        var provs = $$('.provision');
        for (var i = 0; i < provs.length; i++) {
          if (provs[i].getBoundingClientRect().bottom > 110) {
            record(provs[i].id, (provs[i].dataset.no ? layoutEl.dataset.unit + ' ' + provs[i].dataset.no : provs[i].dataset.title) || '');
            break;
          }
        }
      }, 900);
    }, { passive: true });

    var pinBtn = $('#pin-act');
    if (pinBtn) {
      var sync = function () { var on = isPinned(actId); pinBtn.setAttribute('aria-pressed', on ? 'true' : 'false'); pinBtn.textContent = on ? 'Pinned' : 'Pin'; };
      sync();
      pinBtn.addEventListener('click', function () { togglePin(actId, actTitle); sync(); });
    }
    // reader tabs follow the section being read
    var tabs = $$('.reader-tabs a');
    // only tabs that point within this page ("#schedules") follow the reading position; the Notifications tab is a link to
    // another page, and Netlify rewrites it to "/acts/<id>/notifications", which is not a selector: reading it as one
    // threw and stopped the rest of this script on every law page with that tab (Expand all, folds, position chip)
    var targets = tabs.map(function (a) { var h = a.getAttribute('href') || ''; if (h.charAt(0) !== '#' || h === '#related' || h === '#about') return null; try { return document.getElementById(decodeURIComponent(h.slice(1))); } catch (e) { return null; } }); // the Related panel is always beside the text
    var setTab = function () {
      var cur = 0, best = -1e9;
      targets.forEach(function (t, i) { if (!t) return; var top = t.getBoundingClientRect().top; if (top <= 150 && top > best) { best = top; cur = i; } });
      tabs.forEach(function (a, i) { a.classList.toggle('on', i === cur); if (i === cur) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); });
    };
    window.addEventListener('scroll', setTab, { passive: true });
  }

  // ---------- home: continue reading ----------
  var cont = $('#continue-reading');
  if (cont) {
    var hist = load(K.hist, []).slice(0, 4);
    if (hist.length) {
      cont.hidden = false;
      cont.innerHTML = '<h2>Continue reading</h2><ul>' + hist.map(function (h) {
        return '<li><a href="' + actUrl(h.act, h.anchor) + '">' + esc(h.title) + (h.label ? ' · ' + esc(h.label) : '') + '</a> <span class="muted small">' + ago(h.ts) + '</span></li>';
      }).join('') + '</ul>';
    }
  }

  // ---------- command palette ----------
  var pal = null, palInput, palList, palSel = 0, palItems = [], lastFocus = null;
  function buildPalette() {
    pal = document.createElement('div');
    pal.className = 'pal';
    pal.innerHTML = '<div class="pal-box" role="dialog" aria-modal="true" aria-label="Search or jump to"><input type="text" id="pal-q" role="combobox" aria-expanded="true" aria-controls="pal-list" aria-autocomplete="list" placeholder="Search laws, or jump: s 162 CA 2017" autocomplete="off" aria-label="Search or jump to"><ul class="pal-list" id="pal-list" role="listbox" aria-label="Results"></ul><div class="pal-foot"><span><kbd>↑</kbd> <kbd>↓</kbd> move</span><span><kbd>Enter</kbd> open</span><span><kbd>Esc</kbd> close</span></div></div>';
    document.body.appendChild(pal);
    palInput = $('#pal-q', pal); palList = $('.pal-list', pal);
    pal.addEventListener('mousedown', function (e) { if (e.target === pal) closePalette(); });
    palInput.addEventListener('input', renderPalette);
    if (window.LDBSuggest) window.LDBSuggest.ghost(palInput, { tab: false });
    palInput.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') { palSel = Math.min(palItems.length - 1, palSel + 1); markSel(); e.preventDefault(); }
      else if (e.key === 'ArrowUp') { palSel = Math.max(0, palSel - 1); markSel(); e.preventDefault(); }
      else if (e.key === 'Enter') { if (palItems[palSel]) location.href = palItems[palSel].href; e.preventDefault(); }
      else if (e.key === 'Escape') { closePalette(); }
      else if (e.key === 'Tab') { e.preventDefault(); palSel = Math.max(0, Math.min(palItems.length - 1, palSel + (e.shiftKey ? -1 : 1))); markSel(); }
    });
  }
  function markSel() {
    $$('li[role=option]', palList).forEach(function (li) { var on = +li.dataset.i === palSel; li.classList.toggle('sel', on); li.setAttribute('aria-selected', on ? 'true' : 'false'); li.id = 'pal-o' + li.dataset.i; if (on) palInput.setAttribute('aria-activedescendant', li.id); });
    var s = $('li.sel', palList); if (s && s.scrollIntoView) s.scrollIntoView({ block: 'nearest' });
  }
  function renderPalette() {
    var q = palInput.value.trim();
    // the list of laws loads once; if that takes more than 0.3 s, the box shows a spinner and a "Searching…" row
    var ready = false, box = palInput.parentNode;
    var slow = setTimeout(function () {
      if (ready) return;
      box.classList.add('pal-busy');
      palList.innerHTML = '<li class="pal-state" role="presentation"><span class="ldb-spin" aria-hidden="true"></span> Searching\u2026</li>';
      palList.setAttribute('aria-busy', 'true');
    }, 300);
    loadActs().catch(function () {
      ready = true; clearTimeout(slow); box.classList.remove('pal-busy'); palList.removeAttribute('aria-busy'); paletteData = null;
      palList.innerHTML = '<li class="pal-state" role="presentation">The list of laws could not be loaded. Check your connection and type again, or press Enter to search.</li>';
      return null;
    }).then(function (acts) {
      if (!acts) return;
      function paint(extra, again) {
      if (palInput.value.trim() !== q) return;   // a newer search is already showing
      ready = true; clearTimeout(slow); box.classList.remove('pal-busy'); palList.removeAttribute('aria-busy');
      var out = [], words = q.toLowerCase().split(/\s+/).filter(Boolean);
      if (!q) {
        load(K.hist, []).slice(0, 5).forEach(function (h) { out.push({ head: 'Recent', t: h.title, s: h.label || '', href: actUrl(h.act, h.anchor) }); });
        pins().slice(0, 5).forEach(function (p) { out.push({ head: 'Pinned', t: p.title, s: '', href: actUrl(p.id) }); });
        load(K.searches, []).slice(0, 3).forEach(function (x) { out.push({ head: 'Saved searches', t: x.name, s: '', href: BASE + 'search.html' + x.qs }); });
        [['Workspace', 'workspace.html'], ['Compare two laws', 'compare.html'], ['Find a form', 'forms.html'], ['Weekly digest', 'digest.html'], ['FBR jurisdiction finder', 'fbr-jurisdiction.html'], ['Notifications', 'notifications.html'], ['Index by subject', 'contents.html'], ['Jurisdiction', 'jurisdictions.html'], ['Search', 'search.html']].forEach(function (g) { out.push({ head: 'Go to', t: g[0], s: '', href: BASE + g[1] }); });
      } else {
        var hits = acts.filter(function (a) { var hay = (a.t + ' ' + a.n + ' ' + a.k).toLowerCase(); return words.every(function (w) { return hay.indexOf(w) >= 0; }); });
        hits.sort(function (a, b) { return (b.t.toLowerCase().indexOf(words[0]) === 0) - (a.t.toLowerCase().indexOf(words[0]) === 0) || (a.st === 'repealed') - (b.st === 'repealed'); });
        hits.slice(0, 7).forEach(function (a) { out.push({ head: 'Laws and rules', t: a.t, s: (a.st === 'repealed' ? 'Repealed' + (a.rd ? ' ' + a.rd.slice(0, 4) : '') : (a.am ? 'Amended · ' : '') + a.n) || '', href: actUrl(a.id) }); });
        if (extra) {
          extra.notifs.slice(0, 3).forEach(function (n) { out.push({ head: 'Notifications', t: (n.n ? n.n + ' \u2014 ' : '') + n.t, s: (n.d || ''), href: BASE + 'notifications.html?q=' + encodeURIComponent(n.n || n.t) }); });
          extra.secs.slice(0, 3).forEach(function (x) { out.push({ head: 'Sections', t: x.n + ' \u2014 ' + x.t, s: '', href: BASE + 'acts/' + x.a + '/index.html#' + x.an }); });
        }
        var jump = /^(s|sec|section|r|rule|reg|regulation)\.?\s*\d/i.test(q) ? 'Jump to ' : 'Search the text for ';
        out.push({ head: 'Search', t: jump + '“' + q + '”', s: '', href: BASE + 'search.html?q=' + encodeURIComponent(q) });
        out.push({ head: 'Search', t: 'Search by meaning: “' + q + '”', s: '', href: BASE + 'search.html?q=' + encodeURIComponent(q) + '&meaning=1' });
      }
      palItems = out; palSel = again ? Math.max(0, Math.min(palSel, out.length - 1)) : 0;
      var last = '';
      palList.innerHTML = out.map(function (o, i) {
        var h = o.head !== last ? '<li class="pal-head" role="presentation">' + esc(o.head) + '</li>' : '';
        last = o.head;
        return h + '<li role="option" data-i="' + i + '"><a href="' + esc(o.href) + '"><span>' + esc(o.t) + '</span><small>' + esc(o.s) + '</small></a></li>';
      }).join('');
      markSel();
      }
      paint(null, false);   // the laws, at once
      // notifications and section headings come from the suggestion data (fetched once); they are added when it arrives, without delaying the laws
      if (q && window.LDBSuggest) window.LDBSuggest.lookup(q).then(function (extra) { if (extra && (extra.notifs.length || extra.secs.length)) paint(extra, true); }, function () {});
    });
  }
  function openPalette() {
    if (!pal) buildPalette();
    lastFocus = document.activeElement;
    pal.classList.add('open'); palInput.value = ''; renderPalette(); palInput.focus();
    if (window.LDBSuggest && window.LDBSuggest.preload) window.LDBSuggest.preload();
  }
  function closePalette() { if (pal) { pal.classList.remove('open'); if (lastFocus && lastFocus.focus) lastFocus.focus(); } }
  var openBtn = $('#palette-open');
  if (openBtn) openBtn.addEventListener('click', function (e) { e.preventDefault(); openPalette(); });
  document.addEventListener('keydown', function (e) {
    if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) { e.preventDefault(); if (pal && pal.classList.contains('open')) closePalette(); else openPalette(); }
  });

  // ---------- workspace ----------
  if (PAGE === 'workspace') initWorkspace();
  function initWorkspace() {
    var cols = load(K.cols, []);
    function saveCols() { save(K.cols, cols); }
    function renderContinue() {
      var h = load(K.hist, []).slice(0, 8), el = $('#ws-continue');
      el.innerHTML = h.length ? h.map(function (x) { return '<li><a href="' + actUrl(x.act, x.anchor) + '">' + esc(x.title) + (x.label ? ' · ' + esc(x.label) : '') + '</a>' + lifeHtml(x.act) + '<span class="muted small">' + ago(x.ts) + '</span></li>'; }).join('') : '<li class="ws-empty">Nothing yet. Laws you open appear here, at the place you stopped reading.</li>';
    }
    function renderPins() {
      var p = pins(), el = $('#ws-pinned');
      el.innerHTML = p.length ? p.map(function (x) { return '<div class="pin"><a href="' + actUrl(x.id) + '">' + esc(x.title) + '</a>' + lifeHtml(x.id) + '<button type="button" data-unpin="' + esc(x.id) + '" aria-label="Unpin ' + esc(x.title) + '">×</button></div>'; }).join('') : '<p class="ws-empty">No pinned laws. Press <em>Pin</em> at the top of any law to keep it here.</p>';
      $$('[data-unpin]', el).forEach(function (b) { b.addEventListener('click', function () { save(K.pins, pins().filter(function (x) { return x.id !== b.dataset.unpin; })); renderPins(); renderCols(); }); });
    }
    function itemHtml(c, it, i) {
      var link = it.t === 'prov' ? actUrl(it.act, it.anchor) : actUrl(it.id);
      var label = it.t === 'prov' ? esc(it.unit + ' ' + it.no + ' — ' + it.title) + ' <span class="muted small">' + esc(it.actTitle) + '</span>' : esc(it.title);
      var tag = lifeHtml(it.t === 'prov' ? it.act : it.id);
      return '<div class="col-item"><a href="' + link + '">' + label + '</a>' + tag + '<button type="button" data-rm="' + c + ':' + i + '" aria-label="Remove from collection">×</button></div>';
    }
    // Add one or more sections of a law, rule or regulation to a collection: choose the law, then tick sections, filter them, or type numbers and ranges ("3, 7-9, 162")
    var picker = null;
    function parseRange(text, list) {   // list: [{no}] in the order printed; returns {idx: [positions], miss: [tokens not found]}
      var idx = [], miss = [];
      String(text).split(/[,;\n]+/).forEach(function (tok) {
        tok = tok.replace(/^\s*(sections?|rules?|regulations?|regs?|s|r)\.?\s+/i, '').trim(); if (!tok) return;
        var m = /^(.+?)\s*(?:-|\u2013|to)\s*(.+)$/i.exec(tok), a, b, i;
        function at(n) { n = n.trim().toLowerCase(); for (var k = 0; k < list.length; k++) if (String(list[k].no).toLowerCase() === n) return k; return -1; }
        if (m && (a = at(m[1])) > -1 && (b = at(m[2])) > -1) { for (i = Math.min(a, b); i <= Math.max(a, b); i++) idx.push(i); }
        else if ((a = at(tok)) > -1) idx.push(a);
        else miss.push(tok);
      });
      return { idx: idx, miss: miss };
    }
    function openPicker(ci, acts, preId, msg) {
      var host = $('#pick-' + ci), btn = $('[data-picksec="' + ci + '"]'); if (!host) return;
      var col = cols[ci], data = null, keep = msg || '';
      host.hidden = false; btn.setAttribute('aria-expanded', 'true');
      var lawOpts = '<option value="">Choose a law, rule or regulation\u2026</option>' + acts.filter(function (a) { return !a.pdf; }).map(function (a) { return '<option value="' + esc(a.id) + '"' + (a.id === preId ? ' selected' : '') + '>' + esc(a.t + lifeText(a)) + '</option>'; }).join('');
      host.innerHTML = '<fieldset class="pick-box"><legend>Add sections to \u201c' + esc(col.name) + '\u201d</legend>' +
        '<div class="pick-lbl"><label for="pick-find-' + ci + '">Find the law</label><input id="pick-find-' + ci + '" type="search" class="pick-find" placeholder="Type a name, number or short name: easy exit, AML, 1984" autocomplete="off"></div>' +
        '<label class="pick-lbl">Law <select class="pick-law" aria-label="Law, rule or regulation to take sections from">' + lawOpts + '</select></label>' +
        '<div class="pick-body" hidden><div class="col-tools"><input type="search" class="pick-f" aria-label="Search the sections by number or words" placeholder="Search by number or words" autocomplete="off"><label class="pick-txt-l"><input type="checkbox" class="pick-txt"> Also search inside the text</label><input type="text" class="pick-r" aria-label="Pick by number or range, for example 3, 7-9, 162" placeholder="Or type numbers: 3, 7-9, 162" autocomplete="off"><button type="button" class="btn-sm pick-rb">Tick these</button></div>' +
        '<div class="col-tools"><button type="button" class="btn-sm pick-all">Tick all shown</button><button type="button" class="btn-sm pick-none">Clear ticks</button><span class="muted small pick-shown" aria-live="polite"></span><span class="muted small pick-n"></span></div>' +
        '<div class="pick-list" role="group" aria-label="Sections"></div>' +
        '<div class="col-tools"><button type="button" class="btn pick-add" disabled>Add to collection</button><button type="button" class="btn-sm pick-close">Close</button></div></div>' +
        '<p class="muted small pick-msg" role="status" aria-live="polite">' + esc(msg || '') + '</p></fieldset>';
      var sel = $('.pick-law', host), body = $('.pick-body', host), list = $('.pick-list', host), f = $('.pick-f', host), r = $('.pick-r', host), n = $('.pick-n', host), shownEl = $('.pick-shown', host), txt = $('.pick-txt', host), find = $('.pick-find', host), add = $('.pick-add', host), say = $('.pick-msg', host);
      function boxes() { return $$('input[type=checkbox]:not(:disabled)', list); }
      function count() { var c = boxes().filter(function (b) { return b.checked; }).length; n.textContent = c ? c + ' ticked' : ''; add.disabled = !c; add.textContent = c ? 'Add ' + c + ' section' + (c === 1 ? '' : 's') + ' to collection' : 'Add to collection'; }
      function drawList() {
        var have = {}; col.items.forEach(function (it) { if (it.t === 'prov' && it.act === data.id) have[it.anchor] = 1; });
        list.innerHTML = data.p.map(function (x, i) {
          var done = have[x.anchor];
          return '<label class="pick-row" data-q="' + esc((x.no + ' ' + (x.title || '') + ' ' + (x.part || '')).toLowerCase()) + '"><input type="checkbox" value="' + i + '"' + (done ? ' checked disabled' : '') + '> <span class="pick-no">' + esc(x.no) + '</span> <span>' + esc(x.title || '(no heading)') + '</span><span class="pick-snip muted small" hidden></span>' + (done ? ' <span class="muted small">already in this collection</span>' : '') + '</label>';
        }).join('');
        count();
      }
      function load(id) {
        body.hidden = true; list.innerHTML = ''; if (!id) { picker = { ci: ci }; return; }
        picker = { ci: ci, id: id }; say.textContent = keep || 'Loading the sections\u2026';
        fetch(BASE + 'text/' + id + '.json').then(function (res) { if (!res.ok) throw new Error(res.status); return res.json(); }).then(function (d) {
          if (picker && picker.id !== id) return;
          data = d; say.textContent = keep || d.p.length + ' ' + d.unit.toLowerCase() + (d.p.length === 1 ? '' : 's') + ' in ' + d.title + '.'; keep = ''; body.hidden = false; drawList(); if (!say.textContent || !/^Added/.test(say.textContent)) f.focus();
        }).catch(function () { say.textContent = 'The sections of this law could not be loaded. Check your connection and choose it again.'; });
      }
      sel.addEventListener('change', function () { load(sel.value); });
      // search: numbers and headings, and (when ticked) the words inside each section's text, with the matching words shown in context
      function applyFilter() {
        if (!data) return;
        var words = f.value.trim().toLowerCase().split(/\s+/).filter(Boolean), inText = txt.checked, rows = $$('.pick-row', list), shown = 0;
        rows.forEach(function (row, i) {
          var x = data.p[i], snip = $('.pick-snip', row), ok = words.every(function (w) { return row.dataset.q.indexOf(w) > -1; });
          snip.hidden = true; snip.textContent = '';
          if (!ok && inText && words.length) {
            x.lc = x.lc || String(x.text || '').toLowerCase().replace(/\s+/g, ' ');
            ok = words.every(function (w) { return x.lc.indexOf(w) > -1; });
            if (ok) { var at = x.lc.indexOf(words[0]), from = Math.max(0, at - 40); snip.textContent = '\u2026' + x.lc.slice(from, at + 70).trim() + '\u2026'; snip.hidden = false; }
          }
          row.hidden = !ok; if (ok) shown++;
        });
        shownEl.textContent = words.length ? shown + ' of ' + rows.length + ' match' + (shown === 1 ? 'es' : '') : '';
        if (words.length && !shown && !inText) shownEl.textContent += ' \u2014 try \u201cAlso search inside the text\u201d';
      }
      f.addEventListener('input', applyFilter); txt.addEventListener('change', applyFilter);
      // find the law by typing (the list below stays as it was): suggestions complete from the library's names
      (function (fn) { if (window.LDBSuggest) fn(window.LDBSuggest); else (window.LDBSuggestQ = window.LDBSuggestQ || []).push(fn); })(function (S) {
        var items = acts.filter(function (a) { return !a.pdf; }).map(function (a) { return { t: a.t, s: lifeText(a).replace(/[()]/g, '').trim(), id: a.id }; });
        S.attachLocal(find, { items: function () { return items; }, pick: function (it) { sel.value = it.id; load(it.id); find.value = ''; } });
      });
      list.addEventListener('change', count);
      $('.pick-all', host).addEventListener('click', function () { $$('.pick-row:not([hidden]) input:not(:disabled)', list).forEach(function (b) { b.checked = true; }); count(); });
      $('.pick-none', host).addEventListener('click', function () { boxes().forEach(function (b) { b.checked = false; }); count(); });
      function tick() {
        var res = parseRange(r.value, data.p), cb = $$('input[type=checkbox]', list);
        f.value = ''; applyFilter();
        res.idx.forEach(function (i) { if (!cb[i].disabled) cb[i].checked = true; });
        count(); say.textContent = (res.idx.length ? res.idx.length + ' ticked. ' : '') + (res.miss.length ? 'Not found in this law: ' + res.miss.join(', ') + '.' : '');
      }
      $('.pick-rb', host).addEventListener('click', tick);
      r.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); tick(); } });
      add.addEventListener('click', function () {
        var chosen = boxes().filter(function (b) { return b.checked; }), unit = data.unit;
        chosen.forEach(function (b) { var x = data.p[+b.value]; col.items.push({ t: 'prov', act: data.id, anchor: x.anchor, no: x.no, unit: unit, title: x.title || '', actTitle: data.title }); });
        saveCols(); picker = { ci: ci, id: data.id, msg: 'Added ' + chosen.length + ' ' + unit.toLowerCase() + (chosen.length === 1 ? '' : 's') + ' of ' + data.title + '. Choose more, or close.' };
        renderCols();
      });
      $('.pick-close', host).addEventListener('click', function () { picker = null; host.hidden = true; btn.setAttribute('aria-expanded', 'false'); btn.focus(); });
      if (preId) load(preId); else sel.focus();
    }
    function renderCols() {
      var el = $('#ws-collections'); renderSide();
      if (!cols.length) { el.innerHTML = '<p class="ws-empty">Collections group laws and provisions for a matter, with a private note. Create one to start.</p>'; return; }
      var shelf = load(K.shelf, []);
      loadActs().then(function (acts) {
        el.innerHTML = cols.map(function (c, ci) {
          var opts = '<option value="">Add a law…</option>' + acts.map(function (a) { return '<option value="a:' + esc(a.id) + '">' + esc(a.t) + '</option>'; }).join('');
          var sopts = shelf.length ? '<select data-addprov="' + ci + '" aria-label="Add a saved provision"><option value="">Add a saved provision…</option>' + shelf.map(function (s, si) { return '<option value="' + si + '">' + esc(s.unit + ' ' + s.no + ' — ' + s.title + ' (' + s.actTitle + ')') + '</option>'; }).join('') + '</select>' : '';
          return '<details class="col" open id="col-' + ci + '" data-ci="' + ci + '"><summary>' + esc(c.name) + ' <span class="muted small">' + c.items.length + ' item' + (c.items.length === 1 ? '' : 's') + '</span></summary><div class="col-body">' +
            (c.items.length ? c.items.map(function (it, i) { return itemHtml(ci, it, i); }).join('') : '<p class="ws-empty">Empty.</p>') +
            '<div class="col-tools"><select data-addact="' + ci + '" aria-label="Add a law">' + opts + '</select><button type="button" class="btn-sm" data-picksec="' + ci + '" aria-expanded="false" aria-controls="pick-' + ci + '">Add sections of a law…</button>' + sopts + '</div><div class="col-pick" id="pick-' + ci + '" hidden></div>' +
            '<label class="sr-only" for="note-' + ci + '">Private note</label><textarea id="note-' + ci + '" data-note="' + ci + '" placeholder="Private note for this collection">' + esc(c.note || '') + '</textarea>' +
            '<div class="col-tools"><input type="text" value="' + esc(c.name) + '" data-name="' + ci + '" aria-label="Collection name"><button type="button" class="btn-sm" data-rename="' + ci + '">Rename</button><button type="button" class="btn-sm" data-cmp="' + ci + '">Compare first two laws</button><button type="button" class="btn-sm" data-del="' + ci + '">Delete collection</button></div></div></details>';
        }).join('');
        $$('[data-rm]', el).forEach(function (b) { b.addEventListener('click', function () { var p = b.dataset.rm.split(':'); cols[+p[0]].items.splice(+p[1], 1); saveCols(); renderCols(); }); });
        $$('[data-addact]', el).forEach(function (s) { s.addEventListener('change', function () { if (!s.value) return; var id = s.value.slice(2), a = acts.filter(function (x) { return x.id === id; })[0]; cols[+s.dataset.addact].items.push({ t: 'act', id: id, title: a.t }); saveCols(); renderCols(); }); });
        $$('[data-addprov]', el).forEach(function (s) { s.addEventListener('change', function () { if (s.value === '') return; var sh = shelf[+s.value]; cols[+s.dataset.addprov].items.push({ t: 'prov', act: sh.act, anchor: sh.anchor, no: sh.no, unit: sh.unit, title: sh.title, actTitle: sh.actTitle }); saveCols(); renderCols(); }); });
        $$('[data-picksec]', el).forEach(function (b) { b.addEventListener('click', function () { var ci = +b.dataset.picksec; if (!$('#pick-' + ci).hidden) { picker = null; $('#pick-' + ci).hidden = true; b.setAttribute('aria-expanded', 'false'); } else { picker = { ci: ci }; openPicker(ci, acts); } }); });
        if (picker && cols[picker.ci]) openPicker(picker.ci, acts, picker.id, picker.msg);
        $$('[data-note]', el).forEach(function (t) { t.addEventListener('input', function () { cols[+t.dataset.note].note = t.value; saveCols(); }); });
        $$('[data-rename]', el).forEach(function (b) { b.addEventListener('click', function () { var v = $('[data-name="' + b.dataset.rename + '"]', el).value.trim(); if (v) { cols[+b.dataset.rename].name = v; saveCols(); renderCols(); } }); });
        $$('[data-del]', el).forEach(function (b) { b.addEventListener('click', function () { if (b.dataset.sure) { cols.splice(+b.dataset.del, 1); saveCols(); renderCols(); } else { b.dataset.sure = '1'; b.textContent = 'Click again to delete'; } }); });
        $$('[data-cmp]', el).forEach(function (b) { b.addEventListener('click', function () { var ids = cols[+b.dataset.cmp].items.filter(function (i) { return i.t === 'act'; }).map(function (i) { return i.id; }); if (ids.length < 2) { b.textContent = 'Add two laws first'; return; } location.href = BASE + 'compare.html?a=' + ids[0] + '&b=' + ids[1]; }); });
      });
    }
    $('#col-new').addEventListener('click', function () {
      if ($('#col-form')) return;
      var f = document.createElement('form'); f.id = 'col-form'; f.className = 'col-tools';
      f.innerHTML = '<label class="sr-only" for="col-name">Collection name</label><input id="col-name" type="text" placeholder="Name, e.g. Company incorporation" required><button class="btn-sm" type="submit">Create</button>';
      $('#ws-collections').insertAdjacentElement('beforebegin', f); $('#col-name').focus();
      f.addEventListener('submit', function (e) { e.preventDefault(); var v = $('#col-name').value.trim(); if (!v) return; cols.unshift({ name: v, note: '', items: [], ts: Date.now() }); saveCols(); f.remove(); renderCols(); });
    });
    $('#ws-export').addEventListener('click', function () {
      var data = { v: 1, exported: new Date().toISOString(), pins: pins(), collections: cols, history: load(K.hist, []), shelf: load(K.shelf, []), searches: load(K.searches, []) };
      var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' })); a.download = 'legal-databank-workspace.json'; a.click();
    });
    $('#ws-import').addEventListener('change', function (e) {
      var f = e.target.files[0]; if (!f) return;
      f.text().then(function (t) {
        var d = JSON.parse(t); if (!d || d.v !== 1) throw new Error('not a workspace file');
        var str = function (v, n) { return typeof v === 'string' ? v.slice(0, n || 300) : ''; };
        d.pins = (Array.isArray(d.pins) ? d.pins : []).filter(function (x) { return x && ID_OK.test(x.id); }).map(function (x) { return { id: x.id, title: str(x.title), ts: +x.ts || Date.now() }; });
        d.collections = (Array.isArray(d.collections) ? d.collections : []).slice(0, 100).map(function (c) {
          return { name: str(c && c.name, 120) || 'Collection', note: str(c && c.note, 20000), ts: +(c && c.ts) || Date.now(), items: (Array.isArray(c && c.items) ? c.items : []).slice(0, 500).filter(function (it) { return it && (it.t === 'prov' ? ID_OK.test(it.act) : ID_OK.test(it.id)); }).map(function (it) { return it.t === 'prov' ? { t: 'prov', act: it.act, anchor: str(it.anchor, 120), no: str(it.no, 40), unit: str(it.unit, 40), title: str(it.title), actTitle: str(it.actTitle) } : { t: 'act', id: it.id, title: str(it.title) }; }) };
        });
        d.shelf = (Array.isArray(d.shelf) ? d.shelf : []).filter(function (x) { return x && ID_OK.test(x.act); }).map(function (x) { return { act: x.act, anchor: str(x.anchor, 120), no: str(x.no, 40), unit: str(x.unit, 40), title: str(x.title), actTitle: str(x.actTitle), cite: str(x.cite, 600) }; });
        d.searches = (Array.isArray(d.searches) ? d.searches : []).filter(function (x) { return x && typeof x.qs === 'string' && /^\?[A-Za-z0-9_=&%+.~*'()!,:;@$-]*$/.test(x.qs); }).map(function (x) { return { name: str(x.name, 200), qs: x.qs.slice(0, 600), ts: +x.ts || Date.now() }; });
        var merge = function (cur, inc, key) { var seen = {}; return (cur || []).concat(inc || []).filter(function (x) { var k = key(x); if (seen[k]) return false; seen[k] = 1; return true; }); };
        save(K.pins, merge(pins(), d.pins, function (x) { return x.id; }));
        cols = merge(cols, d.collections, function (x) { return x.name + x.ts; }); saveCols();
        save(K.shelf, merge(load(K.shelf, []), d.shelf, function (x) { return x.act + '#' + x.no; }));
        save(K.searches, merge(load(K.searches, []), d.searches, function (x) { return x.qs; }));
        renderContinue(); renderPins(); renderCols(); location.reload();
      }).catch(function () { alert('That file is not a Legal Databank workspace export.'); });
    });
    var hr = new Date().getHours(), gr = $('#ws-greet'); if (gr) gr.textContent = hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening';
    function renderSide() {
      var el = $('#side-cols'); if (!el) return;
      el.innerHTML = cols.length ? cols.map(function (c, i) { return '<li><a href="#col-' + i + '">' + esc(c.name) + ' <span class="muted small">' + c.items.length + '</span></a></li>'; }).join('') : '<li class="muted small">None yet</li>';
    }
    function renderSplits() {
      var el = $('#ws-splits'); if (!el) return; var list = load(K.splits, []).slice(0, 5);
      loadActs().then(function (acts) {
        var t = function (id) { var a = acts.filter(function (x) { return x.id === id; })[0]; return a ? a.t : id; };
        el.innerHTML = list.length ? list.map(function (x) { return '<li><a href="' + BASE + 'compare.html?a=' + encodeURIComponent(x.a) + '&b=' + encodeURIComponent(x.b) + '">' + esc(t(x.a)) + ' ⇄ ' + esc(t(x.b)) + '</a><span class="muted small">' + ago(x.ts) + '</span></li>'; }).join('') : '<li class="ws-empty">No split readers yet. Open two laws side by side to see them here.</li>';
      });
    }
    renderContinue(); renderPins(); renderCols(); renderSearches($('#ws-searches')); renderSide(); renderSplits();
    document.addEventListener('ldb:life', function () { renderContinue(); renderPins(); renderCols(); });
    loadActs();
    var offBtn = $('#ws-offline');
    if (offBtn) offBtn.addEventListener('click', function () {
      var urls = []; pins().forEach(function (p) { urls.push('acts/' + p.id + '/index.html', 'text/' + p.id + '.json'); });
      cols.forEach(function (c) { c.items.forEach(function (it) { var id = it.t === 'act' ? it.id : it.act; urls.push('acts/' + id + '/index.html', 'text/' + id + '.json'); }); });
      keepOffline(urls, $('#ws-offline-status'));
    });
  }

  // ---------- compare ----------
  if (PAGE === 'compare') initCompare();
  function initCompare() {
    var selA = $('#cmp-a'), selB = $('#cmp-b'), note = $('#cmp-note'), sync = $('#cmp-sync'), diffBox = $('#cmp-diff');
    var panes = { a: $('#pane-a'), b: $('#pane-b') };
    var state = { a: null, b: null, pairs: [], map: { a: {}, b: {} }, lock: 0 };
    var params = new URLSearchParams(location.search), textCache = {}, headCache = {};
    // start downloading the two texts at once, in parallel with the law list and the matched-section table
    (function () { var a0 = params.get('a') || 'companies-act-2017', b0 = params.get('b') || (a0 === 'companies-act-2017' ? 'companies-ordinance-1984' : ''); if (/^[a-z0-9-]+$/.test(a0)) { fetchHead(a0).catch(function () {}); fetchText(a0).catch(function () {}); } if (/^[a-z0-9-]+$/.test(b0)) { fetchHead(b0).catch(function () {}); fetchText(b0).catch(function () {}); } })();
    Promise.all([loadActs(), fetch(BASE + 'comparison/pairs.json').then(function (r) { return r.json(); })]).then(function (r) {
      actList = r[0]; var acts = r[0].filter(function (a) { return !a.pdf; }); state.pairs = r[1];
      var opts = acts.map(function (a) { return '<option value="' + esc(a.id) + '">' + esc(a.t + lifeText(a)) + '</option>'; }).join('');
      selA.innerHTML = opts; selB.innerHTML = opts;
      selA.value = params.get('a') || 'companies-act-2017'; selB.value = params.get('b') || (selA.value === 'companies-act-2017' ? 'companies-ordinance-1984' : acts[1].id);
      if (!selA.value) selA.selectedIndex = 0; if (!selB.value) selB.selectedIndex = 1;
      selA.addEventListener('change', go); selB.addEventListener('change', go);
      if (params.get('sync') === '0') sync.checked = false;
      sync.addEventListener('change', saveUrl);
      // find a law by typing, on each side (the lists stay as they were)
      [[selA, 'left'], [selB, 'right']].forEach(function (pr) {
        var sel = pr[0], inp = document.createElement('input');
        inp.type = 'search'; inp.className = 'cmp-find'; inp.placeholder = 'Find a law for the ' + pr[1] + ' side'; inp.setAttribute('aria-label', 'Find a law for the ' + pr[1] + ' side'); inp.autocomplete = 'off';
        sel.closest('label').insertAdjacentElement('afterend', inp);
        (function (fn) { if (window.LDBSuggest) fn(window.LDBSuggest); else (window.LDBSuggestQ = window.LDBSuggestQ || []).push(fn); })(function (S) {
          var items = acts.map(function (a) { return { t: a.t, s: lifeText(a).replace(/[()]/g, '').trim(), id: a.id }; });
          S.attachLocal(inp, { items: function () { return items; }, pick: function (it) { sel.value = it.id; inp.value = ''; go(); } });
        });
      });
      // step through the matched sections, from the buttons or the [ and ] keys
      var nav = document.createElement('p'); nav.className = 'cmp-nav small';
      nav.innerHTML = '<button type="button" class="btn-sm" id="cmp-prev" title="Previous matched section ([)">\u2191 Previous match</button> <button type="button" class="btn-sm" id="cmp-next" title="Next matched section (])">\u2193 Next match</button> <span class="muted" id="cmp-nav-msg" role="status" aria-live="polite">Keys: [ and ] step through matched sections.</span>';
      note.insertAdjacentElement('afterend', nav);
      $('#cmp-prev').addEventListener('click', function () { stepMatch(-1); }); $('#cmp-next').addEventListener('click', function () { stepMatch(1); });
      document.addEventListener('keydown', function (e) { var t = e.target.tagName; if (e.ctrlKey || e.metaKey || e.altKey || /INPUT|TEXTAREA|SELECT/.test(t) || e.target.isContentEditable) return; if (e.key === ']') stepMatch(1); else if (e.key === '[') stepMatch(-1); });
      var life = document.createElement('p'); life.id = 'cmp-life'; life.className = 'cmp-life small'; life.setAttribute('role', 'note'); note.insertAdjacentElement('beforebegin', life);
      $('#cmp-swap').addEventListener('click', function () { var t = selA.value; selA.value = selB.value; selB.value = t; go(); });
      diffBox.addEventListener('change', function () { renderAll(); saveUrl(); });
      $('#cmp-offline').addEventListener('click', function () { keepOffline(['compare.html', 'palette-index.json', 'comparison/pairs.json', 'text/' + selA.value + '.json', 'text/' + selB.value + '.json', 'acts/' + selA.value + '/index.html', 'acts/' + selB.value + '/index.html'], $('#cmp-offline-status')); });
      go();
    });

    var actList = [];
    function recordSplit() {
      var l = load(K.splits, []).filter(function (x) { return !(x.a === selA.value && x.b === selB.value); });
      l.unshift({ a: selA.value, b: selB.value, ts: Date.now() }); save(K.splits, l.slice(0, 8));
    }
    function renderTabs() {
      var el = $('#cmp-tabs'); if (!el) return;
      var t = function (id) { var a = actList.filter(function (x) { return x.id === id; })[0]; return a ? a.t.replace(/,?\s*\d{4}$/, '') : id; };
      el.innerHTML = load(K.splits, []).slice(0, 6).map(function (x) { var on = x.a === selA.value && x.b === selB.value; return '<button type="button" class="cmp-tab" data-a="' + esc(x.a) + '" data-b="' + esc(x.b) + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + esc(t(x.a)) + ' ⇄ ' + esc(t(x.b)) + '</button>'; }).join('');
      $$('.cmp-tab', el).forEach(function (b) { b.addEventListener('click', function () { selA.value = b.dataset.a; selB.value = b.dataset.b; go(); }); });
    }
    function citeOf(side, s) { return state[side].title + ', ' + state[side].unit + ' ' + s.no; }
    function inspect(side, key) {
      var data = state[side], other = side === 'a' ? 'b' : 'a', s = data.p.filter(function (x) { return x.key === key; })[0], box = $('#insp-body'); if (!s || !box) return;
      mark(side, $('.cmp-sec[data-key="' + String(key).replace(/"/g, '\\"') + '"]', panes[side]));
      var m = state.map[side][key], oData = state[other];
      var matched = m && m.to.length ? m.to.map(function (k) { var o = oData.p.filter(function (x) { return x.key === k; })[0]; return o ? '<li><a href="#" data-jump="' + esc(k) + '">' + esc(oData.unit + ' ' + o.no + ' ' + o.title) + '</a></li>' : ''; }).join('') : '';
      var nk = data.id + '#' + key, notes = load(K.notes, {});
      box.innerHTML = '<h3>' + esc(data.unit + ' ' + s.no) + '</h3><p>' + esc(s.title || '') + '</p><p class="muted small">' + esc(data.title) + '<br>' + (data.status === 'repealed' ? 'Repealed' : 'In force') + (data.verified ? ' · checked' : ' · not yet checked by a person') + '</p>' +
        '<h4>Matching in ' + esc(oData.title) + '</h4>' + (matched ? '<ul>' + matched + '</ul><p class="muted small">' + (m.src === 'probable' ? 'Probable match, found by subject: confirm.' : 'Found automatically: a lead to confirm.') + '</p>' : '<p class="muted small">No matching ' + esc(oData.unit.toLowerCase()) + ' found.</p>') +
        '<div class="col-tools"><a class="btn-sm" href="' + actUrl(data.id, s.anchor) + '">Open in the law</a><button type="button" class="btn-sm" data-cite>Copy citation</button><button type="button" class="btn-sm" data-shelf>Save to shelf</button></div><p class="muted small" id="insp-msg" aria-live="polite"></p>' +
        '<label for="insp-note" class="muted small">Private note on this ' + esc(data.unit.toLowerCase()) + '</label><textarea id="insp-note" placeholder="Your note">' + esc(notes[nk] || '') + '</textarea>';
      $('#insp-note', box).addEventListener('input', function (e) { var n = load(K.notes, {}); n[nk] = e.target.value.slice(0, 5000); save(K.notes, n); });
      $('[data-cite]', box).addEventListener('click', function () { if (navigator.clipboard) navigator.clipboard.writeText(citeOf(side, s)); $('#insp-msg').textContent = 'Citation copied.'; });
      $('[data-shelf]', box).addEventListener('click', function () {
        var shelf = load(K.shelf, []); if (!shelf.some(function (x) { return x.act === data.id && x.no === s.no; })) shelf.unshift({ act: data.id, anchor: s.anchor, no: s.no, unit: data.unit, title: s.title, actTitle: data.title, cite: citeOf(side, s) });
        save(K.shelf, shelf); $('#insp-msg').textContent = 'Saved to your shelf.';
      });
      $$('[data-jump]', box).forEach(function (a) { a.addEventListener('click', function (e) { e.preventDefault(); ensureAll(); var t = $('.cmp-sec[data-key="' + a.dataset.jump.replace(/"/g, '\\"') + '"]', panes[other]); if (t) { state.lock = 0; scrollTo(other, t); mark(other, t); } }); });
    }
    function fetchHead(id) { return headCache[id] || (headCache[id] = fetch(BASE + 'text/' + id + '.head.json').then(function (r) { if (!r.ok) throw new Error('head'); return r.json(); })); }
    function fetchText(id) { return textCache[id] || (textCache[id] = fetch(BASE + 'text/' + id + '.json').then(function (r) { return r.json(); })); }
    function saveUrl() { var q = '?a=' + selA.value + '&b=' + selB.value + (diffBox.checked || (!state.diffRestored && params.get('diff') === '1') ? '&diff=1' : '') + (sync.checked ? '' : '&sync=0'); try { history.replaceState(null, '', q); } catch (e) {} }
    // what each side is: repealed, amended, replaced by the other
    function lifeNote() {
      var el = $('#cmp-life'); if (!el || !lifeMap) return;
      var A = lifeMap[selA.value], B = lifeMap[selB.value], out = [];
      function d(x) { return x ? new Date(x + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : ''; }
      function one(X, side, O) {
        if (!X || X.st !== 'repealed') return '';
        var rep = X.rb && lifeMap[X.rb];
        return '<strong>' + esc(X.t) + '</strong> (' + side + ') was repealed' + (X.rd ? ' on ' + esc(d(X.rd)) : '') + (rep ? ' and replaced by <strong>' + esc(rep.t) + '</strong>' + (O && O.id === X.rb ? ', the law on the other side' : '') : '') + '. Read it for the period before that.';
      }
      out.push(one(A, 'left', B), one(B, 'right', A));
      el.innerHTML = out.filter(Boolean).join('<br>'); el.hidden = !el.innerHTML;
    }
    function stepMatch(dir) {
      var data = state.a, msg = $('#cmp-nav-msg'); if (!data || !Object.keys(state.map.a || {}).length) { if (msg) msg.textContent = 'These two laws have no matched sections.'; return; }
      ensureAll();
      var keys = data.p.map(function (x) { return x.key; }), cur = topKey('a'), i = cur ? keys.indexOf(cur.dataset.key) : -1, k;
      for (k = i + dir; k >= 0 && k < keys.length; k += dir) if (state.map.a[keys[k]]) break;
      if (k < 0 || k >= keys.length) { if (msg) msg.textContent = dir > 0 ? 'No later matched section.' : 'No earlier matched section.'; return; }
      var el = $('.cmp-sec[data-key="' + String(keys[k]).replace(/"/g, '\\"') + '"]', panes.a); if (!el) return;
      state.lock = 0; scrollTo('a', el); inspect('a', keys[k]);
      if (msg) msg.textContent = (data.unit || 'Section') + ' ' + data.p[k].no + ' and its match.';
    }
    function go() {
      saveUrl(); lifeNote();
      (function (m) { if (m) m.textContent = 'Keys: [ and ] step through matched sections.'; })($('#cmp-nav-msg'));
      note.textContent = 'Loading…';
      // first screenful of both texts at once, then the whole texts
      var want = selA.value + '|' + selB.value, drawnFull = false, headDrawn = false;
      Promise.all([fetchHead(selA.value), fetchHead(selB.value)]).then(function (h) {
        if (drawnFull || want !== selA.value + '|' + selB.value) return;
        state.a = h[0]; state.b = h[1]; buildMap(); renderAll(); headDrawn = true; note.textContent = 'Loading the rest of both texts…';
      }).catch(function () {});
      Promise.all([fetchText(selA.value), fetchText(selB.value)]).then(function (r) {
        if (want !== selA.value + '|' + selB.value) return;
        drawnFull = true;
        state.a = r[0]; state.b = r[1]; buildMap(); renderAll(headDrawn);
        var mapped = Object.keys(state.map.a).length;
        diffBox.disabled = !mapped; if (!mapped) diffBox.checked = false;
        if (mapped && params.get('diff') === '1' && !state.diffRestored) { state.diffRestored = 1; diffBox.checked = true; renderAll(true); }
        recordSplit(); renderTabs();
        var wantSec = params.get('sec'); if (wantSec && !state.jumped) { state.jumped = 1; ensureAll(); var el = $('.cmp-sec[data-key="' + wantSec.replace(/"/g, '\\"') + '"]', panes.a); if (el) { setTimeout(function () { state.lock = 0; scrollTo('a', el); inspect('a', wantSec); }, 200); } }
        $('#cmp-prev').disabled = $('#cmp-next').disabled = !mapped;
        note.textContent = mapped ? 'Matched sections: choose or scroll to a section on either side and the other follows. Matches are found automatically; confirm before relying on them.' : 'These two laws have no section matches, so each side scrolls on its own (or in proportion, with “Scroll together”).';
      }).catch(function () { if (want === selA.value + '|' + selB.value) note.textContent = 'One of the two texts could not be loaded. Check your connection, then choose the laws again.'; });
    }
    function buildMap() {
      state.map = { a: {}, b: {} };
      state.pairs.forEach(function (p) {
        if (p.a === selA.value && p.b === selB.value) p.pairs.forEach(function (x) { if (x[1].length) { state.map.a[x[0]] = { to: x[1], src: x[2] }; x[1].forEach(function (k) { if (!state.map.b[k]) state.map.b[k] = { to: [x[0]], src: x[2] }; }); } });
        if (p.b === selA.value && p.a === selB.value) p.pairs.forEach(function (x) { if (x[1].length) { state.map.b[x[0]] = { to: x[1], src: x[2] }; x[1].forEach(function (k) { if (!state.map.a[k]) state.map.a[k] = { to: [x[0]], src: x[2] }; }); } });
      });
    }
    function words(t) { return t.split(/\s+/).filter(Boolean); }
    function diffHtml(a, b) {
      // word diff by longest common subsequence; very long pairs are shown plain
      var x = words(a), y = words(b);
      if (x.length * y.length > 250000) return [esc(a), esc(b)];
      var n = x.length, m = y.length, L = [], i, j;
      for (i = 0; i <= n; i++) { L.push(new Uint16Array(m + 1)); }
      for (i = n - 1; i >= 0; i--) for (j = m - 1; j >= 0; j--) L[i][j] = x[i] === y[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
      var ra = [], rb = []; i = 0; j = 0;
      var push = function (arr, tag, w) { var last = arr[arr.length - 1]; if (last && last.tag === tag) last.w.push(w); else arr.push({ tag: tag, w: [w] }); };
      var out = function (arr) { return arr.map(function (r) { var t = r.w.map(esc).join(' '); return r.tag ? '<' + r.tag + '>' + t + '</' + r.tag + '>' : t; }).join(' '); };
      while (i < n && j < m) {
        if (x[i] === y[j]) { push(ra, '', x[i]); push(rb, '', y[j]); i++; j++; }
        else if (L[i + 1][j] >= L[i][j + 1]) { push(ra, 'del', x[i++]); }
        else { push(rb, 'ins', y[j++]); }
      }
      while (i < n) push(ra, 'del', x[i++]);
      while (j < m) push(rb, 'ins', y[j++]);
      return [out(ra), out(rb)];
    }
    // The two texts are drawn in pieces: the first screenful at once, the rest in small chunks while the reader starts, so the page is
    // usable at once. ensureAll() draws what is left (before a jump or when a matching section is not on the page yet).
    var FIRST = 30, CHUNK = 80, rest = null, restTimer = 0;
    function renderAll(keep) {
      var other = { a: 'b', b: 'a' }, diff = diffBox.checked, pending = {};
      clearTimeout(restTimer);
      if (rest) ['a', 'b'].forEach(function (sd) { if (rest[sd] && rest[sd].io && rest[sd].io.disconnect) rest[sd].io.disconnect(); });
      rest = {};
      ['a', 'b'].forEach(function (side) {
        var data = state[side], oside = other[side], odata = state[oside];
        var byKey = {}; odata.p.forEach(function (s) { byKey[s.key] = s; });
        $('.cmp-count', panes[side]).textContent = data.p.length + ' ' + data.unit.toLowerCase() + 's · ' + (data.status === 'repealed' ? 'repealed' : 'in force') + (data.verified ? ' · checked' : '');
        if (data.status === 'repealed') $('.cmp-count', panes[side]).insertAdjacentHTML('beforeend', lifeHtml(data.id)); else if (lifeMap && lifeMap[data.id] && lifeMap[data.id].am) $('.cmp-count', panes[side]).insertAdjacentHTML('beforeend', lifeHtml(data.id));
        var bodyEl = $('.cmp-body', panes[side]); bodyEl.setAttribute('role', 'region'); bodyEl.setAttribute('aria-label', data.title + ' (text)'); bodyEl.setAttribute('lang', 'en'); bodyEl.setAttribute('dir', 'ltr');
        function one(s) {
          var m = state.map[side][s.key], html;
          // the word comparison is the slow part: sections are drawn plain and compared when they come near the screen
          if (diff && m && m.to.length) pending[side + '\u0001' + s.key] = { s: s, other: m.to.map(function (k) { return byKey[k] ? byKey[k].text : ''; }).join('\n') };
          html = s.text.split('\n').map(function (p) { return '<p>' + esc(p) + '</p>'; }).join('');
          var tag = m && m.src === 'probable' ? ' <span class="src">probable match</span>' : '';
          return '<article class="cmp-sec" data-key="' + esc(s.key) + '"><h2><span class="no">' + esc(s.no) + '</span><a href="' + actUrl(data.id, s.anchor) + '">' + esc(s.title || 'Open ' + data.unit.toLowerCase() + ' ' + s.no) + '</a>' + tag + '</h2>' + html + '</article>';
        }
        // keep: the first screenful of this text is already on the page (drawn from the short copy), so only the rest is added
        if (!keep) bodyEl.innerHTML = data.p.slice(0, FIRST).map(one).join('');
        rest[side] = { next: keep ? $$('.cmp-sec', bodyEl).length : FIRST, one: one, body: bodyEl, list: data.p };
      });
      ['a', 'b'].forEach(function (side) { bindPane(side); watchDiffs(side, pending); });
      restTimer = setTimeout(pump, 60);
    }
    function drawMore(side, n) {
      var r = rest && rest[side]; if (!r || r.next >= r.list.length) return false;
      var end = Math.min(r.list.length, r.next + n);
      r.body.insertAdjacentHTML('beforeend', r.list.slice(r.next, end).map(r.one).join('')); r.next = end;
      if (r.io) $$('.cmp-sec:not([data-obs])', r.body).forEach(function (el) { el.dataset.obs = '1'; if (r.pending[side + '\u0001' + el.dataset.key]) r.io.observe(el); });
      return r.next < r.list.length;
    }
    function pump() {
      var more = drawMore('a', CHUNK); more = drawMore('b', CHUNK) || more;
      if (more) restTimer = setTimeout(pump, 30);
    }
    function ensureAll() { clearTimeout(restTimer); while (drawMore('a', 100000) || drawMore('b', 100000)); }
    function watchDiffs(side, pending) {
      var body = $('.cmp-body', panes[side]), r = rest[side]; r.pending = pending;
      function fill(el) {
        var job = pending[side + '\u0001' + el.dataset.key]; if (!job || el.dataset.done) return; el.dataset.done = '1';
        var h = side === 'a' ? diffHtml(job.s.text, job.other)[0] : diffHtml(job.other, job.s.text)[1];
        Array.prototype.slice.call(el.querySelectorAll(':scope > p')).forEach(function (q) { q.remove(); });
        el.insertAdjacentHTML('beforeend', '<p>' + h + '</p>');
      }
      if (!('IntersectionObserver' in window)) { r.io = { observe: fill }; $$('.cmp-sec', body).forEach(function (el) { el.dataset.obs = '1'; fill(el); }); return; }
      r.io = new IntersectionObserver(function (entries) { entries.forEach(function (en) { if (en.isIntersecting) { r.io.unobserve(en.target); fill(en.target); } }); }, { root: body, rootMargin: '600px 0px' });
      $$('.cmp-sec', body).forEach(function (el) { el.dataset.obs = '1'; if (pending[side + '\u0001' + el.dataset.key]) r.io.observe(el); });
    }
    function topKey(side) {
      var body = $('.cmp-body', panes[side]), top = body.getBoundingClientRect().top + 8, secs = $$('.cmp-sec', body);
      for (var i = 0; i < secs.length; i++) if (secs[i].getBoundingClientRect().bottom > top) return secs[i];
      return null;
    }
    function scrollTo(side, el) { var body = $('.cmp-body', panes[side]); body.scrollTop += el.getBoundingClientRect().top - body.getBoundingClientRect().top - 4; }
    function mark(side, el) { $$('.cmp-sec.cur', panes[side]).forEach(function (x) { x.classList.remove('cur'); }); if (el) el.classList.add('cur'); }
    function bindPane(side) {
      var body = $('.cmp-body', panes[side]), oside = side === 'a' ? 'b' : 'a';
      body.onscroll = function () {
        if (!sync.checked || state.lock) return;
        var el = topKey(side); if (!el) return;
        var m = state.map[side][el.dataset.key], ob = $('.cmp-body', panes[oside]);
        state.lock = 1; setTimeout(function () { state.lock = 0; }, 120);
        if (m && m.to.length) {
          var t = $('.cmp-sec[data-key="' + m.to[0].replace(/"/g, '\\"') + '"]', panes[oside]);
          if (!t) { ensureAll(); t = $('.cmp-sec[data-key="' + m.to[0].replace(/"/g, '\\"') + '"]', panes[oside]); }
          if (t) { scrollTo(oside, t); mark(side, el); mark(oside, t); return; }
        }
        if (!Object.keys(state.map.a).length) ob.scrollTop = (body.scrollTop / Math.max(1, body.scrollHeight - body.clientHeight)) * (ob.scrollHeight - ob.clientHeight);
      };
      body.onclick = function (e) { var el = e.target.closest('.cmp-sec'); if (el && !e.target.closest('a')) inspect(side, el.dataset.key); };
      var jump = $('.cmp-jump', panes[side]);
      // complete from this instrument's headings; choosing one jumps to it
      (function (f) { if (window.LDBSuggest) f(window.LDBSuggest); else (window.LDBSuggestQ = window.LDBSuggestQ || []).push(f); })(function (S) {
        S.attachLocal(jump, { items: function () {
          return $$('.cmp-sec', body).map(function (el) { var a = el.querySelector('a'), no = el.querySelector('.no'); return { t: a ? a.textContent.replace(/\s+/g, ' ').trim() : '', s: no ? no.textContent.trim() : '' }; }).filter(function (x) { return x.t; });
        }, pick: function () { jump.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); } });
      });
      jump.onkeydown = function (e) {
        if (e.key !== 'Enter') return;
        var q = jump.value.trim().toLowerCase(); if (!q) return;
        ensureAll();
        var secs = $$('.cmp-sec', body), hit = secs.filter(function (el) { return el.querySelector('.no').textContent.toLowerCase() === q; })[0] ||
          secs.filter(function (el) { return el.querySelector('a').textContent.toLowerCase().indexOf(q) >= 0; })[0] ||
          secs.filter(function (el) { return el.textContent.toLowerCase().indexOf(q) >= 0; })[0];
        if (hit) { state.lock = 0; scrollTo(side, hit); } else { $('.cmp-count', panes[side]).textContent = 'No match'; }
      };
    }
  }

  // ---------- saved searches ----------
  function renderSearches(el) {
    if (!el) return;
    var list = load(K.searches, []);
    el.innerHTML = list.length ? list.map(function (x, i) { return '<li><a href="' + BASE + 'search.html' + esc(x.qs) + '">' + esc(x.name) + '</a><button type="button" class="linkish" data-unsave="' + i + '">Remove</button></li>'; }).join('') : '<li class="ws-empty">No saved searches. On the search page, press Save this search.</li>';
    $$('[data-unsave]', el).forEach(function (b) { b.addEventListener('click', function () { var l = load(K.searches, []); l.splice(+b.dataset.unsave, 1); save(K.searches, l); renderSearches(el); renderSearches($('#saved-searches')); }); });
  }
  if (PAGE === 'search') {
    var form = $('#search-form'), facets = $('.facets');
    if (form && facets) {
      var sb = document.createElement('button'); sb.type = 'button'; sb.className = 'btn-sm'; sb.id = 'save-search'; sb.textContent = 'Save this search';
      var box = document.createElement('section'); box.innerHTML = '<h2 class="facet-h">Saved searches</h2><ul class="ws-list" id="saved-searches"></ul>';
      facets.insertBefore(box, facets.firstChild); facets.insertBefore(sb, facets.firstChild);
      renderSearches($('#saved-searches'));
      sb.addEventListener('click', function () {
        var q = ($('#q') || {}).value || ''; if (!q.trim()) { sb.textContent = 'Type a search first'; setTimeout(function () { sb.textContent = 'Save this search'; applyLang(sb.parentNode); }, 1800); return; }
        var sp = new URLSearchParams(location.search), bits = [];
        ['cat', 'type', 'status'].forEach(function (k) { if (sp.get(k)) bits.push(k + ': ' + sp.get(k)); });
        var list = load(K.searches, []).filter(function (x) { return x.qs !== location.search; });
        list.unshift({ name: q.trim() + (bits.length ? ' (' + bits.join(', ') + ')' : ''), qs: location.search, ts: Date.now() });
        save(K.searches, list.slice(0, 30)); renderSearches($('#saved-searches'));
        sb.textContent = 'Saved'; setTimeout(function () { sb.textContent = 'Save this search'; }, 1500);
      });
    }
  }

  // ---------- offline copies (the service worker answers from any cache when the network is down) ----------
  function keepOffline(urls, statusEl) {
    var uniq = urls.filter(function (u, i) { return urls.indexOf(u) === i; });
    if (!('caches' in window)) { if (statusEl) statusEl.textContent = 'Offline copies are not supported in this browser.'; return; }
    if (statusEl) statusEl.textContent = 'Saving ' + uniq.length + ' files…';
    caches.open('user-offline-v1').then(function (cache) {
      return Promise.all(uniq.map(function (u) { return fetch(BASE + u).then(function (r) { if (r.ok) return cache.put(BASE + u, r); }); }));
    }).then(function () {
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
      if (statusEl) statusEl.textContent = 'Saved for offline use.'; applyLang(statusEl);
    }).catch(function () { if (statusEl) statusEl.textContent = 'Could not save for offline use.'; });
  }

  // ---------- display menu: text size and language ----------
  function setSize(v) { if (v) document.documentElement.dataset.size = v; else delete document.documentElement.dataset.size; save(K.size, v || ''); }
  var UR = null, observer = null;
  function trString(str) {
    var key = str.replace(/\s+/g, ' ').trim();
    return key && UR[key] ? str.replace(key, UR[key]) : null;
  }
  function trNode(root) {
    if (!UR || !root) return;
    var w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null), n, nodes = [];
    while ((n = w.nextNode())) { var pn = n.parentNode && n.parentNode.nodeName; if (pn !== 'SCRIPT' && pn !== 'STYLE' && pn !== 'TEXTAREA') nodes.push(n); }
    nodes.forEach(function (t) { var r = trString(t.nodeValue); if (r) t.nodeValue = r; });
    var els = root.querySelectorAll ? root.querySelectorAll('[placeholder],[aria-label],[title]') : [];
    Array.prototype.forEach.call(els, function (el) { ['placeholder', 'aria-label', 'title'].forEach(function (a) { var v = el.getAttribute(a); if (v && UR[v]) el.setAttribute(a, UR[v]); }); });
  }
  function applyLang(root) { if (UR) trNode(root || document.body); }
  function startUrdu() {
    // the Urdu font is part of assets/fonts.css (served from this site; fetched only when Arabic-script text is shown)
    var sc = document.createElement('script'); sc.src = BASE + 'assets/i18n-ur.js';
    sc.onload = function () {
      UR = window.LDB_UR; trNode(document.body);
      observer = new MutationObserver(function (muts) { muts.forEach(function (m) { Array.prototype.forEach.call(m.addedNodes, function (nd) { if (nd.nodeType === 1) trNode(nd); else if (nd.nodeType === 3 && nd.parentNode) { var r = trString(nd.nodeValue); if (r) nd.nodeValue = r; } }); }); });
      observer.observe(document.body, { childList: true, subtree: true });
    };
    document.head.appendChild(sc);
  }
  function setLang(l) {
    save(K.lang, l);
    if (l === 'ur') { document.documentElement.lang = 'ur'; document.documentElement.dir = 'rtl'; if (!UR) startUrdu(); }
    else location.reload();
  }
  (function displayMenu() {
    var theme = $('#theme-toggle'); if (!theme) return;
    var btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'icon-btn disp-btn'; btn.id = 'display-btn'; btn.textContent = 'Aa'; btn.setAttribute('aria-label', 'Display: text size and language'); btn.setAttribute('aria-expanded', 'false'); btn.title = 'Display';
    theme.parentNode.insertBefore(btn, theme);
    var m = document.createElement('div'); m.className = 'disp'; m.hidden = true; m.setAttribute('role', 'dialog'); m.setAttribute('aria-label', 'Display');
    m.innerHTML = '<h2>Text size</h2><div class="disp-row" role="group" aria-label="Text size"><button type="button" data-size="">Normal</button><button type="button" data-size="lg">Large</button><button type="button" data-size="xl">Extra large</button></div><h2>Language</h2><div class="disp-row" role="group" aria-label="Language"><button type="button" data-lang="en" lang="en">English</button><button type="button" data-lang="ur" lang="ur" dir="rtl">اردو</button></div><p class="muted small">The law itself stays in English, as published.</p>';
    document.body.appendChild(m);
    function mark() {
      var sz = document.documentElement.dataset.size || '', lg = load(K.lang, 'en') || 'en';
      $$('[data-size]', m).forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.size === sz ? 'true' : 'false'); });
      $$('[data-lang]', m).forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.lang === lg ? 'true' : 'false'); });
    }
    mark();
    function place() { var r = btn.getBoundingClientRect(); m.style.top = (r.bottom + window.scrollY + 6) + 'px'; m.style.insetInlineEnd = 'auto'; m.style.left = Math.max(8, Math.min(window.innerWidth - m.offsetWidth - 8, r.right - m.offsetWidth)) + 'px'; }
    btn.addEventListener('click', function () { m.hidden = !m.hidden; btn.setAttribute('aria-expanded', m.hidden ? 'false' : 'true'); if (!m.hidden) { place(); var first = $('button[aria-pressed=true]', m) || $('button', m); if (first) first.focus(); } else setBar(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !m.hidden) { m.hidden = true; btn.setAttribute('aria-expanded', 'false'); btn.focus(); } });
    document.addEventListener('click', function (e) { if (!m.hidden && !m.contains(e.target) && e.target !== btn) { m.hidden = true; btn.setAttribute('aria-expanded', 'false'); } });
    m.addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      if ('size' in b.dataset) { setSize(b.dataset.size); mark(); setBar(); }
      if (b.dataset.lang) { setLang(b.dataset.lang); mark(); }
    });
    if (load(K.lang, 'en') === 'ur') { document.documentElement.lang = 'ur'; document.documentElement.dir = 'rtl'; startUrdu(); }
  })();

  // ---------- long pages: fold into sections, one open at a time, with a sticky "you are here" ----------
  (function folds() {
    var all = $$('details.fold');
    var actPage = !!$('.act-layout[data-act]'), nProv = $$('.provision').length, long = actPage && all.length > 1 && (nProv > 60 || document.querySelectorAll('details.part.lazy').length > 0);
    var tocFolds = $$('.toc-fold');
    function openFor(el) { for (var d = el && el.closest && el.closest('details'); d; d = d.parentElement && d.parentElement.closest('details')) d.open = true; }
    function targetEl() { var id = decodeURIComponent(location.hash.slice(1)); return id ? document.getElementById(id) : null; }
    function initial() {
      all.forEach(function (d, i) {
        var mode = d.dataset.fold || (long ? 'first' : 'open');
        d.open = mode === 'closed' ? false : mode === 'first' ? i === 0 : true;
      });
      tocFolds.forEach(function (d, i) { d.open = long ? i === 0 : true; });
      var t = targetEl(); if (t) { openFor(t); syncToc(t); }
    }
    function syncToc(t) { // open the contents group of the section being read
      var prov = t && t.closest && t.closest('.provision'); if (!prov) return;
      var a = $('.toc-list a[href$="#' + prov.id + '"]'); if (a) { openFor(a); }
    }
    initial();
    var t0 = targetEl(); if (t0) setTimeout(function () { t0.scrollIntoView(); }, 50);
    window.addEventListener('hashchange', function () { var t = targetEl(); if (t) { openFor(t); syncToc(t); t.scrollIntoView(); } });
    // Expand all / Collapse all: one listener for the whole page, so buttons added or re-drawn later (parts loaded late,
    // the Urdu dictionary rewriting the page) still work; the folds are found when the button is pressed, and the
    // Contents sidebar groups and the lists inside each fold (rules under a law on the home page) follow the text
    document.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('[data-fold-all]'); if (!b) return;
      e.preventDefault();
      var on = b.dataset.foldAll === 'expand';
      $$('details.fold, details.toc-fold, details.fold .act-kids > details').forEach(function (d) { if (d.open !== on) d.open = on; });
      if (!on) b.scrollIntoView({ block: 'nearest' });   // the page gets shorter: keep the buttons in view
    });
    ['idx-filter', 'guide-filter', 'toc-filter'].forEach(function (id) {
      var box = document.getElementById(id); if (!box) return;
      box.addEventListener('input', function () { if (box.value.trim()) { all.forEach(function (d) { d.open = true; }); tocFolds.forEach(function (d) { d.open = true; }); } else initial(); });
    });
    window.addEventListener('beforeprint', function () { all.forEach(function (d) { d.open = true; }); });

    if (!actPage) return;
    // position chip and contents highlight
    var provs = $$('.provision'), chip = $('#pos-chip'), links = {}, cur = null, unit = layoutEl ? layoutEl.dataset.unit : '';
    $$('.toc-list a[href*="#"]').forEach(function (a) { links[a.getAttribute('href').split('#').pop()] = a; });
    var visible = [];
    var io = 'IntersectionObserver' in window ? new IntersectionObserver(function (es) {
      es.forEach(function (e) { var i = visible.indexOf(e.target); if (e.isIntersecting && i < 0) visible.push(e.target); if (!e.isIntersecting && i >= 0) visible.splice(i, 1); });
      if (!visible.length) return;
      visible.sort(function (a, b) { return a.compareDocumentPosition(b) & 4 ? -1 : 1; });
      var p = visible[0]; if (p === cur) return; cur = p;
      document.dispatchEvent(new CustomEvent('ldb:section', { detail: { id: p.id } }));
      var part = p.closest('.part'), ph = part ? $('.part-heading', part).textContent : '';
      if (chip) chip.textContent = (ph ? ph.replace(/^PART\s+/i, 'Part ').slice(0, 42) + ' · ' : '') + (p.dataset.no ? unit + ' ' + p.dataset.no : p.dataset.title || '');
      Object.keys(links).forEach(function (k) { links[k].removeAttribute('aria-current'); });
      var a = links[p.id];
      if (a) { a.setAttribute('aria-current', 'location'); var fold = a.closest('details.toc-fold'); if (fold && long && !fold.open && !($('#toc-filter') || {}).value) fold.open = true;
        var box = $('#toc'); if (box && box.scrollHeight > box.clientHeight && getComputedStyle(box).position !== 'fixed') { var off = a.getBoundingClientRect().top - box.getBoundingClientRect().top; if (off < 60 || off > box.clientHeight - 60) box.scrollTop += off - box.clientHeight / 2; } }
    }, { rootMargin: '-130px 0px -65% 0px' }) : null;
    if (io) provs.forEach(function (p) { io.observe(p); });
    document.addEventListener('ldb:provisions', function (e) { if (io) $$('.provision', e.detail.root).forEach(function (p) { io.observe(p); }); });

    // contents as a bottom sheet on narrow screens
    var tocBtn = $('#toc-open'), toc = $('#toc');
    if (tocBtn && toc) {
      var bd = document.createElement('div'); bd.className = 'toc-backdrop'; document.body.appendChild(bd);
      var sheet = function (open) { document.body.classList.toggle('toc-sheet-open', open); tocBtn.setAttribute('aria-expanded', open ? 'true' : 'false'); var d = $('details', toc); if (open && d) d.open = true; if (open) { var f = $('#toc-filter', toc) || $('a', toc); if (f) f.focus(); } else tocBtn.focus(); };
      tocBtn.addEventListener('click', function () { sheet(!document.body.classList.contains('toc-sheet-open')); });
      bd.addEventListener('click', function () { sheet(false); });
      toc.addEventListener('click', function (e) { if (e.target.closest('a') && document.body.classList.contains('toc-sheet-open')) sheet(false); });
      document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && document.body.classList.contains('toc-sheet-open')) sheet(false); });
    }
  })();
})();
