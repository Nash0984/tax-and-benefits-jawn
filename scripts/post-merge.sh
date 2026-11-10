#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."

# This app has no third-party dependencies or build step. Check the required
# Node SQLite runtime and run the isolated tests before workflow reconciliation.
# Never reset, reseed, or relocate agency data here. The application applies its
# additive schema initialization through openDatabase when it starts.
node --input-type=module -e "import { DatabaseSync } from 'node:sqlite'; const db = new DatabaseSync(':memory:'); db.close();"
npm test
