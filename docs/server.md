# 在服务器上跑坚果助手（纯 Node，不要 Docker / 不要 HTTPS 也可以）

服务器就是一个 Node 进程：`n0ts server`。没有构建步骤；核心服务只要 **Node ≥ 20.11** 就能跑。
QQ / 飞书 / 企业微信 / Telegram 这些 IM 通道依赖 Koishi，需要生产依赖（CI 的后端包已经带好，或手动 `npm ci --omit=dev`）。

---

## 1. 最简：直接 `node` 启动（HTTP + IP）

```bash
cd /path/to/N0tsBot

# 第一次：设置密码并初始化（数据默认在启动目录，即当前服务端目录）
node bin/n0ts.js server \
  --password '至少16位的长密码' \
  --public-url http://1.2.3.4:17890 \
  --host 0.0.0.0 --port 17890
# 看到「服务器已启动」后 Ctrl+C（或先直接跑着）

# 之后：不需要再带密码
node bin/n0ts.js server --host 0.0.0.0 --port 17890
```

然后在每台电脑的坚果助手里选「连接服务器」，填：

```
地址：http://1.2.3.4:17890
密码：你第一次设置的那个
```

> 服务端所有数据都在**启动目录**（上面的 `cd /path/to/N0tsBot`）：`harness.json`、`data/`、`logs/`。
> 换服务器时停止进程，复制整个目录到新机器，在相同路径启动即可；也可以用 `--home` 指向数据目录。

**不需要 HTTPS、不需要域名、不需要反向代理。** 客户端是主动出站连服务器的，
家里/公司/4G 网络都能用，服务器不需要反向访问设备。

建议把数据目录放到固定位置，升级/迁移不丢状态：

```bash
N0TS_HOME=/var/lib/n0ts node bin/n0ts.js server --host 0.0.0.0 --port 17890
```

---

## 2. PM2 常驻（推荐给你）

首次初始化同上（带 `--password` 跑一次）。之后：

```bash
# 方式一：一行命令
pm2 start bin/n0ts.js --name n0ts -- server \
  --host 0.0.0.0 --port 17890 --public-url http://1.2.3.4:17890

# 方式二：用仓库里的配置（改一下 cwd / public-url / N0TS_HOME）
pm2 start deploy/ecosystem.config.cjs

pm2 save
pm2 startup          # 按提示复制那一行到 shell 执行
pm2 logs n0ts
pm2 restart n0ts
```

> `deploy/ecosystem.config.cjs` 里不需要写密码。密码只在首次初始化时用一次，
> 服务器只保存 scrypt 派生值，之后重启不再需要。

`--public-url` 是这个集群对外的地址，会写进设备名册，客户端用它回连。
如果用域名/端口转发，写 `http://your.domain:17890` 即可。

---

## 3. 不要 HTTPS 可以吗？

**可以。** 功能上完全没问题，配对、同步、任务中继都走普通 HTTP。

代价要说清楚：HTTP 下，网络路径上的中间人**能读到**：

- 人格、记忆、配置的同步内容；
- 任务命令与输出；
- `/link/stream` 的 bearer 令牌（拿到就能冒充那台设备接入通道）。

它**不能**直接拿到密码（密码从不明文传输），也**不能**伪造同步请求
（每次 `/peer/*` 都有 HMAC 签名 + nonce 防重放）。但「可读」对个人助理来说
已经足够敏感——记忆里可能有地址、账号、工作内容。

所以按场景选：

| 场景 | 建议 |
|---|---|
| 家里/公司局域网 | 直接 HTTP + IP，没问题 |
| 公网但只用 Tailscale/WireGuard | 直接 HTTP + 组网 IP，流量已经在加密隧道里 |
| 公网裸奔（任何人可访问） | 至少换端口 + 强密码；更稳的是套一层 Caddy/Nginx TLS |

**最省事的折中**：装 Tailscale（免费），服务器和客户端都加入同一个 tailnet，
客户端填 `http://100.x.x.x:17890`。不用证书、不改代码，公网也不怕被读。

以后想加 HTTPS 再加也行，客户端只改一下地址：

