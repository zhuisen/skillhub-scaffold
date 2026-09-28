# Cloudflare Tunnel 部署 + 优化（macOS 服务端）

> **场景**：MacBook 跑 skill-hub（docker compose）→ cloudflared 暴露公网 → Windows 员工浏览器访问。
> 默认配置 = 慢。本文是**必须做**的优化清单，按顺序执行。

---

## 0. 现状的卡顿根因（先理解再动）

打开浏览器 F12 → Network 看到这种现象：
- 每个 JS chunk **0.7 KB - 40 KB**，**Time 1-5 秒**
- 一个页面 26+ chunk，全部加载完 60-90 秒
- 体感"卡死然后突然刷出来"

**不是带宽不够，是请求次数 × per-request 延迟累加**：

```
Windows 员工
   │  HTTPS  RTT 50-150ms
   ▼
Cloudflare 边缘节点（不缓存）
   │  cloudflared 反代 RTT 30-80ms
   ▼
MacBook cloudflared 进程
   │  TCP 新建（next.js 默认 Connection: close）
   ▼
Next.js 容器
```

26 个 chunk × (50ms + 50ms + TCP-handshake-20ms + 处理-50ms) = **理论 4.5s**，叠加 ISP 抖动到 30-90s。

---

## 1. 必做（按收益排序）

### 1.1 给 `_next/static/*` 在 CF 边缘加 Page Rule（**最大杀器**）

> **效果**：第一个员工付费加载，后续所有员工直接命中 CF 边缘缓存（不走 Mac 上行）。
> 26 个 chunk × 26 员工 → 变成 26 chunk × 1 次 + 后续 0 次。

操作（在 Cloudflare Dashboard）：
1. 选 zone → **Rules → Page Rules**（免费版有 3 条额度，够用）
2. 添加规则：
   - URL 模式：`skillhub.<你的域名>.com/_next/static/*`
   - Settings：
     - **Cache Level**: `Cache Everything`
     - **Edge Cache TTL**: `1 month`
     - **Browser Cache TTL**: `Respect Existing Headers`（默认）
3. 添加第二条（针对 `_next/image/`，如果用了 next/image）：
   - URL 模式：`skillhub.<你的域名>.com/_next/image*`
   - Cache Level: `Cache Everything`
   - Edge Cache TTL: `1 day`

**关键点**：Next.js 的 chunk 文件名带 hash（`turbopack-0p44nws.js`），改代码后 hash 变 → 自动失效，不会发旧版本。

### 1.2 强制 cloudflared 用 HTTP/2，禁掉 QUIC（国内丢包严重）

```bash
# 1. 创建配置文件 ~/.cloudflared/config.yml
cat > ~/.cloudflared/config.yml <<EOF
tunnel: <your-tunnel-id>
credentials-file: /Users/$(whoami)/.cloudflared/<your-tunnel-id>.json

# 强制 HTTP/2 而非 QUIC（国内 ISP 经常 QoS UDP）
protocol: http2

# 4 条边缘连接（默认值，已是最优）
ha-connections: 4

loglevel: warn
log-directory: /Users/$(whoami)/Library/Logs/cloudflared
metrics: localhost:0   # metrics 只绑本地

ingress:
  - hostname: skillhub.<你的域名>.com
    service: http://localhost:3000
    originRequest:
      connectTimeout: 30s
      tlsTimeout: 10s
      tcpKeepAlive: 30s
      keepAliveConnections: 100   # 默认 100，重要：让 cloudflared 复用到 Next.js 的连接
      keepAliveTimeout: 90s
      noHappyEyeballs: true       # 跳过 IPv6 慢路径
      disableChunkedEncoding: false  # SSE / 流式响应不要缓冲
  - service: http_status:404
EOF

# 2. 装成 LaunchDaemon（开机自启 + 进程守护）
sudo cloudflared service install
# 装完会用 ~/.cloudflared/config.yml 自动启动
```

验证：
```bash
ps aux | grep cloudflared
cloudflared tunnel info <tunnel-name>
# 应该看到：
#   CONNECTOR ID                          CREATED              ARCHITECTURE  VERSION  ORIGIN IP        EDGE
#   xxxxx-xxxx-xxxx                       2026-05-09 ...       darwin/arm64  ...      <your IP>        SJC, NRT, HKG, LAX
# 4 条 CONNECTOR 全部健康
```

### 1.3 防止 MacBook 睡眠 / cloudflared 被 App Nap 暂停

这个不做，员工随时遇到"突然卡死 30 秒"。

```bash
# 永久关闭睡眠（合盖也不睡）
sudo pmset -a disablesleep 1
sudo pmset -a sleep 0
sudo pmset -a hibernatemode 0
sudo pmset -a powernap 0

# 验证
pmset -g | grep -E "sleep|disable"
# disablesleep    1
# sleep           0  (sleep prevented by ...)
```

如果不想完全关睡眠（笔记本）：
```bash
# 仅插电时不睡（充电状态运行服务，电池断开不影响）
sudo pmset -c sleep 0 disksleep 0 disablesleep 1
sudo pmset -b sleep 30  # 电池模式 30 分钟睡，按需
```

### 1.4 cloudflared 进程绕过 App Nap

