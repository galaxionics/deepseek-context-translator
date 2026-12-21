const DEFAULT_SETTINGS = {
  apiKey: "",
  baseUrl: "https://api.deepseek.com",
  model: "deepseek-chat",
  enabled: true,
  triggerMode: "direct",
  disabledDomains: []
};

const MAX_HISTORY = 15;
const PENDING_TTL_MS = 10000;

// Header & Tabs
const enabledToggle = document.getElementById("enabledToggle");
const tabTranslate = document.getElementById("tabTranslate");
const tabSettings = document.getElementById("tabSettings");
const panelTranslate = document.getElementById("panelTranslate");
const panelSettings = document.getElementById("panelSettings");

// Translate tab
const apiKeyNotice = document.getElementById("apiKeyNotice");
const goSettingsBtn = document.getElementById("goSettingsBtn");
const manualInput = document.getElementById("manualInput");
const dirBadge = document.getElementById("dirBadge");
const clearInputBtn = document.getElementById("clearInputBtn");
const translateBtn = document.getElementById("translateBtn");
const resultCard = document.getElementById("resultCard");
const resultDot = document.getElementById("resultDot");
const resultLabel = document.getElementById("resultLabel");
const speakResultBtn = document.getElementById("speakResultBtn");
const retranslateBtn = document.getElementById("retranslateBtn");
const copyResultBtn = document.getElementById("copyResultBtn");
const resultBody = document.getElementById("resultBody");
const clearHistoryBtn = document.getElementById("clearHistoryBtn");
const historyEmpty = document.getElementById("historyEmpty");
const historyList = document.getElementById("historyList");

// Settings tab
const siteDisableToggle = document.getElementById("siteDisableToggle");
const currentDomainEl = document.getElementById("currentDomain");
const clearDomainsBtn = document.getElementById("clearDomainsBtn");
const domainsEmpty = document.getElementById("domainsEmpty");
const disabledDomainsList = document.getElementById("disabledDomainsList");
const modeDirectBtn = document.getElementById("modeDirect");
const modeIconBtn = document.getElementById("modeIcon");
const apiKeyInput = document.getElementById("apiKeyInput");
const toggleKeyBtn = document.getElementById("toggleKeyBtn");
const baseUrlInput = document.getElementById("baseUrlInput");
const modelInput = document.getElementById("modelInput");
const saveBtn = document.getElementById("saveBtn");
const testBtn = document.getElementById("testBtn");
const statusMsg = document.getElementById("statusMsg");
const openShortcutsBtn = document.getElementById("openShortcutsBtn");

let currentHostname = "";
let currentSettings = { ...DEFAULT_SETTINGS };
let historyItems = [];

let port = null;
let requestSeq = 0;
let activeRequestId = 0;
let isStreaming = false;
let activeQueryText = "";
let activeQueryMode = "word";
let activeQueryZhToEn = false;
let activeRawResult = "";
let isSpeaking = false;
let copyResetTimer = null;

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

function detectMode(text) {
  if (/[.!?。！？\n]/.test(text)) {
    return "sentence";
  }
  if (isChineseDominant(text)) {
    return text.length <= 8 ? "word" : "sentence";
  }
  if (text.length <= 45) {
    const words = text.split(/\s+/).filter(Boolean);
    if (words.length <= 3) {
      return "word";
    }
  }
  return "sentence";
}

function detectSpeechLang(text) {
  if (/[\u3040-\u30ff]/.test(text)) return "ja-JP";
  if (/[\uac00-\ud7af]/.test(text)) return "ko-KR";
  if (isChineseDominant(text)) return "zh-CN";
  return "en-US";
}

function setStatus(text, type = "") {
  statusMsg.textContent = text;
  statusMsg.className = type ? `status ${type}` : "status";
}

function updateApiKeyNotice() {
  const hasKey = Boolean((currentSettings.apiKey || "").trim());
  apiKeyNotice.classList.toggle("hidden", hasKey);
}

function switchTab(tab, focusTarget = null) {
  const isTranslate = tab === "translate";
  tabTranslate.classList.toggle("active", isTranslate);
  tabTranslate.setAttribute("aria-selected", String(isTranslate));
  tabSettings.classList.toggle("active", !isTranslate);
  tabSettings.setAttribute("aria-selected", String(!isTranslate));
  panelTranslate.classList.toggle("hidden", !isTranslate);
  panelSettings.classList.toggle("hidden", isTranslate);

  if (focusTarget) {
    focusTarget.focus();
  } else if (isTranslate) {
    manualInput.focus();
  }
}

