/** T-1085：批量领取夹着放回过的客户，回执说清原因；T-1084：上级代退的项目，线索分配和公海分配分回原负责人同一结果、同一句话（P-公海-04） */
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
import { 领取 } from "@/app/(app)/customers/pool-actions";
import { 分配公海项目 } from "@/app/(app)/pool/actions";
import { 分配线索 } from "@/app/(app)/leads/assign-actions";
import { 放回项目公海 } from "@/app/(app)/projects/actions";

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
  await setSetting(规则.线索分配.key, true);
  await setSetting(不设配额key, true);
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); invalidateSettingsCache(); });

describe("批量领取的回执：放回过的客户不说成被别人领走", () => {
  it("自己放回的带进 回避、话说清；别人放回的照领", async () => {
    const 我的 = await 公海客户(销售), 别的 = await 公海客户(系统管理员);
    const r = await 以(销售, () => 领取([我的.id, 别的.id]));
    expect(r).toMatchObject({ ok: true, updated: 1, 回避: [我的.id], 回避话: { [我的.id]: "这家客户是你放回公海的，90 天内领不回来" } });
  });
  it("上级代退的不说成他放的", async () => {
    const 代退 = await 公海客户(销售), 别的 = await 公海客户(系统管理员);
    await prisma.customerPool.update({ where: { customerId: 代退.id }, data: { userId: 销管.id } });
    const r = await 以(销售, () => 领取([代退.id, 别的.id]));
    expect(r).toMatchObject({ ok: true, updated: 1, 回避话: { [代退.id]: "这家客户是从你名下退回公海的，90 天内领不回来" } });
  });
  it("放回过、后来别人又放回的：用冷却那一句（对本人说，剩余天数从自己那次算）", async () => {
    const 旧 = await 公海客户(系统管理员), 别的 = await 公海客户(系统管理员);
    await prisma.customerOwnerLog.create({ data: { customerId: 旧.id, userId: 销售.id, at: new Date(现在 - 5 * 一天), kind: "pool-release", fromOwnerId: 销售.id, toOwnerId: 旧.salesOwnerId } });
    const r = await 以(销售, () => 领取([旧.id, 别的.id]));
    expect(r).toMatchObject({ ok: true, updated: 1, 回避: [旧.id], 回避话: { [旧.id]: "这家客户是你放回公海的，85 天内领不回来" } });
  });
  it("没有放回过的：回执不带 回避", async () => {
    const 别的 = await 公海客户(系统管理员);
    const r = await 以(销售, () => 领取([别的.id]));
    expect(r).toMatchObject({ ok: true, updated: 1 });
    expect(r).not.toHaveProperty("回避");
  });
});

describe("上级把下属项目放回公海后分回给他", () => {
  const 造 = async () => {
    序号 += 1;
    // 手动退回前要查联系方式（M-公海-15）：企业版号码记在联系人上
    const c = await prisma.customer.create({ data: { name: `客户${序号}`, phone: "", salesOwnerId: 销售.id, contacts: { create: { name: `联系人${序号}`, phone: `137${String(序号).padStart(8, "0")}`, isPrimary: true } } } });
    const p = await prisma.project.create({ data: { name: `下属项目${序号}`, customerId: c.id, ownerId: 销售.id, creatorId: 销售.id } });
    const 放 = await 以(销管, () => 放回项目公海(p.id, "主管收回重分配", "需培育"));
    expect(放, JSON.stringify(放)).toMatchObject({ ok: true });
    expect((await prisma.project.findUniqueOrThrow({ where: { id: p.id } })).pooledAt).not.toBeNull();
    return p;
  };
  it.each(["销售管理", "系统管理员"])("%s 操作：两处都拦、同一句、都没写成", async (谁) => {
    await prisma.entMember.update({ where: { userId: 销售.id }, data: { managerId: 销管.id } });
    忘掉企业版范围();
    const 操作人 = 谁 === "销售管理" ? 销管 : 系统管理员;
    const 甲 = await 造(), 乙 = await 造();
    const 线索 = await 以(操作人, () => 分配线索({ projectId: 甲.id, toUserId: 销售.id }));
    const 公海页 = await 以(操作人, () => 分配公海项目([乙.id], 销售.id));
    expect(线索).toMatchObject({ ok: false });
    const 话 = (线索 as { error: string }).error;
    expect(公海页.ok ? 公海页.没分到[0]?.原因 : 公海页.error).toBe(话);
    expect(await 项目归(甲.id)).toBe("");
    expect(await 项目归(乙.id)).toBe("");
  });
});
