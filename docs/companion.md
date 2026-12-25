# Friday 跟会接入与合规边界

评估范围：中国大陆、小型技术研讨会。以下用于选型和测试，不代替执业律师或主管部门的业务认定。

## 在已有平台跟会，不自建音视频平台

| 路线 | 授权和限制 | 已验证到哪一步 |
| --- | --- | --- |
| [飞书用户跟会](https://open.feishu.cn/document/uAjLw4CM/ukTMukTMukTM/reference/vc-v1/bot/user-guide/agent-meeting-user-guide) | 本人已在会议中，授权读取，主持人开启 AI 总结及智能体接入 | 有只读命令和模拟测试；发现会议、能读事件、有新字幕是三个独立检查点 |
| [腾讯会议逐字稿推送](https://cloud.tencent.com/document/product/1095/107522) | 创建者开启推送，会中另开逐字稿。OAuth 应用只能接收通过对应授权创建的会议；企业应用按授权范围配置 | [推送格式](https://cloud.tencent.com/document/product/1095/107523)的合成数据测试，未部署接收服务、未接真实账号 |
| [Zoom RTMS](https://developers.zoom.us/blueprints/meeting-transcript-quickstart/) | 无需机器人入会；需管理员允许共享实时内容、应用授权、接收端及开发者额度 | 已通过合成字幕回调测试，未连真实 RTMS 流 |
| 用户主动选择的本机音频 | 先核实平台条款、组织政策、主持人和参与者授权；仅指定应用，麦克风另选，禁止静默录制。组织禁止时不用此路线 | 待评估；已有外部字幕输入，尚无音频采集 |

## 彩排与验收诊断

`node src/live.ts follow --demo --trial` 在进程内模拟用户发现会议、两轮读取、最终停止，不启动外部 CLI，不读真实账号、会议或标准输入。第一轮包含一条早于授权起点的历史发言和两条新发言；第二轮重投旧事件、更正第一句并新增第三句。两次本地问答的引用数应依次是 2、3，最终 `captions: 3`、`detached: true`、`passed: true`。彩排与真实跟会复用同一套解析、问答及纪要代码，但时间加速，不能测网络、平台权限和真实转写延迟。

真实验收请在获准的专用测试会议里说两句合成例句，例如「项目周二评审」「我来整理测试报告」。先观察 `events-readable`，再确认 `first-caption`，最后看 `trial`。如果 `passed: false`，按 `failures` 排查，可能同时出现多个原因：

| 诊断码 | 检查什么 |
| --- | --- |
| `events-unavailable` | 没有成功读取首批事件。飞书检查前面的错误码、用户账号和本场开关；外部接收端检查是否投递了合法事件。 |
| `no-new-captions` | 事件可读但没有本轮字幕。检查转写是否开启、系统时钟和发言起点；跟会前的发言不计入。 |
| `answer-missing` | 尚未完成本地提问。飞书可能在第 60 秒前结束，或没有等到之后的一轮成功读取。 |
| `answer-mismatch` / `summary-mismatch` | 回答或最近摘录未准确引用最新五条以内的发言。 |
| `digest-mismatch` / `minutes-mismatch` | 全程摘录分段引用或最终纪要的覆盖校验失败，不应采用为完整记录。 |
| `stop-unconfirmed` / `unexpected-end` | 停止状态未确认，或没有按验收流程主动停止。例如会议提前结束、权限丢失或字幕管道意外关闭。 |
| `storage-unconfirmed` | 无法确认本次未保存数据，停止试验并核查运行参数。 |

通过只表示收到的字幕满足本地引用和停止校验。确认实际内容需在允许显示原文的私有终端另开普通模式，人工核对原话、修订与时间。不要提交终端原文、会议号、姓名或凭据。

## 外部字幕契约

`companion` 是本地消费者，不会登录平台、开启逐字稿、接收公网回调或发送聊天。上游负责验证来源、解密和有序投递，停止授权时须同时停止上游。不要把未验证的公网请求直接转入标准输入。每个进程仅处理一场会，Zoom 还限定一条流。

1. 由可信启动器指定 `FRIDAY_MEETING_ID`（平台回调中的会议 ID，不是入会链接）；Zoom 还要指定 `FRIDAY_STREAM_ID`。不要从第一条字幕自动选择房间。`--demo` 只从仓库的合成样本读取字幕，只有配合 `--interactive` 时才从标准输入读取本地问题。
2. 将接收端的标准输出通过管道交给 `node src/live.ts companion tencent --trial` 或 `node src/live.ts companion zoom --trial`。每行一个完整 UTF-8 JSON 事件，最多 64 KiB，日志另走标准错误。仅接受从本次命令启动时起开始的发言；校准系统时间后再试。
3. `events-readable` 表示成功解析首个合法事件；`first-caption` 才表示有本轮字幕。`--trial` 每批内容更改后自动问「刚刚讨论了什么？」，仅输出状态和计数，90 秒后停止读取。`passed` 要求至少一条字幕、回答与摘要准确引用最近五条（不足则全部）、纪要覆盖全部最新片段且已停止读取，不判断发言含义是否正确。
4. 普通模式输出原文。可用 `--watch "项目"` 连续检索一个非敏感问题，或 `--watch /brief` 跟踪最近摘录。问题最多 500 字符，会出现在命令行记录中。该模式不能与 `--trial` 同用。所有 `companion` 命令都拒绝 `--save` 和 `--cloud`。不要公开终端或重定向到共享日志。
5. Ctrl+C 停止本地读取，不影响参会身份或平台自身转写。实时管道 EOF 视为 `interrupted`，异常输入为 `invalid-input`，两者均非零退出，即使此前收到部分字幕也不会通过验收。只有内置演示可在 EOF 时报告 `demo-complete`。上游若断线、撤销授权或切换流，应结束本次处理，重新授权后再开新进程。

### 会中临时提问

`--interactive` 和 `--watch`、`--trial` 互斥。标准输入留给本人输入问题（最多 500 字符）、`/brief` 和 `/stop`。关闭控制终端也会停止跟会。字幕内容即使是 `/stop` 也只会被记录为原话。回答只用当时的本地片段，`throughMs` 是已收录的最晚发言起点相对时间，不代表其间没有缺口。

真实接收端需以子进程方式启动 Friday，单独提供第 4 条标准流（fd 3），不能直接把字幕管道接到交互模式的标准输入。以下 Node.js 片段仅示意连接方式，在仓库根目录运行，环境变量按上文配置，`authorizedLines` 为宿主已验证的、带换行的 UTF-8 字幕流：

```js
import { spawn } from 'node:child_process';
import { pipeline } from 'node:stream/promises';
const child = spawn(process.execPath, ['src/live.ts', 'companion', 'tencent', '--interactive'], {
  stdio: ['inherit', 'inherit', 'inherit', 'pipe'],
});
// 宿主还须处理启动失败、退出及提前断管，及时停止上游，不记录正文。
await pipeline(authorizedLines, child.stdio[3]);
```

进程内 `followTencent`、`followZoom` 和 `companion` 可传 `questions: ask => { controls.on('question', ask); return () => controls.off('question', ask); }`。`controls` 必须来自本机私有输入，不可接到会议聊天或字幕事件。宿主通过 `AbortController` 停止，不把 `/stop` 传给 `ask`。离线验证：`node --test test/interactive.test.ts test/zoom-receiver.test.ts test/tencent-receiver.test.ts`。

### 全程摘录和引用回查

适用于飞书普通 `follow` 和 `companion --interactive`。不向会议发送消息，不增加平台读取次数。

| 输入 | 返回 |
| --- | --- |
| `/brief` | 最近五条以内的原文，适合临时走神后追赶进度。 |
| `/digest` | 本次跟会已收录的发言总数、分类计数、最多六条分段摘录和读取风险。也可用 `--watch /digest` 跟踪外部字幕。 |
| `/source z1` | 在当前会话精确定位片段 ID，返回 `focus` 和它前后各至多一条相邻发言，不跨议题或已知暂停区间。 |
| `/source 〔z1 v1〕` | 同时核对版本。若版本不符，`reason: revision-mismatch`，仅展示最新版；查不到则 `no-evidence`，不会退回关键词搜索。 |

`end.summary` 仍是最近摘录，`end.digest` 是全程摘录，`end.minutes` 保留所有已收录片段的最新版本。全程摘录按发言时间排序、按条数分为至多六段，每段优先选条件或待办候选，其次是疑问、普通发言和简短应答，同级取较晚的一条。每条 `highlights` 都附 `evidence`，可据此核对纪要。片段的 `fromMs` 和 `throughMs` 是该段首尾发言的起点，不是音频持续时间。分类基于中文规则，可能误判，不能代替人工确认。

`digest.warnings` 保留读取重试（`read-retry`）、平台警告（`platform-warning`）、缺少原句（`missing-original`）或异常结束原因（`interrupted`、`not-in-meeting`、`invalid-input`）。即使重连成功也保留风险提示；没有警告也不保证覆盖整场会议。`--trial` 不输出这些原文，验收会额外核对每段引用是否位于对应时间段并使用最新版本。

### 腾讯会议的验证边界

普通参会者能看到逐字稿，不代表应用能收到推送。需要获准的创建者或管理员按[推送条件](https://cloud.tencent.com/document/product/1095/107522)完成配置，接收端按[回调服务要求](https://cloud.tencent.com/document/product/1095/51608)校验、验签、解密，再核对会议白名单并有序投递。Friday 不部署公网服务，不申请推送。标准输入模式仅接收 `meeting.asr-push`，不接受任何控制事件。

#### 直接订阅腾讯会议回调

在已有 Node.js 接收端内部，创建本轮专用的 `EventEmitter`。以下采用[逐字稿推送](https://cloud.tencent.com/document/product/1095/107523)和[会议结束](https://cloud.tencent.com/document/product/1095/51619)公开示例的完整明文信封，不是 HTTP 原始请求或单独的 `payload`。`approved.meeting_id` 来自本人事先选定的场次，保留字符串精度，不是九位会议号。

```ts
import { EventEmitter } from 'node:events';
import { followTencent } from './src/tencent-receiver.ts';

const bus = new EventEmitter();
const controller = new AbortController();
const done = followTencent(bus, {
  meetingId: approved.meeting_id, signal: controller.signal, trial: true,
  write: event => console.log(JSON.stringify(event)), // 仅限 trial 状态和计数
});
// 宿主只把通过验证、已授权且属于当前场次的事件传给本函数。
function onVerifiedEnvelope(message) {
  if (message.event === 'meeting.asr-push' || message.event === 'meeting.end') {
    bus.emit(message.event, message);
  }
}
// 接收端故障：bus.emit('close')。本人停止或撤回授权：controller.abort()。
```

宿主负责绑定 `onVerifiedEnvelope`、及时响应回调、监测故障、处理 `done` 的结果及异常，并在结束时解除绑定、关停本次上游订阅。`trial: true` 最长 90 秒，普通模式会显示原文，请换用私有输出。不要将会议信息、发言或本地问题写入共享日志。

- 仅消费本轮开始后的发言，按 `trace_id` 去重、按句子 `sid` 更正，不推断不同 trace 的乱序。只把会议 ID、trace、句子 ID、发言时间、昵称和原文等必要字段交给解析器，不复制创建者、账号或翻译字段。
- 只接受同场、本轮的 `meeting.end`（毫秒 `operate_time`，类型 0–3）作为上游正常结束。处理完此前排队的字幕再出纪要，重复结束通知及迟到的字幕不再采纳。全部属于其他场次的回调和旧结束通知忽略，混入目标场次的跨会批次拒绝。
- 本人停止会立即丢弃队列；断线 `close`、上游 `error`、排队超过 64 条或格式错误均不能通过验收。每条筛选后的字幕事件最多 64 KiB，宿主还须限制原始请求大小。没有新字幕时返回 `false`。本地停止不改变平台设置。
- 离线验证：`node --test test/tencent.test.ts test/tencent-receiver.test.ts`，尚未用真实腾讯会议验证。

### Zoom Meetings 的验证边界

`node --test test/zoom.test.ts` 离线验证[官方示例管理器](https://github.com/zoom/rtms-samples/blob/f12bc0bbb0d43e7e06de250348ff062e681fc1f9/library/javascript/rtmsManager/mediaSocketMessageHandler.js)的 `transcript` 回调。根据[字幕修订协议](https://developers.zoom.us/docs/rtms/meetings/transcript-updates/)，发言人和句子编号共同定位片段，编号 0 有效。更新替换原文，断线后首见更正标为 `recovered`。保留首次引用时间，另返回修订后的音频时间范围。无编号的新句只能去重，不能推断对应的更正。标识仅在当前流内有效，不混用多个流的讨论对象。

真实测试需要 `meeting:read:meeting_transcript` 和两个生命周期事件 `meeting.rtms_started`、`meeting.rtms_stopped`，不请求音视频。先在受控的 HTTPS 端点完成验证、验签与去重，核对已授权会议和流，再交给 `zoomCaptions` 处理已解密的有序回调。不要直接使用示例中的正文日志或默认落盘行为。收到停止通知、撤回授权或流失效时，关闭上游连接，调用解码器的 `close()` 并清理讨论状态。当前没有部署这些网络组件。

#### 直接订阅 RTMSManager

已有受信任的 Node.js 接收端时，可直接调用 [followZoom](../src/zoom-receiver.ts)。接口对照 [Zoom 的 RTMSManager 实现](https://github.com/zoom/rtms-samples/blob/f12bc0bbb0d43e7e06de250348ff062e681fc1f9/library/javascript/rtmsManager/RTMSManager.js)，不是所有名为 RTMS 的 SDK 都有这个接口。用初始化后的 `RTMSManager.instance`，不是只有静态 `on()` 的类。以下代码在接收端内部运行，假设已完成准入校验、仅开启字幕并关闭所有上游正文日志：

```ts
import { followZoom } from './src/zoom-receiver.ts';

// approved 来自本次获准的会议和已验签、去重、核对归属的启动事件。
const controller = new AbortController();
const done = followZoom(RTMSManager.instance, {
  meetingId: approved.meeting_uuid, streamId: approved.rtms_stream_id,
  signal: controller.signal, trial: true,
  write: event => console.log(JSON.stringify(event)), // 仅限 trial 的状态和计数
});
// 先绑定，再由宿主启动流、继续转交已验证的生命周期事件。不要阻塞 webhook 应答。
// 本地停止或撤回授权：controller.abort()，并由宿主停止上游。
```

宿主应处理 `done` 的结果和异常。`trial: true` 最长读 90 秒；普通模式改为 `trial: false`，可同时指定 `watch`，务必将 `write` 换为私有显示端。`followZoom` 不发平台命令，不修改其他订阅，退出时只移除自己的监听器。离线契约测试：`node --test test/zoom-receiver.test.ts`，不等同于实际网络联调。

- 同一会议和流的 `meeting.rtms_stopped` 到达后处理完已排队字幕；本地取消则立刻丢弃排队内容。成功返回不保证拿到了整场字幕。
- 其他流的字幕忽略。同流却换会议、回调超限或格式错误时停止。队列上限 64 条，每条 64 KiB；超载、`meeting.rtms_interrupted`、管理器报错或先收到连接终态按中断处理，不静默丢句后报成功。宿主需监测未发出事件的网络故障并及时断开。

## 上线检查表

- **跟会不等于隐蔽记录。** 先确认处理主体、合法依据和平台条款；研讨会试点采用全员知情同意，迟到者同样告知。明确 AI 用途、数据去向、可见范围、保存期限和撤回方式；拒绝时停用。涉及技术秘密须另核对保密约定和分发范围。参见[民法典隐私权解读](http://www.npc.gov.cn/c2/c30834/202012/t20201216_309218.html)、[个人信息保护法](https://www.spp.gov.cn/spp/fl/202108/t20210820_527244.shtml)第 6、13–19、28–30、47 条。
- **接入模型是新的数据流。** 区分委托处理和向独立处理者提供，约定处理边界、删除和禁止二次训练，按适用规则落实单独同意和影响评估。核对推理、日志、备份及远程访问地域。境外提供还要核查出境机制、告知及单独同意等适用义务，不能把小规模豁免理解为免除全部义务。[个人信息保护法](https://www.spp.gov.cn/spp/fl/202108/t20210820_527244.shtml)第 21、23、38–39、55–56 条；[数据跨境规定](https://www.cac.gov.cn/2024-03/22/c_1712776611775634.htm)。
- **自建主持台与自营音视频要分开。** 仅做议程、展示和授权文字处理，与对外经营多人实时音视频不是同一业务。后者重点核实 [B22 国内多方通信服务业务](https://qhca.miit.gov.cn/zwgk/zcwj/flfg/art/2022/art_0a66ad8c82c94c77bf56d698a1f35d64.html)许可；另按实际服务判断[互联网信息服务许可或备案](https://scca.miit.gov.cn/bsfw/bszn/art/2019/art_15d01ee4deae479291bb4d9998f003d4.html)。开源、自部署、免费或采购 RTC 不直接决定结论。上线前拿业务流程、合同收费关系、音视频流向和服务地域向属地通信管理局核实。
- **内部试点和公众服务分开判断。** 非面向境内公众的研发应用与开放注册的 AI 服务适用要求可能不同。对外前核查[生成式人工智能服务管理暂行办法](https://www.cac.gov.cn/2023-07/13/c_1690898327029107.htm)和[生成合成内容标识办法](https://www.cac.gov.cn/2025-03/14/c_1743654684782215.htm)的适用条件，特别是生成纪要、导出文件和合成发言；复核安全评估及备案、登记要求。
