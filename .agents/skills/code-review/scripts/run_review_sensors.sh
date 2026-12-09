#!/usr/bin/env bash
set -euo pipefail

# Deterministic Pre-Flight Review Sensors (SOTA Late-2026)
# Offload mechanical checks (formatting, linting, typecheck, secret scanning)
# before engaging LLM reasoning tokens.

echo "==> Running deterministic pre-flight code review sensors..."

FAILED=0

# 1. Check for uncommitted merge conflict markers
if git grep -n -E "^(<<<<<<<|=======|>>>>>>>)" -- ':!*.md' ':!*.txt' > /dev/null 2>&1; then
  echo "[CRITICAL SENSOR FAILURE] Merge conflict markers detected in codebase:"
  git grep -n -E "^(<<<<<<<|=======|>>>>>>>)" -- ':!*.md' ':!*.txt'
  FAILED=1
fi

# 2. Secret & credential leak sensor
if command -v detect-secrets >/dev/null 2>&1; then
  echo "--> Running detect-secrets..."
  detect-secrets scan --baseline .secrets.baseline || FAILED=1
elif git grep -n -I -E "(AKIA[0-9A-Z]{16}|ghp_[0-9a-zA-Z]{36}|-----BEGIN (RSA|EC|OPENSSH) PRIVATE KEY-----)" -- ':!*.md' ':!*.baseline' > /dev/null 2>&1; then
  echo "[CRITICAL SENSOR FAILURE] Potential hardcoded credentials/private keys detected:"
  git grep -n -I -E "(AKIA[0-9A-Z]{16}|ghp_[0-9a-zA-Z]{36}|-----BEGIN (RSA|EC|OPENSSH) PRIVATE KEY-----)" -- ':!*.md' ':!*.baseline'
  FAILED=1
fi

# 3. Static Typechecker Sensor (Language-specific detection)
if [ -f "tsconfig.json" ] && command -v npx >/dev/null 2>&1; then
  echo "--> Running TypeScript typecheck..."
  npx tsc --noEmit || FAILED=1
elif [ -f "go.mod" ] && command -v go >/dev/null 2>&1; then
  echo "--> Running Go vet..."
  go vet ./... || FAILED=1
elif [ -f "Cargo.toml" ] && command -v cargo >/dev/null 2>&1; then
  echo "--> Running Cargo check..."
  cargo check || FAILED=1
elif [ -f "pyproject.toml" ] || [ -f "setup.py" ]; then
  if command -v mypy >/dev/null 2>&1; then
    echo "--> Running mypy..."
    mypy . || FAILED=1
  fi
fi

# 4. Fast Linter / Anti-Slop Sensor
if [ -f "package.json" ] && command -v npx >/dev/null 2>&1; then
  if command -v oxlint >/dev/null 2>&1; then
    echo "--> Running oxlint..."
    oxlint || FAILED=1
  elif npm run | grep -q "lint"; then
    echo "--> Running npm run lint..."
    npm run lint || FAILED=1
  fi
fi

# 5. Test Hygiene Sensor (if available in skills/tdd/scripts)
if [ -f "skills/tdd/scripts/check_test_hygiene.py" ] && command -v python3 >/dev/null 2>&1; then
  echo "--> Running test hygiene sensor..."
  python3 skills/tdd/scripts/check_test_hygiene.py . || FAILED=1
elif [ -f "skills/tdd/scripts/check_test_hygiene.py" ] && command -v python >/dev/null 2>&1; then
  echo "--> Running test hygiene sensor..."
  python skills/tdd/scripts/check_test_hygiene.py . || FAILED=1
fi

if [ "$FAILED" -ne 0 ]; then
  echo "[SENSOR SUMMARY] Pre-flight deterministic checks FAILED. Resolve mechanical issues before peer review."
  exit 1
fi

echo "[SENSOR SUMMARY] All deterministic pre-flight review sensors passed."
exit 0
