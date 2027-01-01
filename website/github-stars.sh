#!/bin/sh
# Keep the last good snapshot through outages and rate limits. Visitors only contact this site.
cd /usr/share/nginx/html || exit 1
(
  while :; do
    if data=$(curl -fsS --max-time 10 https://api.github.com/repos/avriyyy/hyperflow/stargazers/count); then
      count=$(printf '%s' "$data" | tr -d '[:space:]')
      if printf '%s' "$count" | grep -Eq '^\{"count":(0|[1-9][0-9]{0,9})\}$'; then
        printf '%s\n' "$count" > .stars.tmp && mv .stars.tmp github-stars.json
      fi
    fi
    sleep 600
  done
) </dev/null &