function updateInputMeta() {
  const raw = manualInput.value.trim();
  clearInputBtn.classList.toggle("hidden", manualInput.value.length === 0);
  if (!raw) {
    dirBadge.textContent = "自动互译 · 外 ↔ 中";
    return;
  }
  const zhToEn = isChineseDominant(raw);
  const mode = detectMode(raw);
  const dirText = zhToEn ? "中 → 英" : "外 → 中";
  const modeText = mode === "word" ? "词典" : "译文";
  dirBadge.textContent = `${dirText} · ${modeText}`;
}

function setTranslateButtonState(streaming) {
  isStreaming = streaming;
  if (streaming) {
    translateBtn.textContent = "停止";
    translateBtn.classList.remove("btn-primary");
    translateBtn.classList.add("btn-danger");
  } else {
    translateBtn.textContent = "翻译";
    translateBtn.classList.remove("btn-danger");
    translateBtn.classList.add("btn-primary");
  }
}

function setResultVisual(streaming, labelText) {
  resultDot.classList.toggle("ds-pulse", streaming);
  if (labelText) {
    resultLabel.textContent = labelText;
  }
}

function updateResultActions({ canSpeak = false, canRetranslate = false, canCopy = false, retryText = "重译" } = {}) {
  speakResultBtn.classList.toggle("hidden", !canSpeak);
  retranslateBtn.classList.toggle("hidden", !canRetranslate);
  retranslateBtn.textContent = retryText;
  copyResultBtn.classList.toggle("hidden", !canCopy);
}

function stopSpeaking() {
  if ("speechSynthesis" in window) {
    window.speechSynthesis.cancel();
  }
  isSpeaking = false;
  speakResultBtn.textContent = "朗读";
  speakResultBtn.classList.remove("active");
}

function toggleSpeakResult() {
  if (!("speechSynthesis" in window)) return;
  if (isSpeaking) {
    stopSpeaking();
    return;
  }

  let speakText = "";
  let speakLang = "en-US";
  if (activeQueryZhToEn) {
    if (!activeRawResult) return;
    if (activeQueryMode === "word") {
      // Speak only the English expression line, avoiding Chinese labels like "例句："
      speakText = activeRawResult.split(/\r?\n/)[0].replace(/（.*?）|\(.*?\)/g, "").trim();
    } else {
      speakText = activeRawResult.trim();
    }
    speakLang = "en-US";
  } else {
    speakText = activeQueryText.trim();
    speakLang = detectSpeechLang(speakText);
  }

  if (!speakText) return;

  stopSpeaking();
  const utterance = new SpeechSynthesisUtterance(speakText);
  utterance.lang = speakLang;
  utterance.rate = 0.95;

  isSpeaking = true;
  speakResultBtn.textContent = "停止";
  speakResultBtn.classList.add("active");

  utterance.onend = () => {
    isSpeaking = false;
    speakResultBtn.textContent = "朗读";
    speakResultBtn.classList.remove("active");
  };
  utterance.onerror = () => {
    isSpeaking = false;
    speakResultBtn.textContent = "朗读";
    speakResultBtn.classList.remove("active");
  };

  window.speechSynthesis.speak(utterance);
}

function abortCurrentRequest({ keepPartial = false } = {}) {
  const wasStreaming = isStreaming;
  if (isStreaming && port) {
    try {
      port.postMessage({ type: "abort", requestId: activeRequestId });
    } catch {
      // Ignore disconnected port
    }
  }
  setTranslateButtonState(false);
  if (wasStreaming && keepPartial) {
    setResultVisual(false, "已停止");
    const hasResult = Boolean(activeRawResult);
    updateResultActions({
      canSpeak: Boolean(activeQueryText && (!activeQueryZhToEn || hasResult)),
      canRetranslate: Boolean(activeQueryText),
      canCopy: hasResult,
      retryText: "重译"
    });
  }
}

