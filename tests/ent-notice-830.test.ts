/**
 * T-0672（E-1475 同口径）：扫库发上级、转让异议两类、待认领提醒，和每日汇总一样挪到北京 08:30 起发（原 08:00；夜间免打扰到 08:30 才结束）。
 *   - 一处定：早间提醒时刻（morning-notice-time.ts），四类共用；08:29 不发、08:30 整点可发
 *   - 这三类都是纯通知：计数按北京日算、没有下游截止 / 自动动作，推迟 30 分钟不改任何计时结果
 *   - 在途：上线当天 08:00 已发过的（水位 = 当天）08:30 不重发，同一天不发两次
 * 时钟全部注入，不写死日历日期（起算日从固定毫秒常量推）。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, getSetting, invalidateSettingsCache } from "@/lib/settings";
import { beijingDay } from "@/lib/business-clock";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 早间提醒时刻, 早间提醒钟点, 过了早间提醒时刻 } from "@/lib/biz-core/morning-notice-time";
import { 三态提醒时刻 } from "@/lib/enterprise/tri-state-notice";
import { 扫库发时刻, 钟上扫库检测, 扫库发水位键 } from "@/lib/enterprise/scan-notice";
import { 扫库检测开关key } from "@/lib/enterprise/scan-query";
import { 钟上待裁提醒, 钟上手工退回提醒, 待裁提醒水位键, 手工退回提醒水位键 } from "@/lib/enterprise/objection-remind";
import { 提醒时刻 as 待认领提醒时刻, 待认领提醒水位key } from "@/lib/biz-core/pending-claim-remind-core";
import { 写待认领提醒开关 } from "@/lib/biz-core/pending-claim-remind-db";
import { 钟上待认领提醒, 过了提醒时刻 } from "@/lib/enterprise/pending-claim-remind";
import { 补建批次 } from "@/lib/project-core/system-created";
import { 注入待认领起点 } from "./helpers/pending-claim-start";
import { 加天 } from "@/lib/biz-core/tri-state";

const 固定毫秒 = 1_760_000_000_000;
const 起 = beijingDay(new Date(固定毫秒));
const 日 = (n: number) => 加天(起, n);
const 钟 = (n: number, hm: string) => new Date(`${日(n)}T${hm}:00+08:00`);

const 人: Record<string, string> = {};
async function 建人(k: string, bizRole: string, managerId?: string | null) {
  人[k] = (await prisma.user.create({ data: { email: k, name: k, title: "", role: "SALES", password: "x" } })).id;
  await prisma.entMember.create({ data: { userId: 人[k], bizRole, managerId: managerId ?? null } });
}

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  注入待认领起点();
  await 建人("管理员", "director");
  await 建人("上级", "sales_mgr");
  await 建人("乙", "sales", undefined);
  await prisma.entMember.update({ where: { userId: 人["乙"] }, data: { managerId: 人["上级"] } });
});
afterEach(async () => {
  await 等通知推完();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("一处定：早间提醒时刻 = 08:30，四类共用", () => {
  it("常量与边界：08:29 不算过、08:30 整点算过", () => {
    expect(早间提醒时刻).toEqual({ 时: 8, 分: 30 });
    expect(早间提醒钟点).toBe("08:30");
    expect(过了早间提醒时刻(钟(0, "08:00"))).toBe(false);
    expect(过了早间提醒时刻(钟(0, "08:29"))).toBe(false);
    expect(过了早间提醒时刻(钟(0, "08:30"))).toBe(true);
  });
  // P-全局-21：每日汇总挪到 08:30，全站只在一处定
  it("每日汇总、扫库、待认领都引用同一个值", () => {
    expect(三态提醒时刻).toEqual(早间提醒时刻);
    expect(扫库发时刻).toBe(早间提醒钟点);
    expect(待认领提醒时刻).toEqual(早间提醒时刻);
    expect(过了提醒时刻(钟(0, "08:29"))).toBe(false);
    expect(过了提醒时刻(钟(0, "08:30"))).toBe(true);
  });
});

describe("扫库发上级：08:30 起发", () => {
  const 造触发 = async () => {
    await setSetting(扫库检测开关key, true);
    const 昨 = 日(-1);
    await prisma.entScanTrigger.create({ data: { day: 昨, userId: 人["乙"], queries: 60, hits: 50 } });
  };
  const 通知数 = (u: string) => prisma.entNotice.count({ where: { userId: u, kind: "扫库检测" } });

  it("08:00、08:29 不发，08:30 发一条，同一天再跑不发第二条", async () => {
    await 造触发();
    await setSetting("entScan4ScanDay", 日(0)); // 扫已跑过，只看发
    expect(await 钟上扫库检测(钟(0, "08:00"))).toBeNull();
    expect(await 钟上扫库检测(钟(0, "08:29"))).toBeNull();
    expect(await 通知数(人["上级"])).toBe(0);
    expect((await 钟上扫库检测(钟(0, "08:30")))?.发?.条).toBe(1);
    await 钟上扫库检测(钟(0, "09:00"));
    expect(await 通知数(人["上级"])).toBe(1);
  });

  it("在途：上线当天 08:00 已发过（水位 = 当天）→ 08:30 不重发", async () => {
    await 造触发();
    await setSetting("entScan4ScanDay", 日(0));
    await setSetting(扫库发水位键, 日(0));
    expect(await 钟上扫库检测(钟(0, "08:30"))).toBeNull();
    expect(await 通知数(人["上级"])).toBe(0);
  });
});

describe("转让异议两类提醒：08:30 起发", () => {
  let 序 = 0;
  async function 造异议(status: "待裁定" | "待手工退回", 于: Date) {
    const c = await prisma.customer.create({ data: { name: `客户${++序}`, phone: `139000${String(序).padStart(5, "0")}`, salesOwnerId: 人["乙"], followStatus: "待跟进" } });
    return prisma.entTransferObjection.create({
      data: {
        ownerLogId: `log${序}`, customerId: c.id, kind: "客户", targetKey: `customer${序}`, targetName: `对象${序}`,
        objectorUserId: 人["乙"], operatorUserId: 人["上级"], toOwnerId: 人["上级"], status, expiresAt: new Date(固定毫秒 + 400 * 86_400_000),
        reason: "我在跟", submittedAt: 于, judgedAt: status === "待手工退回" ? 于 : null, judgedById: status === "待手工退回" ? 人["管理员"] : null, judgeNote: status === "待手工退回" ? "撤回" : null,
      },
    });
  }
  const 数 = (u: string, 前缀: string) => prisma.entNotice.count({ where: { userId: u, dedupeKey: { startsWith: 前缀 } } });
  const 很早 = () => 钟(-60, "10:00"); // 满 5 / 3 个工作日以上，不依赖星期几

  it("待裁定：08:29 不发（水位也不写），08:30 发，同一天不重发", async () => {
    await 造异议("待裁定", 很早());
    expect(await 钟上待裁提醒(钟(0, "08:29"))).toBe(0);
    expect(await getSetting<string>(待裁提醒水位键)).toBeFalsy();
    expect(await 数(人["管理员"], "objection-remind:")).toBe(0);
    await 钟上待裁提醒(钟(0, "08:30"));
    expect(await 数(人["管理员"], "objection-remind:")).toBe(1);
    await 钟上待裁提醒(钟(0, "11:00"));
    expect(await 数(人["管理员"], "objection-remind:")).toBe(1);
  });

  it("待手工退回：08:29 不发，08:30 发，同一天不重发", async () => {
    await 造异议("待手工退回", 很早());
    expect(await 钟上手工退回提醒(钟(0, "08:29"))).toBe(0);
    expect(await getSetting<string>(手工退回提醒水位键)).toBeFalsy();
    await 钟上手工退回提醒(钟(0, "08:30"));
    await 钟上手工退回提醒(钟(0, "11:00"));
    expect(await 数(人["管理员"], "objection-manual-return:")).toBe(1);
  });

  it("在途：上线当天 08:00 已发过（水位 = 当天）→ 08:30 不重发", async () => {
    await 造异议("待裁定", 很早());
    await 造异议("待手工退回", 很早());
    await setSetting(待裁提醒水位键, 日(0));
    await setSetting(手工退回提醒水位键, 日(0));
    expect(await 钟上待裁提醒(钟(0, "08:30"))).toBe(0);
    expect(await 钟上手工退回提醒(钟(0, "08:30"))).toBe(0);
    expect(await 数(人["管理员"], "objection-")).toBe(0);
  });
});

describe("待认领提醒：08:30 起发", () => {
  const 开 = async () => {
    await setSetting("business", { projectMode: true });
    invalidateSettingsCache();
    await 写待认领提醒开关(true, 钟(-60, "10:00"));
    invalidateSettingsCache();
    const c = await prisma.customer.create({ data: { name: "客户待认", phone: "13900009999", salesOwnerId: 人["乙"] } });
    await prisma.project.create({
      data: { customerId: c.id, name: "项待认", phase: "线索", node: "潜客培育", ownerId: 人["乙"], creatorId: "system", importBatch: 补建批次, createdAt: 钟(-30, "10:00") },
    });
  };
  const 通知数 = () => prisma.entNotice.count({ where: { userId: 人["乙"], kind: "待认领" } });

  it("08:29 不扫（不写水位），08:30 扫并写水位", async () => {
    await 开();
    expect((await 钟上待认领提醒(钟(0, "08:29"))).通知).toBe(0);
    expect(await getSetting<string>(待认领提醒水位key)).toBeFalsy();
    await 钟上待认领提醒(钟(0, "08:30"));
    expect(await getSetting<string>(待认领提醒水位key)).toBe(日(0));
  });

  it("在途：上线当天 08:00 已扫过（水位 = 当天）→ 08:30 不重发", async () => {
    await 开();
    await setSetting(待认领提醒水位key, 日(0));
    expect((await 钟上待认领提醒(钟(0, "08:30"))).通知).toBe(0);
    expect(await 通知数()).toBe(0);
  });
});

describe("文案与注释同步", () => {
  const 读 = (p: string) => readFileSync(path.join(__dirname, "..", p), "utf8");
  it("开关表里待认领、扫库都写 08:30", () => {
    const 表 = 读("src/lib/enterprise/switch-table.ts");
    expect(表).toContain("每天北京 08:30 起发");
    expect(表).toContain("第二天早 8:30 通知其直属上级");
    expect(表).toContain("早 8:30 发");
    expect(表).not.toContain("每天北京 08:00");
  });
  it("三类代码里不再各写一份 08:00 判断；repeat-sleep 注释同步", () => {
    expect(读("src/lib/enterprise/objection-remind.ts")).not.toContain('>= "08:00"');
    expect(读("src/lib/enterprise/scan-notice.ts")).not.toContain('"08:00"');
    expect(读("src/lib/biz-core/pending-claim-remind-core.ts")).not.toContain("分: 0 }");
    expect(读("src/lib/enterprise/repeat-sleep.ts")).toContain("08:30 发提醒");
  });
});
