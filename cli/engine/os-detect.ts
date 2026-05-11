import os from "node:os";
import { existsSync } from "node:fs";
import { execSync } from "node:child_process";
import type { OS } from "../../src/data/scripts.js";

export function detectOS(): OS {
  const platform = os.platform();
  if (platform === "win32") return "windows";
  if (platform === "darwin") return "mac";
  return "linux";
}

export function getOSLabel(targetOS: OS): string {
  return { windows: "Windows", mac: "macOS", linux: "Linux" }[targetOS];
}

/**
 * Choose the shell to invoke `bash -c <cmd>` style commands through.
 *
 * - Windows: cmd.exe is always available — and our Windows commands use
 *   cmd.exe-specific syntax (`if exist`, `del /q`, `%TEMP%`).
 * - Unix: prefer the user's $SHELL when set, falling back to a known-good
 *   POSIX shell. We previously hardcoded `/bin/zsh` which broke on:
 *     * macOS pre-Catalina (no zsh by default)
 *     * NixOS (everything lives under /run/current-system/sw/bin or /nix)
 *     * Alpine and minimal containers (no zsh, only sh/ash)
 *   So: try $SHELL → /bin/bash → /bin/sh in order.
 */
export function getShell(targetOS: OS): { shell: string; flag: string } {
  if (targetOS === "windows") {
    return { shell: "cmd.exe", flag: "/c" };
  }

  // For mac/linux, look for a sensible POSIX-compatible shell.
  const candidates: string[] = [];
  if (process.env.SHELL) candidates.push(process.env.SHELL);
  candidates.push("/bin/bash", "/bin/zsh", "/bin/sh");

  for (const candidate of candidates) {
    if (candidate && existsSync(candidate)) {
      return { shell: candidate, flag: "-c" };
    }
  }

  // Last-ditch fallback — every Unix-like system has /bin/sh, even if
  // we couldn't see it via existsSync (e.g. permission quirks).
  return { shell: "/bin/sh", flag: "-c" };
}

// Detect if a tool is installed on the host PATH.
export function isToolInstalled(tool: string): boolean {
  try {
    execSync(
      `${process.platform === "win32" ? "where" : "command -v"} ${tool}`,
      { stdio: "ignore" },
    );
    return true;
  } catch {
    return false;
  }
}
