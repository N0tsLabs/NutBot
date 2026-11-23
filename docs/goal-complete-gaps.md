# 目标：补齐已知不足并自测（2026-11-24）

> 目标：把当前已知的功能与工程质量缺口全部处理掉，并用自动化测试和真实进程冒烟验证。
> 验收口径：`npm run typecheck` 0 错误；`npm test` 全绿；`npm run test:coverage` 过门槛；
> `npm run live:local` / `npm run live:lan` 通过；Android assets 与 `src/` 一致。

## 已完成

- [x] **共享密钥轮换**：`keyEpoch` / `retiredKeys`、`/peer/rekey`、在线推包、服务器 `/link` 下发、
      离线设备凭旧钥恢复；CLI `n0ts rotate`、`n0ts devices rm <id> --rotate`、设置页按钮；`test/rekey.test.js`
- [x] **附近设备请求加入**：`/peer/join-request` + 设备页允许/拒绝；密钥 ECDH 密封下发；`test/join-request.test.js`
- [x] **客户端聊天 outbox**：大脑离线时排队，恢复后自动补发（含附件）；`test/outbox.test.js`
- [x] **Android 自定义 CA**：移除“信任所有证书”，改为导入 PEM；设置页导入/删除；未在本机编译（缺 Android SDK）
- [x] **任务产物预览**：任务详情展示图片缩略图、其它文件下载、文本/diff 原样预览
- [x] **模型流式兼容**：供应商忽略 `stream:true` 时回退解析整段 JSON；`test/chat-stream.test.js`
- [x] **Windows 中文语音**：`listen.ps1` 强制 UTF-8 stdout，修复中文唤醒词乱码
- [x] **覆盖率门槛**：`npm run test:coverage`（行 80% / 分支 65% / 函数 70%），CI 使用同一命令
- [x] **CI 冒烟**：`live:local`（10 项）与 `live:lan`（9 项）进 CI
- [x] **文档守卫**：乱码与失效相对链接检查（`test/docs.test.js`）；恢复被写坏的 roadmap/phase5 文档
- [x] **回归矩阵**：17 组 / 304 用例 / 0 失败（`docs/regression.md`）

## 仍需后续处理

- [ ] `api.js`（约 2k 行）与 `web/app.js`（约 230KB）继续拆分；这是纯结构改造，需单独一轮回归
- [ ] UI 冒烟进 `test/`（当前依赖 CDP 脚本，尚未纳入 CI）
- [ ] 静态数据加密（可选 vault，依赖磁盘加密现状见 `docs/security.md`）
- [ ] 设备级 X25519 密钥轮换（共享密钥已可轮换）
- [ ] Android 真机编译/安装验证（当前环境没有 Android SDK）
- [ ] 记忆检索升级（SQLite FTS5 / 本地向量，可选）

## 验证记录

```text
npm run typecheck         通过
npm test                  304 / 304 通过
npm run test:coverage     通过（all files: lines 87.23% / branches 74.10% / functions 83.02%）
npm run live:local        10 / 10 通过
npm run live:lan          9 / 9 通过
sync-android-assets --check  通过（84 个文件）
npm run regression        17 组 / 304 用例 / 0 失败
```
