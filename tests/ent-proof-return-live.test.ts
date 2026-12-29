/** 回款凭证被退回的消息算不算「要处理」（T-1590）：真库，数据编造，时刻固定 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: null as null | { id: string; name: string; email: string; role: string } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh() {} }), usePathname: () => "/", useSearchParams: () => new URLSearchParams(), redirect: (u: string) => { throw new Error(`redirect:${u}`); } }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 消息现况们 } from "@/lib/enterprise/notice-live";
import { 读消息页 } from "@/app/(app)/notice-actions";

const T0 = 1_900_000_000_000;
const 刻 = (分: number) => new Date(T0 + 分 * 60_000);
type 人 = { id: string; name: string; email: string; role: string };
let 管: 人, 甲: 人, 乙: 人, 号 = 0;
const 建 = async (key: string, role: string, bizRole: string, managerId?: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, managerId } });
  return { id: u.id, name: u.name, email: u.email, role };
};
const 刷 = () => { invalidateSettingsCache(); 清能力缓存(); 忘掉企业版范围(); };
const 开关 = async (证开: boolean, 板块 = true) => { await 写能力开关("finance-mgmt", true); await 写能力开关("finance-board", 板块); await 写能力开关("invoice-by-amount", true); await 写能力开关("finance-proof", 证开); 刷(); await 载入能力开关(); };
const 证 = (p: string, 款: string, 传: number, 退?: number, 谁 = 甲.id, 退的人 = 管.id) => prisma.attachment.create({ data: { paymentId: 款, projectId: p, name: "凭证.png", mime: "image/png", size: 1, sha256: "x", userId: 谁, tag: "", createdAt: 刻(传), ...(退 ? { returnedAt: 刻(退), returnedById: 退的人, returnReason: "看不清" } : {}) } });
/** 一笔回款，一张刚被退回的凭证 */
const 造 = async () => {
  const n = ++号;
  const c = await prisma.customer.create({ data: { name: `编造客户${n}`, phone: `1390000${String(n).padStart(4, "0")}`, salesOwnerId: 甲.id } });
  const p = await prisma.project.create({ data: { name: `编造项目${n}`, customerId: c.id, ownerId: 甲.id, creatorId: 甲.id, phase: "订单", node: "生产备货" } });
  const 款 = await prisma.entProjectPayment.create({ data: { projectId: p.id, paidAt: 刻(0), currency: "CNY", amount: 100, userId: 甲.id, createdAt: 刻(0) } });
  return { p: p.id, 款: 款.id, 证: (await 证(p.id, 款.id, 1, 2)).id };
};
const 发 = (u: 人, 证id: string, 分 = 2) => prisma.entNotice.create({ data: { userId: u.id, kind: "凭证退回", title: "编造", dedupeKey: `proof-return:${证id}`, createdAt: 刻(分) } });
const 现 = async (u: 人, n: { id: string }) => (await 消息现况们(u, [n], 刻(60)))[n.id];

beforeEach(async () => {
  await resetDb(); 号 = 0; 刷();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 建("管", "ADMIN", "director");
  甲 = await 建("甲", "SALES", "sales", 管.id);
  乙 = await 建("乙", "SALES", "sales", 管.id);
  await setSetting("business", { projectMode: true });
  await setSetting("enterprise.rule.org_scope", true);
  await 开关(true);
});
afterEach(() => { 开票列表财务.clear(); vi.unstubAllEnvs(); 刷(); });
afterAll(async () => { await resetDb(); await prisma.$disconnect(); });

describe("回款凭证被退回的消息", () => {
  it("没补 = 要处理，消息页「要处理」里有它；补传了就收掉", async () => {
    const x = await 造(), n = await 发(甲, x.证);
    expect((await 现(甲, n)).态).toBe("要办");
    mocks.user = 甲;
    expect(JSON.stringify(await 读消息页({ 看: "要处理" }))).toContain(n.id);
    await 证(x.p, x.款, 3);
    expect(await 现(甲, n)).toEqual({ 态: "已办", 话: "已补传" });
  });

  it("同一笔退过两张：只有后退的那条要处理；手里还有一张好的就不用补", async () => {
    const x = await 造(), 旧 = await 发(甲, x.证), 二 = await 证(x.p, x.款, 3, 4), 新 = await 发(甲, 二.id, 4);
    expect([(await 现(甲, 旧)).态, (await 现(甲, 新)).态]).toEqual(["已办", "要办"]);
    const y = await 造(), m = await 发(甲, y.证);
    await 证(y.p, y.款, 0);
    expect((await 现(甲, m)).态).toBe("已办");
  });

  it("已确认、回款删了、进公海、项目进回收站、转给别人：不再要处理", async () => {
    const 改: ((x: { p: string; 款: string }) => Promise<unknown>)[] = [
      (x) => prisma.entProjectPayment.update({ where: { id: x.款 }, data: { confirmedAt: 刻(5), confirmedById: 管.id } }),
      (x) => prisma.entProjectPayment.delete({ where: { id: x.款 } }),
      (x) => prisma.project.update({ where: { id: x.p }, data: { pooledAt: 刻(5) } }),
      (x) => prisma.project.update({ where: { id: x.p }, data: { deletedAt: 刻(5) } }),
      (x) => prisma.project.update({ where: { id: x.p }, data: { ownerId: 乙.id } }),
    ];
    for (const [i, f] of 改.entries()) {
      const x = await 造(), n = await 发(甲, x.证);
      await f(x);
      expect((await 现(甲, n)).态, `第 ${i + 1} 种`).toBe("已办");
    }
  });

  it("负责人的被退后，财务自己传错又自己退掉：负责人那条还是要处理", async () => {
    const x = await 造(), n = await 发(甲, x.证);
    await 证(x.p, x.款, 3, 4, 管.id, 管.id);
    expect((await 现(甲, n)).态).toBe("要办");
  });

  it("转手后两位都传过，先退新的再退旧的：新负责人那条要处理，原负责人的收掉", async () => {
    const x = await 造(), 旧 = await 发(甲, x.证, 9);
    await prisma.attachment.update({ where: { id: x.证 }, data: { returnedAt: 刻(9) } });
    await prisma.project.update({ where: { id: x.p }, data: { ownerId: 乙.id } });
    const 新 = await 发(乙, (await 证(x.p, x.款, 5, 6, 乙.id)).id, 6);
    expect([(await 现(甲, 旧)).态, (await 现(乙, 新)).态]).toEqual(["已办", "要办"]);
  });

  it("系统管理员、财务传的被别人退：还是 TA 要办，财务板块关着也一样；丢单了钱还等确认，照旧要办；「财务确认」关着只看", async () => {
    const 财 = await 建("财", "SALES", "admin");
    开票列表财务.add(财.id); await setSetting(可标已开票键, [财.id]); 刷(); await 载入能力开关();
    const x = await 造(), y = await 造(), m = await 发(甲, x.证);
    const n = await 发(管, (await 证(x.p, x.款, 3, 4, 管.id, 财.id)).id, 4), k = await 发(财, (await 证(y.p, y.款, 3, 4, 财.id)).id, 4);
    expect([(await 现(管, n)).态, (await 现(财, k)).态]).toEqual(["要办", "要办"]);
    await 开关(true, false);
    expect((await 现(财, k)).态).toBe("要办");
    await prisma.project.update({ where: { id: x.p }, data: { result: "战败" } });
    expect((await 现(甲, m)).态).toBe("要办");
    await 开关(false);
    expect((await 现(甲, m)).态).toBe("只看");
  });
});
