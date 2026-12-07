# Build the React portal and publish under services/portal/react (nginx /react/).
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
$App = Join-Path $Root "services\portal-app"
$Portal = Join-Path $Root "services\portal"
Set-Location $App
if (-not (Test-Path "node_modules")) {
    npm install
}
npm run build

# Keep a tiny root landing that points operators to the hub (nginx also 301 / → /react/).
$Landing = Join-Path $Portal "index.html"
@"
<!DOCTYPE html>
<html lang="ja">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="refresh" content="0; url=/react/" />
  <title>UGV MLOps</title>
  <link rel="canonical" href="/react/" />
</head>
<body>
  <p><a href="/react/">ポータルへ進む</a>（旧 UI は <a href="/legacy.html">legacy.html</a>）</p>
</body>
</html>
"@ | Set-Content -Path $Landing -Encoding utf8

Write-Host "Published: $(Join-Path $Portal 'react')"
Write-Host "Open: http://127.0.0.1:8080/react/"
