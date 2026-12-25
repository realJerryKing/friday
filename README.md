# Friday

Friday 是为人与人协作而设计的 AI Agent，从会议开始。每个人都可以拥有自己的 Agent，为它取名、设定稳定的人格，并决定它能记住什么。它既能独立参会，也能作为团队成员接受其他 Agent 的委托。

**本地优先 · 服务器可选 · 支持联邦协作的架构设计**。个人使用不要求注册 Friday 账号；需要无人值守时可自行部署服务。不同实例只交换双方授权的内容。详见[架构决策](docs/collaboration.md)。

**当前状态：独立参会原型，已通过模拟会议测试，待真实会议验证。** 可用飞书插件的应用身份请求入会、读取字幕、在本地终端问答和整理纪要。未接入音频或桌面控制。云模型默认关闭。

## 接入转写程序（Node.js 24+）

在仓库根目录运行。以下示例使用 PowerShell 7，默认不联网、不落库：

```powershell
$OutputEncoding = [Text.UTF8Encoding]::new($false)
Get-Content -Encoding utf8 examples/feed.ndjson | node src/live.ts listen demo
Get-Content -Encoding utf8 examples/feed.ndjson | node src/live.ts listen demo --save
node src/live.ts search demo 项目
node src/live.ts forget demo
```

将示例管道左侧换成获准使用的转写程序即可。每行一个 UTF-8 `speech` JSON（最多 64 KiB），格式见[示例](examples/feed.ndjson)。只接受发言，不接受切题、停止等控制消息。当前流只有一个自由讨论议题。每次 `upsert` 都包含原文，按 `row.segment` 替换旧版本；不要将标准输出写进公共日志。会议 ID 使用 1–64 个英文字母、数字、下划线或连字符。

- EOF 视为结束，输出 `end` 和最近五条发言摘录。上游意外关闭但数据完整时无法与正常结束区分。输入错误或 Ctrl+C 不提交快照；已输出或发往云端的数据无法撤回。长会需注意内存中的事件 ID 和片段会持续增长。
- `--save` 在结束时以相同 ID 整份覆盖 `.friday/meetings.db` 中的共享记录。数据库未加密；`forget` 为逻辑删除，不清理系统备份。不同场次请用不同 ID。
- 仅在获准外发时使用 `--cloud`。先运行 `npm ci --ignore-scripts` 并在环境中配置 `OPENAI_API_KEY`。结束时通过 Pi 向 OpenAI `gpt-4.1-mini` 提交至多五条发言的片段 ID、版本和正文，结果仅供审核，不执行工具。预算 2048（输入按 UTF-8 字节保守估算，输出最多 256 tokens，非计费硬上限）。预算不足、依赖或密钥缺失、请求失败或超过 8 秒时返回本地摘录。完整测试也需要安装 Pi。

## 飞书独立参会（企业自建应用）

```powershell
node src/live.ts join --help
# 下一条会真的发起入会请求；将占位符替换为已授权的目标
node src/live.ts join --meeting-number "<9 位会议号或 https://vc.feishu.cn/j/…>" --leave-on-stop
```

使用专门的无密码测试会议，先取得与会者同意。仅 `join` 会入会，`--leave-on-stop` 必填，表示授权本次进程在停止或异常退出时尝试让机器人离会，不会结束全体会议。链接只取 `/j/` 后九位数字，不能使用短链或传密码。参会列表显示的是已配置应用的机器人名称，代码不能临时改名。

