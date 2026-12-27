# Friday｜周日现场清单（Windows）

## 会前：只做离线演练

- [ ] 在 Friday 根目录打开独立的 PowerShell 终端（Node.js 24.2+），运行 `node scripts/checkup.ts`。若需定位失败阶段，再分步运行：

  ```powershell
  node scripts/preflight.ts
  node scripts/rehearse-local.ts
  ```

- [ ] 预检的 `windowsLocalReady` 和 `offlineRehearsalReady` 都应为 `true`，否则按 `hints` 排查。合成样本演练返回 `ok: true`、`channels: 2`、`rows: 4` 再继续。演练不验证真实音源；失败不切云端。

- [ ] 可追加 `node scripts/rehearse-local.ts --restart`。看到 `ok: true`、`epochs: 2` 表示双路识别器经过暂停、释放、重启，且恢复后的即时摘录没有混入上一段证据。这不是设备重连测试。

## 开始：先授权，再选目标

- [ ] 告知参会者采集范围、用途和本地转写方式，取得明确授权。**未获授权不采集，测电平也不例外。** `--consent` 不能代替同意。
- [ ] 在任务管理器核对会议应用的 PID。采集覆盖该进程及其子进程，不限于一个窗口或标签页。关闭无关音源，不选混用的浏览器或聊天客户端；无法隔离就不启动。

  ```powershell
  $target = $null
  $target = Get-Process -Id (Read-Host '会议应用 PID') -ErrorAction Stop
  $target | Format-List Id, ProcessName, MainWindowTitle, StartTime
  ```

- [ ] 核对上面的应用、窗口和启动时间无误后，单独执行：

  ```powershell
  node src/windows-audio.ts --pid $($target.Id) --started $($target.StartTime.ToFileTimeUtc()) --consent --local
  ```

- [ ] 默认不采本机麦克风。仅在另获授权后才在末尾加 `--mic`；会议软件静音不会关闭这一路。核对启动提示中的 PID、离线模式和麦克风状态，看到 `streaming` 后用首条 `upsert` 核对内容。

## 会中与收尾

- [ ] `/help` 查看命令。用 `/health` 核对两路电平和转写条数；`suspectedDuplicates` 持续增加时，先暂停，检查耳机、外放和麦克风距离。相同发言也可能只是复述。
- [ ] 如获准保留明文纪要，可用 `/save` **替代**下面的 `/stop`，30 秒内输入 `/save confirm`，其他命令取消确认。等 `saved: true`，按 `saved` 事件中的路径查看草稿，人工核对后再分享。不会保存音频或完整逐字稿，短会的摘录仍可能包含全部发言。不要使用共享或自动同步的目录。

- [ ] 输入 `/coach on` 开启主动提醒，`/coach off` 关闭。问题之后三条发言未匹配关键词时可能提醒，**不代表无人回答**。用 `/pulse` 看重点、`/review` 对照后续发言。
- [ ] 私密讨论前输入 `/pause`，等 `paused` 再开口。确认仍是同一目标且授权有效才 `/resume`，等 `streaming`；暂停期间不补录。
- [ ] 结束前用 `/report` 查看纪要草稿，再 `/stop` 或按 Ctrl+C，确认 `end` 中 `outcome` 为 `stopped`。本地模式不自动保存，但终端有正文；不共享终端、不重定向日志，未经许可不复制或外发。
- [ ] **异常先停。** 有发言却无转写、混入其他声音、目标重启或授权撤回，立即 `/stop`；若已 `interrupted`，确认进程退出。重新核对目标、启动时间及音源，重新获得授权后才能另开新会话。新会话不会自动续接旧记录。
