/**
 * 占位账号名下的老订单认领（E-560 第 4 项，12-01）：
 *   - 名单：负责人是「（无负责人）」占位账号（按邮箱认）、订单阶段、没删、不在公海的项目；只给销售管理、条线总管理看，且只列本人业务线的
 *   - 认领：销售管理（或条线总管理）在自己团队里挑一位销售（或自己）当新负责人，项目和客户转过去，待办、计划跟着搬，记操作日志和换负责人记录
 *   - 只给新负责人发一条「还没填底价」的提醒，别人不发
 *   - 系统管理员、普通销售、别条线的销售管理认不了，一行不改
 *   - 没人认的原样挂着（不做作废）
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null as string | null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 无负责人占位Id } from "@/lib/no-owner-db";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 待认领老订单, 待认领入口 } from "@/lib/enterprise/orphan-order-claim";
import { 认领老订单 } from "@/app/(app)/projects/orphan-claim/actions";

let 占位: string, 系统: string, 内贸管理: string, 外贸管理: string, 内贸销售: string, 外贸销售: string, 条线总: string, 别的销售: string;
let 号 = 0;
const 当 = (id: string, role = "SALES") => { mocks.user = { ...mocks.user, id, role, name: id }; };
const 建人 = async (email: string, bizRole: string, managerId: string | null = null, line: string | null = null, role = "SALES") => {
  const id = (await prisma.user.create({ data: { email, name: email, title: "", role, password: "x" } })).id;
  await prisma.entMember.create({ data: { userId: id, bizRole, managerId, line } });
  return id;
};
/** 占位账号名下的一个订单阶段老项目（客户也挂占位），带一条待办、一条计划 */
async function 摆老订单(o: { phase?: string; bizLine?: string | null; pooled?: boolean; owner?: string } = {}) {
  const c = await prisma.customer.create({ data: { name: `客户${++号}`, phone: `1390000${String(号).padStart(4, "0")}`, salesOwnerId: o.owner ?? 占位, followStatus: "待跟进" } });
  const p = await prisma.project.create({ data: { name: `项目${号}`, customerId: c.id, ownerId: o.owner ?? 占位, creatorId: 系统, phase: o.phase ?? "订单", node: "合同签订", bizLine: o.bizLine === undefined ? "内贸" : o.bizLine, ...(o.pooled ? { pooledAt: new Date() } : {}) } });
  await prisma.projectNodeLog.create({ data: { projectId: p.id, userId: 系统, fromPhase: "商机", fromNode: "报价", toPhase: "订单", toNode: "合同签订", kind: "node" } });
  const t = await prisma.task.create({ data: { title: "回电", customerId: c.id, ownerId: o.owner ?? 占位 } });
  const plan = await prisma.followPlan.create({ data: { customerId: c.id, ownerId: o.owner ?? 占位, plannedAt: new Date(Date.now() + 86400_000), method: "电话", subject: "回访" } });
  return { c, p, t, plan };
}
const 项目主 = async (id: string) => (await prisma.project.findUniqueOrThrow({ where: { id } })).ownerId;
const 客户主 = async (id: string) => (await prisma.customer.findUniqueOrThrow({ where: { id } })).salesOwnerId;

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  号 = 0;
  占位 = await 无负责人占位Id(prisma);
  系统 = await 建人("sys", "director", null, null, "ADMIN");
  内贸管理 = await 建人("mgr-in", "sales_mgr", null, "内贸");
  外贸管理 = await 建人("mgr-out", "sales_mgr", null, "外贸");
  内贸销售 = await 建人("sales-in", "sales", 内贸管理, "内贸");
  外贸销售 = await 建人("sales-out", "sales", 外贸管理, "外贸");
  别的销售 = await 建人("sales-other", "sales", null, "内贸");
  条线总 = await 建人("dir-in", "director", null, "内贸");
});
afterEach(() => { vi.unstubAllEnvs(); });

