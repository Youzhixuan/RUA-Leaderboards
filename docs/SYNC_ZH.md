# 上游同步和发布

## 运行方式

在 Fork 根目录使用 Git、Node.js 22 和 Python 3.12。先配置 Git 提交身份并保存当前改动。以下命令每次任选一个同步目标。完整同步会在当前目录下创建临时克隆，复用根目录的 Node 依赖。

```sh
npm ci --ignore-scripts
python -m pip install -r requirements-badges.txt

python scripts/sync-upstreams.py both
python scripts/sync-upstreams.py rua
python scripts/sync-upstreams.py vla
```

脚本只在数据有变化且通过测试与构建时，用 `git merge --ff-only` 更新当前本地分支。它不推送。可先用 `git switch -c review/sync` 切出检查分支。结束后用 `git log --oneline --first-parent -5` 核对本次提交，再用 `npm run build` 更新本地 `dist/`。

若只想预览指定 VLA 提交，运行 `npm run sync:vla -- <完整的40位SHA>`。这条命令在当前工作区更新 VLA 快照和生成文件，不自动提交。运行 `git diff -- data/libero-pro`、`npm test` 和 `npm run build` 进行检查。

在 GitHub 的 **Actions → Sync upstreams → Run workflow** 选择默认分支和 `both`、`rua` 或 `vla`。定时任务默认选择 `both`。修改 [sync-upstreams.yml](../.github/workflows/sync-upstreams.yml) 的 `cron` 可以调整时间。现值 `0 0 * * *` 对应 UTC 00:00、北京时间 08:00。[GitHub 对定时任务的说明](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule) 提醒整点可能排队，公开仓库连续 60 天无活动时定时任务可能停用。可在 Actions 重新启用。

## 哪些内容会自动合并

- **RUA main** 保留真实 Git 合并历史。自动范围限已有四个榜单的新增模型元数据和 CSV、README 新闻及生成成绩表。脚本核对 ID、链接、样本去重、逐任务数量和 0/1 标签。删除条目、更改已有 CSV 或元数据、新增基准、工作流和代码变动均要求人工检查。
- **RUA homepage** 是独立发布的编译产物，不能依靠合并 main 获取。已检查的快照在 `vendor/homepage/`，版本在 `vendor/homepage.sha`。脚本从新版 `leaderboard-data-*.js` 的 TypeScript 语法树只读提取字面量，检查模型、任务、成功位串和回放标记。纯数据变化单独写入 `vendor/rua-data.json`，保留来源 SHA。只改变发布日期不会产生数据提交。上游 Trace 和 3D 数据仍依赖原网站使用的外部服务。
- **RUA 页面代码** 通过比较资源文件识别变化，忽略 Vite 引用的文件名哈希。代码更新可生成单独的 `sync/homepage-*` 审核 PR，目录限制为 `vendor/homepage/` 和 `vendor/homepage.sha`。不自动部署这份代码，已验证的数据仍可发布。若出现原生 LIBERO-PRO 路由、榜单集合或数据格式改变，脚本停止并在日志提示人工适配。
- **VLA** 仅提取固定提交的 LIBERO-PRO 和关联模型，自动写入 `data/libero-pro/upstream/vla-leaderboard.json` 与 `data/libero-pro/generated/leaderboard.json`。本地论文成绩、证据和人工修正不在写入范围。不能解析、丢失记录、协议变化和与本地结果冲突都会中止。查看错误中给出的模型、分数和来源。

指定的任一上游请求失败或解析异常时，本次数据更新整体取消，上次成功版本继续服务。可单独运行健康的上游。脚本不会清空来源文件，也不会按分数高低裁决冲突。

## 首次设置与发布

