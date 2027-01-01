/** 超时提醒正文里的「起算」写钟真正开始走的那一刻（按人停表开着时）。星期按固定注入的时钟往后找，人名、项目全是编的 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 写能力开关 } from "@/lib/capability-store";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 北京日, 是工作日, 下一天, 刷新公司自定日, 设公司自定日, 设免打扰 } from "@/lib/biz-core/cn-workday";
import { 设停表开关, 存停表设置, 真日历 } from "@/lib/enterprise/stop-clock-settings";
import { 超时转扫一遍, 超时转生效key } from "@/lib/enterprise/reply-overdue";
import { 记转让 } from "@/lib/biz-core/owner-trace-write";
import { 手动转让痕 } from "@/lib/project-core/transfer-log-text";
import { 北京时刻 } from "./helpers/beijing-date";

const 基准 = new Date("2001-03-01T00:00:00+08:00");
const 分 = 60_000;
let 五 = "";
const 时 = (d: string, hm: string) => 北京时刻(`${d} ${hm}`);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(基准);
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  设公司自定日([]);
  设免打扰({ 起: 22, 止: 8.5 }, undefined);
  await setSetting("business", { projectMode: true });
  await 写能力开关("receive-calendar", true);
  invalidateSettingsCache();
  await 刷新公司自定日();
  for (let i = 0; i < 400 && !五; i++) {
    const d = 北京日(new Date(基准.getTime() + i * 24 * 3600_000));
    if (new Date(`${d}T00:00:00Z`).getUTCDay() === 5 && 是工作日(d) && !是工作日(下一天(d)) && 真日历().日类型(下一天(d)) === "周末") 五 = d;
  }
  忘掉企业版范围();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); 忘掉企业版范围(); });

async function 发一条(周末收: boolean, 分来: Date, 扫于: Date) {
  const 开 = new Date(分来.getTime() - 24 * 3600_000);
  vi.setSystemTime(开);
  await setSetting(超时转生效key, 开.toISOString());
  await 设停表开关(true, 开);
  for (const [id, bizRole] of [["sw_sales", "sales"], ["sw_admin", "admin"]] as const) {
    await prisma.user.create({ data: { id, name: `名${id}`, email: `${id}@t`, password: "x", title: "", role: "SALES" } });
    await prisma.entMember.create({ data: { userId: id, bizRole } });
  }
  await 存停表设置("sw_sales", { 周末: 周末收 }, 开);
  const c = await prisma.customer.create({ data: { name: "编造客户", phone: "13900000031", salesOwnerId: "sw_sales" } });
  const p = await prisma.project.create({ data: { name: "编造线索", customerId: c.id, ownerId: "sw_sales", creatorId: "sw_admin", phase: "线索", node: "潜客培育", createdAt: 分来 } });
  await prisma.$transaction((tx) => 记转让(tx, p, "sw_admin", "sw_admin", "sw_sales", "transfer", 手动转让痕, 分来));
  忘掉企业版范围();
  vi.setSystemTime(扫于);
  await 超时转扫一遍(扫于);
  return (await prisma.entNotice.findFirst({ where: { userId: "sw_sales", title: { startsWith: "超时未跟进" } } }))?.body;
}

describe("超时提醒正文的起算时刻", () => {
  it("周末分来、开着周末接收：写分来那一刻", async () => {
    const 六 = 下一天(五);
    const 文 = await 发一条(true, 时(六, "17:06"), new Date(时(六, "17:06").getTime() + 31 * 分));
    expect(文).toContain(`（${六.slice(5)} 17:06 起算）`);
  });
  it("周末分来、没开：写下一个工作日 08:30", async () => {
    const 六 = 下一天(五);
    let 下 = 下一天(六);
    while (!是工作日(下)) 下 = 下一天(下);
    const 文 = await 发一条(false, 时(六, "17:06"), 时(下, "09:01"));
    expect(文).toContain(`（${下.slice(5)} 08:30 起算）`);
  });
  it("夜里分来：写当天 08:30", async () => {
    const 文 = await 发一条(true, 时(五, "23:00"), 时(下一天(五), "09:01"));
    expect(文).toContain(`（${下一天(五).slice(5)} 08:30 起算）`);
  });
});
