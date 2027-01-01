/** T-1814 丙：接收关着的提醒。时钟注入，休息日按公司日历从固定时刻往后扫，不写死日期 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 北京日, 是工作日, 刷新公司自定日 } from "@/lib/enterprise/cn-workday";
import { 存本人接收 } from "@/lib/enterprise/receive-self";
import { 钟上接收关着提醒, 存提醒间隔, 读提醒间隔 } from "@/lib/enterprise/receive-remind";
import { 存回收上限, 记回收, 月起点 } from "@/lib/enterprise/recycle-cap";
import { setSetting } from "@/lib/settings";
import { 自动分配不参与key } from "@/lib/enterprise/lead-assign";

const 日 = 24 * 3600 * 1000;
const 起 = new Date(1_700_020_000_000); // 注入的固定时钟
/** 第 k 天北京时间 时:分 */
const 时刻 = (k: number, 时 = 9, 分 = 0) => new Date(Date.parse(`${北京日(new Date(起.getTime() + k * 日))}T00:00:00+08:00`) + (时 * 60 + 分) * 60_000);
const 工 = (k: number) => 是工作日(北京日(时刻(k)));
/** 从 k 起第一个满足条件的天 */
const 找 = (k: number, f: (i: number) => boolean) => { for (let i = k; i < k + 400; i++) if (f(i)) return i; throw new Error("找不到"); };
const 条 = (id: string) => prisma.entNotice.findMany({ where: { userId: id, kind: "接收关着" }, orderBy: { dedupeKey: "asc" } });
async function 建人(关于: Date | null = 时刻(0, 7)) {
  const id = (await prisma.user.create({ data: { email: `r-${Math.random().toString(36).slice(2)}@x.test`, name: "甲", password: "x", role: "SALES" } })).id;
  await prisma.entMember.create({ data: { userId: id, bizRole: "sales" } });
  if (关于) await 存本人接收(id, { 接收: false }, 关于);
  return id;
}

let 原企业版: string | undefined;
beforeEach(async () => { await resetDb(); await 刷新公司自定日(); 原企业版 = process.env.CRM_ENTERPRISE; process.env.CRM_ENTERPRISE = "1"; });
afterEach(() => { if (原企业版 === undefined) delete process.env.CRM_ENTERPRISE; else process.env.CRM_ENTERPRISE = 原企业版; });

describe("接收关着提醒", () => {
  it("工作日早上一条，写对停了几天；当天再跑（重启）不重发", async () => {
    const id = await 建人();
    const k = 找(3, 工);
    expect(await 钟上接收关着提醒(时刻(k))).toBe(1);
    expect(await 钟上接收关着提醒(时刻(k, 10))).toBe(0);
    expect(await 钟上接收关着提醒(时刻(k, 15))).toBe(0);
    const 们 = await 条(id);
    expect(们).toHaveLength(1);
    expect(们[0].body).toBe(`接收新线索还关着，已停 ${k} 天。轮到你的照记一条、不补。点这里打开`);
    expect(们[0].link).toBe("/settings?tab=profile");
  });
  it("休息日不发；08:30 前不扫", async () => {
    await 建人();
    expect(await 钟上接收关着提醒(时刻(找(1, (i) => !工(i))))).toBe(0);
    expect(await 钟上接收关着提醒(时刻(找(1, 工), 8, 29))).toBe(0);
    expect(await 钟上接收关着提醒(时刻(找(1, 工), 8, 30))).toBe(1);
  });
  it("每 3 天：不足 3 个自然日不发，到期日休息顺到下个工作日", async () => {
    const id = await 建人();
    expect(await 存提醒间隔(id, 3)).toBe(true);
    // 挑一个 +3 天是休息日的工作日当第一次
    const 首 = 找(1, (i) => 工(i) && !工(i + 3));
    const 发日: number[] = [];
    const 下 = 找(首 + 3, 工);
    for (let i = 首; i <= 下; i++) if (await 钟上接收关着提醒(时刻(i))) 发日.push(i);
    expect(发日).toEqual([首, 下]);
  });
  it("不提醒、早上前打开了、停用、管理员暂停、只关周末节假日：都不发", async () => {
    const 不提 = await 建人();
    await 存提醒间隔(不提, 0);
    const 开了 = await 建人();
    const 停用 = await 建人();
    const 暂停 = await 建人();
    const 周末 = await 建人(null);
    await 存本人接收(周末, { 周末假日接收: false }, 时刻(0));
    const k = 找(1, 工);
    await 存本人接收(开了, { 接收: true }, 时刻(k, 8));
    await prisma.user.update({ where: { id: 停用 }, data: { active: false } });
    await 存回收上限({ 超时: 1, 沉睡: null, 能自领公海: false }, new Date(月起点(时刻(k)).getTime() + 1000));
    await 记回收(暂停, "超时", "o1", new Date(月起点(时刻(k)).getTime() + 2000));
    expect(await 钟上接收关着提醒(时刻(k))).toBe(0);
  });
  it("管理员手拨暂停、手拨禁止、本人也关着：都不提醒", async () => {
    const 暂停 = await 建人();
    const 禁止 = await 建人();
    await setSetting(自动分配不参与key, { [暂停]: "暂停", [禁止]: "禁止" });
    expect(await 钟上接收关着提醒(时刻(找(1, 工)))).toBe(0);
  });
  it("重新关过的从头算；间隔只在关着时能改、只收 0 到 7", async () => {
    const id = await 建人();
    await 存提醒间隔(id, 7);
    const 首 = 找(1, 工);
    expect(await 钟上接收关着提醒(时刻(首))).toBe(1);
    await 存本人接收(id, { 接收: true }, 时刻(首, 10));
    expect(await 存提醒间隔(id, 2)).toBe(false);
    const 次 = 找(首 + 1, 工);
    await 存本人接收(id, { 接收: false }, 时刻(次, 7));
    expect(await 读提醒间隔(id)).toBe(7);
    expect(await 存提醒间隔(id, 8)).toBe(false);
    expect(await 钟上接收关着提醒(时刻(次))).toBe(1);
  });
});
