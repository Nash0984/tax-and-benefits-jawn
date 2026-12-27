#!/usr/bin/env bash
set -euo pipefail

# Unified local verification script for Nash0984/tax-and-benefits-jawn.
# Usage: ./scripts/verify.sh [--browser]

BROWSER=0
for arg in "$@"; do
  case "$arg" in
    --browser) BROWSER=1 ;;
    -h|--help) echo "Usage: ./scripts/verify.sh [--browser]"; exit 0 ;;
    *) echo "Unknown option: $arg" >&2; exit 1 ;;
  esac
done

cd "$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
npm run standards:check
npm audit --omit=dev --audit-level=high
if [[ "$BROWSER" -eq 1 ]]; then
  npm run test:browser
else
  npm test
fi
echo "==> tax-and-benefits-jawn verification passed."