1. 在自己的 Fork 启用 GitHub Actions。默认分支需要包含两个工作流。将 **Settings → Pages → Build and deployment → Source** 设为 **GitHub Actions**，并在 `github-pages` 环境限定仅默认分支可部署。参见 [Pages 发布源设置](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)。
2. 检查组织策略允许工作流申请所需的最小权限。普通构建只读。自动写入需要 `contents: write`，PR 降级需要 `pull-requests: write` 和 **Settings → Actions → General → Workflow permissions → Allow GitHub Actions to create and approve pull requests**。工作流只创建 PR，不审批。参见 [Actions 仓库设置](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/enabling-features-for-your-repository/managing-github-actions-settings-for-a-repository)。
3. 运行 **Publish GitHub Pages** 检查初次发布。常规默认分支推送也会触发该工作流。自动同步在只读任务中生成候选 Git bundle，写入任务仅检出旧版受信提交，复核路径和父提交，采用非强制推送。受保护分支拒绝写入时，机器人改为在当前 Fork 提交 `sync/data-*` PR。若组织禁止创建 PR，按日志给出的链接从已推送的分支手动开 PR。若连分支也无法写入，按上面的本地同步方式创建分支并推到自己的 Fork。保留分支保护。
4. [GitHub 的触发规则](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow) 限制 `GITHUB_TOKEN` 推送产生的新运行。自动快进成功后，独立任务以 `actions: write` 显式调用 `pages.yml`。该流程重新从默认分支只读构建和测试，上传 `dist/`，再用单独的 `pages: write`、`id-token: write` 部署任务发布。部署前检查分支头，防止旧构建覆盖新版本。
5. **Actions** 里先看 **Sync upstreams** 的 `prepare` 日志。显示 `No data changes.` 时无需新数据提交。如果有更新，确认 `publish` 已快进或产生审核 PR，随后检查 **Publish GitHub Pages** 的 `deploy` 结果和仓库 **Deployments → github-pages** 的实际 URL。手动同步、定时同步共用串行队列。若工作流调用失败，可单独手动触发 Pages。发布失败会保留已有站点。

## 处理异常

- **数据冲突**。阅读失败运行的日志，对照论文、原始 SHA、模型、checkpoint、推理模式和协议。在独立分支修改 `data/libero-pro/local/`，核实后重建并检查 diff。保留上游原记录及修订依据。遇到协议或结构变化，应先调整解析器和测试。
- **RUA 合并冲突或新功能**。从当前默认分支创建 `review/rua`。执行以下命令，仅在本地合并并逐文件检查。若没有 `upstream` 远程，先运行 `git remote add upstream https://github.com/Littleor/RUA-Leaderboards.git`。不要将修改推到该远程。

```sh
git fetch upstream main homepage
git merge --no-ff --no-commit upstream/main
git status
```

逐处解决冲突，尤其检查工作流、README、评测协议、静态路由和 LIBERO-PRO 是否重复。确认脚本可信后，运行 `npm test` 和 `npm run build`，按文件 `git add`、`git commit`。要取消仍在进行的冲突合并，可用 `git merge --abort`。若采用 PR，选择保留合并历史的方式，避免后续重复合并同一批上游提交。

- **主页审核**。先检查 `sync/homepage-*` 的资源差异，重点看脚本、外部请求、路由和样式变更。页面结构改变时应更新构建适配器。对照 `vendor/homepage.sha` 与可选的 `vendor/rua-data.json`，核实新页面已完整包含后者的成绩及回放入口后，才可移除冗余数据快照。若解析器已无法识别新版本，先人工检查上游 `homepage`，再适配解析器和测试。避免将旧快照覆盖到新基准上。处理已有 PR 后再次运行同步，获取其间新增的变化。
- **回滚**。暂停对应同步工作流，核对 `git log --first-parent --oneline`。在修复分支按从新到旧的顺序对普通同步提交执行 `git revert <SHA>`，对合并提交确认第一父提交为本 Fork 后执行 `git revert -m 1 <SHA>`。重跑测试和构建，合入自己的默认分支并检查 Pages 部署。合并回滚仍会保留 Git 祖先关系，重新引入经修复的提交前应检查是否需要撤销那次回滚。修复数据规则或上游后再恢复定时任务。
