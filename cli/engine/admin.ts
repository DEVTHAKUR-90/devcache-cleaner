// Detect whether the current process is running with elevated privileges.
// Windows: Administrator. Unix: euid == 0 (root) or invoked via sudo.

import { execSync } from "node:child_process";

export function isElevated(): boolean {
  if (process.platform === "win32") {
    // The reliable way to test admin on Windows from Node is `net session`
    // — it succeeds (exit 0) only when the process is elevated.
    //
    // CRITICAL: pass a timeout. On Windows machines with the Server service
    // disabled or LANMAN misconfigured, `net session` can hang for 30+
    // seconds or stall the CLI completely. 3 seconds is generous; a
    // healthy machine answers in <100ms.
    try {
      execSync("net session", {
        stdio: "ignore",
        timeout: 3000,
        windowsHide: true,
      });
      return true;
    } catch {
      return false;
    }
  }
  // Unix: process.getuid() returns 0 for root.
  return typeof process.getuid === "function" && process.getuid() === 0;
}

/**
 * Human-readable description of how to elevate on this platform —
 * surfaced in warnings before running adminRequired scripts.
 */
export function elevationHint(): string {
  if (process.platform === "win32") {
    return "Right-click your terminal → Run as administrator, then re-run.";
  }
  return "Re-run with sudo (e.g. `sudo devcache run …`).";
}
