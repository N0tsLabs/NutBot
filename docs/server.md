# 在服务器上部署坚果助手

一句话：服务器上跑一个 `n0ts server --password ...`，其它电脑装客户端，填「地址 + 密码」即可加入同一个 Harness。

---

## 1. 它是怎么工作的

```
      ┌──────────── 你的服务器（公网/常开）────────────┐
      │  n0ts server                                  │
      │    · 保存 Harness 状态（人格/记忆/配置/名册）    │
      │    · 设备通道（SSE），给设备下发任务             │
      │    · 任务中继：A 要 B 干活，服务器转发            │
      └───────▲──────────────────────────▲────────────┘
              │ 出站长连接（填地址+密码）  │
      ┌───────┴────────┐        ┌────────┴─────────┐
      │ 家里的台式机     │        │ 公司笔记本        │
      │ 本地执行任务     │        │ 本地执行任务      │
      └────────────────┘        └──────────────────┘
```

- **设备主动连服务器**，所以家里/公司/4G 网络都能接入，不需要公网 IP。
- 任务仍然在设备本地执行；服务器只负责排队、转发、汇总。
- 状态（人格/记忆/配置）通过 op log 双向同步：客户端推 + 拉，服务器只响应，不需要反向访问设备。
- 密码只用于「加入握手」，不会明文保存或传输；之后每个请求都有签名/令牌。

---

## 2. 准备

| 项目 | 要求 |
|---|---|
| 服务器 | Linux（systemd 或 Docker）、1 核 512MB 足够 |
| Node | ≥ 20.11（Docker 镜像里已带） |
| 端口 | 17890（可改）；公网需放行或走反代 |
| 证书 | 公网强烈建议 HTTPS（Caddy 自动签发） |
| 密码 | **至少 16 位**，它等价于整个集群的入场券 |

> 没有公网 IP？用 Tailscale/WireGuard 组网，客户端填内网地址即可，不必暴露公网。

---

## 3. 方式 A：直接跑（systemd）

```bash
# 1) 放代码（运行时零依赖，不需要 npm install）
sudo useradd --system --home /var/lib/n0ts --shell /usr/sbin/nologin n0ts
sudo mkdir -p /opt/n0ts /var/lib/n0ts
sudo cp -r ./* /opt/n0ts/
sudo chown -R n0ts:n0ts /opt/n0ts /var/lib/n0ts

# 2) 首次设置密码（会初始化 Harness）
sudo -u n0ts N0TS_HOME=/var/lib/n0ts \
  node /opt/n0ts/bin/n0ts.js server \
  --password '至少16位的长密码' \
  --public-url 'https://bot.example.com' \
  --port 17890
# 看到「服务器已启动」后 Ctrl+C

# 3) 安装服务
sudo cp /opt/n0ts/deploy/n0ts.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now n0ts
journalctl -u n0ts -f
```

首次启动会：

- 在 `/var/lib/n0ts/harness.json` 生成 Harness 身份与共享密钥；
- 用 scrypt 保存密码派生的校验值（**不存明文**）；
- 监听 `0.0.0.0:17890`，等待客户端加入。

`--public-url` 会写进设备名册，客户端用它回连；没填时用服务器的局域网 IP。

---

## 4. 方式 B：Docker Compose

```bash
cd deploy
cat > .env <<'EOF'
N0TS_SERVER_PASSWORD=至少16位的长密码
N0TS_PUBLIC_URL=https://bot.example.com
EOF

docker compose up -d --build
docker compose logs -f
```

数据在 `n0ts-data` 卷里（容器内 `/data`）。升级：`docker compose up -d --build`。

改密码：

```bash
N0TS_RESET_PASSWORD=1 N0TS_SERVER_PASSWORD='新密码' docker compose up -d
```

---

## 5. 反向代理（公网必备）

**Caddy**（推荐，自动 HTTPS）：

