#!/bin/sh
# Quick checks of the whole repository, run before anything lands and in CI (job "together").
# Each one guards a rule that was broken once or would be expensive to break. Seconds, no installs.
set -u
cd "$(dirname "$0")/.." || exit 2
fail=0
say() { echo "land-check: $*"; fail=1; }

# 1. A test that needs scipy, the lab or the nowcast runs only where their pinned packages are installed:
#    it must be named tests/test_lab_*.py or tests/test_nowcast_*.py (the plain test job skips both patterns).
for f in tokyo-comps/tests/test_*.py; do
  case "$(basename "$f")" in test_lab_*|test_nowcast_*) continue;; esac
  if grep -qE '^[[:space:]]*(from|import)[[:space:]]+(scipy|pandas|matplotlib|lab|nowcast)([.[:space:]]|$)' "$f"; then
    say "$f imports scipy, pandas, matplotlib, lab or nowcast: rename it test_lab_* or test_nowcast_*"
  fi
done

# 2. The workflow that runs here reads only: no secret, no write permission.
ci=.github/workflows/ci.yml
grep -q 'secrets\.' "$ci" && say "$ci uses a secret"
grep -qE '^[[:space:]]*[a-z-]+:[[:space:]]*write' "$ci" && say "$ci asks for a write permission"
n=$(ls .github/workflows | wc -l)
[ "$n" = 1 ] || say ".github/workflows holds $n files; this round only ci.yml may run on main"

# 3. Spendscape ships nothing that points at a prototype or a test file.
if grep -rnE 'tests/|proto/' spendscape/index.html spendscape/src 2>/dev/null | grep -vE '^\S+:[0-9]+:\s*(//|\*|/\*)' | grep -E "(src|href|import|from|fetch)[^\n]*(tests/|proto/)" ; then
  say "a shipped Spendscape file refers to tests/ or proto/"
fi

# 4. The two copies of the company file are one file.
cmp -s tokyo-comps/data/snapshot/companies.json spendscape/data/companies.json || say "the two company files differ"

# 5. Nothing synthetic may be labelled real: a data folder whose manifest says synthetic must have "synthetic" in its name.
for m in tokyo-comps/data/*/manifest.json; do
  [ -f "$m" ] || continue
  d=$(basename "$(dirname "$m")")
  if grep -qE '"synthetic":[[:space:]]*true' "$m"; then
    case "$d" in *synthetic*) ;; *) say "$m says synthetic but its folder is called $d";; esac
  else
    case "$d" in *synthetic*) say "$m is in a folder called $d but does not say synthetic: true";; esac
  fi
done
exit $fail
