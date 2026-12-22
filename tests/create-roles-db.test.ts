/**
 * 1212A-71b 真调库：「新建客户限角色」开关各入口真的拦、库里不多行；领取、给自己名下客户建项目不受影响；
 * 拨开关 / 补勾角色后下一次调用就生效；关着时照旧能建。数据全是编的，不依赖真实今天。
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { saveCustomer } from "@/app/(app)/customers/actions";
import { 领取 } from "@/app/(app)/customers/pool-actions";
import { 建档向导, 建档只建客户 } from "@/app/(app)/projects/actions";
import { 给客户建项目 } from "@/app/(app)/customers/[id]/project-actions";
import { 设新建限角色 } from "@/app/(app)/settings/create-roles-actions";
import { 权限组织 } from "@/lib/enterprise/org";
import { 被新建限角色拦, 角色不能新建话, 能新建, 能新建和领取 } from "@/lib/enterprise/permissions";

afterAll(() => prisma.$disconnect());
afterEach(() => { vi.unstubAllEnvs(); invalidateSettingsCache(); });

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 系统管理员: 人, 销管: 人, 市管: 人, 兼销售: 人, 销售: 人, 只读: 人, 没角色: 人;
let 号序 = 0;

const 造人 = async (key: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: key, title: "", role, password: "x" } });
  if (bizRole) await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name: key, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; 忘掉企业版范围(); invalidateSettingsCache(); return 以谁的身份(u.id, fn); };
const 新号 = () => `139000${String(++号序).padStart(5, "0")}`;
const 客户入参 = (u: 人, 名: string, 补: Record<string, unknown> = {}) => ({
  name: 名, phone: 新号(), school: null, grade: null, major: null, followStatus: "待跟进", decisionStatus: "了解中", expectedSignAt: null, remark: null,
  salesOwnerId: u.id, channelId: null, referrerCustomerId: null, touchpoint: "公司资源", 企业资料: { bizLine: "内贸" }, ...补,
});
const 跟进 = { type: "PHONE", content: "电话聊了需求", occurredAt: new Date().toISOString(), 节点: "潜客培育", 明确回复: false };
const 向导入参 = (u: 人, 名: string) => ({
  客户: 客户入参(u, 名), 联系人: { name: "王经理", position: "采购", phone: 新号() },
  项目: { name: "一期", amount: 0, currency: "CNY", ownerId: u.id, 业务线: "内贸" }, 跟进,
}) as never;
const 只建入参 = (u: 人, 名: string) => ({ 客户: 客户入参(u, 名), 联系人: { name: "李经理", position: "采购", phone: "" }, 跟进 }) as never;
const 行数 = async () => ({ 客户: await prisma.customer.count(), 项目: await prisma.project.count(), 联系人: await prisma.contact.count() });
const 开 = async (on: boolean) => { const r = await 以(系统管理员, () => 设新建限角色(on)); expect(r).toEqual({ ok: true }); };
const 入口们 = (u: 人, 名: string) => ({
  saveCustomer: () => 以(u, () => saveCustomer(客户入参(u, 名) as never)),
  建档向导: () => 以(u, () => 建档向导(向导入参(u, 名))),
  只建客户: () => 以(u, () => 建档只建客户(只建入参(u, 名))),
});
const 被拒 = (r: unknown) => (r as { ok?: boolean; error?: string }).ok === false && (r as { error?: string }).error === 角色不能新建话;

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  系统管理员 = await 造人("sysadm", "ADMIN", "director");
  销管 = await 造人("mgr", "MANAGER", "sales_mgr");
  市管 = await 造人("mkt", "SALES", "marketing_mgr");
  兼销售 = await 造人("mgrsales", "MANAGER", "sales_mgr,sales");
  销售 = await 造人("sales", "SALES", "sales");
  只读 = await 造人("readonly", "ADMIN", "admin");
  没角色 = await 造人("norole", "SALES", "");
});

describe("开着：不含 销售 / 渠道运营 / 项目运营 的人，三个服务端新建入口都拒、库里不多行", () => {
  it("只勾销售管理、只勾市场管理、系统管理员：saveCustomer / 建档向导 / 只建客户 都拒（原句），不多客户、项目、联系人", async () => {
    await 开(true);
    for (const u of [销管, 市管, 系统管理员]) {
      const 前 = await 行数();
      for (const [口, 调] of Object.entries(入口们(u, `被拒客户-${u.name}`))) expect(被拒(await 调()), `${u.name} ${口}`).toBe(true);
      expect(await 行数(), u.name).toEqual(前);
    }
  });
  it("兼了销售的销售管理 / 销售能建，三个入口都在库里多一位客户", async () => {
    await 开(true);
    for (const u of [兼销售, 销售]) {
      const 前 = await prisma.customer.count();
      const 们 = 入口们(u, `能建客户-${u.name}`);
      const a = await 们.saveCustomer();
      expect((a as { ok?: boolean }).ok, JSON.stringify(a)).toBe(true);
      const b = await 以(u, () => 建档向导(向导入参(u, `向导客户-${u.name}`)));
      expect((b as { ok?: boolean }).ok, JSON.stringify(b)).toBe(true);
      const c = await 以(u, () => 建档只建客户(只建入参(u, `只建客户-${u.name}`)));
      expect((c as { ok?: boolean }).ok, JSON.stringify(c)).toBe(true);
      expect(await prisma.customer.count()).toBe(前 + 3);
    }
  });
  it("领取不受影响：只勾销售管理的人照常领公海客户", async () => {
    await 开(true);
    const c = await prisma.customer.create({ data: { name: "公海客户", phone: "", salesOwnerId: 销售.id } });
    await prisma.customerPool.create({ data: { customerId: c.id, reason: "手动" } });
    const r = await 以(销管, () => 领取([c.id], false));
    expect(r).toMatchObject({ ok: true, updated: 1 });
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: c.id } })).salesOwnerId).toBe(销管.id);
    expect(await prisma.customerPool.count({ where: { customerId: c.id } })).toBe(0);
  });
  it("给自己名下已有客户建项目照常成功（只勾销售管理）", async () => {
    await 开(true);
    const c = await prisma.customer.create({ data: { name: "自己的客户", phone: "13700000001", salesOwnerId: 销管.id, bizLine: "内贸" } });
    const r = await 以(销管, () => 给客户建项目({
      customerId: c.id, 项目: { name: "新一单", amount: 0, currency: "CNY", ownerId: 销管.id, 业务线: "内贸" }, 跟进,
    } as never));
    expect(r, JSON.stringify(r)).toMatchObject({ ok: true });
    expect(await prisma.project.count({ where: { customerId: c.id } })).toBe(1);
  });
});

describe("拨开关、补勾角色后下一次调用就生效", () => {
  it("关着能建 → 打开就拒 → 关掉又能建（同一个人连着调）", async () => {
    const a = await 入口们(销管, "开关前").saveCustomer();
    expect((a as { ok?: boolean }).ok, JSON.stringify(a)).toBe(true);
    await 开(true);
    const 前 = await prisma.customer.count();
    expect(被拒(await 入口们(销管, "开着时").saveCustomer())).toBe(true);
    expect(await prisma.customer.count()).toBe(前);
    await 开(false);
    expect(((await 入口们(销管, "示例关掉后").saveCustomer()) as { ok?: boolean }).ok).toBe(true);
  });
  it("开着、被拒的销售管理，系统管理员给他补勾「销售」后下一次就能建", async () => {
    await 开(true);
    expect(被拒(await 入口们(销管, "补勾前").saveCustomer())).toBe(true);
    await prisma.entMember.update({ where: { userId: 销管.id }, data: { bizRole: "sales_mgr,sales" } });
    const r = await 入口们(销管, "补勾后").saveCustomer();
    expect((r as { ok?: boolean }).ok, JSON.stringify(r)).toBe(true);
  });
});

describe("关着：照旧", () => {
  it("销售管理、市场管理、兼销售、销售三个入口都能建（和没有这个开关之前一样）", async () => {
    for (const u of [销管, 市管, 兼销售, 销售]) {
      const a = await 入口们(u, `关着-${u.name}-a`).saveCustomer();
      expect((a as { ok?: boolean }).ok, `${u.name} ${JSON.stringify(a)}`).toBe(true);
      const c = await 以(u, () => 建档只建客户(只建入参(u, `关着-${u.name}-c`)));
      expect((c as { ok?: boolean }).ok, `${u.name} ${JSON.stringify(c)}`).toBe(true);
    }
  });
  // P-转-66
  it("关着时只读、没设角色、销售管理的 被新建限角色拦 全是 否，能新建 = 能新建和领取（界面按钮和原来逐格一样）", async () => {
    const org = await 以(系统管理员, () => 权限组织());
    for (const u of [只读, 没角色, 销管]) {
      expect(被新建限角色拦(u, org), u.name).toBe(false);
      expect(能新建(u, org), u.name).toBe(能新建和领取(u, org));
    }
  });
});
