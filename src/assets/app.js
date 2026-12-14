// Legal Databank client: theme, citation tools, My shelf, contents filter, search and offline support.
(function () {
  'use strict';

  var BASE = document.body.dataset.base || '';
  var PAGE = document.body.dataset.page;
  var SHELF_KEY = 'ldb-shelf';

  // ---------- small utilities ----------
  function store(key, value) {
    try {
      if (value === undefined) return JSON.parse(localStorage.getItem(key) || 'null');
      localStorage.setItem(key, JSON.stringify(value));
    } catch (_) {
      return null;
    }
  }

  // Life of an instrument beside its name (data from the Inspector: repealed with its year, or amended).
  function lifeBadge(a) {
    if (a.repealed || a.status === 'repealed') return ' <span class="badge bad life-tag">Repealed' + (typeof a.repealed === 'string' && a.repealed ? ' ' + a.repealed.slice(0, 4) : '') + '</span>';
    if (a.amended) return ' <span class="badge soft life-tag" title="Amended by ' + a.amended + ' instrument' + (a.amended === 1 ? '' : 's') + '">Amended</span>';
    return '';
  }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  // ---------- progress feedback shared by every search box ----------
  // A thin bar at the top of the window while something downloads or works; real progress where the size is known.
  var Busy = (function () {
    var bar = null, n = 0;
    function el() {
      if (!bar) { bar = document.createElement('div'); bar.className = 'ldb-topbar'; bar.setAttribute('aria-hidden', 'true'); bar.innerHTML = '<span></span>'; document.body.appendChild(bar); }
      return bar;
    }
    return {
      start: function () { n++; var b = el(); b.classList.add('on', 'ind'); b.firstChild.style.width = ''; },
      set: function (f) { var b = el(); b.classList.add('on'); b.classList.remove('ind'); b.firstChild.style.width = Math.max(3, Math.min(100, f * 100)) + '%'; },
      stop: function () { n = Math.max(0, n - 1); if (!n && bar) { bar.classList.remove('on', 'ind'); bar.firstChild.style.width = '0'; } }
    };
  })();
  window.LDBBusy = Busy;
  var SPIN = '<span class="ldb-spin" aria-hidden="true"></span>';
  function mb(n) { return (n / 1e6).toFixed(n < 1e7 ? 1 : 0); }
  // fetch a JSON file and report bytes as they arrive (the size comes from a small companion file, since compressed
  // responses do not say how large the unpacked file is)
  function fetchJsonProgress(url, expected, onp) {
    return fetch(url).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      if (!r.body || !r.body.getReader || !window.TextDecoder) return r.json();
      var reader = r.body.getReader(), chunks = [], got = 0;
      var pump = function () {
        return reader.read().then(function (x) {
          if (x.done) return;
          chunks.push(x.value); got += x.value.length; if (onp) onp(got, expected || 0);
          return pump();
        });
      };
      return pump().then(function () {
        var all = new Uint8Array(got), o = 0;
        chunks.forEach(function (c) { all.set(c, o); o += c.length; });
        return JSON.parse(new TextDecoder().decode(all));
      });
    });
  }
  function skeletonHtml(n) {
    var rows = '';
    for (var i = 0; i < (n || 3); i++) rows += '<div class="ldb-skel" aria-hidden="true"><i style="width:38%"></i><i style="width:94%"></i><i style="width:72%"></i></div>';
    return rows;
  }

  function reEscape(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  var toastTimer;
  function toast(msg) {
    var el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.classList.remove('show');
    }, 2200);
  }

  function copy(text, label) {
    function fallback() {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        toast(label + ' copied');
      } catch (_) {
        toast('Copy failed. Select the text manually.');
      }
      document.body.removeChild(ta);
    }
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(function () {
        toast(label + ' copied');
      }, fallback);
    } else {
      fallback();
    }
  }

  // Wraps each match of `terms` in <mark>, escaping everything else.
  function highlight(raw, terms) {
    var t = terms.filter(Boolean);
    if (!t.length) return esc(raw);
    var re = new RegExp('(^|[^a-z0-9])(' + t.map(reEscape).sort(function (a, b) { return b.length - a.length; }).join('|') + ')', 'ig');
    var out = '';
    var last = 0;
    var m;
    while ((m = re.exec(raw))) {
      var at = m.index + m[1].length;
      out += esc(raw.slice(last, at)) + '<mark>' + esc(m[2]) + '</mark>';
      last = at + m[2].length;
      if (!m[0].length) re.lastIndex++;
    }
    return out + esc(raw.slice(last));
  }

  // Search words match only at the start of a word, so "gst" does not find "amongst" and "ITO" not "monitoring".
  function wordStart(t) {
    return new RegExp('(?:^|[^a-z0-9])' + reEscape(t), 'g');
  }
  function countWord(re, text) {
    re.lastIndex = 0;
    var n = 0;
    while (re.exec(text)) n++;
    return n;
  }
  function hasWord(re, text) {
    re.lastIndex = 0;
    return re.test(text);
  }

  // ---------- long home-page lists are fetched when their fold is first opened ----------
  function loadLazy(box) {
    if (!box || box.dataset.state) return;
    box.dataset.state = 'loading';
    fetch(box.dataset.src)
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (j) { box.innerHTML = j.html; box.dataset.state = 'done'; })
      .catch(function () { box.dataset.state = ''; box.innerHTML = '<p class="muted">The list could not be loaded. Try again, or use the <a href="contents.html">Index</a>.</p>'; });
  }
  document.querySelectorAll('details.category').forEach(function (d) {
    var box = d.querySelector('.cat-lazy');
    if (!box) return;
    d.addEventListener('toggle', function () { if (d.open) loadLazy(box); });
    if (d.open) loadLazy(box);
  });
  if (location.hash && /^#cat-/.test(location.hash)) { var tgt = document.getElementById(location.hash.slice(1)); if (tgt && tgt.tagName === 'DETAILS') { tgt.open = true; } }

  // ---------- design (skin) and browser colour ----------
  function syncBrowserColour() {
    try {
      var m = document.querySelector('meta[name="theme-color"]');
      var c = getComputedStyle(document.documentElement).getPropertyValue('--surface').trim();
      if (m && c) m.setAttribute('content', c);
    } catch (_) {}
  }
  var skinSel = document.getElementById('skin-select');
  if (skinSel) {
    skinSel.value = document.documentElement.dataset.skin || '';
    skinSel.addEventListener('change', function () {
      var v = skinSel.value;
      if (v) document.documentElement.dataset.skin = v;
      else delete document.documentElement.dataset.skin;
      try {
        if (v) localStorage.setItem('ldb-skin', v);
        else localStorage.removeItem('ldb-skin');
      } catch (_) {}
      syncBrowserColour();
    });
  }
  syncBrowserColour();

  // ---------- theme ----------
  var themeBtn = document.getElementById('theme-toggle');
  if (themeBtn) {
    themeBtn.addEventListener('click', function () {
      var root = document.documentElement;
      var current = root.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
      var next = current === 'dark' ? 'light' : 'dark';
      root.dataset.theme = next;
      try {
        localStorage.setItem('ldb-theme', next);
      } catch (_) {}
      syncBrowserColour();
    });
  }

  // ---------- My shelf ----------
  function shelf() {
    return store(SHELF_KEY) || [];
  }
  function shelfKey(item) {
    return item.act + '#' + item.no;
  }
  function isSaved(act, no) {
    return shelf().some(function (s) {
      return s.act === act && s.no === no;
    });
  }
  function toggleSaved(item) {
    var list = shelf();
    var k = shelfKey(item);
    var exists = list.some(function (s) { return shelfKey(s) === k; });
    list = exists ? list.filter(function (s) { return shelfKey(s) !== k; }) : [item].concat(list);
    store(SHELF_KEY, list);
    return !exists;
  }

  function shelfItemHtml(s) {
    return (
      '<li class="shelf-item"><a href="' + BASE + 'acts/' + esc(s.act) + '/index.html#' + esc(s.anchor) + '">' +
      '<span class="act-title">' + esc(s.unit + ' ' + s.no + ' — ' + s.title) + '</span>' +
      '<span class="act-meta">' + esc(s.actTitle) + '</span></a>' +
      '<button type="button" class="linkish" data-remove="' + esc(shelfKey(s)) + '">Remove</button></li>'
    );
  }

  function renderShelf(el, limit) {
    var list = shelf();
    if (limit && !list.length) {
      el.innerHTML = '';
      return;
    }
    if (!list.length) {
      el.innerHTML = '<p class="empty">Nothing saved yet. Open an instrument and press <em>Save</em> on a provision.</p>';
      return;
    }
    var shown = limit ? list.slice(0, limit) : list;
    el.innerHTML =
      (limit ? '<h2 class="shelf-heading">My shelf</h2>' : '') +
      '<ul class="act-list">' + shown.map(shelfItemHtml).join('') + '</ul>' +
      (limit && list.length > limit ? '<p><a href="' + BASE + 'shelf.html">See all ' + list.length + ' saved provisions</a></p>' : '') +
      (!limit ? '<p><button type="button" class="btn" id="copy-shelf">Copy all citations</button></p>' : '');
    el.querySelectorAll('[data-remove]').forEach(function (b) {
      b.addEventListener('click', function () {
        store(SHELF_KEY, shelf().filter(function (s) { return shelfKey(s) !== b.dataset.remove; }));
        renderShelf(el, limit);
      });
    });
    var all = el.querySelector('#copy-shelf');
    if (all) {
      all.addEventListener('click', function () {
        copy(list.map(function (s) { return s.cite; }).join('\n'), 'Citations');
      });
    }
  }

  // ---------- instrument page ----------
  var actEl = document.querySelector('.act-layout');
  if (actEl) {
    var actId = actEl.dataset.act;
    var actTitle = actEl.dataset.actTitle;
    var unit = actEl.dataset.unit;

    function bindProvision(prov) {
      if (prov.dataset.bound) return;
      prov.dataset.bound = '1';
      var no = prov.dataset.no;
      var pin = prov.querySelector('[data-action="pin"]');
      function syncPin() {
        if (!pin) return; // schedules have no Save button
        var on = isSaved(actId, no);
        pin.setAttribute('aria-pressed', on ? 'true' : 'false');
        pin.textContent = on ? 'Saved' : 'Save';
      }
      syncPin();

      prov.querySelector('.prov-tools').addEventListener('click', function (ev) {
        var btn = ev.target.closest('button');
        if (!btn) return;
        var cite = prov.dataset.cite;
        var url = location.href.split('#')[0].split('?')[0] + '#' + prov.id;
        var action = btn.dataset.action;
        if (action === 'cite') copy(cite, 'Citation');
        if (action === 'link') copy(url, 'Link');
        if (action === 'quote') {
          var body = Array.prototype.map
            .call(prov.querySelectorAll('.prov-body p'), function (p) {
              var level = Number((p.className.match(/l(\d)/) || [0, 0])[1]);
              var clean = p.cloneNode(true);
              clean.querySelectorAll('.fnref').forEach(function (x) { x.remove(); });
              return new Array(level + 1).join('    ') + clean.textContent.replace(/\s{2,}/g, ' ').trim();
            })
            .join('\n');
          copy(no + '. ' + prov.dataset.title + '.—\n' + body + '\n\n— ' + cite, 'Quotation');
        }
        if (action === 'pin') {
          var added = toggleSaved({
            act: actId,
            actTitle: actTitle,
            unit: unit,
            no: no,
            title: prov.dataset.title,
            anchor: prov.id,
            cite: cite,
            savedAt: new Date().toISOString(),
          });
          syncPin();
          toast(added ? 'Saved to My shelf' : 'Removed from My shelf');
        }
      });
    }
    document.querySelectorAll('.provision').forEach(bindProvision);

    // Large laws: Parts after the first are fetched when opened (each is also a page of its own, part-N.html).
    var loadingParts = {};
    function loadPart(d) {
      if (!d.classList.contains('lazy')) return Promise.resolve(false);
      if (loadingParts[d.id]) return loadingParts[d.id];
      d.setAttribute('aria-busy', 'true');
      loadingParts[d.id] = fetch(d.dataset.src)
        .then(function (r) { if (!r.ok) throw new Error('part'); return r.text(); })
        .then(function (html) {
          var src = new DOMParser().parseFromString(html, 'text/html').getElementById(d.id);
          if (!src) throw new Error('part');
          Array.prototype.slice.call(d.children).forEach(function (c) { if (c.tagName !== 'SUMMARY') d.removeChild(c); });
          Array.prototype.slice.call(src.children).forEach(function (c) { if (c.tagName !== 'SUMMARY') d.appendChild(document.importNode(c, true)); });
          d.classList.remove('lazy');
          d.removeAttribute('aria-busy');
          d.querySelectorAll('.provision').forEach(bindProvision);
          if (typeof setNotes === 'function' && showNotes && showNotes.checked) setNotes(true);
          if (typeof tocItems !== 'undefined') tocItems = null;
          document.dispatchEvent(new CustomEvent('ldb:provisions', { detail: { root: d } }));
          return true;
        })
        .catch(function () {
          d.removeAttribute('aria-busy');
          loadingParts[d.id] = null;
          var n = d.querySelector('.lazy-note');
          if (n) n.textContent = 'This part could not be loaded. Open it as its own page: ' + d.id.replace('fold-', '') + '.';
          return false;
        });
      return loadingParts[d.id];
    }
    function loadAll() {
      return Promise.all(Array.prototype.map.call(document.querySelectorAll('details.part.lazy'), function (d) { return loadPart(d); }));
    }
    // Ctrl/Cmd+F: the browser can only search what is on the page, so every Part is loaded and opened (once) as the reader starts to search
    var findLoaded = false;
    document.addEventListener('keydown', function (e) {
      if (findLoaded || !(e.ctrlKey || e.metaKey) || (e.key !== 'f' && e.key !== 'F') || !document.querySelector('details.part.lazy')) return;
      findLoaded = true;
      toast('Loading every part of this law so the browser can search all of it…');
      var parts = Array.prototype.slice.call(document.querySelectorAll('details.part'));
      loadAll().then(function () { parts.forEach(function (d) { d.open = true; }); });
    });
    document.querySelectorAll('details.part.lazy').forEach(function (d) {
      d.addEventListener('toggle', function () { if (d.open) loadPart(d); });
    });
    // the Part that holds a provision, found through the contents list
    function ensureHash() {
      var id = location.hash && decodeURIComponent(location.hash.slice(1));
      if (!id || document.getElementById(id)) return Promise.resolve(false);
      var a = document.querySelector('.toc-list a[href$="#' + id + '"]');
      var fold = a && a.closest('details.toc-fold');
      var d = fold && document.getElementById(fold.dataset.part);
      if (!d || !d.classList.contains('lazy')) return Promise.resolve(false);
      d.open = true;
      return loadPart(d);
    }
    // a contents link to a later Part points at that Part's page (works without scripts); with scripts the Part opens here
    var tocList = document.querySelector('.toc-list');
    if (tocList) tocList.addEventListener('click', function (e) {
      var a = e.target.closest('a');
      var h = a && a.getAttribute('href');
      var i = h ? h.indexOf('.html#') : -1;
      if (i < 0 || h.indexOf('part-') !== 0) return;
      e.preventDefault();
      var id = h.slice(i + 6);
      if (location.hash === '#' + id) ensureHash().then(function () { var el = document.getElementById(id); if (el) el.scrollIntoView(); });
      else location.hash = '#' + id;
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-print]'), function (b) {
      b.addEventListener('click', function () { loadAll().then(function () { window.print(); }); });
    });

    // Contents filter: matches the words of each provision's full text, not only its heading,
    // shows how many times they occur in each provision and the total.
    var filter = document.getElementById('toc-filter');
    if (filter) {
      // complete from this law's own headings (search suggestions, assets/suggest.js)
      (function (f) { if (window.LDBSuggest) f(window.LDBSuggest); else (window.LDBSuggestQ = window.LDBSuggestQ || []).push(f); })(function (S) {
        S.attachLocal(filter, { items: function () {
          return Array.prototype.map.call(document.querySelectorAll('.toc-list a'), function (a) { var c = a.cloneNode(true); Array.prototype.forEach.call(c.querySelectorAll('.toc-hits'), function (x) { x.remove(); }); return { t: c.textContent.replace(/\s+/g, ' ').trim() }; });
        } });
      });
      var tocItems = null;
      var norm = function (t) { return t.toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/\s+/g, ' '); };
      var prepare = function () {
        tocItems = [];
        document.querySelectorAll('.toc-list > li').forEach(function (part) {
          part.querySelectorAll('ol li').forEach(function (li) {
            var a = li.querySelector('a');
            var id = a && decodeURIComponent((a.getAttribute('href') || '').split('#').pop());
            var prov = id && document.getElementById(id);
            var badge = document.createElement('span');
            badge.className = 'toc-hits';
            if (a) a.appendChild(badge);
            tocItems.push({ part: part, li: li, badge: badge, head: norm(li.textContent), text: prov ? norm(prov.textContent) : '' });
          });
        });
      };
      var status = document.getElementById('toc-status');
      // Schedules, annexures and forms are shown only as links into the PDF; their words are fetched
      // once (schedule-text/<id>.json) so the filter can count them too.
      var sched = null, schedRows = null, schedLoading = false;
      var loadSched = function () {
        var layout = document.querySelector('.act-layout');
        schedRows = document.querySelectorAll('[data-sched]');
        if (sched || schedLoading || !layout || !schedRows.length) return;
        schedLoading = true;
        fetch(BASE + 'schedule-text/' + layout.dataset.act + '.json').then(function (r) { return r.ok ? r.json() : null; })
          .then(function (j) { sched = j ? j.s.map(function (x) { return norm(x.x); }) : []; run(); })
          .catch(function () { sched = []; });
      };
      filter.addEventListener('input', function () {
        loadSched();
        var lazyLeft = document.querySelector('details.part.lazy');
        if (lazyLeft && status && filter.value.trim().length > 1) { status.innerHTML = SPIN + ' Loading every part of this law to search it\u2026'; Busy.start(); }
        loadAll().then(function () { if (lazyLeft) Busy.stop(); run(); }, function () { if (lazyLeft) Busy.stop(); if (status) status.textContent = 'Some parts could not be loaded: the count covers the parts on the page.'; run(); });
      });
      function run() {
        if (!tocItems) prepare();
        var q = norm(filter.value.trim());
        var total = 0, provisions = 0, shown = new Set();
        tocItems.forEach(function (it) {
          var n = 0;
          if (q.length > 1) {
            for (var i = it.text.indexOf(q); i !== -1; i = it.text.indexOf(q, i + q.length)) n++;
          }
          var hit = !q || n > 0 || it.head.indexOf(q) !== -1;
          it.li.hidden = !hit;
          it.badge.textContent = q && n ? n : '';
          if (hit) shown.add(it.part);
          if (q && hit) { provisions++; total += n; }
        });
        document.querySelectorAll('.toc-list > li').forEach(function (part) { part.hidden = !shown.has(part); });
        var schedHits = 0, schedTotal = 0;
        if (schedRows) schedRows.forEach(function (li) {
          var old = li.querySelector('.toc-hits'); if (old) old.remove();
          var t = sched && sched[+li.getAttribute('data-sched')];
          var n = 0;
          if (q.length > 1 && t) for (var i = t.indexOf(q); i !== -1; i = t.indexOf(q, i + q.length)) n++;
          if (n) {
            var b = document.createElement('span'); b.className = 'toc-hits'; b.textContent = n; li.querySelector('a').appendChild(b);
            schedHits++; schedTotal += n;
          }
        });
        if (status) {
          var parts = [];
          if (provisions) parts.push(total + ' time' + (total === 1 ? '' : 's') + ' in ' + provisions + ' ' + (provisions === 1 ? 'provision' : 'provisions'));
          if (schedHits) parts.push(schedTotal + ' time' + (schedTotal === 1 ? '' : 's') + ' in ' + schedHits + ' schedule' + (schedHits === 1 ? '' : 's') + ' or annexure' + (schedHits === 1 ? '' : 's') + ' (listed under \u201cSchedules and annexures\u201d, opening in the PDF)');
          status.textContent = !q ? '' : parts.length ? 'Found ' + parts.join('; ') + '.' : 'Not found in the text of this instrument' + (schedRows && schedRows.length && !sched ? ' (still checking its schedules\u2026)' : '') + '.';
        }
      }
    }

    // "Show amendment notes" opens every notes list on the page; the choice is remembered.
    var showNotes = document.getElementById('show-notes');
    var NOTES_KEY = 'ldb-show-notes';
    function setNotes(open) {
      document.querySelectorAll('details.prov-fns').forEach(function (d) { d.open = open; });
    }
    if (showNotes) {
      showNotes.checked = store(NOTES_KEY) === true;
      if (showNotes.checked) setNotes(true);
      showNotes.addEventListener('change', function () {
        setNotes(showNotes.checked);
        store(NOTES_KEY, showNotes.checked);
      });
    }

    // A link to a note (#s-2-fn-9-14) opens the notes list that holds it.
    function revealHash() {
      var el = location.hash && document.getElementById(decodeURIComponent(location.hash.slice(1)));
      if (!el) return null;
      var d = el.closest('details');
      if (d) d.open = true;
      return el;
    }
    window.addEventListener('hashchange', function () { ensureHash().then(function (loaded) { var el = revealHash(); if (loaded && el) el.scrollIntoView(); }); });

    // Highlight search terms passed from the search page (?hl=...)
    var hl = new URLSearchParams(location.search).get('hl');
    ensureHash().then(function (loaded) {
      var target = revealHash();
      if (loaded && target) target.scrollIntoView();
      if (hl && target) {
        var terms = parseQuery(hl).terms;
        var blocks = target.matches('li') ? [target] : target.querySelectorAll('.prov-body p');
        Array.prototype.forEach.call(blocks, function (p) {
          p.innerHTML = highlight(p.textContent, terms);
        });
        target.classList.add('flash');
        target.scrollIntoView({ block: 'center' });
      }
    });
  }

  // ---------- search ----------
  function norm(s) {
    return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '');
  }

  function parseQuery(q) {
    var phrases = [];
    var rest = q.replace(/"([^"]+)"/g, function (_, p) {
      phrases.push(p.trim().toLowerCase());
      return ' ';
    });
    var words = rest.toLowerCase().split(/\s+/).filter(function (w) { return w.length > 1 || /\d/.test(w); });
    return { phrases: phrases, words: words, terms: phrases.concat(words) };
  }

  function findAct(index, text) {
    var n = norm(text);
    if (!n) return null;
    var best = null;
    index.acts.forEach(function (a) {
      var names = [a.title, a.id].concat(a.aliases).map(norm);
      if (names.indexOf(n) !== -1) best = best || a;
    });
    if (best) return best;
    index.acts.forEach(function (a) {
      if (!best && norm(a.title).indexOf(n) === 0) best = a;
    });
    return best;
  }

  // "s 111 ITO", "section 3 AMLA", "rule 1 ITR", "ITO s. 111", "CA 2017 204"
  function jump(index, q) {
    var m =
      /^\s*(?:s|sec|section|r|rule|reg|regulation)\.?\s*(\d+[a-z]*)\s+(?:of\s+(?:the\s+)?)?(.+)$/i.exec(q) ||
      null;
    var no, actText;
    if (m) {
      no = m[1];
      actText = m[2];
    } else {
      m = /^\s*(.+?)\s+(?:s|sec|section|r|rule|reg|regulation)?\.?\s*(\d+[a-z]*)\s*$/i.exec(q);
      if (!m) return null;
      actText = m[1];
      no = m[2];
    }
    var act = findAct(index, actText);
    if (!act) return null;
    var prov = index.provisions.find(function (p) {
      return p.act === act.id && p.no && p.no.toLowerCase() === no.toLowerCase();
    });
    return prov ? { act: act, prov: prov } : null;
  }

  function runSearch(index, q, cat, type) {
    var parsed = parseQuery(q);
    if (!parsed.terms.length) return [];
    var res = parsed.terms.map(wordStart);
    var acts = {};
    index.acts.forEach(function (a) { acts[a.id] = a; });
    var out = [];
    index.provisions.forEach(function (p) {
      var a = acts[p.act];
      if (cat && a.categories.indexOf(cat) === -1) return;
      if (type && a.type !== type) return;
      var st = (document.getElementById('f-status') || {}).value;
      if ((st === 'repealed' && a.status !== 'repealed') || (st === 'in-force' && a.status === 'repealed') || (st === 'verified' && !a.verified)) return;
      var title = p.title.toLowerCase();
      var text = p.text.toLowerCase();
      var actHay = (a.title + ' ' + a.aliases.join(' ')).toLowerCase();
      var score = 0;
      var ok = res.every(function (re) {
        var inTitle = hasWord(re, title);
        var hits = countWord(re, text);
        var inText = hits > 0;
        var inAct = hasWord(re, actHay);
        if (inTitle) score += 10;
        if (inText) score += 2 + Math.min(hits - 1, 5);
        if (inAct) score += 1;
        return inTitle || inText || inAct;
      });
      if (!ok) return;
      parsed.phrases.forEach(function () { score += 3; });
      out.push({ p: p, a: a, score: score });
    });
    out.sort(function (x, y) { return y.score - x.score; });
    return out;
  }

  function snippet(text, terms) {
    var lower = text.toLowerCase();
    var at = -1;
    terms.some(function (t) {
      var m = wordStart(t).exec(lower);
      at = m ? m.index + m[0].length - t.length : -1;
      return at !== -1;
    });
    var start = Math.max(0, at - 90);
    var s = text.slice(start, start + 260).replace(/\n/g, ' ');
    return (start > 0 ? '… ' : '') + s + (start + 260 < text.length ? ' …' : '');
  }

  // Laws and rules whose title, short names or topics (search guide) contain every word searched for.
  function findInstruments(index, q, cat, type) {
    var parsed = parseQuery(q);
    if (!parsed.terms.length) return [];
    var whole = q.trim().toLowerCase();
    var res = parsed.terms.map(wordStart);
    var matches = function (text) { return res.every(function (re) { return hasWord(re, text); }); };
    var out = [];
    index.acts.forEach(function (a) {
      if (cat && a.categories.indexOf(cat) === -1) return;
      if (type && a.type !== type) return;
      var names = [a.title].concat(a.aliases, a.terms || []);
      var hay = names.join(' | ').toLowerCase();
      if (!matches(hay)) return;
      var exact = names.some(function (n) { return n.toLowerCase() === whole; });
      var hit = (a.terms || []).concat(a.aliases).filter(function (n) {
        return matches(n.toLowerCase());
      })[0];
      out.push({ act: a, score: (exact ? 10 : 0) + (a.title.toLowerCase().indexOf(whole) !== -1 ? 5 : 0), hit: hit });
    });
    return out.sort(function (x, y) { return y.score - x.score; });
  }

  function resultHtml(r, terms, hl) {
    var url = r.p.pdfPage
      ? (/^https?:/.test(r.p.pdf) ? r.p.pdf : BASE + r.p.pdf) + '#page=' + r.p.pdfPage
      : BASE + 'acts/' + r.a.id + '/index.html' + (r.p.anchor ? (hl ? '?hl=' + encodeURIComponent(hl) : '') + '#' + r.p.anchor : '');
    var heading = r.p.no ? r.a.unit + ' ' + r.p.no + (r.p.title ? ' — ' + r.p.title : '') : r.p.title;
    var badge = (r.a.placeholder ? ' · <span class="badge bad">Placeholder</span>' : r.a.verified ? '' : ' · <span class="badge warn">Unverified</span>') + lifeBadge(r.a);
    return (
      '<li class="result"><a href="' + url + '">' +
      '<span class="result-title">' + highlight(heading, terms) + '</span>' +
      '<span class="act-meta">' + esc(r.a.title) + ' · ' + esc(r.p.part) + badge + '</span>' +
      '<span class="result-snippet">' + highlight(snippet(r.p.text, terms), terms) + '</span></a></li>'
    );
  }

  var indexPromise, indexReady = false, indexListeners = [];
  function onIndexProgress(fn) { indexListeners.push(fn); }
  function loadIndex() {
    if (indexPromise) return indexPromise;
    Busy.start();
    indexPromise = fetch(BASE + 'search-index-size.json').then(function (r) { return r.ok ? r.json() : {}; }).catch(function () { return {}; })
      .then(function (meta) {
        return fetchJsonProgress(BASE + 'search-index.json', meta.bytes, function (got, total) {
          if (total) Busy.set(got / total);
          indexListeners.forEach(function (fn) { fn(got, total); });
        });
      })
      .then(function (ix) { indexReady = true; Busy.stop(); return ix; }, function (err) { Busy.stop(); indexPromise = null; throw err; });
    return indexPromise;
  }

  // Amendment notes are a separate file, fetched the first time a reader searches them.
  var notesPromise;
  function loadNotes() {
    notesPromise = notesPromise || fetch(BASE + 'search-notes.json').then(function (r) { return r.json(); });
    return notesPromise;
  }

  function searchNotes(index, notes, q, cat, type) {
    var parsed = parseQuery(q);
    if (!parsed.terms.length) return [];
    var res = parsed.terms.map(wordStart);
    var acts = {};
    index.acts.forEach(function (a) { acts[a.id] = a; });
    var out = [];
    notes.forEach(function (n) {
      var a = acts[n.a];
      if (!a || (cat && a.categories.indexOf(cat) === -1) || (type && a.type !== type)) return;
      var text = n.t.toLowerCase();
      var actHay = (a.title + ' ' + a.aliases.join(' ')).toLowerCase();
      var score = 0;
      var ok = res.every(function (re) {
        var inText = hasWord(re, text);
        if (inText) score += 2;
        return inText || hasWord(re, actHay);
      });
      if (ok && score) out.push({ n: n, a: a, score: score });
    });
    out.sort(function (x, y) { return y.score - x.score; });
    return out;
  }

  function noteResultHtml(r, terms, hl) {
    var n = r.n;
    var url = BASE + 'acts/' + r.a.id + '/index.html?hl=' + encodeURIComponent(hl) + '#' + n.id;
    var where = n.no ? r.a.unit + ' ' + n.no + (n.h ? ' — ' + n.h : '') : n.h;
    return (
      '<li class="result note-result"><a href="' + url + '">' +
      '<span class="result-title">' + esc(where) + ' · <span class="badge">Note ' + esc(n.n) + '</span></span>' +
      '<span class="act-meta">' + esc(r.a.title) + '</span>' +
      '<span class="result-snippet">' + highlight(snippet(n.t, terms), terms) + '</span></a></li>'
    );
  }

  // ---------- search by meaning: runs in a worker on the reader's device ----------
  var aiWorker;
  var aiSeq = 0;
  var aiPending = {};
  var aiOnProgress = function () {};
  function startAi() {
    if (aiWorker) return aiWorker;
    aiWorker = new Worker(BASE + 'assets/ai-worker.js', { type: 'module' });
    aiWorker.onmessage = function (ev) {
      var m = ev.data;
      if (m.type === 'progress') return aiOnProgress(m);
      var cb = aiPending[m.id];
      delete aiPending[m.id];
      if (m.type === 'error' && window.console) console.warn('Search by meaning: ' + m.message);
      if (cb) cb(m);
    };
    aiWorker.onerror = function () {
      var waiting = aiPending;
      aiPending = {};
      aiWorker = null;
      Object.keys(waiting).forEach(function (id) { waiting[id]({ type: 'error', message: 'worker' }); });
    };
    return aiWorker;
  }
  function aiSearch(q, cb) {
    var id = ++aiSeq;
    aiPending[id] = cb;
    startAi().postMessage({ type: 'search', id: id, q: q, base: new URL(BASE || './', location.href).href });
  }

  function meaningHtml(hits, index, cat, type) {
    var acts = {};
    index.acts.forEach(function (a) { acts[a.id] = a; });
    var rows = hits.map(function (h) {
      var p = index.provisions[h.prov];
      return { h: h, p: p, a: acts[p.act] };
    }).filter(function (r) {
      return !(cat && r.a.categories.indexOf(cat) === -1) && !(type && r.a.type !== type);
    }).slice(0, 15);
    var head = '<h2 class="result-head">Closest in meaning <span class="count">' + rows.length + '</span></h2>';
    if (!rows.length) return head + '<p class="empty">Nothing in the library is close to that in meaning. Try rewording it.</p>';
    return head + '<p class="muted small">Picked by AI and ranked by closeness, not by exact words. The text shown is the law\u2019s own; read the whole section and check nothing relevant was missed.</p><ol class="result-list">' +
      rows.map(function (r) {
        var url = BASE + 'acts/' + r.a.id + '/index.html' + (r.p.anchor ? '#' + r.p.anchor : '');
        var heading = r.p.no ? r.a.unit + ' ' + r.p.no + (r.p.title ? ' \u2014 ' + r.p.title : '') : r.p.title;
        var badge = (r.a.placeholder ? ' \u00b7 <span class="badge bad">Placeholder</span>' : r.a.verified ? '' : ' \u00b7 <span class="badge warn">Unverified</span>') + lifeBadge(r.a);
        var text = r.p.text.slice(r.h.start, r.h.start + r.h.len).trim();
        return '<li class="result"><a href="' + url + '"><span class="result-title">' + esc(heading) + '</span>' +
          '<span class="act-meta">' + esc(r.a.title) + ' \u00b7 ' + esc(r.p.part) + badge + '</span>' +
          '<span class="result-snippet">' + esc(text.length > 300 ? text.slice(0, 300) + '\u2026' : text) + '</span></a></li>';
      }).join('') + '</ol>';
  }

  if (PAGE === 'search') {
    var form = document.getElementById('search-form');
    var input = document.getElementById('q');
    var fCat = document.getElementById('f-cat');
    var fType = document.getElementById('f-type');
    var fStatus = document.getElementById('f-status');
    var inText = document.getElementById('in-text');
    var inNotes = document.getElementById('in-notes');
    var inMeaning = document.getElementById('in-meaning');
    var results = document.getElementById('results');
    var help = document.getElementById('search-help');
    var params = new URLSearchParams(location.search);
    input.value = params.get('q') || '';
    fCat.value = params.get('cat') || '';
    fType.value = params.get('type') || '';
    fStatus.value = params.get('status') || '';
    inText.checked = params.get('text') !== '0';
    inNotes.checked = params.get('notes') === '1';
    inMeaning.checked = params.has('ai') ? params.get('ai') === '1' : params.get('meaning') === '1' || store('ldb-ai-search') === true;
    var meaningBox = document.createElement('div');
    meaningBox.id = 'meaning-results';
    var meaningTimer;
    var meaningFor;
    aiOnProgress = function (m) {
      var bar = document.getElementById('meaning-status');
      if (!bar) return;
      var pct = m.total ? Math.round(m.loaded / m.total * 100) : 0;
      bar.innerHTML = '<span class="ldb-meter" role="progressbar" aria-label="Downloading the AI model" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct + '"><span style="width:' + pct + '%"></span></span>' +
        '<span>Getting search by meaning ready, once only: downloading the model, ' + Math.round(m.loaded / 1e6) + ' of ' + Math.round(m.total / 1e6) + ' MB \u00b7 <button type="button" class="linkish" id="meaning-stop">Stop</button></span>';
      var stop = document.getElementById('meaning-stop');
      if (stop) stop.onclick = function () {
        if (aiWorker) { aiWorker.terminate(); aiWorker = null; }
        aiPending = {};
        inMeaning.checked = false; store('ldb-ai-search', false);
        render();
        setStatus('Search by meaning stopped. Ordinary search still works.');
      };
    };
    // Waits for a pause in typing: working out the meaning takes longer than matching words.
    var renderMeaning = function (index, q) {
      clearTimeout(meaningTimer);
      var mine = meaningFor = {};
      meaningBox.innerHTML = '<h2 class="result-head">Closest in meaning</h2><p class="muted small meaning-status" id="meaning-status">' + SPIN + ' Finding passages that mean the same\u2026</p>';
      meaningBox.setAttribute('aria-busy', 'true');
      meaningTimer = setTimeout(function () {
        aiSearch(q, function (m) {
          if (mine !== meaningFor) return;
          meaningBox.setAttribute('aria-busy', 'false');
          meaningBox.innerHTML = m.type === 'results'
            ? meaningHtml(m.hits, index, fCat.value, fType.value)
            : '<h2 class="result-head">Closest in meaning</h2><p class="empty">Search by meaning could not start: it needs an internet connection the first time, and a recent browser. Ordinary search still works.</p>';
        });
      }, 500);
    };

    var statusEl = document.getElementById('search-status'), qSpin = document.getElementById('q-spin');
    var goBtn = document.getElementById('q-go'), goSpin = document.getElementById('q-go-spin'), goText = document.getElementById('q-go-t');
    var setStatus = function (html) { if (statusEl) statusEl.innerHTML = html; };
    var seq = 0, slowTimer = null;
    var setBusy = function (on) {
      results.setAttribute('aria-busy', on ? 'true' : 'false');
      if (!on) { clearTimeout(slowTimer); if (qSpin) qSpin.hidden = true; if (goSpin) goSpin.hidden = true; if (goText) goText.textContent = 'Search'; if (goBtn) goBtn.removeAttribute('aria-disabled'); }
    };
    // show that a search is running only when it takes long enough to notice (0.3 s), so quick answers never flicker
    var startBusy = function (mine) {
      clearTimeout(slowTimer);
      results.setAttribute('aria-busy', 'true');
      slowTimer = setTimeout(function () {
        if (mine !== seq) return;
        if (qSpin) qSpin.hidden = false; if (goSpin) goSpin.hidden = false; if (goText) goText.textContent = 'Searching'; if (goBtn) goBtn.setAttribute('aria-disabled', 'true');
        if (!indexReady) results.innerHTML = skeletonHtml(3);
        else if (!results.querySelector('.result, .empty, .ldb-note')) results.innerHTML = skeletonHtml(3);
        setStatus(indexReady ? SPIN + ' Searching\u2026' : SPIN + ' Loading the search index, once only\u2026');
      }, 300);
    };
    onIndexProgress(function (got, total) {
      if (results.getAttribute('aria-busy') !== 'true') return;
      setStatus(SPIN + ' Loading the search index, once only: ' + mb(got) + (total ? ' of ' + mb(total) : '') + ' MB');
    });
    // a word that matches nothing may be a typing slip: suggest the closest word of the library's titles
    var vocab = null;
    var suggest = function (index, q) {
      if (!vocab) {
        vocab = {};
        var add = function (t) { (String(t || '').toLowerCase().match(/[a-z]{4,}/g) || []).forEach(function (w) { vocab[w] = (vocab[w] || 0) + 1; }); };
        index.acts.forEach(function (a) { add(a.title); (a.aliases || []).forEach(add); });
        index.provisions.forEach(function (p) { add(p.title); });
      }
      var dist = function (a, b) {
        if (Math.abs(a.length - b.length) > 2) return 9;
        var prev = [], cur, i, j;
        for (j = 0; j <= b.length; j++) prev[j] = j;
        for (i = 1; i <= a.length; i++) { cur = [i]; for (j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = cur; }
        return prev[b.length];
      };
      var changed = false;
      var out = q.split(/\s+/).map(function (w) {
        var lw = w.toLowerCase();
        if (lw.length < 5 || !/^[a-z]+$/.test(lw) || vocab[lw]) return w;
        var best = null, bd = 3, bn = 0;
        Object.keys(vocab).forEach(function (v) { var d = dist(lw, v); if (d < bd || (d === bd && vocab[v] > bn)) { best = v; bd = d; bn = vocab[v]; } });
        if (best && bd <= 2) { changed = true; return best; }
        return w;
      }).join(' ');
      return changed ? out : '';
    };
    var emptyHtml = function (index, q) {
      var s = suggest(index, q);
      var filtersOn = fCat.value || fType.value || fStatus.value;
      return '<div class="ldb-note empty"><strong>No provisions match \u201c' + esc(q) + '\u201d.</strong><ul>' +
        (s ? '<li>Did you mean <a href="#" data-suggest="' + esc(s) + '">' + esc(s) + '</a>?</li>' : '') +
        '<li>Use fewer words, or check the spelling</li>' +
        (filtersOn ? '<li><a href="#" data-clear-filters>Remove the filters</a></li>' : '') +
        (!inMeaning.checked ? '<li>Try <a href="#" data-try-meaning>search by meaning</a>: describe it in your own words</li>' : '') +
        '<li>Browse the <a href="' + BASE + 'contents.html">Index</a> by subject</li></ul></div>';
    };
    results.addEventListener('click', function (ev) {
      var a = ev.target.closest('[data-suggest], [data-try-meaning], [data-clear-filters], [data-retry]');
      if (!a) return;
      ev.preventDefault();
      if (a.hasAttribute('data-suggest')) input.value = a.getAttribute('data-suggest');
      if (a.hasAttribute('data-try-meaning')) { inMeaning.checked = true; store('ldb-ai-search', true); }
      if (a.hasAttribute('data-clear-filters')) { fCat.value = ''; fType.value = ''; fStatus.value = ''; }
      render();
    });

    var render = function () {
      var q = input.value.trim();
      var mine = ++seq, t0 = (window.performance && performance.now()) || Date.now();
      var url = new URL(location.href);
      ['q', 'cat', 'type', 'status', 'text', 'notes', 'ai', 'meaning'].forEach(function (k) { url.searchParams.delete(k); });
      if (q) url.searchParams.set('q', q);
      if (fCat.value) url.searchParams.set('cat', fCat.value);
      if (fType.value) url.searchParams.set('type', fType.value);
      if (fStatus.value) url.searchParams.set('status', fStatus.value);
      if (!inText.checked) url.searchParams.set('text', '0');
      if (inNotes.checked) url.searchParams.set('notes', '1');
      if (inMeaning.checked) url.searchParams.set('ai', '1');
      history.replaceState(null, '', url);
      if (help) help.hidden = !!q;
      if (!q) {
        setBusy(false); setStatus('');
        results.innerHTML = '';
        return;
      }
      if (!inText.checked && !inNotes.checked && !inMeaning.checked) {
        setBusy(false); setStatus('');
        results.innerHTML = '<p class="empty">Tick at least one of “Provision text”, “Amendment notes” or “Search by meaning”.</p>';
        return;
      }
      startBusy(mine);
      Promise.all([loadIndex(), inNotes.checked ? loadNotes() : null]).then(function (loaded) {
        if (mine !== seq) return;            // a newer search has started: this answer is no longer wanted
        var index = loaded[0];
        var html = '';
        var j = jump(index, q);
        if (j) {
          html +=
            '<div class="jump"><span class="muted small">Go directly to</span> <a href="' + BASE + 'acts/' + j.act.id + '/index.html#' + j.prov.anchor + '">' +
            esc(j.act.unit + ' ' + j.prov.no + ' — ' + j.prov.title) + ', ' + esc(j.act.title) + '</a></div>';
        }
        var terms = parseQuery(q).terms;
        var found = findInstruments(index, q, fCat.value, fType.value);
        if (found.length) {
          html += '<h2 class="result-head">Laws and rules <span class="count">' + found.length + '</span></h2><ul class="instrument-hits">' +
            found.slice(0, 8).map(function (r) {
              return '<li><a href="' + BASE + 'acts/' + r.act.id + '/index.html">' + esc(r.act.title) + '</a>' + lifeBadge(r.act) +
                (r.hit ? ' <span class="muted small">found by “' + esc(r.hit) + '”</span>' : '') + '</li>';
            }).join('') + '</ul>';
        }
        if (inText.checked) {
          var hits = runSearch(index, q, fCat.value, fType.value);
          html += '<h2 class="result-head">Provisions <span class="count">' + hits.length + '</span></h2>';
          html += hits.length
            ? '<ol class="result-list">' + hits.slice(0, 100).map(function (r) { return resultHtml(r, terms, q); }).join('') + '</ol>'
            : emptyHtml(index, q);
        }
        if (inNotes.checked) {
          var noteHits = searchNotes(index, loaded[1], q, fCat.value, fType.value);
          html += '<h2 class="result-head">Amendment notes <span class="count">' + noteHits.length + '</span></h2>';
          html += noteHits.length
            ? '<ol class="result-list">' + noteHits.slice(0, 100).map(function (r) { return noteResultHtml(r, terms, q); }).join('') + '</ol>'
            : '<p class="empty">No amendment notes match all of those words.</p>';
        }
        results.innerHTML = html;
        setBusy(false);
        var secs = (((window.performance && performance.now()) || Date.now()) - t0) / 1000;
        var parts = [];
        if (found.length) parts.push(found.length + (found.length === 1 ? ' law or rule' : ' laws and rules'));
        if (inText.checked) {
          var laws = {};
          hits.forEach(function (r) { laws[r.a.id] = 1; });
          parts.push('<strong>' + hits.length.toLocaleString('en') + (hits.length === 1 ? ' provision' : ' provisions') + '</strong>' + (hits.length ? ' in ' + Object.keys(laws).length + (Object.keys(laws).length === 1 ? ' law' : ' laws') : ''));
        }
        if (inNotes.checked) parts.push(noteHits.length + (noteHits.length === 1 ? ' amendment note' : ' amendment notes'));
        setStatus(parts.join(' \u00b7 ') + ' \u00b7 ' + (secs < 10 ? secs.toFixed(2) : Math.round(secs)) + ' s' + (inMeaning.checked ? ' \u00b7 search by meaning below' : ''));
        if (inMeaning.checked) {
          // After "Laws and rules", before the word matches.
          var heads = results.querySelectorAll('h2.result-head');
          results.insertBefore(meaningBox, heads[found.length ? 1 : 0] || null);
          renderMeaning(index, q);
        }
      }, function () {
        if (mine !== seq) return;
        setBusy(false);
        var note = '<div class="ldb-note err" role="alert"><strong>The search index could not be loaded.</strong> Check your connection and <a href="#" data-retry>try again</a>. Laws you kept for offline reading still open.</div>';
        // keep what was already found: the note goes above it
        if (results.querySelector('.result')) { var old = results.querySelector('.ldb-note.err'); if (old) old.remove(); results.insertAdjacentHTML('afterbegin', note); } else results.innerHTML = note;
        setStatus('Search failed: the search index could not be loaded.');
      });
    };

    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      if (goBtn && goBtn.getAttribute('aria-disabled') === 'true') return;   // a search is already running
      render();
    });
    var debounce;
    input.addEventListener('input', function () {
      clearTimeout(debounce);
      debounce = setTimeout(render, 180);
    });
    fCat.addEventListener('change', render);
    fType.addEventListener('change', render);
    fStatus.addEventListener('change', render);
    inText.addEventListener('change', render);
    inNotes.addEventListener('change', render);
    inMeaning.addEventListener('change', function () {
      store('ldb-ai-search', inMeaning.checked);
      render();
    });
    render();
  }

  // Home page: a jump query goes straight to the provision.
  if (PAGE === 'home') {
    var homeForm = document.querySelector('.searchbar');
    if (homeForm) {
      homeForm.addEventListener('submit', function (ev) {
        var q = homeForm.querySelector('input').value.trim();
        if (!q) return;
        ev.preventDefault();
        var hb = homeForm.querySelector('button');
        if (hb) { if (hb.getAttribute('aria-disabled') === 'true') return; hb.setAttribute('aria-disabled', 'true'); hb.innerHTML = SPIN + ' Opening'; }
        loadIndex()
          .then(function (index) {
            var j = jump(index, q);
            location.href = j
              ? BASE + 'acts/' + j.act.id + '/index.html#' + j.prov.anchor
              : BASE + 'search.html?q=' + encodeURIComponent(q);
          })
          .catch(function () {
            location.href = BASE + 'search.html?q=' + encodeURIComponent(q);
          });
      });
    }
    var preview = document.getElementById('shelf-preview');
    if (preview) renderShelf(preview, 5);
  }

  if ((PAGE === 'shelf' || PAGE === 'workspace') && document.getElementById('shelf')) renderShelf(document.getElementById('shelf'));

  // Keyboard: "/" focuses search.
  document.addEventListener('keydown', function (ev) {
    if (ev.key !== '/' || /input|textarea|select/i.test(document.activeElement.tagName)) return;
    var box = document.querySelector('.searchbar input');
    if (box) {
      ev.preventDefault();
      box.focus();
    } else {
      location.href = BASE + 'search.html';
    }
  });

  // ---------- register of related instruments: show only the sections still to identify ----------
  var onlyOpen = document.getElementById('only-open');
  if (onlyOpen) {
    onlyOpen.addEventListener('change', function () {
      document.querySelectorAll('.related-sections tr[data-open="0"]').forEach(function (tr) {
        tr.hidden = onlyOpen.checked;
      });
    });
    if (location.hash === '#to-identify') {
      onlyOpen.checked = true;
      onlyOpen.dispatchEvent(new Event('change'));
    }
  }

  // ---------- back to top (no inline handler: the Content-Security-Policy allows scripts only from this site) ----------
  document.addEventListener('click', function (ev) {
    var t = ev.target.closest && ev.target.closest('.fab-top');
    if (!t) return;
    ev.preventDefault();
    window.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  });

  // ---------- offline ----------
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register(BASE + 'sw.js').catch(function () {});
    });
  }
})();

