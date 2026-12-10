/** 12-07 用户：左下角「问一句」入口删掉；侧栏底部只留设置、账号。⌘J 开 AI 面板、⌘K 命令栏仍在 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const shell = fs.readFileSync(path.join(process.cwd(), "src/components/AppShell.tsx"), "utf8");
describe("左栏底部没有「问一句」", () => {
  it("rail-foot 里没有问一句按钮", () => {
    expect(shell).not.toMatch(/带名\("ask"/);
    expect(shell).not.toMatch(/<b>问一句<\/b>/);
    expect(shell).not.toMatch(/\brail-ask\b(?!-)/);
  });
  it("快捷键还在", () => {
    expect(shell).toMatch(/cmdbar:open/);
    expect(shell).toMatch(/记住面板\(true\)/);
  });
});
