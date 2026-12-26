#!/usr/bin/env bash
# Encrypt backup files so that only the owner of the private key can open them.
#
# This repository is public. Whatever the backup workflow stores as an artifact
# can be downloaded by anyone with a GitHub account, and a dump holds every
# client's record. So nothing leaves the runner except what this script wrote.
#
# `age` encrypts to a PUBLIC key. The private key never comes near GitHub, so
# someone who takes over the repository and all its secrets still cannot open a
# stored backup.
#
# Post-quantum keys only (`age1pq1…`, made by `age-keygen -pq` from v1.3 on). A
# stranger can keep a public file for as long as they like, and the older keys
# may one day be breakable.
#
# ENVIRONMENT
#   NW_BACKUP_PUBLIC_KEY   the public key. Held as a secret, not because it is
#                          one, but because GitHub prints variables in the log:
#                          a private key pasted by mistake would be published.
#
# Usage: encrypt-backup.sh --check-key
#        encrypt-backup.sh <output-directory> <file> [<file>...]
set -euo pipefail

GUIDE='docs/runbooks/backup-and-restore.md'
# A key copied out of a terminal can carry line breaks.
KEY="${NW_BACKUP_PUBLIC_KEY:-}"
KEY="${KEY//[[:space:]]/}"

# Never print the value in any of these.
if [ -z "$KEY" ]; then
  echo "::error::NW_BACKUP_PUBLIC_KEY is not set, so nothing was backed up: a backup is only stored encrypted. See $GUIDE."
  exit 1
fi
if [[ "$KEY" == *AGE-SECRET-KEY* ]]; then
  echo "::error::NW_BACKUP_PUBLIC_KEY holds a PRIVATE key. Delete it, make a new pair and store only the public half, which starts with age1pq1. See $GUIDE."
  exit 1
fi
if ! [[ "$KEY" =~ ^age1pq1[02-9ac-hj-np-z]{1900,}$ ]]; then
  echo "::error::NW_BACKUP_PUBLIC_KEY is not a whole age public key. It is one line of about 1,960 characters that starts with age1pq1. See $GUIDE."
  exit 1
fi
if [ "${1:-}" = --check-key ]; then exit 0; fi

if [ "$#" -lt 2 ]; then
  echo "::error::encrypt-backup.sh needs an output directory and at least one file."
  exit 2
fi

out="$1"
shift
mkdir -p "$out"
unfinished="$(mktemp -d)"
trap 'rm -rf "$unfinished"' EXIT

for file in "$@"; do
  name="$(basename "$file").age"
  age --recipients-file <(printf '%s\n' "$KEY") --output "$unfinished/$name" "$file" || {
    echo "::error::$name could not be encrypted. If age calls the key malformed, NW_BACKUP_PUBLIC_KEY was not copied whole: set it again. See $GUIDE."
    exit 1
  }

  # Looked at, not assumed: the header, and that it holds more bytes than went in.
  if [ "$(head -n 1 "$unfinished/$name")" != 'age-encryption.org/v1' ] ||
    [ "$(stat -c%s "$unfinished/$name")" -le "$(stat -c%s "$file")" ]; then
    echo "::error::$name is not a complete encrypted file."
    exit 1
  fi
  # Moved only when whole, so a file in the output directory is always safe to store.
  mv "$unfinished/$name" "$out/$name"
  echo "encrypted: $name ($(stat -c%s "$out/$name") bytes)"
done
