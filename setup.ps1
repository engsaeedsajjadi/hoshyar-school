# Creates .env with random secrets. Existing values are never changed.
#   powershell -ExecutionPolicy Bypass -File .\setup.ps1
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot
$utf8 = New-Object System.Text.UTF8Encoding($false)
$path = Join-Path $PSScriptRoot ".env"
if (-not (Test-Path $path)) { Copy-Item (Join-Path $PSScriptRoot ".env.example") $path }

function New-Secret([int]$bytes) {
  $b = New-Object byte[] $bytes
  $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  $rng.GetBytes($b); $rng.Dispose()
  return (($b | ForEach-Object { $_.ToString("x2") }) -join "")
}
$text = [System.IO.File]::ReadAllText($path, $utf8)
$need = @{ APP_ENCRYPTION_KEY = 32; POSTGRES_PASSWORD = 24; CRON_SECRET = 24 }
foreach ($name in $need.Keys) {
  $empty = "(?m)^$name=[ \t]*(?=\r?$)"
  if ($text -match $empty) { $text = [regex]::Replace($text, $empty, "$name=" + (New-Secret $need[$name])); Write-Host "created $name" }
}
[System.IO.File]::WriteAllText($path, $text, $utf8)
Write-Host "Ready: .env"
Write-Host "Next: docker compose up -d --build"
