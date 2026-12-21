const DEFAULT_SETTINGS = {
  apiKey: "",
  baseUrl: "https://api.deepseek.com",
  model: "deepseek-chat",
  enabled: true,
  triggerMode: "direct",
  disabledDomains: []
};

function buildCompletionsUrl(baseUrl) {
  const raw = (baseUrl || DEFAULT_SETTINGS.baseUrl).trim().replace(/\/+$/, "");
  const endpoint = raw.endsWith("/chat/completions") ? raw : `${raw}/chat/completions`;
  const parsed = new URL(endpoint);
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("API Base URL 必须以 https:// 或 http:// 开头");
  }
  return parsed.toString();
}

const CONTEXT_MENU_ID = "ds-translate-selection";

function isChineseDominant(text) {
  const hasKana = /[\u3040-\u30ff]/.test(text);
  const hasHangul = /[\uac00-\ud7af]/.test(text);
  const cjkCount = (text.match(/[\u4e00-\u9fff]/g) || []).length;
  if (cjkCount > 0 && !hasKana && !hasHangul) {
    const foreignWords = (text.match(/[A-Za-z\u00C0-\u024F\u0400-\u04FF]+/g) || []).length;
    if (foreignWords === 0 || cjkCount >= foreignWords) {
      return true;
    }
  }
  return false;
}

function buildMessages(text, context, mode, source = "selection") {
  const zhToEn = isChineseDominant(text);

  if (source === "manual") {
    if (mode === "word") {
      if (zhToEn) {
        const systemPrompt = [
          "你是一个精准的汉英双向词典助手。用户输入了一个中文词语或短语，请给出最自然地道的英文表达。",
          "请严格按以下极简格式回答，不要输出任何开场白、Markdown 标题或多余客套：",
          "第 1 行：最地道的英文表达（可附 1~2 个常见近义表达，用逗号分隔）",
          "第 2 行：例句：{1 句自然地道的英文例句}"
        ].join("\n");

        return [
          { role: "system", content: systemPrompt },
          { role: "user", content: `中文词/短语：${text}` }
        ];
      }

      const systemPrompt = [
        "你是一个精准的双语词典助手。用户手动输入了一个外语单词或短语进行查询。",
        "请严格按以下极简格式用简体中文回答，不要输出任何开场白、Markdown 标题或多余客套：",
        "第 1 行：[音标] 词性 · 核心中文释义（若是短语或无常用音标，可省略音标；若是变形词，可在末尾括号简注原型）",
        "第 2 行：用法：{给出 1 条简短地道的例句或常见搭配提示，并附简短中文}"
      ].join("\n");

      return [
        { role: "system", content: systemPrompt },
        { role: "user", content: `目标词/短语：${text}` }
      ];
    }

    if (zhToEn) {
      const systemPrompt = [
        "你是一个精通中文与英文的翻译助手。请将用户输入的中文翻译为自然、地道、符合母语习惯的英文。",
        "要求：",
        "1. 准确传达原意、语气与风格，避免生硬直译。",
        "2. 直接输出英文译文，不要加引号，不要输出任何前缀或多余说明。"
      ].join("\n");

      return [
        { role: "system", content: systemPrompt },
        { role: "user", content: `请翻译以下中文：\n${text}` }
      ];
    }

    const systemPrompt = [
      "你是一个精通外语与中文的翻译助手。请将用户输入的内容翻译为自然、地道的简体中文。",
      "要求：",
      "1. 准确传达原文的语气、俚语或专业含义。",
      "2. 直接输出中文译文，不要加引号，不要输出“翻译如下”等任何前缀或多余说明。"
    ].join("\n");

    return [
      { role: "system", content: systemPrompt },
      { role: "user", content: `请翻译以下内容：\n${text}` }
    ];
  }

  // Selection mode (with automatic zh -> en fallback when triggered via context menu on Chinese text)
  if (zhToEn) {
    if (mode === "word") {
      const systemPrompt = [
        "你是一个精准的汉英双向词典助手。用户选中了一个中文词语或短语，请给出最自然地道的英文表达。",
        "请严格按以下极简格式回答，不要输出任何开场白、Markdown 标题或多余客套：",
        "第 1 行：最地道的英文表达（可附 1~2 个常见近义表达，用逗号分隔）",
        "第 2 行：例句：{1 句自然地道的英文例句}"
      ].join("\n");

      return [
        { role: "system", content: systemPrompt },
        { role: "user", content: context && context !== text ? `中文词/短语：${text}\n所在上下文：${context}` : `中文词/短语：${text}` }
      ];
    }

    const systemPrompt = [
      "你是一个精通中文与英文的翻译助手。请将用户选中的中文翻译为自然、地道的英文。",
      "要求：",
      "1. 准确传达原意与语气，必要时参考所给上下文。",
      "2. 直接输出英文译文，不要加引号，不要输出任何前缀或多余说明。"
    ].join("\n");

    return [
      { role: "system", content: systemPrompt },
      { role: "user", content: context && context !== text ? `上下文参考：${context}\n\n请翻译以下中文：\n${text}` : `请翻译以下中文：\n${text}` }
    ];
  }

  if (mode === "word") {
    const systemPrompt = [
      "你是一个精准的双语词典与语境解析助手。用户正在浏览外语网页（如 YouTube 评论区、社交媒体或技术文档）并选中了一个生词或短语。",
      "请严格按以下极简格式用简体中文回答，不要输出任何开场白、Markdown 标题或多余客套：",
      "第 1 行：[音标] 词性 · 核心中文释义（若是短语或无常用音标，可省略音标；若是变形词，可在末尾括号简注原型）",
      "第 2 行：语境：{结合所给上下文，用 1~2 句话点明它在这里的具体含义、口语/俚语色彩、反讽语气或指代关系；若无上下文则省略本行}"
    ].join("\n");

    const userPrompt = context && context !== text
      ? `目标词/短语：${text}\n所在上下文：${context}`
      : `目标词/短语：${text}`;

    return [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt }
    ];
  }

  const systemPrompt = [
    "你是一个精通外语与中文的沉浸式翻译助手。请将用户选中的内容翻译为自然、地道、符合语境的简体中文。",
    "要求：",
    "1. 准确传达原文的口语风格、情绪、俚语、反讽或专业含义，必要时参考所给上下文。",
    "2. 直接输出中文译文，不要加引号，不要输出“翻译如下”等任何前缀或多余说明。"
  ].join("\n");

  const userPrompt = context && context !== text
    ? `上下文参考：${context}\n\n请翻译以下选中内容：\n${text}`
    : `请翻译以下内容：\n${text}`;

  return [
    { role: "system", content: systemPrompt },
    { role: "user", content: userPrompt }
  ];
}

