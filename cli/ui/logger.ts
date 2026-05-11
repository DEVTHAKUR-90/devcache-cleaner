import chalk from "chalk";

export const log = {
  info:    (msg: string) => console.log(chalk.cyan("ℹ"), msg),
  success: (msg: string) => console.log(chalk.green("✓"), chalk.green(msg)),
  warn:    (msg: string) => console.log(chalk.yellow("⚠"), chalk.yellow(msg)),
  error:   (msg: string) => console.log(chalk.red("✗"), chalk.red(msg)),
  muted:   (msg: string) => console.log(chalk.gray(msg)),
  cmd:     (cmd: string) => console.log(chalk.dim("  $"), chalk.greenBright(cmd)),
  section: (title: string) => {
    console.log();
    console.log(chalk.bold.cyan(`── ${title} `));
    console.log();
  },
};
