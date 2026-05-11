// src/data/scripts.ts
// Shared source of truth for both the React UI and the Node CLI.
// Each script declares which OSes it supports and whether it needs admin/sudo.

export type OS = "windows" | "mac" | "linux";

export type Category =
  | "npm"
  | "yarn"
  | "pnpm"
  | "bun"
  | "pip"
  | "docker"
  | "git"
  | "gradle"
  | "maven"
  | "system"
  | "windows";

// Frozen list — used for runtime validation of `--category` flags.
export const ALL_CATEGORIES: readonly Category[] = [
  "npm", "yarn", "pnpm", "bun", "pip", "docker", "git",
  "gradle", "maven", "system", "windows",
] as const;

export interface Script {
  id: string;
  label: string;
  category: Category;
  description: string;
  /**
   * Per-OS commands. The string is run via `cmd.exe /c <str>` on Windows,
   * `bash -c <str>` on Linux, `zsh -c <str>` on macOS. For Windows commands
   * that use FOR loops, use single `%i` (interactive cmd.exe form). The web
   * UI's batch generator transforms these to `%%i` for downloaded .bat files.
   */
  commands: Record<OS, string>;
  /** When set, only these OSes are valid; defaults to all three. */
  osSupport?: OS[];
  /** True when the command needs Administrator (Windows) or sudo (Unix). */
  adminRequired?: boolean;
  /** Marks destructive commands so the CLI/UI confirm before running. */
  danger?: boolean;
  tags: string[];
}

export interface CategoryMeta {
  id: Category | "all";
  label: string;
  icon: string;
}

export interface OSOption {
  id: OS;
  label: string;
  icon: string;
}

/** Returns true if `script` runs on `os`. Missing osSupport ⇒ all OSes. */
export function isOSSupported(script: Script, os: OS): boolean {
  if (!script.osSupport || script.osSupport.length === 0) return true;
  return script.osSupport.includes(os);
}

/** Type guard: validates a string as a Category. */
export function isCategory(s: string): s is Category {
  return (ALL_CATEGORIES as readonly string[]).includes(s);
}

