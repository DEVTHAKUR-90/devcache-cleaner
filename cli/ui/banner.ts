import figlet from "figlet";
import chalk from "chalk";
import boxen from "boxen";

export function printBanner(): void {
  let ascii: string;
  try {
    ascii = figlet.textSync("DevCache", {
      font: "Slant",
      horizontalLayout: "default",
    });
  } catch {
    // Fallback if the Slant font fails to load (rare, but defensive).
    ascii = "DevCache Cleaner";
  }

  console.log(chalk.cyan(ascii));
  console.log(
    boxen(
      `${chalk.bold.white("DevCache Cleaner")} ${chalk.gray("v1.0.0")}\n` +
        chalk.gray("Clear dev caches across your entire stack — in one command.\n") +
        chalk.dim("github.com/DEVTHAKUR-90/devcache-cleaner"),
      {
        padding: 1,
        margin: { top: 0, bottom: 1, left: 2, right: 2 },
        borderStyle: "round",
        borderColor: "cyan",
        dimBorder: true,
      },
    ),
  );
}
