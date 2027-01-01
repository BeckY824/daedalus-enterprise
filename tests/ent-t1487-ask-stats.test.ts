/** 首页 AI、飞书问数和个人回顾的签约按签约那天的负责人（T-1487）。固定时钟，数据都是编的 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@/lib/project-core/sign-date-on", async (原) => ({ ...(await 原<object>()), 签约日期开着: () => true }));
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { getBusiness } from "@/lib/business";
import { TOOLS } from "@/lib/agent/tools";
import { 项目渠道签约表 } from "@/packs/channels/lib/agent/channel-signed";
import { 看板的人 } from "@/lib/biz-core/board-member";
import { 项目一段 } from "@/packs/board/ui/overview/project-stats";
import { 数首页卡 } from "@/lib/enterprise/home-cards-db";
import { 本月起止 } from "@/lib/project-core/home-cards";
import { 北京时刻 } from "./helpers/beijing-date";

const 今 = 北京时刻("2000-05-20 10:00");
let 甲 = "", 乙 = "", 上级 = "", 总 = "", 渠A = "", 序 = 0;
const 建人 = async (name: string, role: string, bizRole: string, managerId?: string) => {
  const u = await prisma.user.create({ data: { email: `${name}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(managerId ? { managerId } : {}) } });
  return u.id;
};
/** 每单另挂一位客户：同一位客户下的项目，甲经自己那单也看得到 */
const 造 = async (d: Record<string, unknown> = {}) => {
  const n = ++序, 归 = (d.ownerId as string) ?? 甲;
  const c = await prisma.customer.create({ data: { name: `编造公司${n}`, phone: "", salesOwnerId: 归, channelId: 渠A } });
  return prisma.project.create({ data: {
    name: `编的项目${n}`, customerId: c.id, ownerId: 归, signOwnerId: 甲, creatorId: 归, bizLine: "内贸", phase: "订单", node: "生产备货", amount: 100, ...d,
    logs: { create: [{ kind: "node", fromPhase: "商机", toPhase: "订单", toNode: "生产备货", userId: 总, at: 今 }] },
  } as never });
};
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const 调 = (谁: string, 名: string, args: object): Promise<any> => 以谁的身份(谁, async () =>
  TOOLS.find((x) => x.name === 名)!.run(args as never, { userId: 谁, userName: "编", b: await getBusiness(), recordOffset: 0, proposals: [] } as never));
const 段 = { from: "2000-05-01", to: "2000-05-31" };
const 问 = async (谁: string, 另: object = {}, metric = "contract_count") => (await 调(谁, "query_metric", { metric, groupBy: null, ...段, ...另 })).data;
const 数 = (d: { rows: { value: number }[] }) => d.rows.reduce((s, r) => s + r.value, 0);

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(今);
  上级 = await 建人("上级", "SALES", "sales_mgr");
  甲 = await 建人("甲某", "SALES", "sales", 上级);
  乙 = await 建人("乙某", "SALES", "sales");
  总 = await 建人("总", "ADMIN", "director");
  渠A = (await prisma.channel.create({ data: { name: "编的渠道", attr: "公域引流", platform: "抖音", channelOwnerId: 总 } })).id;
  await setSetting("enterprise.rule.org_scope", true);
  忘掉企业版范围();
});
afterAll(async () => { vi.useRealTimers(); vi.unstubAllEnvs(); await prisma.$disconnect(); });

