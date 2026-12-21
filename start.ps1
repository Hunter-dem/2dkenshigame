param([int]$Port = 8080)

Set-Location -LiteralPath $PSScriptRoot
Write-Host "Пепельный предел: http://localhost:$Port"
Write-Host 'Остановить сервер: Ctrl+C'

$python = Get-Command python -ErrorAction SilentlyContinue
if ($python) {
  & $python.Source -m http.server $Port --bind 127.0.0.1
  exit $LASTEXITCODE
}

$node = Get-Command node -ErrorAction SilentlyContinue
if ($node) {
  & $node.Source (Join-Path $PSScriptRoot 'server.mjs') $Port
  exit $LASTEXITCODE
}

Write-Error 'Не найдены Python или Node.js. Запустите любой статический HTTP-сервер из папки игры.'

