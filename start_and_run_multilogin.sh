#!/usr/bin/env bash
set -euo pipefail

: "${MULTILOGIN_TOKEN:?Need MULTILOGIN_TOKEN}"
: "${PROFILE_ID:?Need PROFILE_ID}"

# ---- Step 1. Start local Multilogin profile ----
echo "🚀 Starting Multilogin local profile ${PROFILE_ID} ..."
resp=$(curl -s -L \
  -H "Authorization: Bearer ${MULTILOGIN_TOKEN}" \
  -H "Accept: application/json" \
  "https://launcher.mlx.yt:45001/api/v2/profile/f/default/p/${PROFILE_ID}/start?automation_type=playwright&headless_mode=false")

echo "Response:"
echo "$resp"

# ---- Step 2. Extract the port number ----
port=$(printf '%s' "$resp" | sed -n 's/.*"port":"\([^"]*\)".*/\1/p')

if [ -z "$port" ]; then
  echo "❌ Could not find port in response."
  exit 1
fi

echo "✅ Profile started on port $port"

# ---- Step 3. Get the websocket debugger URL ----
ws=$(curl -sS "http://127.0.0.1:${port}/json/version" \
  | grep -o '"webSocketDebuggerUrl":[^,]*' \
  | sed -E 's/.*"([^"]+)".*/\1/')

if [ -z "$ws" ]; then
  echo "❌ Could not find webSocketDebuggerUrl."
  exit 2
fi

echo "✅ Got websocket: $ws"

export MULTILOGIN_WS="$ws"

# ---- Step 4. Run your Node script ----
#NODE_SCRIPT="industryEnrichmentGetLeadPhones/getPhones5starpaintingenrichment.js"
NODE_SCRIPT="./getLeadPhones9.0.js"
echo "▶️ Running Node script with MULTILOGIN_WS..."
node "$NODE_SCRIPT"