- Caddy：`deploy/Caddyfile`（自动证书）
- Nginx：`deploy/nginx.conf`（注意 `proxy_buffering off` 和长连接超时）

> **套反代后要配可信代理**：默认只会用 socket 地址限流（防伪造）。放在 Caddy/Nginx 后面时，
> 所有客户端看起来都是 `127.0.0.1`，登录/加入限流就变成了共用一个桶。此时设置：
>
> ```bash
> N0TS_TRUSTED_PROXIES=127.0.0.1,::1   # 或 harness.json 的 network.trustedProxies
> ```
>
> 只有来源在这个列表里的请求才会读 `X-Forwarded-For`，取最右侧的非代理地址作为真实客户端 IP。
> 列表要只填你自己的反代，不要填 `0.0.0.0/0`（否则任何人都能伪造 IP 绕过限流）。

---

## 4. systemd（可选）

如果不想用 PM2：

```bash
sudo cp deploy/n0ts.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now n0ts
journalctl -u n0ts -f
```

首次设置密码：

```bash
sudo -u n0ts N0TS_HOME=/var/lib/n0ts \
  node /opt/n0ts/bin/n0ts.js server \
  --password '你的密码' --public-url http://1.2.3.4:17890 \
  --host 0.0.0.0 --port 17890
```

---

## 5. Docker（可选，暂时可以忽略）

```bash
cd deploy
printf 'N0TS_SERVER_PASSWORD=%s\nN0TS_PUBLIC_URL=%s\n' '你的密码' 'http://1.2.3.4:17890' > .env
docker compose up -d --build
```

---

## 6. 验证

```bash
# 服务器本机
curl http://127.0.0.1:17890/api/health
node bin/n0ts.js devices --home /var/lib/n0ts

# 客户端
n0ts join --server http://1.2.3.4:17890 --password '你的密码' --device 工作笔记本
n0ts doctor
n0ts task "echo hello" --wait
```

网页控制台：`http://1.2.3.4:17890/`，用 `$N0TS_HOME/harness.json` 里的 `uiToken` 登录。

---

## 7. 运维

| 操作 | 命令 |
|---|---|
| 日志（PM2） | `pm2 logs n0ts` |
| 日志（systemd） | `journalctl -u n0ts -f` |
| 备份 | 复制整个 `N0TS_HOME`（含共享密钥，等同集群钥匙） |
| 升级 | 覆盖代码 → `pm2 restart n0ts` / `systemctl restart n0ts` |
| 改密码 | `n0ts server --password '新密码' --reset-password`（跑一次即可） |
| 移除设备 | 网页「设备」里移除，通道令牌立即吊销 |
| 迁移 | 停服 → 拷 `N0TS_HOME` → 新机同端口启动 |

`--reset-password` 只影响之后新加入的设备；已经加入的设备用各自令牌，仍可连接。
要彻底收回权限，先移除设备再重置密码。

### 7.1 升级与自动更新

桌面安装版会通过 GitHub Releases 检查更新（启动后 8 秒检查一次，之后每 6 小时检查）；有 Release 时可在设置页下载并重启安装。便携版会打开下载页，手动替换目录。

服务端升级：

```bash
# Windows
powershell -ExecutionPolicy Bypass -File deploy/update.ps1 -Restart

# Linux
bash deploy/update.sh --restart
```

脚本执行 `git pull --ff-only`、`npm ci --omit=dev`，有 PM2 或 systemd 时重启。默认不自动执行，避免在用户对话中途重启；需要定时更新可以用计划任务/cron 调用脚本。

---

### 7.2 用 CI 打好的后端包部署（Linux）

`Package` / `Build releases` 工作流会额外产出：

```
NutBot-server-0.0.1-linux-x64.tar.gz
```

这个包已经包含生产依赖，服务器不需要再执行 `npm install`。推荐按版本解压，再用软链切换：

```bash
sudo mkdir -p /opt/n0ts/releases /var/lib/n0ts
sudo tar -xzf NutBot-server-0.0.1-linux-x64.tar.gz -C /opt/n0ts/releases
sudo ln -sfn /opt/n0ts/releases/NutBot-server-0.0.1-linux-x64 /opt/n0ts/current
```

