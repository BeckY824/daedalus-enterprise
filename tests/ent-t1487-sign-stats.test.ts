/** 签约业绩按签约那天的负责人算（T-1487）：转走后甲的签约数不变、乙不多；数字和名单对得上。数据都是编的 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma, defaultClient } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 企业版范围, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 项目一段 } from "@/packs/board/ui/overview/project-stats";
import { 数首页卡 } from "@/lib/enterprise/home-cards-db";
import { 本月起止 } from "@/lib/project-core/home-cards";
import { 读项目列表 } from "@/lib/project/list";
import { 公海超时收回 } from "@/lib/flows/timeout-reclaim";
import { 北京日期, 北京时刻 } from "./helpers/beijing-date";

let 甲 = "", 乙 = "", 上级 = "", 总 = "", 客 = "";
const 建人 = async (name: string, role: string, bizRole: string, managerId?: string) => {
  const u = await prisma.user.create({ data: { email: `${name}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(managerId ? { managerId } : {}) } });
  return u.id;
};
const 造 = (d: Record<string, unknown> = {}) => prisma.project.create({ data: {
  name: "编的项目", customerId: 客, ownerId: 甲, signOwnerId: 甲, creatorId: 甲, bizLine: "内贸", phase: "订单", node: "生产备货", ...d,
  logs: { create: [{ kind: "node", fromPhase: "线索", toPhase: "商机", toNode: "签订合同", userId: 甲 }, { kind: "node", fromPhase: "商机", toPhase: "订单", toNode: "生产备货", userId: 甲 }] },
} as never });
/** 进订单留痕的时刻由库写真实现在，所以「本月」跟着业务钟走 */
const 今天零点 = () => 北京时刻(北京日期());
const 段 = (谁: string, 只看?: string | string[]) => 以谁的身份(谁, () => { const { 起, 止 } = 本月起止(今天零点()); return 项目一段(起, new Date(+止 - 1), "day", "CNY", 只看); });
const 行 = (d: Awaited<ReturnType<typeof 段>>, id: string) => { const r = d.按人.find((x) => x.id === id); return [r?.转商机 ?? 0, r?.转订单 ?? 0]; };
const 我 = (id: string) => ({ id, name: "编", email: "", title: "", role: id === 总 ? "ADMIN" : "SALES" }) as never;
const 名单 = (id: string, 另: object = {}) => 以谁的身份(id, async () => (await 读项目列表(我(id), { f: "month-won", ...另 }, 公海超时收回)).行.length);
const 卡 = (id: string) => 以谁的身份(id, async () => (await 数首页卡(我(id), 今天零点(), ["month-won"]))["month-won"]);

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  上级 = await 建人("上级", "SALES", "sales_mgr");
  甲 = await 建人("甲", "SALES", "sales", 上级);
  乙 = await 建人("乙", "SALES", "sales", 上级);
  总 = await 建人("总", "ADMIN", "director");
  客 = (await prisma.customer.create({ data: { name: "编的客户", phone: "", salesOwnerId: 乙 } })).id;
  await setSetting("enterprise.rule.org_scope", true); // 按组织看客户：不开就人人不收窄，「甲看不到转走的单」测不出来
  忘掉企业版范围();
});
afterAll(async () => { vi.unstubAllEnvs(); await prisma.$disconnect(); });

describe("签约归签约那天的负责人", () => {
  it("造数先对：甲只管得到自己，总管理不限定", async () => {
    expect((await 以谁的身份(甲, () => 企业版范围(defaultClient)))?.我).toEqual([甲]);
    expect(await 以谁的身份(总, () => 企业版范围(defaultClient))).toBeNull();
  });
  it("甲签约后转给乙：甲、乙、上级、总管理看都是甲 1 乙 0，转商机仍归乙", async () => {
    await 造({ ownerId: 乙 });
    expect(行(await 段(甲, 甲), 甲)).toEqual([0, 1]);
    expect(行(await 段(乙, 乙), 乙)).toEqual([1, 0]);
    for (const d of [await 段(上级, [上级, 甲, 乙]), await 段(总)]) expect([行(d, 甲), 行(d, 乙)]).toEqual([[0, 1], [1, 0]]);
  });
  it("没转的照旧；甲停用后仍算甲", async () => {
    await 造();
    expect(行(await 段(甲, 甲), 甲)).toEqual([1, 1]);
    await prisma.project.updateMany({ data: { ownerId: 乙 } });
    await prisma.user.update({ where: { id: 甲 }, data: { active: false } });
    expect(行(await 段(总), 甲)).toEqual([0, 1]);
  });
  it("签约后进公海仍算甲；没记签约负责人的旧单按现负责人，进公海的不算；删掉的不算", async () => {
    await 造({ ownerId: "", pooledAt: 今天零点() });
    await 造({ ownerId: 乙, signOwnerId: null });
    await 造({ ownerId: 乙, signOwnerId: null, pooledAt: 今天零点() });
    await 造({ deletedAt: 今天零点() });
    expect((await 段(甲, 甲)).合计.转订单).toBe(1);
    expect((await 段(乙, 乙)).合计.转订单).toBe(1);
  });
  it("没有进订单留痕的老订单，填了签约日期也按签约负责人", async () => {
    const p = await 造({ ownerId: 乙, signDate: 今天零点() });
    await prisma.projectNodeLog.deleteMany({ where: { projectId: p.id } });
    expect((await 段(甲, 甲)).合计.转订单).toBe(1);
    expect((await 段(乙, 乙)).合计.转订单).toBe(0);
  });
  it("本月赢单：数 = 名单条数 + 看不到的单数，只给数", async () => {
    await 造();
    // 另挂一位乙的客户：同一位客户下的项目，甲经自己那单也看得到
    const 别客 = await prisma.customer.create({ data: { name: "编的另一家", phone: "", salesOwnerId: 乙 } });
    await 造({ ownerId: 乙, creatorId: 乙, customerId: 别客.id });
    expect(await 卡(甲)).toBe(2);
    expect(await 卡(乙)).toBe(0);
    expect(await 名单(乙)).toBe(0);
    expect(await 名单(总, { ownerId: 甲 })).toBe(2);
    expect(await 名单(上级, { ownerId: 甲 })).toBe(2);
    const { 看不到的签约单数 } = await import("@/lib/project/sign-stats-db");
    const { 起, 止 } = 本月起止(今天零点());
    const 藏 = await 以谁的身份(甲, () => 看不到的签约单数(甲, { gte: 起, lt: 止 }));
    expect([await 名单(甲), 藏]).toEqual([1, 1]);
    expect(await 以谁的身份(上级, () => 看不到的签约单数([上级, 甲, 乙], { gte: 起, lt: 止 }))).toBe(0);
  });
});
