#!/bin/bash

set -e

echo "🚀 Starting FTN session (clean, one-off)"

# -------- CONFIG --------
SCRIPT_NAME="getLeadPhones7.0.hotspot.js"
BASE_DIR="$HOME/ftn-sessions"
TIMESTAMP=$(date +"%Y%m%d_%H%M%S")
PROFILE_DIR="$BASE_DIR/chrome-ftn-$TIMESTAMP"
CDP_PORT=9222
CHROME_BIN="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
# ------------------------

mkdir -p "$PROFILE_DIR"

echo "📁 Using fresh Chrome profile:"
echo "   $PROFILE_DIR"

# Kill any existing Chrome/CDP
echo "🧹 Killing existing Chrome instances..."
pkill -9 "Google Chrome" || true
sleep 2

# Launch Chrome with clean identity
echo "🌐 Launching Chrome with CDP..."
"$CHROME_BIN" \
  --remote-debugging-port=$CDP_PORT \
  --user-data-dir="$PROFILE_DIR" \
  --no-first-run \
  --no-default-browser-check \
  --disable-background-networking \
  --disable-sync \
  --disable-extensions \
  --disable-features=Translate,BackForwardCache \
  >/dev/null 2>&1 &

# Give Chrome time to fully start
sleep 5

echo "🔗 Chrome running on CDP port $CDP_PORT"

# Run your Node script
echo "▶️ Running $SCRIPT_NAME"
node "$SCRIPT_NAME"

echo "🧹 Cleaning up Chrome..."
pkill -9 "Google Chrome" || true

echo "🗑️ Removing profile directory..."
rm -rf "$PROFILE_DIR"

echo "✅ FTN session complete — clean exit"
