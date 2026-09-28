# VPS 部署 — 完整 Playbook

> **场景**：把 skillhub-framework 部署到一台 Linux VPS（Ubuntu 22.04 / 24.04 LTS），
> 通过 Cloudflare 橙云反代向公网员工提供服务。
> **替代**：原 macOS + cloudflared 部署（保留在 RUNBOOK.md「Native deploy macOS」章节做开发用）。
>
> **一次部署需时**：约 60-90 分钟（含等 DNS 生效 + 等首次镜像构建）。

---

## 0. 前置准备清单

| 项 | 怎么搞 |
|---|---|
| **VPS** | Vultr Tokyo High Frequency 2vCPU/4GB/128GB NVMe ($24/mo) — 推荐 |
| **域名** | 任意已托管在 Cloudflare 的域名 |
| **本机 SSH 公钥** | `cat ~/.ssh/id_ed25519.pub`（没有就 `ssh-keygen -t ed25519`） |
| **OpenAI / Codex relay key** | 客户提供他们自己的 OPENAI_API_KEY，避免你贴自己的 |

---

## 1. 开 VPS

### Vultr Tokyo High Frequency（推荐）

1. https://www.vultr.com 注册 / 登录
2. Deploy New Server
3. **Server Type**: Cloud Compute - High Frequency
4. **Server Location**: **Tokyo (NRT)**
5. **Server Image**: Ubuntu 24.04 LTS x64
6. **Plan**: $24/mo（2 vCPU AMD EPYC / 4 GB RAM / 128 GB NVMe / 4 TB transfer）
7. **Additional Features**: 勾上 IPv6、Auto Backups（+$4.8/mo，强烈建议）
8. **SSH Keys**: 上传你的公钥（粘贴 `~/.ssh/id_ed25519.pub` 内容）
9. **Server Hostname**: `skillhub-prod`
10. Deploy → 等 1-2 分钟拿到 public IP

### 替代：Hetzner CPX21（最便宜，欧洲机房）

如果客户能接受 250-350ms 延迟，€5.83/mo（约 $7）。注册时区域选 Falkenstein (Germany) 或 Helsinki (Finland)。

---

## 2. SSH 进 VPS + 跑 bootstrap 脚本

```bash
# 第一次登录（root）
ssh root@<VPS IP>

# 拉 bootstrap 脚本 + 跑（一条命令搞定 Docker + 防火墙 + 用户 + SSH 加固）
curl -fsSL https://raw.githubusercontent.com/zhuisen/skillhub-scaffold/main/scripts/vps-bootstrap.sh | bash
```

跑完输出会给你下一步指引。**SSH password auth 已被禁掉**，之后只能用 key 登录。

---

## 3. 切到 deploy 用户 + clone 项目

```bash
# bootstrap 已建好 deploy 用户 + docker 组 + sudo 免密
su - deploy

# clone 主仓 + 姐妹仓
cd /srv/skillhub-framework
git clone https://github.com/zhuisen/skillhub-scaffold.git .

# 创建 .env
cp .env.example .env
nano .env       # 编辑下面这些必填项
```

**`.env` 关键字段**（配合 VPS 部署）：

```bash
# 必填三件套（用 openssl rand -hex 32 生成）
AUTH_SECRET=<openssl rand -hex 32>
DISPATCH_TOKEN=<openssl rand -hex 32>
COOKIE_ENCRYPTION_KEY=<openssl rand -hex 32>

# 客户公网域名（必填，Caddy 用此自动签发证书）
PUBLIC_HOSTNAME=skillhub.<客户域名>.com
PUBLIC_EMAIL=ops@<客户域名>.com

# LLM provider — 客户用自己的账号
LLM_PROVIDER=openai
OPENAI_API_KEY=sk-...
OPENAI_BASE_URL=https://api.openai.com/v1
# 或客户用你的 codex relay：
# OPENAI_BASE_URL=https://api.example.com/v1


# 注册模式
REGISTRATION_MODE=first-admin-only
SESSION_DAYS=7

# Worker 并发
WORKER_CONCURRENCY=3
```

---

## 4. 一键起服务（生产 overlay 自动叠加）

```bash
cd /srv/skillhub-framework
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d
# 等 3-5 分钟首次构建（之后再启秒级）
docker compose -f docker-compose.yml -f docker-compose.prod.yml ps
```

应该看到所有服务 `Up (healthy)`：

```
NAME                   STATE
skillhub-framework-postgres-1   Up (healthy)
skillhub-framework-redis-1      Up (healthy)
skillhub-framework-migrator-1   Exited (0)        ← 一次性，正常
skillhub-framework-dispatch-1   Up (healthy)
skillhub-framework-nextjs-1     Up
$(sudo docker ps --filter name=skillhub-framework-worker --format '{{.Names}}' | head -1)     Up
skillhub-beat-1        Up                ← 定时任务：孤儿产物巡检 / 健康巡检
skillhub-framework-caddy-1      Up
```

