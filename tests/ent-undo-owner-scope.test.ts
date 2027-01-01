/**
 * 撤销改负责人只撤「我自己刚才那一下」（2026-10-28 越权排查）：
 *   撤销提示条把 原值（每位原来归谁）和 新负责人 传回服务端。原来只认「现在还归新负责人、原负责人在职、原值是我自己或我看得到」，
 *   业务员把原值填成自己、新负责人填成同事，就能把同事的客户连同名下的活一起「撤」到自己名下。
 *   现在还要对上换负责人记录：这位最近一条记录得是我把他从原值换给新负责人的（lib/enterprise/owner-log-db.ts 是我刚换的）。
 *   - 业务员拿同事客户的 id 伪造撤销：不动，负责人、待办都还在同事名下，不写撤销记录
 *   - 原来是我的、被老板转给了同事：我也撤不回来（那一下不是我做的）
 *   - 自己转出去的照常撤；老板、业务主管撤自己刚才那一下照常
 *   - 只认 30 分钟内的那一下（2026-10-28 审查）：提示条只亮几秒，拿旧的撤销参数隔几天还能把已经不归自己的客户拉回来
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "", email: "", role: "ADMIN", title: "", avatar: null as string | null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting } from "@/lib/settings";
import { assignSalesOwner, 撤销改负责人 } from "@/app/(app)/customers/actions";
import { 补内贸线 } from "./helpers/seed-line";

type 人 = { id: string; role: string };
let 老板: 人, 组长: 人, 小王: 人, 小李: 人;
let 号 = 0;

async function 建(email: string, role: string): Promise<人> {
  const u = await prisma.user.create({ data: { email, name: email, title: "", role, password: "x" } });
  return { id: u.id, role };
}
const 当 = (p: 人) => { mocks.user = { ...mocks.user, id: p.id, role: p.role, name: p.id }; };
const 客户 = (salesOwnerId: string) =>
  prisma.customer.create({ data: { name: `客户${++号}`, phone: `1380000${String(号).padStart(4, "0")}`, salesOwnerId } });
const 归谁 = async (id: string) => (await prisma.customer.findUniqueOrThrow({ where: { id } })).salesOwnerId;
const 撤销记录数 = (customerId: string) => prisma.customerOwnerLog.count({ where: { customerId, kind: "undo" } });
/** 把这位客户的换负责人记录往前挪 分钟 分钟（模拟「隔了一阵子才撤」） */
const 记录挪到 = (customerId: string, 分钟: number) =>
  prisma.customerOwnerLog.updateMany({ where: { customerId }, data: { at: new Date(Date.now() - 分钟 * 60_000) } });

