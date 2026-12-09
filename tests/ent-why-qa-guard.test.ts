/**
 * T-0205 静态守门：「为什么？」入口只在电脑端弹窗、服务端先过历史变更同一道可见、取数不取文字列（理由 / 备注 / 人名 / 客户名）、模型只走仓库已有客户端
 */
import { it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 读 = (p: string) => fs.readFileSync(path.resolve(p), "utf8");
const 动作 = 读("src/app/(app)/customers/[id]/history-why-actions.ts");
const 界面 = 读("src/app/(app)/customers/[id]/HistoryChanges.tsx");

it("服务端先过 看得到的客户 / 客户页可看项目（和历史变更同一道）", () => {
  expect(动作).toMatch(/看得到的客户\(customerId\)/);
  expect(动作).toMatch(/客户页可看项目\(me, customerId\)/);
});
it("取数不取理由 / 备注 / 人名 / 客户名文字列（只 select id、时间、枚举）", () => {
  // 例外：状态留痕要取 reason 才能判「没变不记」（状态记不记），下一条用例钉死它不进事件
  const 取 = (动作.match(/select: \{[^}]*\}/g) ?? []).filter((x) => !x.includes("fromState: true"));
  expect(取.length).toBeGreaterThanOrEqual(2);
  for (const s of 取) expect(s).not.toMatch(/\b(reason|note|name|detail|title|content)\s*:\s*true/);
});
it("状态留痕的 reason 只用来判「记不记」，不进事件", () => {
  const 事件段 = 动作.slice(动作.indexOf("const 事件们"));
  expect(事件段).not.toMatch(/\.reason/);
});
it("模型只走仓库已有的 lib/llm，不直连别的地址", () => {
  expect(动作).toMatch(/from "@\/lib\/llm"/);
  expect(动作).not.toMatch(/https?:\/\//);
});
it("入口只在电脑端：手机端（Drawer）不传 能问为什么", () => {
  expect(界面).toMatch(/能问为什么=\{!手机\}/);
  expect(界面).toMatch(/\{能问为什么 && <WhyBox/);
});
it("服务端动作开头先过企业版闸（在任何取数之前）", () => {
  expect(动作).toMatch(/from "@\/lib\/enterprise\/switch"/);
  const i = 动作.indexOf("if (!企业版()) return 不在;");
  expect(i).toBeGreaterThan(0);
  expect(i).toBeLessThan(动作.indexOf("看得到的客户(customerId)"));
});