跑健康检查：
```bash
./scripts/health-check.sh
# 应为 pass: 17 / fail: 0
```

---

## 5. 配 Cloudflare DNS（橙云反代，最快路径）

**Cloudflare 控制台**（你域名管理的那个 zone）：

1. **DNS** → **Records** → Add record
   - Type: **A**
   - Name: `skillhub`（最终 = `skillhub.<客户域名>.com`）
   - IPv4 address: `<VPS public IP>`
   - Proxy status: **Proxied (橙云)** ← 关键
   - TTL: Auto
2. 同时加 `AAAA` 记录指向 VPS IPv6（如果有）
3. 等 1-2 分钟 DNS 生效

**SSL/TLS** → **Overview**：
- Encryption mode: **Full (strict)**（CF → VPS 之间 TLS，Caddy 提供有效证书）
- 不要选 "Flexible"（明文回源）

**Page Rules** → 加 1 条（性能加速）：
- URL: `skillhub.<客户域名>.com/_next/static/*`
- Settings: **Cache Level = Cache Everything** + **Edge Cache TTL = 1 month**

---

## 6. 验证全链路

```bash
# 浏览器
open https://skillhub.<客户域名>.com

# 命令行
curl -I https://skillhub.<客户域名>.com/dashboard
# 期待：HTTP/2 200 + cache-control: no-store, must-revalidate
# 期待：cf-ray header 存在（说明 CF 反代生效）

curl -I https://skillhub.<客户域名>.com/_next/static/chunks/<hash>.js
# 期待：cf-cache-status: HIT（首次 MISS，第二次起 HIT）

# VPS 上
./scripts/health-check.sh
# 应为 pass: 17 / fail: 0
```

第一次注册账号（VPS 上没人 = 自动 admin）：

```bash
open https://skillhub.<客户域名>.com/register
```

---

## 7. 数据迁移（如果 Mac 上有历史数据）

> 跳过此章如果是全新部署。

### Mac 上导出

```bash
cd ~/Projects/active/skillhub-framework
# 停止前端避免事务冲突；worker/beat 也停
docker compose stop nextjs worker beat
docker compose exec -T postgres pg_dump -U skillhub -Fc skillhub > /tmp/skillhub.dump
# 同时打包 data/ (cookies 是 docker volume 但 uploads/output 是 bind mount)
tar czf /tmp/skillhub-data.tgz data/uploads data/output
```

### 上传到 VPS

```bash
scp /tmp/skillhub.dump deploy@<VPS IP>:/tmp/
scp /tmp/skillhub-data.tgz deploy@<VPS IP>:/tmp/
```

### VPS 上导入

```bash
cd /srv/skillhub-framework
# 先停服务
docker compose -f docker-compose.yml -f docker-compose.prod.yml stop nextjs worker beat
# 清空当前 DB（如果是新建 VPS 没数据可跳过）
docker compose exec -T postgres psql -U skillhub -d postgres -c "DROP DATABASE IF EXISTS skillhub;"
docker compose exec -T postgres psql -U skillhub -d postgres -c "CREATE DATABASE skillhub;"
# 恢复
docker compose exec -T postgres pg_restore -U skillhub -d skillhub /tmp/skillhub.dump
# 解开 data
tar xzf /tmp/skillhub-data.tgz
# 启动
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d
./scripts/health-check.sh
```

⚠️ **AUTH_SECRET / COOKIE_ENCRYPTION_KEY 必须跟 Mac 那边的一致**，否则旧 session 全失效、旧 cookie 解密失败。

```bash
# Mac 上
grep -E "AUTH_SECRET|COOKIE_ENCRYPTION_KEY" <本地仓库>/.env
# 把对应的值同步到 VPS .env
```

---

## 8. 备份策略（cron + 异地）

### 每日 pg_dump → 本地

```bash
# /home/deploy/scripts/backup-db.sh
# ⚠️ 留档副本，SSOT 是 VPS 上的真文件——照抄前先 diff（本块 2026-08-04 与真脚本对齐过一次）。
set -e

PROJECT=/srv/skillhub-framework
BACKUP_DIR=/srv/backups
DATE=$(date +%Y%m%d_%H%M)
DUMP_FILE=$BACKUP_DIR/skillhub_${DATE}.dump

mkdir -p $BACKUP_DIR
cd $PROJECT

docker compose exec -T postgres pg_dump -U skillhub -Fc skillhub > $DUMP_FILE
test -s $DUMP_FILE || { echo "ERROR: dump 0 字节"; rm -f $DUMP_FILE; exit 1; }   # 空 dump 绝不入库

# 本地保留 30 天（异地由私库永久留存）
find $BACKUP_DIR -maxdepth 1 -name "skillhub_*.dump" -mtime +30 -delete

# 异地：/srv/backups 本身是 git working tree → push 进 GitHub 私库（建立步骤见下节）
cd $BACKUP_DIR
git add -A
SIZE=$(ls -lh $DUMP_FILE | awk '{print $5}')
git commit -m "backup $DATE ($SIZE)" >/dev/null || { echo "无新变化，跳过推送"; exit 0; }
git push origin main 2>&1 | tail -3
echo "OK: 备份 + 推送完成 ($SIZE)"
```

