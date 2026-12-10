#!/bin/sh
set -e

if [ -d "prisma/migrations" ] && [ "$(ls -A prisma/migrations 2>/dev/null)" ]; then
  ./node_modules/.bin/prisma migrate deploy
else
  ./node_modules/.bin/prisma db push
fi

./node_modules/.bin/tsx prisma/seed.ts || true

exec node dist/main.js
