#!/usr/bin/env bash
set -euo pipefail

# Hostinger VPS deployment helper for Liya's Electronics & Furniture (Next.js + MySQL)
# Usage: bash scripts/deploy-vps.sh

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$APP_DIR"

if [ ! -f ".env.local" ]; then
  echo "Error: .env.local not found in $APP_DIR."
  echo "Copy .env.example to .env.local and fill in DATABASE_URL, ADMIN_EMAIL, and APP_URL first."
  exit 1
fi

echo "==> Installing dependencies..."
npm ci

echo "==> Verifying MySQL connection and ensuring SQL schema..."
npm run db:check

echo "==> Building Next.js production bundle..."
npm run build

echo "==> Starting / reloading app with PM2..."
if pm2 describe liyas-store >/dev/null 2>&1; then
  pm2 reload ecosystem.config.cjs --update-env
else
  pm2 start ecosystem.config.cjs
fi

pm2 save

echo "==> Deployment complete! App is running on http://127.0.0.1:3000"
