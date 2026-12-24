/** 公海分配的原负责人回避（T-1063）：自己放回公海的项目 / 客户，销售管理不能经公海分配分出去；系统管理员豁免，接手人是原负责人由 90 天冷却拦（E-928）。放回留痕按真实放回造，冷却才会触发 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 不设配额key } from "@/lib/enterprise/lead-assign";
import { 无负责人占位Id } from "@/lib/no-owner-db";
import { 分配公海, 撤销公海 } from "@/app/(app)/customers/pool-actions";
import { 分配公海项目 } from "@/app/(app)/pool/actions";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 系统管理员: 人, 销管: 人, 销售: 人;
const 造人 = async (key: string, role: string, bizRole: string, line: string | null): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `名-${key}`, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line } });
  return { id: u.id, name: u.name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };

let 序号 = 0;
/** 固定时钟（毫秒），回避按北京自然日、冷却按满 90×24 小时，都从它往前推 */
const 现在 = 1_800_000_000_000;
const 一天 = 86_400_000;
const 公海项目 = async (放的人: 人, 几天前 = 1) => {
  序号 += 1;
  const c = await prisma.customer.create({ data: { name: `客户${序号}`, phone: `138${String(序号).padStart(8, "0")}`, salesOwnerId: 销售.id } });
  const at = new Date(Date.now() - 几天前 * 一天);
  const p = await prisma.project.create({ data: { name: `公海项目${序号}`, customerId: c.id, ownerId: "", creatorId: 销售.id, pooledAt: at, poolPrevOwnerId: 放的人.id } });
  await prisma.projectNodeLog.create({ data: { projectId: p.id, userId: 放的人.id, at, kind: "pool-release", fromOwnerId: 放的人.id, toPhase: p.phase, toNode: p.node } });
  return p;
};
const 公海客户 = async (放的人: 人, 几天前 = 1) => {
  序号 += 1;
  const c = await prisma.customer.create({ data: { name: `公海客户${序号}`, phone: `139${String(序号).padStart(8, "0")}`, salesOwnerId: await 无负责人占位Id(prisma), poolPrevOwnerId: 放的人.id } });
  const at = new Date(Date.now() - 几天前 * 一天);
  await prisma.customerPool.create({ data: { customerId: c.id, reason: "手动", userId: 放的人.id, at } });
  await prisma.customerOwnerLog.create({ data: { customerId: c.id, userId: 放的人.id, at, kind: "pool-release", fromOwnerId: 放的人.id, toOwnerId: c.salesOwnerId } });
  return c;
};
const 项目归 = async (id: string) => (await prisma.project.findUniqueOrThrow({ where: { id } })).ownerId;
const 在公海 = async (id: string) => !!(await prisma.customerPool.findUnique({ where: { customerId: id } }));

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(现在);
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  序号 = 0;
  系统管理员 = await 造人("dir", "ADMIN", "director", null);
  销管 = await 造人("mgr", "SALES", "sales_mgr,sales", "内贸");
  销售 = await 造人("ns", "SALES", "sales", "内贸");
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(不设配额key, true);
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); invalidateSettingsCache(); });

describe("公海分配项目：原负责人回避", () => {
  it("自己放回的那个不分、写原因，其余照分", async () => {
    const 我的 = await 公海项目(销管), 别的 = await 公海项目(销售);
    const r = await 以(销管, () => 分配公海项目([我的.id, 别的.id], 销管.id));
    expect(r).toMatchObject({ ok: true, 分到: [别的.id], 没分到: [{ id: 我的.id, 原因: expect.stringContaining("回避") }] });
    expect(await 项目归(我的.id)).toBe("");
  });
  it("系统管理员不拦", async () => {
    const 甲 = await 公海项目(系统管理员);
    expect(await 以(系统管理员, () => 分配公海项目([甲.id], 销售.id))).toMatchObject({ ok: true, 分到: [甲.id] });
  });
  it("分回原负责人：回避不管，90 天冷却拦", async () => {
    const 乙 = await 公海项目(销售), 丙 = await 公海项目(系统管理员);
    expect(await 以(销管, () => 分配公海项目([乙.id, 丙.id], 销售.id))).toMatchObject({ ok: true, 分到: [丙.id], 没分到: [{ id: 乙.id, 原因: expect.stringContaining("天内不能回到") }] });
  });
  it("要回避的那个跨线也只挡它自己，不连累整批", async () => {
    const 总销管 = await 造人("mgr2", "SALES", "sales_mgr,sales", null); // 不限线的销售管理：按线拦不挡他，才走得到跨线那道
    忘掉企业版范围();
    const 我的 = await 公海项目(总销管), 别的 = await 公海项目(系统管理员);
    await prisma.project.update({ where: { id: 我的.id }, data: { bizLine: "外贸" } });
    const r = await 以(总销管, () => 分配公海项目([我的.id, 别的.id], 销售.id));
    expect(r).toMatchObject({ ok: true, 分到: [别的.id], 没分到: [{ id: 我的.id, 原因: expect.stringContaining("回避") }] });
  });
  it("满 90 天当天能分，第 89 天还拦", async () => {
    const 满 = await 公海项目(销管, 90), 差 = await 公海项目(销管, 89);
    expect(await 以(销管, () => 分配公海项目([满.id, 差.id], 销售.id))).toMatchObject({ ok: true, 分到: [满.id], 没分到: [{ id: 差.id }] });
  });
});

