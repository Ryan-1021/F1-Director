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

function Get-DirectorEdgeMinimumFontSize {
    # Director-only profile floor; page CSS density scaling is unchanged.
    return 11
}

function Get-DirectorEdgeDefaultPreferencesPath {
    $profileDir = Ensure-DirectorEdgeUserDataDir
    $defaultDir = Join-Path $profileDir 'Default'
    if (-not (Test-Path -LiteralPath $defaultDir)) {
        New-Item -ItemType Directory -Path $defaultDir -Force | Out-Null
    }
    return Join-Path $defaultDir 'Preferences'
}

function Test-DirectorEdgePreferencesWritable {
    param([Parameter(Mandatory = $true)][string]$PreferencesPath)
    if (-not (Test-Path -LiteralPath $PreferencesPath)) { return $true }
    try {
        $fs = [System.IO.File]::Open(
            $PreferencesPath,
            [System.IO.FileMode]::Open,
            [System.IO.FileAccess]::ReadWrite,
            [System.IO.FileShare]::None)
        $fs.Close()
        $fs.Dispose()
        return $true
    } catch {
        return $false
    }
}

function Ensure-DirectorEdgeProfileMinimumFontSize {
    param([int]$MinimumFontSize = (Get-DirectorEdgeMinimumFontSize))
    $prefsPath = Get-DirectorEdgeDefaultPreferencesPath
    if (-not (Test-DirectorEdgePreferencesWritable -PreferencesPath $prefsPath)) {
        return $false
    }

    Add-Type -AssemblyName System.Web.Extensions
    $serializer = New-Object System.Web.Script.Serialization.JavaScriptSerializer
    $serializer.MaxJsonLength = 2147483647
    $serializer.RecursionLimit = 64

    $raw = $null
    if (Test-Path -LiteralPath $prefsPath) {
        $raw = [System.IO.File]::ReadAllText($prefsPath)
    }

    $root = $null
    if ($raw -and $raw.Trim().Length -gt 0) {
        try {
            $root = $serializer.DeserializeObject($raw)
        } catch {
            return $false
        }
    }
    if ($null -eq $root) {
        $root = @{}
    }
    if ($root -isnot [System.Collections.IDictionary]) {
        return $false
    }

    if (-not $root.ContainsKey('webkit')) {
        $root['webkit'] = @{}
    }
    $webkit = $root['webkit']
    if ($null -eq $webkit -or $webkit -isnot [System.Collections.IDictionary]) {
        $webkit = @{}
        $root['webkit'] = $webkit
    }
    if (-not $webkit.ContainsKey('webprefs')) {
        $webkit['webprefs'] = @{}
    }
    $webprefs = $webkit['webprefs']
    if ($null -eq $webprefs -or $webprefs -isnot [System.Collections.IDictionary]) {
        $webprefs = @{}
        $webkit['webprefs'] = $webprefs
    }

    $current = $null
    if ($webprefs.ContainsKey('minimum_font_size')) {
        $current = $webprefs['minimum_font_size']
    }
    if ($null -ne $current) {
        try {
            if ([int]$current -eq $MinimumFontSize) { return $true }
        } catch {
            # fall through and overwrite invalid value
        }
    }
    $webprefs['minimum_font_size'] = $MinimumFontSize

    $json = $serializer.Serialize($root)
    $tmpPath = $prefsPath + '.f1-director-tmp'
    $utf8NoBom = New-Object System.Text.UTF8Encoding $false
    try {
        [System.IO.File]::WriteAllText($tmpPath, $json, $utf8NoBom)
        if (Test-Path -LiteralPath $prefsPath) {
            [System.IO.File]::Delete($prefsPath)
        }
        [System.IO.File]::Move($tmpPath, $prefsPath)
        return $true
    } catch {
        if (Test-Path -LiteralPath $tmpPath) {
            Remove-Item -LiteralPath $tmpPath -Force -ErrorAction SilentlyContinue
        }
        return $false
    }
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
    # Per-profile Chromium pref only; skipped when Preferences is locked (Edge still running).
    Ensure-DirectorEdgeProfileMinimumFontSize | Out-Null
    Start-Process -FilePath $BrowserExe -ArgumentList $all
}