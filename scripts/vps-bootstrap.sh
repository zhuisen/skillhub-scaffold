#!/usr/bin/env bash
#
# VPS bootstrap — turn a fresh Ubuntu 22.04 / 24.04 LTS into a hardened
# Docker host ready for skill-hub + Codex relay + other services.
#
# Run AS ROOT on a freshly provisioned VPS:
#   curl -fsSL https://raw.githubusercontent.com/zhuisen/skillhub-scaffold/main/scripts/vps-bootstrap.sh | bash
#   # OR after manual git clone:
#   sudo bash scripts/vps-bootstrap.sh
#
# Idempotent — safe to re-run. Each section detects "already done" and skips.
#
# What it does:
#   1. apt update + unattended-upgrades (auto security patches)
#   2. Install Docker CE + Compose plugin (official repo, not snap)
#   3. UFW firewall: allow 22 (ssh), 80 (caddy), 443 (caddy); deny rest
#   4. Fail2ban for ssh brute-force protection
#   5. Create non-root `deploy` user with docker group
#   6. SSH hardening: disable password auth, disable root login (optional, prompted)
#   7. Set timezone to UTC
#   8. Create /srv directory tree for stacks
#
# Exit code: 0 success, 1 error mid-flight (re-run safe)

set -euo pipefail

# ─── prereqs ────────────────────────────────────────────
if [ "$(id -u)" -ne 0 ]; then
  echo "Run as root: sudo bash $0"
  exit 1
fi

. /etc/os-release
if [ "$ID" != "ubuntu" ]; then
  echo "Tested on Ubuntu only. You're on: $ID. Continue at your own risk."
  read -p "Continue? [y/N] " -r REPLY
  [[ $REPLY =~ ^[Yy]$ ]] || exit 1
fi

GREEN='\033[0;32m'; BLUE='\033[0;34m'; YELLOW='\033[0;33m'; NC='\033[0m'
log()  { echo -e "${BLUE}[bootstrap]${NC} $*"; }
ok()   { echo -e "${GREEN}[bootstrap]${NC} $*"; }
warn() { echo -e "${YELLOW}[bootstrap]${NC} $*"; }

# ─── 1. apt + unattended-upgrades ───────────────────────
log "1/8  apt update + unattended-upgrades"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get upgrade -yqq
apt-get install -yqq curl wget gnupg ca-certificates lsb-release \
  unattended-upgrades apt-listchanges \
  ufw fail2ban \
  htop ncdu git rsync jq \
  postgresql-client redis-tools

# enable auto security updates
dpkg-reconfigure -plow unattended-upgrades || true
ok "apt + auto-updates configured"

# ─── 2. Docker CE + Compose plugin ──────────────────────
log "2/8  Docker CE + compose"
if ! command -v docker >/dev/null 2>&1; then
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg \
    | gpg --dearmor -o /etc/apt/keyrings/docker.gpg
  chmod a+r /etc/apt/keyrings/docker.gpg
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] \
        https://download.docker.com/linux/ubuntu $VERSION_CODENAME stable" \
        > /etc/apt/sources.list.d/docker.list
  apt-get update -qq
  apt-get install -yqq docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
  systemctl enable --now docker
  ok "docker installed"
else
  ok "docker already installed: $(docker --version)"
fi

# ─── 3. UFW firewall ───────────────────────────────────
log "3/8  UFW firewall"
ufw --force reset >/dev/null
ufw default deny incoming
ufw default allow outgoing
ufw allow 22/tcp comment 'ssh'
ufw allow 80/tcp comment 'caddy http'
ufw allow 443/tcp comment 'caddy https'
ufw --force enable
ok "ufw active: 22/80/443 only"

# ─── 4. fail2ban ───────────────────────────────────────
log "4/8  fail2ban for ssh"
cat > /etc/fail2ban/jail.local <<'EOF'
[DEFAULT]
bantime = 3600
findtime = 600
maxretry = 5

[sshd]
enabled = true
port = ssh
backend = systemd
EOF
systemctl restart fail2ban
systemctl enable fail2ban
ok "fail2ban active"

# ─── 5. deploy user with docker group ──────────────────
log "5/8  deploy user"
if ! id -u deploy >/dev/null 2>&1; then
  useradd -m -s /bin/bash -G docker deploy
  mkdir -p /home/deploy/.ssh
  # if root has authorized_keys, copy them so deploy works the same way
  if [ -f /root/.ssh/authorized_keys ]; then
    cp /root/.ssh/authorized_keys /home/deploy/.ssh/
    chmod 600 /home/deploy/.ssh/authorized_keys
  fi
  chown -R deploy:deploy /home/deploy/.ssh
  chmod 700 /home/deploy/.ssh
  # passwordless sudo (optional, for ops convenience)
  echo "deploy ALL=(ALL) NOPASSWD:ALL" > /etc/sudoers.d/deploy
  ok "user 'deploy' created with docker group + sudo"
else
  ok "user 'deploy' already exists"
fi

# ─── 6. SSH hardening ──────────────────────────────────
log "6/8  SSH hardening"
SSHD_CFG=/etc/ssh/sshd_config
sed -i 's/^#*PasswordAuthentication.*/PasswordAuthentication no/' "$SSHD_CFG"
sed -i 's/^#*ChallengeResponseAuthentication.*/ChallengeResponseAuthentication no/' "$SSHD_CFG"
sed -i 's/^#*PubkeyAuthentication.*/PubkeyAuthentication yes/' "$SSHD_CFG"
sed -i 's/^#*PermitEmptyPasswords.*/PermitEmptyPasswords no/' "$SSHD_CFG"
# don't disable root login automatically — let operator decide (some prefer
# to login as root for first-time bootstrap, then switch later)
warn "Root SSH login NOT disabled — recommended manually after first deploy:"
warn "  sed -i 's/^#*PermitRootLogin.*/PermitRootLogin no/' /etc/ssh/sshd_config && systemctl restart ssh"
systemctl restart ssh
ok "ssh hardened (password auth disabled)"

# ─── 7. timezone ───────────────────────────────────────
log "7/8  timezone → UTC"
timedatectl set-timezone UTC
ok "timezone: $(timedatectl show -p Timezone --value)"

# ─── 8. /srv layout ────────────────────────────────────
log "8/8  /srv directory layout"
mkdir -p /srv/skill-hub /srv/codex-relay /srv/backups
chown -R deploy:deploy /srv
ok "/srv tree created (owned by deploy)"

# ─── summary ───────────────────────────────────────────
echo
echo -e "${GREEN}─────────────────────────────${NC}"
echo -e "${GREEN}✓ VPS bootstrap complete${NC}"
echo -e "${GREEN}─────────────────────────────${NC}"
echo
echo "Next steps:"
echo "  1. ssh deploy@<this-vps-ip>"
echo "  2. cd /srv/skillhub-framework && git clone https://github.com/zhuisen/skillhub-scaffold.git ."
echo "  3. cp .env.example .env  # fill secrets (openssl rand -hex 32)"
echo "  4. docker compose up -d"
echo "  5. configure DNS A record + CF orange-cloud"
echo
echo "Verify all green:"
echo "  ./scripts/health-check.sh"
echo
echo "Server stats:"
echo "  - Docker:    $(docker --version | cut -d, -f1)"
echo "  - Compose:   $(docker compose version --short)"
echo "  - Firewall:  ufw status"
echo "  - SSH:       PasswordAuth=disabled, PubkeyAuth=enabled"
echo "  - Auto-updates: $(systemctl is-enabled unattended-upgrades.service 2>/dev/null || echo unknown)"