function ensurePort() {
  if (port) return port;
  port = chrome.runtime.connect({ name: "ds-translate" });
  port.onDisconnect.addListener(() => {
    port = null;
    if (isStreaming) {
      setTranslateButtonState(false);
      setResultVisual(false, activeRawResult ? "连接中断" : "请求中断");
      updateResultActions({
        canSpeak: Boolean(activeQueryText && (!activeQueryZhToEn || activeRawResult)),
        canRetranslate: Boolean(activeQueryText),
        canCopy: Boolean(activeRawResult),
        retryText: "重试"
      });
    }
  });

  port.onMessage.addListener((msg) => {
    if (!msg || msg.requestId !== activeRequestId) return;

    if (msg.type === "thinking") {
      setResultVisual(true, "思考中...");
      return;
    }

    if (msg.type === "chunk") {
      if (!activeRawResult) {
        resultBody.className = "result-body";
        resultBody.textContent = "";
      }
      activeRawResult += msg.content;
      resultBody.textContent = activeRawResult;
      const modeTag = activeQueryMode === "word" ? "词典" : "译文";
      setResultVisual(true, `${activeQueryZhToEn ? "中 → 英" : "外 → 中"} · ${modeTag}`);
      updateResultActions({
        canSpeak: Boolean(!activeQueryZhToEn && activeQueryText),
        canRetranslate: false,
        canCopy: true
      });
      return;
    }

    if (msg.type === "done") {
      setTranslateButtonState(false);
      const modeTag = activeQueryMode === "word" ? "词典" : "译文";
      setResultVisual(false, `${activeQueryZhToEn ? "中 → 英" : "外 → 中"} · ${modeTag}`);
      const hasResult = Boolean(activeRawResult.trim());
      updateResultActions({
        canSpeak: hasResult || Boolean(!activeQueryZhToEn && activeQueryText),
        canRetranslate: Boolean(activeQueryText),
        canCopy: hasResult,
        retryText: "重译"
      });
      if (hasResult) {
        saveHistoryItem({
          text: activeQueryText,
          result: activeRawResult.trim(),
          mode: activeQueryMode,
          zhToEn: activeQueryZhToEn,
          model: currentSettings.model || DEFAULT_SETTINGS.model,
          ts: Date.now()
        });
      }
      return;
    }

    if (msg.type === "error") {
      setTranslateButtonState(false);
      activeRawResult = "";
      setResultVisual(false, "翻译失败");
      resultBody.className = "result-body error";
      resultBody.textContent = msg.message || "翻译失败，请稍后重试";
      updateResultActions({
        canSpeak: Boolean(!activeQueryZhToEn && activeQueryText),
        canRetranslate: Boolean(activeQueryText),
        canCopy: false,
        retryText: "重试"
      });
      if (msg.code === "NO_API_KEY") {
        apiKeyNotice.classList.remove("hidden");
      }
    }
  });

  return port;
}

function startTranslation(rawText) {
  const text = (rawText || "").trim();
  if (!text) return;

  stopSpeaking();
  abortCurrentRequest();

  const reqId = ++requestSeq;
  activeRequestId = reqId;
  activeQueryText = text;
  activeQueryMode = detectMode(text);
  activeQueryZhToEn = isChineseDominant(text);
  activeRawResult = "";

  copyResultBtn.textContent = "复制";
  copyResultBtn.classList.remove("copied");

  resultCard.classList.remove("hidden");
  resultBody.className = "result-body loading";
  resultBody.textContent = "正在思考并翻译...";
  setResultVisual(true, `${activeQueryZhToEn ? "中 → 英" : "外 → 中"} · ${activeQueryMode === "word" ? "词典" : "译文"}`);
  setTranslateButtonState(true);
  updateResultActions({
    canSpeak: !activeQueryZhToEn,
    canRetranslate: false,
    canCopy: false
  });

  try {
    const activePort = ensurePort();
    activePort.postMessage({
      type: "translate",
      requestId: reqId,
      text,
      context: "",
      mode: activeQueryMode,
      source: "manual"
    });
  } catch {
    setTranslateButtonState(false);
    setResultVisual(false, "连接失败");
    resultBody.className = "result-body error";
    resultBody.textContent = "无法连接后台服务，请重新打开弹窗后重试";
    updateResultActions({
      canSpeak: !activeQueryZhToEn,
      canRetranslate: true,
      canCopy: false,
      retryText: "重试"
    });
  }
}

async function saveHistoryItem(entry) {
  const deduped = historyItems.filter((item) => item.text !== entry.text);
  historyItems = [entry, ...deduped].slice(0, MAX_HISTORY);
  renderHistory();
  await chrome.storage.local.set({ translationHistory: historyItems });
}

