/** T-1733 离职交接：「暂不分配」和没标的客户按地址、离职人的线判出线；页面行线和服务端实际交出的同一批。数据编造 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
vi.mock("@/lib/business", async (原) => { const m = await 原<typeof import("@/lib/business")>(); return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) }; });
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 权限组织 } from "@/lib/enterprise/org";
import { 发起平均交给, 读离职交接 } from "@/lib/enterprise/offboard-handover";
import { 离职页行线 } from "@/lib/enterprise/handover-line-page";

let 号 = 0, 老板 = "", 外走 = "", 无线走 = "", 外接 = "", 内接 = "";
const 建人 = async (email: string, bizRole: string, line: "内贸" | "外贸" | null, active = true, managerId: string | null = null, role = "SALES") => {
  const id = (await prisma.user.create({ data: { email, name: email, title: "", role, password: "x", active } })).id;
  await prisma.entMember.create({ data: { userId: id, bizRole, line, managerId } });
  return id;
};
const 建 = async (owner: string, bizLine: string | null, 国: string | null = null, 省: string | null = null) =>
  (await prisma.customer.create({ data: { name: `客户${++号}`, phone: `1390000${String(号).padStart(4, "0")}`, salesOwnerId: owner, bizLine, addrCountry: 国, addrProvince: 省 } })).id;
const 页线 = async () => {
  const org = (await 权限组织())!;
  const 收 = new Map<string, string | null>();
  const 人们 = await 读离职交接({ id: 老板, role: "ADMIN" } as never, undefined, 收);
  return 离职页行线(人们, 收, org);
};
const 交 = (from: string, to: string, 业务线: "内贸" | "外贸" | "未标") => 发起平均交给({ id: 老板, role: "ADMIN" } as never, from, [to], [], { 业务线 });
const 交出 = (r: Awaited<ReturnType<typeof 交>>) => (r.ok ? r.发起.flatMap((x) => x.客户).sort() : r.error);

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  号 = 0;
  老板 = await 建人("boss", "director", null, true, null, "ADMIN");
  外走 = await 建人("gone-out", "sales", "外贸", false, 老板);
  无线走 = await 建人("gone-none", "sales", null, false, 老板);
  外接 = await 建人("to-out", "sales", "外贸", true, 老板);
  内接 = await 建人("to-in", "sales", "内贸", true, 老板);
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

const 造情况 = async () => ({
  标内: await 建(外走, "内贸", "美国"),
  标外: await 建(外走, "外贸", null, "广东省"),
  港: await 建(外走, "暂不分配", "中国", "香港特别行政区"),
  国外: await 建(外走, null, "德国"),
  大陆: await 建(外走, "暂不分配", null, "广东省"),
  没地址: await 建(外走, "暂不分配"),
  空标没地址: await 建(外走, null),
});

describe("情况表：页面行线", () => {
  it("标签照标签；暂不分配 / 空按地址；没地址按离职人线", async () => {
    const c = await 造情况();
    const 无 = await 建(无线走, "暂不分配");
    const 线 = await 页线();
    const 要 = { 标内: "内贸", 标外: "外贸", 港: "外贸", 国外: "外贸", 大陆: "内贸", 没地址: "外贸", 空标没地址: "外贸" } as const;
    for (const [k, v] of Object.entries(要)) expect([k, 线.get(`c:${c[k as keyof typeof c]}`)]).toEqual([k, v]);
    expect(线.get(`c:${无}`)).toBeNull();
  });
  it("项目：没标、客户标了照现行取法不变；标暂不分配的按地址、离职人线", async () => {
    const 客 = await 建(内接, "内贸", "中国", "广东省"), 客空 = await 建(内接, null, "中国", "广东省");
    const 建项 = async (bizLine: string | null, 国: string | null = null, customerId = 客) => (await prisma.project.create({ data: { name: `项目${++号}`, customerId, ownerId: 外走, creatorId: 老板, bizLine, addrCountry: 国 } })).id;
    const 空 = await 建项(null), 暂 = await 建项("暂不分配", "美国"), 空空 = await 建项(null, "美国", 客空);
    const 线 = await 页线();
    // 没标的项目、客户标了：现行取法（负责人已停用、没公海历史 = 判不出），不因本单变
    expect(线.get(`p:${空}`)).toBeNull();
    // 客户地址优先，客户四格全空才看项目地址
    expect(线.get(`p:${暂}`)).toBe("内贸");
    expect(线.get(`p:${空空}`)).toBe("内贸");
  });
  it("一次查很多位：客户的查库次数不随条数涨，不逐位查成员表", async () => {
    const 数 = async () => {
      const a = vi.spyOn(prisma.customer, "findMany"), b = vi.spyOn(prisma.entMember, "findUnique");
      await 页线();
      const n = [a.mock.calls.length, b.mock.calls.length];
      vi.restoreAllMocks();
      return n;
    };
    await 建(外走, "暂不分配");
    const 少 = await 数();
    for (let i = 0; i < 12; i++) await 建(外走, "暂不分配");
    expect(await 数()).toEqual(少);
  });
});

describe("服务端实际交出的和页面筛出的同一批", () => {
  it.each(["外贸", "内贸"] as const)("筛%s", async (线名) => {
    const c = await 造情况();
    const 线 = await 页线();
    const 页 = Object.values(c).filter((id) => 线.get(`c:${id}`) === 线名).sort();
    expect(交出(await 交(外走, 线名 === "外贸" ? 外接 : 内接, 线名))).toEqual(页);
  });
  it("离职人没设线、没地址：仍是未标，内贸、外贸的人都能接", async () => {
    const id = await 建(无线走, "暂不分配");
    expect(交出(await 交(无线走, 内接, "未标"))).toEqual([id]);
  });
  it("不筛时两条线（含按地址判出的）都有：请分两次交", async () => {
    await 建(外走, "暂不分配", "美国");
    await 建(外走, "暂不分配", null, "广东省");
    const r = await 发起平均交给({ id: 老板, role: "ADMIN" } as never, 外走, [外接]);
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("分两次交") });
  });
});
