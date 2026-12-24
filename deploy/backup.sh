#!/usr/bin/env bash
# Nightly PostgreSQL backup for the home-server stack.
# Usage: ./deploy/backup.sh [output-dir]   (default /srv/backups/iftiqad)
# Cron:  30 2 * * * /srv/iftiqad/app/deploy/backup.sh >> /var/log/iftiqad-backup.log 2>&1
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
COMPOSE_FILE="$ROOT_DIR/deploy/docker-compose.prod.yml"
ENV_FILE="${ENV_FILE:-$ROOT_DIR/.env}"
OUT_DIR="${1:-/srv/backups/iftiqad}"
KEEP_DAYS="${KEEP_DAYS:-14}"

if [[ ! -f "$ENV_FILE" ]]; then
  echo "Missing env file: $ENV_FILE" >&2
  exit 1
fi

# shellcheck disable=SC1090
set -a; source "$ENV_FILE"; set +a
DB_USER="${POSTGRES_USER:-iftiqad}"
DB_NAME="${POSTGRES_DB:-iftiqad}"

mkdir -p "$OUT_DIR"
STAMP="$(date +%F-%H%M%S)"
OUT="$OUT_DIR/iftiqad-$STAMP.sql.gz"
TMP="$OUT.tmp"

echo "[$(date -Is)] Starting backup of $DB_NAME -> $OUT"
if ! docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" exec -T postgres \
  pg_dump --clean --if-exists --no-owner --no-privileges -U "$DB_USER" -d "$DB_NAME" \
  | gzip -9 > "$TMP"; then
  rm -f "$TMP"
  echo "Backup FAILED" >&2
  exit 1
fi

mv "$TMP" "$OUT"
# Integrity check: dump must end with PostgreSQL completion marker.
if ! gzip -t "$OUT" || ! gunzip -c "$OUT" | tail -n 5 | grep -q "PostgreSQL database dump complete"; then
  echo "Backup integrity check FAILED: $OUT" >&2
  rm -f "$OUT"
  exit 1
fi

find "$OUT_DIR" -name 'iftiqad-*.sql.gz' -type f -mtime "+$KEEP_DAYS" -delete
echo "[$(date -Is)] Backup OK: $(du -h "$OUT" | cut -f1) ($OUT). Retention: ${KEEP_DAYS} days."
