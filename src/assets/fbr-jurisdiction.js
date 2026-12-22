/* FBR jurisdiction finder: offices from fbr-jurisdiction.json (FBR's own directory), orders from the same file, the sections of the library's laws. */
(function () {
  'use strict';
  var $ = function (s) { return document.querySelector(s); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var D, st = { topic: '', city: '', type: '', q: '', shown: 40 };
  var sp = new URLSearchParams(location.search); st.topic = sp.get('t') || ''; st.city = sp.get('city') || ''; st.type = sp.get('type') || ''; st.q = sp.get('q') || '';
  fetch('fbr-jurisdiction.json').then(function (r) { return r.json(); }).then(function (d) { D = d; init(); });
  function init() {
    var cities = {}, types = {};
    D.offices.forEach(function (o) { if (o.city) cities[o.city] = 1; types[o.type] = 1; });
    Object.keys(cities).sort().forEach(function (c) { $('#fj-city').insertAdjacentHTML('beforeend', '<option>' + esc(c) + '</option>'); });
    Object.keys(types).sort().forEach(function (c) { $('#fj-type').insertAdjacentHTML('beforeend', '<option>' + esc(c) + '</option>'); });
    var tb = '<button type="button" class="chip" data-t="" aria-pressed="true">All offices</button>' + D.topics.map(function (t) { return '<button type="button" class="chip" data-t="' + t.id + '" aria-pressed="false">' + esc(t.label) + '</button>'; }).join('') +
      '<button type="button" class="chip" data-t="dg" aria-pressed="false">Audit, intelligence and other Directorates</button>';
    $('#fj-topic').innerHTML = tb;
    $('#fj-city').value = st.city; $('#fj-type').value = st.type; $('#fj-q').value = st.q;
    $('#fj-topic').addEventListener('click', function (e) { var b = e.target.closest('button[data-t]'); if (!b) return; st.topic = b.dataset.t; st.shown = 40; run(); });
    ['#fj-city', '#fj-type'].forEach(function (s) { $(s).addEventListener('change', function () { st.city = $('#fj-city').value; st.type = $('#fj-type').value; st.shown = 40; run(); }); });
    $('#fj-q').addEventListener('input', function () { st.q = this.value; st.shown = 40; run(); });
    run();
  }
  function run() {
    var u = new URL(location.href); ['t', 'city', 'type', 'q'].forEach(function (k, i) { var v = [st.topic, st.city, st.type, st.q][i]; v ? u.searchParams.set(k, v) : u.searchParams.delete(k); }); history.replaceState(null, '', u);
    document.querySelectorAll('#fj-topic button').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.t === st.topic ? 'true' : 'false'); });
    var topic = D.topics.filter(function (t) { return t.id === st.topic; })[0];
    var words = st.q.toLowerCase().split(/\s+/).filter(Boolean);
    var rows = D.offices.filter(function (o) {
      if (topic && o.kind !== topic.office) return false;
      if (st.topic === 'dg' && o.kind !== 'dg') return false;
      if (st.city && o.city !== st.city) return false;
      if (st.type && o.type !== st.type) return false;
      var hay = (o.name + ' ' + o.city + ' ' + o.address + ' ' + o.email + ' ' + o.type).toLowerCase();
      return words.every(function (w) { return hay.indexOf(w) >= 0; });
    });
    var basis = $('#fj-basis');
    if (topic) {
      basis.hidden = false;
      basis.innerHTML = '<h2>' + esc(topic.label) + ': where the law deals with it</h2><ul>' + topic.sections.map(function (s) { return '<li><strong>' + esc(s.role) + '</strong>: <a href="' + esc(s.href) + '">' + esc(s.law) + ', ' + esc(s.no) + ' ' + esc(s.title) + '</a></li>'; }).join('') + '</ul>' +
        '<p class="small"><a href="notifications.html?reg=fbr&amp;q=' + encodeURIComponent(topic.id === 'customs' ? 'customs' : topic.label) + '">FBR notifications on ' + esc(topic.label.toLowerCase()) + '</a> · <a href="notifications.html?reg=fbr&amp;q=jurisdiction">Jurisdiction orders</a></p>';
    } else basis.hidden = true;
    $('#fj-count').textContent = rows.length + ' office' + (rows.length === 1 ? '' : 's') + (st.city ? ' in ' + st.city : '');
    $('#fj-list').innerHTML = rows.slice(0, st.shown).map(card).join('') + (rows.length > st.shown ? '<li><button type="button" class="btn-sm" id="fj-more">Show more (' + (rows.length - st.shown) + ')</button></li>' : '');
    var TAXMAP = { income: 'Income tax', sales: 'Sales tax', excise: 'Federal excise', customs: 'Customs' };
    var ords = Object.keys(D.orderIds).map(function (k) { return D.orderIds[k]; }).filter(function (r) {
      if (st.city && (r.places || []).indexOf(st.city) < 0) return false;
      if (TAXMAP[st.topic] && (r.taxes || []).indexOf(TAXMAP[st.topic]) < 0) return false;
      if (words.length) { var h = (r.title + ' ' + r.no + ' ' + (r.said || '') + ' ' + (r.places || []).join(' ')).toLowerCase(); if (!words.every(function (w) { return h.indexOf(w) >= 0; })) return false; }
      return !!(st.city || TAXMAP[st.topic] || words.length);
    }).sort(function (a, b) { return b.date < a.date ? -1 : 1; });
    $('#fj-orders').innerHTML = ords.length ? '<h2 class="fj-list-h">Jurisdiction orders that fit (' + ords.length + ')</h2><ul class="fj-ord-list">' + ords.slice(0, 30).map(function (r) { return '<li><a href="' + esc(r.url) + '" rel="noopener" target="_blank">' + esc(r.date) + ' · ' + esc(r.no) + '</a>' + ((r.taxes || []).length ? ' <span class="fj-tax">' + esc(r.taxes.join(', ')) + '</span>' : '') + ((r.places || []).length ? ' <span class="fj-tax">' + esc(r.places.join(', ')) + '</span>' : '') + (r.said ? '<div class="small muted">' + esc(r.said) + '</div>' : '') + '</li>'; }).join('') + '</ul>' + (ords.length > 30 ? '<p class="small muted">Showing the newest 30. Narrow by city, subject or words.</p>' : '') : '';
    var m = $('#fj-more'); if (m) m.addEventListener('click', function () { st.shown += 40; run(); });
  }
  function card(o) {
    var orders = (o.orders || []).map(function (id) { var r = D.orderIds[id]; return r ? '<li><a href="' + esc(r.url) + '" rel="noopener" target="_blank">' + esc(r.date) + ' · ' + esc(r.no) + '</a>' + ((r.taxes || []).length ? ' <span class="fj-tax">' + esc(r.taxes.join(', ')) + '</span>' : '') + (r.said ? '<div class="small muted">' + esc(r.said) + '</div>' : '') + '</li>' : ''; }).join('');
    var q = encodeURIComponent((o.type.split(' ')[0] + ' ' + o.city).trim());
    return '<li class="fj-card"><span class="fj-type fj-' + o.kind + '">' + esc(o.type) + '</span><h3>' + esc(o.name) + '</h3>' +
      '<p class="fj-addr">' + esc(o.address) + (o.city ? ' · ' + esc(o.city) : '') + '</p>' +
      '<p class="fj-contact">' + (o.phone ? esc(o.phone) : '') + (o.email ? ' · <a href="mailto:' + esc(o.email) + '">' + esc(o.email) + '</a>' : '') + '</p>' +
      (orders ? '<details class="fj-orders"><summary>' + o.orders.length + ' jurisdiction order' + (o.orders.length === 1 ? '' : 's') + ' naming this office</summary><ul>' + orders + '</ul></details>' : '') +
      '<p class="small"><a href="notifications.html?reg=fbr&amp;q=' + q + '">Search orders for ' + esc(o.type.split(' ')[0] + ' ' + o.city) + '</a></p></li>';
  }
})();
