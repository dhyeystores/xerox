const fs = require("fs");
const { execFile } = require("child_process");

const ADOBE_CANDIDATES = [
  "C:\\Program Files\\Adobe\\Acrobat DC\\Acrobat\\Acrobat.exe",
  "C:\\Program Files (x86)\\Adobe\\Acrobat Reader DC\\Reader\\AcroRd32.exe",
  "C:\\Program Files\\Adobe\\Acrobat Reader DC\\Reader\\AcroRd32.exe",
];

function findAdobeReader() {
  for (const p of ADOBE_CANDIDATES) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

function printWithAdobe(adobePath, printerName, filePath, copies = 1) {
  return new Promise((resolve, reject) => {
    if (!adobePath || !fs.existsSync(adobePath)) {
      return reject(new Error("Adobe Reader/Acrobat not found."));
    }
    if (!printerName) {
      return reject(new Error("No default printer selected in Settings."));
    }

    const runOnce = () =>
      new Promise((res, rej) => {
        execFile(
          adobePath,
          ["/N", "/T", filePath, printerName],
          { windowsHide: true, timeout: 60000 },
          (err) => {
            if (err) return rej(err);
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
        resolve({ ok: true, method: "adobe" });
      } catch (err) {
        reject(new Error(`Adobe print failed: ${err.message}`));
      }
    })();
  });
}

function printWithWindowsVerb(printerName, filePath, copies = 1) {
  return new Promise((resolve, reject) => {
    if (!printerName) {
      return reject(new Error("No default printer selected in Settings."));
    }
    const script = `
      $ErrorActionPreference = 'Stop'
      $count = [int]$env:PS_COPIES
      $quotedPrinter = '"' + $env:PS_PRINTER.Replace('"', '') + '"'
      for ($i = 0; $i -lt $count; $i++) {
        $p = Start-Process -FilePath $env:PS_PRINT_FILE -Verb PrintTo -ArgumentList $quotedPrinter -WindowStyle Hidden -PassThru
        if (-not $p) { throw "Windows PrintTo did not start a print process." }
        Start-Sleep -Milliseconds 600
      }
    `;
    const encoded = Buffer.from(script, "utf16le").toString("base64");
    execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-EncodedCommand", encoded],
      {
        windowsHide: true,
        timeout: 60000,
        env: {
          ...process.env,
          PS_PRINT_FILE: filePath,
          PS_PRINTER: printerName,
          PS_COPIES: String(Math.max(1, Number(copies) || 1)),
        },
      },
      (err, _stdout, stderr) => {
        if (err) {
          return reject(new Error(`Windows print failed: ${stderr || err.message}`));
        }
        resolve({ ok: true, method: "windows_printto" });
      }
    );
  });
}

module.exports = { findAdobeReader, printWithAdobe, printWithWindowsVerb };
