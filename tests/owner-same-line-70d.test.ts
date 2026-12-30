/**
 * 1212A-70d 审后四条必改：
 *  1 自动分配（市场发起、按地区那一支）项目标了线 = 先按标签挑人，不按地区挑完再被标签筛空；那条线没人可接 = 留待分配写原因
 *  2 离职交客户（离职带走一批客户）和带走一位同一条件：别线项目不带走，留在原负责人名下
 *  3 筛选交 / 平均移交只按这次实际交的那批判线；批里两条线 = 说清各几位、请按业务线分两次交
 *  4 重复咨询建线索项目不按创建人的线拦
 * 数据全是编的，不依赖真实今天。
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT:${u}`); }, notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 仅项目客户们, 仅项目可见 } from "@/lib/enterprise/project-only-customers";
import { 读受限客户详情 } from "@/app/(app)/customers/[id]/restricted";
import { assignSalesOwner } from "@/app/(app)/customers/actions";
import { 带走一位 } from "@/lib/carry-over-db";
import { 看全部 } from "@/lib/team-scope";
import { 自动分配线索 } from "@/app/(app)/leads/assign-actions";
import { 自动分配不参与key, 不设配额key } from "@/lib/enterprise/lead-assign";
import { 离职带走一批客户 } from "@/lib/offboard-move";
import { 交接挡, 发起平均交给 } from "@/lib/enterprise/offboard-handover";
import { 批两线问题, 批客户线数 } from "@/lib/enterprise/owner-same-line";
import { 客户随线索 } from "@/lib/enterprise/reply-overdue";
import { 同线话, 对象的线, 批分两次交话, 标签相反话 } from "@/lib/enterprise/owner-same-line-core";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 系统: 人, 市场: 人, 内甲: 人, 内乙: 人, 外丙: 人, 离职: 人;
const 造人 = async (key: string, role: string, bizRole: string, line: string | null, extra: { managerId?: string; active?: boolean } = {}): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: key, title: "", role, password: "x", ...(extra.active === false ? { active: false } : {}) } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line, ...(extra.managerId ? { managerId: extra.managerId } : {}) } });
  return { id: u.id, name: key, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; 忘掉企业版范围(); return 以谁的身份(u.id, fn); };
let 号 = 0;
const 客户 = async (owner: string, bizLine: string | null, 省 = "浙江省", 国 = "中国") =>
  (await prisma.customer.create({ data: { name: `客户${++号}`, phone: `139${String(号).padStart(8, "0")}`, salesOwnerId: owner, bizLine, addrCountry: 国, addrProvince: 省 } })).id;
const 项目 = async (customerId: string, ownerId: string, bizLine: string | null, extra: Record<string, unknown> = {}) =>
  (await prisma.project.create({ data: { name: `项目${++号}`, customerId, ownerId, creatorId: ownerId, bizLine, phase: "商机", node: "痛点挖掘", ...extra } })).id;

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  号 = 0;
  系统 = await 造人("sys", "ADMIN", "director", null);
  市场 = await 造人("mkt", "SALES", "marketing_mgr", null);
  内甲 = await 造人("n1", "SALES", "sales", "内贸");
  内乙 = await 造人("n2", "SALES", "sales", "内贸");
  外丙 = await 造人("w1", "SALES", "sales", "外贸");
  离职 = await 造人("leaver", "SALES", "sales", "内贸", { active: false });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(规则.线索分配.key, true);
  await setSetting(不设配额key, true);
  await setSetting(自动分配不参与key, { [系统.id]: "禁止" });
  await setSetting("business", { projectMode: true });
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterAll(async () => { vi.unstubAllEnvs(); await prisma.$disconnect(); });

describe("1 自动分配以项目业务线标签为先", () => {
  it("标签外贸、地区在内贸（大陆）：分给外贸的人，不按地区挑内贸的人再被标签筛空", async () => {
    const c = await 客户(市场.id, "外贸");
    const p = await 项目(c, 市场.id, "外贸", { phase: "线索", node: "潜客培育", awaitAssignAt: new Date(0), assignMode: "暂不分配" });
    const r = await 以(市场, () => 自动分配线索(p, { 项目: true, 原负责人: 市场.id }));
    expect(r).toMatchObject({ ok: true, toUserId: 外丙.id });
    expect((await prisma.project.findUnique({ where: { id: p } }))?.ownerId).toBe(外丙.id);
  });
  it("标签内贸、地区在国外：分给内贸的人", async () => {
    const c = await 客户(市场.id, "内贸", "", "美国");
    const p = await 项目(c, 市场.id, "内贸", { phase: "线索", node: "潜客培育", awaitAssignAt: new Date(0), assignMode: "暂不分配" });
    const r = await 以(市场, () => 自动分配线索(p, { 项目: true, 原负责人: 市场.id }));
    expect(r).toMatchObject({ ok: true, toUserId: 内甲.id });
  });
  it("那条线没人可接（外贸的人都禁止自动分配）：留在待分配并写明原因，项目不丢", async () => {
    await setSetting(自动分配不参与key, { [系统.id]: "禁止", [内乙.id]: "禁止", [外丙.id]: "禁止" });
    invalidateSettingsCache();
    const c = await 客户(市场.id, "外贸");
    const p = await 项目(c, 市场.id, "外贸", { phase: "线索", node: "潜客培育", awaitAssignAt: new Date(0), assignMode: "暂不分配" });
    const r = await 以(市场, () => 自动分配线索(p, { 项目: true, 原负责人: 市场.id }));
    expect(r.ok).toBe(false);
    expect(r).toMatchObject({ 待分配: true });
    expect((r as { error: string }).error).toContain("待分配");
    const 后 = await prisma.project.findUnique({ where: { id: p } });
    expect(后?.ownerId).toBe(市场.id);
    expect(后?.awaitAssignAt).not.toBeNull();
  });
  it("手选方向和标签相反的话（前端不让选、服务端同样拒）写明客户标的是哪条线", () => {
    expect(标签相反话("外贸")).toContain("这位客户标的是外贸");
    expect(标签相反话("内贸")).toContain("这位客户标的是内贸");
  });
});

describe("2 离职交客户：别线项目不带走", () => {
  it("内贸接手人接内贸客户：内贸项目带走，外贸项目留在离职者名下（和带走一位同一条件）", async () => {
    const c = await 客户(离职.id, "内贸");
    const 内 = await 项目(c, 离职.id, "内贸");
    const 外 = await 项目(c, 离职.id, "外贸");
    const r = await prisma.$transaction((tx) => 离职带走一批客户(tx, [c], 离职.id, 内乙.id, 系统.id, true));
    expect(r.转了).toEqual([c]);
    expect((await prisma.customer.findUnique({ where: { id: c } }))?.salesOwnerId).toBe(内乙.id);
    expect((await prisma.project.findUnique({ where: { id: 内 } }))?.ownerId).toBe(内乙.id);
    expect((await prisma.project.findUnique({ where: { id: 外 } }))?.ownerId).toBe(离职.id);
    expect(r.留别线).toBe(1);
  });
  it("留下的别线项目能单独交给那条线的人（交一个项目的跨线判：外贸的人接得了、内贸的人不行）", async () => {
    const c = await 客户(离职.id, "内贸");
    const 外 = await 项目(c, 离职.id, "外贸");
    const { 项目跨线问题 } = await import("@/lib/enterprise/owner-same-line");
    expect(await 项目跨线问题(外丙.id, [外])).toBeNull();
    expect(await 项目跨线问题(内乙.id, [外])).not.toBeNull();
  });
});

describe("3 只按这次实际交的那批判线", () => {
  it("批两线问题：只一条线 = 放行；两条线 = 说清各几位、请按业务线分两次交", async () => {
    const a = await 客户(离职.id, "内贸"), b = await 客户(离职.id, "内贸"), w = await 客户(离职.id, "外贸");
    expect(await 批两线问题([a, b])).toBeNull();
    expect(await 批客户线数([a, b, w])).toEqual({ 内贸: 2, 外贸: 1 });
    expect(await 批两线问题([a, b, w])).toBe(批分两次交话(2, 1));
    expect(批分两次交话(2, 1)).toContain("分两次交");
  });
  it("筛选交：离职者两条线客户都有，筛出的这批只有内贸 = 内贸接手人能接；筛出的这批两条线 = 不带确认仍挡、带确认一次交（T-1752）", async () => {
    await prisma.entMember.update({ where: { userId: 离职.id }, data: { managerId: 系统.id } });
    await 客户(离职.id, "内贸", "广东省");
    await 客户(离职.id, "内贸", "广东省");
    await 客户(离职.id, "内贸", "浙江省");
    const 外 = await 客户(离职.id, "外贸", "浙江省");
    const me = { id: 系统.id, role: "ADMIN" };
    expect(await 交接挡(me, 离职.id, 内乙.id, { 全部: true, 筛: { 省: ["广东省"] } })).toBeNull();
    expect(await 交接挡(me, 离职.id, 内乙.id, { 全部: true, 筛: { 省: ["浙江省"] } })).toBe("还有 1 处要选业务线，没有发起");
    const 确认 = [{ 种: "客户" as const, id: 外, 原负责人: 离职.id, 原线: "外贸", 新线: "内贸" as const }];
    expect(await 交接挡(me, 离职.id, 内乙.id, { 全部: true, 筛: { 省: ["浙江省"] } }, new Date(), { 确认 })).toBeNull();
    // 没筛 = 名下全部，两条线都有，不带确认同样挡
    expect(await 交接挡(me, 离职.id, 内乙.id, { 全部: true })).toBe("还有 1 处要选业务线，没有发起");
  });
  it("平均移交：分到别线接手人的要选业务线，没选不发（T-1752）", async () => {
    await prisma.entMember.update({ where: { userId: 离职.id }, data: { managerId: 系统.id } });
    const me = { id: 系统.id, role: "ADMIN" };
    await 客户(离职.id, "内贸");
    await 客户(离职.id, "外贸");
    const r = await 发起平均交给(me, 离职.id, [内甲.id, 内乙.id], [], null);
    expect(r.ok).toBe(false);
    expect((r as { error: string }).error).toBe("还有 1 处要选业务线，没有发起");
    expect(await prisma.entHandover.count()).toBe(0);
  });
  it("平均移交：这批只一条线（另一条线的已单独指定排除）= 能发给内贸的人", async () => {
    await prisma.entMember.update({ where: { userId: 离职.id }, data: { managerId: 系统.id } });
    const me = { id: 系统.id, role: "ADMIN" };
    await 客户(离职.id, "内贸");
    const w = await 客户(离职.id, "外贸");
    const r = await 发起平均交给(me, 离职.id, [内甲.id, 内乙.id], [w], null);
    expect(r.ok).toBe(true);
  });
});

describe("4 重复咨询不按创建人的线拦", () => {
  it("建线索项目的函数里不再调新建别线问题（重复咨询不算新建）", async () => {
    const 文 = (await import("node:fs")).readFileSync("src/lib/enterprise/dedupe-claim.ts", "utf8");
    expect(文).not.toMatch(/新建别线问题/);
  });
});

describe("二 超时转带走客户也判客户的线", () => {
  it("客户是内贸、接手人是外贸：项目照转，客户不跟着走；同线接手人 = 客户跟着走", async () => {
    const c = await 客户(内甲.id, "内贸");
    const p = await 项目(c, 内甲.id, "内贸");
    expect((await 客户随线索(p, c, 内甲.id, 外丙.id)).去向).toBe("不动");
    expect((await prisma.customer.findUnique({ where: { id: c } }))?.salesOwnerId).toBe(内甲.id);
    const 同 = await 客户随线索(p, c, 内甲.id, 内乙.id);
    expect(同.去向).toBe("跟着走");
    expect((await prisma.customer.findUnique({ where: { id: c } }))?.salesOwnerId).toBe(内乙.id);
  });
});

describe("三 别线项目留给原负责人后，他还能跟进自己的项目", () => {
  // T-1752 起带确认转让会把别线在推项目一起带走（下面第一条）；项目留在原负责人名下的是此前转过的客户，用同一个带走函数（不带「已确认的项目」）造出来
  const 造 = async () => {
    const c = await 客户(内甲.id, "内贸");
    const 内 = await 项目(c, 内甲.id, "内贸");
    const 外 = await 项目(c, 内甲.id, "外贸");
    return { c, 内, 外 };
  };
  const 转走 = async () => {
    const x = await 造();
    await 看全部(() => prisma.$transaction(async (tx) => {
      await tx.customer.update({ where: { id: x.c }, data: { salesOwnerId: 内乙.id } });
      await 带走一位(tx, x.c, 内甲.id, 内乙.id, 系统.id, "assign");
    }));
    忘掉企业版范围();
    return x;
  };
  it("上级带确认转让：别线在推项目一起给接手人，原负责人不再看得到这位客户的项目（T-1752）", async () => {
    const { c, 内, 外 } = await 造();
    const 转 = (确认?: Parameters<typeof assignSalesOwner>[4]) => 以(系统, () => assignSalesOwner([c], 内乙.id, null, undefined, { 说明: "摘要", ...确认 }));
    expect((await 转()).ok).toBe(false);
    const 认 = (种: "客户" | "项目", id: string, 原线: string) => ({ 种, id, 原负责人: 内甲.id, 原线, 新线: "内贸" as const });
    expect((await 转({ 确认: [认("客户", c, "内贸"), 认("项目", 内, "内贸"), 认("项目", 外, "外贸")] })).ok).toBe(true);
    expect(await 以(内甲, () => prisma.project.findMany({ select: { id: true } }))).toEqual([]);
    expect((await 以(内乙, () => prisma.project.findMany({ select: { id: true } }))).map((x) => x.id).sort()).toEqual([内, 外].sort());
  });
  it("转让后原负责人仍看得到、能打开自己手上的外贸项目，看不到已带走的内贸项目；接手人看得到带走的内贸项目", async () => {
    const { 内, 外 } = await 转走();
    const 项看 = (await 以(内甲, () => prisma.project.findMany({ select: { id: true } }))).map((x) => x.id);
    expect(项看).toContain(外);
    expect(项看).not.toContain(内);
    expect((await 以(内乙, () => prisma.project.findMany({ select: { id: true } }))).map((x) => x.id)).toContain(内);
  });
  // 原负责人只负责项目、不是客户负责人：按 P-看-10 客户在他客户列表顶部的「仅项目」块，点进去是受限客户详情（不在可见客户里，不放宽）
  it("原负责人的「仅项目」名单里有这位客户；受限详情能打开，只含他手上的外贸项目；接手人打开是完整详情（不走受限）", async () => {
    const { c, 内, 外 } = await 转走();
    const 甲 = { id: 内甲.id, role: 内甲.role };
    expect([...(await 以(内甲, () => 仅项目客户们(甲))).keys()]).toContain(c);
    expect(await 以(内甲, () => 仅项目可见(甲, c))).toEqual([外]);
    const 详 = await 以(内甲, () => 读受限客户详情(mocks.user as never, c, null));
    expect(详).not.toBeNull();
    const 页签 = 详!.项目区.页签们.map((x) => x.id);
    expect(页签).toContain(外);
    expect(页签).not.toContain(内);
    const 乙 = { id: 内乙.id, role: 内乙.role };
    expect(await 以(内乙, () => 仅项目可见(乙, c))).toBeNull();
    expect(await 以(内乙, () => 读受限客户详情(mocks.user as never, c, null))).toBeNull();
    expect((await 以(内乙, () => prisma.customer.findMany({ select: { id: true } }))).map((x) => x.id)).toContain(c);
  });
});

describe("四 没设线的口径（各入口共用同一判定）", () => {
  it("接手人没设线：对象有线 = 拒并说明先设线；对象没写线（暂不分配 / 公海里说不清）= 照旧放行", async () => {
    const 无线 = await 造人("noline", "SALES", "sales", null);
    expect(await 批客户线数([])).toEqual({ 内贸: 0, 外贸: 0 });
    expect(同线话("内贸", null, "客户")).toContain("先给他设好业务线");
    expect(同线话(null, null, "客户")).toBeNull();
    const { 权限组织 } = await import("@/lib/enterprise/org");
    const org = (await 权限组织())!;
    expect(对象的线({ bizLine: "暂不分配", ownerId: 无线.id }, org)).toBeNull();
    expect(对象的线({ bizLine: null, ownerId: null, 在公海: true, 公海前负责人们: [] }, org)).toBeNull();
    const c = await 客户(内甲.id, "内贸");
    const { 客户跨线问题 } = await import("@/lib/enterprise/owner-same-line");
    expect(await 客户跨线问题(无线.id, [c])).toContain("先给他设好业务线");
  });
});