// Sources page: filter cards and text box for the editions table.
(function () {
  var table = document.getElementById('sources-table');
  if (!table) return;
  var rows = Array.prototype.slice.call(table.tBodies[0].rows);
  var box = document.getElementById('src-filter');
  var count = document.getElementById('src-count');
  var cards = Array.prototype.slice.call(document.querySelectorAll('[data-src-filter]'));
  var mode = 'all';
  function apply() {
    var q = (box.value || '').toLowerCase().trim();
    var shown = 0;
    rows.forEach(function (r) {
      var ok = true;
      if (mode.indexOf('status:') === 0) ok = r.dataset.status === mode.slice(7);
      else if (mode === 'ver:verified') ok = r.dataset.ver === 'verified';
      else if (mode === 'ver:unverified') ok = r.dataset.ver !== 'verified';
      if (ok && q) ok = r.dataset.text.indexOf(q) !== -1;
      r.hidden = !ok;
      if (ok) shown++;
    });
    count.textContent = 'Showing ' + shown + ' of ' + rows.length;
  }
  cards.forEach(function (c) {
    c.addEventListener('click', function () {
      mode = c.getAttribute('data-src-filter');
      cards.forEach(function (x) { x.classList.toggle('is-on', x === c); });
      apply();
    });
  });
  box.addEventListener('input', apply);
  apply();
})();

