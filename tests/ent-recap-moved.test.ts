/** 客户转给同事后，本人记的沟通、建的客户照数，同一份造数把回顾、问数、数据页一起比（T-1507）。固定时钟，数据都是编的 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@/lib/project-core/sign-date-on", async (原) => ({ ...(await 原<object>()), 签约日期开着: () => true }));
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { getBusiness } from "@/lib/business";
import { TOOLS } from "@/lib/agent/tools";
import { runQuery, type 签约组成 } from "@/lib/agent/report-run";
import { 看板的人 } from "@/lib/project/board-member";
import { 有效沟通of } from "@/packs/board/lib/eff-talk-db";
import { 读组织 } from "@/lib/enterprise/org";
import { 北京时刻 } from "./helpers/beijing-date";

const 今 = 北京时刻("2000-05-20 10:00");
let 甲 = "", 乙 = "", 上级 = "", 总 = "", 渠A = "";
const 建人 = async (name: string, role: string, bizRole: string, managerId?: string) => {
  const u = await prisma.user.create({ data: { email: `${name}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(managerId ? { managerId } : {}) } });
  return u.id;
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


const 沟 = async (cid: string, 时: string, d: Record<string, unknown> = {}) => prisma.followUp.create({ data: { type: "PHONE", title: "", content: "和客户聊了报价和交期", customerId: cid, ownerId: 甲, occurredAt: 北京时刻(时), createdAt: 北京时刻(时), ...d } as never });
const 用户 = (谁: string) => ({ id: 谁, role: 谁 === 总 ? "ADMIN" : "SALES", name: "编", email: "", title: "" });
const 查 = async (谁: string, metric: string, from: string, to: string, 另: object = {}) => { const r = await 调(谁, "query_metric", { metric, groupBy: null, from, to, ...另 }); return { 和: r.data.rows ? 数(r.data) : r.data, 话: r.summary, d: r.data }; };
const 数页 = async (谁: string, 周数: number) => {
  const u = 用户(谁), 圈 = await 以谁的身份(谁, () => 看板的人(u));
  return 以谁的身份(谁, async () => 有效沟通of(圈.谁 as string[] | undefined, { 周数, org: await 读组织() }));
};


const 建 = async (n: string, 归 = 甲, 建的人 = 甲) => {
  const c = await prisma.customer.create({ data: { name: n, phone: "", salesOwnerId: 归, channelId: 渠A, createdAt: 今 } });
  await prisma.auditLog.create({ data: { userId: 建的人, userName: "编", action: "create", entity: "Customer", entityId: c.id, summary: "新建", at: 今 } as never });
  const p = await prisma.project.create({ data: { name: n + "项", customerId: c.id, ownerId: 归, creatorId: 总, bizLine: "内贸", phase: "线索", node: "线索推进", createdAt: 今 } as never });
  return { c, p };
};
type 位 = Awaited<ReturnType<typeof 建>>;
const 转给 = async (x: 位, 谁: string) => {
  await prisma.customer.update({ where: { id: x.c.id }, data: { salesOwnerId: 谁 } });
  await prisma.project.update({ where: { id: x.p.id }, data: { ownerId: 谁 } });
};
const 回顾 = (谁 = 甲) => 调(谁, "my_recap", { period: "this_month" });
const 周 = { from: "2000-05-15", to: "2000-05-21" };
/** 问数按销售拆后各人的数 */
const 问沟通 = async (谁: string, 另: object = {}) => {
  const d = (await 调(谁, "query_metric", { metric: "followups_count", groupBy: "sales", ...周, ...另 })).data;
  return { d, 行: Object.fromEntries(d.rows.filter((r: { value: number }) => r.value).map((r: { label: string; value: number }) => [r.label, r.value])) };
};
/** 数据页「有效沟通」这一周各人的数 */
const 页数 = async (谁: string) => {
  const r = await 数页(谁, 1);
  return Object.fromEntries(r.人们.filter((x) => x.合计.有效).map((x) => [x.名, x.合计.有效]));
};

/** 留着 1 笔、转走 2 笔、转走又转回 1 笔、进公海 1 笔 */
const 备好 = async () => {
  const 留 = await 建("留着的"), 转 = await 建("转走的甲乙丙"), 回 = await 建("转走又转回的"), 公 = await 建("进公海的");
  await 沟(留.c.id, "2000-05-19 10:00"); await 沟(转.c.id, "2000-05-19 10:00"); await 沟(转.c.id, "2000-05-19 11:00"); await 沟(回.c.id, "2000-05-19 10:00"); await 沟(公.c.id, "2000-05-19 10:00");
  await 转给(转, 乙); await 转给(回, 乙); await 转给(回, 甲);
  await prisma.customerPool.create({ data: { customerId: 公.c.id } as never });
  return { 留, 转, 回, 公 };
};

