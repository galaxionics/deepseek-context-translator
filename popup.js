const DEFAULT_SETTINGS = {
  apiKey: "",
  baseUrl: "https://api.deepseek.com",
  model: "deepseek-chat",
  enabled: true,
  triggerMode: "direct",
  disabledDomains: []
};

const enabledToggle = document.getElementById("enabledToggle");
const siteDisableToggle = document.getElementById("siteDisableToggle");
const currentDomainEl = document.getElementById("currentDomain");
const modeDirectBtn = document.getElementById("modeDirect");
const modeIconBtn = document.getElementById("modeIcon");
const apiKeyInput = document.getElementById("apiKeyInput");
const toggleKeyBtn = document.getElementById("toggleKeyBtn");
const baseUrlInput = document.getElementById("baseUrlInput");
const modelInput = document.getElementById("modelInput");
const saveBtn = document.getElementById("saveBtn");
const testBtn = document.getElementById("testBtn");
const statusMsg = document.getElementById("statusMsg");

let currentHostname = "";
let currentSettings = { ...DEFAULT_SETTINGS };

function setStatus(text, type = "") {
  statusMsg.textContent = text;
  statusMsg.className = type ? `status ${type}` : "status";
}

function renderTriggerMode(mode) {
  modeDirectBtn.classList.toggle("active", mode === "direct");
  modeIconBtn.classList.toggle("active", mode === "icon");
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

async function init() {
  const stored = await chrome.storage.local.get(DEFAULT_SETTINGS);
  currentSettings = {
    ...DEFAULT_SETTINGS,
    ...stored,
    disabledDomains: Array.isArray(stored.disabledDomains) ? stored.disabledDomains : []
  };

  enabledToggle.checked = Boolean(currentSettings.enabled);
  renderTriggerMode(currentSettings.triggerMode);
  apiKeyInput.value = currentSettings.apiKey || "";
  baseUrlInput.value = currentSettings.baseUrl || DEFAULT_SETTINGS.baseUrl;
  modelInput.value = currentSettings.model || DEFAULT_SETTINGS.model;

  await detectCurrentTabDomain();
}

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
  setStatus(
    siteDisableToggle.checked
      ? `已在 ${currentHostname} 禁用`
      : `已在 ${currentHostname} 恢复使用`,
    "ok"
  );
});

async function selectTriggerMode(mode) {
  currentSettings.triggerMode = mode;
  renderTriggerMode(mode);
  await chrome.storage.local.set({ triggerMode: mode });
  setStatus(mode === "direct" ? "已切换为：划词即译" : "已切换为：先出图标", "ok");
}

modeDirectBtn.addEventListener("click", () => selectTriggerMode("direct"));
modeIconBtn.addEventListener("click", () => selectTriggerMode("icon"));

toggleKeyBtn.addEventListener("click", () => {
  const isPassword = apiKeyInput.type === "password";
  apiKeyInput.type = isPassword ? "text" : "password";
  toggleKeyBtn.textContent = isPassword ? "隐藏" : "显示";
});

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
  return { apiKey, baseUrl, model };
}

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

init();