async function removeHistoryItem(text) {
  historyItems = historyItems.filter((item) => item.text !== text);
  renderHistory();
  await chrome.storage.local.set({ translationHistory: historyItems });
}

async function clearHistory() {
  historyItems = [];
  renderHistory();
  await chrome.storage.local.set({ translationHistory: [] });
}

function showHistoryEntry(item) {
  stopSpeaking();
  abortCurrentRequest();

  activeQueryText = item.text;
  activeQueryMode = item.mode || detectMode(item.text);
  activeQueryZhToEn = typeof item.zhToEn === "boolean" ? item.zhToEn : isChineseDominant(item.text);
  activeRawResult = item.result || "";

  manualInput.value = item.text;
  updateInputMeta();

  copyResultBtn.textContent = "复制";
  copyResultBtn.classList.remove("copied");

  resultCard.classList.remove("hidden");
  resultBody.className = "result-body";
  resultBody.textContent = activeRawResult;
  const modeTag = activeQueryMode === "word" ? "词典" : "译文";
  setResultVisual(false, `${activeQueryZhToEn ? "中 → 英" : "外 → 中"} · ${modeTag} · 历史`);
  updateResultActions({
    canSpeak: Boolean(activeRawResult || !activeQueryZhToEn),
    canRetranslate: true,
    canCopy: Boolean(activeRawResult),
    retryText: "重译"
  });
}

function renderHistory() {
  const hasItems = historyItems.length > 0;
  clearHistoryBtn.classList.toggle("hidden", !hasItems);
  historyEmpty.classList.toggle("hidden", hasItems);
  historyList.classList.toggle("hidden", !hasItems);

  historyList.textContent = "";
  if (!hasItems) return;

  for (const item of historyItems) {
    const li = document.createElement("li");
    li.className = "history-item";
    li.title = "点击回显译文";

    const content = document.createElement("div");
    content.className = "history-item-content";

    const src = document.createElement("span");
    src.className = "history-src";
    src.textContent = item.text;

    const dst = document.createElement("span");
    dst.className = "history-dst";
    dst.textContent = (item.result || "").replace(/\s+/g, " ").trim();

    content.append(src, dst);

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "history-del";
    delBtn.title = "删除该条记录";
    delBtn.setAttribute("aria-label", "删除该条记录");
    delBtn.textContent = "×";
    delBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      removeHistoryItem(item.text);
    });

    li.append(content, delBtn);
    li.addEventListener("click", () => showHistoryEntry(item));
    historyList.appendChild(li);
  }
}

function renderTriggerMode(mode) {
  modeDirectBtn.classList.toggle("active", mode === "direct");
  modeIconBtn.classList.toggle("active", mode === "icon");
}

function renderDisabledDomains() {
  const list = Array.isArray(currentSettings.disabledDomains)
    ? currentSettings.disabledDomains
    : [];
  const hasItems = list.length > 0;

  clearDomainsBtn.classList.toggle("hidden", !hasItems);
  domainsEmpty.classList.toggle("hidden", hasItems);
  disabledDomainsList.classList.toggle("hidden", !hasItems);

  disabledDomainsList.textContent = "";
  for (const domain of list) {
    const chip = document.createElement("span");
    chip.className = "domain-chip";

    const name = document.createElement("span");
    name.className = "domain-chip-name";
    name.textContent = domain;
    name.title = domain;

    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "domain-chip-remove";
    removeBtn.title = `移除 ${domain}`;
    removeBtn.setAttribute("aria-label", `移除 ${domain}`);
    removeBtn.textContent = "×";
    removeBtn.addEventListener("click", () => removeDisabledDomain(domain));

    chip.append(name, removeBtn);
    disabledDomainsList.appendChild(chip);
  }

  if (currentHostname) {
    siteDisableToggle.checked = list.includes(currentHostname);
  }
}

async function removeDisabledDomain(domain) {
  currentSettings.disabledDomains = currentSettings.disabledDomains.filter((d) => d !== domain);
  await chrome.storage.local.set({ disabledDomains: currentSettings.disabledDomains });
  renderDisabledDomains();
  setStatus(`已在 ${domain} 恢复使用`, "ok");
}