describe("签约问数归签约那天的负责人", () => {
  it("转走后：甲的单数和金额不变，不露项目名；上级、总管理按销售拆都归甲", async () => {
    await 造({ amount: 300 });
    const 走 = await 造({ ownerId: 乙, amount: 777 });
    for (const 另 of [{}, { 负责人: "甲某" }]) {
      expect(数(await 问(甲, 另))).toBe(2);
      expect(数(await 问(甲, 另, "contract_amount"))).toBe(1077);
    }
    const 细 = await 问(甲, { listParts: true }, "contract_amount");
    expect(细.组成).toHaveLength(1);
    expect(细.已转给同事的单说明).toContain("有 1 单已转给同事");
    expect(JSON.stringify(细)).not.toMatch(new RegExp(`${走.name}|${走.id}|777\\b`));
    for (const 谁 of [上级, 总]) expect((await 问(谁, { groupBy: "sales" })).rows.map((r: { label: string; value: number }) => [r.label, r.value])).toEqual([["甲某", 2]]);
  });
  it("乙问自己是 0；问「甲签了多少」只有自己看得到的那单，甲别的转走的问不出来", async () => {
    await 造({ ownerId: 乙 });
    await 造({ ownerId: 总 });
    expect(数(await 问(乙, { 负责人: "乙某" }))).toBe(0);
    const d = await 问(乙, { 负责人: "甲某", listParts: true });
    expect(数(d)).toBe(1);
    expect(d.组成[0].签约那天的负责人).toBe("甲某");
    expect(d.已转给同事的单说明).toBeUndefined();
  });
  it("没点名是谁（「我签了多少」模型不带负责人）：接手来的单不算自己签的，按销售拆也不出前任那行；自己签的、按渠道看的照旧", async () => {
    await 造({ ownerId: 乙 });
    await 造({ ownerId: 乙, signOwnerId: 乙, amount: 30 });
    expect(数(await 问(乙))).toBe(1);
    expect(数(await 问(乙, {}, "contract_amount"))).toBe(30);
    expect((await 问(乙, { groupBy: "sales" })).rows.map((r: { label: string; value: number }) => [r.label, r.value])).toEqual([["乙某", 1]]);
    expect(数(await 问(乙, { groupBy: "channel" }))).toBe(2);
    expect(数(await 问(总))).toBe(2);
  });
  it("按渠道拆：看不到的并成一行、不算一个渠道，合计对得上；渠道列表不多出这一行", async () => {
    await 造();
    await 造({ ownerId: 乙 });
    const d = await 问(甲, { groupBy: "channel" });
    expect(d.rows.map((r: { label: string; value: number }) => [r.label, r.value]).sort()).toEqual([["已转给同事的单", 1], ["编的渠道", 1]].sort());
    expect(d.合计).toBe(2);
    expect(d.合计说明).toContain("1 个，另有已转给同事的单一行");
    const 表 = await 以谁的身份(甲, async () => 项目渠道签约表(await getBusiness(), 甲));
    expect([...表.keys()]).toEqual([渠A]);
  });
  it("签约后进公海仍算甲；没记签约负责人的按现负责人，进公海的不算；删掉的不算", async () => {
    await 造({ ownerId: 乙, pooledAt: 今 });
    await 造({ ownerId: 乙, signOwnerId: null });
    await 造({ ownerId: 乙, signOwnerId: null, pooledAt: 今 });
    await 造({ ownerId: 乙, deletedAt: 今 });
    expect(数(await 问(甲, { 负责人: "甲某" }))).toBe(1);
    expect(数(await 问(总, { 负责人: "乙某" }))).toBe(1);
  });
  it("自己建又转走、单笔不给看钱的：合计照算，那一笔金额空着并写原因", async () => {
    await 造({ ownerId: 乙, creatorId: 甲, amount: 777 });
    const d = await 问(甲, { listParts: true }, "contract_amount");
    expect(数(d)).toBe(777);
    for (const x of d.组成) { expect(x.金额).toBeNull(); expect(x.金额说明).toContain("合计里算了"); }
  });
  it("个人回顾：签约数含转走的，另说有几单看不到明细", async () => {
    await 造();
    const 走 = await 造({ ownerId: 乙 });
    const r = await 调(甲, "my_recap", { period: "this_month" });
    expect(r.summary).toContain("签了 2 单");
    expect(r.data.已转给同事的单说明).toContain("1 单已转给同事");
    expect(JSON.stringify(r)).not.toContain(走.name);
  });
  /** [数据页, 首页本月赢单, 问数] 三处的单数，看的人照自己能看的那圈 */
  const 三处 = async (谁: string) => {
    const u = { id: 谁, role: 谁 === 总 ? "ADMIN" : "SALES", name: "编", email: "", title: "" };
    const { 起, 止 } = 本月起止(今);
    const 圈 = await 以谁的身份(谁, () => 看板的人(u));
    const 页 = await 以谁的身份(谁, () => 项目一段(起, new Date(+止 - 1), "day", "CNY", 圈.谁 as string[] | undefined));
    const 卡 = await 以谁的身份(谁, async () => (await 数首页卡(u as never, 今, ["month-won"]))["month-won"]);
    return [页.合计.转订单, 卡, 数(await 问(谁))];
  };
  it.each(["在职", "停用后", "只有虚线上级"])("数据页、首页卡、问数三处同一个数：签约人%s", async (态) => {
    await 造();
    await 造({ ownerId: 乙 });
    await 造({ ownerId: 乙, pooledAt: 今 });
    if (态 === "停用后") await prisma.user.update({ where: { id: 甲 }, data: { active: false } });
    if (态 === "只有虚线上级") await prisma.entMember.update({ where: { userId: 甲 }, data: { managerId: null, dottedManagerId: 上级 } });
    忘掉企业版范围();
    expect(await 三处(上级)).toEqual([3, 3, 3]);
    if (态 === "在职") expect(await 三处(甲)).toEqual([3, 3, 3]);
  });
  it.each(["channel_ops,sales", "coach"])("别的账号（%s）问不出甲转走的单", async (岗) => {
    const 丙 = await 建人("丙某", "SALES", 岗);
    忘掉企业版范围();
    await 造({ ownerId: 乙, amount: 777 });
    const d = await 问(丙, { 负责人: "甲某" }, "contract_amount");
    expect(d.已转给同事的单说明).toBeUndefined();
  });
});
