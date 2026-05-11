// Interactive arrow-key menu — the default mode when running `devcache` with
// no arguments.
import { select, checkbox, confirm, Separator } from "@inquirer/prompts";
import chalk from "chalk";
import {
  SCRIPTS,
  CATEGORIES,
  isOSSupported,
  type OS,
  type Script,
} from "../../src/data/scripts.js";
import { detectOS, getOSLabel } from "../engine/os-detect.js";
import { confirmDangerCommand } from "../engine/safety.js";
import { executeMany } from "../engine/executor.js";
import { isElevated, elevationHint } from "../engine/admin.js";
import { log } from "../ui/logger.js";

export async function interactiveMode(
  options: { dryRun?: boolean; verbose?: boolean } = {},
): Promise<void> {
  // Refuse to run in non-TTY environments — inquirer prompts will hang or
  // produce garbled output. CI users / scripts should use `devcache run`.
  if (!process.stdin.isTTY) {
    log.error("Interactive mode requires a TTY (terminal).");
    log.muted("  In scripts or CI, use `devcache run <script-id>` instead.");
    log.muted("  See: devcache list");
    process.exit(1);
  }

  const os: OS = detectOS();
  const elevated = isElevated();

  log.info(
    `Detected OS: ${chalk.bold.cyan(getOSLabel(os))}` +
      "  " +
      (elevated
        ? chalk.green("(elevated)")
        : chalk.gray("(not elevated)")),
  );
  console.log();

  // Only consider scripts the host OS actually supports.
  const supported = SCRIPTS.filter((s) => isOSSupported(s, os));

  // ── Step 1: pick a category (or "all") ─────────────────────────────────
  // Categories with zero supported scripts on this OS are hidden.
  const categoryChoices: Array<{ name: string; value: string }> = [
    {
      name: `${chalk.cyan("⚡")}  All Scripts ${chalk.gray(
        `(${supported.length})`,
      )}`,
      value: "all",
    },
  ];

  for (const c of CATEGORIES) {
    if (c.id === "all") continue;
    const count = supported.filter((s) => s.category === c.id).length;
    if (count === 0) continue;
    categoryChoices.push({
      name: `${c.icon}  ${c.label} ${chalk.gray(`(${count})`)}`,
      value: c.id,
    });
  }

  const category = await select<string>({
    message: "Select a category:",
    choices: [
      ...categoryChoices,
      new Separator(),
      { name: chalk.gray("Exit"), value: "__exit__" },
    ],
    pageSize: 15,
  });

  if (category === "__exit__") {
    log.muted("Bye.");
    return;
  }

  const filtered =
    category === "all"
      ? supported
      : supported.filter((s) => s.category === category);

  if (filtered.length === 0) {
    log.warn("No scripts in this category for your OS.");
    return;
  }

  // ── Step 2: pick scripts (multi-select checkbox) ──────────────────────
  const selectedIds = await checkbox<string>({
    message: "Select scripts to run (Space = toggle, Enter = confirm):",
    choices: filtered.map((s) => {
      // Two-character marker column keeps things aligned; chalk red/magenta
      // colour the icons without changing width.
      const dangerMark = s.danger ? chalk.red("⚠") : " ";
      const adminMark = s.adminRequired ? chalk.magenta("🔒") : " ";
      return {
        name: `${dangerMark}${adminMark} ${chalk.white(s.label)} ${chalk.gray("—")} ${chalk.dim(s.description)}`,
        value: s.id,
        checked: false,
      };
    }),
    pageSize: 20,
    validate: (ans) => ans.length > 0 || "Select at least one script.",
  });

  let toRun: Script[] = selectedIds
    .map((id) => SCRIPTS.find((s) => s.id === id))
    .filter((s): s is Script => Boolean(s));

  // ── Step 3: preview commands ──────────────────────────────────────────
  console.log();
  log.section("Commands to run:");
  for (const s of toRun) {
    const adminTag = s.adminRequired ? chalk.magenta(" [admin] ") : " ";
    log.cmd(`${adminTag}${s.commands[os]}`);
  }

  // Heads-up if any script needs admin and we don't have it.
  const needsAdmin = toRun.some((s) => s.adminRequired);
  if (needsAdmin && !elevated && !options.dryRun) {
    console.log();
    log.warn(
      "One or more selected scripts need administrator/sudo privileges.",
    );
    log.muted(`  ${elevationHint()}`);
  }

  // ── Step 4: top-level confirmation ────────────────────────────────────
  const proceed = await confirm({
    message: options.dryRun
      ? "Run in dry-run mode (no actual execution)?"
      : `Execute ${chalk.bold(toRun.length)} command${
          toRun.length > 1 ? "s" : ""
        }?`,
    default: true,
  });

  if (!proceed) {
    log.warn("Cancelled.");
    return;
  }

  // ── Step 5: per-script danger confirmations ───────────────────────────
  // Build a NEW list rather than splicing the iterated one — splicing
  // during for...of skips items.
  const survivors: Script[] = [];
  for (const s of toRun) {
    if (s.danger) {
      const ok = await confirmDangerCommand(s);
      if (!ok) {
        log.warn(`Skipping ${s.label}`);
        continue;
      }
    }
    survivors.push(s);
  }
  toRun = survivors;

  if (toRun.length === 0) {
    log.warn("No scripts to run.");
    return;
  }

  // ── Step 6: execute ───────────────────────────────────────────────────
  const results = await executeMany(toRun, os, {
    dryRun: options.dryRun,
    verbose: options.verbose,
    stopOnError: false,
  });

  // ── Step 7: summary ───────────────────────────────────────────────────
  console.log();
  log.section("Summary");
  let passed = 0;
  let failed = 0;
  results.forEach((result, id) => {
    const script = SCRIPTS.find((s) => s.id === id);
    const label = script?.label ?? id;
    if (result.success) {
      log.success(`${label} — ${(result.durationMs / 1000).toFixed(1)}s`);
      passed++;
    } else {
      log.error(`${label} — failed`);
      failed++;
    }
  });
  console.log();
  log.muted(`${passed} succeeded · ${failed} failed`);

  // Exit with non-zero code if any script failed — important for CI.
  if (failed > 0) {
    process.exitCode = 1;
  }
}