function normalizeBaseUrl(raw) {
  const cleaned = (raw || "").trim().replace(/\/+$/, "");
  return cleaned || DEFAULT_SETTINGS.baseUrl;
}

async function ensureHostPermission(baseUrl) {
  let parsed;
  try {
    parsed = new URL(baseUrl);
  } catch {
    throw new Error("API Base URL 格式无效");
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("API Base URL 必须以 https:// 或 http:// 开头");
  }
  const originPattern = `${parsed.origin}/*`;
  if (originPattern === "https://api.deepseek.com/*") {
    return true;
  }
  const hasPerm = await chrome.permissions.contains({ origins: [originPattern] });
  if (hasPerm) return true;
  const granted = await chrome.permissions.request({ origins: [originPattern] });
  if (!granted) {
    throw new Error(`未授予 ${parsed.origin} 的网络请求权限`);
  }
  return true;
}

async function detectCurrentTabDomain() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.url) {
      currentDomainEl.textContent = "无法识别当前页面";
      siteDisableToggle.disabled = true;
      return;
    }
    const url = new URL(tab.url);
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      currentDomainEl.textContent = "系统页面（扩展默认不注入）";
      siteDisableToggle.disabled = true;
      return;
    }
    currentHostname = url.hostname;
    currentDomainEl.textContent = currentHostname;
    siteDisableToggle.disabled = false;
    siteDisableToggle.checked = currentSettings.disabledDomains.includes(currentHostname);
  } catch {
    currentDomainEl.textContent = "无法获取当前域名";
    siteDisableToggle.disabled = true;
  }
}

async function saveConfig() {
  const apiKey = apiKeyInput.value.trim();
  const baseUrl = normalizeBaseUrl(baseUrlInput.value);
  const model = modelInput.value.trim() || DEFAULT_SETTINGS.model;

  await ensureHostPermission(baseUrl);

  baseUrlInput.value = baseUrl;
  modelInput.value = model;
  currentSettings.apiKey = apiKey;
  currentSettings.baseUrl = baseUrl;
  currentSettings.model = model;

  await chrome.storage.local.set({ apiKey, baseUrl, model });
  updateApiKeyNotice();
  return { apiKey, baseUrl, model };
}

async function selectTriggerMode(mode) {
  currentSettings.triggerMode = mode;
  renderTriggerMode(mode);
  await chrome.storage.local.set({ triggerMode: mode });
  setStatus(mode === "direct" ? "已切换为：划词即译" : "已切换为：先出图标", "ok");
}

// Event bindings
tabTranslate.addEventListener("click", () => switchTab("translate"));
tabSettings.addEventListener("click", () => switchTab("settings"));
goSettingsBtn.addEventListener("click", () => switchTab("settings", apiKeyInput));

manualInput.addEventListener("input", updateInputMeta);
manualInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
    e.preventDefault();
    startTranslation(manualInput.value);
  }
});

clearInputBtn.addEventListener("click", () => {
  manualInput.value = "";
  updateInputMeta();
  manualInput.focus();
});

translateBtn.addEventListener("click", () => {
  if (isStreaming) {
    abortCurrentRequest({ keepPartial: true });
    return;
  }
  startTranslation(manualInput.value);
});

speakResultBtn.addEventListener("click", toggleSpeakResult);

retranslateBtn.addEventListener("click", () => {
  if (!activeQueryText) return;
  manualInput.value = activeQueryText;
  updateInputMeta();
  startTranslation(activeQueryText);
});

copyResultBtn.addEventListener("click", async () => {
  if (!activeRawResult) return;
  try {
    await navigator.clipboard.writeText(activeRawResult);
  } catch {
    const ta = document.createElement("textarea");
    ta.value = activeRawResult;
    ta.style.cssText = "position:fixed;opacity:0;";
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
  }
  copyResultBtn.textContent = "已复制 ✓";
  copyResultBtn.classList.add("copied");
  clearTimeout(copyResetTimer);
  copyResetTimer = setTimeout(() => {
    copyResultBtn.textContent = "复制";
    copyResultBtn.classList.remove("copied");
  }, 1500);
});

clearHistoryBtn.addEventListener("click", clearHistory);

enabledToggle.addEventListener("change", async () => {
  currentSettings.enabled = enabledToggle.checked;
  await chrome.storage.local.set({ enabled: currentSettings.enabled });
  setStatus(currentSettings.enabled ? "已开启划词翻译" : "已全局暂停划词翻译", "ok");
});

