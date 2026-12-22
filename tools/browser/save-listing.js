// Legal Databank: save a regulator's listing page from the editor's own browser (SECP, CDC, State Bank).
// These sites refuse scripts, and we never get round that: the editor opens the page in Chrome as usual, then clicks this
// bookmark. It reads the links already on the screen and saves them as <feed-id>.json in Downloads (and, when asked, the
// newest PDFs as ldb-<feed-id>-<file>.pdf). tools/local_notifications_job.sh moves them to ~/Documents/notification-pages,
// where the daily job reads them (scripts/update_notifications.mjs --saved, tools/notifications_enrich.py).
// Install: docs/BROWSER_BUTTON.html (drag the button to the bookmarks bar). Source of the bookmarklet: this file.
(function () {
  var FEEDS = [
    [/secp\.gov\.pk\/laws\/notifications/i, 'secp-notifications'],
    [/secp\.gov\.pk\/laws\/circulars/i, 'secp-circulars'],
    [/secp\.gov\.pk\/laws\/directives/i, 'secp-directives'],
    [/cdcpakistan\.com/i, 'cdc-notices'],
    [/sbp\.org\.pk\/circulars/i, 'sbp-circulars'],
    [/sbp\.org\.pk\/notification/i, 'sbp-notifications']
  ];
  var here = location.href, feed = null;
  for (var i = 0; i < FEEDS.length; i++) if (FEEDS[i][0].test(here)) { feed = FEEDS[i][1]; break; }
  if (!feed) { alert('Legal Databank: this page is not one of the saved listings (SECP notifications, circulars or directives; CDC; State Bank circulars or notifications).'); return; }
  var M = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function dateIn(t) {
    var m = t.match(/\b(\d{1,2})[\/.-](\d{1,2})[\/.-]((?:19|20)\d\d)\b/); if (m) return pad(+m[1]) + '/' + pad(+m[2]) + '/' + m[3];
    m = t.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*,?\s+((?:19|20)\d\d)\b/i); if (m) return pad(+m[1]) + '/' + pad(M[m[2].toLowerCase()]) + '/' + m[3];
    m = t.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2}),?\s+((?:19|20)\d\d)\b/i); if (m) return pad(+m[2]) + '/' + pad(M[m[1].toLowerCase()]) + '/' + m[3];
    m = t.match(/\b((?:19|20)\d\d)-(\d\d)-(\d\d)\b/); if (m) return m[3] + '/' + m[2] + '/' + m[1];
    return '';
  }
  var out = [], seen = {};
  var links = document.querySelectorAll('a[href]');
  for (var j = 0; j < links.length; j++) {
    var a = links[j], u = a.href;
    if (!/\.pdf(\?|#|$)/i.test(u) && !/secp\.gov\.pk\/document\//i.test(u) && !/sbp\.org\.pk\/.*(circulars|notification)\/.*\d/i.test(u)) continue;
    if (seen[u]) continue;
    var row = a.closest('tr, li, article, .card, .post, .item, .row') || a.parentElement;
    var text = (a.textContent || '').replace(/\s+/g, ' ').trim();
    if (text.length < 8 || /^(download|view|pdf|click here|read more)$/i.test(text)) text = ((row && row.textContent) || text).replace(/\s+/g, ' ').trim().slice(0, 300);
    seen[u] = 1;
    out.push({ date: dateIn((row && row.textContent) || ''), text: text, url: u });
  }
  if (!out.length) { alert('Legal Databank: no document links found on this page. Scroll or open the list, then click again.'); return; }
  function save(name, blob) { var x = document.createElement('a'); x.href = URL.createObjectURL(blob); x.download = name; document.body.appendChild(x); x.click(); setTimeout(function () { URL.revokeObjectURL(x.href); x.remove(); }, 4000); }
  save(feed + '.json', new Blob([JSON.stringify(out, null, 0).replace(/},{/g, '},\n{')], { type: 'application/json' }));
  var pdfs = out.filter(function (x) { return /\.pdf(\?|#|$)/i.test(x.url) && x.url.indexOf(location.host) > -1; }).slice(0, 15);
  if (pdfs.length && confirm('Legal Databank: saved ' + out.length + ' links as ' + feed + '.json.\n\nAlso save the newest ' + pdfs.length + ' PDFs from this page, so their wording can be read? (Chrome may ask once to allow several downloads.)')) {
    pdfs.forEach(function (x, k) {
      setTimeout(function () {
        fetch(x.url, { credentials: 'include' }).then(function (r) { return r.ok ? r.blob() : null; }).then(function (b) {
          if (b && b.size > 500) save('ldb-' + feed + '-' + decodeURIComponent(x.url.split('?')[0].split('/').pop()), b);
        }).catch(function () {});
      }, k * 1200);
    });
  }
})();
