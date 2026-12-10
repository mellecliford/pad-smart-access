#!/usr/bin/env bash
# Static demo build -> demo-site/ (see vite.demo.config.ts)
set -euo pipefail
node scripts/make-demo.mjs
rm -rf .output
node scripts/with-app-env.mjs npx vite build -c vite.demo.config.ts
node scripts/package-demo.mjs