macOS 默认会让低活跃度的进程进 App Nap。即使睡眠关了，cloudflared 也可能被降频。

```bash
# 给 cloudflared 二进制打"不准 App Nap"标
defaults write /Library/LaunchDaemons/com.cloudflare.cloudflared LSUIElement -bool false
defaults write com.cloudflare.cloudflared NSAppSleepDisabled -bool true

# 或者直接用 caffeinate 包装（如果不走 service install）
caffeinate -i -s -u cloudflared tunnel run skill-hub
```

---

## 2. 应做（次优先级）

### 2.1 Spotlight 别索引 data/ 目录

`mds_stores`（Spotlight 索引器）会扫描 `data/output/` 下数千生成文件，触发 IO 风暴影响 worker。

```bash
cd <repo-dir>
sudo mdutil -i off ./data
touch ./data/.metadata_never_index
```

### 2.2 Mac 防火墙允许 cloudflared

System Preferences → Network → Firewall → Allow incoming connections for `cloudflared`。否则有时第一次连接被拒，体感 5-10s 才放过。

### 2.3 关掉 Time Machine 备份 data/ 输出文件

`data/output/` 都是任务产物，不需要备份。

```bash
sudo tmutil addexclusion <repo-dir>/data/output
sudo tmutil addexclusion <repo-dir>/data/uploads
```

---

## 3. 验证链路质量

### 3.1 客户端浏览器侧

让一个员工 Windows 上跑（Edge 或 Chrome）：

```
F12 → Network → Disable cache → 刷新页面
```

对一个 chunk 看 Timing 标签页：
- **Queueing**：< 200ms 正常
- **Connection Start**：< 200ms 正常（HTTP/2 多路复用应该 0）
- **Request sent**：< 50ms
- **Waiting (TTFB)**：**这一段最关键**。如果 > 1000ms，origin 慢（Mac 上 Next.js 慢）。如果 < 200ms，原始请求快，但**很多 chunk 累加慢**——意味着 1.1 缓存规则没生效
- **Content Download**：取决于带宽

刷一次后再刷第二次：
- 第二次所有 `_next/static/*` 应该是 `(disk cache)` 或 `(memory cache)` 状态，0ms
- 如果第二次还在下载 → **浏览器缓存没在用，检查 cookie / cache-control header**

### 3.2 Mac 服务端侧

```bash
# cloudflared 实际在跑哪种 protocol
ps aux | grep cloudflared
sudo lsof -p $(pgrep cloudflared) -iTCP -iUDP

# Next.js 容器到 cloudflared 的 keep-alive 连接
docker exec skill-hub-nextjs-1 sh -c 'netstat -tn 2>/dev/null | grep ESTABLISHED | wc -l'
# > 0 说明 cloudflared 复用连接

# CF 边缘到 Mac 的 RTT
curl -w "@-" -o /dev/null -s https://skillhub.<你的域名>.com/api/auth/me <<'EOF'
namelookup:    %{time_namelookup}s
connect:       %{time_connect}s
appconnect:    %{time_appconnect}s
starttransfer: %{time_starttransfer}s
total:         %{time_total}s
http_version:  %{http_version}
size_download: %{size_download} bytes
EOF
```

预期值：
- `namelookup` < 100ms（Cloudflare DNS 很快）
- `appconnect` < 300ms（TLS 握手）
- `starttransfer` < 600ms（TTFB）
- `total` < 1.0s 整页
- `http_version` = `2`（HTTP/2，**不能是 1.1**）

### 3.3 缓存命中率

在浏览器 DevTools Network 面板，对 chunk 看 Response Headers：
- `cf-cache-status: HIT` ✅ 边缘命中（理想）
- `cf-cache-status: MISS` ⚠️ 第一次访问，next 要加缓存规则
- `cf-cache-status: BYPASS` ❌ 缓存规则没配对，重检查 Page Rule
- `cf-cache-status: DYNAMIC` ❌ Cloudflare 当成动态请求了，需要 Page Rule 强制

---

## 4. 紧急情况

### 4.1 全公司打不开
1. SSH 上 Mac：`ps aux | grep cloudflared` — 是否在跑
2. 看 cf-tunnel dashboard 的 connection 状态：4 条都掉了 = ISP 出了问题或 cf 拒了 token
3. `docker compose ps` — Next.js 容器活着吗
4. `sudo launchctl unload /Library/LaunchDaemons/com.cloudflare.cloudflared.plist; sleep 2; sudo launchctl load /Library/LaunchDaemons/com.cloudflare.cloudflared.plist`

### 4.2 偶发卡死 5-30 秒
- 通常是 Mac 进了 App Nap 或屏幕休眠后回来
- 检查 `pmset -g` 是否真的 `disablesleep 1`
- 看 `sudo log show --last 1m | grep -i "powerd\|nap\|sleep"` 有没有 Mac 试图睡眠的日志

---

## 5. 后续可考虑（暂不做）

- **客户自有 Cloudflare Workers**：把 _next/static 整个搬到 Workers + R2，不再走 tunnel
- **CDN 多源**：cloudflared + 备用 ngrok 做 fallback
- **WebSocket 替代 SWR polling**：减少请求数，等 v3 改造
