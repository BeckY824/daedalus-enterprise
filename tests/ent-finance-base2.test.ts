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
import { 存附件, 列附件, 附件个数, 项目分类附件数 } from "@/lib/attachments";
import { 认附件父记录 } from "@/app/api/attachments/access";
import { GET, DELETE } from "@/app/api/attachments/[id]/route";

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

  it("开关关着：改价记录不给，附件照旧", async () => {
    await 开(true, false);
    expect(await 以(销售, async () => 改价记录们(项目id, 销售, await 组织now()))).toBeNull();
    expect((await 打开(销管, 图id)).status).toBe(200);
    await 以(销售, async () => {
      expect((await 列附件(prisma, { projectId: 项目id })).length).toBe(2);
      expect((await 项目分类附件数(prisma, 项目id)).其它).toBe(2);
    });
  });
});
