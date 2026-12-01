// Inspector (inspector.html): filter the instruments by words and by state; a link to #i-<id> opens that instrument.
(function () {
  var q = document.getElementById('insp-q'); if (!q) return;
  var items = Array.prototype.slice.call(document.querySelectorAll('.insp-item'));
  var count = document.getElementById('insp-count');
  var chips = Array.prototype.slice.call(document.querySelectorAll('.insp-tools [data-f]'));
  var mode = '';
  var SERIOUS = /\b(repealed-shown-in-force|repeal-unexplained|replacement-missing|amendments-pending)\b/;
  function apply() {
    var words = q.value.trim().toLowerCase().split(/\s+/).filter(Boolean), shown = 0;
    items.forEach(function (d) {
      var ok = words.every(function (w) { return d.getAttribute('data-q').indexOf(w) > -1; });
      if (ok && mode === '!action') ok = SERIOUS.test(d.getAttribute('data-issues'));
      else if (ok && mode === '!pending') ok = /\bamendments-pending\b/.test(d.getAttribute('data-issues'));
      else if (ok && mode) ok = d.getAttribute('data-state') === mode;
      d.hidden = !ok; if (ok) shown++;
      if (ok && words.length) d.open = true;
    });
    count.textContent = shown === items.length ? items.length + ' instruments' : shown + ' of ' + items.length + ' instruments';
  }
  q.addEventListener('input', apply);
  chips.forEach(function (b) {
    b.addEventListener('click', function () {
      mode = b.getAttribute('data-f');
      chips.forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
      apply();
    });
  });
  function openHash() {
    var id = decodeURIComponent(location.hash.slice(1)); var d = id && document.getElementById(id);
    if (d && d.classList.contains('insp-item')) { d.hidden = false; d.open = true; d.scrollIntoView(); }
  }
  window.addEventListener('hashchange', openHash);
  apply(); openHash();
})();
