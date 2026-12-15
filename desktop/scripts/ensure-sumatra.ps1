$binDir = Join-Path $PSScriptRoot "..\bin"
New-Item -ItemType Directory -Force -Path $binDir | Out-Null
$target = Join-Path $binDir "SumatraPDF.exe"

if (Test-Path $target) {
  Write-Host "SumatraPDF.exe already present in desktop/bin/"
  exit 0
}

$candidates = @(
  "$env:LOCALAPPDATA\SumatraPDF\SumatraPDF.exe",
  "C:\Program Files\SumatraPDF\SumatraPDF.exe",
  "C:\Program Files (x86)\SumatraPDF\SumatraPDF.exe"
)

foreach ($c in $candidates) {
  if (Test-Path $c) {
    Copy-Item $c $target -Force
    Write-Host "Copied SumatraPDF.exe from $c"
    exit 0
  }
}

Write-Host "Downloading SumatraPDF portable..."
$zipPath = Join-Path $env:TEMP "SumatraPDF-3.5.2-64.zip"
Invoke-WebRequest -Uri "https://www.sumatrapdfreader.org/dl/rel/3.5.2/SumatraPDF-3.5.2-64.zip" -OutFile $zipPath -UseBasicParsing
Expand-Archive -Path $zipPath -DestinationPath $env:TEMP\sumatra-tmp -Force
$exe = Get-ChildItem "$env:TEMP\sumatra-tmp" -Filter "SumatraPDF*.exe" | Select-Object -First 1
if (-not $exe) { throw "Failed to extract SumatraPDF.exe" }
Copy-Item $exe.FullName $target -Force
Write-Host "SumatraPDF.exe ready in desktop/bin/"
