# Firefox 桌面版自托管发布

最低版本为 Firefox 142。扩展 ID 固定为 `xiaoheihe-plus@28thecat.github.io`，首次签名前如已有 Mozilla 分配的 ID，请在脚本中沿用原 ID。自托管依赖公开仓库 28TheCat/xiaoheihe-plus，保留 firefox-updates 预发布及其 updates.json 的下载路径。

## 首次设置

1. 在 [Mozilla 开发者中心](https://addons.mozilla.org/developers/addon/api/key/) 创建签名凭据。
2. 在 [GitHub Actions Secrets](https://github.com/28TheCat/xiaoheihe-plus/settings/secrets/actions) 分别添加 AMO_JWT_ISSUER 和 AMO_JWT_SECRET。将 JWT issuer 填入前者，JWT secret 填入后者。
3. 将工作流及脚本提交到 main。确认仓库允许 Actions 写入 Releases。

## 每次发布

1. 确认 manifest.json 的版本号高于已发布版本。若已有同版本 v 标签，应与发布的 main 提交一致。
2. 在 GitHub Actions 选择「Firefox 自托管发布」，从 main 运行。默认仅生成未签名 ZIP 并检查。正式发布时勾选提交签名选项。
3. 工作流使用 Mozilla unlisted 渠道签名。签名通过后上传版本对应的 XPI，再更新 [更新清单](https://github.com/28TheCat/xiaoheihe-plus/releases/download/firefox-updates/updates.json)。若等待签名超时，先到 Mozilla 后台查看该版本状态，避免重复提交。
4. 首次安装从 Releases 下载已签名的 XPI，在 Firefox 的 about:addons 齿轮菜单选择「从文件安装附加组件」。后续版本可在同一菜单检查更新。核对版本号及已保存设置。

## 本地打包和手动恢复

在仓库根目录运行 `python scripts/firefox-build.py`，生成 output/firefox 下的 unsigned.zip。解压到空目录后可用 about:debugging 临时加载 manifest.json。手动提交时选择「由您自己托管」。同一版本只提交一次。

如果签名成功但上传失败，从 Actions 的 firefox-signed 产物取出 XPI 和 updates.json。若仅有 Mozilla 返回的签名包，在相同源码版本执行 `python scripts/firefox-build.py 路径/签名包.xpi`。脚本核对清单与签名文件是否存在，计算 SHA-256 并生成更新文件，签名有效性由 Firefox 校验。将 XPI 原名上传至 v版本号 的 Release，确认可下载后再替换 firefox-updates 下的 updates.json。
