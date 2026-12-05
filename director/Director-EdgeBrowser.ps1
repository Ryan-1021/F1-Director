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

function Get-DirectorEdgeMinimumFontSizePreferencesSeed {
    param([int]$MinimumFontSize = (Get-DirectorEdgeMinimumFontSize))
    return ('{{"webkit":{{"webprefs":{{"minimum_font_size":{0}}}}}}}' -f $MinimumFontSize)
}

function Update-DirectorEdgePreferencesMinimumFontSizeText {
    param(
        [AllowNull()][string]$Raw,
        [int]$MinimumFontSize = (Get-DirectorEdgeMinimumFontSize)
    )
    if ($null -eq $Raw) { $Raw = '' }
    $trimmed = $Raw.Trim()
    if ($trimmed.Length -eq 0) {
        return @{
            Ok      = $true
            Changed = $true
            Text    = (Get-DirectorEdgeMinimumFontSizePreferencesSeed -MinimumFontSize $MinimumFontSize)
        }
    }

    $minKey = 'minimum_font_size'
    $alreadyPat = ('"{0}"\s*:\s*{1}(?=\s*[,}}])' -f [regex]::Escape($minKey), $MinimumFontSize)
    if ([regex]::IsMatch($trimmed, $alreadyPat)) {
        return @{ Ok = $true; Changed = $false; Text = $Raw }
    }

    $anyMinPat = ('"{0}"\s*:\s*' -f [regex]::Escape($minKey))
    if ([regex]::IsMatch($trimmed, $anyMinPat)) {
        $newText = [regex]::Replace(
            $trimmed,
            ('("{0}"\s*:\s*)([^,}}]+)' -f [regex]::Escape($minKey)),
            ('$1{0}' -f $MinimumFontSize),
            1)
        return @{ Ok = $true; Changed = $true; Text = $newText }
    }

    if ([regex]::IsMatch($trimmed, '"webprefs"\s*:\s*\{\s*\}')) {
        $newText = [regex]::Replace(
            $trimmed,
            '"webprefs"\s*:\s*\{\s*\}',
            ('"webprefs":{{"{0}":{1}}}' -f $minKey, $MinimumFontSize),
            1)
        return @{ Ok = $true; Changed = $true; Text = $newText }
    }

    if ([regex]::IsMatch($trimmed, '"webprefs"\s*:\s*\{')) {
        $newText = [regex]::Replace(
            $trimmed,
            '("webprefs"\s*:\s*\{)',
            ('$1"{0}":{1},' -f $minKey, $MinimumFontSize),
            1)
        return @{ Ok = $true; Changed = $true; Text = $newText }
    }

    if ([regex]::IsMatch($trimmed, '"webkit"\s*:\s*\{\s*\}')) {
        $newText = [regex]::Replace(
            $trimmed,
            '"webkit"\s*:\s*\{\s*\}',
            ('"webkit":{{"webprefs":{{"{0}":{1}}}}}' -f $minKey, $MinimumFontSize),
            1)
        return @{ Ok = $true; Changed = $true; Text = $newText }
    }

    if ([regex]::IsMatch($trimmed, '"webkit"\s*:\s*\{')) {
        $newText = [regex]::Replace(
            $trimmed,
            '("webkit"\s*:\s*\{)',
            ('$1"webprefs":{{"{0}":{1}}},' -f $minKey, $MinimumFontSize),
            1)
        return @{ Ok = $true; Changed = $true; Text = $newText }
    }

    if ([regex]::IsMatch($trimmed, '^\s*\{')) {
        $newText = [regex]::Replace(
            $trimmed,
            '(\{)',
            ('$1"webkit":{{"webprefs":{{"{0}":{1}}}}},' -f $minKey, $MinimumFontSize),
            1)
        return @{ Ok = $true; Changed = $true; Text = $newText }
    }

    return @{ Ok = $false; Changed = $false; Text = $Raw }
}

function Write-DirectorEdgePreferencesTextAtomic {
    param(
        [Parameter(Mandatory = $true)][string]$PreferencesPath,
        [Parameter(Mandatory = $true)][string]$Text
    )
    $tmpPath = $PreferencesPath + '.f1-director-tmp'
    $utf8NoBom = New-Object System.Text.UTF8Encoding $false
    try {
        [System.IO.File]::WriteAllText($tmpPath, $Text, $utf8NoBom)
        [System.IO.File]::Copy($tmpPath, $PreferencesPath, $true)
        return $true
    } catch {
        return $false
    } finally {
        if (Test-Path -LiteralPath $tmpPath) {
            Remove-Item -LiteralPath $tmpPath -Force -ErrorAction SilentlyContinue
        }
    }
}

function Ensure-DirectorEdgeProfileMinimumFontSize {
    param([int]$MinimumFontSize = (Get-DirectorEdgeMinimumFontSize))
    $prefsPath = Get-DirectorEdgeDefaultPreferencesPath
    if (-not (Test-DirectorEdgePreferencesWritable -PreferencesPath $prefsPath)) {
        return $false
    }

    if (-not (Test-Path -LiteralPath $prefsPath)) {
        $seed = Get-DirectorEdgeMinimumFontSizePreferencesSeed -MinimumFontSize $MinimumFontSize
        return (Write-DirectorEdgePreferencesTextAtomic -PreferencesPath $prefsPath -Text $seed)
    }

    $raw = [System.IO.File]::ReadAllText($prefsPath)
    $result = Update-DirectorEdgePreferencesMinimumFontSizeText -Raw $raw -MinimumFontSize $MinimumFontSize
    if (-not $result.Ok) {
        return $false
    }
    if (-not $result.Changed) {
        return $true
    }
    return (Write-DirectorEdgePreferencesTextAtomic -PreferencesPath $prefsPath -Text $result.Text)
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