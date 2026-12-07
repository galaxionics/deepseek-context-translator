(() => {
  "use strict";

  const DEFAULT_SETTINGS = {
    apiKey: "",
    baseUrl: "https://api.deepseek.com",
    model: "deepseek-chat",
    enabled: true,
    triggerMode: "direct", // "direct" | "icon"
    disabledDomains: []
  };

  const MAX_TEXT_LENGTH = 1000;
  const CONTEXT_WINDOW_CHARS = 160;
  const DEBOUNCE_MS = 150;
  const SCROLL_DISMISS_PX = 30;
  const CACHE_LIMIT = 50;

  let settings = { ...DEFAULT_SETTINGS };
  const lruCache = new Map();

  let host = null;
  let shadow = null;
  let iconEl = null;
  let cardEl = null;
  let cardWordEl = null;
  let cardStatusEl = null;
  let cardCopyBtn = null;
  let cardBodyEl = null;

  let port = null;
  let requestSeq = 0;
  let activeRequestId = 0;
  let activeCacheKey = "";
  let activeRawResult = "";
  let isStreaming = false;

  let debounceTimer = null;
  let pendingTrigger = null; // { text, context, mode, rect }
  let isIconVisible = false;
  let isCardVisible = false;
  let openScrollY = 0;
  let openScrollX = 0;
  let containerScrollStarts = new WeakMap();
  let copyResetTimer = null;

  // Load initial settings non-blockingly
  chrome.storage.local.get(DEFAULT_SETTINGS, (stored) => {
    if (chrome.runtime.lastError) return;
    settings = { ...DEFAULT_SETTINGS, ...stored };
  });

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== "local") return;
    let modelChanged = false;
    for (const [key, change] of Object.entries(changes)) {
      settings[key] = change.newValue;
      if (key === "model" || key === "baseUrl") {
        modelChanged = true;
      }
    }
    if (modelChanged) {
      lruCache.clear();
    }
    if (isSiteDisabled()) {
      dismissAll();
    }
  });

  function isSiteDisabled() {
    if (!settings.enabled) return true;
    const hostname = window.location.hostname;
    if (!hostname || !Array.isArray(settings.disabledDomains)) return false;
    return settings.disabledDomains.includes(hostname);
  }

  function isEventInsideOurUI(event) {
    if (!host) return false;
    if (event.target === host) return true;
    const path = typeof event.composedPath === "function" ? event.composedPath() : [];
    return path.includes(host);
  }

  function isEditableNode(node) {
    let el = node?.nodeType === Node.TEXT_NODE ? node.parentElement : node;
    while (el && el !== document.documentElement) {
      if (el instanceof Element) {
        const tag = el.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
          return true;
        }
        if (el.isContentEditable) {
          return true;
        }
      }
      el = el.parentElement || el.getRootNode()?.host || null;
    }
    return false;
  }

  function shouldTranslateText(text) {
    if (!text || text.length > MAX_TEXT_LENGTH) return false;

    // Ignore pure whitespace, digits, punctuation, and symbols
    if (/^[\d\s\p{P}\p{S}]+$/u.test(text)) return false;

    // Skip text that is primarily Chinese (while preserving Japanese Kana & Korean Hangul)
    const hasKana = /[\u3040-\u30ff]/.test(text);
    const hasHangul = /[\uac00-\ud7af]/.test(text);
    const cjkCount = (text.match(/[\u4e00-\u9fff]/g) || []).length;

    if (cjkCount > 0 && !hasKana && !hasHangul) {
      const foreignWords = (text.match(/[A-Za-z\u00C0-\u024F\u0400-\u04FF]+/g) || []).length;
      if (foreignWords === 0 || cjkCount >= foreignWords) {
        return false;
      }
    }

    return true;
  }

  function detectMode(text) {
    if (text.length <= 45 && !/[.!?。！？\n]/.test(text)) {
      const words = text.split(/\s+/).filter(Boolean);
      if (words.length <= 3) {
        return "word";
      }
    }
    return "sentence";
  }

  function trimAtWordBoundary(str, maxLen, fromEnd) {
    if (str.length <= maxLen) return str;
    if (fromEnd) {
      const slice = str.slice(-maxLen);
      const firstSpace = slice.indexOf(" ");
      return firstSpace > 0 && firstSpace < 24 ? slice.slice(firstSpace + 1) : slice;
    }
    const slice = str.slice(0, maxLen);
    const lastSpace = slice.lastIndexOf(" ");
    return lastSpace > maxLen - 24 ? slice.slice(0, lastSpace) : slice;
  }

  function extractContext(range, selectedText) {
    try {
      let node = range.commonAncestorContainer;
      let el = node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
      let container = el;

      for (let depth = 0; depth < 8 && el && el !== document.body && el !== document.documentElement; depth++) {
        const len = (el.textContent || "").trim().length;
        const display = window.getComputedStyle(el).display;
        const isBlock =
          display === "block" ||
          display === "list-item" ||
          display === "table-cell" ||
          display === "flex" ||
          display === "grid" ||
          el.tagName === "P" ||
          el.tagName === "LI" ||
          el.tagName === "BLOCKQUOTE" ||
          el.tagName === "YT-FORMATTED-STRING";

        container = el;
        if (isBlock && len >= selectedText.length + 8) {
          break;
        }
        if (len > 2500) break;
        el = el.parentElement;
      }

      if (!container || (container.textContent || "").length > 4000) {
        return "";
      }

      const preRange = document.createRange();
      preRange.selectNodeContents(container);
      preRange.setEnd(range.startContainer, range.startOffset);
      const before = trimAtWordBoundary(
        preRange.toString().replace(/\s+/g, " ").trimStart(),
        CONTEXT_WINDOW_CHARS,
        true
      );

      const postRange = document.createRange();
      postRange.selectNodeContents(container);
      postRange.setStart(range.endContainer, range.endOffset);
      const after = trimAtWordBoundary(
        postRange.toString().replace(/\s+/g, " ").trimEnd(),
        CONTEXT_WINDOW_CHARS,
        false
      );

      const combined = `${before}${selectedText}${after}`.replace(/\s+/g, " ").trim();
      return combined === selectedText ? "" : combined;
    } catch {
      return "";
    }
  }

  function getSelectionRect(range, fallbackX, fallbackY) {
    const rect = range.getBoundingClientRect();
    if (rect && (rect.width > 0 || rect.height > 0)) {
      return rect;
    }
    const clientRects = range.getClientRects();
    if (clientRects && clientRects.length > 0) {
      return clientRects[0];
    }
    return {
      left: fallbackX,
      right: fallbackX,
      top: fallbackY - 16,
      bottom: fallbackY,
      width: 0,
      height: 16
    };
  }

  function ensureShadowUI() {
    if (host && shadow) return;

    host = document.createElement("div");
    host.id = "ds-translate-ext-host";
    host.style.cssText =
      "all: initial !important; position: fixed !important; inset: 0 !important; z-index: 2147483647 !important; pointer-events: none !important;";

    shadow = host.attachShadow({ mode: "open" });

    const style = document.createElement("style");
    style.textContent = `
      :host {
        all: initial;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang SC", "Microsoft YaHei", sans-serif;
      }
      * {
        box-sizing: border-box;
      }
      .ds-hidden {
        display: none !important;
      }
      .ds-icon {
        position: fixed;
        pointer-events: auto;
        width: 28px;
        height: 28px;
        border-radius: 8px;
        border: 1px solid rgba(99, 102, 241, 0.35);
        background: linear-gradient(135deg, #4d6bfe, #38bdf8);
        color: #ffffff;
        font-size: 13px;
        font-weight: 700;
        line-height: 1;
        display: flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        box-shadow: 0 4px 14px rgba(15, 23, 42, 0.28);
        transition: transform 0.12s ease, box-shadow 0.12s ease;
        user-select: none;
        padding: 0;
      }
      .ds-icon:hover {
        transform: translateY(-1px) scale(1.04);
        box-shadow: 0 6px 18px rgba(77, 107, 254, 0.42);
      }
      .ds-card {
        position: fixed;
        pointer-events: auto;
        width: max-content;
        min-width: 220px;
        max-width: min(350px, calc(100vw - 24px));
        border-radius: 12px;
        background: rgba(255, 255, 255, 0.96);
        color: #18181b;
        border: 1px solid rgba(0, 0, 0, 0.09);
        box-shadow: 0 12px 32px rgba(0, 0, 0, 0.14);
        backdrop-filter: blur(14px);
        -webkit-backdrop-filter: blur(14px);
        overflow: hidden;
        font-size: 13.5px;
        line-height: 1.55;
        animation: ds-fade-in 0.12s ease-out;
      }
      @media (prefers-color-scheme: dark) {
        .ds-card {
          background: rgba(24, 24, 27, 0.94);
          color: #f4f4f5;
          border: 1px solid rgba(255, 255, 255, 0.12);
          box-shadow: 0 14px 36px rgba(0, 0, 0, 0.5);
        }
      }
      @keyframes ds-fade-in {
        from { opacity: 0; transform: translateY(3px); }
        to { opacity: 1; transform: translateY(0); }
      }
      .ds-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 7px 10px 6px 12px;
        border-bottom: 1px solid rgba(0, 0, 0, 0.06);
      }
      @media (prefers-color-scheme: dark) {
        .ds-header {
          border-bottom-color: rgba(255, 255, 255, 0.08);
        }
      }
      .ds-title-wrap {
        display: flex;
        align-items: center;
        gap: 6px;
        min-width: 0;
        flex: 1;
      }
      .ds-dot {
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background: #4d6bfe;
        flex-shrink: 0;
      }
      .ds-dot.ds-pulse {
        animation: ds-pulse 1s infinite ease-in-out;
      }
      @keyframes ds-pulse {
        0%, 100% { opacity: 0.35; transform: scale(0.85); }
        50% { opacity: 1; transform: scale(1.15); }
      }
      .ds-word {
        font-size: 12px;
        font-weight: 600;
        color: #52525b;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      @media (prefers-color-scheme: dark) {
        .ds-word {
          color: #a1a1aa;
        }
      }
      .ds-status {
        font-size: 11px;
        color: #60a5fa;
        flex-shrink: 0;
      }
      .ds-copy-btn {
        appearance: none;
        border: none;
        background: transparent;
        color: #71717a;
        font-size: 11.5px;
        font-family: inherit;
        padding: 2px 7px;
        border-radius: 6px;
        cursor: pointer;
        flex-shrink: 0;
        transition: background 0.12s ease, color 0.12s ease;
      }
      .ds-copy-btn:hover {
        background: rgba(0, 0, 0, 0.06);
        color: #18181b;
      }
      @media (prefers-color-scheme: dark) {
        .ds-copy-btn {
          color: #a1a1aa;
        }
        .ds-copy-btn:hover {
          background: rgba(255, 255, 255, 0.1);
          color: #f4f4f5;
        }
      }
      .ds-copy-btn.ds-copied {
        color: #10b981;
      }
      .ds-body {
        padding: 9px 12px 11px;
        max-height: 240px;
        overflow-y: auto;
        white-space: pre-wrap;
        word-break: break-word;
        user-select: text;
      }
      .ds-body::-webkit-scrollbar {
        width: 5px;
      }
      .ds-body::-webkit-scrollbar-thumb {
        background: rgba(128, 128, 128, 0.35);
        border-radius: 3px;
      }
      .ds-loading {
        color: #71717a;
        font-size: 12.5px;
      }
      @media (prefers-color-scheme: dark) {
        .ds-loading {
          color: #a1a1aa;
        }
      }
      .ds-error {
        color: #ef4444;
        font-size: 12.5px;
      }
      @media (prefers-color-scheme: dark) {
        .ds-error {
          color: #f87171;
        }
      }
    `;

    iconEl = document.createElement("button");
    iconEl.type = "button";
    iconEl.className = "ds-icon ds-hidden";
    iconEl.title = "使用 DeepSeek 翻译";
    iconEl.textContent = "译";

    cardEl = document.createElement("div");
    cardEl.className = "ds-card ds-hidden";
    cardEl.setAttribute("role", "dialog");
    cardEl.setAttribute("aria-label", "DeepSeek 翻译结果");

    const headerEl = document.createElement("div");
    headerEl.className = "ds-header";

    const titleWrap = document.createElement("div");
    titleWrap.className = "ds-title-wrap";

    const dotEl = document.createElement("span");
    dotEl.className = "ds-dot";

    cardWordEl = document.createElement("span");
    cardWordEl.className = "ds-word";

    cardStatusEl = document.createElement("span");
    cardStatusEl.className = "ds-status ds-hidden";

    titleWrap.append(dotEl, cardWordEl, cardStatusEl);

    cardCopyBtn = document.createElement("button");
    cardCopyBtn.type = "button";
    cardCopyBtn.className = "ds-copy-btn";
    cardCopyBtn.textContent = "复制";

    headerEl.append(titleWrap, cardCopyBtn);

    cardBodyEl = document.createElement("div");
    cardBodyEl.className = "ds-body";

    cardEl.append(headerEl, cardBodyEl);
    shadow.append(style, iconEl, cardEl);
    (document.documentElement || document.body).appendChild(host);

    // Prevent clearing selection when clicking trigger icon
    iconEl.addEventListener("mousedown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (pendingTrigger) {
        const payload = pendingTrigger;
        hideIcon();
        startTranslation(payload);
      }
    });

    cardCopyBtn.addEventListener("click", async (e) => {
      e.stopPropagation();
      if (!activeRawResult) return;
      try {
        await navigator.clipboard.writeText(activeRawResult);
      } catch {
        // Fallback copy when clipboard API is restricted
        const ta = document.createElement("textarea");
        ta.value = activeRawResult;
        ta.style.cssText = "position:fixed;opacity:0;";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        ta.remove();
      }
      cardCopyBtn.textContent = "已复制 ✓";
      cardCopyBtn.classList.add("ds-copied");
      clearTimeout(copyResetTimer);
      copyResetTimer = setTimeout(() => {
        cardCopyBtn.textContent = "复制";
        cardCopyBtn.classList.remove("ds-copied");
      }, 1500);
    });
  }

  function recordScrollAnchor() {
    openScrollY = window.scrollY;
    openScrollX = window.scrollX;
    containerScrollStarts = new WeakMap();
  }

  function positionIcon(rect) {
    ensureShadowUI();
    iconEl.classList.remove("ds-hidden");
    const size = 28;
    const margin = 8;
    const left = Math.min(Math.max(margin, rect.right + 4), window.innerWidth - size - margin);
    const top = Math.min(Math.max(margin, rect.bottom + 4), window.innerHeight - size - margin);
    iconEl.style.left = `${Math.round(left)}px`;
    iconEl.style.top = `${Math.round(top)}px`;
    isIconVisible = true;
    recordScrollAnchor();
  }

  function positionCard(rect) {
    ensureShadowUI();
    const margin = 12;
    const gap = 8;

    cardEl.style.top = "0px";
    cardEl.style.bottom = "auto";
    cardEl.style.left = "0px";
    cardEl.classList.remove("ds-hidden");

    const cardRect = cardEl.getBoundingClientRect();
    const cardW = Math.max(cardRect.width, 220);
    const cardH = Math.max(cardRect.height, 84);

    const spaceBelow = window.innerHeight - rect.bottom - margin;
    const spaceAbove = rect.top - margin;

    if (spaceBelow >= 220 || spaceBelow >= spaceAbove) {
      const top = Math.max(margin, Math.min(rect.bottom + gap, window.innerHeight - cardH - margin));
      cardEl.style.top = `${Math.round(top)}px`;
      cardEl.style.bottom = "auto";
      const maxBodyH = Math.max(100, Math.min(240, window.innerHeight - top - margin - 42));
      cardBodyEl.style.maxHeight = `${Math.round(maxBodyH)}px`;
    } else {
      // Anchor bottom so streaming growth expands upward instead of covering the selection
      const bottom = Math.max(margin, window.innerHeight - rect.top + gap);
      cardEl.style.top = "auto";
      cardEl.style.bottom = `${Math.round(bottom)}px`;
      const maxBodyH = Math.max(100, Math.min(240, window.innerHeight - bottom - margin - 42));
      cardBodyEl.style.maxHeight = `${Math.round(maxBodyH)}px`;
    }

    const left = Math.min(Math.max(margin, rect.left), window.innerWidth - cardW - margin);
    cardEl.style.left = `${Math.round(left)}px`;

    isCardVisible = true;
    recordScrollAnchor();
  }

  function hideIcon() {
    if (iconEl) {
      iconEl.classList.add("ds-hidden");
    }
    isIconVisible = false;
    pendingTrigger = null;
  }

  function hideCard() {
    if (cardEl) {
      cardEl.classList.add("ds-hidden");
    }
    isCardVisible = false;
    setStreamingVisual(false);
    abortCurrentRequest();
  }

  function dismissAll() {
    clearTimeout(debounceTimer);
    hideIcon();
    hideCard();
  }

  function setStreamingVisual(streaming, statusText = "") {
    isStreaming = streaming;
    if (!shadow) return;
    const dot = shadow.querySelector(".ds-dot");
    if (dot) {
      dot.classList.toggle("ds-pulse", streaming);
    }
    if (cardStatusEl) {
      if (statusText) {
        cardStatusEl.textContent = statusText;
        cardStatusEl.classList.remove("ds-hidden");
      } else {
        cardStatusEl.textContent = "";
        cardStatusEl.classList.add("ds-hidden");
      }
    }
  }

  function abortCurrentRequest() {
    if (isStreaming && port) {
      try {
        port.postMessage({ type: "abort", requestId: activeRequestId });
      } catch {
        // Ignore disconnected port
      }
    }
    isStreaming = false;
  }

  function ensurePort() {
    if (port) return port;
    port = chrome.runtime.connect({ name: "ds-translate" });
    port.onDisconnect.addListener(() => {
      port = null;
      if (isStreaming) {
        setStreamingVisual(false);
      }
    });
    port.onMessage.addListener((msg) => {
      if (!msg || msg.requestId !== activeRequestId) return;

      if (msg.type === "thinking") {
        setStreamingVisual(true, "思考中...");
        return;
      }

      if (msg.type === "chunk") {
        if (!activeRawResult) {
          cardBodyEl.className = "ds-body";
          cardBodyEl.textContent = "";
        }
        setStreamingVisual(true, "");
        activeRawResult += msg.content;
        cardBodyEl.textContent = activeRawResult;
        cardCopyBtn.style.visibility = "visible";
        return;
      }

      if (msg.type === "done") {
        setStreamingVisual(false);
        if (activeRawResult && activeCacheKey) {
          saveToCache(activeCacheKey, activeRawResult);
        }
        return;
      }

      if (msg.type === "error") {
        setStreamingVisual(false);
        activeRawResult = "";
        cardCopyBtn.style.visibility = "hidden";
        cardBodyEl.className = "ds-body ds-error";
        cardBodyEl.textContent = msg.message || "翻译失败，请稍后重试";
      }
    });
    return port;
  }

  function saveToCache(key, value) {
    if (lruCache.has(key)) {
      lruCache.delete(key);
    }
    lruCache.set(key, value);
    if (lruCache.size > CACHE_LIMIT) {
      const oldestKey = lruCache.keys().next().value;
      lruCache.delete(oldestKey);
    }
  }

  function startTranslation({ text, context, mode, rect }) {
    ensureShadowUI();
    abortCurrentRequest();

    const reqId = ++requestSeq;
    activeRequestId = reqId;
    activeRawResult = "";
    cardWordEl.textContent = text;
    cardCopyBtn.textContent = "复制";
    cardCopyBtn.classList.remove("ds-copied");

    const cacheKey = `${settings.model}::${mode}::${text}::${context}`;
    activeCacheKey = cacheKey;

    if (lruCache.has(cacheKey)) {
      const cached = lruCache.get(cacheKey);
      // Refresh MRU position
      lruCache.delete(cacheKey);
      lruCache.set(cacheKey, cached);

      activeRawResult = cached;
      cardBodyEl.className = "ds-body";
      cardBodyEl.textContent = cached;
      cardCopyBtn.style.visibility = "visible";
      setStreamingVisual(false);
      positionCard(rect);
      return;
    }

    cardBodyEl.className = "ds-body ds-loading";
    cardBodyEl.textContent = "正在思考并翻译...";
    cardCopyBtn.style.visibility = "hidden";
    setStreamingVisual(true);
    positionCard(rect);

    try {
      const activePort = ensurePort();
      activePort.postMessage({
        type: "translate",
        requestId: reqId,
        text,
        context,
        mode
      });
    } catch {
      setStreamingVisual(false);
      cardBodyEl.className = "ds-body ds-error";
      cardBodyEl.textContent = "扩展上下文已更新，请刷新页面后重试";
    }
  }

  document.addEventListener("mousedown", (e) => {
    if (e.button !== 0) return;
    if (isEventInsideOurUI(e)) return;
    dismissAll();
  });

  document.addEventListener("mouseup", (e) => {
    if (e.button !== 0) return;
    if (isEventInsideOurUI(e)) return;
    if (isSiteDisabled()) return;

    if (isEditableNode(e.target) || isEditableNode(document.activeElement)) {
      return;
    }

    const clientX = e.clientX;
    const clientY = e.clientY;

    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      if (isSiteDisabled()) return;

      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return;

      if (isEditableNode(sel.anchorNode) || isEditableNode(sel.focusNode)) {
        return;
      }

      const text = sel.toString().trim().replace(/\s+/g, " ");
      if (!shouldTranslateText(text)) return;

      const range = sel.getRangeAt(0);
      const rect = getSelectionRect(range, clientX, clientY);
      const mode = detectMode(text);
      const context = extractContext(range, text);

      const triggerPayload = { text, context, mode, rect };

      if (settings.triggerMode === "icon") {
        pendingTrigger = triggerPayload;
        hideCard();
        positionIcon(rect);
      } else {
        hideIcon();
        startTranslation(triggerPayload);
      }
    }, DEBOUNCE_MS);
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && (isCardVisible || isIconVisible)) {
      dismissAll();
    }
  });

  window.addEventListener(
    "scroll",
    (e) => {
      if (!isCardVisible && !isIconVisible) return;
      if (isEventInsideOurUI(e)) return;

      if (
        Math.abs(window.scrollY - openScrollY) > SCROLL_DISMISS_PX ||
        Math.abs(window.scrollX - openScrollX) > SCROLL_DISMISS_PX
      ) {
        dismissAll();
        return;
      }

      const target = e.target;
      if (target instanceof Element && target !== document.documentElement && target !== document.body) {
        let startPos = containerScrollStarts.get(target);
        if (!startPos) {
          startPos = { top: target.scrollTop, left: target.scrollLeft };
          containerScrollStarts.set(target, startPos);
          return;
        }
        if (
          Math.abs(target.scrollTop - startPos.top) > SCROLL_DISMISS_PX ||
          Math.abs(target.scrollLeft - startPos.left) > SCROLL_DISMISS_PX
        ) {
          dismissAll();
        }
      }
    },
    { capture: true, passive: true }
  );
})();
