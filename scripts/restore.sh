#!/usr/bin/env bash
# Restaura a plataforma a partir de uma cópia. Uso (como root):
#   ./scripts/restore.sh /var/backups/cursos/banco/plataforma-AAAAMMDD-HHMM.db.gz [/var/backups/cursos/uploads]
set -euo pipefail
GZ="${1:?indique o ficheiro .db.gz}"; UP="${2:-}"
DATA="${DATA_DIR:-/var/lib/cursos}"
systemctl stop cursos
cp -a "$DATA/plataforma.db" "$DATA/plataforma.db.antes-do-restauro.$(date +%s)" 2>/dev/null || true
rm -f "$DATA/plataforma.db-wal" "$DATA/plataforma.db-shm"
gunzip -c "$GZ" > "$DATA/plataforma.db"
[ -n "$UP" ] && rsync -a "$UP/" "$DATA/uploads/"
chown -R cursos:cursos "$DATA"
systemctl start cursos
echo "Restaurado a partir de $GZ"