// ─── SCRIPTS ──────────────────────────────────────────────────────────────────
export const SCRIPTS: Script[] = [
  // ─── NPM ──────────────────────────────────────────────────────────────────
  {
    id: "npm-cache",
    label: "Clear NPM Cache",
    category: "npm",
    description: "Wipes the npm package cache from your system.",
    tags: ["npm", "node", "cache"],
    commands: {
      windows: "npm cache clean --force",
      mac: "npm cache clean --force",
      linux: "npm cache clean --force",
    },
  },
  {
    id: "npm-modules",
    label: "Delete node_modules",
    category: "npm",
    description: "Removes the node_modules folder from the current project.",
    tags: ["npm", "node", "modules"],
    danger: true,
    commands: {
      windows: "if exist node_modules rmdir /s /q node_modules",
      mac: "rm -rf node_modules",
      linux: "rm -rf node_modules",
    },
  },
  {
    id: "npm-lock",
    label: "Delete package-lock.json",
    category: "npm",
    description: "Removes the package-lock.json to force a fresh install.",
    tags: ["npm", "node", "lock"],
    commands: {
      windows: "if exist package-lock.json del /f /q package-lock.json",
      mac: "rm -f package-lock.json",
      linux: "rm -f package-lock.json",
    },
  },
  {
    id: "npm-full-reset",
    label: "Full NPM Reset",
    category: "npm",
    description: "Removes node_modules, lock file, clears cache, and reinstalls.",
    tags: ["npm", "node", "reset", "full"],
    danger: true,
    commands: {
      windows:
        "if exist node_modules rmdir /s /q node_modules && if exist package-lock.json del /f /q package-lock.json && npm cache clean --force && npm install",
      mac: "rm -rf node_modules package-lock.json && npm cache clean --force && npm install",
      linux:
        "rm -rf node_modules package-lock.json && npm cache clean --force && npm install",
    },
  },

  // ─── VITE / NEXT / TURBO / JEST / EXPO ────────────────────────────────────
  {
    id: "vite-cache",
    label: "Clear Vite Cache",
    category: "npm",
    description: "Removes the Vite build cache from node_modules/.vite.",
    tags: ["vite", "cache", "build"],
    commands: {
      windows: "if exist node_modules\\.vite rmdir /s /q node_modules\\.vite",
      mac: "rm -rf node_modules/.vite",
      linux: "rm -rf node_modules/.vite",
    },
  },
  {
    id: "next-cache",
    label: "Clear Next.js Cache",
    category: "npm",
    description: "Removes the .next build directory and cache.",
    tags: ["next", "nextjs", "cache", "build"],
    commands: {
      windows: "if exist .next rmdir /s /q .next",
      mac: "rm -rf .next",
      linux: "rm -rf .next",
    },
  },
  {
    id: "turbo-cache",
    label: "Clear Turborepo Cache",
    category: "npm",
    description: "Removes the local Turborepo cache.",
    tags: ["turbo", "turborepo", "monorepo", "cache"],
    commands: {
      windows: "if exist .turbo rmdir /s /q .turbo",
      mac: "rm -rf .turbo",
      linux: "rm -rf .turbo",
    },
  },
  {
    id: "jest-cache",
    label: "Clear Jest Cache",
    category: "npm",
    description: "Clears Jest's transform cache.",
    tags: ["jest", "testing", "cache"],
    commands: {
      windows: "npx jest --clearCache",
      mac: "npx jest --clearCache",
      linux: "npx jest --clearCache",
    },
  },
  {
    id: "expo-cache",
    label: "Clear Expo Cache",
    category: "npm",
    description: "Clears the Expo bundler and Metro cache.",
    tags: ["expo", "react-native", "metro", "cache"],
    commands: {
      windows: "npx expo start --clear",
      mac: "npx expo start --clear",
      linux: "npx expo start --clear",
    },
  },

  // ─── YARN ─────────────────────────────────────────────────────────────────
  {
    id: "yarn-cache",
    label: "Clear Yarn Cache",
    category: "yarn",
    description: "Clears the Yarn package cache directory.",
    tags: ["yarn", "cache"],
    commands: {
      windows: "yarn cache clean",
      mac: "yarn cache clean",
      linux: "yarn cache clean",
    },
  },
  {
    id: "yarn-modules",
    label: "Delete node_modules + Reinstall (Yarn)",
    category: "yarn",
    description: "Removes node_modules in a Yarn project and reinstalls.",
    tags: ["yarn", "modules", "reset"],
    danger: true,
    commands: {
      windows:
        "if exist node_modules rmdir /s /q node_modules && yarn install",
      mac: "rm -rf node_modules && yarn install",
      linux: "rm -rf node_modules && yarn install",
    },
  },

  // ─── PNPM ─────────────────────────────────────────────────────────────────
  {
    id: "pnpm-cache",
    label: "Clear pnpm Store",
    category: "pnpm",
    description: "Prunes the pnpm store to remove unused packages.",
    tags: ["pnpm", "cache", "store"],
    commands: {
      windows: "pnpm store prune",
      mac: "pnpm store prune",
      linux: "pnpm store prune",
    },
  },
  {
    id: "pnpm-modules",
    label: "Delete node_modules + Reinstall (pnpm)",
    category: "pnpm",
    description: "Removes node_modules in a pnpm project and reinstalls.",
    tags: ["pnpm", "modules", "reset"],
    danger: true,
    commands: {
      windows:
        "if exist node_modules rmdir /s /q node_modules && pnpm install",
      mac: "rm -rf node_modules && pnpm install",
      linux: "rm -rf node_modules && pnpm install",
    },
  },

  // ─── BUN ──────────────────────────────────────────────────────────────────
  {
    id: "bun-cache",
    label: "Clear Bun Cache",
    category: "bun",
    description: "Removes the Bun install cache.",
    tags: ["bun", "cache"],
    commands: {
      windows: "bun pm cache rm",
      mac: "bun pm cache rm",
      linux: "bun pm cache rm",
    },
  },

  // ─── PIP ──────────────────────────────────────────────────────────────────
  {
    id: "pip-cache",
    label: "Clear Pip Cache",
    category: "pip",
    description: "Purges all pip cached wheels and packages.",
    tags: ["pip", "python", "cache"],
    commands: {
      windows: "pip cache purge",
      mac: "pip cache purge",
      linux: "pip cache purge",
    },
  },
  {
    id: "pip-pip3-cache",
    label: "Clear pip3 Cache",
    category: "pip",
    description: "Purges all pip3 cached wheels and packages.",
    tags: ["pip3", "python", "cache"],
    commands: {
      windows: "pip3 cache purge",
      mac: "pip3 cache purge",
      linux: "pip3 cache purge",
    },
  },
  {
    id: "python-venv",
    label: "Remove Python venv",
    category: "pip",
    description: "Removes the local Python virtual environment folder.",
    tags: ["python", "venv", "virtualenv"],
    danger: true,
    commands: {
      windows:
        "if exist .venv rmdir /s /q .venv & if exist venv rmdir /s /q venv",
      mac: "rm -rf .venv venv",
      linux: "rm -rf .venv venv",
    },
  },

  // ─── DOCKER ───────────────────────────────────────────────────────────────
  {
    id: "docker-prune",
    label: "Docker System Prune",
    category: "docker",
    description:
      "Removes all stopped containers, dangling images, and unused networks.",
    tags: ["docker", "prune", "containers"],
    danger: true,
    commands: {
      windows: "docker system prune -f",
      mac: "docker system prune -f",
      linux: "docker system prune -f",
    },
  },
  {
    id: "docker-images",
    label: "Remove All Docker Images",
    category: "docker",
    description: "Deletes all local Docker images.",
    tags: ["docker", "images"],
    danger: true,
    commands: {
      // Windows: PowerShell-based approach works in BOTH cmd.exe /c and as a
      // .bat file (no FOR loop with %% / % ambiguity). It also handles the
      // empty-list case gracefully.
      windows:
        "powershell -NoProfile -Command \"$ids = docker images -q; if ($ids) { docker rmi -f $ids } else { Write-Host 'No images to remove' }\"",
      mac: "docker images -q | xargs -r docker rmi -f 2>/dev/null || echo 'No images to remove'",
      linux:
        "docker images -q | xargs -r docker rmi -f 2>/dev/null || echo 'No images to remove'",
    },
  },
  {
    id: "docker-volumes",
    label: "Prune Docker Volumes",
    category: "docker",
    description: "Removes all unused Docker volumes.",
    tags: ["docker", "volumes"],
    danger: true,
    commands: {
      windows: "docker volume prune -f",
      mac: "docker volume prune -f",
      linux: "docker volume prune -f",
    },
  },
  {
    id: "docker-build-cache",
    label: "Clear Docker Build Cache",
    category: "docker",
    description: "Removes all Docker BuildKit cache layers.",
    tags: ["docker", "build", "cache"],
    commands: {
      windows: "docker builder prune -f",
      mac: "docker builder prune -f",
      linux: "docker builder prune -f",
    },
  },

  // ─── GIT ──────────────────────────────────────────────────────────────────
  {
    id: "git-gc",
    label: "Git Garbage Collect",
    category: "git",
    description:
      "Runs git gc to clean unnecessary files and optimize the local repo.",
    tags: ["git", "gc", "optimize"],
    commands: {
      windows: "git gc --prune=now --aggressive",
      mac: "git gc --prune=now --aggressive",
      linux: "git gc --prune=now --aggressive",
    },
  },
  {
    id: "git-clean",
    label: "Git Clean Untracked",
    category: "git",
    description: "Removes untracked files and directories from the working tree.",
    tags: ["git", "clean", "untracked"],
    danger: true,
    commands: {
      windows: "git clean -fd",
      mac: "git clean -fd",
      linux: "git clean -fd",
    },
  },

  // ─── GRADLE ───────────────────────────────────────────────────────────────
  {
    id: "gradle-cache",
    label: "Clear Gradle Cache",
    category: "gradle",
    description: "Deletes the Gradle caches directory.",
    tags: ["gradle", "android", "java", "cache"],
    danger: true,
    commands: {
      windows:
        'if exist "%USERPROFILE%\\.gradle\\caches" rmdir /s /q "%USERPROFILE%\\.gradle\\caches"',
      mac: "rm -rf ~/.gradle/caches",
      linux: "rm -rf ~/.gradle/caches",
    },
  },

  // ─── MAVEN ────────────────────────────────────────────────────────────────
  {
    id: "maven-cache",
    label: "Clear Maven Cache",
    category: "maven",
    description: "Deletes the local Maven repository cache.",
    tags: ["maven", "java", "cache"],
    danger: true,
    commands: {
      windows:
        'if exist "%USERPROFILE%\\.m2\\repository" rmdir /s /q "%USERPROFILE%\\.m2\\repository"',
      mac: "rm -rf ~/.m2/repository",
      linux: "rm -rf ~/.m2/repository",
    },
  },

  // ─── RUST / CARGO ─────────────────────────────────────────────────────────
  {
    id: "cargo-cache",
    label: "Clear Cargo Cache",
    category: "system",
    description: "Removes Rust/Cargo build artifacts and registry cache.",
    tags: ["rust", "cargo", "cache"],
    commands: {
      windows: "cargo clean",
      mac: "cargo clean",
      linux: "cargo clean",
    },
  },

  // ─── SYSTEM ───────────────────────────────────────────────────────────────
  {
    id: "sys-temp",
    label: "Clear Temp Files",
    category: "system",
    description: "Removes temporary files from the system temp directory.",
    tags: ["system", "temp", "os"],
    commands: {
      windows:
        "del /q /f /s %TEMP%\\* 2>nul & echo Temp files cleared (locked files skipped)",
      // -rf with /tmp/* skips entries that don't match (e.g. empty /tmp).
      // Suppress stderr in case of permission issues on systemd-tmpfiles.
      mac: "rm -rf /tmp/* 2>/dev/null || true",
      linux: "rm -rf /tmp/* 2>/dev/null || true",
    },
  },
  {
    id: "sys-dns",
    label: "Flush DNS Cache",
    category: "system",
    description: "Flushes the operating system DNS resolver cache.",
    tags: ["system", "dns", "network"],
    adminRequired: true,
    commands: {
      windows: "ipconfig /flushdns",
      mac: "sudo dscacheutil -flushcache && sudo killall -HUP mDNSResponder",
      linux:
        "sudo systemd-resolve --flush-caches 2>/dev/null || sudo resolvectl flush-caches 2>/dev/null || sudo service nscd restart 2>/dev/null || echo 'DNS flush: run as root or check your resolver'",
    },
  },

  // ─── WINDOWS — System Repair ──────────────────────────────────────────────
  {
    id: "sfc-scannow",
    label: "SFC Scan & Repair",
    category: "windows",
    description:
      "Runs System File Checker — scans for corrupted Windows system files and repairs them. Long-running (10–30 min).",
    tags: ["windows", "sfc", "repair", "system"],
    osSupport: ["windows"],
    adminRequired: true,
    commands: {
      windows: "sfc /scannow",
      mac: 'echo "sfc /scannow is Windows-only — not applicable on macOS."',
      linux: 'echo "sfc /scannow is Windows-only — not applicable on Linux."',
    },
  },
  {
    id: "dism-checkhealth",
    label: "DISM Check Health",
    category: "windows",
    description:
      "Quick check (no repair) for component-store corruption flags. Takes seconds.",
    tags: ["windows", "dism", "diagnostic"],
    osSupport: ["windows"],
    adminRequired: true,
    commands: {
      windows: "dism /online /cleanup-image /checkhealth",
      mac: 'echo "dism is Windows-only — not applicable on macOS."',
      linux: 'echo "dism is Windows-only — not applicable on Linux."',
    },
  },
  {
    id: "dism-scanhealth",
    label: "DISM Scan Health",
    category: "windows",
    description:
      "Deeper scan of the Windows component store for corruption. Takes minutes.",
    tags: ["windows", "dism", "scan", "diagnostic"],
    osSupport: ["windows"],
    adminRequired: true,
    commands: {
      windows: "dism /online /cleanup-image /scanhealth",
      mac: 'echo "dism is Windows-only — not applicable on macOS."',
      linux: 'echo "dism is Windows-only — not applicable on Linux."',
    },
  },
  {
    id: "dism-restorehealth",
    label: "DISM Restore Health",
    category: "windows",
    description:
      "Repairs the Windows component store using Windows Update sources. Run before sfc /scannow if SFC fails. Requires internet.",
    tags: ["windows", "dism", "repair", "system"],
    osSupport: ["windows"],
    adminRequired: true,
    danger: true,
    commands: {
      windows: "dism /online /cleanup-image /restorehealth",
      mac: 'echo "dism is Windows-only — not applicable on macOS."',
      linux: 'echo "dism is Windows-only — not applicable on Linux."',
    },
  },
  {
    id: "chkdsk-system",
    label: "Schedule chkdsk on System Drive",
    category: "windows",
    description:
      "Schedules chkdsk /f /r on the system drive. The volume is locked, so chkdsk will prompt and we auto-answer 'Y' to schedule it for the next reboot. ⚠ Reboot required for the actual scan.",
    tags: ["windows", "chkdsk", "disk", "repair"],
    osSupport: ["windows"],
    adminRequired: true,
    danger: true,
    commands: {
      // `echo y` pipes "y\n" into chkdsk's "Schedule on next restart? (Y/N)"
      // prompt. Confirmed Microsoft-supported pattern for system drives.
      // Use lowercase "y" — chkdsk accepts both, and uppercase Y can be
      // interpreted as a label by some shell quirks.
      windows: "echo y | chkdsk %SystemDrive% /f /r",
      mac: 'echo "chkdsk is Windows-only — not applicable on macOS."',
      linux: 'echo "chkdsk is Windows-only — not applicable on Linux."',
    },
  },
  {
    id: "windows-update-reset",
    label: "Reset Windows Update Cache",
    category: "windows",
    description:
      "Stops Windows Update + BITS services, deletes the SoftwareDistribution cache, then restarts the services. Forces a clean update on next run.",
    tags: ["windows", "update", "wsus", "reset"],
    osSupport: ["windows"],
    adminRequired: true,
    danger: true,
    commands: {
      // The `2>nul` and the `if exist` make this idempotent — each step
      // succeeds whether or not the service was already stopped, etc.
      windows:
        "net stop wuauserv 2>nul & net stop bits 2>nul & if exist %SystemRoot%\\SoftwareDistribution rmdir /s /q %SystemRoot%\\SoftwareDistribution & net start wuauserv & net start bits",
      mac: 'echo "Windows Update reset is Windows-only — not applicable on macOS."',
      linux:
        'echo "Windows Update reset is Windows-only — not applicable on Linux."',
    },
  },
];

// ─── CATEGORIES ───────────────────────────────────────────────────────────────
export const CATEGORIES: CategoryMeta[] = [
  { id: "all", label: "All", icon: "⚡" },
  { id: "npm", label: "NPM", icon: "📦" },
  { id: "yarn", label: "Yarn", icon: "🧶" },
  { id: "pnpm", label: "pnpm", icon: "🏎️" },
  { id: "bun", label: "Bun", icon: "🥟" },
  { id: "pip", label: "Pip", icon: "🐍" },
  { id: "docker", label: "Docker", icon: "🐳" },
  { id: "git", label: "Git", icon: "🔀" },
  { id: "gradle", label: "Gradle", icon: "🐘" },
  { id: "maven", label: "Maven", icon: "☕" },
  { id: "system", label: "System", icon: "🖥️" },
  { id: "windows", label: "Windows Repair", icon: "🛠️" },
];

// ─── OS OPTIONS ───────────────────────────────────────────────────────────────
export const OS_OPTIONS: OSOption[] = [
  { id: "windows", label: "Windows", icon: "🪟" },
  { id: "mac", label: "macOS", icon: "🍎" },
  { id: "linux", label: "Linux", icon: "🐧" },
];
