const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("desktopApi", {
  getState: () => ipcRenderer.invoke("app:get-state"),
  pairShop: (payload) => ipcRenderer.invoke("app:pair", payload),
  saveSettings: (patch) => ipcRenderer.invoke("app:save-settings", patch),
  listPrinters: () => ipcRenderer.invoke("app:list-printers"),
  refreshJobs: () => ipcRenderer.invoke("jobs:list"),
  getSummary: () => ipcRenderer.invoke("jobs:summary"),
  downloadJob: (job) => ipcRenderer.invoke("jobs:download", job),
  printJob: (job) => ipcRenderer.invoke("jobs:print", job),
  updateJob: (jobId, patch) => ipcRenderer.invoke("jobs:update", { jobId, patch }),
  markCollected: (jobId) => ipcRenderer.invoke("jobs:collected", jobId),
  openFile: (filePath) => ipcRenderer.invoke("file:open", filePath),
  toggleShopOpen: (isOpen) => ipcRenderer.invoke("shop:toggle-open", isOpen),
  updateRates: (rates) => ipcRenderer.invoke("shop:update-rates", rates),
  pickFolder: () => ipcRenderer.invoke("dialog:pick-folder"),
  pickFile: () => ipcRenderer.invoke("dialog:pick-file"),
  onEvent: (cb) => ipcRenderer.on("realtime:event", (_e, data) => cb(data)),
  onConnection: (cb) => ipcRenderer.on("realtime:connection", (_e, data) => cb(data)),
  onDownloadMap: (cb) => ipcRenderer.on("jobs:downloaded", (_e, data) => cb(data)),
});
