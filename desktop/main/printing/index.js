const fs = require("fs");
const path = require("path");
const { execFile } = require("child_process");
const { clipboard } = require("electron");
const { printWithSumatra } = require("./sumatra");
const { findAdobeReader, printWithAdobe, printWithWindowsVerb } = require("./adobe");
const { detectOfficeCom, printWithOfficeCom } = require("./office");
const { findLibreOffice, printWithLibreOffice } = require("./libreoffice");
const { printFallback } = require("./fallback");

const SUMATRA_EXTS = new Set(["pdf", "jpg", "jpeg", "png"]);
const OFFICE_EXTS = new Set(["doc", "docx", "ppt", "pptx", "xls", "xlsx"]);

let cachedCapabilities = null;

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

async function detectCapabilities(settings) {
  const officeCom = await detectOfficeCom();
  const libreOfficePath = findLibreOffice();
  cachedCapabilities = {
    sumatraAvailable: Boolean(settings.sumatraPath && fs.existsSync(settings.sumatraPath)),
    officeCom,
    libreOfficePath,
  };
  return cachedCapabilities;
}

function hasOfficeComForExt(caps, ext) {
  if (!caps || !caps.officeCom) return false;
  if (ext === "doc" || ext === "docx") return caps.officeCom.word;
  if (ext === "ppt" || ext === "pptx") return caps.officeCom.powerpoint;
  if (ext === "xls" || ext === "xlsx") return caps.officeCom.excel;
  return false;
}

async function printFile(fileMeta, localPath, settings) {
  const ext = (fileMeta.ext || "").toLowerCase().replace(/^\./, "");

  // If testing with Windows' virtual "Microsoft Print to PDF", copy the suggested
  // output path (with CustomerName prefix) to clipboard so Ctrl+V + Enter saves it fast.
  if ((settings.defaultPrinter || "").toLowerCase().includes("print to pdf")) {
    const base = path.basename(localPath, path.extname(localPath));
    const suggestedPdf = path.join(path.dirname(localPath), `${base}_printed.pdf`);
    try {
      clipboard.writeText(suggestedPdf);
    } catch {
      // ignore clipboard errors
    }
  }

  if (SUMATRA_EXTS.has(ext)) {
    if (settings.sumatraPath && fs.existsSync(settings.sumatraPath)) {
      return printWithSumatra(
        settings.sumatraPath,
        settings.defaultPrinter,
        localPath,
        fileMeta.options
      );
    }
    if (ext === "pdf") {
      const adobePath = findAdobeReader();
      if (adobePath) {
        try {
          return await printWithAdobe(
            adobePath,
            settings.defaultPrinter,
            localPath,
            fileMeta.options?.copies || 1
          );
        } catch {
          // Fall through to Windows PrintTo or manual fallback
        }
      }
    }
    try {
      return await printWithWindowsVerb(
        settings.defaultPrinter,
        localPath,
        fileMeta.options?.copies || 1
      );
    } catch {
      return printFallback(localPath);
    }
  }

  const caps = cachedCapabilities || (await detectCapabilities(settings));

  if (OFFICE_EXTS.has(ext)) {
    if (hasOfficeComForExt(caps, ext)) {
      try {
        return await printWithOfficeCom(
          localPath,
          ext,
          settings.defaultPrinter,
          fileMeta.options
        );
      } catch {
        // Fall through to LibreOffice or default-app fallback
      }
    }

    if (caps.libreOfficePath) {
      try {
        return await printWithLibreOffice(
          caps.libreOfficePath,
          settings.defaultPrinter,
          localPath,
          fileMeta.options?.copies || 1
        );
      } catch {
        // Fall through to default-app fallback
      }
    }

    return printFallback(localPath);
  }

  if (ext === "txt") {
    if (caps.libreOfficePath) {
      return printWithLibreOffice(
        caps.libreOfficePath,
        settings.defaultPrinter,
        localPath,
        fileMeta.options?.copies || 1
      );
    }
    return printFallback(localPath);
  }

  throw new Error(`Unsupported file extension .${ext}`);
}

module.exports = { listPrinters, printFile, detectCapabilities };
