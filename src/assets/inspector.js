// Inspector (inspector.html): two tabs.
//  Laws: filter the instruments by words and by state; a link to #i-<id> opens that instrument.
//  Notifications: the life of each notification (issued → amended or withdrawn by a later one, what it amends or withdraws),
//  fetched on first use from notifications/lifecycle.json; #notifications opens the tab and #n-<id> opens one notification.
(function () {
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function nz(t) { return String(t || '').toLowerCase().replace(/[.’']/g, ''); }   // "S.R.O. 1350" and "sro 1350" find the same instruments

  // ---------- tabs ----------
  var tabLaws = document.getElementById('tab-laws'), tabNotif = document.getElementById('tab-notif');
  var panLaws = document.getElementById('panel-laws'), panNotif = document.getElementById('panel-notif');
  var notifStarted = false;
  function showTab(which, focus) {
    var n = which === 'notif';
    tabLaws.setAttribute('aria-selected', n ? 'false' : 'true'); tabLaws.tabIndex = n ? -1 : 0;
    tabNotif.setAttribute('aria-selected', n ? 'true' : 'false'); tabNotif.tabIndex = n ? 0 : -1;
    panLaws.hidden = n; panNotif.hidden = !n;
    if (focus) (n ? tabNotif : tabLaws).focus();
    if (n && !notifStarted) { notifStarted = true; loadNotifications(); }
  }
  if (tabLaws && tabNotif) {
    tabLaws.addEventListener('click', function () { showTab('laws'); history.replaceState(null, '', location.pathname + location.search); });
    tabNotif.addEventListener('click', function () { showTab('notif'); history.replaceState(null, '', '#notifications'); });
    [tabLaws, tabNotif].forEach(function (t) {
      t.addEventListener('keydown', function (ev) {
        if (ev.key === 'ArrowRight' || ev.key === 'ArrowLeft' || ev.key === 'Home' || ev.key === 'End') {
          ev.preventDefault();
          var toNotif = ev.key === 'End' || ev.key === 'ArrowRight';
          showTab(toNotif ? 'notif' : 'laws', true);
        }
      });
    });
  }

  // ---------- laws, rules and regulations ----------
  var q = document.getElementById('insp-q');
  if (q) {
    var items = Array.prototype.slice.call(document.querySelectorAll('.insp-item'));
    var count = document.getElementById('insp-count');
    var chips = Array.prototype.slice.call(document.querySelectorAll('.insp-tools [data-f]'));
    var mode = '';
    items.forEach(function (d) { d.setAttribute('data-nq', nz(d.getAttribute('data-q'))); });
    var SERIOUS = /\b(repealed-shown-in-force|repeal-unexplained|replacement-missing|amendments-pending)\b/;
    var apply = function () {
      var words = nz(q.value.trim()).split(/\s+/).filter(Boolean), shown = 0;
      items.forEach(function (d) {
        var ok = words.every(function (w) { return d.getAttribute('data-nq').indexOf(w) > -1; });
        if (ok && mode === '!action') ok = SERIOUS.test(d.getAttribute('data-issues'));
        else if (ok && mode === '!pending') ok = /\bamendments-pending\b/.test(d.getAttribute('data-issues'));
        else if (ok && mode) ok = d.getAttribute('data-state') === mode;
        d.hidden = !ok; if (ok) shown++;
        if (ok && words.length) d.open = true;
      });
      count.textContent = shown === items.length ? items.length + ' instruments' : shown + ' of ' + items.length + ' instruments';
    };
    q.addEventListener('input', apply);
    chips.forEach(function (b) {
      b.addEventListener('click', function () {
        mode = b.getAttribute('data-f');
        chips.forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
        apply();
      });
    });
    apply();
  }

  // ---------- notifications ----------
  var DATA = null, ROWS = [], VIEW = [], SHOWN = 0, STEP = 40, nmode = '';
  var nq = document.getElementById('nf-q'), nreg = document.getElementById('nf-reg'), nlist = document.getElementById('nf-list');
  var nmore = document.getElementById('nf-more'), nstatus = document.getElementById('nf-status'), ncount = document.getElementById('nf-count');
  var BY = {};
  var STATE = { amended: ['Amended', 'warn'], withdrawn: ['Withdrawn', 'bad'], draft: ['Draft', 'other'], none: ['None recorded', 'ok'] };
  var KIND = { sro: 'S.R.O.', notification: 'Notification', 'jurisdiction order': 'Jurisdiction order', circular: 'Circular', rules: 'Rules', 'general order': 'General order', guideline: 'Guideline', directive: 'Directive', notice: 'Notice' };
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  function fmt(d) { if (!d) return ''; var p = d.split('-'); return p[2] ? +p[2] + ' ' + MONTHS[+p[1] - 1] + ' ' + p[0] : p[0]; }
  function hub(r) { return 'notifications.html?q=' + encodeURIComponent(r.n || r.t); }
  function ref(x) {   // a notification named by a later or earlier one: its number, linked to its own entry here when we hold it
    var t = BY[x[0]];
    return '<a href="#n-' + esc(x[0]) + '" data-open="' + esc(x[0]) + '">' + esc(x[1] || (t && t.t) || 'notification') + '</a>' + (x[3] ? ' <span class="muted small">(' + esc(fmt(x[3])) + ')</span>' : '');
  }
  function lawLink(x) { return '<a href="acts/' + esc(x[0]) + '/index.html#' + esc(x[1]) + '">' + esc(DATA.laws[x[0]] || x[0]) + (x[2] ? ', ' + esc(x[2]) : '') + '</a>'; }
  function body(r) {
    var ev = [];
    ev.push('<li class="t-made"><time>' + esc(fmt(r.d) || 'Date not recorded') + '</time><span><strong>Issued</strong> by ' + esc(DATA.regsFull[r.r] || DATA.regs[r.r] || r.r) + ' — ' + esc(KIND[r.k] || r.k) + (r.n ? ' ' + esc(r.n) : '') + '</span></li>');
    if (r.o.length) ev.push('<li class="t-edition"><time></time><span><strong>Acts under</strong> ' + r.o.map(lawLink).join('; ') + '</span></li>');
    if (r.af.length) ev.push('<li class="t-edition"><time></time><span><strong>Affects</strong> ' + r.af.map(lawLink).join('; ') + '</span></li>');
    r.on.forEach(function (x) { ev.push('<li class="t-amend"><time>' + esc(fmt(r.d)) + '</time><span><strong>' + (x[2] === 'withdraws' ? 'Withdraws' : 'Amends') + '</strong> ' + ref(x) + '</span></li>'); });
    r.by.slice().sort(function (a, b) { return (a[3] || '').localeCompare(b[3] || ''); }).forEach(function (x) {
      ev.push('<li class="' + (x[2] === 'withdraws' ? 't-repeal' : 't-amend') + '"><time>' + esc(fmt(x[3]) || 'date not stated') + '</time><span><strong>' + (x[2] === 'withdraws' ? 'Withdrawn' : 'Amended') + ' by</strong> ' + ref(x) + '</span></li>');
    });
    if (r.st === 'draft') ev.push('<li class="t-later"><time></time><span><strong>Draft</strong> for comments: not law until issued in final form</span></li>');
    if (r.z) ev.push('<li class="t-later"><time></time><span><strong>Link</strong> the regulator’s file no longer opens at its address</span></li>');
    return '<div class="insp-body"><ol class="insp-tl">' + ev.join('') + '</ol><p class="small"><a href="' + esc(hub(r)) + '">Open in Notifications</a>' + (r.u ? ' · <a href="' + esc(/^https?:/.test(r.u) ? r.u : r.u) + '" target="_blank" rel="noopener">PDF</a>' : '') + '</p></div>';
  }
  function item(r) {
    var s = STATE[r.st] || STATE.none;
    var tags = '<span class="badge ' + s[1] + '">' + s[0] + '</span>' + (r.on.length ? ' <span class="badge soft">Amends or withdraws ' + r.on.length + '</span>' : '');
    return '<li><details class="fold insp-item insp-nitem" id="n-' + esc(r.i) + '" data-fold="closed"><summary class="sched-sum"><span class="insp-sum"><span class="insp-t">' + esc(r.t) + '</span> ' + tags +
      ' <span class="muted small">' + esc(DATA.regs[r.r] || r.r) + (r.n ? ' · ' + esc(r.n) : '') + (r.d ? ' · ' + esc(fmt(r.d)) : '') + '</span></span></summary>' + body(r) + '</details></li>';
  }
  function filter() {
    var words = nz(nq.value.trim()).split(/\s+/).filter(Boolean), reg = nreg.value;
    VIEW = ROWS.filter(function (r) {
      if (reg && r.r !== reg) return false;
      if (nmode === 'acting' ? !r.on.length : nmode && r.st !== nmode) return false;
      return words.every(function (w) { return r._q.indexOf(w) > -1; });
    });
    SHOWN = 0; nlist.innerHTML = ''; more();
    ncount.textContent = VIEW.length === ROWS.length ? ROWS.length.toLocaleString('en-GB') + ' notifications' : VIEW.length.toLocaleString('en-GB') + ' of ' + ROWS.length.toLocaleString('en-GB');
    nstatus.textContent = VIEW.length ? '' : 'Nothing matches.';
  }
  function more() {
    var next = VIEW.slice(SHOWN, SHOWN + STEP);
    nlist.insertAdjacentHTML('beforeend', next.map(item).join(''));
    SHOWN += next.length;
    nmore.hidden = SHOWN >= VIEW.length;
    nmore.textContent = 'Show ' + Math.min(STEP, VIEW.length - SHOWN) + ' more (' + (VIEW.length - SHOWN).toLocaleString('en-GB') + ' left)';
  }
  function openNotif(id) {
    var r = BY[id]; if (!r) return;
    var d = document.getElementById('n-' + id);
    if (!d) {   // not drawn yet: clear the filters and draw up to it
      nq.value = ''; nreg.value = ''; nmode = ''; setChip('');
      filter();
      var idx = VIEW.indexOf(r);
      while (idx >= SHOWN) more();
      d = document.getElementById('n-' + id);
    }
    if (d) { d.open = true; d.scrollIntoView({ block: 'center' }); d.querySelector('summary').focus({ preventScroll: true }); }
  }
  function setChip(m) { Array.prototype.forEach.call(document.querySelectorAll('#nf-chips [data-nf]'), function (x) { x.setAttribute('aria-pressed', x.getAttribute('data-nf') === m ? 'true' : 'false'); }); }
  function loadNotifications() {
    if (!nq) return;
    var base = location.pathname.replace(/[^/]*$/, '');
    fetch(base + 'notifications/lifecycle.json').then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then(function (d) {
      DATA = d; ROWS = d.rows;
      ROWS.forEach(function (r) {
        BY[r.i] = r;
        r._q = nz([r.t, r.n, r.k, d.regs[r.r] || r.r, r.r].concat(r.o.concat(r.af).map(function (x) { return (d.laws[x[0]] || x[0]) + ' ' + (x[2] || ''); })).concat(r.by.concat(r.on).map(function (x) { return x[1]; })).join(' '));
      });
      nq.disabled = false;
      nq.addEventListener('input', filter); nreg.addEventListener('change', filter);
      Array.prototype.forEach.call(document.querySelectorAll('#nf-chips [data-nf]'), function (b) {
        b.addEventListener('click', function () { nmode = b.getAttribute('data-nf'); setChip(nmode); filter(); });
      });
      nmore.addEventListener('click', more);
      nlist.addEventListener('click', function (ev) {   // a link to another notification opens it here
        var a = ev.target.closest && ev.target.closest('a[data-open]'); if (!a) return;
        if (BY[a.getAttribute('data-open')]) { ev.preventDefault(); history.replaceState(null, '', '#n-' + a.getAttribute('data-open')); openNotif(a.getAttribute('data-open')); }
      });
      filter();
      var m = /^#n-(.+)$/.exec(decodeURIComponent(location.hash)); if (m) openNotif(m[1]);
    }).catch(function () { nstatus.textContent = 'The notifications’ history could not be loaded. Every notification can be read in the Notifications hub.'; });
  }

  // ---------- routing by hash ----------
  function route() {
    var h = decodeURIComponent(location.hash.slice(1));
    if (h === 'notifications' || /^n-/.test(h)) {
      showTab('notif');
      if (/^n-/.test(h) && DATA) openNotif(h.slice(2));
    } else if (h) {
      var d = document.getElementById(h);
      if (d && d.classList.contains('insp-item') && d.id.indexOf('i-') === 0) { showTab('laws'); d.hidden = false; d.open = true; d.scrollIntoView(); }
    }
  }
  window.addEventListener('hashchange', route);
  route();
})();
