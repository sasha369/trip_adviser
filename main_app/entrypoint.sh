#!/bin/sh
set -e

EXTRACT_DIR="${EXTRACT_ROOT:-/app/private/extractions}"

# Именованные volume-ы Docker могут быть созданы с владельцем root.
# Чиним права, чтобы процессы под appuser могли писать файлы.
mkdir -p "$EXTRACT_DIR" /app/media /app/static
chown appuser:appuser /app/media /app/static
chown appuser:appuser "$(dirname "$EXTRACT_DIR")"
chown -R appuser:appuser "$EXTRACT_DIR"

if [ "${RUN_MIGRATIONS:-1}" = "1" ]; then
    gosu appuser python manage.py migrate --noinput
    gosu appuser python manage.py collectstatic --noinput
fi

exec gosu appuser "$@"