describe("客户转走后本人做过的照数", () => {
  it("回顾、问数、数据页同一个数；只报几笔几位，不带出转走的客户名", async () => {
    await 备好();
    const r = await 回顾();
    expect(r.data).toMatchObject({ 跟进笔数: 5, 跟了几位: 4 });
    expect(r.summary).toContain("5 笔记录（其中 2 笔您现在看不到明细：客户已转给同事，或放回公海还在回避期）");
    expect(r.summary).toContain("可核实本人建档 4 位（其中 1 位您现在看不到明细：");
    expect(r.data.说明).toBeUndefined();
    expect(JSON.stringify(r)).not.toContain("转走的甲乙丙");
    expect(await 页数(甲)).toEqual({ 甲某: 5 });
    const q = await 问沟通(甲);
    expect(q.行).toEqual({ 甲某: 5 });
    expect(q.d.看不到的沟通说明).toContain("有 2 笔");
    expect(JSON.stringify(q.d)).not.toContain("转走的甲乙丙");
  });
  it("没转走过：和原来一样，不多一句", async () => {
    const x = await 建("留着的");
    await 沟(x.c.id, "2000-05-19 10:00");
    const r = await 回顾();
    expect(r.summary).toContain("跟了 1 位");
    expect(JSON.stringify(r)).not.toContain("看不到明细");
    expect((await 问沟通(甲)).d.看不到的沟通说明).toBeUndefined();
  });
  it("直属上级问：下属转走的也照数；总管理本来就看得到，不写那句", async () => {
    await 备好();
    const 上 = await 问沟通(上级);
    expect(上.行).toEqual({ 甲某: 5 });
    expect(上.行).toEqual(await 页数(上级));
    const 管 = await 问沟通(总);
    expect(管.行).toEqual({ 甲某: 5 });
    expect(管.d.看不到的沟通说明).toBeUndefined();
  });
  it("同事问：不多给甲看不到的那几笔", async () => {
    const { 转 } = await 备好();
    const 丙 = await 建人("丙某", "SALES", "sales");
    忘掉企业版范围();
    expect((await 问沟通(丙)).行.甲某 ?? 0).toBeLessThanOrEqual(1); // 公海里那位谁都看得到
    expect((await 问沟通(丙)).d.看不到的沟通说明).toBeUndefined();
    expect((await 回顾(乙)).data.跟进笔数).toBe(0);
    expect(转.c.id).toBeTruthy();
  });
  it("客户删掉了：建档不数；沟通三处仍是同一个数", async () => {
    const { 转 } = await 备好();
    await prisma.followUp.updateMany({ where: { customerId: 转.c.id }, data: { deletedAt: 今 } });
    await prisma.project.update({ where: { id: 转.p.id }, data: { deletedAt: 今 } });
    await prisma.customer.update({ where: { id: 转.c.id }, data: { deletedAt: 今 } });
    const r = await 回顾();
    expect(r.data.跟进笔数).toBe(3);
    expect(r.summary).toMatch(/可核实本人建档 3 位(?!（)/);
    expect(await 页数(甲)).toEqual({ 甲某: 3 });
    expect((await 问沟通(甲)).行).toEqual({ 甲某: 3 });
  });
  it("自己放回公海、还在回避期的：照数，不说成一定转给了同事", async () => {
    const x = await 建("放回公海的甲乙丙");
    await 沟(x.c.id, "2000-05-19 10:00");
    await prisma.customer.update({ where: { id: x.c.id }, data: { poolPrevOwnerId: 甲 } });
    await prisma.customerPool.create({ data: { customerId: x.c.id, userId: 甲, at: 今 } as never });
    const r = await 回顾();
    expect(r.data.跟进笔数).toBe(1);
    expect(r.summary).toContain("其中 1 笔您现在看不到明细：客户已转给同事，或放回公海还在回避期");
    expect(r.data.看不到的说明).toContain("放回公海还在回避期");
    expect(JSON.stringify(r)).not.toContain("放回公海的甲乙丙");
    expect((await 问沟通(甲)).行).toEqual({ 甲某: 1 });
  });
  it("带着客户筛选问：不补进来，另说有几笔", async () => {
    await 备好();
    const 组成 = { 总笔数: 0, 不计金额笔数: 0, 没登记签订日期: 0, 笔们: [] } as 签约组成;
    const 行 = await 以谁的身份(甲, async () => runQuery({ metric: "followups_count", groupBy: null, ...周 } as never, await getBusiness(), { name: "留着的" }, undefined, 组成));
    expect(行.reduce((s, r) => s + r.value, 0)).toBe(1);
    expect(组成.没算的已转沟通数).toBe(2);
    expect(组成.看不到的沟通数).toBeUndefined();
  });
  it("没开按组织看：本来就都看得到，数不变也不写那句", async () => {
    await setSetting("enterprise.rule.org_scope", false);
    invalidateSettingsCache(); 忘掉企业版范围();
    await 备好();
    const r = await 回顾();
    expect(r.data.跟进笔数).toBe(5);
    expect(JSON.stringify(r)).not.toContain("看不到明细");
  });
});
