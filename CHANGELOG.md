# 更新日志 (Changelog)

本项目遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/) 规范与 [语义化版本](https://semver.org/lang/zh-CN/)。

## [1.0.0] - 2026-12-07

### 新增 (Added)
- **语境划词翻译**：选中英文/外语单词、短语或长句时，自动提取前后约 160 字符上下文并调用 DeepSeek API，按「词/短语」与「句子」自动切换精简输出格式。
- **SSE 流式渲染**：通过 Chrome MV3 Service Worker 与 `chrome.runtime.connect` 长连接实时推送翻译文本，兼容 `deepseek-chat` 与 `deepseek-reasoner`。
- **Shadow DOM 浮窗**：样式完全隔离，支持系统深浅色自动适配、视口边缘智能翻转防遮挡、复制译文、滚动超过 30px 自动收起。
- **防误触与性能优化**：
  - 忽略输入框、`contenteditable`、纯数字/标点、超长选区（> 1000 字符）及中文主导文本。
  - 150ms 选区防抖与 `AbortController` 中断机制。
  - 懒挂载 DOM + 单页 50 条 LRU 内存缓存。
- **设置弹窗**：支持全局启用/暂停、当前域名一键禁用、触发模式切换（划词即译 / 先出图标）、API Key 显隐与连通性测试，以及折叠自定义 Base URL 与模型名。