function formatApiError(status, rawBody) {
  let detail = "";
  if (rawBody) {
    try {
      const parsed = JSON.parse(rawBody);
      detail = parsed?.error?.message || parsed?.message || "";
    } catch {
      detail = rawBody.slice(0, 120);
    }
  }

  switch (status) {
    case 400:
      return `请求参数有误${detail ? `：${detail}` : ""}`;
    case 401:
      return "API Key 无效或已过期，请在设置中核对";
    case 402:
      return "DeepSeek 账户余额不足，请前往开放平台充值";
    case 404:
      return "接口地址或模型名称不存在，请检查高级设置";
    case 429:
      return "请求过于频繁或触发限流，请稍后再试";
    case 500:
    case 502:
    case 503:
      return "DeepSeek 服务暂时繁忙，请稍后重试";
    default:
      return `请求失败（HTTP ${status}）${detail ? `：${detail}` : ""}`;
  }
}

function buildRequestBody(model, messages, stream) {
  const modelName = (model || DEFAULT_SETTINGS.model).trim();
  const body = {
    model: modelName,
    messages,
    stream,
    max_tokens: 1024
  };
  // deepseek-reasoner does not use temperature the same way and may reject/ignore it
  if (!modelName.toLowerCase().includes("reasoner")) {
    body.temperature = 0.3;
  }
  return body;
}

