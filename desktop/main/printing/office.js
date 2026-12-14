const { execFile } = require("child_process");

function runPowerShell(script, envExtra = {}, timeoutMs = 60000) {
  return new Promise((resolve, reject) => {
    const encoded = Buffer.from(script, "utf16le").toString("base64");
    execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-EncodedCommand", encoded],
      {
        windowsHide: true,
        timeout: timeoutMs,
        env: { ...process.env, ...envExtra },
      },
      (err, stdout, stderr) => {
        if (err) {
          return reject(new Error((stderr || err.message || "PowerShell COM error").trim()));
        }
        resolve((stdout || "").trim());
      }
    );
  });
}

async function detectOfficeCom() {
  const script = `
    $res = @{
      word = [bool](Get-ItemProperty 'HKLM:\\SOFTWARE\\Classes\\Word.Application\\CLSID' -ErrorAction SilentlyContinue)
      powerpoint = [bool](Get-ItemProperty 'HKLM:\\SOFTWARE\\Classes\\PowerPoint.Application\\CLSID' -ErrorAction SilentlyContinue)
      excel = [bool](Get-ItemProperty 'HKLM:\\SOFTWARE\\Classes\\Excel.Application\\CLSID' -ErrorAction SilentlyContinue)
    }
    $res | ConvertTo-Json -Compress
  `;
  try {
    const out = await runPowerShell(script, {}, 8000);
    return JSON.parse(out);
  } catch {
    return { word: false, powerpoint: false, excel: false };
  }
}

async function printWithOfficeCom(filePath, ext, printerName, options = {}) {
  const copies = Math.max(1, Number(options.copies) || 1);
  const pageRange = (options.page_range || "all").trim();
  const envVars = {
    PS_PRINT_FILE: filePath,
    PS_PRINTER: printerName || "",
    PS_COPIES: String(copies),
    PS_RANGE: pageRange,
  };

  if (ext === "doc" || ext === "docx") {
    const script = `
      $app = New-Object -ComObject Word.Application
      $app.Visible = $false
      $app.DisplayAlerts = 0
      try {
        if ($env:PS_PRINTER) { $app.ActivePrinter = $env:PS_PRINTER }
        $doc = $app.Documents.Open($env:PS_PRINT_FILE, $false, $true)
        $copies = [int]$env:PS_COPIES
        $range = $env:PS_RANGE
        if ($range -and $range.ToLower() -ne 'all') {
          $doc.PrintOut([ref]$false, [ref]$false, [ref]4, [ref]"", [ref]"", [ref]"", [ref]0, [ref]$copies, [ref]$range)
        } else {
          $doc.PrintOut([ref]$false, [ref]$false, [ref]0, [ref]"", [ref]"", [ref]"", [ref]0, [ref]$copies)
        }
        $doc.Close([ref]$false)
      } finally {
        $app.Quit()
      }
    `;
    await runPowerShell(script, envVars, 90000);
    return { ok: true, method: "office_com_word" };
  }

  if (ext === "ppt" || ext === "pptx") {
    const script = `
      $app = New-Object -ComObject PowerPoint.Application
      try {
        $pres = $app.Presentations.Open($env:PS_PRINT_FILE, $true, $false, $false)
        if ($env:PS_PRINTER) { $pres.PrintOptions.ActivePrinter = $env:PS_PRINTER }
        $pres.PrintOptions.NumberOfCopies = [int]$env:PS_COPIES
        $pres.PrintOut()
        $pres.Close()
      } finally {
        $app.Quit()
      }
    `;
    await runPowerShell(script, envVars, 90000);
    return { ok: true, method: "office_com_powerpoint" };
  }

  if (ext === "xls" || ext === "xlsx") {
    const script = `
      $app = New-Object -ComObject Excel.Application
      $app.Visible = $false
      $app.DisplayAlerts = $false
      try {
        $wb = $app.Workbooks.Open($env:PS_PRINT_FILE, $false, $true)
        $copies = [int]$env:PS_COPIES
        if ($env:PS_PRINTER) {
          $wb.PrintOut([System.Type]::Missing, [System.Type]::Missing, $copies, $false, $env:PS_PRINTER)
        } else {
          $wb.PrintOut([System.Type]::Missing, [System.Type]::Missing, $copies, $false)
        }
        $wb.Close($false)
      } finally {
        $app.Quit()
      }
    `;
    await runPowerShell(script, envVars, 90000);
    return { ok: true, method: "office_com_excel" };
  }

  throw new Error(`Unsupported Office extension: .${ext}`);
}

module.exports = { detectOfficeCom, printWithOfficeCom };