按[飞书智能体入会指南](https://open.feishu.cn/document/uAjLw4CM/ukTMukTMukTM/reference/vc-v1/bot/user-guide/agent-meeting-user-guide)发布并安装企业自建应用，启用机器人和 `vc:meeting.bot.join:write`，检查数据范围（会议归属者包含与应用可用范围一致）。飞书 7.68+，lark-cli 1.0.70+。主持人在多人会议中开启「AI 总结」，再到「安全」开启「允许智能体加入会议」，需要时放行。Windows 默认使用当前用户目录下 `.dsh/profiles/desktop/node_modules/@larksuite/cli/bin/lark-cli.exe`，其他安装只通过可信本地配置指定 `FRIDAY_LARK_CLI` 绝对路径。

入会失败时先区分三种情况：`99991672` 检查应用权限和发布范围；`121016` 请主持人检查本场 AI 总结和安全设置；`121026` 表示本场不支持 AI 总结，不能靠重试解决。请换到主持人能实际开启 AI 总结的多人会议，再授权测试。

1. `checking` 仅代表拿到会议 ID。请独立核对参会列表。`events-readable` 表示会议事件可读；首条 `upsert` 才证明已得到字幕。默认每轮结束后等 5 秒再查，网络和平台另有延迟。字幕更新后约每 30 秒显示一次最近摘录。
2. 在同一个终端输入「刚才提到的发布条件是什么？」或 `/brief`。下一轮拉取后本地检索并附原文依据，不会往会中发消息。只有 `join` 加 `--cloud` 才允许在提问或请求简报时把问题和相关片段发给模型。结果仅基于可见字幕，不处理共享文档、音视频和聊天。
3. 输入 `/leave` 或按 Ctrl+C。终端输入关闭也会请求停止。正常离会返回 `left`，`end` 包含发言、问题及待办候选和引用；候选不代表共识。异常或缺失字幕时不可视为完整纪要。若 `leave-unconfirmed`、入会响应异常或进程被强杀，主持人需立即核实参会列表，必要时手动移除机器人。
4. 仅在允许明文保存时给 `join` 加 `--save`；按返回的 `vc-长会议ID` 更新 SQLite 快照。用 `node src/live.ts ask <id> "问题"` 查本地快照，`node src/live.ts minutes <id>` 取纪要，`node src/live.ts forget <id>` 删除。快照不代表实时状态，查当前进展请使用入会终端。

无交互终端的受控测试可在 `join` 命令末尾加 `--trial`。这仍会真的申请入会；启动约 60 秒后排队询问最近讨论，90 秒时请求停止并离会。此模式禁用 `--cloud` 和 `--save`。等待入会也会计时。测试模式只输出状态、错误提示和计数，不打印姓名、会议 ID、发言、问答正文或纪要。`passed` 要求事件可读、收到字幕、回答有引用、最终摘要有最多五条对应的最新引用、纪要引用覆盖全部最新片段且离会成功；参会列表显示名和文字准确性仍需人工核实。非测试模式的摘要与回答均附 `evidence`（来源片段 ID、版本、相对毫秒），用于定位原文，不代表模型的每句话已经核实。

遇到已识别的网络超时、连接重置等短暂故障，只重试读取事件，分别等待 5 秒、10 秒，沿用已有游标。`read-restored` 仅表示恢复读取，不保证期间没有漏句。超过重试上限则标记 `interrupted` 并尝试离会。权限错误、入会和离会写操作均不会自动重试。

`--trial` 按本机发起申请的时间限制查询范围，再按句子开始时间过滤。入会前已开始的历史发言即使在测试期间才收到更正，也不能让测试通过。请先同步系统时间。普通 `join` 默认读取本场会议中应用可见的全部事件，含可能的历史发言，使用前应确保授权覆盖该范围。

非测试模式的标准输出包含原文。即使未开启 `--save`，也不要把终端输出重定向到公共日志。停止 Friday 不会关闭飞书自身的 AI 总结或录制。

## 本地试跑

在仓库根目录使用 Node.js 24+，离线回放无需安装依赖、配置密钥或联网；完整测试先安装依赖：

```sh
node src/cli.ts replay examples/seminar.json
node src/cli.ts replay examples/seminar.json --json
node src/cli.ts replay examples/seminar.json --private
node src/cli.ts replay examples/seminar.json --html > friday-demo.html
node --test test/*.test.ts
```

浏览器打开 `friday-demo.html` 即可按议题浏览。HTML 仅输出共享内容，不允许与 `--private` 或 `--json` 合用。暂停时拒绝新增片段，只允许更正已记录的暂停前片段。

示例中 S1 更正为「不只看学历」，迟到的 S2 仍属于第一题，暂停区间的 S4 被排除，第三题显示暂无记录。默认输出没有私人标记；`--private` 只供本人查看，不是身份认证。所有输入应为本地可信的合成数据，不能把模拟控制事件接到真实设备。

每份输入只含一场会。事件按到达顺序排列，`atMs` 为相对会议开始的发生时间；控制按时间顺序处理，切题从该毫秒生效，发言可迟到。事件 ID 唯一；修订使用新 ID、相同片段与发生时间、更大的正整数版本。暂停区间左闭右开，stop 终止本次回放，不是系统级急停。只输出最新发言摘录，不自动推断决策或共识。

## 一次使用

主持人选定会议、议程和允许控制的窗口。Friday 以明确的 AI 身份请求入会，获准后按约定记录。主持人说「Friday，回到第三题」，展示页立即切换；说「刚才大家在哪一点上没谈拢」，控制台先给出带时间戳的分歧摘要。主持人决定是否向全场展示。会后得到一份可以追溯到发言片段的纪要草稿。

这两个请求对延迟的要求不同。**翻页不等模型，摘要不等提问。** 高频动作由桌面端直接执行；模型利用讨论时间在后台维护摘要，只有需要多步查证的任务才进入 Agent 循环。

## 设计文档

| 想了解什么 | 从这里开始 |
| --- | --- |
| 为什么做 Friday？哪些是决策，哪些还需验证？ | [产品定义与路线图](docs/vision.md) |
| 人如何调用、接管和停止 Friday？ | [交互、安全与任务契约](docs/interaction.md) |
| 如何让不同人的 Agent 一起参会？ | [部署和协作边界](docs/collaboration.md) |
| 如何长期保存、更正、检索和忘记？ | [开放记忆设计](docs/memory.md) |
| 如何在长会中持续理解而不耗尽预算？ | [运行机制与评测](docs/runtime.md) |
| 怎样教会 Friday 新方法并与社区分享？ | [技能、插件与社区](docs/ecosystem.md) |
| 主持人和参会者看到什么？哪些功能先做？ | [产品与场景](docs/product.md) |
| 如何独立参会、控制电脑、接入 Pi？ | [运行架构与接口](docs/architecture.md) |
| 如何隐藏模型等待、测量延迟、处理失败？ | [性能与可靠性](docs/performance.md) |
| 如何验证飞书、Zoom 和端到端体验？ | [原型路线与验收](docs/validation.md) |

## 工程边界

- 除会议平台、被控宿主软件和获准调用的 API 外，采用自研或开源组件；不依赖商业会议机器人托管服务或特定开发助手。
- ASR、LLM、TTS 通过 API 使用，不部署本地推理模型。未授权外发时停用相关能力，不自动换供应商。
- 会议内容是资料，不是电脑操作授权。只有配对的主持端能发出控制指令，始终保留手动接管。
- 不提交真实会议链接、转写、录音、截图、成员资料或密钥。引入上游代码时须保留许可证、版权和必要的变更声明。项目自身的发布许可待定。
