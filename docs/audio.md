# Friday Companion · 跨平台离线识别与 Windows 应用音频实验

这个入口不申请入会、不操作会议客户端，也不会在官方字幕失败时自行启动。它把授权的声音转成与字幕适配器相同的发言事件，复用本地问答和带出处的纪要。独立身份、发言与会控要另行授权和验证；会后导入也不依赖此入口。

## 技术边界与离线模型准备

Windows、macOS、Linux 共用 `audioMeeting`、识别进程和会议逻辑。采集器按来源输出 20 ms、16 kHz、单声道 PCM16 LE 帧。Windows 已有 WASAPI 进程回环；macOS 计划评估 ScreenCaptureKit，Linux 计划评估 PipeWire。后两者尚未实现；无法验证目标范围时不回退到整机采集。

识别使用 [sherpa-onnx-node](https://www.npmjs.com/package/sherpa-onnx-node) 2.0.4 的 CPU 后端。上游为三个系统提供 x64 和 arm64 包，不代表所有系统版本均已实测。每路独立一个进程、一个推理线程；双路会加载两份权重。首选 [160 ms 中英双语带标点 INT8 Zipformer](https://github.com/k2-fsa/sherpa-onnx/releases/tag/asr-models)。160 ms 是模型分块参数，不是端到端延迟。权重不进仓库，部署或再分发前另查模型条款。

在仓库根目录运行以下一次性安装（Node 24.2+、npm、GitHub CLI 和 tar）。下载约 134 MB，不涉及会议内容。运行时不下载、不需 API Key。

```sh
npm ci --include=optional --ignore-scripts
gh release download asr-models -R k2-fsa/sherpa-onnx -p sherpa-onnx-x-asr-160ms-streaming-zipformer-transducer-zh-en-punct-int8-2026-06-05.tar.bz2 -O .local/friday-model.bz2
node -e "const b=require('fs').readFileSync('.local/friday-model.bz2');require('assert').strictEqual(require('crypto').hash('sha256',b),'8a6fca056e1a342546edd78be4d50274e2c01898e7b8ae8fc336f6410319c399')"
```

仅校验成功后执行 `tar -xf .local/friday-model.bz2 -C .local`。可用 `FRIDAY_ASR_DIR` 指向已解压的可信模型目录。跨平台自测：将 `FRIDAY_TEST_PCM` 指向包含「今天我们讨论项目计划」的合成普通话裸 PCM 文件（上述格式，不带 WAV 头），运行 `node --test test/local-asr.test.ts`。测试不打开麦克风，会播放两遍数据到识别器而不输出到扬声器。

## 不打开设备的基准测试

Windows 已安装普通话离线语音时，用下面的命令生成合成测试句「大家好，今天我们讨论项目计划，会议安排在星期二」。只生成文件，不播放，不覆盖已有样本。其他操作系统可准备同格式、相同内容的合成样本。

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/sample-zh.ps1
node scripts/bench-asr.ts
```

基准从 `.local/test-zh.pcm` 按 20 ms 送帧，依次测单路、双路。每路输入同一句两次，中间静音两秒，分别检查正常断句和停止时尾句。`ok` 要求每路恰好两条结果，首句和尾句均包含「项目计划」「会议安排」「星期二」（`firstKeywordsOk`、`tailKeywordsOk`），不输出正文，不测字错率。

本地识别默认在已有语音后等待 0.8 秒尾部静音。仅显式设置 `FRIDAY_ENDPOINT=fast` 时缩短为 0.64 秒，其他值沿用默认。较短的停顿也可能切断一句话，建议先用相同样本比较两种设置；基准的 `endpoint` 标明当前模式。PowerShell 可在子进程中临时开启，不影响后续命令：

```powershell
cmd /c 'set "FRIDAY_ENDPOINT=fast" && node scripts/bench-asr.ts'
```

`startupMs` 从发起并发启动计到全部识别进程就绪；`firstFinalFromPlaybackMs` 包括说话时间；`estimatedFirstFinalAfterSpeechMs` 从最后一个达到电平门限的帧估算，包含模型分块与处理时间，不等于静音阈值或人工标注的尾音延迟。`tailFinalFromStopMs` 是停止送帧到收到尾句的时间，`drainMs` 还包含退出时间。未测试三小时识别稳定性。

`node scripts/rehearse-local.ts` 将上述合成样本直接送入两路离线识别器，检查关键词、来源、`/pulse`、引用追问、Markdown 草稿和停止后的尾句。只输出结果统计，不访问音频设备。两路样本相同，不能证明真实应用音频隔离。

## Windows：先用非敏感测试音验证隔离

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

## 可选：用两个临时播放器验证隔离

构建采集器并安装上述模型和 Windows 普通话桌面语音后，确认方便外放或戴好耳机，调低音量。以下命令会实际播放两句合成语音，仅对两个临时播放器执行进程回环，不需要会议或麦克风：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/check-isolation.ps1 -AllowTestPlayback
```

两次独播都要求播放端至少 300 ms 超过门限，另一端 `leakMs` 为零，且目标转写包含「项目」、未命中对照关键词。输出 `passed:true` 只代表这两个进程和此次设备配置通过，不保证实际会议软件的进程树与之相同。失败请先核对音频设备、音量、语音包和模型，不要切换到整机录音。

## 优先使用离线转写

```powershell
node src/windows-audio.ts --pid $target.Id --started $started --consent --local
```

模型就绪后才开始采集。停顿断句后输出 `upsert`，时间为识别窗口起点估计，可能包含前导静音。输入 `/digest` 看本地摘录，`/source 〔a1 v1〕` 查第一条，`/stop` 提交尾句并输出纪要。终端含敏感文字，请勿共享。暂停后销毁进程，恢复时重新加载。缺少原生包或权重、两秒音频积压、识别进程异常时中断，不自动切换云服务。若未产生文字，退出码非零。

## 可选：两人云转写联调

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
