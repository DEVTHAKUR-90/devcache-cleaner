# ⚡ DevCache Cleaner

Clear dev caches and repair Windows in one command.

![Node](https://img.shields.io/badge/Node-%E2%89%A518-339933?style=flat-square&logo=node.js)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?style=flat-square&logo=typescript)
![License](https://img.shields.io/badge/license-MIT-blue?style=flat-square)

A real terminal tool — interactive arrow-key menu, OS-aware command execution, dry-run mode, admin-privilege detection, and a parallel browser UI for one-off lookups.

---

## Install

The install scripts pull straight from this GitHub repo — **no npm publish needed**. Push the code and `irm | iex` works.

**Windows (PowerShell 5.1 or 7+):**

```powershell
irm https://raw.githubusercontent.com/DEVTHAKUR-90/devcache-cleaner/main/scripts/install.ps1 | iex
```

**macOS / Linux:**

```bash
curl -fsSL https://raw.githubusercontent.com/DEVTHAKUR-90/devcache-cleaner/main/scripts/install.sh | bash
```

The installer clones the repo to `~/.devcache-cleaner` (override with `DEVCACHE_DIR`), builds the CLI, and runs `npm install -g .` to put `devcache` on your PATH. Re-running the same command updates the install in place.

**Uninstall:**

```bash
# Unix
DEVCACHE_UNINSTALL=1 curl -fsSL https://raw.githubusercontent.com/DEVTHAKUR-90/devcache-cleaner/main/scripts/install.sh | bash

# Windows
$env:DEVCACHE_UNINSTALL=1; irm https://raw.githubusercontent.com/DEVTHAKUR-90/devcache-cleaner/main/scripts/install.ps1 | iex
```

**Custom branch / install directory:**

```bash
# Unix
DEVCACHE_BRANCH=dev DEVCACHE_DIR=/opt/devcache curl -fsSL https://raw.githubusercontent.com/DEVTHAKUR-90/devcache-cleaner/main/scripts/install.sh | bash

# Windows
$env:DEVCACHE_BRANCH='dev'; $env:DEVCACHE_DIR='C:\tools\devcache'; irm https://raw.githubusercontent.com/DEVTHAKUR-90/devcache-cleaner/main/scripts/install.ps1 | iex
```

Requires Node.js v18+ and git.

### Why this works on PowerShell 5.1 *and* 7+

PowerShell 7.4 changed the default for `$PSNativeCommandUseErrorActionPreference` to `$true`, which makes any native command (npm, git, node) writing to stderr OR exiting non-zero throw a terminating error. That broke a lot of `irm | iex` installers in the wild because npm and git both write status info to stderr by design. Our installer:

1. Wraps the entire body in `& { ... }` — `return` and `throw` stay scoped, so the user's terminal never closes on failure.
2. Sets `$PSNativeCommandUseErrorActionPreference = $false` locally and `$ErrorActionPreference = 'Continue'` so native command stderr isn't fatal.
3. Forces `[Console]::OutputEncoding = UTF-8` so older Windows consoles render text correctly.
4. Refreshes `$env:Path` from the registry after `npm install -g` — without this, the verify check fails on a first install because the running session has a stale PATH.
5. Falls back to `Join-Path (npm prefix -g) 'devcache.cmd'` if the binary isn't on PATH yet.

---

## Usage

```bash
devcache                                # Interactive menu (default)
devcache run npm-cache                  # Run a specific script
devcache run sfc-scannow                # Windows SFC scan (admin required)
devcache run npm-full-reset --dry-run   # Preview only

devcache list                           # Scripts available on your OS
devcache list --all                     # All scripts (every OS)
devcache list --category windows --all  # Windows-only repair scripts
devcache list --json                    # Machine-readable
```

`dcc` works as a shorter alias for `devcache`.

### Options

| Flag         | Where         | Description                                              |
|--------------|---------------|----------------------------------------------------------|
| `--dry-run`  | `run`, default| Preview commands without running them                    |
| `--verbose`  | `run`, default| Stream raw command output (skips spinner)                |
| `--os`       | `run`, `list` | Override OS detection (`windows` / `mac` / `linux`)      |
| `--all`      | `list`        | Include scripts for non-current OSes                     |
| `--force`    | `run`         | Skip the elevation-warning prompt                        |
| `--category` | `list`        | Filter by category (validated)                           |
| `--json`     | `list`        | Output as JSON                                           |

### Exit codes

- `0` — success
- `1` — execution failure, invalid argument, unsupported OS, missing script, non-TTY refusal
- `130` — interrupted (SIGINT / Ctrl+C)
- `143` — terminated (SIGTERM)

---

## What it does

**34 scripts** spanning the whole stack:

- **Package managers:** npm, yarn, pnpm, bun, pip cache + venv reset
- **Frontend tooling:** Vite, Next.js, Turborepo, Jest, Expo / Metro
- **Containers:** Docker system prune, image removal, volume prune, build cache
- **Version control:** git gc, clean untracked
- **JVM:** Gradle and Maven local cache wipes
- **Rust:** Cargo clean
- **System:** Temp files, DNS flush (with multi-resolver fallback for Linux)
- **Windows system repair:** `sfc /scannow`, `dism /checkhealth`, `dism /scanhealth`, `dism /restorehealth`, `chkdsk`, Windows Update cache reset

### Safety layers

- **Cross-platform:** auto-detects Windows, macOS, or Linux and picks the correct command.
- **OS gating:** Windows-only scripts are hidden on macOS / Linux and refuse to run there.
- **Admin gating:** scripts marked `adminRequired` warn if you're not running as administrator / root, with a `--force` bypass.
- **Dry-run mode:** see exactly what would execute before committing.
- **Two-layer danger confirmation:** destructive commands need a y/n confirm; the most destructive (full npm reset, docker prune, chkdsk, etc.) require typing `yes i am sure`.
- **Non-TTY safety:** in scripts or CI without a terminal, the CLI refuses to prompt and exits cleanly.
- **Process tree cleanup:** Ctrl+C kills the entire child process tree (uses `taskkill /T /F` on Windows, SIGTERM → SIGKILL escalation on Unix). No orphaned `npm install` or `git clone` processes.
- **Close-match suggestions:** typo'd a script ID? `devcache run npm-cach` suggests `npm-cache`.

---

## Browser UI

A parallel Vite + React app for browsing, searching, and exporting scripts as `.sh` / `.bat` batch files. Same source of truth as the CLI — adding a script to `src/data/scripts.ts` lights it up everywhere.

```bash
git clone https://github.com/DEVTHAKUR-90/devcache-cleaner.git
cd devcache-cleaner
npm install
npm run dev          # browser UI on http://localhost:5173
npm run build:cli    # compile the CLI to cli/dist/
npm run start:cli    # run the compiled CLI
npm run dev:cli      # hot-reload the CLI source
```

The web UI's `.bat` download generator handles the `%i` → `%%i` translation for FOR loops, so downloaded batch files run correctly when double-clicked.

---

## Project Structure

```
devcache-cleaner/
├── cli/                     # Real Node CLI
│   ├── index.ts             # Entry point (shebang on line 1)
│   ├── commands/            # interactive | run | list
│   ├── engine/              # executor | os-detect | safety | admin
│   └── ui/                  # banner | logger | spinner
├── src/                     # React web UI
│   ├── App.tsx
│   └── data/
│       └── scripts.ts       # ⭐ Shared source of truth
├── scripts/
│   ├── install.sh           # GitHub-direct curl|bash installer
│   └── install.ps1          # GitHub-direct irm|iex installer
├── package.json
├── tsconfig.json            # web build config
└── tsconfig.cli.json        # CLI build config (NodeNext, ES2022)
```

---

## Adding a Script

Edit `src/data/scripts.ts`:

```ts
{
  id: "my-thing",
  label: "Clear My Thing",
  category: "system",
  description: "Wipes my-thing's cache.",
  tags: ["my-thing", "cache"],
  // Optional: restrict to specific OSes
  osSupport: ["mac", "linux"],
  // Optional: warns about elevation
  adminRequired: true,
  // Optional: requires explicit confirmation
  danger: true,
  commands: {
    windows: "echo 'Not supported on Windows'",
    mac:     "rm -rf ~/.my-thing-cache",
    linux:   "rm -rf ~/.my-thing-cache",
  },
}
```

It surfaces in the CLI list, the interactive picker, and the browser UI on the next build.

---

## License

MIT © [DEVTHAKUR-90](https://github.com/DEVTHAKUR-90)
