// devcache list [--category <cat>] [--os <os>] [--all] [--json]
import chalk from "chalk";
import {
  SCRIPTS,
  CATEGORIES,
  ALL_CATEGORIES,
  isOSSupported,
  isCategory,
  type Category,
  type OS,
  type Script,
} from "../../src/data/scripts.js";
import { detectOS } from "../engine/os-detect.js";
import { log } from "../ui/logger.js";

const VALID_OS = new Set<OS>(["windows", "mac", "linux"]);

export function listCommand(options: {
  category?: string;
  os?: string;
  all?: boolean;
  json?: boolean;
}): void {
  // ── Validate --category ──────────────────────────────────────────────
  let category: Category | undefined;
  if (options.category) {
    if (!isCategory(options.category)) {
      log.error(`Invalid --category value: "${options.category}".`);
      log.muted(`  Valid: ${ALL_CATEGORIES.join(", ")}`);
      process.exit(1);
    }
    category = options.category;
  }

  // ── Validate --os and resolve the OS lens ────────────────────────────
  let lensOS: OS | null = null;
  if (options.os) {
    if (!VALID_OS.has(options.os as OS)) {
      log.error(
        `Invalid --os value: "${options.os}". Must be one of: windows, mac, linux.`,
      );
      process.exit(1);
    }
    lensOS = options.os as OS;
  } else if (!options.all) {
    // Default lens = current OS. `--all` removes it; `--os` overrides it.
    lensOS = detectOS();
  }

  const filtered = SCRIPTS.filter((s) => {
    if (category && s.category !== category) return false;
    if (lensOS && !isOSSupported(s, lensOS)) return false;
    return true;
  });

  // ── JSON mode: just emit and bail (no banners, no warnings) ──────────
  if (options.json) {
    console.log(JSON.stringify(filtered, null, 2));
    return;
  }

  // ── Empty result: warn and exit non-zero (helps scripts catch typos) ──
  if (filtered.length === 0) {
    if (category && lensOS) {
      log.warn(
        `No scripts in category "${category}" for ${lensOS}. ` +
          `Try --all or --os <other>.`,
      );
    } else if (category) {
      log.warn(`No scripts in category "${category}".`);
    } else if (lensOS) {
      log.warn(`No scripts available for ${lensOS}.`);
    } else {
      log.warn("No scripts available.");
    }
    process.exit(1);
  }

  // Group by category in CATEGORIES order so output is stable and readable.
  const grouped = new Map<string, Script[]>();
  for (const s of filtered) {
    if (!grouped.has(s.category)) grouped.set(s.category, []);
    grouped.get(s.category)!.push(s);
  }

  for (const cat of CATEGORIES) {
    if (cat.id === "all") continue;
    const scripts = grouped.get(cat.id);
    if (!scripts || scripts.length === 0) continue;

    log.section(`${cat.icon} ${cat.label}`);

    for (const s of scripts) {
      const flags: string[] = [];
      if (s.danger) flags.push(chalk.red("[DANGER]"));
      if (s.adminRequired) flags.push(chalk.magenta("[ADMIN]"));
      if (s.osSupport && s.osSupport.length < 3) {
        flags.push(chalk.blue(`[${s.osSupport.join("/").toUpperCase()}]`));
      }
      const flagStr = flags.length ? " " + flags.join(" ") : "";

      console.log(
        `  ${chalk.bold.white(s.id.padEnd(22))} ${chalk.gray(s.label)}${flagStr}`,
      );
      console.log(`  ${" ".repeat(22)} ${chalk.dim(s.description)}`);
      console.log();
    }
  }

  const lensNote = lensOS
    ? chalk.dim(` (filtered for ${lensOS}; use --all to see all scripts)`)
    : "";
  log.muted(`${filtered.length} scripts total${lensNote}`);
}
