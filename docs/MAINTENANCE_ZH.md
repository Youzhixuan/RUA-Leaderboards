# RUA 与 LIBERO-PRO 维护说明

- [在线榜单](https://youzhixuan.github.io/RUA-Leaderboards/libero-pro/)
- [同步、Git 冲突、Actions 权限与回滚操作](SYNC_ZH.md)
- [SPAR 与 PEAR 核对记录](SPAR_SOURCES.md) · [VLA 来源核对记录](VLA_SOURCES.md)

## 1. 项目结构

原仓库的 `main` 提供数据、样例、提交检查和徽章工具。网站的 React 源工程没有放在该分支，作者将 Vite 编译产物另行发布在 `homepage`。本项目保留以下文件分工。

| 位置 | 用途 |
| --- | --- |
| `data/{libero,robodojo,robolab,robodojo-realtime}/` | 原仓库逐样本 CSV、任务和模型资料，按 Git 历史合并 |
| `vendor/homepage/`、`vendor/homepage.sha` | 经检查的原站发行文件和提交号。保留原分支文件，构建时排除原域名验证文件、统计脚本和 CNAME |
| `vendor/rua-data.json` | 上游网站数据发生变化后才生成。静态提取的样本索引与结果，覆盖旧发行包的数据部分 |
| `data/libero-pro/upstream/` | VLA 两份 TypeScript 源文件中与 LIBERO-PRO 有关的快照，保留分数原单位、源码网址、时间和 SHA |
| `data/libero-pro/local/` | 人工资料、已核实的类别和协议、同一身份的别名、修正记录 |
| `data/libero-pro/sources.json` | 协议与论文注册表 |
| `scripts/build-libero-pro.mjs` | 核对数值和引用、转百分比、按身份合并、写出 `generated/leaderboard.json` |
| `scripts/build-site.mjs`、`web/` | 复用发行包的 React、Router、导航、徽章、控件与 CSS，增加独立路由。适配点缺失或出现原生 LIBERO-PRO 时停止发布 |
| `dist/` | 静态站点及 `badges/`。可重新生成，不提交 |

原站按 `index.json` 中的基准顺序配置路由，首项 LIBERO 位于根路径。通常网站的模型、逐样本位串与回放标志要等上游发布到 `homepage` 才可用。若 `main` 先收到新的 CSV，徽章会先更新，网站下一次导入对应的发布数据时自动增加模型及样本路由。不会按 CSV 文件顺序推断样本序号，也不会为缺失的日志编造数据。

上游回放 CDN 限制浏览器来源。默认从本地和 Fork 的样本地址转到原站的相同基准、模型、样本和查询参数，页面顶部播放按钮也打开这个播放器。原网站的主视图自动播放在 Fork 关闭，选择模型后可点击播放。若有授权本域访问且目录布局相同的 HTTPS 镜像，在构建前设置 `RUA_REPLAY_CDN` 恢复站内播放。原站不可用时，汇总、筛选与样本网格仍由本站提供。LIBERO-PRO 不加载回放。

## 2. 本地启动和验证

使用 Node.js 22、Python 3.12、Git。PowerShell 若限制 npm 脚本可以使用 `npm.cmd`。建议在自己的 Python 虚拟环境中运行。原 `check.py` 还需要 numpy。

```powershell
npm ci --ignore-scripts
python -m pip install -r requirements-badges.txt
npm test
npm run build
npm run preview
```

默认监听本机 8000 端口，打开终端打印的带项目名的网址。更换端口可先设置 `$env:PORT='8080'`。若使用源码压缩包或本地 origin，设置 `$env:GITHUB_REPOSITORY='owner/repo'`。根域名预览可设 `$env:BASE_PATH='/'`。构建从当前仓库标识生成内部路由、字体路径、提交链接、徽章与 sitemap。

另开终端运行 `npm run test:browser`，脚本自带临时只读 HTTP 服务，截图写入 `test-results/`。Windows 默认使用 Chrome。Linux 可用 `npx playwright install chromium`。设置 `$env:REPLAY='1'` 后测试真实外部回放。用 `SITE_TEST_URL` 指定带末尾斜杠的线上地址，避免把预览结果和线上结果混淆。测试使用的合成成绩只存在于内存或临时目录。

Pages 在只读构建阶段还会运行 `npm run prerender`。它用 Chrome 直接打开本机生成的各榜单、模型、提交和新闻页，拒绝外部请求，检查渲染后将首屏写回静态 HTML。这样发布文件不会残留旧版排名。已安装 Chrome 的本地环境也可在构建后运行此命令。样本播放器依赖外部服务，排除在预渲染之外。

## 3. 增加论文成绩

1. 在 `sources.json` 的 `sources` 增加文献键和 `label`、`paper`、`version`、`table`、`url`、`resultType`。参看 `spar` 的版本复核方式。所有对外链接使用 HTTPS。
2. 核对扰动、任务集合、原始任务是否计入、环境变化、每项次数、汇总方法、特殊测试设置。仅在口径等同时复用协议。存在不可比差异时新增协议。无法核实可设 `verified: false`，写清缺失信息，或使用 `unverified`。已核实组内按原始平均分降序排名，等分同名次。每组独立，其他排序只改变展示顺序。
3. 检查 `local/results.json` 的 `models`、上游模型 ID 和 `data/libero/agents.json`。已有模型优先复用。设置 `ruaId` 可关联原来的模型详情和资料。名称、论文、项目、机构、参数量按来源记录。模型范式为 `RUA`、`VLA` 或 `Unknown`，接口为 `json`、`code` 或 `mcp`，不明确就省略接口。
4. 在 `results` 中按现有记录添加 `modelId`、`checkpoint`、`mode`、`protocol`、`source`、`average`。这里用百分数，VLA 快照用 0–1 分数。可选 `splits` 只收 `language/object/swap/task`，缺失省略，真实零分保留。用 `splitSource` 记录分项图表原文，使用 `checkpointUrl` 链接正确权重。不要从柱高或缺少的分项推算成绩。
5. 运行 `npm run build:pro`、`npm test`、`npm run build`、`npm run test:browser`。检查 `git diff -- data/libero-pro`，将本地来源和生成文件一并提交。

### 独立评测

[Rehearse-4B 评测记录](REHEARSE_EVAL.md)给出了本地复核方法和分组依据。对于各扰动局数相同、各套件局数相同的四套件实测，使用 `suiteSuccesses` 记录每个扰动下的成功局数。套件键为 `spatial`、`obj`、`goal`、`l10`。构建时按协议分母计算分项与均值，页面保留两位小数。不要再手填 `average`、`splits` 或 `details`。800 局子集单独排名，计算总评测量时只计入完整的 8,000 局。

原版 LIBERO 的复测在同一文件的 `liberoComparisons` 中用原模型 ID 关联。独立推理与作者轨迹回放分别使用 `independent` 和 `replay` 成功数。只有选中全部样本才显示对照。原榜排名、逐样本结果和回放仍取自上游。发布前复核评测报告、模型版本与原始记录，只提交已核实的汇总。

## 4. 修正与冲突

修改人工录入成绩时更新 `local/results.json` 和相关证据，在 `notes` 解释版本与差异。对应上游的人工标注放进 `local/overrides.json`。其 `models` 只为已经核实的来源指定分类、协议和补充分项。别名只关联模型身份。待核实的新模式和 checkpoint 会触发检查。

需要对 VLA 原始总分作有依据的人工修订时，在 `corrections` 增加 `modelId`、原始记录存在的 `checkpoint/mode/protocol`、原百分数 `expected`、核定百分数 `average`、`reason` 和依据 `url`。若该模型已有论文核对值，须同步检查 `models` 中的 `expected`。修订保留原始快照和详情页原值。上游值变化后旧修订将失效，需重新核对。

每条记录按基准、规范模型 ID、checkpoint、推理模式与评测协议判重。上游同一结果且数值一致时合并来源，已有分项或总分冲突时打印差异并停止。上游首次出现 SPAR 类别名且缺少模式等必要信息时，应先从原文确认，完善导入映射和回归测试。若确实来自不同实验，按证据建独立协议或模型记录。勿用调高分数、编辑生成物或删去历史记录的方式处理。

## 5. 添加基准

- 原站新增的样本型基准会触发人工检查。先合并已审查的上游 `main`，检查 `homepage` 中的索引、任务、模型与路由。更新同步脚本的 `BOARDS`、CSV 验证器和徽章脚本的 `BENCHES`，按需补充 `check.py` 和提交示例。保留新基准的原始 ID，验证根路径与非根路径。
- 新增汇总型基准时可仿照 `web/libero-pro.jsx` 单独维护静态数据，注册 React 路由、导航和直接访问的 HTML。不要把论文表格塞进逐样本模块。若上游原生支持 LIBERO-PRO，先对照协议、模型和详情路由，选定唯一入口，再更新重复检测与测试。

## 6. 运维

[同步与发布手册](SYNC_ZH.md)给出了命令和故障恢复步骤。常用操作如下。

| 操作 | 入口 |
| --- | --- |
| 手动同步 | `python scripts/sync-upstreams.py both`，可换为 `rua` 或 `vla`。线上选择 Actions → Sync upstreams → Run workflow |
| 修改频率 | 编辑 `.github/workflows/sync-upstreams.yml`。默认 `0 0 * * *` 为北京时间每天 08:00 |
| 核对状态 | 查看 Actions 同步与发布两个运行日志、Deployments 的 github-pages、快照 SHA 和提交历史。无数据变化时采集时间不刷新 |
| 配置 Pages | Settings → Pages → Source 选 GitHub Actions。启用工作流并允许 GitHub 官方 Actions。分支保护照常生效 |
| PR 降级 | Settings → Actions → General 允许 Actions 创建 PR。未开放时查看日志里的分支地址并手动在本 Fork 建 PR |
| 回滚 | 先暂停同步，在修复分支用 `git revert` 撤销普通提交，对 Git 合并提交核对父提交后用 `git revert -m 1`。测试通过再发布 |

构建时仓库地址动态生成。GitHub README、Issue 模板和提交文档中的绝对链接是静态的，改名后需更新 `Youzhixuan/RUA-Leaderboards` 和 `youzhixuan.github.io/RUA-Leaderboards`。保留原作者的引用、历史 PR 来源和第三方许可证。
