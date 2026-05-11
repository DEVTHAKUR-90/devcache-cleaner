import { spawn, type ChildProcess } from "node:child_process";
import { log } from "../ui/logger.js";
import { getShell } from "./os-detect.js";
import { createSpinner } from "../ui/spinner.js";
import type { OS, Script } from "../../src/data/scripts.js";
import type { Ora } from "ora";

export interface ExecuteResult {
  success: boolean;
  output: string;
  error: string;
  durationMs: number;
}

// Track in-flight children so SIGINT can kill them cleanly. Without this,
// hitting Ctrl+C while `npm install` is running leaves orphan processes.
const liveChildren = new Set<ChildProcess>();
// Track active spinners so we can stop them cleanly on signal interruption,
// otherwise they leave the cursor hidden and the terminal in a weird state.
const liveSpinners = new Set<Ora>();

// Windows doesn't honour SIGTERM the same way Unix does — Node's child_process
// emulates it as a process kill on Windows, but for child processes that spawn
// further children (e.g. `cmd.exe /c npm install`), only the immediate cmd.exe
// dies, and npm becomes orphaned. The cleanest cross-platform answer is:
//   * Unix: send SIGTERM, then SIGKILL after a grace period.
//   * Windows: use taskkill /F /T to terminate the whole process tree.
function killChildTree(proc: ChildProcess): void {
  if (proc.killed || proc.exitCode !== null) return;

  if (process.platform === "win32" && proc.pid) {
    try {
      const tk = spawn("taskkill", ["/pid", String(proc.pid), "/T", "/F"], {
        stdio: "ignore",
        windowsHide: true,
      });
      tk.on("error", () => {
        /* taskkill missing or PID gone — ignore */
      });
    } catch {
      // Fall through to .kill().
    }
  }

  try {
    proc.kill("SIGTERM");
  } catch {
    /* already dead */
  }

  // Hard kill after a grace period if the child didn't exit on its own.
  // .unref() lets the timer not block process exit.
  setTimeout(() => {
    if (proc.exitCode === null && !proc.killed) {
      try {
        proc.kill("SIGKILL");
      } catch {
        /* gone */
      }
    }
  }, 2000).unref();
}

function killAllChildren(): void {
  for (const proc of liveChildren) {
    killChildTree(proc);
  }
  liveChildren.clear();
}

function stopAllSpinners(): void {
  for (const sp of liveSpinners) {
    try {
      sp.stop();
    } catch {
      /* spinner may already be torn down */
    }
  }
  liveSpinners.clear();
  // Restore terminal cursor in case ora hid it and didn't get to clean up.
  if (process.stdout.isTTY) {
    process.stdout.write("\x1B[?25h");
  }
}

/**
 * Synchronously kill all in-flight children and stop spinners. Called by
 * the top-level SIGINT handler in cli/index.ts BEFORE process.exit().
 *
 * Signal handling deliberately lives in cli/index.ts ONLY. If this module
 * registered its own process.on('SIGINT') handler, we'd race with index.ts:
 * whichever called process.exit() first would kill the process before the
 * other could clean up children.
 */
export function shutdownAndExit(): void {
  stopAllSpinners();
  killAllChildren();
}

