#!/usr/bin/env node
import { Command } from "commander";
import chalk from "chalk";
import { printBanner } from "./ui/banner.js";
import { interactiveMode } from "./commands/interactive.js";
import { runCommand } from "./commands/run.js";
import { listCommand } from "./commands/list.js";
import { log } from "./ui/logger.js";
import { shutdownAndExit } from "./engine/executor.js";

const program = new Command();

// Without this, an option defined on both the program and a subcommand (like
// --dry-run) gets routed to the program's opts(), leaving the subcommand's
// opts.dryRun undefined. Positional options scope each --flag to the command
// it appears after, which is what users intuitively expect.
program.enablePositionalOptions();

program
  .name("devcache")
  .description("Clear dev caches across your entire stack — in one command.")
  .version("1.0.0")
  .addHelpText(
    "after",
    `
Examples:
  $ devcache                            Interactive mode (default)
  $ devcache run npm-cache              Run a specific script
  $ devcache run sfc-scannow            Run Windows SFC scan (admin required)
  $ devcache run npm-full-reset --dry-run
  $ devcache list                       List scripts for your current OS
  $ devcache list --all                 Include scripts for other OSes
  $ devcache list --category windows --all   Windows-only repair scripts
  $ devcache list --json
`,
  );

// Default action — interactive mode.
program
  .option("--dry-run", "Preview commands without executing them")
  .option("--verbose", "Stream raw command output to terminal")
  .action(async (opts: { dryRun?: boolean; verbose?: boolean }) => {
    printBanner();
    await interactiveMode({ dryRun: opts.dryRun, verbose: opts.verbose });
  });

program
  .command("run <script-id>")
  .description("Run a specific script by ID")
  .option("--dry-run", "Preview command without executing")
  .option("--verbose", "Stream raw output")
  .option("--os <os>", "Override OS detection (windows|mac|linux)")
  .option("--force", "Skip the elevation warning prompt")
  .action(
    async (
      scriptId: string,
      opts: {
        dryRun?: boolean;
        verbose?: boolean;
        os?: string;
        force?: boolean;
      },
    ) => {
      // Banner suppressed — `run` is often used in CI/scripts where the
      // ASCII art clutters logs. Output is shaped by what the command
      // does (success line / error line / dry-run preview).
      await runCommand(scriptId, opts);
    },
  );

program
  .command("list")
  .description("List all available scripts (filtered to your OS by default)")
  .option("--category <cat>", "Filter by category")
  .option("--os <os>", "Filter for a specific OS (windows|mac|linux)")
  .option("--all", "Include scripts that don't run on your current OS")
  .option("--json", "Output as JSON")
  .action(
    (opts: {
      category?: string;
      os?: string;
      all?: boolean;
      json?: boolean;
    }) => {
      listCommand(opts);
    },
  );

// ── Graceful shutdown — single source of truth ───────────────────────────
// `@inquirer/prompts` throws a specific error class when the user hits
// Ctrl+C during a prompt. We recognise it by name (works without depending
// on the internal class) so the user gets a clean exit instead of a stack.
function isPromptCancel(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  return (
    err.name === "ExitPromptError" ||
    err.message?.includes("force closed") ||
    err.message?.includes("User force closed")
  );
}

// CRITICAL: signal handling lives ONLY here. The executor module exposes
// `shutdownAndExit()` to kill in-flight children + stop spinners, and this
// process registers a single SIGINT/SIGTERM handler that calls it. Two
// handlers fighting each other (the previous design) caused a race where
// the first one's `process.exit()` killed the process before the second
// could clean up.
let shuttingDown = false;
function gracefulExit(code = 130): void {
  if (shuttingDown) return;
  shuttingDown = true;
  shutdownAndExit(); // synchronous: kills children + stops spinners
  console.log();
  log.muted("Interrupted. Bye.");
  process.exit(code);
}

process.on("SIGINT", () => gracefulExit(130));
process.on("SIGTERM", () => gracefulExit(143));

// Top-level safety net — every async path eventually flows through here.
program.parseAsync(process.argv).catch((err: unknown) => {
  if (isPromptCancel(err)) {
    gracefulExit(130);
    return;
  }
  const message = err instanceof Error ? err.message : String(err);
  console.error(chalk.red("\n✗ Unexpected error:"), message);
  if (process.env.DEBUG && err instanceof Error) {
    console.error(chalk.dim(err.stack));
  } else {
    console.error(chalk.dim("  (set DEBUG=1 for stack trace)"));
  }
  process.exit(1);
});

// Catch promises that escape the try/catch — rare but happens with bad
// async patterns. Don't do extra work that could mask real issues.
process.on("unhandledRejection", (reason) => {
  if (isPromptCancel(reason)) {
    gracefulExit(130);
    return;
  }
  console.error(chalk.red("\n✗ Unhandled rejection:"), reason);
  if (process.env.DEBUG && reason instanceof Error) {
    console.error(chalk.dim(reason.stack));
  }
  process.exit(1);
});
