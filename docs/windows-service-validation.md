# Windows IPv6 常驻服务验证

2026-10-11 在独立目录和随机端口验证，未使用真实渠道配置发送测试消息。

- 本地和 Windows：118 项测试、typecheck、生产构建通过；本地 lint 通过。
- IPv6：`::1` GET `/healthz` 返回 `200 {"status":"ok"}`，同端口 IPv4 连接失败；健康检查
  不调用渠道。端口占用、不可用绑定地址明确报错，旧的省略 HOST 配置和显式 IPv4 仍可使用。
- 常驻任务：当前用户登录触发、重复启动忽略、无限运行时间、失败间隔一分钟重启，最多 5 次。
- 同一部署入口重新构建后，旧 Node PID 退出且只存在一个新监听进程；新的代码确实运行。
  停止任务后端口释放，子进程退出码 42 原样传回。
- 只操作本项目任务和绝对入口对应的进程；同名异属任务拒绝覆盖。启动删除过期日志、保留近期日志。

复现：`powershell.exe -NoProfile -ExecutionPolicy Bypass -File tests/windows-service.test.ps1`。
脚本创建独立任务、fake 配置和 `outputs/windows-service-test-*` 目录，结束删除测试任务。
生产部署与后续 pull 更新命令见 [README](../README.md#windows-常驻部署与更新)。