function safePost(port, payload) {
  try {
    port.postMessage(payload);
  } catch {
    // Port already disconnected by tab navigation or closure
  }
}

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "ds-translate") return;

  let activeController = null;
  let activeRequestId = null;

  const abortActive = () => {
    if (activeController) {
      activeController.abort();
      activeController = null;
    }
  };

  port.onDisconnect.addListener(() => {
    abortActive();
  });

  port.onMessage.addListener(async (msg) => {
    if (!msg) return;

    if (msg.type === "abort") {
      if (!msg.requestId || msg.requestId === activeRequestId) {
        abortActive();
      }
      return;
    }

    if (msg.type !== "translate") return;

    abortActive();

    const { requestId, text, context, mode, source } = msg;
    activeRequestId = requestId;
    const controller = new AbortController();
    activeController = controller;

    // Abort if initial response headers stall beyond 25s
    const timeoutId = setTimeout(() => controller.abort(new Error("TIMEOUT")), 25000);

    try {
      const settings = await chrome.storage.local.get(DEFAULT_SETTINGS);
      const apiKey = (settings.apiKey || "").trim();
      if (!apiKey) {
        clearTimeout(timeoutId);
        safePost(port, {
          type: "error",
          requestId,
          code: "NO_API_KEY",
          message: "尚未配置 DeepSeek API Key，请点击右上角扩展图标（或按 Alt+T）前往「设置」填写"
        });
        return;
      }

      const url = buildCompletionsUrl(settings.baseUrl);
      const model = (settings.model || DEFAULT_SETTINGS.model).trim();
      const messages = buildMessages(text, context, mode, source || "selection");

      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${apiKey}`
        },
        body: JSON.stringify(buildRequestBody(model, messages, true)),
        signal: controller.signal
      });

      clearTimeout(timeoutId);

      if (!response.ok) {
        const errText = await response.text().catch(() => "");
        safePost(port, {
          type: "error",
          requestId,
          message: formatApiError(response.status, errText)
        });
        return;
      }

      if (!response.body) {
        safePost(port, {
          type: "error",
          requestId,
          message: "响应流不可用，请重试"
        });
        return;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder("utf-8");
      let buffer = "";
      let hasContent = false;

      const processLine = (rawLine) => {
        const line = rawLine.trim();
        if (!line || line.startsWith(":") || !line.startsWith("data:")) return false;
        const payload = line.slice(5).trim();
        if (payload === "[DONE]") return true;

        try {
          const json = JSON.parse(payload);
          const delta = json?.choices?.[0]?.delta;
          if (delta?.content) {
            hasContent = true;
            safePost(port, { type: "chunk", requestId, content: delta.content });
          } else if (!hasContent && delta?.reasoning_content) {
            safePost(port, { type: "thinking", requestId });
          }
        } catch {
          // Skip malformed partial chunk
        }
        return false;
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (activeController !== controller) return;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() ?? "";

        for (const line of lines) {
          if (processLine(line)) {
            safePost(port, { type: "done", requestId });
            return;
          }
        }
      }

      if (activeController !== controller) return;
      if (buffer.trim()) {
        processLine(buffer);
      }
      safePost(port, { type: "done", requestId });
    } catch (err) {
      clearTimeout(timeoutId);
      if (controller.signal.aborted) {
        if (controller.signal.reason?.message === "TIMEOUT") {
          safePost(port, {
            type: "error",
            requestId,
            message: "连接 DeepSeek 超时，请检查网络或代理设置"
          });
        }
        return;
      }
      safePost(port, {
        type: "error",
        requestId,
        message: err?.message || "网络请求异常，请检查网络连接或 API 地址授权"
      });
    } finally {
      if (activeController === controller) {
        activeController = null;
      }
    }
  });
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== "testConnection") return false;

  (async () => {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 15000);
    try {
      const apiKey = (message.apiKey || "").trim();
      if (!apiKey) {
        sendResponse({ ok: false, error: "请先输入 API Key" });
        return;
      }
      const url = buildCompletionsUrl(message.baseUrl);
      const model = (message.model || DEFAULT_SETTINGS.model).trim();

      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${apiKey}`
        },
        body: JSON.stringify(
          buildRequestBody(model, [{ role: "user", content: "Hi" }], false)
        ),
        signal: controller.signal
      });

      if (!response.ok) {
        const errText = await response.text().catch(() => "");
        sendResponse({ ok: false, error: formatApiError(response.status, errText) });
        return;
      }

      const data = await response.json().catch(() => null);
      sendResponse({ ok: true, model: data?.model || model });
    } catch (err) {
      const msg = err?.name === "AbortError"
        ? "连接超时，请检查网络或 API 地址"
        : (err?.message || "连接失败，请检查网络或接口权限");
      sendResponse({ ok: false, error: msg });
    } finally {
      clearTimeout(timeoutId);
    }
  })();

  return true;
});

function setupContextMenu() {
  if (!chrome.contextMenus) return;
  chrome.contextMenus.removeAll(() => {
    void chrome.runtime.lastError;
    chrome.contextMenus.create(
      {
        id: CONTEXT_MENU_ID,
        title: '使用 DeepSeek 翻译 "%s"',
        contexts: ["selection"]
      },
      () => {
        void chrome.runtime.lastError;
      }
    );
  });
}

chrome.runtime.onInstalled.addListener(() => {
  setupContextMenu();
});

chrome.contextMenus?.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== CONTEXT_MENU_ID) return;
  const text = (info.selectionText || "").trim().replace(/\s+/g, " ");
  if (!text) return;

  if (typeof tab?.id === "number") {
    try {
      await chrome.tabs.sendMessage(tab.id, {
        type: "contextMenuTranslate",
        text
      });
      return;
    } catch {
      // Fallback to popup on PDF viewer, chrome:// pages, or tabs without content script
    }
  }

  try {
    await chrome.storage.local.set({
      pendingPopupText: { text, timestamp: Date.now() }
    });
    if (chrome.action?.openPopup) {
      await chrome.action.openPopup();
    }
  } catch {
    // Ignore if openPopup is unavailable or blocked
  }
});