```bash
chmod +x /home/deploy/scripts/backup-db.sh
crontab -e
# 加: 每天凌晨 3 点
0 3 * * * /home/deploy/scripts/backup-db.sh >> /var/log/skillhub-backup.log 2>&1
```

### 异地备份（可选）

把 `/srv/backups` 做成一个 git working tree，origin 指向你自己的**私有**备份仓，`backup-db.sh` 在
`pg_dump -Fc` 之后 commit + push 即可获得永久历史。建议给该仓单独配 deploy key（ssh host 别名 + 独立 IdentityFile）。

- **从异地恢复**：
  ```bash
  git -C /tmp clone git@github.com:<your-org>/<your-backup-repo>.git restore
  cd /srv/skillhub-framework && sudo docker compose exec -T postgres \
    pg_restore -U skillhub -d skillhub -c < /tmp/restore/skillhub_YYYYMMDD_HHMM.dump
  ```
  （`-c` = 先 drop 旧对象的覆盖式恢复；恢复前先在临时库 `pg_restore` 点数验证 dump 内容）

> `pg_dump` 只保业务数据，保不住配置：VPS 上就地改过的 `caddy/Caddyfile`、备份脚本和 crontab 也应一并留底；
> `.env`（`AUTH_SECRET` 丢失 = 全部用户 session 失效）等密钥不进 git，另存密码管理器。

## 9. 监控 + on-call

### UptimeRobot（免费）

https://uptimerobot.com 创建监控：
- HTTP keyword: `https://skillhub.<客户域名>.com/api/auth/me`
- 期望响应包含 `未登录`（HTTP 401 算正常 — 服务活着）
- 间隔 5 min
- 挂掉发邮件 / 飞书 webhook 给你

### 本地 health-check cron

```bash
crontab -e
# 加: 每小时跑一次自检，挂了才输出
0 * * * * cd /srv/skillhub-framework && ./scripts/health-check.sh --quiet || /home/deploy/scripts/notify-failure.sh
```

`notify-failure.sh` 用 curl 发飞书机器人 webhook，你手机上立即收到。

---

## 10. 升级流程（你 push 新代码后）

> ★ 用 `scripts/safe-deploy.sh`，**不要**用裸 `docker compose up -d --build`（全栈）：默认 10s
> stop_grace → SIGKILL 在跑任务 + celery `acks_late` / `visibility_timeout=86400` → 被杀任务 24h
> 不自动重投（曾这么杀掉 950-ASIN 销量任务；safe-deploy 就是为此造的）。

```bash
# VPS 上一行（完整升级：worker 代码 / schema / 多服务变动）
cd /srv/skillhub-framework && git fetch --tags origin && git pull --ff-only && \
  ./scripts/safe-deploy.sh --prod --wait --yes && \
  ./scripts/health-check.sh
```

- `--wait`：先 build 新镜像（不动运行容器）→ 排空在跑任务到 0 → 再整体重建，**绝不打断在途任务**。
- `--rolling`：必须立刻上、可容忍重建中那一池任务被重投（stage-aware skill 会续跑）。
- **纯前端改动**（只动 nextjs 不碰 worker）：`docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build nextjs`（单服务，不碰 worker 池）。

shell alias：
```bash
# /home/deploy/.bashrc
alias skup='cd /srv/skillhub-framework && git pull && ./scripts/safe-deploy.sh --prod --wait --yes && ./scripts/health-check.sh'
```

升级是**滚动**的，next.js 容器重启期间 cf 边缘缓存兜底（`_next/static/*` 全部命中），员工感知是 1-2 秒小停顿。

回滚：

> ⚠️ **回滚 / 大版本升级前必须先 dump 数据库**。曾发生过：v2.8.12 → v2.6.35 回滚时
> `docker compose up -d` 把 `pgdata` 卷重建（compose 卷名 / postgres 版本变化都可能触发），
> 用户表清零，客户登录全部失败、无备份可恢复（`/srv/backups` 是空的，cron 没装上）。
>
> 落地动作（任何 checkout 不同 tag 之前先跑）：
> ```bash
> cd /srv/skillhub-framework
> docker compose exec -T postgres pg_dump -U skillhub -Fc skillhub \
>   > /srv/backups/skillhub_pre-rollback_$(date +%Y%m%d_%H%M).dump
> ls -lh /srv/backups/skillhub_pre-rollback_*.dump   # 确认 > 0 字节再继续
> ```
> 如果 `/srv/backups` 目录不存在或 owner 不对：`sudo mkdir -p /srv/backups && sudo chown deploy:deploy /srv/backups`。

