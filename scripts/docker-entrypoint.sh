#!/bin/sh
set -eu
mkdir -p /data
if ! node --input-type=module -e "import 'pg'" >/dev/null 2>&1; then
  echo "[entrypoint] installing pg"
  npm install --no-audit --no-fund --omit=dev pg@8.16.3
fi
SECRETS=/data/secrets.env
if [ ! -s "$SECRETS" ]; then
  umask 077
  secret() { node -e "process.stdout.write(require('crypto').randomBytes(32).toString('base64url'))"; }
  code() { node -e "process.stdout.write(require('crypto').randomBytes(6).toString('hex'))"; }
  {
    echo "BETTER_AUTH_SECRET=$(secret)"
    echo "PAD_DATA_KEY=$(secret)"
    echo "PAD_SIGNING_KEY=$(secret)"
    echo "PAD_BOOTSTRAP_CODE=$(code)"
  } > "$SECRETS"
fi
set -a
# shellcheck disable=SC1090
. "$SECRETS"
set +a
echo "[pad] owner bootstrap code: ${PAD_BOOTSTRAP_CODE}"
attempt=1
while [ "$attempt" -le 20 ]; do
  if node scripts/migrate.mjs; then
    break
  fi
  if [ "$attempt" -eq 20 ]; then
    echo "[entrypoint] migrations failed" >&2
    exit 1
  fi
  echo "[entrypoint] database not ready, retry ${attempt}/20" >&2
  attempt=$((attempt + 1))
  sleep 2
done
exec node .output/server/index.mjs
