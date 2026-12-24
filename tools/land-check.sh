#!/bin/sh
# The rules that cross both folders (see tools/land_check.py). Called by land4 and by CI.
exec python3 "$(dirname "$0")/land_check.py" "$@"
