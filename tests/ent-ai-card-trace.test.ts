/** T-1672 麦麦出卡留底：每行情况一条 */
import { 北京日 } from "./helpers/beijing-date";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";

const 开 = vi.hoisted(() => ({ v: true }));
vi.mock("@/lib/capability", async (orig) => ({ ...(await orig<typeof import("@/lib/capability")>()), 新功能开着: () => 开.v }));

import { 记原卡, 记忽略, 记确认, 逐格比, 关留底连接 } from "@/lib/enterprise/ai-card-trace";
import { 卡写记号, 带卡记号 } from "@/lib/enterprise/ai-card-once";
import { resetDb } from "./reset";
import { 按卡号认 } from "@/app/(app)/dashboard/apply-by-card";

const 我 = { id: "u_trace" };
type 卡 = { id: string; kind: string; 卡号: string; content: string; at: string; 留样?: true };
const 新卡 = (): 卡 => ({ id: "p1", kind: "add_plan", 卡号: "card-1", content: "回访", at: "原定时刻" });
const 行 = () => prisma.entAiCardTrace.findUnique({ where: { userId_cardNo: { userId: 我.id, cardNo: "card-1" } } });

afterAll(() => 关留底连接());

beforeEach(async () => {
  开.v = true;
  await resetDb();
  vi.restoreAllMocks();
});

/** 第几天，只拿来当格式样本 */
const 日 = (n: number) => 北京日(n * 864e5);

