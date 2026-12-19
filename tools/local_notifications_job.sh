#!/bin/bash
# Daily notifications job for the editor's Mac: reads every feed (so a page GitHub could not reach that day is still read), including what the cloud job cannot (OGRA answers only this Mac; SECP and CDC
# refuse scripts, so their pages are read from files the editor saved from their own browser), tests, and publishes to main.
# Works in its own clone outside iCloud. Run by launchd (tools/install_local_job.sh) or by hand.
set -e
CLONE="$HOME/Library/Caches/kegaldatabank-daily"
SAVED="${NOTIF_SAVED_DIR:-$HOME/Documents/notification-pages}"   # <feed id>.json or <feed id>.html saved from the browser
REPO="$(git -C "$(dirname "$0")/.." remote get-url origin)"
[ -d "$CLONE/.git" ] || git clone --depth 1 "$REPO" "$CLONE"
cd "$CLONE"
git fetch -q origin main && git reset -q --hard origin/main
saved_flag=""; [ -d "$SAVED" ] && saved_flag="--saved $SAVED"
node scripts/update_notifications.mjs $saved_flag | tee /tmp/notifications-local.log
python3 tools/notifications_enrich.py | tee -a /tmp/notifications-local.log || true
if [ -z "$(git status --porcelain data/notifications)" ]; then echo "Nothing new."; exit 0; fi
python3 tools/later_amendments.py --apply
python3 tools/lifecycle.py --write
git add data/notifications data/notifications-feed-state.json data/notification-feed-status.json data/acts data/lifecycle.json docs/LIFECYCLE_REPORT.md
git commit -q -m "Notifications: new documents read on the editor's Mac ($(date -u +%F)) [skip netlify]"
npm test
# main may have moved while the tests ran (the cloud job also publishes): rebase onto it, then push; retry once
for try in 1 2; do
  git pull -q --rebase origin main && git push origin HEAD:main && break
  [ "$try" = 2 ] && { echo "Could not publish to main."; exit 1; }
done
echo "Published to main."
