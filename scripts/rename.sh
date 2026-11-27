#!/usr/bin/env bash
# Rename the product everywhere. Usage: scripts/rename.sh OldName NewName   (e.g. scripts/rename.sh Aethelsoft Aethesoft)
set -euo pipefail
[ $# -eq 2 ] || { echo "usage: $0 OldName NewName"; exit 1; }
old="$1"; new="$2"
files=$(grep -rIl -i -- "$old" . --exclude-dir=.git --exclude-dir=node_modules || true)
[ -n "$files" ] || { echo "nothing to rename"; exit 0; }
OLD="$old" NEW="$new" perl -pi -e '
  BEGIN { $o=$ENV{OLD}; $n=$ENV{NEW}; }
  s/\Q$o\E/$n/g; s/\Q\U$o\E/\U$n/g; s/\Q\L$o\E/\L$n/g;
' $files
echo "renamed $old -> $new in $(echo "$files" | wc -l) files"
