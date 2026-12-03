#!/usr/bin/env bash
set -euo pipefail

cd /srv/apps/DHA_Bot
set -a
# shellcheck source=/dev/null
source .env.db
set +a

BACKUP_DIR="/srv/apps/DHA_Bot/backups"
mkdir -p "${BACKUP_DIR}"
chmod 700 "${BACKUP_DIR}"

STAMP="$(date +%Y%m%d_%H%M%S)"
OUT_FILE="${BACKUP_DIR}/dha_bot_mongo_${STAMP}.archive.gz"

docker compose --env-file .env.db exec -T db mongodump \
  --username "${MONGO_INITDB_ROOT_USERNAME}" \
  --password "${MONGO_INITDB_ROOT_PASSWORD}" \
  --authenticationDatabase admin \
  --db ZaloBotDB \
  --archive --gzip > "${OUT_FILE}"

chmod 600 "${OUT_FILE}"
find "${BACKUP_DIR}" -maxdepth 1 -type f -name "dha_bot_mongo_*.archive.gz" -mtime +14 -delete

echo "Backup saved: ${OUT_FILE} ($(du -h "${OUT_FILE}" | cut -f1))"