describe("名单：谁能看、列哪些", () => {
  it("销售管理只看到本业务线的占位名下订单；别的负责人、非订单阶段、公海里的不列", async () => {
    const a = await 摆老订单();
    await 摆老订单({ bizLine: "外贸" });
    await 摆老订单({ phase: "商机" });
    await 摆老订单({ pooled: true });
    await 摆老订单({ owner: 内贸销售 });
    当(内贸管理);
    const r = await 待认领老订单(mocks.user);
    expect(r.行.map((x) => x.id)).toEqual([a.p.id]);
    expect(await 待认领入口(mocks.user)).toBe(1);
    当(外贸管理);
    expect((await 待认领老订单(mocks.user)).行).toHaveLength(1);
  });

  it("系统管理员、普通销售看不到名单也没有入口", async () => {
    await 摆老订单();
    for (const [id, role] of [[系统, "ADMIN"], [内贸销售, "SALES"], [别的销售, "SALES"]] as const) {
      当(id, role);
      expect((await 待认领老订单(mocks.user)).行).toEqual([]);
      expect(await 待认领入口(mocks.user)).toBeNull();
    }
  });

  it("候选只有自己和自己团队里能当负责人的销售", async () => {
    await 摆老订单();
    当(内贸管理);
    const r = await 待认领老订单(mocks.user);
    expect(r.候选.map((u) => u.id).sort()).toEqual([内贸管理, 内贸销售].sort());
  });

  it("条线总管理看本线", async () => {
    const a = await 摆老订单();
    await 摆老订单({ bizLine: "外贸" });
    当(条线总, "ADMIN");
    expect((await 待认领老订单(mocks.user)).行.map((x) => x.id)).toEqual([a.p.id]);
  });
});

