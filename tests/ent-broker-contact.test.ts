/**
 * T-0499：居间费承接联系人。数据都是编的；时钟固定注入。
 * 覆盖：财务管理关着不显示 / 不能存（数据保留，再开恢复）、候选范围、不在候选拒、权限（负责人 / 别的销售 / 销售管理）、清空、留痕、联系人删了置空、直接调服务端也拦。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 写能力开关 } from "@/lib/capability-store";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 读承接联系人, 存承接联系人 } from "@/lib/project/broker-contact";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
const 固定 = new Date(1_700_000_000_000);
const 造人 = async (key: string, role: string, biz: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: key, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole: biz, line: null, deptId: null } });
  return { id: u.id, name: key, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => 以谁的身份(u.id, fn);
const 开 = async (值: boolean | undefined) => { await 写能力开关("finance-mgmt", 值); invalidateSettingsCache(); };
let 管理: 人, 负责人: 人, 别人: 人, 项目: string, 主联系人: string, 关联联系人: string, 客户联系人: string, 外人联系人: string;

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管理 = await 造人("adm", "ADMIN", "director");
  负责人 = await 造人("own", "SALES", "sales");
  别人 = await 造人("oth", "SALES", "sales");
  await setSetting("business", { projectMode: true });
  const c = await prisma.customer.create({ data: { name: "编造客户一", phone: "13900000001", salesOwnerId: 负责人.id } });
  const c2 = await prisma.customer.create({ data: { name: "编造客户二", phone: "13900000002", salesOwnerId: 别人.id } });
  主联系人 = (await prisma.contact.create({ data: { name: "联系人甲", customerId: c.id } })).id;
  客户联系人 = (await prisma.contact.create({ data: { name: "联系人乙", customerId: c.id } })).id;
  外人联系人 = (await prisma.contact.create({ data: { name: "联系人丙", customerId: c2.id } })).id;
  关联联系人 = 外人联系人;
  项目 = (await prisma.project.create({ data: { name: "编造订单甲", customerId: c.id, ownerId: 负责人.id, creatorId: 负责人.id, contactId: 主联系人, amount: 10, phase: "订单", node: "合同签订", currency: "CNY", contractCurrency: "CNY", contractAmount: 1000 } })).id;
  await 开(true);
  忘掉企业版范围();
});
afterEach(async () => { await 写能力开关("finance-mgmt", undefined); vi.unstubAllEnvs(); invalidateSettingsCache(); });

const 读 = (谁: 人) => 以(谁, () => 读承接联系人(谁, 项目));
const 存 = (谁: 人, id: unknown) => 以(谁, () => 存承接联系人(谁, 项目, id, 固定));

describe("承接联系人", () => {
  it("财务管理关着：不显示、不能存；开着存过的值关着再开原样恢复", async () => {
    expect((await 存(负责人, 客户联系人)).ok).toBe(true);
    await 开(false);
    expect(await 读(负责人)).toEqual({ ok: true, 值: { 显示: false } });
    const 关 = await 存(负责人, 主联系人);
    expect(关.ok).toBe(false);
    expect((await prisma.project.findUnique({ where: { id: 项目 } }))!.brokerContactId).toBe(客户联系人);
    await 开(true);
    const r = await 读(负责人);
    expect(r.ok && r.值.显示 && r.值.当前?.id).toBe(客户联系人);
  });

  it("候选 = 主联系人 + 项目关联联系人 + 主客户的联系人；别的客户的联系人不在，选了拒；关联进项目后就能选", async () => {
    const r = await 读(负责人);
    if (!r.ok || !r.值.显示) throw new Error("应该显示");
    expect(r.值.候选.map((c) => c.id).sort()).toEqual([主联系人, 客户联系人].sort());
    const 拒 = await 存(负责人, 外人联系人);
    expect(拒).toEqual({ ok: false, error: "这位联系人不在这个项目的客户 / 项目联系人里" });
    await prisma.projectContact.create({ data: { projectId: 项目, contactId: 关联联系人 } });
    expect((await 存(负责人, 外人联系人)).ok).toBe(true);
  });

  it("负责人能存；清空 = null；同值不重复写日志；改一次一条日志（改前 → 改后）", async () => {
    expect(await 存(负责人, 客户联系人)).toEqual({ ok: true, 变了: true });
    expect(await 存(负责人, 客户联系人)).toEqual({ ok: true, 变了: false });
    expect(await 存(负责人, null)).toEqual({ ok: true, 变了: true });
    expect((await prisma.project.findUnique({ where: { id: 项目 } }))!.brokerContactId).toBeNull();
    const 日志 = await prisma.auditLog.findMany({ where: { action: "broker-contact", entityId: 项目 }, orderBy: { at: "asc" } });
    expect(日志).toHaveLength(2);
    expect(日志[0].summary).toContain("— → 联系人乙");
    expect(日志[1].summary).toContain("联系人乙 → —");
  });

  it("别的销售直接调服务端：拒（既看不到金额也不能管项目），读也拒；系统管理员能看能管", async () => {
    expect((await 读(别人)).ok).toBe(false);
    expect((await 存(别人, 客户联系人)).ok).toBe(false);
    expect((await prisma.project.findUnique({ where: { id: 项目 } }))!.brokerContactId).toBeNull();
    const 管 = await 读(管理);
    expect(管.ok && 管.值.显示 && 管.值.能填).toBe(true);
  });

  it("联系人被删：置空，不连带删项目；联系人id 传了不是字符串：拒", async () => {
    await 存(负责人, 客户联系人);
    await prisma.contact.delete({ where: { id: 客户联系人 } });
    expect((await prisma.project.findUnique({ where: { id: 项目 } }))!.brokerContactId).toBeNull();
    expect((await 存(负责人, 123)).ok).toBe(false);
  });
});
