# DeepSeek 划词翻译 v1.0.0 发布说明

这是 **DeepSeek 划词翻译（DeepSeek Context Translator）** 的首个正式版本（MVP v1.0.0），专注于在 Chrome 中提供轻量、流畅、结合上下文语境的划词翻译体验。

## 核心亮点

- **结合上下文的精准释义**：不只是孤立查词，自动带上选词所在句子/评论一起交给 DeepSeek，精准理解 YouTube 评论区、Reddit、X 等场景中的俚语、口语与语气。
- **实时流式输出**：基于 DeepSeek `/chat/completions` 流式接口，即时出字不卡顿。
- **高兼容与零污染**：采用 Shadow DOM 隔离界面样式，Service Worker 代理请求绕过网页 CSP 限制，不扫描页面 DOM，几乎零内存负担。
- **开箱即用**：纯原生代码零构建，支持深浅色主题自适应、会话级 LRU 缓存、域名级一键禁用以及自定义接口/模型。

## 安装方法

1. 下载本 Release 附件中的 `deepseek-context-translator-v1.0.0.zip` 并解压到本地文件夹。
2. 在 Chrome 地址栏打开 `chrome://extensions/`，开启右上角 **开发者模式**。
3. 点击 **加载已解压的扩展程序**，选中解压后的目录。
4. 点击浏览器工具栏扩展图标，填入你的 DeepSeek API Key，点击 **测试连接** 验证即可使用。

## 校验说明

- 扩展安装包仅包含运行所需文件（`manifest.json`、`background.js`、`content.js`、`popup.*`、`icons/`）。
- 已完成 Chrome 浏览器划词翻译端到端实测验证。
