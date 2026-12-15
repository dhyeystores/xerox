const fs = require("fs");
const path = require("path");
const { app, safeStorage } = require("electron");

const CONFIG_PATH = path.join(app.getPath("userData"), "config.json");

function defaultSumatraPath() {
  const candidates = [
    path.join(process.resourcesPath || "", "bin", "SumatraPDF.exe"),
    path.join(__dirname, "..", "bin", "SumatraPDF.exe"),
    path.join(process.env.LOCALAPPDATA || "", "SumatraPDF", "SumatraPDF.exe"),
    "C:\\Program Files\\SumatraPDF\\SumatraPDF.exe",
  ];
  for (const p of candidates) {
    if (p && fs.existsSync(p)) return p;
  }
  return candidates[0];
}

function readConfig() {
  try {
    if (!fs.existsSync(CONFIG_PATH)) return {};
    return JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8"));
  } catch {
    return {};
  }
}

function writeConfig(data) {
  fs.mkdirSync(path.dirname(CONFIG_PATH), { recursive: true });
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(data, null, 2), "utf8");
}

function getSettings() {
  const cfg = readConfig();
  return {
    apiBase: cfg.apiBase || "https://xeroxs.vercel.app",
    shopId: cfg.shopId || "",
    shopName: cfg.shopName || "",
    downloadDir: cfg.downloadDir || path.join(app.getPath("downloads"), "PrintShop"),
    sumatraPath: cfg.sumatraPath || defaultSumatraPath(),
    defaultPrinter: cfg.defaultPrinter || "",
    soundEnabled: cfg.soundEnabled !== false,
    lastEventId: cfg.lastEventId || 0,
    realtimeTransport: cfg.realtimeTransport || "longpoll",
    relayUrl: cfg.relayUrl || "ws://localhost:8765",
    paired: Boolean(cfg.deviceKeyEnc && cfg.shopId),
  };
}

function updateSettings(patch) {
  const cfg = readConfig();
  const next = { ...cfg, ...patch };
  writeConfig(next);
  return getSettings();
}

function saveDeviceKey(plainKey) {
  const cfg = readConfig();
  if (safeStorage.isEncryptionAvailable()) {
    cfg.deviceKeyEnc = safeStorage.encryptString(plainKey).toString("base64");
  } else {
    cfg.deviceKeyEnc = Buffer.from(plainKey, "utf8").toString("base64");
    cfg.deviceKeyPlainFallback = true;
  }
  writeConfig(cfg);
}

function getDeviceKey() {
  const cfg = readConfig();
  if (!cfg.deviceKeyEnc) return "";
  const buf = Buffer.from(cfg.deviceKeyEnc, "base64");
  if (!cfg.deviceKeyPlainFallback && safeStorage.isEncryptionAvailable()) {
    return safeStorage.decryptString(buf);
  }
  return buf.toString("utf8");
}

module.exports = {
  getSettings,
  updateSettings,
  saveDeviceKey,
  getDeviceKey,
};
