// devcache run <script-id> [--dry-run] [--verbose] [--os <os>] [--force]
import { confirm } from "@inquirer/prompts";
import chalk from "chalk";
import {
  SCRIPTS,
  isOSSupported,
  type OS,
} from "../../src/data/scripts.js";
import { detectOS, getOSLabel } from "../engine/os-detect.js";
import { confirmDangerCommand } from "../engine/safety.js";
import { executeScript } from "../engine/executor.js";
import { isElevated, elevationHint } from "../engine/admin.js";
import { log } from "../ui/logger.js";

const VALID_OS = new Set<OS>(["windows", "mac", "linux"]);

/**
 * Suggest close matches for an unknown script ID using simple edit distance.
 * Helpful when the user typos: `run npm-cach` → "Did you mean npm-cache?"
 */
function suggestClose(id: string): string[] {
  const target = id.toLowerCase();
  return SCRIPTS.map((s) => s.id)
    .map((candidate) => ({
      candidate,
      score:
        candidate.toLowerCase().includes(target) ||
        target.includes(candidate.toLowerCase())
          ? 0
          : levenshtein(candidate.toLowerCase(), target),
    }))
    .filter((x) => x.score <= 3)
    .sort((a, b) => a.score - b.score)
    .slice(0, 3)
    .map((x) => x.candidate);
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const dp: number[] = [];
  for (let i = 0; i <= b.length; i++) dp[i] = i;
  for (let i = 1; i <= a.length; i++) {
    let prev = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = a[i - 1] === b[j - 1] ? dp[j - 1] : 1 + Math.min(dp[j - 1], dp[j], prev);
      prev = tmp;
    }
    dp[0] = i;
  }
  return dp[b.length];
}

export async function runCommand(
  scriptId: string,
  options: {
    dryRun?: boolean;
    verbose?: boolean;
    os?: string;
    force?: boolean;
  },
): Promise<void> {
  const script = SCRIPTS.find((s) => s.id === scriptId);

  if (!script) {
    log.error(`Unknown script ID: "${scriptId}"`);
    const suggestions = suggestClose(scriptId);
    if (suggestions.length > 0) {
      log.muted(`  Did you mean: ${suggestions.join(", ")}?`);
    } else {
      log.muted("  Run `devcache list` to see available script IDs.");
    }
    process.exit(1);
  }

  // Validate the --os override if provided.
  let targetOS: OS;
  if (options.os) {
    if (!VALID_OS.has(options.os as OS)) {
      log.error(
        `Invalid --os value: "${options.os}". Must be one of: windows, mac, linux.`,
      );
      process.exit(1);
    }
    targetOS = options.os as OS;
  } else {
    targetOS = detectOS();
  }

  // OS-support gate: refuse Windows-only scripts on mac/linux.
  if (!isOSSupported(script, targetOS)) {
    log.error(
      `"${script.label}" is not supported on ${getOSLabel(targetOS)}.`,
    );
    if (script.osSupport && script.osSupport.length > 0) {
      log.muted(
        `  Supported on: ${script.osSupport.map(getOSLabel).join(", ")}`,
      );
    }
    process.exit(1);
  }

  // Admin gate: warn if a privileged command is run without elevation.
  if (script.adminRequired && !isElevated() && !options.dryRun) {
    log.warn(`"${script.label}" requires elevated privileges.`);
    log.muted(`  ${elevationHint()}`);

    if (!options.force) {
      // If we're in a non-TTY context (CI, piped), there's no way to prompt
      // — bail with a clear message instead of hanging.
      if (!process.stdin.isTTY) {
        log.error(
          "Cannot prompt for confirmation in non-TTY mode. Use --force to bypass.",
        );
        process.exit(1);
      }
      const proceedAnyway = await confirm({
        message: chalk.yellow(
          "Continue anyway? (the command will likely fail)",
        ),
        default: false,
      });
      if (!proceedAnyway) {
        log.warn("Cancelled.");
        return;
      }
    }
  }

  if (script.danger) {
    if (!process.stdin.isTTY && !options.dryRun) {
      log.error(
        `"${script.label}" is destructive and requires confirmation. ` +
          "Cannot prompt in non-TTY mode.",
      );
      log.muted("  Use --dry-run to preview, or run interactively.");
      process.exit(1);
    }
    if (!options.dryRun) {
      const ok = await confirmDangerCommand(script);
      if (!ok) {
        log.warn("Cancelled.");
        return;
      }
    }
  }

  const result = await executeScript(script, targetOS, options);
  process.exit(result.success ? 0 : 1);
}
