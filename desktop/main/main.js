const fs = require("fs");
const path = require("path");
const { app, BrowserWindow, ipcMain, Notification, dialog, shell } = require("electron");
const store = require("./store");
const ApiClient = require("./apiClient");
const { downloadJobFiles, saveP2PFile } = require("./downloader");
const printing = require("./printing");
const LongPollTransport = require("../realtime/longpoll");
const WebSocketTransport = require("../realtime/websocket");

let mainWindow = null;
let transport = null;
const downloadedPaths = {}; // { [job_id]: { [file_id]: { ok, localPath, error } } }

const apiClient = new ApiClient(
  () => store.getSettings().apiBase,
  () => store.getDeviceKey()
);

function sendToRenderer(channel, data) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, data);
  }
}

async function handleNewJobDownload(job) {
  const settings = store.getSettings();
  const results = await downloadJobFiles(job, settings.downloadDir);
  downloadedPaths[job.job_id] = {};
  for (const r of results) {
    downloadedPaths[job.job_id][r.file_id] = r;
  }
  sendToRenderer("jobs:downloaded", { jobId: job.job_id, files: downloadedPaths[job.job_id] });
}

function startTransport() {
  if (transport) transport.stop();
  const settings = store.getSettings();
  if (!settings.paired) return;

  if (settings.realtimeTransport === "websocket" && settings.relayUrl) {
    transport = new WebSocketTransport(
      settings.relayUrl,
      settings.shopId,
      apiClient,
      () => store.getSettings().lastEventId,
      (id) => store.updateSettings({ lastEventId: id })
    );
  } else {
    transport = new LongPollTransport(
      apiClient,
      () => store.getSettings().lastEventId,
      (id) => store.updateSettings({ lastEventId: id })
    );
  }

  transport.on("offline", (reason) => {
    sendToRenderer("realtime:connection", { online: false, reason });
  });

  transport.on("online", async () => {
    sendToRenderer("realtime:connection", { online: true });
    sendToRenderer("realtime:event", { type: "sync_required" });
  });

  transport.on("event", async (ev) => {
    if (ev.type === "p2p_offer") {
      try {
        const data = await apiClient.getP2POffer(ev.job_id);
        sendToRenderer("p2p:offer", data);
      } catch {
        // ignore expired/missing p2p session
      }
      return;
    }
    if (ev.type === "new_job") {
      if (store.getSettings().soundEnabled && Notification.isSupported()) {
        new Notification({
          title: "New Print Job",
          body: "A new customer print job arrived.",
        }).show();
      }
    }
    sendToRenderer("realtime:event", ev);
  });

  transport.start();
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1180,
    height: 780,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.loadFile(path.join(__dirname, "..", "renderer", "index.html"));
}

app.whenReady().then(() => {
  createWindow();
  startTransport();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (transport) transport.stop();
  if (process.platform !== "darwin") app.quit();
});

ipcMain.handle("app:get-state", async () => {
  const settings = store.getSettings();
  let shop = null;
  if (settings.paired) {
    try {
      shop = await apiClient.getShop(settings.shopId);
    } catch {
      shop = null;
    }
  }
  const capabilities = await printing.detectCapabilities(settings);
  return { settings, shop, capabilities, downloadedPaths };
});

ipcMain.handle("app:pair", async (_e, { apiBase, shopId, pairingCode }) => {
  store.updateSettings({ apiBase });
  const res = await apiClient.pair(shopId.trim(), pairingCode.trim());
  store.saveDeviceKey(res.device_key);
  store.updateSettings({
    shopId: res.shop.shop_id,
    shopName: res.shop.name,
    lastEventId: 0,
  });
  startTransport();
  return res;
});

ipcMain.handle("app:save-settings", async (_e, patch) => {
  const prev = store.getSettings();
  const next = store.updateSettings(patch);
  if (
    prev.realtimeTransport !== next.realtimeTransport ||
    prev.relayUrl !== next.relayUrl
  ) {
    startTransport();
  }
  return next;
});

ipcMain.handle("app:list-printers", async () => {
  return printing.listPrinters();
});

ipcMain.handle("jobs:list", async () => {
  const res = await apiClient.listJobs("active");
  for (const job of res.jobs || []) {
    if (!downloadedPaths[job.job_id]) {
      handleNewJobDownload(job).catch(() => {});
    }
  }
  return res.jobs || [];
});

ipcMain.handle("jobs:summary", async () => {
  return apiClient.getSummary();
});

ipcMain.handle("jobs:download", async (_e, job) => {
  await handleNewJobDownload(job);
  return downloadedPaths[job.job_id];
});

ipcMain.handle("jobs:print", async (_e, job) => {
  const settings = store.getSettings();
  await apiClient.patchJob(job.job_id, { status: "printing" });

  const fileMap = downloadedPaths[job.job_id] || {};
  let manualRequired = false;
  try {
    for (const f of job.files || []) {
      const entry = fileMap[f.file_id];
      if (!entry || !entry.ok || !entry.localPath) {
        throw new Error(
          (entry && entry.error) || `File "${f.original_name}" is not downloaded or failed safety check.`
        );
      }
      const res = await printing.printFile(f, entry.localPath, settings);
      if (res && res.manual) manualRequired = true;
    }
    if (manualRequired) {
      return { ok: true, manual: true };
    }
    const updated = await apiClient.patchJob(job.job_id, { status: "ready" });
    return { ok: true, manual: false, job: updated.job };
  } catch (err) {
    await apiClient.patchJob(job.job_id, { status: "failed" }).catch(() => {});
    throw err;
  }
});

ipcMain.handle("jobs:update", async (_e, { jobId, patch }) => {
  return apiClient.patchJob(jobId, patch);
});

ipcMain.handle("jobs:collected", async (_e, jobId) => {
  const settings = store.getSettings();
  const res = await apiClient.markCollected(jobId);

  // Delete local files for this job if present
  const fileMap = downloadedPaths[jobId] || {};
  for (const entry of Object.values(fileMap)) {
    if (entry.localPath && fs.existsSync(entry.localPath)) {
      try {
        fs.unlinkSync(entry.localPath);
      } catch {
        // ignore
      }
    }
  }
  delete downloadedPaths[jobId];
  return res;
});

ipcMain.handle("file:open", async (_e, filePath) => {
  if (!filePath || !fs.existsSync(filePath)) {
    throw new Error("Local file not found");
  }
  return shell.openPath(filePath);
});

ipcMain.handle("shop:toggle-open", async (_e, isOpen) => {
  return apiClient.updateShop({ is_open: isOpen });
});

ipcMain.handle("shop:update-rates", async (_e, payload) => {
  const patch = payload && payload.rates ? payload : { rates: payload };
  return apiClient.updateShop(patch);
});

ipcMain.handle("dialog:pick-folder", async () => {
  const res = await dialog.showOpenDialog(mainWindow, { properties: ["openDirectory"] });
  return res.canceled ? null : res.filePaths[0];
});

ipcMain.handle("dialog:pick-file", async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    properties: ["openFile"],
    filters: [{ name: "Executables", extensions: ["exe"] }],
  });
  return res.canceled ? null : res.filePaths[0];
});

ipcMain.handle("p2p:answer", async (_e, { sessionId, answer }) => {
  return apiClient.postP2PAnswer(sessionId, answer);
});

ipcMain.handle("p2p:save-file", async (_e, { sessionId, originalName, ext, bytes }) => {
  const settings = store.getSettings();
  return saveP2PFile(sessionId, originalName, ext, bytes, settings.downloadDir);
});
