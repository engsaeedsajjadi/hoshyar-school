#!/bin/sh
# Creates .env with random secrets. Existing values are never changed.
set -eu
cd "$(dirname "$0")"
[ -f .env ] || cp .env.example .env
for x in APP_ENCRYPTION_KEY:32 POSTGRES_PASSWORD:24 CRON_SECRET:24; do
  name=${x%%:*}; value=$(od -An -tx1 -N"${x##*:}" /dev/urandom | tr -d ' \n')
  if grep -q "^$name=[[:space:]]*$" .env; then sed -i.bak "s/^$name=[[:space:]]*$/$name=$value/" .env && rm -f .env.bak; echo "created $name"; fi
done
echo "Ready: .env. Next: docker compose up -d --build"
