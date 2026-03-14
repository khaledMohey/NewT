# Wipe all local and PostgreSQL data
# Run after closing backend and desktop, or it will try to close them

Write-Host "=== Wiping All Data ===" -ForegroundColor Cyan

# 1. Stop processes
Write-Host "`n1. Stopping backend and desktop..." -ForegroundColor Yellow
Get-Process -Name "electron" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Get-Process -Name "python" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Seconds 3

# 2. Restart PostgreSQL to free connections
Write-Host "`n2. Restarting PostgreSQL..." -ForegroundColor Yellow
$pgService = Get-Service -Name "postgresql*" -ErrorAction SilentlyContinue | Select-Object -First 1
if ($pgService) {
    try { Restart-Service $pgService.Name -Force; Start-Sleep -Seconds 3 } catch { Write-Host "   (Run as Admin to restart PostgreSQL)" -ForegroundColor Gray }
} else {
    Write-Host "   PostgreSQL service not found - you may need to restart it manually" -ForegroundColor Gray
}

# 3. Delete desktop local data
Write-Host "`n3. Deleting desktop local data..." -ForegroundColor Yellow
$desktopPaths = @(
    "$env:APPDATA\tasaheel-desktop\tasaheel-offline.db",
    "$env:APPDATA\Tasaheel\tasaheel-offline.db",
    "$env:APPDATA\Electron\tasaheel-offline.db"
)
foreach ($p in $desktopPaths) {
    if (Test-Path $p) {
        Remove-Item $p -Force -ErrorAction SilentlyContinue
        Write-Host "   Deleted: $p" -ForegroundColor Green
    }
}

$folder = "$env:APPDATA\tasaheel-desktop"
if (Test-Path $folder) {
    Remove-Item $folder -Recurse -Force -ErrorAction SilentlyContinue
    if (Test-Path $folder) { Write-Host "   Some files locked - close desktop first" -ForegroundColor Gray }
}

# 4. Flush PostgreSQL via Django
Write-Host "`n4. Flushing PostgreSQL..." -ForegroundColor Yellow
Push-Location "$PSScriptRoot\..\tasaheel_backend"
python manage.py wipe_all_data --confirm
Pop-Location

Write-Host "`n=== Done ===" -ForegroundColor Cyan
Write-Host "You can start backend and desktop again." -ForegroundColor Green
