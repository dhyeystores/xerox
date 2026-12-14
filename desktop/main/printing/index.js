const fs = require("fs");
const { execFile } = require("child_process");
const { printWithSumatra } = require("./sumatra");

const SUMATRA_EXTS = new Set(["pdf", "jpg", "jpeg", "png"]);

function listPrinters() {
  return new Promise((resolve) => {
    execFile(
      "powershell.exe",
      ["-NoProfile", "-Command", "Get-Printer | Select-Object -ExpandProperty Name"],
      { windowsHide: true, timeout: 8000 },
      (err, stdout) => {
        if (err || !stdout) return resolve([]);
        const names = stdout
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter(Boolean);
        resolve(names);
      }
    );
  });
}

async function printFile(fileMeta, localPath, settings) {
  const ext = (fileMeta.ext || "").toLowerCase().replace(/^\./, "");
  if (SUMATRA_EXTS.has(ext)) {
    return printWithSumatra(
      settings.sumatraPath,
      settings.defaultPrinter,
      localPath,
      fileMeta.options
    );
  }
  throw new Error(
    `Direct silent printing for .${ext} is added in Phase 2. Use "Open file" to print manually for now.`
  );
}

function detectCapabilities(settings) {
  return {
    sumatraAvailable: Boolean(settings.sumatraPath && fs.existsSync(settings.sumatraPath)),
  };
}

module.exports = { listPrinters, printFile, detectCapabilities };
