/** 249 起算日审后修二：首页 AI「团队哪些客户 3 天内回公海」= 首页卡的数（设 / 不设起算日都比）。固定时钟，日期全相对它算 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
const 登录 = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => 登录.user, getCurrentUser: async () => 登录.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 加天, 三态扫过键 } from "@/lib/enterprise/tri-state";
import { 默认组织规则, 默认三态规则 } from "@/lib/project/org-rules";
import { 生效组织规则 } from "@/lib/project/org-rules-store";
import { beijingDay } from "@/lib/business-clock";
import { 统计起算key } from "@/lib/enterprise/stats-start";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { TOOLS } from "@/lib/agent/tools";
import { 数首页卡 } from "@/lib/project/home-cards-db";
import { 试算起算日 } from "@/lib/enterprise/stats-start-trial";

type 人 = { id: string; name: string; role: string };
const 人们 = {} as Record<string, 人>;
let 序 = 0;
const 固定毫秒 = 946_692_000_000;
const 今天时刻 = () => new Date(固定毫秒);
let 今天: string;

async function 造人(email: string, name: string): Promise<人> {
  const u = await prisma.user.create({ data: { email, name, title: "", role: "SALES", password: "x" } });
  return { id: u.id, name: u.name, role: u.role };
}
/** 建档日 = 今天往前 建档前 天；待回收、剩余天内进公海 */
async function 客户(name: string, 主: string, 剩余: number, 建档前: number) {
  const c = await prisma.customer.create({ data: { name, phone: `1390000${String(++序).padStart(4, "0")}`, salesOwnerId: 主, createdAt: new Date(固定毫秒 - 建档前 * 86_400_000) } });
  await prisma.entCustomerClock.create({ data: { customerId: c.id, state: "待回收", enteredDay: 加天(今天, -20), blocked: false, poolDueDay: 加天(今天, 剩余) } });
}
const 设起算 = async (v: string) => { await setSetting(统计起算key, v); invalidateSettingsCache(); 忘掉企业版范围(); };

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(今天时刻());
  今天 = beijingDay(new Date());
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  人们.总 = await 造人("dir", "总管");
  人们.经理 = await 造人("mgr", "经理");
  人们.乙 = await 造人("yi", "乙");
  人们.丙 = await 造人("bing", "丙");
  await prisma.entMember.createMany({ data: [
    { userId: 人们.总.id, bizRole: "director" },
    { userId: 人们.经理.id, bizRole: "sales_mgr" },
    { userId: 人们.乙.id, bizRole: "sales", managerId: 人们.经理.id },
    { userId: 人们.丙.id, bizRole: "sales" },
  ] });
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  const 组织 = { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: 加天(今天, -400) }, 三态: { ...默认三态规则, 开: true } };
  await setSetting("orgRules", 组织);
  invalidateSettingsCache();
  await setSetting(三态扫过键, `${"0".repeat(11)}${JSON.stringify((await 生效组织规则()).三态)}`);
  invalidateSettingsCache();
  忘掉企业版范围();
  // 乙：新建档（5 天前）2 位 + 老建档（30 天前）1 位；丙：新 1 位 + 老 1 位；都在 3 天内进公海
  await 客户("乙新一", 人们.乙.id, 1, 5);
  await 客户("乙新二", 人们.乙.id, 3, 5);
  await 客户("乙老", 人们.乙.id, 2, 30);
  await 客户("丙新", 人们.丙.id, 2, 5);
  await 客户("丙老", 人们.丙.id, 2, 30);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); 忘掉企业版范围(); });
afterAll(async () => { await prisma.$disconnect(); });

