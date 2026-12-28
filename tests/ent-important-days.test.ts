/** 重要日子提醒（T-0754）：情况表各格 + 默认关 + 重跑不重发。日期从节假日表里挑、时钟注入，不写死日历日期 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting } from "@/lib/settings";
import { 节假日表, 是工作日, 前一天, 设公司自定日 } from "@/lib/enterprise/cn-workday";
import { 今天的事, 提醒日, 认月日, 生日月日们, 规整设置, 重要日子key, 重要日子水位key, 重要日子已发key } from "@/lib/enterprise/important-days-core";
import { 钟上重要日子提醒 } from "@/lib/enterprise/important-days";
import { 等通知推完 } from "@/lib/enterprise/notify";

const 年 = Math.max(...Object.keys(节假日表).map(Number));
const [国庆] = 节假日表[年].放假.find((x) => x[2] === "国庆节")!;
const 十点 = (日: string) => new Date(`${日}T10:00:00+08:00`);
/** 国庆提前 1 天的提醒日 */
let 提: string;

beforeAll(async () => {
  process.env.CRM_ENTERPRISE = "1";
  await resetDb();
});
afterAll(() => prisma.$disconnect());

describe("纯计算", () => {
  it("节前那天不上班：提前到之前最后一个工作日", () => {
    const 节前 = 前一天(国庆);
    设公司自定日([{ 日: 节前, 类型: "放假", 说明: "" }]);
    let 应 = 前一天(节前);
    while (!是工作日(应)) 应 = 前一天(应);
    expect(提醒日(国庆, 1)).toBe(应);
    expect(今天的事(规整设置({ 开: true }), 应).事们.map((e) => e.名)).toContain("国庆节");
    expect(今天的事(规整设置({ 开: true }), 节前).事们).toEqual([]);
    设公司自定日([]);
  });
  it("2 月 29 日平年归 28 日；月日没带年也认；认不出的跳过", () => {
    expect(生日月日们(`${年}-02-28`)).toEqual(年 % 4 === 0 ? ["02-28"] : ["02-28", "02-29"]);
    expect([认月日("3-5"), 认月日("--03-05"), 认月日("1990年3月5日"), 认月日("1990/3/5")]).toEqual(Array(4).fill("03-05"));
    expect([认月日("三月"), 认月日("13-01"), 认月日("2-30"), 认月日(""), 认月日(null)]).toEqual(Array(5).fill(null));
  });
  it("明年节假日没录：不提醒；提前天数改大、那天已过：不补", () => {
    const 末 = `${年}-12-31`;
    expect(今天的事(规整设置({ 开: true }), 是工作日(末) ? 末 : 前一天(末)).事们.filter((e) => e.类 === "节假日")).toEqual([]);
    const 三 = 规整设置({ 开: true, 节假日: { 国庆节: { 开: true, 提前: 3 } } });
    expect(今天的事(三, 提醒日(国庆, 1)).事们.filter((e) => e.名 === "国庆节").length).toBe(提醒日(国庆, 3) === 提醒日(国庆, 1) ? 1 : 0);
  });
});

describe("钟上发", () => {
  let n = 0;
  const 人 = (name: string, active = true) => prisma.user.create({ data: { name, email: `u${++n}@t.invalid`, password: "x", active } });
  const 客 = (salesOwnerId: string, 生日?: string) => prisma.customer.create({ data: { name: `客${++n}`, phone: "", salesOwnerId, ...(生日 ? { contacts: { create: { name: `联${n}`, birthday: 生日 } } } : {}) } });
  const 收 = async (userId: string) => (await prisma.entNotice.findMany({ where: { userId } })).map((x) => `${x.title}\n${x.body}`);
  beforeEach(async () => {
    提 = 提醒日(国庆, 1);
    await prisma.entNotice.deleteMany();
    await prisma.contact.deleteMany();
    await prisma.customerPool.deleteMany();
    await prisma.customer.deleteMany();
    await setSetting(重要日子水位key, "");
    await setSetting(重要日子已发key, {});
    await setSetting(重要日子key, { 开: true });
  });
  const 生 = () => `1990-${国庆.slice(5)}`; // 生日和节同一天：提醒日一样

  it("默认关 / 关着不发；早间时刻前不发", async () => {
    const 甲 = await 人("甲");
    await 客(甲.id, 生());
    await setSetting(重要日子key, null);
    expect(await 钟上重要日子提醒(十点(提))).toBe(0);
    await setSetting(重要日子key, { 开: true });
    expect(await 钟上重要日子提醒(new Date(`${提}T06:00:00+08:00`))).toBe(0);
  });
  it("两位生日 + 节前合成一条；公海、停用不发；转走的发现负责人；重跑不重发；正文不带名字", async () => {
    const [甲, 乙, 停] = [await 人("甲"), await 人("乙"), await 人("停", false)];
    await 客(甲.id, 生());
    await 客(甲.id, 生());
    const 转 = await 客(乙.id, 生());
    await prisma.customer.update({ where: { id: 转.id }, data: { salesOwnerId: 甲.id } });
    await 客(停.id, 生());
    const 海 = await 客(乙.id, 生());
    await prisma.customerPool.create({ data: { customerId: 海.id } });
    expect(await 钟上重要日子提醒(十点(提))).toBe(1);
    const [一] = await 收(甲.id);
    expect(一).toContain("国庆节、3 位联系人生日");
    expect(一).not.toMatch(/联\d|客\d/);
    expect(await 收(乙.id)).toEqual([]);
    expect(await 收(停.id)).toEqual([]);
    await 钟上重要日子提醒(十点(提));
    await setSetting(重要日子水位key, ""); // 重启 / 改设置后重跑
    await 钟上重要日子提醒(十点(提));
    expect(await prisma.entNotice.count()).toBe(1);
    await 等通知推完();
  });
  it("发过后把提前天数改小：同一件不再发", async () => {
    const 甲 = await 人("甲");
    await 客(甲.id);
    await setSetting(重要日子key, { 开: true, 节假日: { 国庆节: { 开: true, 提前: 3 } } });
    expect(await 钟上重要日子提醒(十点(提醒日(国庆, 3)))).toBeGreaterThan(0);
    const 前 = await prisma.entNotice.count({ where: { title: { contains: "国庆" } } });
    await setSetting(重要日子key, { 开: true });
    await setSetting(重要日子水位key, "");
    await 钟上重要日子提醒(十点(提));
    expect(await prisma.entNotice.count({ where: { title: { contains: "国庆" } } })).toBe(前);
    await 等通知推完();
  });
});