beforeEach(async () => {
  await resetDb();
  号 = 0;
  老板 = await 建("boss", "ADMIN");
  组长 = await 建("lead", "MANAGER");
  小王 = await 建("wang", "SALES");
  小李 = await 建("li", "SALES");
  await prisma.entMember.createMany({
    data: [
      { userId: 老板.id, bizRole: "director" },
      { userId: 组长.id, bizRole: "sales_mgr" },
      { userId: 小王.id, bizRole: "sales", managerId: 组长.id },
      { userId: 小李.id, bizRole: "sales", managerId: 组长.id },
    ],
  });
  当(老板);
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await setSetting("enterprise.rule.org_scope", true);
  await 补内贸线();
});
afterEach(() => { vi.unstubAllEnvs(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("撤销改负责人只撤自己刚才那一下", () => {
  it("业务员拿同事客户的 id 伪造撤销：负责人和名下的活都不动，不写撤销记录", async () => {
    const c = await 客户(小李.id);
    const t = await prisma.task.create({ data: { title: "回电", customerId: c.id, ownerId: 小李.id } });
    当(小王);
    const r = await 撤销改负责人([{ id: c.id, 值: 小王.id }], 小李.id, { 计划: [], 待办: [t.id], 商机: [], 项目: [] });
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("现在撤不了") }); // 企业版撤不了就拒、说原因（4B，不半撤）
    expect(await 归谁(c.id)).toBe(小李.id);
    expect((await prisma.task.findUniqueOrThrow({ where: { id: t.id } })).ownerId).toBe(小李.id);
    expect(await 撤销记录数(c.id)).toBe(0);
  });

  it("原来是我的、被老板转给了同事：那一下不是我做的，我撤不回来", async () => {
    const c = await 客户(小王.id);
    当(老板);
    expect(await assignSalesOwner([c.id], 小李.id, null, undefined, { 说明: "测试原因" })).toMatchObject({ ok: true, updated: 1 });
    当(小王);
    expect(await 撤销改负责人([{ id: c.id, 值: 小王.id }], 小李.id)).toMatchObject({ ok: false, error: expect.stringContaining("现在撤不了") });
    expect(await 归谁(c.id)).toBe(小李.id);
  });

  it("主管自己转出去的照常撤回来，名下带过去的活一起还（负责人本人转自己的走申请移交，没有撤销条，撤回申请见 ent-transfer-request）", async () => {
    const c = await 客户(小王.id);
    const t = await prisma.task.create({ data: { title: "回电", customerId: c.id, ownerId: 小王.id } });
    当(组长);
    const r = await assignSalesOwner([c.id], 小李.id, null, undefined, { 说明: "测试原因" });
    if (!r.ok) throw new Error(r.error);
    expect(await 归谁(c.id)).toBe(小李.id);
    expect(await 撤销改负责人(r.原值!, 小李.id, r.带过来)).toMatchObject({ ok: true, updated: 1 });
    expect(await 归谁(c.id)).toBe(小王.id);
    expect((await prisma.task.findUniqueOrThrow({ where: { id: t.id } })).ownerId).toBe(小王.id);
    // P-撤销-01：被撤的那条换负责人记录删掉，不另记一条；操作日志还在
    expect(await 撤销记录数(c.id)).toBe(0);
    expect(await prisma.customerOwnerLog.count({ where: { customerId: c.id } })).toBe(0);
    expect(await prisma.auditLog.count({ where: { action: "assign", summary: { contains: "撤销了刚才的批量分配" } } })).toBe(1);
  });

  it("老板、业务主管撤自己刚才那一下照常", async () => {
    const a = await 客户(小李.id);
    const b = await 客户(小王.id);
    当(老板);
    const r1 = await assignSalesOwner([a.id], 小王.id, null, undefined, { 说明: "测试原因" });
    if (!r1.ok) throw new Error(r1.error);
    expect(await 撤销改负责人(r1.原值!, 小王.id, r1.带过来)).toMatchObject({ ok: true, updated: 1 });
    expect(await 归谁(a.id)).toBe(小李.id);

    当(组长);
    const r2 = await assignSalesOwner([b.id], 小李.id, null, undefined, { 说明: "测试原因" });
    if (!r2.ok) throw new Error(r2.error);
    expect(await 归谁(b.id)).toBe(小李.id);
    expect(await 撤销改负责人(r2.原值!, 小李.id, r2.带过来)).toMatchObject({ ok: true, updated: 1 });
    expect(await 归谁(b.id)).toBe(小王.id);
  });

  it("撤过一次就不能再撤：最近一条记录变成撤销了", async () => {
    const c = await 客户(小王.id);
    当(组长);
    const r = await assignSalesOwner([c.id], 小李.id, null, undefined, { 说明: "测试原因" });
    if (!r.ok) throw new Error(r.error);
    expect(await 撤销改负责人(r.原值!, 小李.id, r.带过来)).toMatchObject({ updated: 1 });
    // 小李又被老板转回去不算：那一下是老板做的
    当(老板);
    await assignSalesOwner([c.id], 小李.id, null, undefined, { 说明: "测试原因" });
    当(组长);
    expect(await 撤销改负责人(r.原值!, 小李.id, r.带过来)).toMatchObject({ ok: false, error: expect.stringContaining("现在撤不了") });
    expect(await 归谁(c.id)).toBe(小李.id);
  });

  it("只认 30 分钟内的那一下：31 分钟前自己转出去的撤不回来，负责人和名下的活都不动", async () => {
    const c = await 客户(小王.id);
    const t = await prisma.task.create({ data: { title: "回电", customerId: c.id, ownerId: 小王.id } });
    当(组长);
    const r = await assignSalesOwner([c.id], 小李.id, null, undefined, { 说明: "测试原因" });
    if (!r.ok) throw new Error(r.error);
    await 记录挪到(c.id, 31);
    expect(await 撤销改负责人(r.原值!, 小李.id, r.带过来)).toMatchObject({ ok: false, error: expect.stringContaining("现在撤不了") });
    expect(await 归谁(c.id)).toBe(小李.id);
    expect((await prisma.task.findUniqueOrThrow({ where: { id: t.id } })).ownerId).toBe(小李.id);
    expect(await 撤销记录数(c.id)).toBe(0);
  });

  it("29 分钟前自己转出去的照常撤（网络慢、标签页挂着）", async () => {
    const c = await 客户(小王.id);
    当(组长);
    const r = await assignSalesOwner([c.id], 小李.id, null, undefined, { 说明: "测试原因" });
    if (!r.ok) throw new Error(r.error);
    await 记录挪到(c.id, 29);
    expect(await 撤销改负责人(r.原值!, 小李.id, r.带过来)).toMatchObject({ ok: true, updated: 1 });
    expect(await 归谁(c.id)).toBe(小王.id);
  });
});

describe("企业版转让客户：负责人只转自己的，别人的 / 公海里的找管理（11-02）", () => {
  const 拦话 = "只能转出自己的或直属下属的客户；别的找系统管理员转";
  it("销售转自己的发得出（申请移交）；转同事的、公海里的拦住，负责人不动", async () => {
    const 自己的 = await 客户(小王.id);
    const 同事的 = await 客户(小李.id);
    const 公海的 = await 客户(小王.id);
    await prisma.customerPool.create({ data: { customerId: 公海的.id } });
    当(小王);
    // 自己的：发出申请移交（X4），小李确认前不动
    expect(await assignSalesOwner([自己的.id], 小李.id, null, undefined, { 说明: "测试原因" })).toMatchObject({ ok: true, updated: 0, 申请移交: true });
    expect(await assignSalesOwner([同事的.id], 小王.id, null, undefined, { 说明: "测试原因" })).toEqual({ ok: false, error: 拦话 });
    expect(await assignSalesOwner([公海的.id], 小李.id, null, undefined, { 说明: "测试原因" })).toEqual({ ok: false, error: 拦话 });
    // 一批里夹着别人的也整批拦
    const 又一个 = await 客户(小王.id);
    expect(await assignSalesOwner([又一个.id, 同事的.id], 小王.id, null, undefined, { 说明: "测试原因" })).toEqual({ ok: false, error: 拦话 });
    expect(await 归谁(同事的.id)).toBe(小李.id);
    expect(await 归谁(公海的.id)).toBe(小王.id);
    expect(await 归谁(又一个.id)).toBe(小王.id);
  });

  it("没设业务角色的转不了自己的；销售管理只转直属一级下属的（V3.5.1），系统管理员转谁的都行", async () => {
    const 光杆 = await 建("bare", "SALES");
    const c = await 客户(光杆.id);
    当(光杆);
    expect(await assignSalesOwner([c.id], 小李.id, null, undefined, { 说明: "测试原因" })).toEqual({ ok: false, error: 拦话 });
    当(组长);
    expect(await assignSalesOwner([c.id], 小李.id, null, undefined, { 说明: "测试原因" })).toEqual({ ok: false, error: 拦话 });
    const 下属的 = await 客户(小王.id);
    expect(await assignSalesOwner([下属的.id], 小李.id, null, undefined, { 说明: "测试原因" })).toMatchObject({ ok: true, updated: 1 });
    当(老板);
    expect(await assignSalesOwner([c.id], 小王.id, null, undefined, { 说明: "测试原因" })).toMatchObject({ ok: true, updated: 1 });
  });
});
