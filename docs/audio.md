# Friday Companion · Windows 应用音频实验

这个入口不申请入会、不操作会议客户端，也不会在官方字幕失败时自行启动。它把授权的声音转成与字幕适配器相同的发言事件，复用本地问答和带出处的纪要。独立身份、发言与会控要另行授权和验证；会后导入也不依赖此入口。

## 先用非敏感测试音验证隔离

Windows build 20348+、.NET Framework 4.x、Node 24.2+。在仓库根目录的交互式 PowerShell 中检查并运行构建脚本。只构建不会打开录音设备。

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File native/build.ps1
Get-Process | Where-Object MainWindowHandle | Select-Object Id,ProcessName
$target = Get-Process -Id (Read-Host '输入已确认的目标进程 PID')
$started = $target.StartTime.ToFileTimeUtc().ToString()
node src/windows-audio.ts --pid $target.Id --started $started --consent --levels
```

最后一行**会采集**所选进程及子进程输出，仅本地测电平，不转写、不保存声音、不联网。`--consent` 是操作者确认已取得许可，不代替通知参会者。选错目标请停止后重新选。进程范围不是单场会议：同一应用的消息音、其他标签页也可能被采到，独立运行的媒体进程反而可能不在树内。先关闭无关内容。

1. 用独立播放器作为目标播放测试音，检查 `streaming` 后 `activity` 是否变为 `true`；停播约 300 ms 后应回落。活动只表示能量超过门限，不是人声识别。
2. 保持目标静音，只让无关进程播放测试音，不应看到目标活动。若失败不要开启云转写。`streaming` 只表示收到帧，静音帧不能证明捕获到了会议声音。
3. 输入 `/pause` 回车。停止采集并等待已提交的尾句返回，看到 `paused` 后输入 `/resume`，再播放测试音。恢复重启采集并重新检查进程启动时间。`/stop`、Ctrl+C 或输入结束停止；关闭目标进程应报告 `interrupted`，不切换到整机回环。
4. 可选：确认 Windows 默认录音端点和独立授权后，在命令末尾加 `--mic`。只接受标记为 Microphone 或 Headset 的默认输入，不能排除自报为麦克风的虚拟设备。**即使会议中静音，本机麦克风仍可能采到声音**。使用耳机避免回声；不需要本人声音就不要加此参数。重新开始前再次检查设备。

停止后每个已选音源各输出一条 `audio-summary`。`receivedMs` 是实际收到的帧时长（含补静音，不含暂停），`aboveThresholdMs` 仅计超过电平门限的帧，不计 300 ms 的延迟回落。`--levels` 下任一路没有帧（`no-frames`）或一直低于门限（`below-threshold`）都会返回非零退出码。`signal-detected` 只说明曾收到超门限音频，不能证明是人声或应用隔离成功。全程静音的反向隔离测试预期返回 `below-threshold`。

## 再做两人云转写联调

确认所在地区、组织规则、与会者同意和供应商数据政策允许将音频发送至 Deepgram。通过本机安全方式设置进程环境变量 `DEEPGRAM_API_KEY`，不要在仓库、聊天、命令行参数或截图中放密钥。切换为：

```powershell
node src/windows-audio.ts --pid $target.Id --started $started --consent --deepgram
```

每路单独建立 [Deepgram 流式连接](https://developers.deepgram.com/reference/speech-to-text/listen-streaming)，Nova-3 普通话。**持续上传包括静音在内的音频，双路可能产生双份费用**。本地不写录音和转写文件，云端留存以服务条款为准；终端会显示转写和纪要，不要共享该窗口。默认不上传给生成式模型。

请远端说「项目计划周一评审」，稍后说「更正，项目改到周二评审」。确认两条 `upsert` 都出现。输入「项目」和 `/digest` 检查本地摘录，输入 `/source 〔a1 v1〕` 回查实际引用，`/stop` 看 `end`。语音中的更正是新发言，不会覆盖历史；本地检索不等于自动裁决最终决定。无转写或中断均不能通过验收。

## 边界与排障

- 两路使用统一 20 ms 时间格、单声道 16 kHz PCM16。按 ASR 音频起点排序，不按网络返回顺序排序。时间是相对估计，不保证声卡级同步。标签是音源，不是参会者。尚无声纹、远端分人或回声消除。
- 设备失效、异常 EOF、帧时钟跳变、长时间无帧或 ASR 断开时停止。不要自动换设备或重连到其他会议。先独立跑 `--levels`，再检查密钥、网络和服务可用性。暂停间隔在纪要 `gaps` 中标注。
- 常规自动化测试使用合成 PCM 和假 WebSocket。构建后可在 PowerShell 运行 `$env:FRIDAY_NATIVE_TEST='1'; node --test test/windows-native.test.ts`，仅对新建静默子进程执行原生冒烟测试，检查过期 PID 拒绝、静音帧和目标退出。这些测试不验证硬件隔离、实际云服务可用性、费用或真实识别质量。进程回环原理见 [Microsoft 示例](https://learn.microsoft.com/zh-cn/samples/microsoft/windows-classic-samples/applicationloopbackaudio-sample/)。
