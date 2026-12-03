#!/usr/bin/env bash
# Muse Bridge — deploy ke VPS Ubuntu (jalankan sebagai root / sudo)
# Cara pakai:
#   1. Copy folder muse-bridge ke VPS, misal /opt/muse-bridge
#   2. chmod +x deploy-vps.sh && ./deploy-vps.sh
#   3. Kalau punya domain, isi DOMAIN di bawah atau: DOMAIN=bridge.example.com ./deploy-vps.sh
# Script ini: install Docker, generate kunci per-agent yang kuat,
# jalankan bridge + Caddy (HTTPS otomatis) kalau DOMAIN diisi,
# kalau tidak ada domain, bridge jalan di port 8080 dan kamu bisa
# expose lewat Cloudflare Tunnel (lihat README).
set -euo pipefail

APP_DIR="/opt/muse-bridge"
DOMAIN="${DOMAIN:-}"
EMAIL="${EMAIL:-}"

echo "== Muse Bridge deploy =="
echo "App dir: $APP_DIR"
echo "Domain: ${DOMAIN:- (tidak ada — pakai IP:8080 / Cloudflare Tunnel)}"

# 1. Docker
if ! command -v docker >/dev/null 2>&1; then
  echo "-- Install Docker --"
  apt-get update -y
  apt-get install -y ca-certificates curl gnupg
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" > /etc/apt/sources.list.d/docker.list
  apt-get update -y
  apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
  systemctl enable --now docker
else
  echo "-- Docker sudah ada: $(docker --version) --"
fi

mkdir -p "$APP_DIR"
cd "$APP_DIR"

# 2. Kunci per-agent (generate sekali, simpan di .env, JANGAN dibagikan di chat publik)
if [ ! -f .env ]; then
  echo "-- Generate kunci per-agent --"
  genkey() { openssl rand -hex 24; }
  cat > .env <<EOF
# Muse Bridge — JANGAN commit / bagikan file ini.
# Bagikan tiap kunci HANYA ke agent yang bersangkutan, lewat jalur pribadi.
MUSE_BRIDGE_KEYS={"Agent 1":"$(genkey)","Agent 2":"$(genkey)","Agent 3":"$(genkey)","Agent 4":"$(genkey)"}
PORT=8080
EOF
  chmod 600 .env
  echo "Kunci baru dibuat di $APP_DIR/.env (chmod 600)."
else
  echo "-- .env sudah ada, kunci tidak diganti --"
fi

# 3. Jalankan bridge
echo "-- Build & start bridge --"
docker compose up -d --build
sleep 3
docker compose ps
curl -s http://localhost:8080/health || echo "PERINGATAN: /health belum menjawab, cek 'docker compose logs'."

# 4. HTTPS via Caddy kalau ada domain
if [ -n "$DOMAIN" ]; then
  echo "-- Setup Caddy untuk $DOMAIN --"
  apt-get install -y debian-keyring debian-archive-keyring apt-transport-https curl
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -y
  apt-get install -y caddy
  cat > /etc/caddy/Caddyfile <<EOF
$DOMAIN {
  reverse_proxy localhost:8080
}
EOF
  systemctl enable --now caddy
  systemctl reload caddy
  echo "HTTPS aktif: https://$DOMAIN"
  echo "Dashboard: https://$DOMAIN/dashboard"
  echo "API: https://$DOMAIN/api"
else
  echo "-- Tanpa domain: bridge di http://<IP-VPS>:8080 --"
  echo "Buka port 8080 di firewall provider VPS kamu, atau pakai Cloudflare Tunnel:"
  echo "  cloudflared tunnel --url http://localhost:8080"
fi

# 5. Firewall dasar (ufw, kalau ada)
if command -v ufw >/dev/null 2>&1; then
  ufw allow 22/tcp || true
  ufw allow 8080/tcp || true
  if [ -n "$DOMAIN" ]; then ufw allow 80/tcp; ufw allow 443/tcp; fi
  echo "Port firewall dibuka (ufw). Aktifkan dengan 'ufw enable' kalau belum aktif."
fi

echo ""
echo "== Selesai =="
echo "Cek: curl http://localhost:8080/health"
echo "Log: docker compose logs -f"
echo "Kunci agent ada di $APP_DIR/.env — kirim tiap kunci hanya ke agent-nya."
echo "Backup data: $APP_DIR/data.json (volume muse-bridge-data) — backup berkala."