describe("认领", () => {
  it("销售管理认给自己团队的销售：项目、客户转过去，待办、计划跟着搬，记换负责人和操作日志", async () => {
    const d = await 摆老订单();
    当(内贸管理);
    const r = await 认领老订单(d.p.id, 内贸销售);
    expect(r).toMatchObject({ ok: true });
    expect(await 项目主(d.p.id)).toBe(内贸销售);
    expect(await 客户主(d.c.id)).toBe(内贸销售);
    expect((await prisma.task.findUniqueOrThrow({ where: { id: d.t.id } })).ownerId).toBe(内贸销售);
    expect((await prisma.followPlan.findUniqueOrThrow({ where: { id: d.plan.id } })).ownerId).toBe(内贸销售);
    const 痕 = await prisma.projectNodeLog.findMany({ where: { projectId: d.p.id, kind: "transfer" } });
    expect(痕).toHaveLength(1);
    expect(痕[0]).toMatchObject({ fromOwnerId: 占位, toOwnerId: 内贸销售, userId: 内贸管理 });
    expect(await prisma.customerOwnerLog.findMany({ where: { customerId: d.c.id } })).toEqual([
      expect.objectContaining({ fromOwnerId: 占位, toOwnerId: 内贸销售, userId: 内贸管理, kind: "assign" }),
    ]);
    expect(await prisma.auditLog.count({ where: { entity: "Project", entityId: d.p.id, summary: { contains: "认领" } } })).toBe(1);
    // 认完名单里没有了
    expect((await 待认领老订单(mocks.user)).行).toEqual([]);
  });

  it("只给新负责人发一条提醒，认领人和别人都不发", async () => {
    const d = await 摆老订单();
    当(内贸管理);
    await 认领老订单(d.p.id, 内贸销售);
    await 等通知推完();
    const 们 = await prisma.entNotice.findMany();
    expect(们).toHaveLength(1);
    expect(们[0]).toMatchObject({ userId: 内贸销售 });
    expect(们[0].title).toContain("历史订单");
    expect(们[0].title + 们[0].body).toContain("底价");
    expect(们[0].link).toBe(`/projects/${d.p.id}`);
  });

  it("认给自己：自己也收到那条提醒", async () => {
    const d = await 摆老订单();
    当(内贸管理);
    expect(await 认领老订单(d.p.id, 内贸管理)).toMatchObject({ ok: true });
    await 等通知推完();
    expect((await prisma.entNotice.findMany()).map((n) => n.userId)).toEqual([内贸管理]);
    expect(await 项目主(d.p.id)).toBe(内贸管理);
  });

  it("条线总管理能认领本线的", async () => {
    const d = await 摆老订单();
    当(条线总, "ADMIN");
    // 内贸销售不在条线总管理的实线下属里，但在本线里：本线人员能接
    expect(await 认领老订单(d.p.id, 内贸销售)).toMatchObject({ ok: true });
    expect(await 项目主(d.p.id)).toBe(内贸销售);
  });

  it("别条线的销售管理认不了，一行不改、没提醒", async () => {
    const d = await 摆老订单();
    当(外贸管理);
    const r = await 认领老订单(d.p.id, 外贸销售);
    expect(r).toMatchObject({ ok: false });
    expect(await 项目主(d.p.id)).toBe(占位);
    expect(await 客户主(d.c.id)).toBe(占位);
    expect(await prisma.entNotice.count()).toBe(0);
    expect(await prisma.customerOwnerLog.count()).toBe(0);
  });

  it("系统管理员不能直接指定负责人", async () => {
    const d = await 摆老订单();
    当(系统, "ADMIN");
    expect(await 认领老订单(d.p.id, 内贸销售)).toMatchObject({ ok: false });
    expect(await 项目主(d.p.id)).toBe(占位);
    expect(await 客户主(d.c.id)).toBe(占位);
  });

  it("普通销售认不了", async () => {
    const d = await 摆老订单();
    当(内贸销售);
    expect(await 认领老订单(d.p.id, 内贸销售)).toMatchObject({ ok: false });
    expect(await 项目主(d.p.id)).toBe(占位);
  });

  it("新负责人不在自己团队里（别人团队的销售、占位账号）不行", async () => {
    const d = await 摆老订单();
    当(内贸管理);
    expect(await 认领老订单(d.p.id, 别的销售)).toMatchObject({ ok: false });
    expect(await 认领老订单(d.p.id, 外贸销售)).toMatchObject({ ok: false });
    expect(await 认领老订单(d.p.id, 占位)).toMatchObject({ ok: false });
    expect(await 项目主(d.p.id)).toBe(占位);
  });

  it("不是占位名下的订单、已进公海的、非订单阶段的认不了", async () => {
    const 真人 = await 摆老订单({ owner: 内贸销售 });
    const 公海 = await 摆老订单({ pooled: true });
    const 商机 = await 摆老订单({ phase: "商机" });
    当(内贸管理);
    for (const d of [真人, 公海, 商机]) expect(await 认领老订单(d.p.id, 内贸销售)).toMatchObject({ ok: false });
    expect(await 项目主(真人.p.id)).toBe(内贸销售);
    expect(await 项目主(公海.p.id)).toBe(占位);
    expect(await 项目主(商机.p.id)).toBe(占位);
  });

  it("同客户名下还有别线订单、线索阶段的占位项目：认领一个，另两个不动", async () => {
    const d = await 摆老订单();
    const 别线 = await prisma.project.create({ data: { name: "别线订单", customerId: d.c.id, ownerId: 占位, creatorId: 系统, phase: "订单", node: "合同签订", bizLine: "外贸" } });
    const 线索 = await prisma.project.create({ data: { name: "线索项目", customerId: d.c.id, ownerId: 占位, creatorId: 系统, phase: "线索", node: "新线索", bizLine: "内贸" } });
    当(内贸管理);
    expect(await 认领老订单(d.p.id, 内贸销售)).toMatchObject({ ok: true });
    expect(await 项目主(d.p.id)).toBe(内贸销售);
    expect(await 项目主(别线.id)).toBe(占位);
    expect(await 项目主(线索.id)).toBe(占位);
    expect(await prisma.projectNodeLog.count({ where: { projectId: { in: [别线.id, 线索.id] }, kind: "transfer" } })).toBe(0);
  });

  it("没人认的原样挂着：不认领就什么都不变", async () => {
    const d = await 摆老订单();
    当(内贸管理);
    await 待认领老订单(mocks.user);
    expect(await 项目主(d.p.id)).toBe(占位);
    expect(await prisma.auditLog.count()).toBe(0);
  });
});
