/*
 * node director/startup-preview.test.js
 * Start sequencing (health before browser), JVM flags, slim director shell, boot health copy.
 */
'use strict';

var fs = require('fs');
var path = require('path');

var failed = 0;
function assert(cond, msg) {
  if (!cond) {
    failed++;
    console.error('FAIL ' + msg);
  }
}

var root = path.join(__dirname);
var ps1 = fs.readFileSync(path.join(root, 'Run-Director.ps1'), 'utf8');
var edgePs1 = fs.readFileSync(path.join(root, 'Director-EdgeBrowser.ps1'), 'utf8');
var manageExtPs1 = fs.readFileSync(path.join(root, 'Manage-DirectorExtensions.ps1'), 'utf8');
var manageExtCmd = fs.readFileSync(path.join(root, 'Manage-DirectorExtensions.cmd'), 'utf8');
var sync = fs.readFileSync(path.join(root, 'Sync-WebPublish.ps1'), 'utf8');
var startCmd = fs.readFileSync(path.join(root, 'Start.cmd'), 'utf8');
var startPs1 = fs.readFileSync(path.join(root, 'Start-Director.ps1'), 'utf8');
var sources = require('./test-director-sources').loadDirectorSources();

assert(ps1.indexOf('function Open-DirectorBrowser') !== -1, 'Run-Director has Open-DirectorBrowser');
var portFnStart = ps1.indexOf('function Test-DirectorPort8720Free');
var portFnEnd = ps1.indexOf('function Wait-DirectorPort8720Free');
var portFn = ps1.slice(portFnStart, portFnEnd);
assert(portFn.indexOf('Get-NetTCPConnection') === -1,
  'Test-DirectorPort8720Free does not use Get-NetTCPConnection');
assert(portFn.indexOf('GetActiveTcpListeners') !== -1,
  'Test-DirectorPort8720Free uses GetActiveTcpListeners');

assert((startCmd.match(/powershell\s+-NoProfile/gi) || []).length === 1,
  'Start.cmd launches one PowerShell host');
assert(startCmd.indexOf('Start-Director.ps1') !== -1, 'Start.cmd uses Start-Director.ps1');
assert(!/powershell[\s\S]*Run-Director\.ps1/i.test(startCmd),
  'Start.cmd does not start Run-Director in a second PowerShell');
assert(startPs1.indexOf('Sync-WebPublish.ps1') !== -1, 'Start-Director runs Sync-WebPublish');
assert(startPs1.indexOf('Run-Director.ps1') !== -1, 'Start-Director continues into Run-Director');
assert(startPs1.indexOf('--force-publish') !== -1, 'Start-Director strips --force-publish flag');
assert(startPs1.indexOf('exit $LASTEXITCODE') === -1,
  'Start-Director does not exit with stale LASTEXITCODE after script invokes');
assert(startPs1.indexOf('if ($LASTEXITCODE') === -1,
  'Start-Director does not gate on LASTEXITCODE after Sync-WebPublish');
assert(/exit\s+0\s*$/m.test(startPs1), 'Start-Director exits 0 after normal Run-Director return');

