import { confirm, input } from "@inquirer/prompts";
import chalk from "chalk";
import type { Script } from "../../src/data/scripts.js";

// Scripts that require typing the full confirmation phrase, not just y/n.
const EXTRA_DANGEROUS = new Set([
  "npm-full-reset",
  "docker-prune",
  "docker-images",
  "docker-volumes",
  "maven-cache",
  "gradle-cache",
]);

export async function confirmDangerCommand(script: Script): Promise<boolean> {
  console.log();
  console.log(
    chalk.bgRed.white.bold(" ⚠  DANGER OPERATION ") +
      " " +
      chalk.red(script.label),
  );
  console.log(chalk.yellow("  This command is destructive and cannot be undone."));
  console.log();

  const confirmed = await confirm({
    message: chalk.bold(
      `Are you sure you want to run: ${chalk.red(script.label)}?`,
    ),
    default: false,
  });

  if (!confirmed) return false;

  // Extra layer for the most destructive operations.
  if (EXTRA_DANGEROUS.has(script.id)) {
    const typed = await input({
      message: chalk.red(`Type "yes i am sure" to confirm:`),
    });
    return typed.toLowerCase().trim() === "yes i am sure";
  }

  return true;
}
