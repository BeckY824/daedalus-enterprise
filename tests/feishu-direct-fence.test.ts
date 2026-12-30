/** T-0389 审后修乙 d：默认出卡 对微信包把原话围起来给 AI，原话字段（项目类写工具判断点名用）不带围栏 */
import { describe, it, expect, vi } from "vitest";

const 见: { question: string; 原话?: string }[] = [];
vi.mock("@/lib/business", () => ({ getBusiness: async () => ({}) }));
vi.mock("@/lib/agent/run", () => ({ runAgent: async (x: { question: string; 原话?: string }) => (见.push(x), { proposals: [] }) }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), 代某人跑: async (_u: unknown, f: () => unknown) => f() }));
vi.mock("@/lib/enterprise/visibility", async (原) => ({ ...(await 原<object>()), 以谁的身份: async (_i: string, f: () => unknown) => f() }));

import { 默认出卡 } from "@/packs/feishu/lib/feishu-direct";

const 我 = { id: "u1", name: "我" } as never;
describe("默认出卡 围栏", () => {
  it("围 = true：question 带围栏、原话不带；不围：原样", async () => {
    见.length = 0;
    await 默认出卡({ 文: "示例甲：要40座", 我, 围: true });
    await 默认出卡({ 文: "示例乙：普通文字", 我 });
    expect(见[0].question).toContain("<聊天记录>");
    expect(见[0].question).toContain("示例甲：要40座");
    expect(见[0].原话).toBe("示例甲：要40座");
    expect(见[1].question).toMatch(/^【[^\n]*propose_plan[^\n]*】\n(?:【[^\n]*】\n)*示例乙：普通文字$/);
    expect(见[1].原话).toBe("示例乙：普通文字");
  });
  it("重出要点带客户：客户行在围栏外（聊天记录之前），聊天在围栏内，原话不含客户 id 和名字", async () => {
    见.length = 0;
    await 默认出卡({ 文: "示例甲：要40座", 我, 围: true, 客户: { id: "cust-1", 名: "示例客户" } });
    const q = 见[0].question;
    expect(q.indexOf("cust-1")).toBeGreaterThanOrEqual(0);
    expect(q.indexOf("cust-1")).toBeLessThan(q.indexOf("<聊天记录>"));
    expect(q.indexOf("示例甲：要40座")).toBeGreaterThan(q.indexOf("<聊天记录>"));
    expect(q.indexOf("示例甲：要40座")).toBeLessThan(q.indexOf("</聊天记录>"));
    expect(见[0].原话).toBe("示例甲：要40座");
  });
});
