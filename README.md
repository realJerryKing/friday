# Friday

Friday 是为人与人协作而设计的 AI Agent，从会议开始。每个人都可以拥有自己的 Agent，为它取名、设定稳定的人格，并决定它能记住什么。它既能独立参会，也能作为团队成员接受其他 Agent 的委托。

**本地优先 · 服务器可选 · 支持联邦协作的架构设计**。个人使用不要求注册 Friday 账号；需要无人值守时可自行部署服务。不同实例只交换双方授权的内容。详见[架构决策](docs/collaboration.md)。

**当前状态：伴随参会原型，优先本人参会、Friday 只读跟会。** 使用现有会议平台，不自建音视频服务。飞书可通过 CLI 查询授权事件；腾讯会议和 Zoom 可处理外部接收端交付的字幕，尚未连接真实推送。[指定应用音频实验](docs/audio.md)支持本地电平、离线转写和独立授权的 Deepgram 云转写，尚待真实会议联调。目标桌面系统为 Windows、macOS 和 Linux；目前只有 Windows 有应用音频采集器。以下演示不需要会议账号，不能证明真实会议接入成功。未接入桌面控制，云模型默认关闭。

## 先试一场模拟会议（Node.js 24+）

在仓库根目录运行，无需安装依赖、联网或配置密钥。先试飞书：

```sh
node src/live.ts follow --demo --trial
node src/live.ts follow --demo
```

