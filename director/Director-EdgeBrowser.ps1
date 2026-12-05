# Shared Edge/Chrome helpers for F1 Director: isolated user-data-dir profile.
# Dot-sourced by Run-Director.ps1 and Manage-DirectorExtensions.ps1.
# ASCII-only; Windows PowerShell 5.1 compatible.

function Get-DirectorEdgeUserDataDir {
    return Join-Path $env:LOCALAPPDATA 'F1-Director\edge-profile'
}

function Get-DirectorEdgeProfileCommandLineMarker {
    # Substring match for Win32_Process.CommandLine (backslashes vary).
    return 'F1-Director\edge-profile'
}

function Ensure-DirectorEdgeUserDataDir {
    $dir = Get-DirectorEdgeUserDataDir
    if (-not (Test-Path -LiteralPath $dir)) {
        New-Item -ItemType Directory -Path $dir -Force | Out-Null
    }
    return $dir
}

function Get-DirectorEdgeProfileArgs {
    $profileDir = Ensure-DirectorEdgeUserDataDir
    # Process flags only (no HKCU/HKLM policies): block implicit MSA sign-in and sync
    # in this user-data-dir. Everyday default Edge profile is unaffected.
    return @(
        "--user-data-dir=$profileDir",
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-sync',
        '--disable-features=msImplicitSignin,msForceBrowserSignIn',
        '--allow-browser-signin=false'
    )
}

function Find-AppBrowser {
    $candidates = @(
        (Join-Path ${env:ProgramFiles(x86)} 'Microsoft\Edge\Application\msedge.exe'),
        (Join-Path $env:ProgramFiles 'Microsoft\Edge\Application\msedge.exe'),
        (Join-Path $env:LOCALAPPDATA 'Microsoft\Edge\Application\msedge.exe'),
        (Join-Path $env:ProgramFiles 'Google\Chrome\Application\chrome.exe'),
        (Join-Path ${env:ProgramFiles(x86)} 'Google\Chrome\Application\chrome.exe'),
        (Join-Path $env:LOCALAPPDATA 'Google\Chrome\Application\chrome.exe')
    )
    foreach ($p in $candidates) {
        if ($p -and (Test-Path -LiteralPath $p)) { return $p }
    }
    foreach ($name in @('msedge', 'chrome')) {
        $cmd = Get-Command $name -ErrorAction SilentlyContinue
        if ($cmd -and $cmd.Source) { return $cmd.Source }
    }
    return $null
}

function Get-DirectorBrowserExtensionsUrl {
    param([string]$BrowserExe)
    if ($BrowserExe -and $BrowserExe -match '(?i)chrome\.exe$') {
        return 'chrome://extensions'
    }
    return 'edge://extensions'
}

function Start-DirectorEdgeWithProfile {
    param(
        [Parameter(Mandatory = $true)][string]$BrowserExe,
        [Parameter(Mandatory = $true)][string[]]$LeadingArgs
    )
    $all = @()
    if ($LeadingArgs) { $all += $LeadingArgs }
    $all += Get-DirectorEdgeProfileArgs
    Start-Process -FilePath $BrowserExe -ArgumentList $all
}