首次初始化（数据目录固定到 `/var/lib/n0ts`，不要放代码目录）：

```bash
sudo -u n0ts N0TS_HOME=/var/lib/n0ts \
  node /opt/n0ts/current/bin/n0ts.js server \
  --password '至少16位的长密码' \
  --public-url http://1.2.3.4:17890 \
  --host 0.0.0.0 --port 17890
```

之后把 `deploy/n0ts.service` 里的路径改成：

```ini
WorkingDirectory=/opt/n0ts/current
ExecStart=/usr/bin/node /opt/n0ts/current/bin/n0ts.js server --host 0.0.0.0 --port 17890
```

升级时解压新版本到 `/opt/n0ts/releases/`，把 `current` 软链指过去，再 `systemctl restart n0ts`。回滚就是把软链切回旧版本再重启。

Windows 服务器可以继续用仓库 clone + `deploy/update.ps1`，或者在 Windows 上执行 `npm ci --omit=dev && npm run dist:server:deps` 自己打带依赖的包。

## 8. 安全清单（HTTP 版）

- [ ] 密码 ≥ 16 位，别用域名/生日/复用密码；
- [ ] 端口别用 80/443 之外的常见默认（17890 已经够偏）；
- [ ] 公网裸奔时至少限制来源 IP（云防火墙安全组）；
- [ ] 定期 `n0ts devices` 看有没有陌生设备；
- [ ] 不要把 `harness.json` 提交到 Git 或发到聊天里；
- [ ] 有条件就上 Tailscale 或 TLS，成本很低。

### 内置限流（单进程）

服务端已经内置内存限流，公网部署仍需反代层再兜一层：

| 接口 | 限制 |
|---|---|
| `POST /api/login` | 30 次/分钟/IP；连续 10 次错误 token 锁 5 分钟 |
| `POST /join/challenge` | 30 次/分钟/IP，超限锁 10 分钟 |
| `POST /join/complete` | 连续 8 次失败锁 10 分钟 |
| `POST /api/phone/pair` | 10 次/分钟/IP，超限锁 10 分钟 |

超限返回 `429` + `{ error: { code: "rate_limited" } }`。多节点部署时这些内存计数不共享，需要在反代/网关做全局限流。

### Nginx 限流示例

```nginx
# http 段
limit_req_zone $binary_remote_addr zone=n0ts_auth:10m rate=10r/m;
limit_req_zone $binary_remote_addr zone=n0ts_join:10m rate=30r/m;

server {
    # ... TLS 配置同 deploy/nginx.conf ...

    location ~ ^/(api/login|api/phone/pair)$ {
        limit_req zone=n0ts_auth burst=5 nodelay;
        proxy_pass http://n0ts_backend;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }

    location ^~ /join/ {
        limit_req zone=n0ts_join burst=10 nodelay;
        proxy_pass http://n0ts_backend;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }
}
```

> 单机模式默认只允许本机访问 UI；服务器模式才开放远程网页入口。
> 手机配对/长轮询接口带独立令牌，不依赖 UI 登录。


---

## 9. 常见问题

**服务器重启后客户端要重新加入吗？**
不用。客户端自动重连，令牌和 Harness 密钥都在本地。

**为什么第一次要带密码，后面不用？**
密码只用于生成 scrypt 派生值；首次运行后已存进 `harness.json`，重启不再需要。

**忘了密码怎么办？**
`n0ts server --password '新密码' --reset-password` 跑一次；新设备用新密码，
老设备仍用原令牌。忘记密码不影响已加入设备继续工作。

**客户端提示密码不正确？**
确认大小写；确认服务器是用这个密码初始化的。密码不会因为重启而改变。

**任务输出卡住不动？**
用了 Nginx 的话检查 `proxy_buffering off`；直接 HTTP/IP 不会有这个问题。

**能不能只跑服务器、不装桌面应用？**
可以。服务器就是 `n0ts server`；客户端机器上装桌面应用或用 `n0ts serve`。
