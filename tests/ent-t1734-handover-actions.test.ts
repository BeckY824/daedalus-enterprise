/** T-1734 分线行走页面动作：确认、说明、通知、改接手人、撤回。数据编造 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
const mocks = vi.hoisted(() => ({ user: { id: "", name: "人", email: "a@x", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("@/lib/business", async (原) => { const m = await 原<typeof import("@/lib/business")>(); return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) }; });
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, requireAdmin: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 交接分线 } from "@/app/(app)/projects/handover/actions";
import { 确认交接, 改接手人, 撤回交接, 待确认的交接 } from "@/app/(app)/customers/handover-actions";
import { 取改接手人候选 } from "@/app/(app)/customers/handover-pick-actions";
import { 存本人接收 } from "@/lib/enterprise/receive-self";
import { 发起交一位客户, 读离职交接 } from "@/lib/enterprise/offboard-handover";

let 号 = 0, 老板 = "", 走 = "", 内接 = "", 外接 = "";
const 当 = (id: string, role = "SALES") => { mocks.user = { ...mocks.user, id, role }; };
const 建人 = async (email: string, bizRole: string, line: "内贸" | "外贸" | null, active = true, managerId: string | null = null, role = "SALES") => {
  const id = (await prisma.user.create({ data: { email, name: email, title: "", role, password: "x", active } })).id;
  await prisma.entMember.create({ data: { userId: id, bizRole, line, managerId } });
  return id;
};
const 客 = async (bizLine: string) => (await prisma.customer.create({ data: { name: `客户${++号}`, phone: `1390000${String(号).padStart(4, "0")}`, salesOwnerId: 走, bizLine } })).id;
const 主 = async (id: string) => (await prisma.customer.findUniqueOrThrow({ where: { id } })).salesOwnerId;
const 行 = (to: string) => prisma.entHandover.findFirstOrThrow({ where: { fromUserId: 走, toUserId: to, way: "分线全部" } });
const 发起 = async () => {
  const 内 = await 客("内贸"), 外 = await 客("外贸");
  await prisma.lead.create({ data: { name: "线索甲", ownerId: 走 } });
  当(老板, "ADMIN");
  expect(await 交接分线(走, { 内贸: 内接, 外贸: 外接, 其余给: "外贸" })).toMatchObject({ ok: true });
  return { 内, 外 };
};

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  号 = 0;
  老板 = await 建人("boss", "director", null, true, null, "ADMIN");
  走 = await 建人("gone", "sales", "内贸", false, 老板);
  内接 = await 建人("to-in", "sales", "内贸", true, 老板);
  外接 = await 建人("to-out", "sales", "外贸", true, 老板);
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe("分线行走页面动作", () => {
  it("确认只搬自己那条线", async () => {
    const m = await 发起();
    当(内接);
    expect(await 确认交接((await 行(内接)).id)).toMatchObject({ ok: true });
    expect([await 主(m.内), await 主(m.外)]).toEqual([内接, 走]);
    expect((await prisma.lead.findFirstOrThrow()).ownerId).toBe(走);
    expect((await 行(外接)).status).toBe("待确认");
  });
  it("确认前说明写明哪条线；非其余不说线索渠道也转；两人都有通知", async () => {
    await 发起();
    当(内接);
    const 甲 = JSON.stringify((await 待确认的交接()).等我确认);
    expect(甲).toContain("内贸线的客户");
    expect(甲).toContain("线索、渠道不在这笔里");
    expect(甲).toContain("内贸这一笔（");
    当(外接);
    expect(JSON.stringify((await 待确认的交接()).等我确认)).toContain("没标业务线的客户、线索、渠道转到你名下");
    for (const u of [内接, 外接]) expect((await prisma.entNotice.findMany({ where: { userId: u } })).map((n) => n.title).join()).toContain("交接给你");
  });
  it("改接手人按那一笔的线过滤，选别线的拒", async () => {
    await 发起();
    const 内二 = await 建人("in2", "sales", "内贸", true, 老板);
    当(老板, "ADMIN");
    const id = (await 行(内接)).id;
    const 候 = await 取改接手人候选(id);
    const ids = 候.ok ? 候.可选 ?? [] : [];
    expect(ids).toContain(内二);
    expect(ids).not.toContain(外接);
    expect(await 改接手人(id, 外接)).toMatchObject({ ok: false, error: expect.stringContaining("线") });
    expect(await 改接手人(id, 内二)).toMatchObject({ ok: true });
    await prisma.entMember.update({ where: { userId: 内接 }, data: { line: null } });
    // T-1755（E-1767）：有业务角色、没设线 = 两边都做，能接
    expect(await 改接手人(id, 内接)).toMatchObject({ ok: true });
    expect((await prisma.entHandover.findUniqueOrThrow({ where: { id } })).toUserId).toBe(内接);
  });
  it("一笔确认、另一笔没确认，不算整包交成；再发起整包两线也拒、不多建", async () => {
    const m = await 发起();
    当(内接);
    expect(await 确认交接((await 行(内接)).id)).toMatchObject({ ok: true });
    const 人 = (await 读离职交接({ id: 老板, role: "ADMIN" } as never)).find((p) => p.id === 走)!;
    expect(人.整包).toBeUndefined();
    expect(人.交接中).toBe(false);
    expect(人.分线等?.map((w) => w.线)).toEqual(["外贸"]);
    expect(人.客户.map((c) => [c.id, c.交接中?.线])).toEqual([[m.外, "外贸"]]);
    当(老板, "ADMIN");
    expect(await 交接分线(走, { 内贸: 内接, 外贸: 外接, 其余给: "外贸" })).toMatchObject({ ok: false });
    expect(await prisma.entHandover.count()).toBe(2);
  });
  it("撤回一笔：另一笔不动，那条线的客户能单独再交", async () => {
    const m = await 发起();
    当(老板, "ADMIN");
    expect(await 撤回交接((await 行(内接)).id)).toMatchObject({ ok: true });
    expect((await 行(外接)).status).toBe("待确认");
    expect((await 发起交一位客户({ id: 老板, role: "ADMIN" } as never, 走, m.内, 内接)).ok).toBe(true);
  });
  for (const [名, 改] of [["暂停接收", true], ["发起人没资格", false]] as const) {
    it(`交接分线拒、一笔不建：${名}`, async () => {
      await 客("内贸"); await 客("外贸");
      if (改) await 存本人接收(外接, { 接收: false });
      if (改) 当(老板, "ADMIN"); else 当(内接);
      const r = await 交接分线(走, { 内贸: 内接, 外贸: 外接 }).catch((e: Error) => ({ ok: false, error: e.message }));
      expect(r.ok).toBe(false);
      expect(await prisma.entHandover.count()).toBe(0);
    });
  }
});
