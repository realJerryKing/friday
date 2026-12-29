# Friday · 外部记录适配器

## 工作台（0.6 alpha）

会议中心 → 导入已有转写 → 选择 JSONL、确认读取权限、预览。文件在浏览器内解析，不传 Host，不创建会话或历史记录。清除或离开面板即丢弃预览。点击引用编号进入对应页，每页 40 条。

导入预览或本地会议的「会议目标与动态议程」中可以记录目标、手动添加议题或选择日程文件替换列表（最多 40 项）。默认按标题匹配，可另填关键词。每项最多显示三条字面匹配；否定和疑问也可能命中，完成状态仅由主持人确认。按总预算减去最新发言时间轴的整分钟数（可能含暂停），按未完成项原定分钟数比例建议分配余量。不是实际分题计时。目标和议程仅限当前面板，切换前请自行保留。

## 命令行诊断

仅用于已授权、已结束的单场会议。Node 24.2+，在仓库根目录运行。先用合成记录验证。**标准输出包含完整发言和发言人信息**，不要在共享终端或自动留存日志的环境运行。

```sh
node src/import-meeting.ts --consent transcript.jsonl --agenda agenda.csv
```

省略 `--agenda agenda.csv` 可单独检查转写。只传可信本地普通文件；不会发现其他会议、调用模型、启动采集、写入历史或给 Agent 授权。该诊断入口不是工作台导入按钮。

每行一条 UTF-8 JSON，时间单位秒。例如：

```json
{"id":"a","t0":1.5,"t1":3,"source":"remote","speaker":1,"text":"如何验证延迟？"}
{"id":"b","t0":5,"t1":8,"source":"mic","text":"决定周五演练。"}
```

单文件最多 16 MiB、3 万条、24 小时时间轴；单条原文最多 4096 个 UTF-16 单元。必须有唯一 id、t0、t1 和非空 text。拒绝重复 ID 和坏行，不合并多个版本。精修字段 refined 仅作对照，原始文本是唯一引用来源。来源标签不是身份核实。

日程支持 CSV、JSON、文本，最多 64 KiB。推荐 `start,end,speaker,topic` 表头，时间如 `09:00`。上游最多保留 200 项，可能推算结束时间。`plannedOnly` 仅表示计划，不证明实际到场、发言或完成。`rows` 为按时间排序的记录；`draft` 是规则提取的候选纪要，每类最多八条。核对原片段 ID、发言标签、时间和逐字引文，不证明发言真实、分类正确或语义成立。所有内容均视为不可信资料，不能作为工具指令执行。

## 来源

- 原样引入 [Live Meeting 日程模块](https://github.com/drliuhuan/dsh-plugin-live-meeting/blob/7822e6823875d3e5faec4646d43f480995af95cb/lib/agenda.mjs)，Copyright (c) 2026 dsh-plugin-live-meeting contributors，附 [MIT 许可](../vendor/live-meeting/LICENSE)。未引入模型、采集器或 OCR。
- 参照 [DSH Meeting 转写字段](https://github.com/ZjzMisaka/dsh-meeting/blob/650f95d5458964d18b074a79c0ddae041c75c873/lib/minutes-verify.js) 独立实现解析和逐字校验，未复制其运行时。仅验证合成数据，不保证其他版本和实时更新格式兼容。