describe("麦麦出卡留底", () => {
  it("开关关着：一行不写，卡一字不动", async () => {
    开.v = false;
    await 关留底连接();
    const c = 新卡();
    await 记原卡(我, [c]);
    await 记确认(null, 我.id, c.卡号, c);
    await 记确认(prisma, 我.id, c.卡号, c);
    await 记忽略(我.id, c.卡号);
    expect(c).toEqual(新卡());
    expect(await prisma.entAiCardTrace.count()).toBe(0);
    expect((globalThis as { __留底连接?: unknown }).__留底连接).toBeUndefined();
  });

  it("别的连接占着写锁，出三张卡：2 秒内返回、卡照常、主连接读不被拖住、日志不带内容；确认时找不到原卡就跳过", async () => {
    const 日志 = vi.spyOn(console, "error").mockImplementation(() => {});
    const 占 = new PrismaClient({ datasourceUrl: `${process.env.DATABASE_URL}?connection_limit=1` });
    const 卡们 = [1, 2, 3].map((n) => ({ ...新卡(), 卡号: `card-${n}` }));
    try {
      await 占.$executeRawUnsafe("BEGIN IMMEDIATE");
      const 起 = performance.now();
      const 出 = 记原卡(我, 卡们);
      await new Promise((r) => setImmediate(r));
      await prisma.user.count();
      const 读毫秒 = performance.now() - 起;
      await 出;
      const 写毫秒 = performance.now() - 起;
      console.log(`[占锁] 出三张卡 ${Math.round(写毫秒)} 毫秒，主连接读 ${Math.round(读毫秒)} 毫秒`);
      expect(写毫秒).toBeLessThan(2000);
      expect(读毫秒).toBeLessThan(500);
    } finally {
      await 占.$executeRawUnsafe("ROLLBACK");
      await 占.$disconnect();
    }
    expect(卡们.map((c) => c.留样)).toEqual([undefined, undefined, undefined]);
    expect(日志.mock.calls.join()).toContain("记原卡失败");
    expect(日志.mock.calls.join()).not.toContain("回访");
    await 记确认(prisma, 我.id, "card-1", 卡们[0]);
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
      { nextAt: `${日(5)} 10:00`, 现: { a: 1, b: "x" }, 表: [{ kind: "phone", value: "1" }], 备: "", 空表: [], 格: {} },
      { nextAt: `${日(5)}T10:00:00`, 现: { b: "x", a: 1, c: "" }, 表: [{ value: "1", kind: "phone" }], 备: null, 格: { d: undefined, e: [] } },
    )).toEqual({});
    expect(Object.keys(逐格比({ nextAt: `${日(5)} 10:00`, at: 日(5) }, { nextAt: `${日(5)} 11:00`, at: 日(6) }))).toEqual(["nextAt", "at"]);
  });

  it("时刻后面带文字的按文字比：改了文字要比得出来", () => {
    expect(Object.keys(逐格比({ at: `${日(5)} 10:00 上午` }, { at: `${日(5)} 10:00（改在门口）` }))).toEqual(["at"]);
  });

  // 建客户卡：出卡原样 → 卡画出来时系统补五格、号码并进联系方式几行
  const 线索卡 = () => ({ id: "p1", kind: "add_lead", 卡号: "card-1", name: "测试单位", source: "某平台", phone: "13000000000", 待确认: ["phone"] });
  const 初稿 = { source: "渠道甲", ownerId: "u_s", 分配方式: 1, 节点: "节点一", 业务线: "线甲" };
  const 交卡 = () => ({ ...线索卡(), ...初稿, phone: "", 联系方式: [{ kind: "phone", value: "13000000000" }], 待确认: ["联系方式"] });
  const 办 = async (交: object, 附: object) => {
    await 记原卡(我, [线索卡()]);
    await 记确认(prisma, 我.id, "card-1", 交, 附);
    const r = (await 行())!;
    return { 改了: r.changed ? JSON.parse(r.changed) : {}, 补: r.systemFilled ? JSON.parse(r.systemFilled) : {} };
  };

  it("建客户卡一格没改就确认：改了＝空，系统补的里有那几格", async () => {
    const { 改了, 补 } = await 办(交卡(), { 初稿 });
    expect(改了).toEqual({});
    expect(Object.keys(补).sort()).toEqual(Object.keys(初稿).sort());
    expect(补.source).toEqual({ 原: "某平台", 新: "渠道甲" });
  });

  it("人把系统补的业务线改掉：改了里有业务线，原值是补的那个", async () => {
    const { 改了 } = await 办({ ...交卡(), 业务线: "线乙" }, { 初稿 });
    expect(改了).toEqual({ 业务线: { 原: "线甲", 新: "线乙" } });
  });

  it("浏览器多带别的格：服务端不收", async () => {
    const { 改了, 补 } = await 办({ ...交卡(), name: "改过的单位" }, { 初稿: { ...初稿, name: "改过的单位", remark: "x" } });
    expect(Object.keys(改了)).toEqual(["name"]);
    expect(补.name).toBeUndefined();
    expect(补.remark).toBeUndefined();
  });

  it("带卡号确认（不开事务、事务里记号两条路）：初稿都带到", async () => {
    const 选项 = { 卡号: "card-1", 初稿 };
    for (const 走记号 of [false, true]) {
      await resetDb();
      await 记原卡(我, [线索卡()]);
      await 按卡号认(交卡() as never, 我 as never, 选项, async () => {
        if (走记号) await 带卡记号(我.id, async () => ({ id: "r1" }), () => ({ 记录: "r1", 客户: "c1" }));
        return { ok: true } as never;
      });
      expect(await 行()).toMatchObject({ result: "确认", changed: "" });
      expect((await 行())!.systemFilled).toContain("业务线");
    }
  });

  it("确认方式：人点的记人点，粘贴直写自动确认的记自动；开关关着带了确认选项也一行不写", async () => {
    for (const [附, 方式] of [[undefined, "人点"], [{ 来源: "粘贴直写" }, "自动"]] as const) {
      await resetDb();
      const c = 新卡();
      await 记原卡(我, [c]);
      await 记确认(prisma, 我.id, c.卡号, c, 附);
      expect((await 行())?.confirmMode).toBe(方式);
    }
    await resetDb();
    开.v = false;
    const r = { ok: true, message: "" } as const;
    expect(await 按卡号认(线索卡() as never, 我 as never, { 卡号: "card-1", 来源: "粘贴直写", 初稿 }, async () => r)).toBe(r);
    expect(await prisma.entAiCardTrace.count()).toBe(0);
  });
});