const 卡 = (me: 人) => 以谁的身份(me.id, async () => (await 数首页卡({ id: me.id, role: me.role }, 今天时刻(), ["due-soon"]))["due-soon"]);
const AI = (me: 人) => 以谁的身份(me.id, async () => {
  const ctx = { userId: me.id, userName: me.name, b: DEFAULT_BUSINESS, recordOffset: 0, proposals: [] };
  const r = await TOOLS.find((x) => x.name === "search_customers")!.run({ scope: "team", recycleWithinDays: 3 }, ctx as never);
  return (r.data as { total: number }).total;
});
const 起算日 = () => 加天(今天, -10);
const AI全 = (me: 人) => 以谁的身份(me.id, async () => {
  const ctx = { userId: me.id, userName: me.name, b: DEFAULT_BUSINESS, recordOffset: 0, proposals: [] };
  return TOOLS.find((x) => x.name === "search_customers")!.run({ scope: "team", recycleWithinDays: 3 }, ctx as never);
});

describe("249-A 首页 AI「团队哪些客户 3 天内回公海」= 首页卡", () => {
  // 圈：销售 = 自己；销售管理 = 自己 + 下属；总管理 = 全员（卡的圈由 首页卡的人 定，AI 要调同一个取数函数）
  const 谁们: [string, string, [number, number]][] = [["销售", "乙", [3, 2]], ["销售管理", "经理", [3, 2]], ["总管理", "总", [5, 3]]];
  for (const [角色, 键, [不设数, 设了数]] of 谁们) {
    it(`${角色}：不设 ${不设数}、设了起算日 ${设了数}，AI 的数 = 卡的数`, async () => {
      const me = 人们[键];
      await 设起算("");
      expect(await 卡(me)).toBe(不设数);
      expect(await AI(me)).toBe(await 卡(me));
      await 设起算(起算日());
      expect(await 卡(me)).toBe(设了数);
      expect(await AI(me)).toBe(await 卡(me));
    });
  }
});

describe("249-C 试算表「3 天内回公海」= 存了之后首页卡（总管理）", () => {
  const 行 = async () => ((await 试算起算日(起算日(), null, 今天时刻())) ?? []).find((r) => r.名 === "首页「3 天内回公海」卡")!;
  it("现在 = 不设时的卡数 5、以后 = 存了之后的卡数 3；客户回收没开 = 两列都是 null（写「—」）", async () => {
    const r = await 以谁的身份(人们.总.id, 行);
    expect(r).toMatchObject({ 现在: 5, 以后: 3 });
    await 设起算(起算日());
    expect(await 卡(人们.总)).toBe(r.以后);
    await 设起算("");
    const 组织 = { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: 加天(今天, -400) }, 三态: { ...默认三态规则, 开: false } };
    await setSetting("orgRules", 组织);
    invalidateSettingsCache();
    expect(await 以谁的身份(人们.总.id, 行)).toMatchObject({ 现在: null, 以后: null });
  });
});

describe("264-1 乙是丙某项目的组员：AI 的数 = 乙的卡，答话不写「列出的行含起算日以前建档的」", () => {
  for (const 设 of [false, true]) {
    it(`${设 ? "设了" : "不设"}起算日：丙新（3 天内回公海）因组员身份乙看得到，卡不数、AI 也不数`, async () => {
      const 丙新 = await prisma.customer.findFirstOrThrow({ where: { name: "丙新" } });
      const 项目 = await prisma.project.create({ data: { name: "丙的项目", customerId: 丙新.id, ownerId: 人们.丙.id, creatorId: 人们.丙.id } });
      await prisma.projectMember.create({ data: { projectId: 项目.id, userId: 人们.乙.id, inviteStatus: "JOINED" } });
      await 设起算(设 ? 起算日() : "");
      忘掉企业版范围();
      const 卡数 = await 卡(人们.乙);
      const r = await AI全(人们.乙);
      expect((r.data as { total: number }).total).toBe(卡数);
      expect(r.summary).not.toContain("列出的行含起算日以前建档的");
      expect(JSON.stringify(r.data)).not.toContain("列出来的行没按起算日截");
    });
  }
});
