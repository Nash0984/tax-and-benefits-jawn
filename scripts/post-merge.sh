#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."

# Install the locked dependencies, build Clerk's staff UI, and run isolated tests.
# Never reset, reseed, or relocate agency data here. The application applies its
# additive schema initialization through openDatabase when it starts.
node --input-type=module -e "import { DatabaseSync } from 'node:sqlite'; const db = new DatabaseSync(':memory:'); db.close();"
npm ci --no-audit --no-fund
npm run build
npm test -- --test-concurrency=2
