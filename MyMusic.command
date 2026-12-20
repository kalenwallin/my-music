#!/bin/bash
cd "$(dirname "$0")/web" || exit 1
export PATH="/opt/homebrew/opt/node@24/bin:/opt/homebrew/bin:$PATH"
url=http://127.0.0.1:3027
if curl --silent --max-time 2 "$url" | grep -q MyMusic; then open "$url"; exit; fi
(sleep 2; open "$url") &
exec npm run dev
