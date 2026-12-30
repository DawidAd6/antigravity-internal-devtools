$ErrorActionPreference = "Stop"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$TargetDir = Join-Path $env:USERPROFILE ".gemini\config\plugins\telemetry-hud"

Write-Host "Installing Internal DevTools (telemetry-hud) to: $TargetDir" -ForegroundColor Cyan

New-Item -ItemType Directory -Force (Join-Path $TargetDir "assets") | Out-Null
New-Item -ItemType Directory -Force (Join-Path $TargetDir "sidecars\telemetry-hud\ui") | Out-Null

Copy-Item -Force (Join-Path $ScriptDir "plugin.json") (Join-Path $TargetDir "plugin.json")
Copy-Item -Force (Join-Path $ScriptDir "README.md") (Join-Path $TargetDir "README.md")
Copy-Item -Force (Join-Path $ScriptDir "assets\logo.svg") (Join-Path $TargetDir "assets\logo.svg")

$sidecarFiles = @(
  "app.js",
  "build-bundle.mjs",
  "data.mjs",
  "index.html",
  "main.mjs",
  "pricing.mjs",
  "sidecar.json",
  "styles.css"
)
foreach ($f in $sidecarFiles) {
  Copy-Item -Force `
    (Join-Path $ScriptDir "sidecars\telemetry-hud\$f") `
    (Join-Path $TargetDir "sidecars\telemetry-hud\$f")
}

Copy-Item -Force `
  (Join-Path $ScriptDir "sidecars\telemetry-hud\ui\*.mjs") `
  (Join-Path $TargetDir "sidecars\telemetry-hud\ui\")

Write-Host "Done! Restart Antigravity (or toggle Internal DevTools OFF -> ON in Plugins)." -ForegroundColor Green
