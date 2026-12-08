// Search suggestions for every search box: grey completion as you type (Tab or → accepts), and a panel under the box with
// laws and rules (short names, Repealed / Amended tags), notifications and section headings, narrowed by type buttons.
// Data: suggest-core.json (laws, names; small, cached offline) and suggest-more.json (notifications, section headings; fetched
// on the first keystroke). Everything runs in the reader's browser: nothing typed is sent anywhere.
//   search boxes (home, search page, Workspace): the panel opens laws, notifications and sections; a completion runs the search.
//   filter boxes (Index, Search guide, Inspector, Notifications hub): the panel only completes the words in the box, which then filters in place.
(function () {
  var BASE = document.body.dataset.base || '';
  var MODES = { q: 'search', wq: 'search', 'idx-filter': 'filter', 'guide-filter': 'filter', 'insp-q': 'filter', 'nf-q': 'filter' };
  var REG = { fbr: 'FBR', secp: 'SECP', psx: 'PSX', cdc: 'CDC', fmu: 'FMU', ccp: 'CCP', ipo: 'IPO', epza: 'EPZA' };
  var KIND = { sro: 'S.R.O.', notification: 'Notification', 'jurisdiction order': 'Order', circular: 'Circular', rules: 'Rules', 'general order': 'General order', guideline: 'Guideline', directive: 'Directive', notice: 'Notice' };
  var TYPE = { act: 'Act', ordinance: 'Ordinance', rules: 'Rules', regulations: 'Regulations', framework: 'Framework', manual: 'Manual', order: 'Order' };

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function nz(t) { return String(t || '').toLowerCase().replace(/[.’']/g, '').replace(/[^a-z0-9]+/g, ' ').trim(); }
  function lev(a, b) { if (Math.abs(a.length - b.length) > 1) return 9; var i, j, p = [], c; for (j = 0; j <= b.length; j++) p[j] = j; for (i = 1; i <= a.length; i++) { c = [i]; for (j = 1; j <= b.length; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); p = c; } return p[b.length]; }
  function tokScore(tok, words) {   // 1: a word starts with it; .6: one typo away (words only, never numbers)
    var best = 0, i, w, alpha = /^[a-z]+$/.test(tok);
    for (i = 0; i < words.length; i++) { w = words[i]; if (w.indexOf(tok) === 0) return 1; if (alpha && tok.length >= 4 && best < .6 && lev(tok, w.slice(0, tok.length)) <= 1) best = .6; }
    return best;
  }
  function score(toks, words) { var s = 0, i, t; for (i = 0; i < toks.length; i++) { t = tokScore(toks[i], words); if (!t) return 0; s += t; } return s; }
  function hl(text, toks) {
    var out = esc(text);
    toks.forEach(function (t) { t = t.replace(/[^a-z0-9]/g, ''); if (t.length < 2) return; out = out.replace(new RegExp('(^|[^a-z0-9])(' + t + ')', 'ig'), function (m, a, b) { return a + '<mark>' + b + '</mark>'; }); });
    return out;
  }
  function noYear(t) { return t.replace(/,?\s*\(?((19|20)\d\d)\)?\s*$/, ''); }

  // ---------- data, loaded once and shared by every box ----------
  var D = null, coreP = null, moreP = null, moreReady = false;
  function loadCore() {
    if (coreP) return coreP;
    coreP = fetch(BASE + 'suggest-core.json').then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function (c) {
      D = { laws: c.laws, notifs: [], secs: [], phrases: [], byTitle: {}, byId: {} };
      var seen = {};
      function add(p) { p = p.trim(); var k = nz(p); if (p.length < 3 || p.length > 60 || seen[k]) return; seen[k] = 1; D.phrases.push({ p: p, k: k }); }
      D.laws.forEach(function (l) {
        l.w = nz([l.t, l.s, l.n, l.k, l.pa].join(' ')).split(' '); l.tw = nz(l.t).split(' ');
        D.byTitle[l.t] = l; D.byId[l.id] = l;
        (l.k || '').split('|').forEach(function (x) { x = x.trim(); if (x && !/^(section|s\.?r\.?o)/i.test(x)) add(x); });
        add(noYear(l.t));
      });
      return D;
    });
    return coreP;
  }
  function loadMore() {
    if (moreP) return moreP;
    moreP = loadCore().then(function () { return fetch(BASE + 'suggest-more.json'); }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function (m) {
      D.notifs = m.notifs.map(function (x) { var o = { r: x[0], k: x[1], n: x[2], d: x[3], t: x[4], l: x[5], st: x[6] }; o.w = nz([o.t, o.n, KIND[o.k] || o.k, REG[o.r] || o.r].join(' ')).split(' '); o.ts = o.d ? Date.parse(o.d) : 0; return o; });
      D.secs = m.secs.map(function (x) { return { a: x[0], n: x[1], t: x[2], an: x[3], w: nz(x[2]).split(' ') }; });
      moreReady = true; return D;
    }).catch(function () { moreP = null; });   // offline: laws and names still work
    return moreP;
  }

  // ---------- search ----------
  function run(raw, big) {
    var toks = nz(raw).split(' ').filter(Boolean), full = nz(raw);
    var res = { toks: toks, comp: [], laws: [], lTotal: 0, notifs: [], nTotal: 0, secs: [], sTotal: 0 };
    if (!toks.length || !D) return res;
    D.phrases.forEach(function (p) {
      var starts = p.k.indexOf(full) === 0, ok = starts, w;
      if (!ok) { w = p.k.split(' '); ok = toks.every(function (t, i) { return i === toks.length - 1 ? w.some(function (x) { return x.indexOf(t) === 0; }) : w.indexOf(t) > -1; }); }
      if (ok && p.k !== full) res.comp.push({ p: p.p, k: p.k, starts: starts, s: (starts ? 10 : 0) - p.p.length / 20 });
    });
    res.comp.sort(function (a, b) { return b.s - a.s; }); res.comp = res.comp.slice(0, 4);
    var L = [];
    D.laws.forEach(function (l) {
      var s = score(toks, l.w); if (!s) return;
      if (l.tw.join(' ').indexOf(full) > -1) s += 1.5; else if (nz(l.k).indexOf(full) > -1) s += 1;
      if (l.tw[0] && l.tw[0].indexOf(toks[0]) === 0) s += .4;
      if (l.st === 'r') s -= .35;
      if (!l.pa) s += .25;
      L.push({ l: l, s: s });
    });
    L.sort(function (a, b) { return b.s - a.s; }); res.lTotal = L.length; res.laws = L.slice(0, big ? 8 : 5);
    if (D.notifs.length) {
      var N = D.notifs.filter(function (n) { return score(toks, n.w) >= toks.length * .99; });
      N.sort(function (a, b) { return b.ts - a.ts; }); res.nTotal = N.length; res.notifs = N.slice(0, big ? 8 : 4);
    }
    if (D.secs.length) {
      var m = /^(?:s|sec|section|sections|rule|rules|regulation|reg)?\s*(\d+[a-z]?)$/.exec(full), S;
      if (m) S = D.secs.filter(function (s) { return nz(s.n) === m[1]; });
      else S = toks.some(function (t) { return t.length > 2; }) ? D.secs.filter(function (s) { return score(toks, s.w) >= toks.length * .99; }) : [];
      S.sort(function (a, b) { return (a.a === 'companies-act-2017' ? 0 : 1) - (b.a === 'companies-act-2017' ? 0 : 1); });
      res.sTotal = S.length; res.secs = S.slice(0, big ? 8 : 4);
    }
    return res;
  }

  function tagFor(l) { return l.st === 'r' ? '<span class="sg-tag bad">Repealed ' + esc((l.rd || '').slice(0, 4)) + '</span>' : l.st === 'a' ? '<span class="sg-tag soft">Amended</span>' : ''; }

  // ---------- one box ----------
  var uid = 0;
  function attach(inp, mode) {
    var id = 'sg' + (++uid), host = inp.closest('form') || inp.parentElement, panel = document.createElement('div'), ghost = document.createElement('div'), live = document.createElement('div');
    host.classList.add('sg-host');
    panel.className = 'sg-panel'; panel.id = id + '-list'; panel.setAttribute('role', 'listbox'); panel.setAttribute('aria-label', 'Suggestions'); panel.hidden = true;
    ghost.className = 'sg-ghost'; ghost.setAttribute('aria-hidden', 'true');
    live.className = 'sr-only'; live.setAttribute('aria-live', 'polite');
    host.appendChild(ghost); host.appendChild(panel); host.appendChild(live);
    inp.setAttribute('role', 'combobox'); inp.setAttribute('aria-autocomplete', 'both'); inp.setAttribute('aria-controls', panel.id); inp.setAttribute('aria-expanded', 'false'); inp.setAttribute('autocomplete', 'off');
    var items = [], sel = -1, filter = 'all', openIt = false, lastRaw = null, complete = '';
    var search = mode === 'search', hub = inp.id === 'nf-q' && !inp.closest('#panel-notif');

    function close() { openIt = false; panel.hidden = true; inp.setAttribute('aria-expanded', 'false'); inp.removeAttribute('aria-activedescendant'); sel = -1; ghost.textContent = ''; complete = ''; }
    function fill(text, thenSubmit) {
      inp.value = text; inp.dispatchEvent(new Event('input', { bubbles: true }));
      if (thenSubmit && inp.form && inp.form.requestSubmit) { close(); inp.form.requestSubmit(); } else { inp.focus(); }
    }
    function row(it, i) {
      return '<div class="sg-row" role="option" id="' + id + '-o' + i + '" data-i="' + i + '" aria-selected="false">' + it.html + (it.ins ? '<button type="button" class="sg-ins" data-ins="' + i + '" tabindex="-1" aria-label="Copy into the box to edit">↖</button>' : '') + '</div>';
    }
    function group(name, count, rows) { return rows.length ? '<div class="sg-grp" role="presentation"><div class="sg-gh"><span>' + name + '</span>' + (count ? '<span>' + count + '</span>' : '') + '</div>' + rows.join('') + '</div>' : ''; }
    function placeGhost() {
      var cs = getComputedStyle(inp), hr = host.getBoundingClientRect(), ir = inp.getBoundingClientRect();
      ghost.style.font = cs.font;   // the font shorthand resets line-height, so it comes first
      ghost.style.left = (ir.left - hr.left + parseFloat(cs.borderLeftWidth) + parseFloat(cs.paddingLeft)) + 'px';
      ghost.style.top = (ir.top - hr.top + parseFloat(cs.borderTopWidth)) + 'px'; ghost.style.height = (ir.height - parseFloat(cs.borderTopWidth) - parseFloat(cs.borderBottomWidth)) + 'px';
      ghost.style.lineHeight = ghost.style.height; ghost.style.letterSpacing = cs.letterSpacing; ghost.style.maxWidth = (ir.width - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)) + 'px';
    }
    function placePanel() {   // directly under the box: as wide as the box, or the whole form when the box sits in one
      var hr = host.getBoundingClientRect(), ir = inp.getBoundingClientRect(), wide = host.tagName === 'FORM';
      var left = wide ? 0 : ir.left - hr.left;
      panel.style.top = (ir.bottom - hr.top + 6) + 'px'; panel.style.left = left + 'px';
      panel.style.width = Math.max(wide ? hr.width : ir.width, Math.min(360, document.documentElement.clientWidth - 24)) + 'px';
    }
    function draw() {
      var raw = inp.value, r = run(raw, search), toks = r.toks, html = '';
      items = []; sel = -1;
      function push(it) { items.push(it); return row(it, items.length - 1); }
      if (!toks.length || !D) { close(); return; }
      var showL = filter === 'all' || filter === 'laws', showN = filter === 'all' || filter === 'notifs', showS = filter === 'all' || filter === 'secs';
      if (!search) { showN = hub; showS = false; }
      // completions (named topics and laws that continue what is typed)
      if (filter === 'all') html += group('Search for', '', r.comp.map(function (c) {
        var rest = c.starts ? c.p.slice(raw.trim().length) : '';
        return push({ kind: 'q', text: c.p, ins: true, html: '<span class="sg-ico">⌕</span><div class="sg-main"><div class="sg-t">' + (rest ? esc(c.p.slice(0, c.p.length - rest.length)) + '<b>' + esc(rest) + '</b>' : hl(c.p, toks)) + '</div></div>' });
      }));
      if (showL) html += group('Laws and rules', r.lTotal > r.laws.length ? r.lTotal + ' match' : '', r.laws.map(function (x) {
        var l = x.l; return push({ kind: 'law', l: l, ins: true, html: '<span class="sg-ico">§</span><div class="sg-main"><div class="sg-t">' + hl(l.s, toks) + '</div><div class="sg-sub">' + esc([TYPE[l.ty] || l.ty, l.n, l.pa && l.pa !== l.t && D.byTitle[l.pa] ? 'under ' + D.byTitle[l.pa].s : ''].filter(Boolean).join(' · ')) + '</div></div>' + tagFor(l) });
      }));
      if (showN) html += group('Notifications', r.nTotal > r.notifs.length ? r.nTotal + ' match' : '', r.notifs.map(function (n) {
        var st = n.st === 'w' ? '<span class="sg-tag bad">Withdrawn</span>' : n.st === 'a' ? '<span class="sg-tag soft">Amended</span>' : n.st === 'd' ? '<span class="sg-tag kind">Draft</span>' : '';
        return push({ kind: 'notif', n: n, ins: false, html: '<span class="sg-ico">✉</span><div class="sg-main"><div class="sg-t">' + hl((KIND[n.k] || n.k) + (n.n ? ' ' + n.n : '') + ' — ' + n.t, toks) + '</div><div class="sg-sub">' + esc((REG[n.r] || n.r) + (n.d ? ' · ' + n.d : '')) + '</div></div>' + st });
      }));
      if (showS) html += group('Sections', r.sTotal > r.secs.length ? r.sTotal + ' match' : '', r.secs.map(function (s) {
        var l = D.byId[s.a]; return push({ kind: 'sec', s: s, ins: false, html: '<span class="sg-ico">¶</span><div class="sg-main"><div class="sg-t">' + hl((l && l.u ? l.u : 'Section') + ' ' + s.n + ' — ' + s.t, toks) + '</div><div class="sg-sub">' + esc(l ? l.s : s.a) + '</div></div>' + (l ? tagFor(l) : '') });
      }));
      if (search) {
        var cnt = { all: r.lTotal + r.nTotal + r.sTotal, laws: r.lTotal, notifs: r.nTotal, secs: r.sTotal };
        html = '<div class="sg-bar" role="group" aria-label="Show only">' + [['all', 'All'], ['laws', 'Laws and rules'], ['notifs', 'Notifications'], ['secs', 'Sections']].map(function (f) {
          return '<button type="button" class="sg-chip' + (filter === f[0] ? ' on' : '') + '" data-filter="' + f[0] + '" aria-pressed="' + (filter === f[0]) + '">' + f[1] + ' <span class="sg-n">' + (!moreReady && f[0] !== 'all' && f[0] !== 'laws' ? '…' : cnt[f[0]]) + '</span></button>';
        }).join('') + '</div>' + html;
      }
      if (!items.length) html += '<div class="sg-empty">Nothing matches “' + esc(raw) + '”. Check the spelling or try a shorter word.</div>';
      panel.innerHTML = html;
      openIt = true; panel.hidden = false; placePanel(); inp.setAttribute('aria-expanded', 'true');
      live.textContent = items.length ? items.length + ' suggestions' : 'No suggestions';
      // grey completion: the best name that continues exactly what is typed
      complete = ''; ghost.textContent = '';
      var c0 = r.comp[0];
      if (c0 && c0.starts && raw === raw.replace(/^\s+/, '') && document.activeElement === inp) {
        complete = c0.p; placeGhost();
        ghost.innerHTML = '<span class="sg-hide">' + esc(raw) + '</span><span class="sg-rest">' + esc(c0.p.slice(raw.length)) + '</span>';
      }
    }
    function paintSel() {
      var rows = panel.querySelectorAll('.sg-row'), i;
      for (i = 0; i < rows.length; i++) rows[i].setAttribute('aria-selected', String(i === sel));
      if (sel > -1) { inp.setAttribute('aria-activedescendant', id + '-o' + sel); if (rows[sel].scrollIntoView) rows[sel].scrollIntoView({ block: 'nearest' }); } else inp.removeAttribute('aria-activedescendant');
    }
    function choose(i) {
      var it = items[i]; if (!it) return;
      if (it.kind === 'q') return fill(it.text, search);
      if (it.kind === 'law') { if (search) { close(); location.href = BASE + 'acts/' + it.l.id + '/index.html'; } else fill(it.l.t); return; }
      if (it.kind === 'notif') { if (search) { close(); location.href = BASE + 'notifications.html?q=' + encodeURIComponent(it.n.n || it.n.t); } else fill(it.n.n || it.n.t); return; }
      if (it.kind === 'sec') { close(); location.href = BASE + 'acts/' + it.s.a + '/index.html#' + it.s.an; }
    }
    function update() {
      var raw = inp.value; if (raw === lastRaw && openIt) return; lastRaw = raw;
      if (!raw.trim()) { close(); return; }
      loadCore().then(function () { draw(); }, close);
      if (nz(raw).length >= 2 && (search || hub)) loadMore().then(function () { if (inp.value === raw && openIt) { lastRaw = null; draw(); } });
    }
    inp.addEventListener('input', update);
    inp.addEventListener('focus', function () { loadCore(); if (inp.value.trim()) { lastRaw = null; update(); } });
    inp.addEventListener('blur', function () { setTimeout(function () { if (document.activeElement !== inp) close(); }, 120); });
    inp.addEventListener('keydown', function (e) {
      var n = items.length;
      if (e.key === 'ArrowDown' && openIt && n) { e.preventDefault(); sel = (sel + 1) % n; paintSel(); }
      else if (e.key === 'ArrowUp' && openIt && n) { e.preventDefault(); sel = sel <= 0 ? n - 1 : sel - 1; paintSel(); }
      else if (e.key === 'Enter' && openIt && sel > -1) { e.preventDefault(); e.stopImmediatePropagation(); choose(sel); }
      else if (e.key === 'Escape' && openIt) { e.preventDefault(); e.stopPropagation(); close(); }
      else if ((e.key === 'Tab' || e.key === 'ArrowRight') && complete && inp.selectionStart === inp.value.length && !e.shiftKey) { e.preventDefault(); inp.value = complete; inp.dispatchEvent(new Event('input', { bubbles: true })); }
    });
    panel.addEventListener('mousedown', function (e) { e.preventDefault(); });
    panel.addEventListener('click', function (e) {
      var b = e.target.closest('[data-ins]'), f = e.target.closest('[data-filter]'), r = e.target.closest('.sg-row');
      if (b) { var it = items[+b.dataset.ins]; fill((it.kind === 'law' ? it.l.t.replace(/,?\s*\(?((19|20)\d\d)\)?\s*$/, '') : it.text) + ' '); }
      else if (f) { filter = f.dataset.filter; lastRaw = null; draw(); }
      else if (r) choose(+r.dataset.i);
    });
    window.addEventListener('resize', function () { if (openIt) { placePanel(); if (complete) placeGhost(); } });
  }

  // ---------- boxes with their own list of words (a law's headings, a form's name, the command palette): ghost completion and, optionally, a short panel ----------
  //   o.items()  -> [{t: text to complete or insert, s: small grey note}]   o.panel: false for ghost only   o.tab: false when Tab is used by the page
  //   o.pick(item) runs after a panel row is chosen   o.load(): promise to wait for before items() has data
  function attachLocal(inp, o) {
    if (!inp || inp.dataset.sgOn) return; inp.dataset.sgOn = '1';
    var id = 'sg' + (++uid), host = o.host || inp.closest('form') || inp.parentElement, ghost = document.createElement('div'), panel = null;
    host.classList.add('sg-host'); ghost.className = 'sg-ghost'; ghost.setAttribute('aria-hidden', 'true'); host.appendChild(ghost);
    if (o.panel !== false) {
      panel = document.createElement('div'); panel.className = 'sg-panel'; panel.id = id + '-list'; panel.setAttribute('role', 'listbox'); panel.setAttribute('aria-label', 'Suggestions'); panel.hidden = true; host.appendChild(panel);
      inp.setAttribute('aria-controls', panel.id); inp.setAttribute('aria-autocomplete', 'list');
    }
    var shown = [], sel = -1, complete = '', ready = !o.load;
    function place() {
      var cs = getComputedStyle(inp), hr = host.getBoundingClientRect(), ir = inp.getBoundingClientRect();
      ghost.style.font = cs.font; ghost.style.left = (ir.left - hr.left + parseFloat(cs.borderLeftWidth) + parseFloat(cs.paddingLeft)) + 'px';
      ghost.style.top = (ir.top - hr.top + parseFloat(cs.borderTopWidth)) + 'px'; ghost.style.height = (ir.height - parseFloat(cs.borderTopWidth) - parseFloat(cs.borderBottomWidth)) + 'px';
      ghost.style.lineHeight = ghost.style.height; ghost.style.letterSpacing = cs.letterSpacing; ghost.style.maxWidth = (ir.width - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)) + 'px';
      if (panel) { panel.style.top = (ir.bottom - hr.top + 6) + 'px'; panel.style.left = (ir.left - hr.left) + 'px'; panel.style.width = Math.max(ir.width, Math.min(340, document.documentElement.clientWidth - 24)) + 'px'; }
    }
    function close() { sel = -1; complete = ''; ghost.textContent = ''; if (panel) { panel.hidden = true; inp.setAttribute('aria-expanded', 'false'); inp.removeAttribute('aria-activedescendant'); } }
    function draw() {
      var raw = inp.value, toks = nz(raw).split(' ').filter(Boolean); sel = -1;
      if (!toks.length) { close(); return; }
      var low = raw.toLowerCase(), hits = [], seen = {};
      (o.items() || []).forEach(function (it) {
        var k = nz(it.t); if (!k || seen[k + '|' + (it.s || '')]) return;
        var w = k.split(' '), ok = toks.every(function (t) { return w.some(function (x) { return x.indexOf(t) === 0; }); });
        if (ok) { seen[k + '|' + (it.s || '')] = 1; hits.push({ it: it, st: it.t.toLowerCase().indexOf(low) === 0 }); }
      });
      hits.sort(function (a, b) { return (b.st - a.st) || (a.it.t.length - b.it.t.length); });
      shown = hits.slice(0, 6).map(function (h) { return h.it; });
      var c0 = hits.filter(function (h) { return h.st && h.it.t.toLowerCase() !== low; })[0];
      complete = ''; ghost.textContent = '';
      if (c0 && document.activeElement === inp && raw === raw.replace(/^\s+/, '')) { complete = c0.it.t; place(); ghost.innerHTML = '<span class="sg-hide">' + esc(raw) + '</span><span class="sg-rest">' + esc(c0.it.t.slice(raw.length)) + '</span>'; }
      if (!panel) return;
      panel.innerHTML = shown.map(function (it, i) { return '<div class="sg-row" role="option" id="' + id + '-o' + i + '" data-i="' + i + '" aria-selected="false"><div class="sg-main"><div class="sg-t">' + hl(it.t, toks) + '</div>' + (it.s ? '<div class="sg-sub">' + esc(it.s) + '</div>' : '') + '</div><button type="button" class="sg-ins" data-ins="' + i + '" tabindex="-1" aria-label="Copy into the box to edit">↖</button></div>'; }).join('');
      panel.hidden = !shown.length; inp.setAttribute('aria-expanded', String(!!shown.length)); if (shown.length) place();
    }
    function paint() { var rows = panel ? panel.querySelectorAll('.sg-row') : [], i; for (i = 0; i < rows.length; i++) rows[i].setAttribute('aria-selected', String(i === sel)); if (sel > -1) inp.setAttribute('aria-activedescendant', id + '-o' + sel); else inp.removeAttribute('aria-activedescendant'); }
    function pickRow(i) { var it = shown[i]; if (!it) return; inp.value = it.t; inp.dispatchEvent(new Event('input', { bubbles: true })); close(); if (o.pick) o.pick(it); }
    function update() { if (ready) draw(); else o.load().then(function () { ready = true; draw(); }, function () {}); }
    inp.addEventListener('input', update);
    inp.addEventListener('focus', function () { if (inp.value.trim()) update(); });
    inp.addEventListener('blur', function () { setTimeout(function () { if (document.activeElement !== inp) close(); }, 120); });
    inp.addEventListener('keydown', function (e) {
      var n = shown.length;
      if (panel && e.key === 'ArrowDown' && !panel.hidden && n) { e.preventDefault(); sel = (sel + 1) % n; paint(); }
      else if (panel && e.key === 'ArrowUp' && !panel.hidden && n) { e.preventDefault(); sel = sel <= 0 ? n - 1 : sel - 1; paint(); }
      else if (panel && e.key === 'Enter' && sel > -1) { e.preventDefault(); e.stopImmediatePropagation(); pickRow(sel); }
      else if (e.key === 'Escape' && panel && !panel.hidden) { e.preventDefault(); e.stopPropagation(); close(); }
      else if (complete && inp.selectionStart === inp.value.length && !e.shiftKey && (e.key === 'ArrowRight' || (e.key === 'Tab' && o.tab !== false))) { e.preventDefault(); inp.value = complete; inp.dispatchEvent(new Event('input', { bubbles: true })); }
    });
    if (panel) {
      panel.addEventListener('mousedown', function (e) { e.preventDefault(); });
      panel.addEventListener('click', function (e) {
        var b = e.target.closest('[data-ins]'), r = e.target.closest('.sg-row');
        if (b) { inp.value = shown[+b.dataset.ins].t + ' '; inp.dispatchEvent(new Event('input', { bubbles: true })); inp.focus(); } else if (r) pickRow(+r.dataset.i);
      });
    }
  }

  // for the pages that complete from their own words (law pages, Compare, Find a form) and for the command palette
  var API = {
    attachLocal: attachLocal,
    // grey completion from the library's names and topics only (the palette lists its own results)
    ghost: function (inp, o) { o = o || {}; attachLocal(inp, { panel: false, tab: o.tab, load: loadCore, items: function () { return D ? D.phrases.map(function (p) { return { t: p.p }; }) : []; } }); },
    // notifications and section headings that match (for the palette)
    lookup: function (q) { return loadMore().then(function () { return D && moreReady ? run(q, false) : null; }); },
    // start fetching the notifications and headings (the command palette calls this when it opens)
    preload: function () { loadMore(); }
  };
  window.LDBSuggest = API;
  (window.LDBSuggestQ || []).forEach(function (f) { try { f(API); } catch (e) {} });
  window.LDBSuggestQ = [];

  function init() {
    Array.prototype.forEach.call(document.querySelectorAll('input[type=search]'), function (inp) {
      var m = MODES[inp.id]; if (m && !inp.dataset.sgOn) { inp.dataset.sgOn = '1'; attach(inp, m); }
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
