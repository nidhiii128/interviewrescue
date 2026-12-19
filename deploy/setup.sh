#!/usr/bin/env bash
# Sets up Interview Rescue on a fresh Ubuntu 24.04 server with HTTPS. Run it again to update.
#   curl -fsSL https://raw.githubusercontent.com/nidhiii128/interviewrescue/main/deploy/setup.sh | sudo bash
set -euo pipefail

REPO=https://github.com/nidhiii128/interviewrescue.git
APP=/opt/interview-rescue
DATA=/var/lib/interview-rescue

# Building the web app needs more memory than a small server has.
if [ ! -f /swapfile ]; then
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y git curl caddy openssl
if ! node --version 2>/dev/null | grep -q '^v22'; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi

id rescue >/dev/null 2>&1 || useradd --system --home "$DATA" --shell /usr/sbin/nologin rescue
if [ -d "$APP/.git" ]; then git -C "$APP" pull --ff-only; else git clone "$REPO" "$APP"; fi
cd "$APP"
npm ci --no-audit --no-fund
npm run build
install -d -o rescue -g rescue -m 700 "$DATA"

# Your keys live here. This file is made once and never overwritten.
if [ ! -f .env ]; then
  printf 'USE_BEDROCK=1\nAWS_REGION=ap-south-1\nGEMINI_API_KEY=\nSMTP_HOST=smtp.gmail.com\nSMTP_PORT=587\nSMTP_USER=\nSMTP_PASS=\n' > .env
fi
chown rescue:rescue .env && chmod 600 .env

# Signs the login cookies. Made on the server, so it is never in Git.
if [ ! -f /etc/interview-rescue.secret ]; then
  echo "JWT_SECRET=$(openssl rand -hex 32)" > /etc/interview-rescue.secret
  chmod 600 /etc/interview-rescue.secret
fi

# FREE_TESTING=1 lets judges unlock everything without paying.
cat > /etc/systemd/system/interview-rescue.service <<UNIT
[Unit]
Description=Interview Rescue
After=network.target

[Service]
User=rescue
WorkingDirectory=$APP
Environment=NODE_ENV=production HOST=127.0.0.1 PORT=3000 DB_FILE=$DATA/rescue.db FREE_TESTING=1
EnvironmentFile=/etc/interview-rescue.secret
ExecStart=/usr/bin/node --experimental-sqlite --env-file=$APP/.env server/index.js
Restart=always

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable interview-rescue
systemctl restart interview-rescue

# A free name for this server's address, so it can get a real HTTPS certificate.
DOMAIN=${DOMAIN:-$(curl -fsS https://checkip.amazonaws.com | tr -d '[:space:]' | tr . -).sslip.io}
printf '%s {\n  reverse_proxy 127.0.0.1:3000\n}\n' "$DOMAIN" > /etc/caddy/Caddyfile
systemctl restart caddy

echo
echo "Done. Your app: https://$DOMAIN"
echo "Add your keys with:  sudo nano $APP/.env"
echo "Then restart with:   sudo systemctl restart interview-rescue"