第一条用模拟时钟自动完成彩排。第二条看到 `ready-for-questions` 后，可以输入「项目哪天评审？」、`/source 〔f1 v1〕`、`/digest` 和 `/stop`，每行一条。应看到周二的更正、旧版本提示、三条摘录和最终纪要。合成数据替代平台响应，不调用飞书插件；每条输出都有 `demo: true`。详情见[彩排与验收诊断](docs/companion.md#彩排与验收诊断)。

腾讯会议和 Zoom：

```sh
node src/live.ts companion tencent --demo --watch "项目"
node src/live.ts companion zoom --demo --watch "项目"
node src/live.ts companion zoom --demo --trial
```

前两条分别回放[腾讯会议](examples/tencent.ndjson)和 [Zoom](examples/zoom.ndjson) 格式的同一段虚构讨论。观察 `answer`：项目评审从「周一」修订为「周二」，引用版本变成 2。最后的 `end` 只保留最新版本，列出三条发言、一条问题和一条待办候选。`--watch /brief` 可改为跟踪最近五条发言。这里的回答是本地关键词匹配的原文摘录，不是模型推理。

第三条只显示状态和计数。`demo: true`、`passed: true` 仅表示合成数据的问答、摘要、纪要和停止流程通过校验。接收真实数据前请先阅读[外部字幕契约](docs/companion.md#外部字幕契约)。

想自己追问，用 `node src/live.ts companion zoom --demo --interactive`（也可把 `zoom` 换成 `tencent`）。看到 `ready-for-questions` 后逐行输入：

```text
项目哪天评审？
然后呢？
测试报告
/follow 1
/cues
/brief
/digest
/track
/source 〔z1 v1〕
/thread 〔z1 v1〕
/report
/stop
```

第一问应引用改到周二的第 2 版；「测试报告」可查到提问和回应。`/brief` 看最近五条，`/digest` 从开始跟会到现在分段挑选最多六条原话。试着用 `/source 〔z1 v1〕` 查旧引用（腾讯样例改用 `/source 〔a v1〕`）：应提示 `revision-mismatch`，展示最新原文和相邻发言，而不是已经失效的周一。`/stop` 输出最终纪要并退出。

「然后呢？」「后来呢」或 `/follow` 接着上次问答的引用看后续发言。多个引用时先选序号，例如 `/follow 1`。连续追问从上一段最后一条原话接着看。会话只为此保留片段引用，重新查询时核对版本，暂停和结束时清除追问位置。它不猜测任意代词指的是谁。

`/cues` 用本地中文规则找出建议、依据、决定表述、承诺表述和风险，附上原话引用及主持人复核提示。每类至多五条，可能漏判或误判，不能据此认定全体同意。`/report` 也会在有提示时列出复核问题。

`/track` 在本地按最新可见版本提取疑问、分歧线索和待办候选。每项带原文出处，可用 `/source` 核对。中文规则只能提示主持人追问，不判断问题是否已经解决，也不会替参会人承诺或创建任务。音频模式可输入 `/track on` 随每次断句刷新，`/track off` 停止刷新。最终报告的 `tracking` 保留最后一版候选，结合 `digest.warnings` 核对记录缺口。

想知道提问后大家说了什么，用 `/thread 片段ID` 或粘贴带版本的引用。返回引用原话及其后最多五条发言，遇到记录暂停或其他议题的发言就停；相邻不代表回应。旧版本会明确提示更正。`/report` 在终端 JSON 的 `markdown` 字段返回当下的纪要草稿，不自动写文件或发送给参会者。结束前可再次运行，核对最新版本。

这些命令也适用于飞书普通 `follow`。回答依据是当时已收到的字幕，后来的修订不会改写终端历史，需重新询问。真实字幕与本地指令必须走[独立通道](docs/companion.md#会中临时提问)。[全程摘录和引用回查](docs/companion.md#全程摘录和引用回查)均在本机完成，不请求模型。

可用 `node scripts/stress-meeting.ts` 在内存中加速回放三小时虚拟时间线，逐条检查修订、重复事件、暂停空档、查询和最终纪要。它不接入音频、网络或大模型，也不是连续运行三小时的稳定性测试。

## 飞书只读跟会（首选，Node.js 24+）

本人进入经同意的测试会议，再从仓库根目录运行：

```powershell
node src/live.ts follow --check
node src/live.ts follow --meeting-number "<9 位会议号>" --trial
```

第一条可独立运行：只查询用户当前的活跃会议列表，成功时仅报告数量，不显示标题、号码或参会者，不调用事件接口。`eventsChecked: false` 表示没有验证字幕权限。若返回 `-4`，先在飞书插件连接本人账号；数量为 0 时检查该账号是否已参会。第二条才读取指定会议的事件，须先取得授权。

1. 在飞书插件连接实际参会账号。按[官方用户身份接入指南](https://open.feishu.cn/document/uAjLw4CM/ukTMukTMukTM/reference/vc-v1/bot/user-guide/agent-meeting-user-guide)发布应用并授权「获取会议信息」`vc:meeting.meetingevent:read`。飞书 7.68+、lark-cli 1.0.70+。无需机器人入离会权限，但仍需主持人在多人会议中开启「AI 总结」和「安全 → 允许智能体加入会议」。无法开启时不要假定跟会可以替代这两项授权。
2. Friday 用同一用户身份从活跃会议里唯一匹配会议号，再轮询本场事件。不新增参会者，不请求入会、离会或发言，不自动切换身份。授权缺失先连接账号；`121009` / `120002` 检查本场开关；`121010` / `120003` 检查本人是否仍在会中。
3. 看到 `events-readable` 后说两句无敏感信息的测试语句。`--trial` 只输出状态、计数和诊断，60 秒后本地提问，90 秒停止。`passed` 要求有本轮字幕、问答和摘要引用最新片段、纪要覆盖全部最新片段且已停止读取，不能证明语义准确。`detached` 只表示停止本地跟会，不代表你已离会。失败时查[诊断码](docs/companion.md#彩排与验收诊断)；普通跟会即使正常停止，若全程没有新字幕也会非零退出。
4. 去掉 `--trial` 可随时输入问题或 `/brief`，直接查本地已收到的字幕，不等待下一轮轮询，也不额外请求平台。终端会显示发言原文，勿共享终端或记录日志。`/stop` 或 Ctrl+C 停止读取。两种跟会方式均仅接纳启动后开始的发言，拒绝 `--save` 和 `--cloud`。停止不关闭平台转写。正式使用前须另行告知参与者处理目的、范围和停止方式。

已有可信接收端时，可以在同一进程内订阅[腾讯会议逐字稿和结束通知](docs/companion.md#直接订阅腾讯会议回调)或 [Zoom RTMS 字幕](docs/companion.md#直接订阅-rtmsmanager)，不必转存文件或拼接管道。Friday 不负责开启推送或验证公网回调。其他平台与上线前核查见[跟会接入与合规边界](docs/companion.md)。

## 接入转写程序（Node.js 24+）

在仓库根目录运行。以下示例使用 PowerShell 7，默认不联网、不落库：

```powershell
$OutputEncoding = [Text.UTF8Encoding]::new($false)
Get-Content -Encoding utf8 examples/feed.ndjson | node src/live.ts listen demo
Get-Content -Encoding utf8 examples/feed.ndjson | node src/live.ts listen demo --watch "项目"
Get-Content -Encoding utf8 examples/feed.ndjson | node src/live.ts listen demo --save
node src/live.ts search demo 项目
node src/live.ts forget demo
```

将示例管道左侧换成获准使用的转写程序即可。每行一个 UTF-8 `speech` JSON（最多 64 KiB），格式见[示例](examples/feed.ndjson)。只接受发言，不接受切题、停止等控制消息。当前流只有一个自由讨论议题。每次 `upsert` 都包含原文，按 `row.segment` 替换旧版本；不要将标准输出写进公共日志。会议 ID 使用 1–64 个英文字母、数字、下划线或连字符。

- `--watch` 可指定一个非敏感问题（最多 500 字符，命令行可能被系统记录）。每当字幕新增或更正时重新检索并输出本地答案，重复投递不重复回答。只看最新一条答案；`--watch /brief` 则跟踪最近五条发言。不能与 `--cloud` 合用。示例中第一句无依据，第二句命中「项目」，第一句被更正后应有两条依据。
- EOF 视为结束，输出 `end`、最近五条发言摘录和带引用的结构化纪要。`source: transcript-stream` 表示仅处理外部字幕，**不代表 Friday 已独立入会**。上游意外关闭但数据完整时无法与正常结束区分。输入错误或 Ctrl+C 不提交快照；已输出或发往云端的数据无法撤回。长会需注意内存中的事件 ID 和片段会持续增长。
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

入会失败时区分以下情况，不自动重试。应用权限、会中安全开关和 AI 总结是不同的条件，AI 视图不能替代 AI 总结。

| 错误码 | 处理方法 |
| --- | --- |
| `99991672` | 检查应用权限、发布和数据范围。 |
| `121016` | 请主持人检查本场 AI 总结和安全设置。 |
| `121026` | 平台提示本场不支持 AI 总结，换用支持的多人会议。 |
| `121027` | 平台提示本场 AI 总结处于关闭状态。仅允许智能体入会还不够；请主持人先实际开启 AI 总结。若受额度限制，可换用有可用额度的组织者发起测试。 |

1. `checking` 仅代表拿到会议 ID。请独立核对参会列表。`events-readable` 表示会议事件可读；首条 `upsert` 才证明已得到字幕。默认每轮结束后等 5 秒再查，网络和平台另有延迟。字幕更新后约每 30 秒显示一次最近摘录。
2. 在同一个终端输入「刚才提到的发布条件是什么？」或 `/brief`。下一轮拉取后本地检索并附原文依据，不会往会中发消息。只有 `join` 加 `--cloud` 才允许在提问或请求简报时把问题和相关片段发给模型。结果仅基于可见字幕，不处理共享文档、音视频和聊天。
3. 输入 `/leave` 或按 Ctrl+C。终端输入关闭也会请求停止。正常离会返回 `left`，`end` 包含发言、问题及待办候选和引用；候选不代表共识。异常或缺失字幕时不可视为完整纪要。若 `leave-unconfirmed`、入会响应异常或进程被强杀，主持人需立即核实参会列表，必要时手动移除机器人。
4. 仅在允许明文保存时给 `join` 加 `--save`；按返回的 `vc-长会议ID` 更新 SQLite 快照。用 `node src/live.ts ask <id> "问题"` 查本地快照，`node src/live.ts minutes <id>` 取纪要，`node src/live.ts forget <id>` 删除。快照不代表实时状态，查当前进展请使用入会终端。

无交互终端的受控测试可在 `join` 命令末尾加 `--trial`。这仍会真的申请入会；启动 60 秒后，有字幕时在本地询问最近讨论，若字幕新增或更正则重新回答。90 秒时请求停止并离会，等待入会也会计时。此模式禁用 `--cloud` 和 `--save`，只输出状态、错误提示和计数，不打印姓名、会议 ID、发言、问答正文或纪要。

`passed` 要求事件可读、收到字幕、最后一次回答与最终摘要均按发言时间引用最近五条（不足五条则全部）最新版本、纪要覆盖全部最新片段且离会成功。核对片段 ID、版本和时间，不只核对数量。参会列表显示名和文字准确性仍需人工核实。非测试模式的摘要与回答均附 `evidence`（来源片段 ID、版本、相对毫秒），用于定位原文，不代表模型的每句话已经核实。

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
- ASR 优先本地推理，不要求本地大语言模型。外部语音服务和云模型分别授权；缺少本地依赖时不会自动上传音频。
- 会议内容是资料，不是电脑操作授权。只有配对的主持端能发出控制指令，始终保留手动接管。
- 不提交真实会议链接、转写、录音、截图、成员资料或密钥。引入上游代码时须保留许可证、版权和必要的变更声明。项目自身的发布许可待定。
