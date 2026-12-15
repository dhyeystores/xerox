$csc = "C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
$outDir = Join-Path $PSScriptRoot "..\dist"
New-Item -ItemType Directory -Force -Path $outDir | Out-Null
$outExe = Join-Path $outDir "PrintShop-Installer.exe"

& $csc /nologo /target:winexe /optimize+ `
  /r:System.dll,System.Drawing.dll,System.Windows.Forms.dll,System.Web.Extensions.dll `
  /out:$outExe `
  (Join-Path $PSScriptRoot "Program.cs")

if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
Get-Item $outExe | Select-Object Name, Length
