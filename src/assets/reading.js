/* Reading experience helpers (19 Dec 2026): tables get a name bar (copy, enlarge) and scroll cues; schedule and form pages get
   centred titles and label/fill-in-line fields. Nothing here changes a word of the law: it only adds classes and controls. */
(function () {
  'use strict';
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  function cues(w) {
    var l = w.scrollLeft > 4, r = w.scrollLeft + w.clientWidth < w.scrollWidth - 4;
    w.classList.toggle('can-left', l); w.classList.toggle('can-right', r);
  }
  function tableText(w) {
    return $$('tr', w).map(function (tr) { return $$('th,td', tr).map(function (c) { return c.textContent.replace(/\s+/g, ' ').trim(); }).join('\t'); }).join('\n');
  }
  function enhanceTables(root) {
    $$('.tbl-wrap:not([data-rd])', root).forEach(function (w) {
      w.dataset.rd = '1';
      var bar = document.createElement('div'); bar.className = 'tbl-bar';
      var name = document.createElement('span'); name.className = 'tbl-name'; name.textContent = (w.getAttribute('aria-label') || 'Table');
      var gap = document.createElement('span'); gap.className = 'tbl-gap';
      var copy = document.createElement('button'); copy.type = 'button'; copy.textContent = 'Copy table'; copy.title = 'Copy as tab-separated text (pastes into a spreadsheet)';
      var big = document.createElement('button'); big.type = 'button'; big.textContent = 'Enlarge'; big.setAttribute('aria-pressed', 'false');
      bar.appendChild(name); bar.appendChild(gap); bar.appendChild(copy); bar.appendChild(big);
      w.parentNode.insertBefore(bar, w);
      copy.addEventListener('click', function () {
        var t = tableText(w);
        (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(function () { copy.textContent = 'Copied'; setTimeout(function () { copy.textContent = 'Copy table'; }, 1500); }, function () { copy.textContent = 'Copy failed'; });
      });
      big.addEventListener('click', function () {
        var on = w.classList.toggle('tbl-expanded'); big.textContent = on ? 'Close' : 'Enlarge'; big.setAttribute('aria-pressed', on ? 'true' : 'false');
        if (on) bar.style.cssText = 'position:fixed;top:1vh;right:3vw;z-index:61;background:var(--bg);padding:4px 8px;border-radius:8px;margin:0'; else bar.style.cssText = '';
        cues(w);
      });
      w.addEventListener('scroll', function () { cues(w); }, { passive: true });
      cues(w);
    });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') $$('.tbl-wrap.tbl-expanded').forEach(function (w) { var b = w.previousElementSibling; if (b) { var btn = b.querySelectorAll('button')[1]; if (btn) btn.click(); } }); });
  }

  var FIELD = /^([A-Za-z][^:_\n]{1,48}?)\s*:\s*(?:<span class="blank">.*?<\/span><\/span>)?\s*$/;
  function enhanceSheets(root) {
    $$('.sched-fold .prov-body:not([data-rd])', root).forEach(function (b) {
      b.dataset.rd = '1';
      var ps = $$(':scope > p', b), n = 0;
      ps.forEach(function (p, i) {
        var t = p.textContent.trim();
        if (!t) return;
        if (i < 3 && t.length < 95 && !/[.;,]$/.test(t) && !p.classList.contains('l1')) { p.classList.add(n === 0 ? 'sch-title' : 'sch-sub'); n++; return; }
        if (t.length < 70 && t === t.toUpperCase() && /[A-Z]{4}/.test(t) && !p.classList.contains('l1')) { p.classList.add('sch-sub'); return; }
        if (p.querySelector('.blank') && FIELD.test(p.innerHTML.trim())) {
          var m = FIELD.exec(p.innerHTML.trim());
          p.classList.add('sch-field'); p.innerHTML = '<span>' + m[1] + ':</span><span class="blank"><span class="sr-only">blank</span></span>';
        }
      });
    });
  }
  function run(root) { enhanceTables(root); enhanceSheets(root); }
  run(document);
  document.addEventListener('ldb:provisions', function () { run(document); });
  // folds that open later (large laws load later Parts on demand)
  var mo = new MutationObserver(function () { if (mo.t) return; mo.t = setTimeout(function () { mo.t = 0; run(document); }, 120); });
  mo.observe(document.body, { childList: true, subtree: true });
})();

/* "See it as printed": the frame is made only when the block is opened, so a page with many forms stays light */
document.addEventListener('toggle', function (ev) {
  var d = ev.target;
  if (!d || !d.classList || !d.classList.contains('printed') || !d.open) return;
  var h = d.querySelector('.printed-frame');
  if (!h || h.firstChild) return;
  var f = document.createElement('iframe');
  f.src = h.dataset.src + (h.dataset.src.indexOf('#') < 0 ? '#' : '&') + 'toolbar=1&navpanes=0&view=FitH';
  f.title = 'As printed: ' + (h.dataset.title || 'form'); f.loading = 'lazy';
  h.appendChild(f);
}, true);

/* the four numbers at the top of the home page count up once (skipped for people who prefer less motion) */
(function () {
  if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  Array.prototype.forEach.call(document.querySelectorAll('.stat-tiles strong'), function (el) {
    var txt = el.textContent, n = parseInt(txt.replace(/[^0-9]/g, ''), 10);
    if (!n || n < 20) return;
    var t0 = null, dur = 900;
    function step(t) { if (t0 === null) t0 = t; var p = Math.min(1, (t - t0) / dur), v = Math.round(n * (1 - Math.pow(1 - p, 3))); el.textContent = v.toLocaleString('en'); if (p < 1) requestAnimationFrame(step); else el.textContent = txt; }
    requestAnimationFrame(step);
  });
})();