siteDisableToggle.addEventListener("change", async () => {
  if (!currentHostname) return;
  const set = new Set(currentSettings.disabledDomains);
  if (siteDisableToggle.checked) {
    set.add(currentHostname);
  } else {
    set.delete(currentHostname);
  }
  currentSettings.disabledDomains = Array.from(set);
  await chrome.storage.local.set({ disabledDomains: currentSettings.disabledDomains });
  renderDisabledDomains();
  setStatus(
    siteDisableToggle.checked
      ? `已在 ${currentHostname} 禁用`
      : `已在 ${currentHostname} 恢复使用`,
    "ok"
  );
});

clearDomainsBtn.addEventListener("click", async () => {
  currentSettings.disabledDomains = [];
  await chrome.storage.local.set({ disabledDomains: [] });
  renderDisabledDomains();
  setStatus("已清空全部禁用网站", "ok");
});

modeDirectBtn.addEventListener("click", () => selectTriggerMode("direct"));
modeIconBtn.addEventListener("click", () => selectTriggerMode("icon"));

toggleKeyBtn.addEventListener("click", () => {
  const isPassword = apiKeyInput.type === "password";
  apiKeyInput.type = isPassword ? "text" : "password";
  toggleKeyBtn.textContent = isPassword ? "隐藏" : "显示";
});

saveBtn.addEventListener("click", async () => {
  try {
    await saveConfig();
    setStatus("配置已保存", "ok");
  } catch (err) {
    setStatus(err?.message || "保存失败", "err");
  }
});

testBtn.addEventListener("click", async () => {
  testBtn.disabled = true;
  saveBtn.disabled = true;
  setStatus("正在保存并测试连接...");
  try {
    const config = await saveConfig();
    const res = await chrome.runtime.sendMessage({
      type: "testConnection",
      ...config
    });
    if (res?.ok) {
      setStatus(`连接成功！当前模型：${res.model}`, "ok");
    } else {
      setStatus(res?.error || "连接失败", "err");
    }
  } catch (err) {
    setStatus(err?.message || "测试失败", "err");
  } finally {
    testBtn.disabled = false;
    saveBtn.disabled = false;
  }
});

openShortcutsBtn.addEventListener("click", () => {
  chrome.tabs.create({ url: "chrome://extensions/shortcuts" });
});

window.addEventListener("pagehide", () => {
  stopSpeaking();
  abortCurrentRequest();
  if (port) {
    try {
      port.disconnect();
    } catch {
      // Ignore
    }
    port = null;
  }
});

async function init() {
  const stored = await chrome.storage.local.get({
    ...DEFAULT_SETTINGS,
    translationHistory: [],
    pendingPopupText: null
  });

  currentSettings = {
    ...DEFAULT_SETTINGS,
    apiKey: stored.apiKey || "",
    baseUrl: stored.baseUrl || DEFAULT_SETTINGS.baseUrl,
    model: stored.model || DEFAULT_SETTINGS.model,
    enabled: Boolean(stored.enabled),
    triggerMode: stored.triggerMode || "direct",
    disabledDomains: Array.isArray(stored.disabledDomains) ? stored.disabledDomains : []
  };

  historyItems = Array.isArray(stored.translationHistory)
    ? stored.translationHistory.slice(0, MAX_HISTORY)
    : [];

  enabledToggle.checked = currentSettings.enabled;
  renderTriggerMode(currentSettings.triggerMode);
  apiKeyInput.value = currentSettings.apiKey;
  baseUrlInput.value = currentSettings.baseUrl;
  modelInput.value = currentSettings.model;
  updateApiKeyNotice();
  renderHistory();
  renderDisabledDomains();
  updateInputMeta();

  await detectCurrentTabDomain();

  // Pick up fallback text from right-click menu on PDF/system pages
  const pending = stored.pendingPopupText;
  if (pending?.text && Date.now() - Number(pending.timestamp || 0) <= PENDING_TTL_MS) {
    await chrome.storage.local.remove("pendingPopupText");
    switchTab("translate");
    manualInput.value = pending.text;
    updateInputMeta();
    startTranslation(pending.text);
  } else {
    if (pending) {
      chrome.storage.local.remove("pendingPopupText");
    }
    switchTab("translate");
  }
}

init();
