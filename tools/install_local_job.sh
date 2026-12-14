#!/bin/bash
# Installs a launchd job that runs tools/local_notifications_job.sh every day at 07:40 (after the cloud job at 07:23).
# Run it once yourself:  bash tools/install_local_job.sh      Remove it:  launchctl unload ~/Library/LaunchAgents/pk.legaldatabank.notifications.plist
set -e
JOB="$(cd "$(dirname "$0")" && pwd)/local_notifications_job.sh"
PLIST="$HOME/Library/LaunchAgents/pk.legaldatabank.notifications.plist"
mkdir -p "$HOME/Library/LaunchAgents"
cat > "$PLIST" <<P
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>pk.legaldatabank.notifications</string>
  <key>ProgramArguments</key><array><string>/bin/bash</string><string>$JOB</string></array>
  <key>StartCalendarInterval</key><dict><key>Hour</key><integer>7</integer><key>Minute</key><integer>40</integer></dict>
  <key>EnvironmentVariables</key><dict><key>PATH</key><string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin</string></dict>
  <key>StandardOutPath</key><string>$HOME/Library/Logs/legaldatabank-notifications.log</string>
  <key>StandardErrorPath</key><string>$HOME/Library/Logs/legaldatabank-notifications.log</string>
</dict></plist>
P
launchctl unload "$PLIST" 2>/dev/null || true
launchctl load "$PLIST"
echo "Installed: runs every day at 07:40 (a missed run happens when the Mac wakes). Log: ~/Library/Logs/legaldatabank-notifications.log"