describe("分配公海（客户行、带项目行）：原负责人回避", () => {
  it("自己放回的客户不分、写原因且不带客户名，其余照分", async () => {
    const 我的 = await 公海客户(销管), 别的 = await 公海客户(销售);
    const r = await 以(销管, () => 分配公海([我的.id, 别的.id], 销管.id));
    expect(r).toMatchObject({ ok: true, updated: 1, unchanged: 0, 回避: [我的.id], 无效说明: expect.stringContaining("回避") });
    expect((r as { 无效说明: string }).无效说明).not.toContain("公海客户1");
    expect(await 在公海(我的.id)).toBe(true);
    expect(await 在公海(别的.id)).toBe(false);
  });
  it("自己放回＋别人放回一起分给自己：冷却只核剩下的", async () => {
    const 我的 = await 公海客户(销管), 别的 = await 公海客户(销售);
    const r = await 以(销管, () => 分配公海([我的.id, 别的.id], 销管.id));
    expect(r).toMatchObject({ ok: true, updated: 1, 回避: [我的.id] });
    expect(await 在公海(别的.id)).toBe(false);
  });
  it("一起勾的项目行：要回避的那个跨线不连累整批", async () => {
    const 总销管 = await 造人("mgr2", "SALES", "sales_mgr,sales", null);
    忘掉企业版范围();
    const 客 = await 公海客户(系统管理员), 我的 = await 公海项目(总销管);
    await prisma.project.update({ where: { id: 我的.id }, data: { bizLine: "外贸" } });
    const r = await 以(总销管, () => 分配公海([客.id], 销售.id, undefined, [我的.id]));
    expect(r).toMatchObject({ ok: true, updated: 1, 项目: { 领到: [], 没领到: [{ id: 我的.id, 原因: expect.stringContaining("回避") }] } });
  });
  it("又标无效又该回避的客户只算一次", async () => {
    const 我的 = await 公海客户(销管), 别的 = await 公海客户(销售);
    await prisma.customer.update({ where: { id: 我的.id }, data: { poolInvalidAt: new Date() } });
    const r = await 以(销管, () => 分配公海([我的.id, 别的.id], 销管.id));
    expect(r).toMatchObject({ ok: true, updated: 1, unchanged: 0, 没权限: 1, 无效: 1 });
  });
  it("满 90 天当天能分", async () => {
    const 满 = await 公海客户(销管, 90);
    expect(await 以(销管, () => 分配公海([满.id], 销管.id))).toMatchObject({ ok: true, updated: 1 });
  });
  it("撤销分配照旧：只撤分到的那位", async () => {
    vi.useRealTimers(); // 撤销时限拿库里默认的留痕时刻比，这一条不能钉时钟
    const 我的 = await 公海客户(销管), 别的 = await 公海客户(系统管理员);
    const r = await 以(销管, () => 分配公海([我的.id, 别的.id], 销管.id));
    if (!r.ok) throw new Error(r.error);
    expect(r.原负责人!.map((x) => x.id)).toEqual([别的.id]);
    const 撤 = await 以(销管, () => 撤销公海("分配", r.原负责人!, r.带过来, 销管.id, r.公海项目));
    expect(撤).toEqual(expect.objectContaining({ ok: true, updated: 1 }));
    expect(await 在公海(别的.id)).toBe(true);
    expect(await 在公海(我的.id)).toBe(true);
  });
  it("整批只有自己放回的客户：一个不分，回原因", async () => {
    const 我的 = await 公海客户(销管);
    expect(await 以(销管, () => 分配公海([我的.id], 销售.id))).toMatchObject({ ok: false, error: expect.stringContaining("回避") });
  });
  it("一起勾的项目行同样判", async () => {
    const 客 = await 公海客户(系统管理员), 我的 = await 公海项目(销管);
    const r = await 以(销管, () => 分配公海([客.id], 销售.id, undefined, [我的.id]));
    expect(r).toMatchObject({ ok: true, updated: 1, 项目: { 领到: [], 没领到: [{ id: 我的.id, 原因: expect.stringContaining("回避") }] } });
    expect(await 项目归(我的.id)).toBe("");
  });
  it("系统管理员不拦", async () => {
    const 客 = await 公海客户(系统管理员);
    expect(await 以(系统管理员, () => 分配公海([客.id], 销售.id))).toMatchObject({ ok: true, updated: 1 });
  });
});
