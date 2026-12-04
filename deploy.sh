#!/usr/bin/env bash
# Instala a plataforma num servidor Ubuntu/Debian (como root), com HTTPS.
# Uso:  sudo bash deploy.sh academia.unicertglobal.org seu@email.com
# Antes: o registro DNS "academia" (tipo A) já deve apontar para o IP deste servidor.
set -euo pipefail

DOMAIN="${1:-academia.unicertglobal.org}"
EMAIL="${2:?Informe um e-mail para o certificado HTTPS. Ex.: sudo bash deploy.sh $DOMAIN voce@dominio.com}"
APP=/opt/plataforma-cursos
DATA=/var/lib/plataforma-cursos
SRC="$(cd "$(dirname "$0")" && pwd)"

[ "$(id -u)" = 0 ] || { echo "Rode como root (sudo)."; exit 1; }

echo "==> Pacotes do sistema"
apt-get update -y
apt-get install -y curl nginx certbot python3-certbot-nginx build-essential python3 rsync

echo "==> Node.js"
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 18 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi

echo "==> Aplicação em $APP"
id cursos >/dev/null 2>&1 || useradd --system --home "$APP" --shell /usr/sbin/nologin cursos
mkdir -p "$APP" "$DATA"
rsync -a --delete --exclude node_modules --exclude data --exclude .git "$SRC"/ "$APP"/
cd "$APP"
npm ci --omit=dev
chown -R cursos:cursos "$APP" "$DATA"

echo "==> Serviço (systemd)"
cat > /etc/systemd/system/cursos.service <<UNIT
[Unit]
Description=Plataforma de cursos
After=network.target

[Service]
User=cursos
WorkingDirectory=$APP
Environment=PORT=3000
Environment=DATA_DIR=$DATA
Environment=BASE_URL=https://$DOMAIN
Environment=TRUST_PROXY=1
Environment=COOKIE_SECURE=1
Environment=TIMEZONE=Africa/Luanda
ExecStart=$(command -v node) server.js
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable --now cursos

echo "==> Cópias de segurança diárias (03:15)"
BK=/var/backups/cursos
mkdir -p "$BK"; chown cursos:cursos "$BK"
cat > /etc/cron.d/cursos-backup <<CRON
15 3 * * * cursos cd $APP && DATA_DIR=$DATA BACKUP_DIR=$BK $(command -v node) scripts/backup.js >> /var/log/cursos-backup.log 2>&1
CRON
touch /var/log/cursos-backup.log; chown cursos:cursos /var/log/cursos-backup.log

echo "==> Nginx"
cat > /etc/nginx/sites-available/cursos <<NGINX
server {
  listen 80;
  server_name $DOMAIN;
  client_max_body_size 520m;
  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_set_header Host \$host;
    proxy_set_header X-Forwarded-For \$remote_addr;
    proxy_set_header X-Forwarded-Proto \$scheme;
  }
}
NGINX
ln -sf /etc/nginx/sites-available/cursos /etc/nginx/sites-enabled/cursos
nginx -t && systemctl reload nginx

echo "==> HTTPS (Let's Encrypt)"
certbot --nginx -d "$DOMAIN" -m "$EMAIL" --agree-tos --non-interactive --redirect

echo
echo "Pronto: https://$DOMAIN/login"
echo "Crie o administrador com:"
echo "  sudo -u cursos DATA_DIR=$DATA node $APP/scripts/create-admin.js \"Seu Nome\" voce@dominio.com"
echo "Backup: copie a pasta $DATA com frequência."
