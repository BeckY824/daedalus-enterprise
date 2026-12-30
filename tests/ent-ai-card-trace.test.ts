/** T-1672 麦麦出卡留底：每行情况一条 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";

const 开 = vi.hoisted(() => ({ v: true }));
vi.mock("@/lib/capability", async (orig) => ({ ...(await orig<typeof import("@/lib/capability")>()), 新功能开着: () => 开.v }));

import { 记原卡, 记忽略, 记确认, 逐格比 } from "@/lib/enterprise/ai-card-trace";
import { 卡写记号, 带卡记号 } from "@/lib/enterprise/ai-card-once";
import { resetDb } from "./reset";

const 我 = { id: "u_trace" };
type 卡 = { id: string; kind: string; 卡号: string; content: string; at: string; 留样?: true };
const 新卡 = (): 卡 => ({ id: "p1", kind: "add_plan", 卡号: "card-1", content: "回访", at: "原定时刻" });
const 行 = () => prisma.entAiCardTrace.findUnique({ where: { userId_cardNo: { userId: 我.id, cardNo: "card-1" } } });

beforeEach(async () => {
  开.v = true;
  await resetDb();
  vi.restoreAllMocks();
});

describe("麦麦出卡留底", () => {
  it("开关关着：一行不写，卡一字不动", async () => {
    开.v = false;
    const c = 新卡();
    await 记原卡(我, [c]);
    await 记确认(prisma, 我.id, c.卡号, c);
    await 记忽略(我.id, c.卡号);
    expect(c).toEqual(新卡());
    expect(await prisma.entAiCardTrace.count()).toBe(0);
  });

  it("存原卡时库忙：照常出卡不报错，日志不带内容；确认时找不到原卡就跳过", async () => {
    const 日志 = vi.spyOn(console, "error").mockImplementation(() => {});
    const 忙 = vi.spyOn(prisma.entAiCardTrace, "create").mockRejectedValueOnce(new Error("回访 busy"));
    const c = 新卡();
    await 记原卡(我, [c]);
    忙.mockRestore();
    expect(c.留样).toBeUndefined();
    expect(日志.mock.calls.join()).not.toContain("回访");
    await 记确认(prisma, 我.id, c.卡号, c);
    expect(await prisma.entAiCardTrace.count()).toBe(0);
  });

  it("改了日期和内容再确认：改了里正好两格，原值新值都对", async () => {
    const c = 新卡();
    await 记原卡(我, [c]);
    expect(c.留样).toBe(true);
    await 记确认(prisma, 我.id, c.卡号, { ...c, content: "上门", at: "新时刻", customerName: "不比" });
    const r = await 行();
    expect(r?.result).toBe("确认");
    expect(JSON.parse(r!.changed)).toEqual({ content: { 原: "回访", 新: "上门" }, at: { 原: "原定时刻", 新: "新时刻" } });
  });

  it("原样确认：结果＝确认、改了＝空", async () => {
    const c = 新卡();
    await 记原卡(我, [c]);
    await 记确认(prisma, 我.id, c.卡号, { ...c });
    expect(await 行()).toMatchObject({ result: "确认", changed: "" });
  });

  it("同一张卡点两次确认：只记第一次，之后的忽略也不盖", async () => {
    const c = 新卡();
    await 记原卡(我, [c]);
    await 记确认(prisma, 我.id, c.卡号, { ...c });
    await 记确认(prisma, 我.id, c.卡号, { ...c, content: "第二次" });
    await 记忽略(我.id, c.卡号);
    expect(await 行()).toMatchObject({ result: "确认", changed: "" });
  });

  it("确认失败（事务回滚）：不记确认，还能再点", async () => {
    const c = 新卡();
    await 记原卡(我, [c]);
    const 记号 = { 用户id: 我.id, key: "card-1:1", 摘要: "x", 交: c };
    const 写 = () => 带卡记号(我.id, async () => ({ id: "r1" }), () => ({ 记录: "r1", 客户: "c1" }));
    await expect(卡写记号.run(记号, () => 带卡记号(我.id, async () => { throw new Error("撞号"); }, () => ({ 记录: "r", 客户: "c" })))).rejects.toThrow("撞号");
    expect((await 行())?.result).toBe("");
    await 卡写记号.run(记号, 写);
    expect((await 行())?.result).toBe("确认");
  });

  it("忽略记一笔；忽略后又确认，按确认记", async () => {
    const c = 新卡();
    await 记原卡(我, [c]);
    await 记忽略(我.id, c.卡号);
    expect((await 行())?.result).toBe("忽略");
    await 记确认(prisma, 我.id, c.卡号, c);
    expect((await 行())?.result).toBe("确认");
  });

  it("拿别人的卡号来记：不认", async () => {
    const c = 新卡();
    await 记原卡(我, [c]);
    await 记确认(prisma, "u_other", c.卡号, c);
    await 记忽略("u_other", c.卡号);
    expect((await 行())?.result).toBe("");
    expect(await prisma.entAiCardTrace.count()).toBe(1);
  });

  it("切换视图中：不写", async () => {
    const c = 新卡();
    await 记原卡({ ...我, 视图由: { id: "boss" } }, [c]);
    expect(c.留样).toBeUndefined();
    expect(await prisma.entAiCardTrace.count()).toBe(0);
  });

  it("只是写法不同（时间写法、键序、空串、空数组、空格子）：改了＝空", () => {
    expect(逐格比(
      { nextAt: "2027-01-05 10:00", 现: { a: 1, b: "x" }, 表: [{ kind: "phone", value: "1" }], 备: "", 空表: [], 格: {} },
      { nextAt: "2027-01-05T10:00:00", 现: { b: "x", a: 1, c: "" }, 表: [{ value: "1", kind: "phone" }], 备: null, 格: { d: undefined, e: [] } },
    )).toEqual({});
    expect(Object.keys(逐格比({ nextAt: "2027-01-05 10:00", at: "2027-01-05" }, { nextAt: "2027-01-05 11:00", at: "2027-01-06" }))).toEqual(["nextAt", "at"]);
  });
});