assert(ps1.indexOf('function Invoke-F1DirectorStartupCleanup') !== -1, 'conditional startup cleanup');
assert(/if \(-not \(Test-DirectorPort8720Free\)\) \{[\s\S]*Invoke-F1DirectorStartupCleanup/.test(ps1),
  'skip cleanup when 8720 already free');
assert(ps1.indexOf('Test-DirectorBindLikelyFailed') !== -1, 'bind-fail detection for startup retry');
assert(ps1.indexOf('$DirectorStartMaxAttempts = 3') !== -1, 'up to three Java start attempts');
assert(ps1.indexOf('$DirectorStartRetryDelayMs') !== -1, 'delay between bind retries');
var loopPos = ps1.indexOf('for ($startAttempt = 0; $startAttempt -lt $DirectorStartMaxAttempts; $startAttempt++)');
var waitPos = ps1.indexOf("Write-Host 'Waiting for http://127.0.0.1:8720/api/health", loopPos);
var openAfterReady = ps1.indexOf("Write-Host 'Opening director window...'", loopPos);
assert(loopPos >= 0 && waitPos > loopPos,
  'inside start loop: Java start then health wait (no early browser)');
assert(openAfterReady > loopPos && ps1.indexOf('if ($ready)', openAfterReady - 80) < openAfterReady,
  'browser opens only after health succeeds');
assert(ps1.indexOf('Open-DirectorBrowser', loopPos) === -1 || waitPos < ps1.indexOf('Open-DirectorBrowser', loopPos),
  'Open-DirectorBrowser is not called before health wait in start loop');
assert(ps1.indexOf('Start-DirectorEdgeWithProfile') !== -1,
  'Open-DirectorBrowser uses isolated profile helper');
assert((ps1.match(/Start-DirectorEdgeWithProfile/g) || []).length === 1,
  'single app-mode browser launch via Start-DirectorEdgeWithProfile');
assert(ps1.indexOf('No browser window was opened') !== -1,
  'console explains when browser is skipped after failed start');
assert(ps1.indexOf("'--disable-extensions'") === -1,
  'official Director launch does not pass --disable-extensions');
assert(edgePs1.indexOf("'--disable-extensions'") === -1,
  'Director-EdgeBrowser does not pass --disable-extensions');
assert(edgePs1.indexOf("Join-Path $env:LOCALAPPDATA 'F1-Director\\edge-profile'") !== -1,
  'Director edge profile under LOCALAPPDATA');
assert(edgePs1.indexOf('"--user-data-dir=$profileDir"') !== -1,
  'user-data-dir bound to profile directory');
assert(edgePs1.indexOf("'--no-first-run'") !== -1, 'profile suppresses first-run prompts');
assert(edgePs1.indexOf("'--no-default-browser-check'") !== -1,
  'profile suppresses default-browser check');
assert(edgePs1.indexOf("'--disable-sync'") !== -1,
  'Director profile disables browser sync');
assert(edgePs1.indexOf("'--disable-features=msImplicitSignin,msForceBrowserSignIn'") !== -1,
  'Director profile disables Edge implicit/forced browser sign-in features');
assert(edgePs1.indexOf("'--allow-browser-signin=false'") !== -1,
  'Director profile disables Chromium browser sign-in integration');
assert(edgePs1.indexOf('function Ensure-DirectorEdgeProfileMinimumFontSize') !== -1,
  'Director edge profile sets minimum font size before launch');
assert(edgePs1.indexOf('minimum_font_size') !== -1 &&
  edgePs1.indexOf('Get-DirectorEdgeMinimumFontSize') !== -1,
  'minimum_font_size wired via Get-DirectorEdgeMinimumFontSize');
assert(edgePs1.indexOf('return 11') !== -1,
  'Director edge minimum font size is 11px');
assert(edgePs1.indexOf("Join-Path $profileDir 'Default'") !== -1 &&
  edgePs1.indexOf("'Preferences'") !== -1,
  'minimum font pref targets Default\\Preferences in isolated profile');
var startEdgeFn = edgePs1.slice(edgePs1.indexOf('function Start-DirectorEdgeWithProfile'));
assert(startEdgeFn.indexOf('Ensure-DirectorEdgeProfileMinimumFontSize') !== -1 &&
  startEdgeFn.indexOf('Ensure-DirectorEdgeProfileMinimumFontSize') < startEdgeFn.indexOf('Start-Process'),
  'minimum font pref applied in Start-DirectorEdgeWithProfile before Start-Process');
assert(edgePs1.indexOf('Test-DirectorEdgePreferencesWritable') !== -1,
  'skip pref write when Preferences is locked by running Edge');
assert(edgePs1.indexOf('SOFTWARE\\Policies\\Microsoft\\Edge') === -1,
  'minimum font is not applied via machine Edge policy registry');
assert(edgePs1.indexOf('JavaScriptSerializer') === -1 &&
  edgePs1.indexOf('ConvertFrom-Json') === -1 &&
  edgePs1.indexOf('ConvertTo-Json') === -1,
  'Preferences minimum font is not applied via full JSON round-trip');
assert(edgePs1.indexOf('function Update-DirectorEdgePreferencesMinimumFontSizeText') !== -1,
  'surgical text patch for minimum_font_size in Preferences');
assert(edgePs1.indexOf('function Write-DirectorEdgePreferencesTextAtomic') !== -1 &&
  edgePs1.indexOf('[System.IO.File]::Copy($tmpPath, $PreferencesPath, $true)') !== -1,
  'Preferences write uses temp file then Copy overwrite');
assert(edgePs1.indexOf('[System.IO.File]::Delete($prefsPath)') === -1,
  'Preferences write does not delete live file before move');
assert(edgePs1.indexOf('{{"webkit":{{"webprefs":{{"minimum_font_size":{0}}}}}}}') !== -1,
  'PS 5.1 -f seed string escapes literal braces in Preferences seed');
assert(edgePs1.indexOf('$1"webprefs":{{"{0}":{1}}},') !== -1,
  'PS 5.1 -f webkit insert string escapes literal braces');
assert(edgePs1.indexOf("'\"webkit\"\\s*:\\s*\\{\\s*\\}'") !== -1 &&
  edgePs1.indexOf('\'"webkit":{{"webprefs":{{"{0}":{1}}}}}\'') !== -1,
  'empty webkit object uses replace-without-trailing-comma path');
assert(edgePs1.indexOf('\'{"webkit":{"webprefs":{"minimum_font_size":{0}}}}\'') === -1,
  'broken unescaped Preferences seed -f string is not present');
assert(edgePs1.indexOf('\'"{0}"\\s*:\\s*{1}(?=\\s*[,}}])\' -f') !== -1,
  'PS 5.1 -f alreadyPat regex escapes literal } before lookahead comma/brace');
assert(edgePs1.indexOf('(\'("{0}"\\s*:\\s*)([^,}}]+)\' -f') !== -1,
  'PS 5.1 -f replacePat regex escapes literal } in character class');
assert(edgePs1.indexOf('\'"{0}"\\s*:\\s*{1}(?=\\s*[,}])\' -f') === -1,
  'broken unescaped } in alreadyPat -f format string is not present');
assert(edgePs1.indexOf('(\'("{0}"\\s*:\\s*)([^,}]+)\' -f') === -1,
  'broken unescaped } in replacePat -f format string is not present');
assert(ps1.indexOf('Director-EdgeBrowser.ps1') !== -1, 'Run-Director dot-sources edge profile helpers');

function directorEdgeMinFontSeed(minimumFontSize) {
  return '{"webkit":{"webprefs":{"minimum_font_size":' + minimumFontSize + '}}}';
}

function directorEdgePatchMinFontText(raw, minimumFontSize) {
  var trimmed = (raw == null ? '' : String(raw)).trim();
  if (!trimmed.length) {
    return { ok: true, changed: true, text: directorEdgeMinFontSeed(minimumFontSize) };
  }
  var minKey = 'minimum_font_size';
  var alreadyPat = new RegExp('"' + minKey + '"\\s*:\\s*' + minimumFontSize + '(?=\\s*[,}])');
  if (alreadyPat.test(trimmed)) {
    return { ok: true, changed: false, text: raw };
  }
  var anyMinPat = new RegExp('"' + minKey + '"\\s*:');
  if (anyMinPat.test(trimmed)) {
    var replacePat = new RegExp('("' + minKey + '"\\s*:\\s*)([^,}]+)');
    return {
      ok: true,
      changed: true,
      text: trimmed.replace(replacePat, '$1' + minimumFontSize)
    };
  }
  if (/"webprefs"\s*:\s*\{\s*\}/.test(trimmed)) {
    return {
      ok: true,
      changed: true,
      text: trimmed.replace(
        /"webprefs"\s*:\s*\{\s*\}/,
        '"webprefs":{"' + minKey + '":' + minimumFontSize + '}'
      )
    };
  }
  if (/"webprefs"\s*:\s*\{/.test(trimmed)) {
    return {
      ok: true,
      changed: true,
      text: trimmed.replace(
        /("webprefs"\s*:\s*\{)/,
        '$1"' + minKey + '":' + minimumFontSize + ','
      )
    };
  }
  if (/"webkit"\s*:\s*\{\s*\}/.test(trimmed)) {
    return {
      ok: true,
      changed: true,
      text: trimmed.replace(
        /"webkit"\s*:\s*\{\s*\}/,
        '"webkit":{"webprefs":{"' + minKey + '":' + minimumFontSize + '}}'
      )
    };
  }
  if (/"webkit"\s*:\s*\{/.test(trimmed)) {
    return {
      ok: true,
      changed: true,
      text: trimmed.replace(
        /("webkit"\s*:\s*\{)/,
        '$1"webprefs":{"' + minKey + '":' + minimumFontSize + '},'
      )
    };
  }
  if (/^\s*\{/.test(trimmed)) {
    return {
      ok: true,
      changed: true,
      text: trimmed.replace(
        /(\{)/,
        '$1"webkit":{"webprefs":{"' + minKey + '":' + minimumFontSize + '}},'
      )
    };
  }
  return { ok: false, changed: false, text: raw };
}

var bigTs = '13300000000000000';
var samplePrefs =
  '{"account_info":[{"id":1}],"webkit":{"webprefs":{"default_font_size":16},"other":' + bigTs + '}}';
var patched = directorEdgePatchMinFontText(samplePrefs, 11);
assert(patched.ok && patched.changed, 'patch inserts minimum_font_size into existing webprefs');
assert(patched.text.indexOf('"minimum_font_size":11') !== -1, 'patched prefs set minimum 11');
assert(patched.text.indexOf(bigTs) !== -1,
  'surgical patch preserves large integer literals in Preferences');
assert(directorEdgePatchMinFontText(samplePrefs.replace('"default_font_size":16', '"minimum_font_size":9'), 11).text
  .indexOf('"minimum_font_size":11') !== -1,
  'patch overwrites non-11 minimum_font_size');
assert(!directorEdgePatchMinFontText('{"webkit":{"webprefs":{"minimum_font_size":11}}}', 11).changed,
  'patch no-op when minimum_font_size already 11');
var emptyWebkitPatch = directorEdgePatchMinFontText('{"webkit":{}}', 11);
assert(emptyWebkitPatch.text === '{"webkit":{"webprefs":{"minimum_font_size":11}}}',
  'empty webkit object patched to valid JSON without trailing comma');
assert(manageExtCmd.indexOf('Manage-DirectorExtensions.ps1') !== -1,
  'Manage-DirectorExtensions.cmd invokes ps1');
assert(manageExtPs1.indexOf('Director-EdgeBrowser.ps1') !== -1,
  'manage-extensions shares edge profile module');
assert(manageExtPs1.indexOf('Start-DirectorEdgeWithProfile') !== -1,
  'manage-extensions launches with same profile helper');
assert(manageExtPs1.indexOf('Get-DirectorBrowserExtensionsUrl') !== -1,
  'manage-extensions opens browser extensions page');
assert(edgePs1.indexOf('edge://extensions') !== -1,
  'edge extensions URL defined for Director profile');
assert(ps1.indexOf('Get-DirectorEdgeProfileCommandLineMarker') !== -1,
  'app pid tracking scopes to Director edge profile');

assert(ps1.indexOf('-XX:+TieredCompilation') !== -1, 'JVM TieredCompilation flag');
assert(ps1.indexOf('-XX:TieredStopAtLevel=1') !== -1, 'JVM TieredStopAtLevel=1 flag');
var prefer4 = ps1.indexOf('-Djava.net.preferIPv4Stack=true');
var jarFlag = ps1.indexOf("'-jar'");
assert(prefer4 >= 0 && prefer4 < jarFlag,
  'preferIPv4Stack JVM flag appears before -jar');

assert(sync.indexOf("director.css") !== -1, 'Sync publishes director.css');
assert(sync.indexOf("director-app.js") !== -1, 'Sync publishes director-app.js');
assert(sync.indexOf('.publish-stamp') !== -1, 'Sync uses source stamp manifest');
assert(sync.indexOf('ForcePublish') !== -1, 'Sync supports -ForcePublish');
assert(sync.indexOf('PUBLISH_SKIPPED=1') !== -1, 'Sync emits skip marker on stamp hit');

assert(sources.html.indexOf('<link rel="stylesheet" href="director.css">') !== -1, 'shell links CSS');
assert(sources.html.indexOf('<script src="director-app.js"></script>') !== -1, 'shell loads app JS');
assert(sources.css.length > 10000, 'director.css extracted');
assert(sources.app.length > 50000, 'director-app.js extracted');

assert(sources.app.indexOf('healthEverOk') !== -1, 'boot health tracks first success');
assert(sources.app.indexOf('HEALTH_BOOT_POLL_MS') !== -1, 'faster boot health polling');
assert(sources.app.indexOf("statusEl.textContent = '连接中'") !== -1,
  'boot/connecting visible label in app');
assert(sources.app.indexOf("statusEl.title = 'Director：正在连接服务…'") !== -1,
  'boot status tooltip in app');
assert(sources.html.indexOf('>连接中</span>') !== -1 && sources.html.indexOf('id="rcStatus"') !== -1,
  'boot visible label in HTML');
assert(sources.html.indexOf('title="Director：正在连接服务…"') !== -1,
  'boot status tooltip in HTML');
assert(sources.app.indexOf("statusEl.textContent = '已连接'") !== -1,
  'connected visible label in app');
assert(sources.app.indexOf('statusEl.title = msg') !== -1,
  'connected health details in tooltip');

assert(startCmd.indexOf('All stopped. You can close this window.') !== -1,
  'Start.cmd prints immediate-exit success message');
assert(!/All stopped\. You can close this window\.[\s\S]*timeout \/t 3/i.test(startCmd),
  'Start.cmd does not wait after All stopped success path');

var stopFnStart = ps1.indexOf('function Stop-F1Director');
var stopFnEnd = ps1.indexOf('function Test-Health');
var stopFn = ps1.slice(stopFnStart, stopFnEnd);
assert(stopFn.indexOf('FastLeftoversWhenClean') !== -1,
  'Stop-F1Director supports fast everyday-close leftovers');
assert(stopFn.indexOf('Stop-Port8720ListenerLeftovers') !== -1,
  'Stop-F1Director delegates port kill via Stop-Port8720ListenerLeftovers');
var portLeftoverFnStart = ps1.indexOf('function Stop-Port8720ListenerLeftovers');
var portLeftoverFnEnd = ps1.indexOf('function Stop-F1Director');
var portLeftoverFn = ps1.slice(portLeftoverFnStart, portLeftoverFnEnd);
assert(portLeftoverFn.indexOf('Test-DirectorPort8720Free') !== -1,
  'port leftover kill checks listeners before Get-NetTCPConnection');
assert(/if \(Test-DirectorPort8720Free\) \{ return \}/.test(portLeftoverFn),
  'port leftover kill skips Get-NetTCPConnection when 8720 is free');
assert(ps1.indexOf('$script:DirectorStopUsedFastLeftovers') !== -1,
  'fast leftover stop uses script-scoped flag (no success-stream return)');
assert(stopFn.indexOf('return $false') === -1 && stopFn.indexOf('return $true') === -1,
  'Stop-F1Director does not return booleans to the success stream');
assert(/Stop-F1Director -FastLeftoversWhenClean/.test(ps1),
  'run loop stop uses fast leftover mode');
assert(/if \(-not \$script:DirectorStopUsedFastLeftovers\) \{[\s\S]*Start-Sleep -Milliseconds 150/.test(ps1),
  '150ms post-stop sleep skipped on fast everyday close');

var byeGrace = ps1.match(/\$GoodbyeGraceSec = (\d+)/);
assert(byeGrace && Number(byeGrace[1]) === 3, 'GoodbyeGraceSec stays 3');
assert(ps1.indexOf('function Test-DirectorAppUiGoneReadyToStop') !== -1,
  'tracks app window/pid for fast everyday close');
assert(ps1.indexOf('function Update-DirectorAppTracking') !== -1,
  'resolves --app hwnd and pid after ready');
assert(ps1.indexOf('$PendingGoodbyeLoopSleepMs = 50') !== -1,
  'tighter poll interval while goodbye is pending');
assert(ps1.indexOf('$AppWindowGoneCushionMs = 150') !== -1,
  'cushion before hwnd/pid gone counts as real close');
assert(/if \(\$hb\.Ok -and \$hb\.PendingStopUtc\) \{[\s\S]*\$loopSleepMs = \$PendingGoodbyeLoopSleepMs/.test(ps1),
  'main loop tightens sleep during pending goodbye');
assert(ps1.indexOf('DirectorAppWindow') !== -1,
  'user32 DirectorAppWindow helper for hwnd checks');
assert(ps1.indexOf('--app=*director.html*') !== -1,
  'app browser pid matched by director.html --app command line');
assert(ps1.indexOf('F1-Director\\edge-profile') !== -1 ||
    ps1.indexOf('Get-DirectorEdgeProfileCommandLineMarker') !== -1,
  'app browser pid also matched by Director profile marker');
assert(ps1.indexOf('FindDirectorWindowByTitle') === -1,
  'no global title scan for app window (avoids console/Cursor false match)');
assert(ps1.indexOf('Director Console", StringComparison.OrdinalIgnoreCase') !== -1,
  'excludes F1 Director Console from app title match');
assert(ps1.indexOf('$script:DirectorAppHadWindow') !== -1,
  'tracks whether a real app hwnd was ever bound');
var trackFnStart = ps1.indexOf('function Update-DirectorAppTracking');
var trackFnEnd = ps1.indexOf('function Test-DirectorAppUiAlive');
var trackFn = ps1.slice(trackFnStart, trackFnEnd);
assert(trackFn.indexOf('DirectorAppTrackingLocked) { return') === -1,
  'Update-DirectorAppTracking keeps resolving hwnd after pid is known');

assert(!/\$(?:pid)(?![\w:])\s*=/i.test(ps1),
  'Run-Director.ps1 must not assign to $PID/$pid (read-only automatic variable on PS 5.1)');

function directorAppTitleMatches(title) {
  if (!title) return false;
  if (/Director Console/i.test(title)) return false;
  return title.indexOf('\u5BFC\u64AD\u53F0') >= 0;
}
assert(!directorAppTitleMatches('F1 Director Console'), 'console title is not app window');
assert(!directorAppTitleMatches('F1-Director - Cursor'), 'generic Director token is not enough');
assert(directorAppTitleMatches('F1 \u5BFC\u64AD\u53F0 \u00B7 Director \u00B7 v1.2.3'), '导播台 title is app window');

function appUiAlive(state) {
  if (!state.tracked) return true;
  if (!state.pidOk) return false;
  if (!state.hadWindow) return true;
  if (state.hwndOk) return true;
  if (state.rebindHwnd) return true;
  return false;
}

function appUiGoneReady(state, cushionMs) {
  if (!state.tracked) return false;
  if (appUiAlive(state)) {
    state.goneSince = null;
    return false;
  }
  if (state.goneSince == null) {
    state.goneSince = 0;
    return false;
  }
  return (state.nowMs - state.goneSince) >= cushionMs;
}

var cushion = 150;
var pidOnly = {
  tracked: true, pidOk: true, hadWindow: false,
  hwndOk: false, rebindHwnd: false, goneSince: null, nowMs: 0
};
assert(appUiAlive(pidOnly) === true, 'pid-only before hwnd resolves stays alive');
assert(appUiGoneReady(pidOnly, cushion) === false, 'no fast close before first app hwnd');

var realClose = {
  tracked: true, pidOk: false, hadWindow: true,
  hwndOk: false, rebindHwnd: false, goneSince: null, nowMs: 0
};
realClose.nowMs = 149;
assert(appUiGoneReady(realClose, cushion) === false, 'exit waits for cushion');
realClose.nowMs = 150;
assert(appUiGoneReady(realClose, cushion) === true, 'pid exit skips remaining goodbye grace');

var windowGone = {
  tracked: true, pidOk: true, hadWindow: true,
  hwndOk: false, rebindHwnd: false, goneSince: null, nowMs: 149
};
assert(appUiGoneReady(windowGone, cushion) === false,
  'hwnd gone with living pid waits for cushion');
windowGone.nowMs = 150;
assert(appUiGoneReady(windowGone, cushion) === true,
  'hwnd gone with no replacement on same pid counts as close');

var f5Rebind = {
  tracked: true, pidOk: true, hadWindow: true,
  hwndOk: false, rebindHwnd: true, goneSince: null, nowMs: 0
};
assert(appUiGoneReady(f5Rebind, cushion) === false,
  'replacement hwnd for same living pid is not a real close');

var byePending = { pendingSince: 1000, nowMs: 2500, graceSec: 3, uiGone: false };
function pendingGoodbyeStop(p) {
  if ((p.nowMs - p.pendingSince) / 1000 >= p.graceSec) return 'full-grace';
  if (p.uiGone) return 'fast-ui';
  return null;
}
assert(pendingGoodbyeStop(byePending) === null, 'goodbye keeps 3s grace while ui alive');
byePending.uiGone = true;
assert(pendingGoodbyeStop(byePending) === 'fast-ui', 'goodbye ends early when ui gone');
byePending.uiGone = false;
byePending.nowMs = 4000;
assert(pendingGoodbyeStop(byePending) === 'full-grace', 'goodbye still honors 3s when ui alive');

function bindLikelyFailed(state) {
  if (state.javaExited) return true;
  if (!state.portFree) {
    if (state.javaAlive) return false;
    return true;
  }
  return true;
}
assert(bindLikelyFailed({ javaExited: true, portFree: true, javaAlive: false }) === true,
  'bind fail: Java exited => retry');
assert(bindLikelyFailed({ javaExited: false, portFree: false, javaAlive: true }) === false,
  'bind ok: port listening and Java alive => no retry');
assert(bindLikelyFailed({ javaExited: false, portFree: true, javaAlive: true }) === true,
  'bind fail: port still free after wait => retry');
assert(bindLikelyFailed({ javaExited: false, portFree: false, javaAlive: false }) === true,
  'bind fail: port busy but Java gone => retry');

if (failed) {
  console.error(failed + ' failed');
  process.exit(1);
}
console.log('startup-preview ok');