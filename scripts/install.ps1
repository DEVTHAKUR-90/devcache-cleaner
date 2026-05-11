# DevCache Cleaner — Windows Installer
#
# Pulls directly from a fresh GitHub clone — no npm publish needed.
#
# Install (PowerShell 5.1 or 7+):
#   irm https://raw.githubusercontent.com/DEVTHAKUR-90/devcache-cleaner/main/scripts/install.ps1 | iex
#
# Uninstall:
#   $env:DEVCACHE_UNINSTALL=1; irm https://raw.githubusercontent.com/DEVTHAKUR-90/devcache-cleaner/main/scripts/install.ps1 | iex
#
# Custom branch / dir:
#   $env:DEVCACHE_BRANCH='dev'; $env:DEVCACHE_DIR='C:\tools\devcache'; irm ... | iex

# CRITICAL: when run via `irm | iex`, the body executes inside the user's
# interactive PowerShell session. Calling `exit 1` would close the user's
# terminal. We wrap the whole body in a script block invoked with `&` so
# every `return` statement stays scoped to the block.

& {
    # ── PS 7+ native command error policy ────────────────────────────────
    # In PowerShell 7.4+, $PSNativeCommandUseErrorActionPreference defaults
    # to $true: any native command (npm, git, node) writing to stderr OR
    # exiting non-zero throws a terminating error when ErrorActionPreference
    # is 'Stop'. That breaks normal git/npm output (both write progress to
    # stderr). We disable it locally and check $LASTEXITCODE explicitly.
    #
    # Setting an unknown automatic variable in PS 5.1 is harmless (it just
    # creates a new scope-local variable PS never reads), so we set it
    # unconditionally — no version check needed.
    $PSNativeCommandUseErrorActionPreference = $false

    # 'Continue' (not 'Stop') so non-terminating errors — like info
    # messages git writes to its error stream — don't abort the script.
    # Real failures are caught via $LASTEXITCODE in Invoke-Native, or via
    # try/catch around cmdlets we DO want strict.
    $ErrorActionPreference = 'Continue'

    # ── Force UTF-8 output ───────────────────────────────────────────────
    # Old Windows consoles default to cp437 / cp1252 and would render
    # the Unicode bullets / box-drawing as garbage. We use ASCII-only
    # markers (`[ok]`, `[!]`, `[x]`, `+--+`) so it works regardless, but
    # set OutputEncoding anyway so any user-visible text from npm / git
    # (which DO use Unicode) renders correctly.
    try {
        [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
        $OutputEncoding = [System.Text.Encoding]::UTF8
    } catch {
        # Some restricted hosts (ConstrainedLanguage mode) reject this.
        # Not fatal — we use ASCII for our own output anyway.
    }

    # ── Config ───────────────────────────────────────────────────────────
    $Repo       = if ($env:DEVCACHE_REPO)   { $env:DEVCACHE_REPO }   else { 'https://github.com/DEVTHAKUR-90/devcache-cleaner.git' }
    $Branch     = if ($env:DEVCACHE_BRANCH) { $env:DEVCACHE_BRANCH } else { 'main' }
    $InstallDir = if ($env:DEVCACHE_DIR)    { $env:DEVCACHE_DIR }    else { Join-Path $env:USERPROFILE '.devcache-cleaner' }

    # Treat DEVCACHE_UNINSTALL as a flag (any non-empty value triggers it).
    # We check below; documented values: 1 / true / yes.
    $shouldUninstall = $false
    if ($env:DEVCACHE_UNINSTALL) {
        $val = $env:DEVCACHE_UNINSTALL.ToString().Trim().ToLowerInvariant()
        $shouldUninstall = ($val -in @('1', 'true', 'yes', 'y'))
    }

    # ── Helpers ──────────────────────────────────────────────────────────
    function Write-Banner {
        Write-Host ''
        Write-Host '+------------------------------------------+' -ForegroundColor Cyan
        Write-Host '|   DevCache Cleaner - Installer           |' -ForegroundColor Cyan
        Write-Host '|   github.com/DEVTHAKUR-90                |' -ForegroundColor Cyan
        Write-Host '+------------------------------------------+' -ForegroundColor Cyan
        Write-Host ''
    }
    function Test-Cmd { param([string]$Name) [bool](Get-Command $Name -ErrorAction SilentlyContinue) }
    function Step    { param([string]$Msg)  Write-Host "  $Msg" -ForegroundColor Gray }
    function Success { param([string]$Msg)  Write-Host "[ok] $Msg" -ForegroundColor Green }
    function Warn    { param([string]$Msg)  Write-Host "[!] $Msg" -ForegroundColor Yellow }
    function Fail    { param([string]$Msg)  Write-Host "[x] $Msg" -ForegroundColor Red }

    # Refresh the current process's PATH from the registry — npm install -g
    # writes to the User PATH but the running session keeps its old copy,
    # so without this, `Test-Cmd 'devcache'` returns false on first install.
    # We dedupe entries to avoid double-semicolons and duplicate paths.
    function Update-PathFromRegistry {
        $machine = ''
        $user    = ''
        try { $machine = [Environment]::GetEnvironmentVariable('Path', 'Machine') } catch { }
        try { $user    = [Environment]::GetEnvironmentVariable('Path', 'User') }    catch { }

        $entries = @()
        foreach ($block in @($machine, $user)) {
            if ($block) {
                # Split on ';', drop empty entries (which would manifest as
                # `;;` in the input — possible with malformed PATH).
                foreach ($e in $block.Split(';')) {
                    $trimmed = $e.Trim()
                    if ($trimmed -and ($entries -notcontains $trimmed)) {
                        $entries += $trimmed
                    }
                }
            }
        }
        if ($entries.Count -gt 0) {
            $env:Path = $entries -join ';'
        }
    }

    # Run an external command and throw on non-zero exit. Required because
    # we set PSNativeCommandUseErrorActionPreference=$false locally — non-zero
    # exits no longer auto-throw, so we check explicitly.
    function Invoke-Native {
        param(
            [Parameter(Mandatory)] [string]$Label,
            [Parameter(Mandatory)] [scriptblock]$Cmd
        )
        Step "$Label..."
        $global:LASTEXITCODE = 0
        & $Cmd
        $code = $LASTEXITCODE
        if ($code -ne 0) {
            throw "$Label failed (exit code $code)."
        }
    }

    # Best-effort native call — used for things like `npm uninstall -g`
    # where a non-zero exit is expected (package not installed). Swallows
    # both stderr and non-zero codes.
    function Invoke-NativeQuiet {
        param([Parameter(Mandatory)] [scriptblock]$Cmd)
        $global:LASTEXITCODE = 0
        try { & $Cmd 2>&1 | Out-Null } catch { }
    }

    # Push-Location with a guard: only Pop if Push succeeded. Without this,
    # a failed Push followed by a Pop in finally would pop the PARENT
    # shell's location stack — silently changing the user's directory.
    function Invoke-InDir {
        param(
            [Parameter(Mandatory)] [string]$Path,
            [Parameter(Mandatory)] [scriptblock]$Body
        )
        $pushed = $false
        try {
            Push-Location -Path $Path -ErrorAction Stop
            $pushed = $true
            & $Body
        } finally {
            if ($pushed) { Pop-Location }
        }
    }

    # ── Uninstall mode ───────────────────────────────────────────────────
    if ($shouldUninstall) {
        Write-Banner
        Warn 'Uninstalling devcache-cleaner...'

        $removalOk = $true
        if (Test-Cmd 'npm') {
            # Best-effort unlink; ignore failure if it was never linked.
            Invoke-NativeQuiet { npm uninstall -g devcache-cleaner }
        }

        if (Test-Path $InstallDir) {
            try {
                Remove-Item -Recurse -Force -ErrorAction Stop $InstallDir
                Success "Removed $InstallDir"
            } catch {
                Warn "Could not fully remove $InstallDir : $($_.Exception.Message)"
                Warn 'Some files may be in use by another process.'
                $removalOk = $false
            }
        }
        if ($removalOk) { Success 'Uninstalled.' } else { Warn 'Uninstall completed with warnings.' }
        return
    }

    Write-Banner

    # ── Prereqs ──────────────────────────────────────────────────────────
    if (-not (Test-Cmd 'node')) {
        Fail 'Node.js is not installed. Install from https://nodejs.org'
        return
    }

    # `node -v` returns "vX.Y.Z\n". We coerce to string and pluck the FIRST
    # line — defensive against multi-line output (warnings, .npmrc parse
    # messages, etc) which would otherwise turn $nodeVer into an array and
    # break .TrimStart().Split().
    $nodeMajor = $null
    try {
        $rawVer = & node -v 2>$null
        if (-not $rawVer) { throw 'node -v returned empty' }
        # Force string, take first line, trim whitespace.
        $nodeVer = ([string]($rawVer | Select-Object -First 1)).Trim()
        if ($nodeVer -notmatch '^v?\d+\.\d+\.\d+') {
            throw "unexpected version format: '$nodeVer'"
        }
        $nodeMajor = [int]($nodeVer.TrimStart('v').Split('.')[0])
    } catch {
        Fail "Could not parse Node.js version: $($_.Exception.Message)"
        return
    }
    if ($nodeMajor -lt 18) {
        Fail "Node.js v18+ required. Current: $nodeVer"
        return
    }
    Success "Node.js $nodeVer detected"

    if (-not (Test-Cmd 'npm')) {
        Fail 'npm not found on PATH (should ship with Node.js).'
        return
    }

    if (-not (Test-Cmd 'git')) {
        Fail 'git is required. Install from https://git-scm.com'
        return
    }
    Success 'git detected'

    # ── Clone or update ──────────────────────────────────────────────────
    try {
        if (Test-Path (Join-Path $InstallDir '.git')) {
            Step "Updating existing install at $InstallDir..."
            Invoke-InDir -Path $InstallDir -Body {
                Invoke-Native -Label 'Fetching latest'   -Cmd { git fetch --quiet origin $Branch 2>&1 }
                # Verify the remote-tracking ref before resetting — gives a
                # clear error if the branch was renamed/deleted upstream.
                $hasRef = $false
                try {
                    git rev-parse --verify --quiet "origin/$Branch" 2>$null | Out-Null
                    $hasRef = ($LASTEXITCODE -eq 0)
                } catch { $hasRef = $false }
                if (-not $hasRef) {
                    throw "Remote branch 'origin/$Branch' does not exist locally. Try `$env:DEVCACHE_BRANCH=main."
                }
                Invoke-Native -Label 'Resetting to origin' -Cmd { git reset --hard "origin/$Branch" --quiet 2>&1 }
            }
        } else {
            if (Test-Path $InstallDir) {
                Step "Removing stale directory at $InstallDir..."
                Remove-Item -Recurse -Force $InstallDir
            }
            Invoke-Native -Label "Cloning $Repo (branch: $Branch)" -Cmd {
                git clone --quiet --depth 1 --branch $Branch $Repo $InstallDir 2>&1
            }
        }

        # ── Build ────────────────────────────────────────────────────────
        # IMPORTANT: always run `npm install` even on update — when the
        # repo's package.json changes, stale node_modules causes weird
        # build failures. npm install is idempotent and fast on no-change.
        Invoke-InDir -Path $InstallDir -Body {
            Invoke-Native -Label 'Installing dependencies'   -Cmd { npm install --no-audit --no-fund --loglevel=error 2>&1 }
            Invoke-Native -Label 'Compiling CLI'             -Cmd { npm run build:cli 2>&1 }
            Invoke-Native -Label 'Linking devcache globally' -Cmd { npm install -g . --no-audit --no-fund --loglevel=error 2>&1 }
        }
    } catch {
        Fail $_.Exception.Message
        if ($env:DEVCACHE_DEBUG) {
            Write-Host $_.ScriptStackTrace -ForegroundColor DarkGray
        } else {
            Warn 'Set $env:DEVCACHE_DEBUG=1 and re-run for a stack trace.'
        }
        return
    }

    # ── Verify ───────────────────────────────────────────────────────────
    Update-PathFromRegistry

    # Belt-and-braces: even if PATH refresh missed a quirky install, we can
    # locate the binary explicitly via npm's prefix.
    $npmBin = $null
    try {
        $rawPrefix = & npm prefix -g 2>$null
        if ($rawPrefix) { $npmBin = ([string]($rawPrefix | Select-Object -First 1)).Trim() }
    } catch { }
    $explicitPath = if ($npmBin) { Join-Path $npmBin 'devcache.cmd' } else { $null }

    Write-Host ''
    if (Test-Cmd 'devcache') {
        Success "Installed at: $InstallDir"
        Success 'Run: devcache'
        Write-Host ''
    } elseif ($explicitPath -and (Test-Path $explicitPath)) {
        Success "Installed at: $InstallDir"
        Warn 'devcache.cmd is on disk but not yet on this session''s PATH.'
        Warn 'Open a new PowerShell window, or run directly:'
        Write-Host "    & '$explicitPath'" -ForegroundColor Yellow
        Write-Host ''
    } else {
        Warn 'Install completed, but devcache binary was not found.'
        if ($npmBin) { Warn "Check $npmBin or your npm global prefix." }
        Write-Host ''
    }
}