export async function executeScript(
  script: Script,
  os: OS,
  options: { dryRun?: boolean; verbose?: boolean } = {},
): Promise<ExecuteResult> {
  const command = script.commands[os];
  const { shell, flag } = getShell(os);
  const start = Date.now();

  log.section(`Running: ${script.label}`);
  log.cmd(command);
  console.log();

  if (options.dryRun) {
    log.warn("DRY RUN — command not executed");
    return { success: true, output: "[dry-run]", error: "", durationMs: 0 };
  }

  // Spinners draw on the same TTY as inherited stdio — running both at once
  // produces overlapping garbled output. In verbose mode AND non-TTY mode,
  // skip the spinner entirely.
  const useSpinner = !options.verbose && process.stdout.isTTY;
  const spinner = useSpinner ? createSpinner("Executing...") : null;
  if (spinner) {
    spinner.start();
    liveSpinners.add(spinner);
  }

  return new Promise<ExecuteResult>((resolve) => {
    let output = "";
    let errorOutput = "";
    let resolved = false;
    // Explicitly typed as undefined-able so accidental reads before assignment
    // don't surprise anyone (and so tooling flags incorrect uses).
    let proc: ChildProcess | undefined;

    const finish = (result: ExecuteResult) => {
      if (resolved) return;
      resolved = true;
      if (spinner) liveSpinners.delete(spinner);
      if (proc) liveChildren.delete(proc);
      resolve(result);
    };

    try {
      // We always use 'pipe' (never 'inherit') so we can:
      //   * forward verbose output ourselves
      //   * collect output for non-verbose summaries
      //   * cleanly handle SIGINT without TTY-sharing weirdness
      // On Windows, `windowsHide: true` prevents a stray cmd.exe window
      // from flashing up in some host configurations.
      proc = spawn(shell, [flag, command], {
        env: { ...process.env },
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
      });
      // Add to liveChildren synchronously, BEFORE any await/IO. If SIGINT
      // fires after spawn returns but before this line, killAllChildren
      // would miss this proc. Unlikely but real on a slow box.
      liveChildren.add(proc);
    } catch (err) {
      // spawn() can throw synchronously if argv is invalid (rare). Treat
      // as a clean failure.
      const msg = err instanceof Error ? err.message : String(err);
      spinner?.stop();
      log.error(`Could not start shell: ${msg}`);
      finish({
        success: false,
        output: "",
        error: msg,
        durationMs: Date.now() - start,
      });
      return;
    }

    proc.stdout?.on("data", (d: Buffer) => {
      const chunk = d.toString();
      output += chunk;
      if (options.verbose) process.stdout.write(chunk);
    });
    proc.stderr?.on("data", (d: Buffer) => {
      const chunk = d.toString();
      errorOutput += chunk;
      if (options.verbose) process.stderr.write(chunk);
    });

    proc.on("close", (code, signal) => {
      const durationMs = Date.now() - start;

      if (signal) {
        spinner?.stop();
        log.warn(`Interrupted (${signal})`);
        finish({
          success: false,
          output,
          error: `Killed by ${signal}`,
          durationMs,
        });
        return;
      }

      const success = code === 0;
      if (success) {
        spinner?.succeed(`Done in ${(durationMs / 1000).toFixed(1)}s`);
        if (output && !options.verbose) log.muted(output.trim());
      } else {
        spinner?.fail(`Failed (exit code ${code})`);
        if (errorOutput && !options.verbose) {
          log.error(errorOutput.trim());
        } else if (output && !options.verbose) {
          // Some commands print failure messages to stdout, not stderr.
          log.muted(output.trim());
        }
      }

      finish({ success, output, error: errorOutput, durationMs });
    });

    proc.on("error", (err: NodeJS.ErrnoException) => {
      spinner?.stop();
      let msg = err.message;
      if (err.code === "ENOENT") {
        // ENOENT here means the *shell* itself wasn't found.
        msg = `Shell not found (${shell}). Is your PATH set correctly?`;
      } else if (err.code === "EACCES") {
        msg = `Permission denied. ${
          process.platform === "win32"
            ? "Try Run as Administrator."
            : "Try with sudo."
        }`;
      }
      log.error(msg);
      finish({
        success: false,
        output: "",
        error: msg,
        durationMs: Date.now() - start,
      });
    });
  });
}

// Run multiple scripts sequentially.
export async function executeMany(
  scripts: Script[],
  os: OS,
  options: { dryRun?: boolean; verbose?: boolean; stopOnError?: boolean } = {},
): Promise<Map<string, ExecuteResult>> {
  const results = new Map<string, ExecuteResult>();

  for (const script of scripts) {
    const result = await executeScript(script, os, options);
    results.set(script.id, result);

    if (!result.success && options.stopOnError) {
      log.error(`Stopping batch — ${script.label} failed.`);
      break;
    }
  }

  return results;
}
