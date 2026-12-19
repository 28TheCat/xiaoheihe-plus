# 三个扩展商店自动送审

推送 main 时，GitHub Actions 生成三个 ZIP。每个平台单独检查配置，缺少配置时在运行摘要中标明未送审。配置齐全后，每次推送 main 都会提交新版本，包括只改文档的推送。审核通过后按商店设置发布，Chrome 使用审核通过后立即发布。

## 首次设置

先在各商店后台完成首版资料、隐私声明和首次上架。本流程更新已有商品。首次可以从 [工作流](https://github.com/28TheCat/xiaoheihe-plus/actions/workflows/build.yml) 下载 store-packages，解压外层压缩包后选择对应平台的 ZIP。Firefox 选择在 Mozilla 网站公开发布，首次使用包内的扩展 ID，已有商品请先填写原有 ID 再打包。

在仓库 Settings → Secrets and variables → Actions 中添加以下配置，每个名称单独填写。密钥仅填入 [Secrets](https://github.com/28TheCat/xiaoheihe-plus/settings/secrets/actions)，普通标识填入 [Variables](https://github.com/28TheCat/xiaoheihe-plus/settings/variables/actions)。

| 平台 | Variables | Secrets |
| --- | --- | --- |
| Chrome | CHROME_PUBLISHER_ID、CHROME_EXTENSION_ID | CHROME_CLIENT_ID、CHROME_CLIENT_SECRET、CHROME_REFRESH_TOKEN |
| Edge | EDGE_PRODUCT_ID | EDGE_CLIENT_ID、EDGE_API_KEY |
| Firefox | FIREFOX_ADDON_ID | AMO_JWT_ISSUER、AMO_JWT_SECRET |

- Chrome 在 Google Cloud 启用 Chrome Web Store API，使用有商品权限的发布者账号完成 OAuth 离线授权，范围为 `https://www.googleapis.com/auth/chromewebstore`。填写同一 OAuth 客户端的 ID、密钥和刷新令牌。发布者 ID 来自开发者后台，扩展 ID 来自商品网址。[Chrome API](https://developer.chrome.com/docs/webstore/api)
- Edge 在合作伙伴中心的扩展程序 API 管理页生成 v1.1 客户端 ID 和 API Key。产品 ID 使用商品后台的 Product ID，区别于浏览器扩展 ID。[Edge API 指南](https://learn.microsoft.com/en-us/microsoft-edge/extensions/update/api/using-addons-api)
- Firefox 在 [AMO 开发者中心](https://addons.mozilla.org/developers/addon/api/key/) 创建 JWT 凭据。FIREFOX_ADDON_ID 使用清单中的 Gecko ID，默认值为 `xiaoheihe-plus@28thecat.github.io`。仅在启用公开送审时填写该变量。自托管签名可以单独使用 AMO 凭据。公开商店包不含 update_url。[web-ext 公开提交说明](https://extensionworkshop.com/documentation/develop/web-ext-command-reference/)

## 更新与重试

- 保持 manifest.json 为三段版本号。main 和手动运行使用第四段 Actions 运行编号，例如 1.1.0.23。确保高于各商店现有版本。若编号超过 65535，需调整编号策略。仓库源文件不自动改写。
- 配好凭据后可直接在 Actions → 三浏览器打包与商店送审 → Run workflow 选择 main 和 all 或某一个平台。默认 build 仅打包。推送 v 开头标签仍生成 GitHub Release，使用原三段版本号，不再送审。
- 手动重新运行同一次任务会复用版本号。若某个平台失败或等待超时，先查看商店后台是否已受理。确需重新提交时，使用 Run workflow 新建一次运行并只选该平台。上一版本仍在审核时商店可能拒绝新提交。
- 工作流成功不代表商店审核通过。查看运行摘要确认各平台是否送审，再到后台查看最终审核结果。