```bash
cd /srv/skillhub-framework
git log --oneline -5      # 找上一个版本
git checkout v1.1.0       # tag 或 commit hash
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
```

回滚后**必须**核实：

```bash
docker compose exec -T postgres psql -U skillhub -d skillhub -c \
  "SELECT count(*) FROM users;"   # 应当 > 0；如果 0 行说明卷被重建了
```

如果 users 表是 0 行：检查 `docker volume ls | grep pgdata` 看有没有旧卷残留可挂回，
或从上面 dump 的 `.dump` 文件用 `pg_restore` 恢复。

---

## 11. 常见故障速查

| 症状 | 原因 | 修法 |
|---|---|---|
| 域名打不开 | DNS 没生效 / CF 没开橙云 | `dig skillhub.客户.com` 看返回是不是 CF IP（104.x / 172.x 段） |
| HTTPS 证书报错 | Caddy 没拿到 LE 证书 | `docker compose logs caddy`；常见是 80 端口没开（ufw allow 80） |
| 502 Bad Gateway | Next.js 容器没起 | `docker compose logs nextjs`；通常 .env 缺值 |
| 客户登录后立刻退出 | AUTH_SECRET 跟客户端缓存 cookie 不匹配 | 让客户清浏览器 cookie（中间件已加 no-store，下次正常） |
| 升级/回滚后所有用户登录失败 | pgdata 卷被 compose 重建，数据丢 | `psql -c "SELECT count(*) FROM users"` 验；从 `/srv/backups/*.dump` pg_restore，或让首位用户重新注册（自动 admin） |
| Worker 不动 | Redis 连不上 | `docker compose logs worker`；检查 REDIS_URL |
| Beat 不发任务 | beat 容器挂了 | `docker compose restart beat` |
| cookie 全无效 | COOKIE_ENCRYPTION_KEY 跟 DB 数据不匹配 | 是不是 .env 改过 key？必须跟当初加密时一致 |
| 客户网络 SSL 错 | 客户公司有 TLS 拦截 | 在客户网络配 SSL_CERT_FILE，不影响 VPS 端 |

完整 RUNBOOK 见 [RUNBOOK.md](../RUNBOOK.md) 。

---

## 12. 安全注意事项

部署完后必查：

- [ ] `ufw status` 只开 22/80/443
- [ ] `cat /etc/ssh/sshd_config | grep -i password` = `PasswordAuthentication no`
- [ ] 考虑把 root SSH 关掉：`PermitRootLogin no` + `systemctl restart ssh`
- [ ] `.env` 三个 secret 是 `openssl rand -hex 32` 真实生成的，不是默认值
- [ ] CF SSL/TLS mode = **Full (strict)**，不是 Flexible
- [ ] 在 CF 控制台开 **Bot Fight Mode**（免费版有）
- [ ] CF **Always Use HTTPS** 开（控制台）
- [ ] VPS 自动备份开（Vultr 控制台 +$4.8/mo，强烈建议）
- [ ] `docker compose ps` 没有任何 service 暴露在 host（只有 caddy 80/443）

---

## 13. 关掉 Mac 旧服务（迁移完成后）

确认 VPS 跑稳一周后再关 Mac：

```bash
# Mac 上
cd ~/Projects/active/skillhub-framework
docker compose down
# 关 cloudflared
sudo launchctl unload /Library/LaunchDaemons/com.cloudflare.cloudflared.plist 2>/dev/null
sudo cloudflared service uninstall

# CF 控制台：删掉旧的 cf-tunnel（如果是 cf-tunnel 模式）
```

Mac 退役为开发机：
- 偶尔 `git push`
- 写新功能、调试
- 关盖、出差、带去咖啡馆 — 业务全程不影响

---

## 14. 收益对比

| 维度 | Mac + cf-tunnel | VPS + Caddy + CF 反代 |
|---|---|---|
| 客户首屏 | 1-3 s | **100-300 ms** |
| Mac 关盖 | 全员断服 | 完全无感 |
| 上行带宽 | 5-30 Mbps | **1 Gbps** |
| 24/7 在线 | ❌ | ✅ |
| 自动续证书 | ❌ | ✅ Caddy LE |
| 资源限额 | ❌ | ✅ `deploy.resources` |
| 自动重启 | ❌ | ✅ `restart: unless-stopped` |
| 月成本 | $0 | $24-29 (含备份) |

---

> 部署完后第一时间跑 `./scripts/health-check.sh` 截图发给我确认 `pass: 17 · fail: 0`。
