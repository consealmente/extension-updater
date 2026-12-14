# Roblox Friend Manager updater for unpacked Chrome/Edge extension.
# It uses only GitHub's official HTTPS endpoints and updates the folder you originally loaded into Chrome.
[CmdletBinding()]
param(
    [string]$InstallPath = '',
    [switch]$Force
)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$repository = 'consealmente/extension-updater'
$archiveUrl = "https://github.com/$repository/archive/refs/heads/main.zip"
$stateDir = Join-Path $env:LOCALAPPDATA 'RobloxFriendManagerUpdater'
$configFile = Join-Path $stateDir 'config.json'
$filenames = @('manifest.json', 'popup.html', 'popup.js')

function Assert-ValidExtension([string]$folder) {
    if (-not (Test-Path -LiteralPath $folder -PathType Container)) {
        throw "Extension folder not found: $folder"
    }
    foreach ($name in $filenames) {
        if (-not (Test-Path -LiteralPath (Join-Path $folder $name) -PathType Leaf)) {
            throw "Missing required extension file: $name in $folder"
        }
    }
    $manifest = Get-Content -LiteralPath (Join-Path $folder 'manifest.json') -Raw | ConvertFrom-Json
    if ($manifest.manifest_version -ne 3 -or $manifest.name -ne 'Roblox Friend Manager') {
        throw 'The chosen folder is not the Roblox Friend Manager extension.'
    }
    if ([string]$manifest.version -notmatch '^\d+\.\d+\.\d+(?:\.\d+)?$') {
        throw 'Invalid extension version in manifest.json.'
    }
    return $manifest
}

try {
    Write-Host 'Roblox Friend Manager updater' -ForegroundColor Cyan
    if (-not $InstallPath -and (Test-Path -LiteralPath $configFile -PathType Leaf)) {
        try {
            $existing = Get-Content -LiteralPath $configFile -Raw | ConvertFrom-Json
            if ($existing.installPath) { $InstallPath = [string]$existing.installPath }
        } catch { Write-Warning 'Previous updater configuration is unreadable; choose the folder again.' }
    }
    if (-not $InstallPath -or -not (Test-Path -LiteralPath $InstallPath -PathType Container)) {
        Add-Type -AssemblyName System.Windows.Forms
        $dialog = New-Object System.Windows.Forms.FolderBrowserDialog
        $dialog.Description = 'Select the folder you loaded with Chrome > Load unpacked (contains manifest.json)'
        $dialog.ShowNewFolderButton = $false
        if ($dialog.ShowDialog() -ne [System.Windows.Forms.DialogResult]::OK) {
            Write-Host 'Update cancelled.'
            exit 0
        }
        $InstallPath = $dialog.SelectedPath
    }
    $InstallPath = (Resolve-Path -LiteralPath $InstallPath).Path
    $oldManifest = Assert-ValidExtension $InstallPath
    Write-Host "Installed: v$($oldManifest.version) at $InstallPath"

    $tempDir = Join-Path ([System.IO.Path]::GetTempPath()) ('RobloxFriendManager-' + [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $tempDir -Force | Out-Null
    try {
        $zipPath = Join-Path $tempDir 'repo.zip'
        Write-Host 'Checking GitHub for updates...'
        Invoke-WebRequest -Uri $archiveUrl -OutFile $zipPath -MaximumRedirection 5 -UseBasicParsing
        Expand-Archive -LiteralPath $zipPath -DestinationPath $tempDir -Force
        $repoDir = Join-Path $tempDir 'extension-updater-main'
        $sourceDir = Join-Path $repoDir 'extension'
        $newManifest = Assert-ValidExtension $sourceDir

        $oldVersion = [version]$oldManifest.version
        $newVersion = [version]$newManifest.version
        if (-not $Force -and $newVersion -le $oldVersion) {
            Write-Host "Already up to date: v$($oldManifest.version)" -ForegroundColor Green
        } else {
            Write-Host "Installing v$($newManifest.version)..."
            $backupDir = Join-Path $stateDir ('backup-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
            New-Item -ItemType Directory -Path $backupDir -Force | Out-Null
            foreach ($name in $filenames) {
                Copy-Item -LiteralPath (Join-Path $InstallPath $name) -Destination (Join-Path $backupDir $name) -Force
            }
            try {
                # Stage all files before modifying the installed extension.
                foreach ($name in $filenames) {
                    $stagedFile = Join-Path $tempDir ("new-" + $name)
                    Copy-Item -LiteralPath (Join-Path $sourceDir $name) -Destination $stagedFile -Force
                    if ((Get-FileHash -LiteralPath $stagedFile -Algorithm SHA256).Hash -ne (Get-FileHash -LiteralPath (Join-Path $sourceDir $name) -Algorithm SHA256).Hash) {
                        throw "Checksum mismatch while staging $name"
                    }
                }
                foreach ($name in $filenames) {
                    Copy-Item -LiteralPath (Join-Path $tempDir ("new-" + $name)) -Destination (Join-Path $InstallPath $name) -Force
                }
                $verified = Assert-ValidExtension $InstallPath
                if ([version]$verified.version -ne $newVersion) { throw 'Version verification failed.' }
                Write-Host "Updated to v$($verified.version) successfully." -ForegroundColor Green
                Write-Host "Backup: $backupDir"
                Write-Host 'Next: open chrome://extensions (or edge://extensions) and click Reload on Roblox Friend Manager.' -ForegroundColor Yellow
            } catch {
                Write-Warning 'Installation failed; restoring the previous files.'
                foreach ($name in $filenames) {
                    Copy-Item -LiteralPath (Join-Path $backupDir $name) -Destination (Join-Path $InstallPath $name) -Force
                }
                throw
            }
        }
        New-Item -ItemType Directory -Path $stateDir -Force | Out-Null
        @{ installPath = $InstallPath } | ConvertTo-Json | Set-Content -LiteralPath $configFile -Encoding UTF8
    } finally {
        if (Test-Path -LiteralPath $tempDir) { Remove-Item -LiteralPath $tempDir -Recurse -Force }
    }
} catch {
    Write-Host "Update error: $($_.Exception.Message)" -ForegroundColor Red
    Write-Host 'No Roblox friends were modified. Check your connection and the selected folder.'
    exit 1
}
