const fs = require("fs");
const { execFile } = require("child_process");

function buildSumatraSettings(options = {}) {
  const parts = [];
  const copies = Math.max(1, Number(options.copies) || 1);
  parts.push(`${copies}x`);
  parts.push(options.sides === "double" ? "duplexlong" : "simplex");
  parts.push(options.color === "color" ? "color" : "monochrome");

  if (options.paper) {
    parts.push(`paper=${options.paper}`);
  }
  if (options.page_range && options.page_range.trim().toLowerCase() !== "all") {
    parts.push(options.page_range.trim());
  }
  parts.push("fit");
  return parts.join(",");
}

function printWithSumatra(sumatraPath, printerName, filePath, options) {
  return new Promise((resolve, reject) => {
    if (!sumatraPath || !fs.existsSync(sumatraPath)) {
      return reject(
        new Error(
          `SumatraPDF.exe not found at "${sumatraPath}". Set the path in Settings.`
        )
      );
    }
    if (!printerName) {
      return reject(new Error("No default printer selected in Settings."));
    }
    if (!fs.existsSync(filePath)) {
      return reject(new Error(`Local file not found: ${filePath}`));
    }

    const settings = buildSumatraSettings(options);
    const args = [
      "-print-to",
      printerName,
      "-print-settings",
      settings,
      "-silent",
      filePath,
    ];

    execFile(sumatraPath, args, { windowsHide: true, timeout: 60000 }, (err, _stdout, stderr) => {
      if (err) {
        return reject(
          new Error(
            `Printing failed (${err.message}). Check if printer "${printerName}" is online and has paper. ${stderr || ""}`.trim()
          )
        );
      }
      resolve({ ok: true });
    });
  });
}

module.exports = { printWithSumatra, buildSumatraSettings };
