/** 上一轮的建议卡没点确认，下一问答「还没写进去，在卡片点确认」不该被当成假话换掉（T-0728） */
import { describe, it, expect, vi } from "vitest";
import { 卡片记号, 有没点的卡, 说的是上一张卡 } from "@/lib/agent/card-state-note";
import { 没出卡片 } from "@/lib/agent/run";

const 答 = "还没写进去，在上面卡片点确认才会记。";
vi.mock("@/lib/llm", () => ({
  buildSystemPrompt: () => "系统提示",
  chatMessagesJSON: async () => ({ final: true }),
  chatTextStream: async (_m: unknown, _o: unknown, onToken: (t: string) => void) => { onToken(答); return 答; },
  chatTools: async () => ({ text: "", toolCalls: [] }),
}));

const 问 = async (history: { q: string; a: string }[]) => {
  process.env.AGENT_INTENTS = "0";
  const { runAgent } = await import("@/lib/agent/run");
  return runAgent({ question: "刚才那条记上了吗", history, user: { id: "u1", name: "编造甲" }, b: { customer: "客户", brief: "编造", statusLabels: {}, 术语: {} } as never });
};

describe("卡片记号", () => {
  it("没卡不加", () => expect(卡片记号([])).toBe(""));
  it("没点、已写入、已忽略照数说", () => {
    const s = 卡片记号([undefined, "done", "done", "denied"]);
    expect(s).toContain("1 张还没写进去，没点确认或没写成，在上面卡片点确认才会记");
    expect(s).toContain("2 张已写入");
    expect(s).toContain("1 张已忽略，没记");
    expect(有没点的卡(s)).toBe(true);
  });
  it("全点了 / 全忽略了不算还有没点的", () => {
    expect(有没点的卡(卡片记号(["done"]))).toBe(false);
    expect(有没点的卡(卡片记号(["denied", "denied"]))).toBe(false);
  });
  it("前面有「中途停掉」那句也认得出", () => expect(有没点的卡(`（这一答被中途停掉了）${卡片记号([undefined])}半截`)).toBe(true));
});

describe("没出卡却提到卡片：哪种算真话", () => {
  const 上 = `${卡片记号([undefined])}拟好了`;
  it.each(["刚才那条记上了吗", "写进去没有", "那张卡呢", "保存了吗"])("%s：问的是上一张，放行", (问) => expect(说的是上一张卡(上, 问, "还没，在上面卡片点确认才会记")).toBe(true));
  it.each(["再记一条：下周看样品", "给编造乙建个客户", "把刚才那条改成周五", "帮我约一个回访", "今天有几个待办", "刚才那位客户，明天上午安排个回访", "给另一位客户也排个计划，出张卡", "上面那位客户，状态标成有意向", "那个客户的预算更新为二十万", "那条沟通删掉", "刚才那位客户，下周三提醒我回访"])("%s：没有新卡就照旧拦", (问) => expect(说的是上一张卡(上, 问, "在卡片点确认")).toBe(false));
  it("答的是又拟好一张：照旧拦", () => expect(说的是上一张卡(上, "刚才那条记上了吗", "拟好了，你点确认")).toBe(false));
  it("上一答没有还在等的卡：照旧拦", () => expect(说的是上一张卡(卡片记号(["done"]), "刚才那条记上了吗", "在卡片点确认")).toBe(false));
});

describe("run 的兜底", () => {
  it("最近一轮有没点的卡：提卡片的回答原样给", async () => {
    expect((await 问([{ q: "记一笔", a: `${卡片记号([undefined])}拟好了` }])).text).toContain("在上面卡片点确认");
  });
  it("最近一轮的卡都点过了：照旧换掉", async () => {
    expect((await 问([{ q: "记一笔", a: `${卡片记号(["done"])}拟好了` }])).text).toContain(没出卡片);
  });
});
