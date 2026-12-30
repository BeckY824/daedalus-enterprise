/** T-1734 离职交接分线交给：确认只搬自己那条线，「其余」那一笔另带线索、渠道、别人客户上的项目。数据编造 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
vi.mock("@/lib/business", async (原) => { const m = await 原<typeof import("@/lib/business")>(); return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) }; });
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 发起分线交给, 发起交一位客户, 确认离职交接 } from "@/lib/enterprise/offboard-handover";
import { 表 } from "./t1734-handover-table";

let 号 = 0, 老板 = "", 走 = "", 内接 = "", 外接 = "", 旁人 = "";
const 建人 = async (email: string, bizRole: string, line: "内贸" | "外贸" | null, active = true, managerId: string | null = null, role = "SALES") => {
  const id = (await prisma.user.create({ data: { email, name: email, title: "", role, password: "x", active } })).id;
  await prisma.entMember.create({ data: { userId: id, bizRole, line, managerId } });
  return id;
};
const 我 = () => ({ id: 老板, role: "ADMIN" }) as never;
const 客 = async (bizLine: string | null, owner = 走) =>
  (await prisma.customer.create({ data: { name: `客户${++号}`, phone: `1390000${String(号).padStart(4, "0")}`, salesOwnerId: owner, bizLine } })).id;
const 项 = async (customerId: string, bizLine: string) =>
  (await prisma.project.create({ data: { name: `项目${++号}`, customerId, ownerId: 走, creatorId: 走, bizLine } })).id;
const 办 = async (customerId: string) => (await prisma.task.create({ data: { title: `待办${++号}`, customerId, ownerId: 走 } })).id;
const 计 = async (customerId: string) => (await prisma.followPlan.create({ data: { subject: `计划${++号}`, plannedAt: new Date(), customerId, ownerId: 走 } })).id;

const 造 = async () => {
  const 内 = await 客("内贸"), 外 = await 客("外贸"), 别客 = await 客("外贸", 旁人);
  return {
    内, 外, 别客,
    // 项目标签和客户相反
    内项: await 项(内, "外贸"), 外项: await 项(外, "内贸"), 别项: await 项(别客, "外贸"),
    内办: await 办(内), 外办: await 办(外), 别办: await 办(别客), 内计: await 计(内), 外计: await 计(外),
    线索: (await prisma.lead.create({ data: { name: "线索甲", ownerId: 走 } })).id,
    渠道: (await prisma.channel.create({ data: { name: "渠道甲", channelOwnerId: 走 } })).id,
    主渠: (await prisma.entChannelMain.create({ data: { name: "主渠道甲", ownerId: 走 } })).id,
  };
};
type 物 = Awaited<ReturnType<typeof 造>>;
const 归 = async (m: 物) => {
  const 客主 = async (id: string) => (await prisma.customer.findUniqueOrThrow({ where: { id } })).salesOwnerId;
  const 项主 = async (id: string) => (await prisma.project.findUniqueOrThrow({ where: { id } })).ownerId;
  const 办主 = async (id: string) => (await prisma.task.findUniqueOrThrow({ where: { id } })).ownerId;
  const 计主 = async (id: string) => (await prisma.followPlan.findUniqueOrThrow({ where: { id } })).ownerId;
  const 名 = new Map([[走, "走"], [内接, "内接"], [外接, "外接"], [旁人, "旁人"]]);
  const 原 = {
    内: await 客主(m.内), 外: await 客主(m.外),
    内项: await 项主(m.内项), 外项: await 项主(m.外项), 别项: await 项主(m.别项),
    内办: await 办主(m.内办), 外办: await 办主(m.外办), 别办: await 办主(m.别办), 内计: await 计主(m.内计), 外计: await 计主(m.外计),
    线索: (await prisma.lead.findUniqueOrThrow({ where: { id: m.线索 } })).ownerId,
    渠道: (await prisma.channel.findUniqueOrThrow({ where: { id: m.渠道 } })).channelOwnerId,
    主渠: (await prisma.entChannelMain.findUniqueOrThrow({ where: { id: m.主渠 } })).ownerId,
  };
  return Object.fromEntries(Object.entries(原).map(([k, v]) => [k, 名.get(v ?? "") ?? v]));
};
const 全在走 = { 内: "走", 外: "走", 内项: "走", 外项: "走", 别项: "走", 内办: "走", 外办: "走", 别办: "走", 内计: "走", 外计: "走", 线索: "走", 渠道: "走", 主渠: "走" };
const 甲搬后 = { ...全在走, 内: "内接", 内项: "内接", 内办: "内接", 内计: "内接" };

const 发起 = () => 发起分线交给(我(), 走, { 内贸: 内接, 外贸: 外接, 其余给: "外贸" });
const 行 = (to: string) => prisma.entHandover.findFirstOrThrow({ where: { fromUserId: 走, toUserId: to, way: "分线全部" } });
const 确认 = async (to: string) => 确认离职交接({ id: to, role: "SALES" }, await 行(to));
const 待确认数 = () => prisma.entHandover.count({ where: { status: "待确认" } });

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(1_949_767_200_000);
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  号 = 0;
  老板 = await 建人("boss", "director", null, true, null, "ADMIN");
  走 = await 建人("gone", "sales", "内贸", false, 老板);
  内接 = await 建人("to-in", "sales", "内贸", true, 老板);
  外接 = await 建人("to-out", "sales", "外贸", true, 老板);
  旁人 = await 建人("other", "sales", "外贸", true, 老板);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe("确认分线行", () => {
  it("甲确认、乙没确认只搬甲那条线；乙再确认，其余全过去、名下清空", async () => {
    const m = await 造();
    expect((await 发起()).ok).toBe(true);
    expect(await 确认(内接)).toMatchObject({ 客户: [m.内], 项目: [m.内项] });
    expect(await 归(m)).toEqual(甲搬后);
    expect(await 待确认数()).toBe(1);
    expect(await 确认(外接)).toMatchObject({ 客户: [m.外] });
    expect(await 归(m)).toEqual({ ...甲搬后, 外: "外接", 外项: "外接", 别项: "外接", 外办: "外接", 别办: "外接", 外计: "外接", 线索: "外接", 渠道: "外接", 主渠: "外接" });
  });
  it("乙先确认：甲那条线一件不动", async () => {
    const m = await 造();
    await 发起();
    await 确认(外接);
    const 后 = await 归(m);
    expect([后.内, 后.内项, 后.内办, 后.内计, 后.线索, 后.别项]).toEqual(["走", "走", "走", "走", "外接", "外接"]);
  });
  it("发起后清单里客户的线改了：拒，什么都不搬", async () => {
    const m = await 造();
    await 发起();
    await prisma.customer.update({ where: { id: m.内 }, data: { bizLine: "外贸" } });
    expect(await 确认(内接)).toHaveProperty("跨线", expect.stringContaining("业务线改了"));
    expect(await 归(m)).toEqual(全在走);
    expect(await 待确认数()).toBe(2);
  });
  it("发起后接手人的线改了：拒，什么都不搬", async () => {
    const m = await 造();
    await 发起();
    await prisma.entMember.update({ where: { userId: 内接 }, data: { line: "外贸" } });
    expect(await 确认(内接)).toHaveProperty("跨线", expect.stringContaining("外贸线"));
    expect(await 归(m)).toEqual(全在走);
    expect(await 待确认数()).toBe(2);
  });
  it("发起后名下多了客户：只搬清单里的，新增的留在名下", async () => {
    await 造();
    await 发起();
    const 新内 = await 客("内贸"), 新外 = await 客("外贸");
    const 主 = async (id: string) => (await prisma.customer.findUniqueOrThrow({ where: { id } })).salesOwnerId;
    await 确认(内接);
    expect([await 主(新内), await 主(新外)]).toEqual([走, 走]);
    await 确认(外接);
    expect([await 主(新内), await 主(新外)]).toEqual([走, 走]);
  });
  it("被单条待确认盖住的客户和它的项目、待办：不搬", async () => {
    const m = await 造();
    const 单 = await 客("内贸"), 单项 = await 项(单, "内贸"), 单办 = await 办(单);
    expect((await 发起交一位客户(我(), 走, 单, 内接)).ok).toBe(true);
    await 发起();
    const h = await prisma.entHandover.findFirstOrThrow({ where: { way: "分线全部", toUserId: 内接 } });
    await 确认离职交接({ id: 内接, role: "SALES" }, h);
    await 确认(外接);
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: 单 } })).salesOwnerId).toBe(走);
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 单项 } })).ownerId).toBe(走);
    expect((await prisma.task.findUniqueOrThrow({ where: { id: 单办 } })).ownerId).toBe(走);
    expect((await 归(m)).内).toBe("内接");
  });
});

describe("发起分线交给：不成的一笔都不建", () => {
  const 不建 = async (r: Awaited<ReturnType<typeof 发起>>, 话: RegExp, 原有 = 0) => {
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(话);
    expect(await 待确认数()).toBe(原有);
  };
  it("线不符", async () => {
    await 造();
    await 不建(await 发起分线交给(我(), 走, { 内贸: 外接, 外贸: 内接 }), /不能接/);
  });
  it("点两次", async () => {
    await 造();
    await 发起();
    await 不建(await 发起(), /等/, 2);
  });
  it("冷却中的接手人", async () => {
    const m = await 造();
    await prisma.customerOwnerLog.create({ data: { customerId: m.外, userId: 外接, fromOwnerId: 外接, toOwnerId: "占位", kind: "pool-release", at: new Date(Date.now() - 10 * 86_400_000) } });
    await 不建(await 发起(), /天/);
  });
});

describe("T-1734 丁：审查必改", () => {
  const 主 = async (id: string) => (await prisma.customer.findUniqueOrThrow({ where: { id } })).salesOwnerId;
  const 项主 = async (id: string) => (await prisma.project.findUniqueOrThrow({ where: { id } })).ownerId;
  it("同事客户上的内贸、外贸项目各归自己那条线（待办、计划跟项目），名下不剩", async () => {
    const m = await 造();
    const 同客 = await 客("内贸", 旁人), 同项 = await 项(同客, "内贸"), 同办 = await 办(同客);
    await 发起();
    await 确认(内接);
    expect([await 项主(同项), (await prisma.task.findUniqueOrThrow({ where: { id: 同办 } })).ownerId, await 项主(m.别项)]).toEqual([内接, 内接, 走]);
    await 确认(外接);
    expect(await prisma.project.count({ where: { ownerId: 走 } })).toBe(0);
  });
  it("指定了其余给外贸、外贸没有客户：照办，线索去外贸接手人", async () => {
    const 内 = await 客("内贸"), 别项 = await 项(await 客("外贸", 旁人), "外贸");
    const 线索 = (await prisma.lead.create({ data: { name: "线索乙", ownerId: 走 } })).id;
    expect((await 发起()).ok).toBe(true);
    await 确认(内接);
    await 确认(外接);
    expect([await 主(内), await 项主(别项), (await prisma.lead.findUniqueOrThrow({ where: { id: 线索 } })).ownerId]).toEqual([内接, 外接, 外接]);
  });
  it("接手人没设业务角色：发起、确认都拒（有角色没设线 = 两边都做，能接，T-1755）", async () => {
    await 造();
    const 原行 = await prisma.entMember.findUniqueOrThrow({ where: { userId: 内接 } });
    const 线空 = () => prisma.entMember.delete({ where: { userId: 内接 } });
    await 线空();
    const r = await 发起();
    expect(r.ok ? "" : r.error).toContain("还没设业务线，先在设置里补上");
    await prisma.entMember.create({ data: 原行 });
    await 发起();
    await 线空();
    expect(await 确认(内接)).toHaveProperty("跨线", expect.stringContaining("还没设业务线"));
  });
  it("撤回一笔后再分两条线被拒：说清哪条在等、现在能怎么交", async () => {
    await 造();
    await 发起();
    await prisma.entHandover.update({ where: { id: (await 行(内接)).id }, data: { status: "已撤回" } });
    const r = await 发起();
    expect(r.ok ? "" : r.error).toMatch(/外贸这一笔在等 to-out.*单条交或平均移交/);
  });
  it("发起后别处项目的业务线改了：那一笔整笔拒、请撤回重分；另一笔照常确认", async () => {
    const m = await 造();
    const 同项 = await 项(await 客("内贸", 旁人), "内贸");
    await 发起();
    await prisma.project.update({ where: { id: 同项 }, data: { bizLine: "外贸" } });
    expect(await 确认(内接)).toHaveProperty("跨线", "有 1 个项目和内贸这一笔的业务线对不上；请发起人撤回后重新分");
    expect(await 归(m)).toEqual(全在走);
    expect(await 确认(外接)).not.toHaveProperty("跨线");
    expect([await 项主(同项), await 主(m.外)]).toEqual([走, 外接]);
  });
  it("清单里的项目此刻不在离职人名下了：跳过，回执计数", async () => {
    const m = await 造();
    await 发起();
    await prisma.project.update({ where: { id: m.内项 }, data: { ownerId: 旁人 } });
    expect(await 确认(内接)).toHaveProperty("跳过", "1 个项目");
    expect(await 项主(m.内项)).toBe(旁人);
  });
  it("外贸先确认：同一同事客户上两条线的项目各归各的", async () => {
    const 同客 = await 客("内贸", 旁人), 内项 = await 项(同客, "内贸"), 外项 = await 项(同客, "外贸"), 同办 = await 办(同客);
    expect((await 发起()).ok).toBe(true);
    await 确认(外接);
    expect([await 项主(内项), await 项主(外项)]).toEqual([走, 外接]);
    await 确认(内接);
    expect([await 项主(内项), await 项主(外项), (await prisma.task.findUniqueOrThrow({ where: { id: 同办 } })).ownerId]).toEqual([内接, 外接, 外接]);
  });
  it("撤回的是带线索、渠道的那一笔：话里说清这两样要等在等的这笔确认", async () => {
    await 造();
    await 发起();
    await prisma.entHandover.update({ where: { id: (await 行(外接)).id }, data: { status: "已撤回" } });
    const r = await 发起();
    expect(r.ok ? "" : r.error).toContain("还有线索、渠道的，等这笔确认后再交");
  });
});

describe("T-1734 情况表：服务端实际建几笔（和确认框用例同一张表）", () => {
  it.each(表)("$名", async ({ 内, 外, 待办, 线索, 笔 }) => {
    let 待办客 = "";
    for (const [l, v, 接] of [["内贸", 内, 内接], ["外贸", 外, 外接]] as const) {
      if (v === "客") { await 客(l); continue; }
      expect((await 发起交一位客户(我(), 走, await 客(l), 接)).ok).toBe(true);
      if (v === "项") { const 别 = await 客(l, 旁人); await 项(别, l); 待办客 ||= 别; }
    }
    const 办id = 待办 ? await 办(待办客 || (await 客("内贸", 旁人))) : "";
    if (线索) {
      await prisma.lead.create({ data: { name: "线索甲", ownerId: 走 } });
      await prisma.channel.create({ data: { name: "渠道甲", channelOwnerId: 走 } });
    }
    const r = await 发起();
    const 线们 = r.ok ? r.发起.map((x) => x.线) : [];
    expect({ 内贸: 线们.includes("内贸"), 外贸: 线们.includes("外贸") }).toEqual(笔);
    // 待办跟着那位客户上的项目走
    if (办id && 内 === "项") {
      await 确认(内接);
      expect((await prisma.task.findUniqueOrThrow({ where: { id: 办id } })).ownerId).toBe(内接);
    }
  });
});

describe("审五：待办确认后归谁", () => {
  it.each(["内贸", "外贸"] as const)("只剩待办、其余给%s：归框里那位", async (给) => {
    const id = await 办(await 客(给 === "内贸" ? "外贸" : "内贸", 旁人));
    const r = await 发起分线交给(我(), 走, { 内贸: 内接, 外贸: 外接, 其余给: 给 });
    expect(r.ok && r.发起.map((x) => x.线)).toEqual([给]);
    const to = 给 === "内贸" ? 内接 : 外接;
    await 确认(to);
    expect((await prisma.task.findUniqueOrThrow({ where: { id } })).ownerId).toBe(to);
  });
  it("有内贸项目，待办在没项目的客户上：分不出，归其余给", async () => {
    const 别 = await 客("内贸", 旁人); await 项(别, "内贸");
    const id = await 办(await 客("内贸", 旁人));
    const r = await 发起();
    expect(r.ok && r.发起.map((x) => x.线)).toEqual(["内贸", "外贸"]);
    await 确认(内接); await 确认(外接);
    expect((await prisma.task.findUniqueOrThrow({ where: { id } })).ownerId).toBe(外接);
  });
});
