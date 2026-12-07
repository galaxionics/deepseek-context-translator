<div align="center">
  <img src="icons/icon128.png" alt="DeepSeek Context Translator Logo" width="72" height="72" />
  <h1>DeepSeek Context Translator</h1>
  <p>
    A minimal, high-performance Chrome extension for instant contextual text translation powered by the DeepSeek API.
  </p>
  <p>
    <a href="README.md">简体中文</a> ·
    <a href="#installation">Installation</a> ·
    <a href="#features">Features</a> ·
    <a href="CHANGELOG.md">Changelog</a> ·
    <a href="https://github.com/galaxionics/deepseek-context-translator/releases">Releases</a>
  </p>
</div>

---

## Overview

When reading YouTube comments, Reddit threads, X posts, or technical docs, traditional translators often miss slang, irony, or context-specific meanings.

**DeepSeek Context Translator** sends both your selected text and its immediate surrounding context to DeepSeek, streaming concise Chinese explanations directly beside your selection.

---

## Features

- **Context-Aware Translation**: Automatically captures ~160 characters before and after your selection. Words/phrases return phonetic notation + part of speech + contextual meaning; sentences return natural Chinese translations.
- **SSE Streaming**: Real-time token streaming via DeepSeek `stream: true` for near-instant feedback.
- **Shadow DOM Isolation & CSP Bypass**: Renders inside an isolated Shadow DOM (`z-index: 2147483647`) to prevent host CSS conflicts, while routing API calls through the MV3 Service Worker to bypass page CSP/CORS restrictions.
- **Zero-Build & Lightweight**: Pure vanilla ES6 + HTML/CSS with zero dependencies. Lazy DOM injection + 50-entry in-memory LRU cache per tab.
- **Smart Guards**: Ignores inputs/editable elements, pure numbers/punctuation, oversized selections (>1000 chars), and Chinese-dominant selections. Debounced (`150ms`) with `AbortController` cancellation.
- **Customizable Controls**: Switch between instant popup or trigger-icon mode, toggle global pause, disable per hostname, or configure custom OpenAI-compatible Base URLs and models (`deepseek-chat`, `deepseek-reasoner`, etc.).

---

## Installation

No build step required:

1. Download `deepseek-context-translator-v1.0.0.zip` from [Releases](https://github.com/galaxionics/deepseek-context-translator/releases) and extract it (or `git clone https://github.com/galaxionics/deepseek-context-translator.git`).
2. Open `chrome://extensions/` in Chrome and enable **Developer mode**.
3. Click **Load unpacked** and select the extracted folder.
4. Click the extension icon, paste your [DeepSeek API Key](https://platform.deepseek.com/), and click **测试连接** (Test Connection).

---

## Privacy & Permissions

- Your API key and preferences are stored locally in `chrome.storage.local`.
- Minimal permissions: `storage`, `activeTab`, and `https://api.deepseek.com/*` (`optional_host_permissions` is only requested if you enter a custom Base URL).

---

## License

[MIT](LICENSE)
