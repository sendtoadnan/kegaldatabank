// Legal Databank: notifications hub, a law's Notifications tab, and the panel / phone sheet beside each section.
// Data: notifications/index.json (all), notifications/by-law/<law>.json (one law, with a section -> notifications map).
(function () {
  'use strict';
  var BASE = document.body.dataset.base || '';
  var cache = {};
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function getJSON(u) { return cache[u] || (cache[u] = fetch(BASE + u).then(function (r) { if (!r.ok) throw new Error(u); return r.json(); })); }
  var KIND = { sro: 'S.R.O.', circular: 'Circular', 'general order': 'General order', 'jurisdiction order': 'Jurisdiction order', notification: 'Notification', directive: 'Directive', guideline: 'Guideline', notice: 'Notice', order: 'Order', rules: 'Rules', form: 'Form', report: 'Report', document: 'Document' };
  function fmtDate(d) { if (!d) return ''; var p = d.split('-'); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }); }
  function shortLaw(m, id) { return ((m.laws && m.laws[id]) || id).replace(/,?\s*\d{4}$/, ''); }
  function href(u) { return /^https?:/.test(u) ? u : BASE + u; }
  function actHref(law, a) { return BASE + 'acts/' + encodeURIComponent(law) + '/index.html' + (a ? '#' + encodeURIComponent(a) : ''); }

  function chips(m, r, only) {
    var out = [];
    (r.o || []).forEach(function (x) { if (!only || x[0] === only) out.push('<a class="nf-chip nf-o" href="' + esc(actHref(x[0], x[1])) + '" title="The power this notification was made under">Made under ' + (only ? '' : esc(shortLaw(m, x[0])) + ' ') + esc(x[2]) + '</a>'); });
    var seen = {};
    (r.a || []).forEach(function (x) { if (only && x[0] !== only) return; var k = x[0] + x[1]; if (seen[k]) return; seen[k] = 1; if (out.length > 9) return; out.push('<a class="nf-chip nf-a" href="' + esc(actHref(x[0], x[1])) + '">Affects ' + (only ? '' : esc(shortLaw(m, x[0])) + ' ') + esc(x[2]) + '</a>'); });
    if (!out.length) (r.l || []).slice(0, 3).forEach(function (l) { out.push('<a class="nf-chip" href="' + esc(actHref(l)) + '">' + esc(shortLaw(m, l)) + '</a>'); });
    return out.join('');
  }
  function statusChips(r) {
    var w = (r.x || []).filter(function (x) { return x[2] === 'withdraws'; }), a = (r.x || []).filter(function (x) { return x[2] === 'amends'; }), out = '';
    function link(x) { return '<a href="' + BASE + 'notifications.html?q=' + encodeURIComponent(x[1]) + '">' + (/^s\.?r\.?o/i.test(x[1]) ? '' : 'S.R.O. ') + esc(x[1]) + '</a>'; }
    if (w.length) out += '<span class="tag nf-st-w">Withdrawn by ' + link(w[0]) + (w.length > 1 ? ' +' + (w.length - 1) : '') + '</span>';
    if (a.length) out += '<span class="tag nf-st-a">Amended by ' + link(a[0]) + (a.length > 1 ? ' +' + (a.length - 1) : '') + '</span>';
    return out;
  }
  function card(m, r, only) {
    var meta = '<span class="tag nf-reg nf-reg-' + esc(r.r) + '">' + esc((m.regs && m.regs[r.r]) || r.r) + '</span><span class="tag">' + esc(KIND[r.k] || r.k) + '</span><span class="muted small">' + esc([r.n, fmtDate(r.d)].filter(Boolean).join(' · ')) + '</span>' + statusChips(r);
    var tags = (r.g || []).map(function (t) { return '<span class="tag nf-tag">' + esc(t) + '</span>'; }).join('');
    var pct = (r.h || []).slice(0, 4).map(function (c) { return '<span class="tag nf-pct" title="Tariff heading mentioned in the text">PCT ' + esc(c) + '</span>'; }).join('') + ((r.h || []).length > 4 ? '<span class="muted small">+' + ((r.h || []).length - 4) + ' codes</span>' : '');
    var refs = (r.f || []).filter(function (x) { return x[1] !== 'mentions'; }).slice(0, 3).map(function (x) { return '<span class="tag">' + (x[1] === 'amends' ? 'Amends ' : 'Withdraws ') + 'S.R.O. ' + esc(x[0]) + '</span>'; }).join('');
    var remote = /^https?:/.test(r.u), pdf;
    if (r.z) pdf = '<span class="muted">The regulator\'s file is not available right now.</span>';
    else pdf = '<a href="' + esc(href(r.u)) + '" target="_blank" rel="noopener">' + (remote ? 'Open on ' + esc(r.sl || 'the regulator\'s site') : 'Open PDF (our copy)') + '</a>';
    var official = r.s && r.s !== r.u ? ' <a href="' + esc(r.s) + '" target="_blank" rel="noopener">' + (r.r === 'secp' ? 'Official page on secp.gov.pk' : esc(r.sl || 'Official site')) + '</a>' : '';
    return '<article class="nf-card" id="nf-' + esc(r.i) + '"><div class="nf-meta">' + meta + '</div><h3>' + (r.z ? esc(r.t) : '<a href="' + esc(href(r.u)) + '" target="_blank" rel="noopener">' + esc(r.t) + '</a>') + '</h3>' + (r.gi ? '<p class="nf-gist small">' + esc(r.gi) + '</p>' : '') +
      '<div class="nf-links">' + chips(m, r, only) + tags + pct + refs + '</div><div class="nf-actions">' + pdf + official + ' <button type="button" class="linkish" data-cite="' + esc(r.i) + '">Cite</button></div></article>';
  }
  function cite(m, r) { return (KIND[r.k] || r.k) + (r.n ? ' ' + r.n : '') + (r.d ? ', dated ' + fmtDate(r.d) : '') + ', ' + ((m.regsFull && m.regsFull[r.r]) || (m.regs && m.regs[r.r]) || r.r) + ': ' + r.t; }
  function wireCite(root, m, rows) {
    root.addEventListener('click', function (e) {
      var b = e.target.closest('[data-cite]'); if (!b) return;
      var r = rows.filter(function (x) { return x.i === b.dataset.cite; })[0]; if (!r) return;
      if (navigator.clipboard) navigator.clipboard.writeText(cite(m, r)); var old = b.textContent; b.textContent = 'Copied'; setTimeout(function () { b.textContent = old; }, 1200);
    });
  }

  // ---------- hub ----------
  var hub = $('#nf-hub');
  if (hub) {
    var state = { reg: '', kind: '', law: '', q: '', from: '', to: '', status: '', linked: false, origin: false, shown: 50 };
    var sp = new URLSearchParams(location.search);
    ['reg', 'kind', 'law', 'q', 'from', 'to', 'status'].forEach(function (k) { if (sp.get(k)) state[k] = sp.get(k); });
    state.linked = sp.get('linked') === '1'; state.origin = sp.get('origin') === '1';
    var list = $('#nf-list'), count = $('#nf-count'), more = $('#nf-more'), texts = null, loadingTexts = false;
    function loadTexts(run) { if (texts || loadingTexts) return; loadingTexts = true; Promise.all(['notifications', 'circulars', 'directives', 'guidelines'].map(function (k) { return fetch(BASE + 'notices-text/secp-' + k + '.json').then(function (r) { return r.ok ? r.json() : {}; }).catch(function () { return {}; }); })).then(function (all) { texts = Object.assign.apply(null, [{}].concat(all)); run(); }); }
    getJSON('notifications/index.json').then(function (m) {
      var rows = m.rows;
      var els = { kind: $('#nf-kind'), law: $('#nf-lawsel'), q: $('#nf-q'), from: $('#nf-from'), to: $('#nf-to'), status: $('#nf-status'), linked: $('#nf-linked'), origin: $('#nf-origin') };
      ['kind', 'law', 'q', 'from', 'to', 'status'].forEach(function (k) { els[k].value = state[k]; });
      els.linked.checked = state.linked; els.origin.checked = state.origin;
      function sync() {
        var u = new URL(location.href); ['reg', 'kind', 'law', 'q', 'from', 'to', 'status'].forEach(function (k) { if (state[k]) u.searchParams.set(k, state[k]); else u.searchParams.delete(k); });
        state.linked ? u.searchParams.set('linked', '1') : u.searchParams.delete('linked'); state.origin ? u.searchParams.set('origin', '1') : u.searchParams.delete('origin');
        history.replaceState(null, '', u);
      }
      function run() {
        var words = state.q.toLowerCase().split(/\s+/).filter(Boolean), from = +state.from || 0, to = +state.to || 9999;
        var hits = rows.filter(function (r) {
          if (state.reg && r.r !== state.reg) return false;
          if (state.kind && r.k !== state.kind) return false;
          if (state.law && r.l.indexOf(state.law) < 0 && !r.o.some(function (x) { return x[0] === state.law; }) && !r.a.some(function (x) { return x[0] === state.law; })) return false;
          var y = r.d ? +r.d.slice(0, 4) : 0; if ((from || to < 9999) && (!y || y < from || y > to)) return false;
          if (state.status) { var ws = (r.x || []).some(function (x) { return x[2] === 'withdraws'; }), am = (r.x || []).some(function (x) { return x[2] === 'amends'; }); if (state.status === 'withdrawn' && !ws) return false; if (state.status === 'amended' && !am) return false; if (state.status === 'current' && (ws || am)) return false; }
          if (state.linked && !r.o.length && !r.a.length) return false;
          if (state.origin && !r.o.length) return false;
          if (words.length) { var hay = (r.t + ' ' + r.n + ' ' + r.d + ' ' + r.o.concat(r.a).map(function (x) { return x[2]; }).join(' ') + ' ' + r.l.join(' ') + ' ' + (r.h || []).join(' ') + ' ' + (r.gi || '') + (texts && r.ti && texts[r.ti] ? ' ' + texts[r.ti] : '')).toLowerCase(); if (!words.every(function (w) { return hay.indexOf(w) > -1; })) return false; }
          return true;
        });
        count.textContent = hits.length.toLocaleString('en') + ' notification' + (hits.length === 1 ? '' : 's') + (hits.length > state.shown ? ', showing the newest ' + state.shown : '');
        list.innerHTML = hits.slice(0, state.shown).map(function (r) { return card(m, r); }).join('') || '<p class="empty">Nothing matches. Try fewer filters.</p>';
        more.hidden = hits.length <= state.shown; more.textContent = 'Show ' + Math.min(50, hits.length - state.shown) + ' more';
        $$('[data-reg]', hub).forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.reg === state.reg ? 'true' : 'false'); });
        sync();
      }
      $$('[data-reg]', hub).forEach(function (b) { b.addEventListener('click', function () { state.reg = b.dataset.reg; state.shown = 50; run(); }); });
      ['kind', 'law', 'from', 'to'].forEach(function (k) { els[k].addEventListener('change', function () { state[k] = els[k].value; state.shown = 50; run(); }); });
      els.q.addEventListener('input', function () { state.q = els.q.value.trim(); state.shown = 50; if (state.q.length >= 3 && (!state.reg || state.reg === 'secp')) loadTexts(run); run(); });
      els.status.addEventListener('change', function () { state.status = els.status.value; state.shown = 50; run(); });
      $('#nf-form').addEventListener('submit', function (e) { e.preventDefault(); state.q = els.q.value.trim(); run(); });
      els.linked.addEventListener('change', function () { state.linked = els.linked.checked; state.shown = 50; run(); });
      els.origin.addEventListener('change', function () { state.origin = els.origin.checked; state.shown = 50; run(); });
      more.addEventListener('click', function () { state.shown += 50; run(); });
      wireCite(list, m, rows);
      if (state.q.length >= 3 && (!state.reg || state.reg === 'secp')) loadTexts(run);
      run();
    }).catch(function () { count.textContent = 'The list could not be loaded.'; });
  }

  // ---------- a law's Notifications tab ----------
  var lawEl = $('#nf-law');
  if (lawEl) {
    var law = lawEl.dataset.law, st = { sec: '', kind: '', tag: '', q: '', shown: 40 };
    getJSON('notifications/by-law/' + law + '.json').then(function (m) {
      var rows = m.rows, kinds = {};
      rows.forEach(function (r) { kinds[r.k] = 1; });
      $('#nf-kind').innerHTML = '<option value="">All kinds</option>' + Object.keys(kinds).sort().map(function (k) { return '<option value="' + esc(k) + '">' + esc(KIND[k] || k) + '</option>'; }).join('');
      var sp2 = new URLSearchParams(location.search); if (sp2.get('sec')) { st.sec = sp2.get('sec'); $('#nf-sec').value = st.sec; }
      var count = $('#nf-count'), list = $('#nf-list'), more = $('#nf-more');
      // glance and most notified sections
      var nO = rows.filter(function (r) { return r.o.some(function (x) { return x[0] === law; }); }).length;
      $('#nf-glance').innerHTML = '<p><b>' + rows.length.toLocaleString('en') + '</b> notifications</p><p><b>' + nO.toLocaleString('en') + '</b> made under a section of this law</p><p class="muted small">The PDF opens on the regulator\'s site (FBR) or here (hosted copies).</p>';
      var top = Object.keys(m.sections).map(function (a) { var l = ''; rows.forEach(function (r) { r.o.concat(r.a).forEach(function (x) { if (x[0] === law && x[1] === a) l = x[2]; }); }); return { a: a, n: m.sections[a].length, l: l }; }).sort(function (x, y) { return y.n - x.n; }).slice(0, 8);
      $('#nf-top').innerHTML = top.map(function (t) { return '<li><a href="' + esc(actHref(law, t.a)) + '">' + esc(t.l) + '</a> <span class="muted small">' + t.n + '</span> <button type="button" class="linkish" data-sec="' + esc(t.l.replace(/^\w+\s/, '')) + '">filter</button></li>'; }).join('') || '<li class="muted small">No section links yet.</li>';
      function run() {
        var words = st.q.toLowerCase().split(/\s+/).filter(Boolean), secs = st.sec.toLowerCase().split(/[,;]+/).map(function (x) { return x.trim(); }).filter(Boolean);
        var hits = rows.filter(function (r) {
          if (st.kind && r.k !== st.kind) return false;
          if (st.tag && (r.g || []).indexOf(st.tag) < 0) return false;
          if (secs.length) { var lab = r.o.concat(r.a).filter(function (x) { return x[0] === law; }).map(function (x) { return x[2].toLowerCase(); }); if (!secs.some(function (s) { return lab.some(function (l) { return l === s || l.replace(/^\w+\s/, '') === s || l.indexOf(s) >= 0; }); })) return false; }
          if (words.length) { var hay = (r.t + ' ' + r.n).toLowerCase(); if (!words.every(function (w) { return hay.indexOf(w) > -1; })) return false; }
          return true;
        });
        count.textContent = hits.length.toLocaleString('en') + ' notification' + (hits.length === 1 ? '' : 's') + (hits.length > st.shown ? ', showing the newest ' + st.shown : '');
        var html = '', yr = null;
        hits.slice(0, st.shown).forEach(function (r) { var y = r.d ? r.d.slice(0, 4) : 'Undated'; if (y !== yr) { yr = y; html += '<h2 class="nf-year">' + esc(y) + '</h2>'; } html += card(m, r, law); });
        list.innerHTML = html || '<p class="empty">Nothing matches.</p>';
        more.hidden = hits.length <= st.shown; more.textContent = 'Show ' + Math.min(40, hits.length - st.shown) + ' more';
      }
      $('#nf-sec').addEventListener('input', function (e) { st.sec = e.target.value; st.shown = 40; run(); });
      $('#nf-kind').addEventListener('change', function (e) { st.kind = e.target.value; st.shown = 40; run(); });
      $('#nf-tag').addEventListener('change', function (e) { st.tag = e.target.value; st.shown = 40; run(); });
      $('#nf-q').addEventListener('input', function (e) { st.q = e.target.value.trim(); st.shown = 40; run(); });
      more.addEventListener('click', function () { st.shown += 40; run(); });
      $('#nf-top').addEventListener('click', function (e) { var b = e.target.closest('[data-sec]'); if (b) { $('#nf-sec').value = b.dataset.sec; st.sec = b.dataset.sec; st.shown = 40; run(); } });
      wireCite(list, m, rows);
      run();
    }).catch(function () { $('#nf-count').textContent = 'The list could not be loaded.'; });
  }

  // ---------- beside each section (and as a bottom sheet on phones) ----------
  var layout = $('.act-layout[data-notif]');
  if (layout) {
    var actId = layout.dataset.act, panel = $('#nf-panel-list'), label = $('#nf-panel-sec'), data = null, byId = {};
    var sheet = null;
    function forSection(a) { return ((data && data.sections[a]) || []).map(function (x) { return { r: byId[x[0]], role: x[1] }; }).filter(function (x) { return x.r; }); }
    function secCard(x) {
      var draft = /\bdraft\b/i.test(x.r.t) ? '<span class="tag nf-st-d" title="A draft published for comments: not law until issued in final form">Draft</span>' : '';
      return card(data, x.r, actId).replace('class="nf-card"', 'class="nf-card nf-mini"').replace('<div class="nf-meta">', '<div class="nf-meta"><span class="tag ' + (x.role === 'o' ? 'nf-tag-o' : '') + '">' + (x.role === 'o' ? 'Made under this section' : 'Affects this section') + '</span>' + draft);
    }
    // History of a section: the notifications that act under or affect it, the amendment notes printed under it, and the rules and
    // regulations made under this law that cite it, in date order (oldest first, or newest first), narrowed by type.
    var order = 'asc', only = 'all', TYPES = { act: 'Act', ordinance: 'Ordinance', rules: 'Rules', regulations: 'Regulations', framework: 'Framework', manual: 'Manual', order: 'Order' };
    try { order = localStorage.getItem('ldb-tl-order') === 'desc' ? 'desc' : 'asc'; } catch (e) {}
    function events(a) {
      var out = [], t = (data && data.tl && data.tl[a]) || { notes: [], rules: [] };
      forSection(a).forEach(function (x) { out.push({ d: x.r.d || '', k: 'notif', x: x }); });
      t.notes.forEach(function (n) { out.push({ d: n[0] || '', k: 'note', kind: n[1], t: n[2] }); });
      t.rules.forEach(function (r) { out.push({ d: r[3] || '', k: 'rule', id: r[0], t: r[1], kind: TYPES[r[2]] || 'Rules', repealed: r[4] === 'r', prov: r[5], anchor: r[6] }); });
      return out;
    }
    function sorted(list) {
      var asc = order === 'asc';
      return list.map(function (e, i) { return { e: e, i: i }; }).sort(function (x, y) {
        var dx = x.e.d || '', dy = y.e.d || '';
        if (!dx || !dy) return dx === dy ? x.i - y.i : (dx ? -1 : 1);   // undated ones last either way
        return (asc ? dx.localeCompare(dy) : dy.localeCompare(dx)) || x.i - y.i;
      }).map(function (x) { return x.e; });
    }
    function evHtml(e) {
      var date = e.d ? (e.d.length === 4 ? e.d : fmtDate(e.d)) : 'Date not stated', body;
      if (e.k === 'notif') body = secCard(e.x);
      else if (e.k === 'note') body = '<div class="nf-card nf-mini"><div class="nf-meta"><span class="tag">Amendment note</span><span class="tag">' + esc(e.kind) + '</span></div><p class="small tl-note">' + esc(e.t) + '</p></div>';
      else body = '<div class="nf-card nf-mini"><div class="nf-meta"><span class="tag">' + esc(e.kind) + '</span>' + (e.repealed ? '<span class="tag nf-st-w">Repealed</span>' : '') + '</div><a class="nf-title" href="' + esc(BASE + 'acts/' + e.id + '/index.html#' + e.anchor) + '">' + esc(e.t) + '</a><p class="small muted">Cites this section in ' + (e.prov.length > 1 ? 'rules ' : 'rule ') + esc(e.prov.join(', ')) + '</p></div>';
      return '<li class="tl-ev tl-' + e.k + '"><time class="tl-date"' + (e.d ? ' datetime="' + esc(e.d) + '"' : '') + '>' + esc(date) + '</time>' + body + '</li>';
    }
    function timelineHtml(a, limit) {
      var all = events(a), cnt = { all: all.length, notif: 0, note: 0, rule: 0 };
      all.forEach(function (e) { cnt[e.k]++; });
      if (!all.length) return '';
      var list = sorted(only === 'all' ? all : all.filter(function (e) { return e.k === only; })), more = limit && list.length > limit ? list.length - limit : 0;
      if (more) list = list.slice(0, limit);
      var chipsH = [['all', 'All'], ['notif', 'Notifications'], ['note', 'Amendment notes'], ['rule', 'Rules and regulations']].filter(function (f) { return f[0] === 'all' || cnt[f[0]]; }).map(function (f) { return '<button type="button" class="tl-chip' + (only === f[0] ? ' on' : '') + '" data-tl-f="' + f[0] + '" aria-pressed="' + (only === f[0]) + '">' + f[1] + ' <span class="tl-n">' + cnt[f[0]] + '</span></button>'; }).join('');
      var html = '<div class="tl-bar" role="group" aria-label="Show only">' + chipsH + '<button type="button" class="tl-chip tl-order" data-tl-o="1" aria-label="Sort order: ' + (order === 'asc' ? 'oldest first; press for newest first' : 'newest first; press for oldest first') + '">' + (order === 'asc' ? 'Oldest first ↓' : 'Newest first ↑') + '</button></div><ol class="tl">', year = null;
      list.forEach(function (e) { var y = (e.d || '').slice(0, 4) || 'Undated'; if (y !== year) { year = y; html += '<li class="tl-year" role="presentation">' + esc(y) + '</li>'; } html += evHtml(e); });
      return html + '</ol>' + (more ? '<p class="small"><a href="notifications.html?sec=' + encodeURIComponent((document.getElementById(a) && document.getElementById(a).dataset.no) || '') + '">' + more + ' more: all notifications on this law\'s Notifications tab</a></p>' : '');
    }
    function summary(a) { var e = events(a), c = { notif: 0, note: 0, rule: 0 }; e.forEach(function (x) { c[x.k]++; }); var parts = []; if (c.notif) parts.push(c.notif + ' notification' + (c.notif === 1 ? '' : 's')); if (c.note) parts.push(c.note + ' amendment note' + (c.note === 1 ? '' : 's')); if (c.rule) parts.push(c.rule + ' rule' + (c.rule === 1 ? '' : 's') + ' or regulation' + (c.rule === 1 ? '' : 's')); return { n: e.length, text: parts.join(', ') }; }
    function nameOf(prov) { return !prov ? '' : prov.id === 'schedules' ? 'the Schedules, annexures and forms' : prov.dataset.no ? ((layout.dataset.unit || 'Section') + ' ' + prov.dataset.no).trim() : (prov.dataset.title || layout.dataset.unit || 'Section'); }
    function show(a) {
      if (!data) return; var prov = document.getElementById(a);
      var name = nameOf(prov), sm = summary(a);
      if (label) label.textContent = sm.n ? 'History of ' + name + ': ' + sm.text : (name ? name + ': nothing linked yet' : '');
      if (panel) panel.innerHTML = timelineHtml(a, 60);
      if (sheet && sheet.classList.contains('open')) sheetFill(a, name);
    }
    function sheetFill(a, name) { var h = a ? timelineHtml(a, 120) : ''; $('.nf-sheet-body', sheet).innerHTML = '<h2>History of ' + esc(name || 'this section') + '</h2>' + (h || '<p class="muted">Nothing is linked to this section yet: no notification, amendment note, rule or regulation.</p>') + (data && data.rows.length ? '<p class="small"><a href="notifications.html">All notifications on this law</a></p>' : ''); }
    // the order and type buttons, in the panel and in the phone sheet
    document.addEventListener('click', function (e) {
      var f = e.target.closest && e.target.closest('[data-tl-f]'), o = e.target.closest && e.target.closest('[data-tl-o]');
      if (!f && !o) return;
      var inSheet = !!(f || o).closest('.nf-sheet-body');   // which box the button is in: the phone sheet or the side panel
      if (f) only = f.dataset.tlF; if (o) { order = order === 'asc' ? 'desc' : 'asc'; try { localStorage.setItem('ldb-tl-order', order); } catch (x) {} }
      if (current) {
        show(current);
        // the list was redrawn: put focus back on the same button in the same box, without scrolling the page
        var sel = f ? '[data-tl-f="' + f.dataset.tlF + '"]' : '[data-tl-o]';
        var root = inSheet ? $('.nf-sheet-body', sheet) : $('#nf-panel-list'), again = root && $(sel, root);
        if (again && again.focus) again.focus({ preventScroll: true });
      }
    });
    function buildSheet() {
      sheet = document.createElement('div'); sheet.className = 'nf-sheet'; sheet.setAttribute('role', 'dialog'); sheet.setAttribute('aria-label', 'History of this section');
      sheet.innerHTML = '<div class="nf-sheet-grab"></div><button type="button" class="btn-sm nf-sheet-close">Close</button><div class="nf-sheet-body"></div>'; document.body.appendChild(sheet);
      $('.nf-sheet-close', sheet).addEventListener('click', function () { openSheet(false); });
      document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && sheet.classList.contains('open')) openSheet(false); });
    }
    var current = null;
    // with no section chosen yet: the first one on screen (or below) that has a history, else the first that has one
    function firstWithHistory() {
      var all = $$('.provision').filter(function (p) { return p.id && summary(p.id).n > 0; });
      var seen = all.filter(function (p) { return p.getBoundingClientRect().bottom > 60; })[0];
      return (seen || all[0] || {}).id || null;
    }
    function openSheet(on, a) {
      if (!sheet) buildSheet();
      if (on && !a && !current) current = firstWithHistory();
      sheet.classList.toggle('open', on); var b = $('#nf-open'); if (b) b.setAttribute('aria-expanded', on ? 'true' : 'false');
      if (on) { var id = a || current; var prov = id && document.getElementById(id); sheetFill(id, nameOf(prov)); $('.nf-sheet-close', sheet).focus(); }
    }
    getJSON('notifications/by-law/' + actId + '.json').then(function (m) {
      data = m; m.rows.forEach(function (r) { byId[r.i] = r; });
      // a small "Notifications (n)" button under each section heading that has some
      function addBadges(root) {
      $$('.provision', root).forEach(function (p) {
        var n = summary(p.id).n; if (!n || $('.nf-badge', p)) return;
        var head = $('.prov-head', p); if (!head) return;
        var b = document.createElement('button'); b.type = 'button'; b.className = 'nf-badge'; b.textContent = 'History (' + n + ')'; b.setAttribute('aria-label', 'History of this section: ' + summary(p.id).text);
        b.addEventListener('click', function () { choose(p.id); });
        head.appendChild(b);
      });
      }
      // notifications that affect the Schedules as a whole: one History button at the top of that group
      function addSchedBadge() {
        var g = $('#schedules'), n = g ? summary('schedules').n : 0; if (!g || !n || $('.nf-sched-hist', g)) return;
        var sum = $('summary', g); if (!sum) return;
        var p = document.createElement('p'); p.className = 'nf-sched-hist';
        var b = document.createElement('button'); b.type = 'button'; b.className = 'nf-badge'; b.textContent = 'History (' + n + ')'; b.setAttribute('aria-label', 'History of the Schedules as a whole: ' + summary('schedules').text);
        b.addEventListener('click', function () { choose('schedules'); });
        p.appendChild(b); sum.insertAdjacentElement('afterend', p);
      }
      addSchedBadge();
      addBadges(document);
      document.addEventListener('ldb:provisions', function (e) { addBadges(e.detail.root); });
      if (current) show(current);
    });
    // The panel follows the section being read, but a History button the reader pressed wins while its section is still on screen
    // (without this, the small scroll that brings the panel into view made the tracker switch back to the neighbouring section).
    var pinned = null;
    function pinnedOnScreen() { var el = pinned && document.getElementById(pinned); if (!el) return false; var r = el.getBoundingClientRect(); return r.bottom > 80 && r.top < window.innerHeight - 80; }
    function choose(id) {   // a History button was pressed: show that section, and make the change visible
      pinned = id; current = id; show(id);
      if (window.matchMedia('(max-width: 1280px)').matches) { openSheet(true, id); return; }
      var pn = $('#nf-panel'); if (!pn) return;
      var r = pn.getBoundingClientRect();
      if (r.bottom < 0 || r.top > window.innerHeight) pn.scrollIntoView({ block: 'nearest' });   // only when the panel is out of sight: no jolt otherwise
      pn.classList.remove('nf-flash'); void pn.offsetWidth; pn.classList.add('nf-flash');
    }
    document.addEventListener('ldb:section', function (e) {
      if (sheet && sheet.classList.contains('open')) return;
      if (pinned) { if (pinnedOnScreen()) return; pinned = null; }
      current = e.detail.id; show(current);
    });
    var ob = $('#nf-open'); if (ob) ob.addEventListener('click', function () { openSheet(!(sheet && sheet.classList.contains('open'))); });
  }
})();
