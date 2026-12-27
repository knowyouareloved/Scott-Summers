#!/bin/sh
# The rules that cross both folders (see tools/land_check.py). Run before a change is merged, and by CI.
exec python3 "$(dirname "$0")/land_check.py" "$@"
