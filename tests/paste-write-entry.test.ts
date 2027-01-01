/**
 * 粘贴直写只在首页入口（P2 直写 · 审后必改 A·3 / A·4）：
 *   客户端：只有首页那一屏（scope 为 首页屏、宽模式）的请求带「入口: 首页AI框」；客户页 / 列表页的 AiDock 不带；
 *   服务端：stream route 判直写前必须先看入口标记，缺省 = 不直写（客户端标记只能收窄）；
 *   留痕：applyProposal 的 来源「粘贴直写」只进审计 detail，不参与权限。
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const 读 = (p: string) => readFileSync(p, "utf8");

describe("粘贴直写入口范围", () => {
  it("客户端：只有首页屏带入口标记，AiDock 的 scope 是 pathname 不带", () => {
    const h = 读("src/app/(app)/dashboard/useHomeTurns.ts");
    expect(h).toMatch(/scope === 首页屏 && 模式 === "宽" \? \{ 入口: "首页AI框"/);
    expect(h.match(/入口: "首页AI框"/g)).toHaveLength(1);
    expect(读("src/components/AiDock.tsx")).not.toContain("首页AI框");
  });
  it("服务端：入口标记不是首页AI框就不判直写，且判直写在判入口之后", () => {
    const r = 读("src/app/api/ai/stream/route.ts");
    const i = r.indexOf('body.入口 !== "首页AI框"');
    expect(i).toBeGreaterThan(0);
    expect(r.indexOf("判直写({", i)).toBeGreaterThan(i);
  });
  it("服务端：写前确认开着、一张卡都没出时也补「没有写入」（补话不排除 要确认）", () => {
    const r = 读("src/app/api/ai/stream/route.ts");
    const 行 = r.split("\n").find((l) => l.includes("const 补话")) ?? "";
    expect(行).toContain("r.proposals.length === 0");
    expect(行).not.toContain("要确认");
  });
  it("留痕：来源只进审计 detail，不进权限判断", () => {
    const a = 读("src/app/(app)/dashboard/apply.ts");
    expect(a).toContain("...(来源 ? { 来源 } : {})");
    // 三处都是 选项?.来源：传给 做这张卡的粘贴直写、飞书直写（只进审计）两处，再一处决定要不要接第二步（第二步在服务端另判三道，见 paste-autofill.test.ts）
    expect(a.match(/来源 ===/g)?.length).toBe(3);
  });
});
