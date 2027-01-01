/**
 * CI「网页·企业版开」的打包任务用（T-1725）：六片共用这一次 next build 的产物。
 * 命令和环境变量都取自 playwright.config.ts 的 webServer（去掉最后的 next start），打包的环境只有这一处来源。
 */
import { execSync } from "node:child_process";
import config from "../../playwright.config";

const server = config.webServer as { command: string; env: Record<string, string> };
const 打包 = server.command.split(" && npx next start")[0];
if (!打包.includes("next build") || 打包 === server.command) {
  throw new Error(`playwright.config 的起服务命令里取不到打包那段（要 E2E_PROD=1 且没带 E2E_PREBUILT）：${server.command}`);
}
execSync(打包, { stdio: "inherit", env: { ...process.env, ...server.env } });
