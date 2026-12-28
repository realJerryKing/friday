# 运行架构与接口

> 当前实现以 [DSH 分层决策](dsh.md) 为准。下文的独立运行与 Pi 方案仅作历史备选，插件不嵌套第二个 Agent。

[返回总览](../README.md) · 以下是拟议接口，不是已实现的 SDK。

## 两条执行路径

按[架构决策](collaboration.md)，下图的 Server 指可无界面运行的 Agent Core，默认运行在本机，不要求另建服务器。图中区分会议事件与桌面指令，独立急停守护进程不在业务路径内。

```mermaid
flowchart LR
  M[会议平台] --> B[独立参会适配器]
  B -->|平台转写或授权音频经本地 ASR| E[会议事件]
  E --> D[(SQLite)]
  E --> S[后台摘要与 Pi 工具任务]
  S --> C[主持台预览]
  H[主持人麦克风] --> A[本地流式 ASR 或显式选择云服务]
  A --> R[桌面指令路由]
  C --> R
  R -->|明确口令| X[权限与状态校验]
  R -->|模糊请求| L[单次模型调用或 Pi]
  L -->|候选动作| X
  X --> T[展示页 / PPT / 音乐 / OBS]
  T -->|实际状态与切题时间| E
```

**Server** 承担入会、事件归一、存储、摘要和复杂任务。**Desktop** 常驻主持人电脑，负责语音输入、快捷键、控制台、展示和工具执行。两者可同机，也可将会议浏览器放在隔离的 Linux 环境中。桌面端主动发起经认证的加密连接；简单口令无需经过远端 Server。音频只按已授权的用途和范围传输。

建议 TypeScript + Node.js、pnpm workspace、Fastify、WebSocket、React + Vite、SQLite。先做进程内类型化事件总线，不引入分布式队列。浏览器实例与阻塞式桌面调用独立运行，不能阻塞指令分发。

## 入会能力逐项声明

| 适配器 | 方案 | 必须验证 |
| --- | --- | --- |
| 飞书 | 以应用身份执行 `vc +meeting-join --as bot`；用返回的长会议 ID 轮询 `+meeting-events`，优先复用平台游标，没有游标则重读，按事件与句子 ID 去重 | 入会命令、字幕字段已由官方文档确认；应用发布/安装、scope、数据范围及会议准入仍需真实会议验证 |
| Zoom | 对开源浏览器参会组件二次开发，隔离 Chromium、Playwright、虚拟显示和音频 | 首先确认平台规则和组织许可，再验证可见身份、中文转写与断线恢复。不能把媒体流当作独立入会 |
| Meet / Teams | 复用浏览器运行环境，各自实现入会和状态识别 | 分别验证身份、权限、媒体和版本兼容性 |
| 腾讯会议 | 待调研允许的官方接入方式 | 未验证前不承诺独立入会 |

飞书会议事件 API 是分页读取/轮询，官方限制 100 次/分钟；CLI 暂无 transcript 专用的推送 event key。实时转写要求目标会议开启 AI 总结及「允许智能体加入会议」。MVP 轮询间隔 5 秒，发生事件时最多约 5 秒新鲜度，不承诺低延迟直播。入会状态：`idle → joining → admitted → active → leaving → ended`。被拒绝、被移除或凭据失效时停止，不绕过审批。单独报告入会与转写状态。当前 [官方事件 API](https://open.feishu.cn/document/uAjLw4CM/ukTMukTMukTM/reference/vc-v1/bot/events.md) 列出 `transcript_received_items`：`sentence_id`, `speaker.user_name`, `text`, `start_time_ms`, `end_time_ms`。当前 SDK 尚未校验这些字段的版本兼容和最终/草稿语义。

必须在目标飞书租户安装可用的企业自建应用，应用身份开通 `vc:meeting.bot.join:write` 并配置会议数据范围；会议需主持人开启 AI 总结与允许智能体加入。入会为对外可见写操作，CLI 默认不自动重试。用户主动提供目标会议号并明确要求加入才执行。

```ts
type Capability = 'transcript' | 'audioIn' | 'chatRead' | 'chatWrite' | 'speak' | 'share';
interface MeetingAdapter {
  join(invite: string, signal: AbortSignal): Promise<{ session: string; caps: Capability[] }>;
  events(cursor?: string): AsyncIterable<MeetingEvent>;
  leave(): Promise<void>;
}
type MeetingEvent = {
  session: string; eventId: string; atMs: number; receivedMs: number;
  kind: 'transcript' | 'chat' | 'topic' | 'connection' | 'gap';
  segmentId?: string; revision?: number; final?: boolean;
  speakerId?: string; text?: string; topicId?: string;
};
```

按会话和事件 ID 去重，按片段版本修订。草稿只用于预取，最终文本进入纪要。根据发言时间与实际切题时间关联议题，而非根据转写抵达时的页面；跨题或时间不可靠时标为待核。断线后从游标补齐，不支持补齐时明确标记缺口。

## 智能决策与桌面执行

优先评估 [Pi](https://github.com/earendil-works/pi) 的 `@earendil-works/pi-ai` 和 `@earendil-works/pi-agent-core`（调研基线 1.11.0，MIT）。只嵌入模型和 Agent 库，不加载编程工具、终端 UI 或通用 Shell。模型供应商按流式能力、中文术语、延迟、成本和数据政策选定。

| 请求 | 执行路径 |
| --- | --- |
| 下一页、降低音量、休息三分钟 | 已确认 ASR 文本 → 本地规则 → 执行器，零 LLM 请求 |
| 回到讨论企业选人的那一页 | 先查页标题和别名；不唯一时给模型最小候选集，只返回合法目标 ID，歧义未消除则询问 |
| 比较上次讨论和今天的分歧 | Pi 在授权范围内检索、核对原文、给出引用，默认只在主持台显示 |

工具只接受有类型的动作，如 `presentation.goto(8)`、`music.fadeOut(3000)`、`timer.start(180)`。桌面执行优先用网页接口、PowerPoint COM、播放器 IPC 或 OBS WebSocket；其次用 UI Automation 和限定窗口的按键。视觉 Computer Use 仅在授权后处理陌生界面，截图限目标窗口，发送前确认范围。不可确认目标时不向当前焦点盲发按键。

执行信封包含 `session, deviceId, commandId, epoch, expectedState, expiresAt, action, args`。只接受当前配对会话与授权窗口；参数、音量和页码有界。手动接管增加 epoch，旧指令全部失效。先读状态再提交，返回实际页码；超时先核对状态，不盲重试相对翻页。区分 PPT 的下一动画与下一张幻灯片。

## 授权与数据

- 会议转写、共享内容和聊天不具备控制权。唤醒词也不是身份认证；建议首版按键开启主持人口令，避免扬声器回放误触发。
- 全程语音模式会把唤醒前音频也送到 ASR 服务，需单独同意并持续显示状态。全会记录与主持人口令分别可停。暂停时停止对应采集和发送，取消待处理任务，恢复时不补抓暂停区间；不声称已关闭平台自身录制。
- 默认不保存原始音频。逐字稿和纪要按会议隔离，配置保存期限和删除入口。跨会检索只使用明确授权的资料，日志不写正文、令牌或会议口令。
- 未来独立发言：完整短句流式送 TTS → 机器人自己的音频输出；平台必须支持。被打断时取消生成并清空播放缓冲，避免自听。主持端播放音乐不等于机器人独立发言。
