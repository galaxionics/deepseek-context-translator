<div align="center">
  <img src="icons/icon128.png" alt="DeepSeek Context Translator Logo" width="72" height="72" />
  <h1>DeepSeek 划词翻译（DeepSeek Context Translator）</h1>
  <p>
    极简、高性能的 Chrome AI 翻译扩展 —— 既支持网页语境划词翻译，也支持弹窗/快捷键随时手动查词（中英双向），实时流式输出精准释义。
  </p>
  <p>
    <a href="README_EN.md">English</a> ·
    <a href="#安装与使用">快速安装</a> ·
    <a href="#核心特性">核心特性</a> ·
    <a href="CHANGELOG.md">更新日志</a> ·
    <a href="https://github.com/galaxionics/deepseek-context-translator/releases">下载 Release</a>
  </p>
</div>

---

## 为什么做这个扩展？

在 YouTube 评论区、Reddit、X 或英文技术文档阅读时，传统机翻往往**脱离语境**——遇到生词、俚语或反讽，单独查词典很难看懂作者真正想表达的意思。

**DeepSeek 划词翻译**专注于一件事：**选中生词或句子，直接把上下文一起交给 DeepSeek，在当前页面零打扰地给出地道、精准的中文解释。**

### 效果示例

在评论区句子 `"Just a passionate bro giving production tips with a supervillain type of look"` 中选中 `supervillain` 时，浮窗将流式输出：

```text
/ˈsuː.pərˌvɪl.ən/ n. 超级反派、大反派
语境：这里带调侃意味，指博主外形看起来像电影里的经典反派角色。
```

---

## 核心特性

- **弹窗手动快捷查词（v1.1.0 新增）**：点击图标或随时按 **`Alt+T`** 直达输入框，支持中英/外中智能双向互译（`Enter` 翻译、`Shift+Enter` 换行，完整兼容中文输入法），本地保留最近 15 条查询历史。
- **语境感知划词翻译**：自动抓取选区前后约 160 字符作为上下文。单词/短语给出「音标 + 词性/核心义 + 语境含义」，长句直接输出自然地道意译。
- **右键菜单与 PDF 兜底（v1.1.0 新增）**：右键「使用 DeepSeek 翻译」可在输入框、已禁用站点直接弹出浮窗；在 PDF 或系统页面自动唤起弹窗完成翻译。
- **SSE 实时流式输出 & 容错控制**：基于 DeepSeek `stream: true` 逐字实时渲染（`max_tokens: 1024`）；流式期间支持一键「停止」，报错支持「重试」。
- **原生语音朗读（v1.1.0 新增）**：弹窗与浮窗均内置基于浏览器 `speechSynthesis` 的零费用朗读，外译中读原文，中译英读英文译文。
- **高兼容与样式隔离**：浮窗挂载在独立 Shadow DOM 中（`z-index: 2147483647`），彻底隔离宿主网页样式；请求统一由 Service Worker 发起，绕过页面 CSP/CORS 限制。
- **轻量与高性能**：纯原生 ES6 + HTML/CSS（零构建、无第三方依赖），未划词时不注入任何 DOM；内置 50 条会话级 LRU 缓存，重复选词 0ms 秒出。
- **智能防误触**：
  - 自动忽略输入框（`<input>` / `<textarea>` / `contenteditable`）、纯数字/标点、以及纯中文选区（逛 B站、知乎不打扰）。
  - 150ms 防抖 + `AbortController` 自动中断旧请求，节省 Token。
  - 点击外部、按 `Esc` 或页面明显滚动（> 30px）自动收起。
- **灵活可控**：弹窗「翻译 / 设置」双标签页，支持「划词即译 / 先出图标」模式切换、全局暂停、当前域名禁用与已禁用站点列表管理、自定义快捷键，以及折叠高级设置（自定义 Base URL 与模型如 `deepseek-chat` / `deepseek-reasoner`）。

---

## 安装与使用

本扩展采用零构建设计，无需 Node.js 或任何打包步骤，直接加载即可使用。

### 方式一：下载 Release 压缩包（推荐）

1. 前往 [Releases 页面](https://github.com/galaxionics/deepseek-context-translator/releases) 下载最新版的 `deepseek-context-translator-v1.1.0.zip` 并解压。
2. 在 Chrome 地址栏输入并打开 `chrome://extensions/`。
3. 打开右上角 **开发者模式（Developer mode）**。
4. 点击左上角 **加载已解压的扩展程序（Load unpacked）**，选择解压后的文件夹。

### 方式二：克隆源码加载

```bash
git clone https://github.com/galaxionics/deepseek-context-translator.git
```

随后在 `chrome://extensions/` 开启开发者模式，加载仓库根目录即可。

### 配置 DeepSeek API Key

1. 前往 [DeepSeek 开放平台](https://platform.deepseek.com/) 申请 API Key。
2. 点击 Chrome 右上角扩展图标，填入 API Key。
3. 点击 **测试连接**，提示成功即可开始划词翻译。

---

## 隐私与权限说明

- **本地存储**：API Key、站点黑名单与偏好设置仅保存在本地 `chrome.storage.local`，不会上传至任何第三方服务器。
- **最小权限**：仅申请 `storage`、`activeTab`、`contextMenus` 与 `https://api.deepseek.com/*`。仅当你主动修改自定义 API Base URL 时，才按需请求对应域名的访问权限（`optional_host_permissions`）。
- **按需发送**：只有当你触发划词翻译时，才会将选中文本及周边短上下文发送至你配置的接口地址。

---

## 项目结构

```text
deepseek-context-translator/
├── manifest.json             # Chrome Manifest V3 清单配置
├── background.js             # Service Worker：DeepSeek 流式请求与连接测试
├── content.js                # 划词监听、防误触、上下文提取、LRU 缓存与 Shadow DOM 浮窗
├── popup.html                # 扩展设置弹窗页面
├── popup.css                 # 自适应深/浅色弹窗样式
├── popup.js                  # 配置读写、站点黑名单与权限管理
├── icons/                    # 扩展图标 (16 / 48 / 128 px)
├── docs/                     # 发行说明文档
├── CHANGELOG.md              # 版本变更记录
└── LICENSE                   # MIT 开源协议
```

---

## 开源协议

本项目基于 [MIT License](LICENSE) 开源。
