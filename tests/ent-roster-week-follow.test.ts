/**
 * F-085 审查后修复（T-0558）：客户名单「本周要跟」
 *   - 450 个逾期项目 + 50 个本周到期项目（各挂不同客户），系统管理员：50 个本周到期的全在，文案带总数、不写「就这」
 *   - 返回顺序 = 候选顺序（今天起升序在前，再逾期按最近的在前）
 *   - 软删客户上的进行中项目不进；公海客户上的不占名额
 *   - 「我的」唯一含本周到期客户时，本周页签的候选里有它
 * 时钟一律注入固定时刻，不读真今天
 */
import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 本周要跟数据 } from "@/app/(app)/@pane/roster-data";
import { 合并本周候选, 本周说明, 北京今天零点, 排候选, 本周要跟上限 } from "@/lib/roster-week";

const 现在 = new Date(1_700_000_000_000);
const 天 = 86_400_000;
type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 总管: 人;
let 序 = 0;
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 造客户 = async (name: string, owner: string, x: object = {}) => (await prisma.customer.create({ data: { name, phone: `139${String(10_000_000 + ++序)}`, salesOwnerId: owner, ...x } })).id;
const 造项目 = (customerId: string, ownerId: string, nextStepAt: Date) =>
  prisma.project.create({ data: { name: `p${++序}`, customerId, ownerId, creatorId: ownerId, phase: "商机", node: "需求确认", nextStepAt } });

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  await setSetting("enterprise.rule.org_scope", true);
  const u = await prisma.user.create({ data: { email: "zong@x", name: "zong", title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole: "admin" } });
  总管 = { id: u.id, name: "zong", email: "zong@x", role: "SALES", title: "", avatar: null };
  忘掉企业版范围();
}, 60_000);
afterAll(async () => { vi.unstubAllEnvs(); invalidateSettingsCache(); await prisma.$disconnect(); });

describe("本周要跟数据", () => {
  it("450 逾期 + 50 本周到期：50 个全在、排最前，总数 500，文案带总数不写「就这」", async () => {
    const 逾期客户: string[] = [], 本周客户: string[] = [];
    for (let i = 0; i < 450; i++) { const c = await 造客户(`逾${i}`, 总管.id); 逾期客户.push(c); await 造项目(c, 总管.id, new Date(现在.getTime() - (2 + i) * 天)); }
    for (let i = 0; i < 50; i++) { const c = await 造客户(`周${i}`, 总管.id); 本周客户.push(c); await 造项目(c, 总管.id, new Date(现在.getTime() + (1 + (i % 5)) * 天 + i * 60_000)); }
    const r = await 以(总管, () => 本周要跟数据(现在));
    const 返回 = new Set(r.weekRows.map((x) => x.id));
    expect(r.weekRows.length).toBe(本周要跟上限);
    expect(r.weekTotal).toBe(500);
    for (const id of 本周客户) expect(返回.has(id)).toBe(true);
    // 前 50 位就是本周到期的（今天起升序在前），后面才是逾期
    expect(new Set(r.weekRows.slice(0, 50).map((x) => x.id))).toEqual(new Set(本周客户));
    const 句 = 本周说明({ 条数: r.weekRows.length, 周总数: r.weekTotal, 周条数: r.weekRows.length, 总数: 500, 全部条数: 50, 有周数据: true })!;
    expect(句).toContain("本周要跟 500 位");
    expect(句).toContain(`列最近到期的 ${本周要跟上限} 位`);
    expect(句).not.toContain("就这");
  }, 300_000);

  it("返回顺序 = 候选顺序：今天起的按时间升序，再逾期按最近的在前", async () => {
    const a = await 造客户("甲", 总管.id), b = await 造客户("乙", 总管.id), c = await 造客户("丙", 总管.id), d = await 造客户("丁", 总管.id);
    await 造项目(c, 总管.id, new Date(现在.getTime() - 3 * 天));
    await 造项目(a, 总管.id, new Date(现在.getTime() + 2 * 天));
    await 造项目(d, 总管.id, new Date(现在.getTime() - 1 * 天));
    await 造项目(b, 总管.id, new Date(现在.getTime() + 1 * 天));
    const r = await 以(总管, () => 本周要跟数据(现在));
    expect(r.weekRows.map((x) => x.id)).toEqual([b, a, d, c]);
    expect(r.weekTotal).toBe(4);
    expect(r.weekRows.every((x) => x.nextPlanAt)).toBe(true);
  });

  it("软删客户上的进行中项目不进；公海客户上的项目不占名额", async () => {
    const 好 = await 造客户("好", 总管.id), 删 = await 造客户("删", 总管.id, { deletedAt: 现在 }), 海 = await 造客户("海", 总管.id);
    await prisma.customerPool.create({ data: { customerId: 海 } as never });
    for (const c of [好, 删, 海]) await 造项目(c, 总管.id, new Date(现在.getTime() + 天));
    const r = await 以(总管, () => 本周要跟数据(现在));
    expect(r.weekRows.map((x) => x.id)).toEqual([好]);
    expect(r.weekTotal).toBe(1);
  });
});

describe("纯逻辑", () => {
  it("「我的」唯一含本周到期客户、服务端那份为空：本周候选里有它（不早退丢掉我的）", () => {
    const 全 = [{ id: "a" }, { id: "b" }], 我的 = [{ id: "z" }, { id: "a" }];
    expect(合并本周候选(全, 我的, []).map((x) => x.id)).toEqual(["a", "b", "z"]);
    expect(合并本周候选(全, 我的, null).map((x) => x.id)).toContain("z");
    expect(合并本周候选(全, null, [{ id: "q" }, { id: "b" }]).map((x) => x.id)).toEqual(["a", "b", "q"]);
  });
  it("排候选：今天起升序在前、逾期降序在后、按客户去重；北京零点按 +8 算", () => {
    const 零点 = 北京今天零点(现在).getTime();
    expect((零点 + 8 * 3_600_000) % 天).toBe(0);
    expect(零点).toBeLessThanOrEqual(现在.getTime());
    expect(现在.getTime() - 零点).toBeLessThan(天);
    const x = (customerId: string, d: number) => ({ customerId, 时刻: 零点 + d });
    expect(排候选([x("o1", -5 * 天), x("o2", -1 * 天), x("w2", 2 * 天), x("w1", 天), x("w1", 3 * 天)], 零点)).toEqual(["w1", "w2", "o2", "o1"]);
  });
  it("没截断时写「就这」，截断才写总数", () => {
    expect(本周说明({ 条数: 3, 周总数: 3, 周条数: 3, 总数: 9, 全部条数: 9, 有周数据: true })).toBe("本周要跟就这 3 位");
    expect(本周说明({ 条数: 0, 总数: 0, 全部条数: 0, 有周数据: true })).toBeNull();
  });
});
