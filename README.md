# 历史短剧台词与史料核对台

短剧编辑从本地字幕中整理任职、到访和器物使用的线索。戏剧情景保留原字幕并标为演绎。历史说明引用可定位的史料，争议和未核对片段保留在编辑台账。

## 安装与验收

项目使用 Node.js 22 和锁定的 TypeScript 开发依赖。编译后的工具可离线运行。已准备依赖时执行：

```sh
npm test
npm run acceptance
npm start -- --help
```

`npm run acceptance` 用完全虚构的年号、人物和史料运行实际命令，检查文献引文、两个核对岗位和暂扣判定。输入样例由 `tests/fixture.ts` 定义，完整文件往返见 `tests/acceptance.ts`。

## 编辑流程

```sh
npm start -- import work.json --out desk.json
npm start -- dispatch desk.json research-plan.json --out research-sheet.json
npm start -- receive desk.json research-sheet.json research-answer.json --out first-reviewed.json
npm start -- dispatch first-reviewed.json advisor-plan.json --out advisor-sheet.json
npm start -- receive first-reviewed.json advisor-sheet.json advisor-answer.json --out fully-reviewed.json
npm start -- publish fully-reviewed.json publication-plan.json --out history-notes.json
```

作品含场景、字幕、人物实体、纪年、文献和文献引证。场景内字幕以毫秒定位，时间不能重叠。正文坐标为 JavaScript UTF-16 半开区间，引文必须逐字匹配。`tests/fixture.ts` 中的格式可作为输入范本。

核对计划以 `kind` 指定 `researcher` 或 `advisor`，另填唯一 `ticket`。回单填相同的 `ticket` 和核对单的 `fingerprint`，填写 `reviewer` 和 `answers`。每条回答含 `assertion`、`disposition` 和 `note`。两级审阅由不同人员作出，复核单仅列初核已通过的关系。

发布计划示例为 `{"release":"first","mode":"companion","scene":"annotation"}`。单独发布戏剧字幕可使用 `mode: "drama"`。输出路径若已有不同内容，命令会退出并保留原文件。可去掉 `--out` 在终端查看 JSON。退出码 2 表示输入或状态校验未通过。

## 编辑回查

| 命令 | 用途 |
| --- | --- |
| queue、scene、brief | 查当前核对事项、原句和同年出处 |
| library、docket、timeline、concordance | 定位文献片段并查明被哪些字幕引用 |
| compare、align、source-delta、impact | 对读字幕和史料版本，定位可能受影响的关系 |
| reader、subtitles、broadcast、cast-diff | 生成观众说明、字幕及比对播出版时间 |
| register、release-history | 登记历史说明发布摘要并按版本对照 |
| measure、gate、regression | 按已检查的人工标注范围核对提取效果 |
| reconcile | 合并两份已核对的同一台账并报告回单冲突 |

## 抄本异文对读

美术组抄录同一叶的多份抄本时，另建一份抄本卷宗（与上方作品台账相互独立）。卷宗按小节编号登记各抄本行款，工具按小节做多序列对读，沿“查找、对照、引用”三步读回原始字符。样例见 `tests/collation-fixture.ts`，端到端往返见 `tests/collation-acceptance.ts`。

```sh
npm start -- collate-import leaf.json --out bundle.json
npm start -- collate-find bundle.json find-plan.json --out hits.json
npm start -- collate-view bundle.json view-plan.json --out variants.json
npm start -- collate-cite bundle.json cite-plan.json --out citation-pack.json
npm start -- collate-read citation-pack.json read-plan.json
npm start -- collate-adopt bundle.json adoption-plan.json --out adoption.json
```

录入规则与读法约定：

- 每份卷宗含 2–5 份抄本，各抄本的小节编号与顺序必须一一对应；对应关系只在同一小节编号内建立，跨小节的重复短句即使字面相同也分别成条，不会并作同一处。
- 检索在折叠空白后的字序列上进行：人名被拆到两行时，命中会按行拆成多个 `fragments`，分别给出两行中的原文坐标；精确模式（`mode:"exact"`）不折叠空白。
- 缺字符号“□”只与检索词中的“□”字面相等，不会被补成任何字来凑命中；含缺字的命中标 `uncertain:true`，卷宗另列 `lacunae` 不确定片段。
- 对读产出的异文点带 `kind`（字形、脱、衍、缺字）和 `effects`：当异文落在已登记实体名称内标 `entity`，落在否定词（未、不、无、非、莫、弗、毋）上标 `negation`，两种可读形式随 `readings` 并列交给编辑。
- `collate-cite` 剪下可复核引证：选定抄本、与原文逐字相符的正文、引文覆盖到的关键异文（`affecting`）以及缺字片段（`uncertain`）。下一位用 `collate-read` 按编号读回选中读法和另一种原文。
- `collate-adopt` 收初核与复核两级意见，两级须由不同人员作出；关键异文两级选择同一抄本才 `adopted`，摘要引文使用选中原文并保留另一原文；选择不一致时该说法 `suspended`，暂停进入科普说明，不产出引文。缺字或无字位置不能选为采用读法。

词语识别适用于本项目已登记的关系、纪年和别名。面对缺少证据或暂时无法解析的关系，编辑可查看疑点和原文，再决定如何补充材料。
