const fs = require("fs");
const { execFile } = require("child_process");

const CANDIDATE_PATHS = [
  "C:\\Program Files\\LibreOffice\\program\\soffice.exe",
  "C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe",
];

function findLibreOffice() {
  for (const p of CANDIDATE_PATHS) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

function printWithLibreOffice(sofficePath, printerName, filePath, copies = 1) {
  return new Promise((resolve, reject) => {
    if (!sofficePath || !fs.existsSync(sofficePath)) {
      return reject(new Error("LibreOffice (soffice.exe) not found."));
    }
    if (!printerName) {
      return reject(new Error("No default printer selected in Settings."));
    }

    const runOnce = () =>
      new Promise((res, rej) => {
        execFile(
          sofficePath,
          ["--headless", "--pt", printerName, filePath],
          { windowsHide: true, timeout: 90000 },
          (err, _stdout, stderr) => {
            if (err) {
              return rej(new Error(`LibreOffice print failed: ${stderr || err.message}`));
            }
            res();
          }
        );
      });

    (async () => {
      try {
        const count = Math.max(1, Number(copies) || 1);
        for (let i = 0; i < count; i++) {
          await runOnce();
        }
        resolve({ ok: true, method: "libreoffice" });
      } catch (err) {
        reject(err);
      }
    })();
  });
}

module.exports = { findLibreOffice, printWithLibreOffice };
