#!/bin/bash

# ==============================
# CONFIG
# ==============================

CHROME_BIN="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
CDP_PORT=9222
PROFILE_DIR="$HOME/chrome-cdp-proxyjet"

# 🔐 ProxyJet credentials
PROXY_USER="260202a7L5e"
PROXY_PASS="Hc4tCS6vOKNSTri"
PROXY_HOST="ca.proxy-jet.io"
PROXY_PORT="1010"

PROXY_URL="http://${PROXY_USER}:${PROXY_PASS}@${PROXY_HOST}:${PROXY_PORT}"

NODE_SCRIPT="getLeadPhones10.0.js"

# ==============================
# PRE-FLIGHT CHECK
# ==============================

echo "🧪 Skipping curl proxy test (browser-only residential proxy)"


# ==============================
# CLEAN START
# ==============================

echo "🧹 Cleaning old Chrome profile..."
rm -rf "$PROFILE_DIR"

# Kill any old Chrome with CDP
pkill -f "remote-debugging-port=$CDP_PORT" 2>/dev/null

# ==============================
# START CHROME
# ==============================

echo "🚀 Launching Chrome with ProxyJet..."Ø

"$CHROME_BIN" \
  --remote-debugging-port=$CDP_PORT \
  --user-data-dir="$PROFILE_DIR" \
  --proxy-server="$PROXY_URL" \
  --no-first-run \
  --no-default-browser-check \
  --disable-background-networking \
  --disable-sync \
  --disable-extensions \
  --disable-features=Translate,BackForwardCache \
  >/dev/null 2>&1 &

sleep 5

echo "✅ Chrome launched on proxy"

# ==============================
# RUN NODE SCRIPT
# ==============================

echo "🤖 Running lead script..."
node "$NODE_SCRIPT"
