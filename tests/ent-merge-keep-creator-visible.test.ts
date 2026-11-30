/**
 * E-575：市场成员（渠运）创建的客户被销售合并走后，留下的那家客户渠运仍能（只读）看到——P-看-05「自己创建且不在公海」跟着合并走：
 *   - 合并单 fromCreatorId 是他、没撤回、留下的不在公海 → 视同自己创建：列表 / 详情可见，只读（别人的）
 *   - 撤回合并后看不到；链式合并（A 并入 B、B 再并入 C）落在 C；留下的进公海后不靠这条放开（公海页签另算）
 *   - 合并单 fromCreatorId 是别人的：看不到（反例）；不改 CustomerCreator
 *   - 合并通知：打得开的收件人带链接，打不开的只发文字
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围, 并入留下客户, 企业版范围 } from "@/lib/enterprise/visibility";
import { 照限定 } from "@/lib/team-scope";
import { 规则 } from "@/lib/enterprise/rules";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 执行合并, 撤回合并, 合并通知种类 } from "@/lib/enterprise/customer-merge";

type 人 = { id: string; name: string; role: string };
let 老板: 人, 销售: 人, 渠运: 人, 另一渠运: 人;
let 序 = 0;

async function 造人(email: string, name: string, role: string): Promise<人> {
  const u = await raw.user.create({ data: { email, name, title: "", role, password: "x" } });
  return { id: u.id, name: u.name, role };
}
async function 客户(ownerId: string, 创建人?: string) {
  序++;
  return (await raw.customer.create({
    data: { name: `测试客户${序}`, phone: "", salesOwnerId: ownerId, contacts: { create: { name: `联系人${序}`, phone: `1390000${String(序).padStart(4, "0")}`, isPrimary: true } }, ...(创建人 ? { creator: { create: { userId: 创建人 } } } : {}) },
  })).id;
}
const 并 = async (留: string, 被并: string) => {
  const r = await 执行合并(prisma, 留, 被并, 销售, { 已核对: true });
  if (!r.ok) throw new Error(r.error);
  return r.mergeId;
};
/** 这位按自己的范围看得到的客户编号（带限定的客户端）+ 只读与否（别人的） */
const 看得到 = async (谁: 人, id: string) => !!(await 照限定(() => 以谁的身份(谁.id, () => prisma.customer.findFirst({ where: { id }, select: { id: true } }))));
const 列表 = async (谁: 人) => (await 照限定(() => 以谁的身份(谁.id, () => prisma.customer.findMany({ select: { id: true } })))).map((c) => c.id);
const 只读 = async (谁: 人, id: string) => (await 以谁的身份(谁.id, () => 企业版范围(raw)))?.别人的.has(id) ?? false;

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  老板 = await 造人("boss", "老板", "ADMIN");
  销售 = await 造人("xs", "销售", "SALES");
  渠运 = await 造人("qy", "渠运", "SALES");
  另一渠运 = await 造人("qy2", "另一渠运", "SALES");
  const 市场部 = (await raw.entDept.create({ data: { name: "市场部" } })).id;
  await raw.entMember.createMany({ data: [
    { userId: 老板.id, bizRole: "director" }, { userId: 销售.id, bizRole: "sales" },
    { userId: 渠运.id, bizRole: "channel_ops", deptId: 市场部 }, { userId: 另一渠运.id, bizRole: "channel_ops", deptId: 市场部 },
  ] });
  await setSetting("business", { projectMode: true });
  await raw.setting.upsert({ where: { key: 规则.按组织看客户.key }, update: { value: "true" }, create: { key: 规则.按组织看客户.key, value: "true" } });
  忘掉企业版范围();
});
afterEach(async () => {
  await 等通知推完();
  vi.unstubAllEnvs();
  忘掉企业版范围();
});

describe("E-575 合并后创建人仍看得到留下的客户", () => {
  it("渠运建的客户被销售并走：留下的客户列表、详情可见，只读；创建人不改；撤回后看不到", async () => {
    const 留 = await 客户(销售.id, 销售.id);
    const 被并 = await 客户(销售.id, 渠运.id);
    expect(await 看得到(渠运, 被并)).toBe(true); // 合并前：自己创建、不在公海
    expect(await 看得到(渠运, 留)).toBe(false);
    const mergeId = await 并(留, 被并);
    忘掉企业版范围();
    expect(await 看得到(渠运, 留)).toBe(true);
    expect(await 列表(渠运)).toContain(留);
    expect(await 只读(渠运, 留)).toBe(true);
    expect((await raw.customerCreator.findFirstOrThrow({ where: { customerId: 留 } })).userId).toBe(销售.id); // 不改创建人
    expect(await 看得到(另一渠运, 留)).toBe(false); // 反例：别的渠运没建过
    const r = await 撤回合并(prisma, mergeId, 销售);
    expect(r.ok).toBe(true);
    忘掉企业版范围();
    expect(await 看得到(渠运, 留)).toBe(false);
    expect(await 看得到(渠运, 被并)).toBe(true);
  });

  it("链式：A 并入 B、B 再并入 C，A 的创建人看得到 C；再撤回 B 并入 C 那一单，只剩 B 看得到", async () => {
    const C = await 客户(销售.id, 销售.id);
    const B = await 客户(销售.id, 销售.id);
    const A = await 客户(销售.id, 渠运.id);
    await 并(B, A);
    const 二 = await 并(C, B);
    忘掉企业版范围();
    expect(await 看得到(渠运, C)).toBe(true);
    expect(await 并入留下客户(raw, [渠运.id])).toEqual([C]);
    await 撤回合并(prisma, 二, 销售);
    忘掉企业版范围();
    expect(await 看得到(渠运, C)).toBe(false);
    expect(await 看得到(渠运, B)).toBe(true);
  });

  it("留下的客户进了公海：名单不滤（读时判），不靠合并这条放开：「不在公海」的读看不到", async () => {
    const 留 = await 客户(销售.id, 销售.id);
    const 被并 = await 客户(销售.id, 渠运.id);
    await 并(留, 被并);
    await raw.customerPool.create({ data: { customerId: 留, userId: 销售.id } });
    expect(await 并入留下客户(raw, [渠运.id])).toEqual([留]);
    忘掉企业版范围();
    expect(await 照限定(() => 以谁的身份(渠运.id, () => prisma.customer.findFirst({ where: { id: 留, pool: { is: null } }, select: { id: true } })))).toBeNull();
  });

  it("合并单 fromCreatorId 是别人的：看不到（反例）", async () => {
    const 留 = await 客户(销售.id, 销售.id);
    const 被并 = await 客户(销售.id, 另一渠运.id);
    await 并(留, 被并);
    忘掉企业版范围();
    expect(await 看得到(渠运, 留)).toBe(false);
    expect(await 看得到(另一渠运, 留)).toBe(true);
  });

  it("合并通知：打得开的（创建人渠运）带链接；打不开的（只是渠道负责人的另一位渠运）只发文字、不带链接", async () => {
    const 留 = await 客户(销售.id, 销售.id);
    const 被并 = await 客户(销售.id, 渠运.id);
    await raw.customer.update({ where: { id: 被并 }, data: { channelOwnerId: 另一渠运.id } });
    await 并(留, 被并);
    await 等通知推完();
    const 收 = await raw.entNotice.findMany({ where: { kind: 合并通知种类 } });
    expect(收.find((n) => n.userId === 渠运.id)?.link).toBe(`/customers/${留}`);
    const 另 = 收.find((n) => n.userId === 另一渠运.id);
    expect(另).toBeTruthy();
    expect(另?.link ?? null).toBeNull();
  });
});