// Search guide: filter the topic list.
(function () {
  var f = document.getElementById('guide-filter');
  if (!f) return;
  f.addEventListener('input', function () {
    var q = f.value.trim().toLowerCase();
    document.querySelectorAll('.guide-cat').forEach(function (sec) {
      var any = false;
      sec.querySelectorAll('[data-q]').forEach(function (el) {
        var ok = !q || el.getAttribute('data-q').indexOf(q) > -1;
        el.hidden = !ok;
        if (ok) any = true;
      });
      var d = sec.querySelector('details');
      if (d && q) d.open = true;
      sec.hidden = !any;
    });
  });
})();

// Notices page: filter by kind, year, title and (once typing) the opening words of each document.
(function () {
  var box = document.getElementById('notice-filter');
  if (!box) return;
  var rows = Array.prototype.slice.call(document.querySelectorAll('.notice-row'));
  var kindBtns = document.querySelectorAll('[data-notice-kind]');
  var yearSel = document.getElementById('notice-year');
  var count = document.getElementById('notice-count');
  var kind = '', texts = null, loading = false, limit = 50, more = document.getElementById('notice-more');
  if (more) more.addEventListener('click', function () { limit += 50; run(); });
  function norm(s) { return (s || '').toLowerCase(); }
  function run() {
    var q = norm(box.value.trim()), y = yearSel.value, n = 0, shown = 0;
    var words = q.split(/\s+/).filter(Boolean);
    rows.forEach(function (r) {
      var hay = r.getAttribute('data-q') + (texts && texts[r.getAttribute('data-id')] ? ' ' + norm(texts[r.getAttribute('data-id')]) : '');
      var ok = (!kind || r.getAttribute('data-kind') === kind) && (!y || r.getAttribute('data-year') === y) &&
        words.every(function (w) { return hay.indexOf(w) > -1; });
      if (ok) n++;
      r.hidden = !ok || n > limit;
      if (ok && n <= limit) shown++;
    });
    count.textContent = n + ' match' + (n > shown ? ', showing the first ' + shown : '');
    if (more) { more.hidden = n <= limit; more.textContent = 'Show ' + Math.min(50, n - limit) + ' more'; }
  }
  function loadTexts() {
    if (texts || loading) return;
    loading = true;
    var kinds = Array.prototype.map.call(kindBtns, function (b) { return b.getAttribute('data-notice-kind'); }).filter(Boolean);
    Promise.all(kinds.map(function (k) {
      return fetch('notices-text/secp-' + k + '.json').then(function (r) { return r.ok ? r.json() : {}; }).catch(function () { return {}; });
    })).then(function (all) { texts = Object.assign.apply(null, [{}].concat(all)); run(); });
  }
  box.addEventListener('input', function () { limit = 50; loadTexts(); run(); });
  yearSel.addEventListener('change', function () { limit = 50; run(); });
  run(); // show the first 50 at once
  kindBtns.forEach(function (b) {
    b.addEventListener('click', function () {
      kind = b.getAttribute('data-notice-kind');
      limit = 50;
      kindBtns.forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
      run();
    });
  });
  kindBtns[0].setAttribute('aria-pressed', 'true');
})();