```
bot.example.com {
    reverse_proxy 127.0.0.1:17890 {
        flush_interval -1
    }
}
```

**Nginx**：见 `deploy/nginx.conf`。关键三行：

```nginx
proxy_buffering off;        # SSE 实时输出
proxy_read_timeout 3600s;   # /link/stream 是长连接
client_max_body_size 64m;   # 附件
```

配好反代后，让服务器只监听本机：

```bash
n0ts server --host 127.0.0.1 --port 17890 --public-url https://bot.example.com --password ...
```

---

## 6. 客户端加入

**桌面应用**：打开 → 选「连接服务器」→ 填地址和密码 → 完成。
之后人格、配置、记忆、技能、定时任务都会从服务器拉下来。

**命令行**：

```bash
n0ts join --server https://bot.example.com --password '你的密码' --device 工作笔记本
n0ts serve --port 17890        # 无界面常驻（或用桌面应用）
```

**为什么要填地址**：服务器地址就是集群入口，客户端不关心自己有没有公网 IP。

---

## 7. 验证

在服务器上：

```bash
n0ts devices --home /var/lib/n0ts
# 状态  名称      平台    地址
# ◆     服务器    linux   https://bot.example.com
# ●     笔记本     win32   http://192.168.1.8:17890
```

在客户端上：

```bash
n0ts doctor                       # 身份 / 记忆链 / 服务器连通
n0ts task "echo hello" --wait     # 本机执行
n0ts task "echo hi" --device <另一台设备id> --wait   # 经服务器中继
```

服务器页面：`http://服务器:17890/`（用 `harness.json` 里的 `uiToken` 登录）。

---

## 8. 日常运维

| 操作 | 命令 |
|---|---|
| 看日志 | `journalctl -u n0ts -f` / `docker compose logs -f` |
| 备份 | 复制整个 `N0TS_HOME`（默认 `~/.n0ts`，systemd 下 `/var/lib/n0ts`） |
| 升级 | 覆盖代码 → `systemctl restart n0ts` |
| 改密码 | `n0ts server --password '新密码' --reset-password`（旧设备需重新加入） |
| 移除设备 | 网页「设备」里移除，或 `DELETE /api/devices/:id`；通道令牌会被吊销 |
| 查记忆链 | `n0ts doctor`（哈希链不匹配会报） |
| 迁移服务器 | 停服 → 拷 `N0TS_HOME` 到新机 → 用同样端口/域名启动 |

**备份里包含共享密钥**，等同于集群钥匙，请按密码同等对待。

---

## 9. 安全清单

- [ ] 密码 ≥ 16 位，不用生日/域名/重复密码；
- [ ] 公网必须 HTTPS（Caddy/Nginx），否则中间人可以冒充服务器；
- [ ] 服务器进程用独立低权限用户；
- [ ] 只开放 17890（或 443），不要暴露其它端口；
- [ ] 定期 `n0ts devices` 检查陌生设备；
- [ ] 移除设备后如果怀疑令牌泄漏，用 `--reset-password` 换密码并重连所有设备；
- [ ] 不要把 `harness.json` 提交到 Git、贴到聊天里。

---

## 10. 常见问题

**客户端提示「密码不正确」**
密码区分大小写；确认服务器是用这个密码初始化的。忘了密码可以 `--reset-password` 重设（已加入的设备需要重新加入）。

**能加入但显示离线**
客户端进程需要保持运行（桌面应用常驻托盘 / `n0ts serve`）。检查服务器日志有没有 `/link/stream` 连接。

**任务输出不动**
反代没关缓冲。确认 `proxy_buffering off` / Caddy `flush_interval -1`，并把读超时调到 1 小时。

**服务器重启后客户端要重新加入吗**
不需要。客户端会自动重连；令牌与 Harness 密钥都在本地。

**两台电脑在同一个局域网，还要经过服务器吗**
服务器模式统一走服务器；局域网直连模式（配对码）仍然可用，适合不想要中心服务器的场景。
