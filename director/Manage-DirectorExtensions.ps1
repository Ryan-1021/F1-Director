# Open Edge/Chrome extensions page for the F1 Director isolated profile only.
$ErrorActionPreference = 'Stop'

. (Join-Path $PSScriptRoot 'Director-EdgeBrowser.ps1')

Write-Host 'F1 Director browser profile (Director window only; not your everyday Edge).'
Write-Host 'Do not sign in here; sync can pull everyday extensions into the Director window.'
Write-Host 'Install extensions here only if you want them inside the Director app window.'
Write-Host 'A fresh profile starts with no extensions. AdGuard here can affect the Director UI again.'
Write-Host ''

$browser = Find-AppBrowser
if (-not $browser) {
    Write-Host '[!] Edge/Chrome not found.'
    exit 1
}

$extUrl = Get-DirectorBrowserExtensionsUrl -BrowserExe $browser
$profileDir = Get-DirectorEdgeUserDataDir
Write-Host ("Opening {0} with profile: {1}" -f $extUrl, $profileDir)
Start-DirectorEdgeWithProfile -BrowserExe $browser -LeadingArgs @($extUrl)
exit 0