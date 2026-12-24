/**
 * 财务底座第二份（T-1056）：改价记录和同意截图谁能看、新老单取时刻、进批次的单不能彻底删、批次附件不当孤儿、红字发票。
 * 测试数据都是编的；时间用注入的固定毫秒数。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键, 读组织 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 改价记录们 } from "@/lib/project/finance-board/price-read";
import { 存附件, 列附件, 附件个数, 项目分类附件数, 清孤儿 } from "@/lib/attachments";
import { 认附件父记录 } from "@/app/api/attachments/access";
import { GET, DELETE } from "@/app/api/attachments/[id]/route";
import { 记启用时间 } from "@/lib/project/finance-board/settings";
import { 取新老单时刻 } from "@/lib/project/finance-board/order-age-db";
import { 是老单 } from "@/lib/project/finance-board/order-age";
import { 彻底删除, 清过期 } from "@/lib/enterprise/soft-delete";
import { 不能彻底删话, 进了批次话 } from "@/lib/enterprise/confirmed-payment-guard";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 销售: 人, 财务: 人, 只读: 人, 生产: 人, 项目id = "", 客户id = "";
const T0 = 1_900_000_000_000;
const 造人 = async (key: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name: u.name, email: u.email, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 开 = async (财务管理: boolean, 板块: boolean | undefined) => { await 写能力开关("finance-mgmt", 财务管理); await 写能力开关("finance-board", 板块); invalidateSettingsCache(); 清能力缓存(); await 载入能力开关(); }; // 载一遍：同服务启动（instrumentation）
beforeEach(async () => {
  await resetDb(); invalidateSettingsCache(); 清能力缓存(); vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "ADMIN", "director"); 销售 = await 造人("s1", "SALES", "sales");
  财务 = await 造人("fin", "SALES", "admin"); 只读 = await 造人("ro", "SALES", "admin"); 生产 = await 造人("mfg", "SALES", "admin");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(可标已开票键, [财务.id]);
  客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13900000001", salesOwnerId: 销售.id } })).id;
  项目id = (await prisma.project.create({ data: { name: "编造订单一", customerId: 客户id, ownerId: 销售.id, creatorId: 销售.id, phase: "线索", node: "潜客培育" } })).id;
  忘掉企业版范围();
});
afterEach(() => { 开票列表财务.delete(财务.id); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });
afterAll(async () => { await prisma.$disconnect(); });


const 组织now = async () => { 忘掉企业版范围(); return (await 读组织())!; };
const 请求 = (id: string) => ({ params: Promise.resolve({ id }) });
const 打开 = (u: 人, id: string) => 以(u, () => GET(new Request("http://x/a"), 请求(id)));

describe("改价记录和同意截图谁能看", () => {
  let 销管: 人, 条线: 人, 管员: 人, 图id = "", 普通id = "";
  beforeEach(async () => {
    await 开(true, true);
    销管 = await 造人("smgr", "SALES", "sales_mgr"); 条线 = await 造人("line", "SALES", "director"); 管员 = 管;
    await prisma.entMember.update({ where: { userId: 条线.id }, data: { line: "内贸" } });
    await prisma.entMember.update({ where: { userId: 销售.id }, data: { managerId: 销管.id, line: "内贸" } });
    const log = await prisma.entPriceLog.create({ data: { projectId: 项目id, kind: "低价", price: 888, currency: "CNY", quotedBy: "编造报价人", dealAmount: 700, reason: "编造原因", byUserId: 销售.id } });
    const 造图 = async (name: string) => (await 存附件(prisma, { 挂在: { projectId: 项目id }, name, mime: "image/png", 字节: new Uint8Array([1, 2, 3]), userId: 销售.id })).id;
    图id = await 造图("编造同意.png"); 普通id = await 造图("编造方案.png");
    await prisma.attachment.update({ where: { id: 图id }, data: { priceLogId: log.id } });
    忘掉企业版范围();
  });

  it("负责人、财务、系统管理员给全部", async () => {
    for (const u of [销售, 财务, 管员]) {
      const r = await 以(u, async () => 改价记录们(项目id, u, await 组织now()));
      expect(r, u.name).toMatchObject({ 全: true, 已附同意: true, 记录们: [{ price: 888, reason: "编造原因", quotedBy: "编造报价人", 截图: [图id] }] });
      expect((await 打开(u, 图id)).status, u.name).toBe(200);
    }
  });

  it("销售管理、条线总管理只知道已附同意，不查价格和原因；直接按编号开、删都拒", async () => {
    const 查 = vi.spyOn(prisma.entPriceLog, "findMany");
    for (const u of [销管, 条线]) {
      expect(await 以(u, async () => 改价记录们(项目id, u, await 组织now())), u.name).toEqual({ 全: false, 已附同意: true });
      expect((await 打开(u, 图id)).status, u.name).toBe(404);
      expect((await 以(u, () => DELETE(new Request("http://x/a", { method: "DELETE" }), 请求(图id)))).status, u.name).toBe(404);
      const a = (await prisma.attachment.findUnique({ where: { id: 图id } }))!;
      expect(await 以(u, () => 认附件父记录(a, false))).toMatchObject({ 状态: 404 });
    }
    expect(查).not.toHaveBeenCalled();
    查.mockRestore();
    expect((await 打开(销管, 普通id)).status).toBe(200);
  });

  it("项目附件列表、个数、分类数都不带同意截图", async () => {
    await 以(销售, async () => {
      expect((await 列附件(prisma, { projectId: 项目id })).map((a) => a.id)).toEqual([普通id]);
      expect((await 附件个数(prisma, { projectIds: [项目id] })).项目.get(项目id)).toBe(1);
      expect((await 项目分类附件数(prisma, 项目id)).其它).toBe(1);
    });
  });

  it("开过又关掉：同意截图照样看不到，别的附件照旧", async () => {
    for (const 财务管理 of [true, false]) {
      await 开(财务管理, false);
      expect(await 以(销售, async () => 改价记录们(项目id, 销售, await 组织now()))).toBeNull();
      for (const u of [销管, 条线, 销售, 管]) {
        expect((await 打开(u, 图id)).status, u.name).toBe(404);
        expect((await 打开(u, 普通id)).status, u.name).toBe(200);
      }
      expect((await 以(销管, () => DELETE(new Request("http://x/a", { method: "DELETE" }), 请求(图id)))).status).toBe(404);
      await 以(销售, async () => {
        expect((await 列附件(prisma, { projectId: 项目id })).map((a) => a.id)).toEqual([普通id]);
        expect((await 项目分类附件数(prisma, 项目id)).其它).toBe(1);
      });
    }
    expect(await prisma.attachment.count({ where: { id: 图id } })).toBe(1);
  });
});

describe("批次附件不当孤儿", () => {
  it("批次还在（含作废）就留，批次没了满一天才清", async () => {
    const s = await prisma.entPlatformSettle.create({ data: { platform: "编造平台", batchNo: "B2", currency: "CNY", createdById: 财务.id } });
    const { id } = await 存附件(prisma, { 挂在: { projectId: 项目id }, name: "编造结算单.png", mime: "image/png", 字节: new Uint8Array([1, 2, 3]), userId: 财务.id });
    await prisma.attachment.update({ where: { id }, data: { projectId: null, settleId: s.id } });
    const 天 = 86_400_000;
    const 清 = (at: number) => 清孤儿(prisma, undefined, at, true);
    expect((await 清(T0)).删行).toBe(0);
    await prisma.entPlatformSettle.update({ where: { id: s.id }, data: { status: "已作废", voidedAt: new Date(T0) } });
    expect((await 清(T0 + 2 * 天)).删行).toBe(0);
    await prisma.entPlatformSettle.delete({ where: { id: s.id } });
    expect((await 清(T0 + 3 * 天)).删行).toBe(0);
    expect((await 清(T0 + 5 * 天)).删行).toBe(1);
    expect(await prisma.attachment.count({ where: { id } })).toBe(0);
  });
});

describe("新老单取时刻", () => {
  const 建 = (name: string, data: object = {}) => prisma.project.create({ data: { name, customerId: 客户id, ownerId: 销售.id, creatorId: 销售.id, phase: "线索", node: "潜客培育", ...data } });
  const 记 = (projectId: string, at: number, fromPhase: string) => prisma.projectNodeLog.create({ data: { projectId, userId: 销售.id, at: new Date(at), fromPhase, toPhase: "订单", toNode: "生产备货" } });
  it("合同取最早（含作废）、进订单取最早；没记到时刻的在订单阶段 / 已签约当老单", async () => {
    await 开(true, true);
    await 记启用时间(new Date(T0));
    const 合同 = await 建("编造合同单"), 订单 = await 建("编造订单新", { phase: "订单" }), 老订单 = await 建("编造老订单", { phase: "订单" }), 老签 = await 建("编造老签约", { contractStatus: "已生效" }), 里挪 = await 建("编造里挪", { phase: "订单" });
    for (const [at, status] of [[T0 + 9, "生效"], [T0 - 9, "作废"]] as const) await prisma.entProjectContract.create({ data: { projectId: 合同.id, amount: 1, currency: "CNY", status, createdAt: new Date(at) } });
    await 记(订单.id, T0 + 5, "商机"); await 记(里挪.id, T0 + 5, "订单");
    const m = await 取新老单时刻([合同.id, 订单.id, 老订单.id, 老签.id, 里挪.id, 项目id]);
    expect(m.get(合同.id)!.首次签约!.getTime()).toBe(T0 - 9);
    expect(m.get(订单.id)!.首次进订单!.getTime()).toBe(T0 + 5);
    expect([合同.id, 订单.id, 老订单.id, 老签.id, 里挪.id, 项目id].map((id) => 是老单(m.get(id)!))).toEqual([true, false, true, true, true, false]);
  });
  it("开关关着：不取时刻，全当老单", async () => {
    await 开(true, false);
    const m = await 取新老单时刻([项目id]);
    expect(m.get(项目id)).toEqual({ 启用时间: null, 首次签约: null, 首次进订单: null });
    expect(是老单(m.get(项目id)!)).toBe(true);
  });
});

describe("进了批次的平台单不能彻底删", () => {
  const 进批次 = async (作废 = false) => {
    const s = await prisma.entPlatformSettle.create({ data: { platform: "编造平台", batchNo: "B1", currency: "CNY", createdById: 财务.id, } });
    await prisma.entPlatformSettleItem.create({ data: { settleId: s.id, projectId: 项目id, orderAmount: 10 } });
    if (作废) await prisma.entPlatformSettle.update({ where: { id: s.id }, data: { status: "已作废", voidedAt: new Date(T0) } });
  };
  const 进回收站 = async (at: number) => { await prisma.project.update({ where: { id: 项目id }, data: { deletedAt: new Date(at) } }); };

  it("手动删项目、删客户、到期清理都留住；回收站照进", async () => {
    await 进批次();
    await 进回收站(T0);
    expect(await 以(管, () => 彻底删除(管, "Project", 项目id))).toEqual({ ok: false, error: 进了批次话 });
    await prisma.customer.update({ where: { id: 客户id }, data: { deletedAt: new Date(T0) } });
    expect(await 以(管, () => 彻底删除(管, "Customer", 客户id))).toEqual({ ok: false, error: 进了批次话 });
    expect(await 不能彻底删话(prisma as never, "客户", [客户id])).toBe(进了批次话);
    await 清过期(new Date(T0 + 40 * 86_400_000));
    expect(await prisma.$queryRawUnsafe(`SELECT "id" FROM "Project" WHERE "id" = '${项目id}'`)).toHaveLength(1);
  });

  it("批次作废了、或从没进过批次（开关关着的实例）照旧能删", async () => {
    await 进批次(true);
    await 进回收站(T0);
    expect(await 以(管, () => 彻底删除(管, "Project", 项目id))).toMatchObject({ ok: true });
  });
});
