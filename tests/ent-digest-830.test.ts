/**
 * E-1475 回 E-1463：三态与冷项目的每日汇总，北京 08:30 起发（原 08:00；夜间免打扰 08:30 才结束）。
 *   - 一处判：过了三态提醒时刻（08:29 不发、08:30 整点可发），汇总与交接挂起兜底共用
 *   - 在途：改动上线当天已在 08:00 发过的（水位 = 当天）08:30 不重发；没发过的 08:30 发、只发一次，同一天不发两次
 *   - 文案同步：设置页说明、开关表都写 08:30
 * 时钟全部注入，不写死日历日期（相对起算日加天）。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 三态夜扫 } from "@/lib/enterprise/tri-state-db";
import { 钟上三态提醒, 钟上交接挂起兜底, 过了三态提醒时刻, 三态提醒时刻, 三态提醒水位键, 交接兜底水位键 } from "@/lib/enterprise/tri-state-notice";
import { 默认组织规则, 默认三态规则 } from "@/lib/project/org-rules";
import { setSetting, getSetting, invalidateSettingsCache } from "@/lib/settings";
import { 加天 } from "@/lib/enterprise/tri-state";
import { beijingDay } from "@/lib/business-clock";
import { 等通知推完 } from "@/lib/enterprise/notify";

// 起算日从固定毫秒常量推出，不写日历日期
const 固定毫秒 = 1_760_000_000_000;
const 起 = beijingDay(new Date(固定毫秒));
const 日 = (n: number) => 加天(起, n);
const 钟 = (n: number, hm: string) => new Date(`${日(n)}T${hm}:00+08:00`);

const 人 = {} as Record<"乙" | "甲", string>;
const 三态通知数 = async (u: string) => (await prisma.entNotice.findMany({ where: { userId: u }, select: { dedupeKey: true } })).filter((x) => x.dedupeKey.startsWith("tri-daily:")).length;

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  for (const k of ["乙", "甲"] as const) 人[k] = (await prisma.user.create({ data: { email: k, name: k, title: "", role: "SALES", password: "x" } })).id;
  await prisma.entMember.createMany({
    data: [
      { userId: 人.乙, bizRole: "sales", line: "内贸", managerId: 人.甲 },
      { userId: 人.甲, bizRole: "sales_mgr", line: "内贸" },
    ],
  });
  await prisma.customer.create({ data: { name: "客户甲", phone: "13800000001", salesOwnerId: 人.乙, createdAt: new Date(Date.parse(`${起}T10:00:00+08:00`) - 30 * 86_400_000) } });
  await setSetting("business", { projectMode: true });
  await setSetting("orgRules", { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: 起 }, 三态: { ...默认三态规则, 开: true } });
});
afterEach(async () => {
  await 等通知推完();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("每日汇总 08:30 起发", () => {
  it("时刻常量 = 08:30；08:29 不算过、08:30 整点算可发（免打扰边界）", () => {
    expect(三态提醒时刻).toEqual({ 时: 8, 分: 30 });
    expect(过了三态提醒时刻(钟(90, "08:29"))).toBe(false);
    expect(过了三态提醒时刻(钟(90, "08:30"))).toBe(true);
    expect(过了三态提醒时刻(钟(90, "08:00"))).toBe(false);
  });

  it("第 90 天：08:00 / 08:29 不发，08:30 发一条，同一天再跑不发第二条", async () => {
    await 三态夜扫(钟(90, "00:10"));
    expect(await 钟上三态提醒(钟(90, "08:00"))).toBeNull();
    expect(await 钟上三态提醒(钟(90, "08:29"))).toBeNull();
    expect(await 三态通知数(人.乙)).toBe(0);
    expect(await 钟上三态提醒(钟(90, "08:30"))).toMatchObject({ 客户: 1 });
    expect(await 钟上三态提醒(钟(90, "08:31"))).toBeNull();
    expect(await 钟上三态提醒(钟(90, "15:00"))).toBeNull();
    expect(await 三态通知数(人.乙)).toBe(1);
  });

  it("在途：上线当天 08:00 已发过（水位 = 当天）→ 08:30 不重发；没发过 → 08:30 才发；隔天照常", async () => {
    await 三态夜扫(钟(90, "00:10"));
    await setSetting(三态提醒水位键, 日(90));
    expect(await 钟上三态提醒(钟(90, "08:30"))).toBeNull();
    expect(await 三态通知数(人.乙)).toBe(0);
    await 三态夜扫(钟(97, "00:10"));
    expect(await 钟上三态提醒(钟(97, "08:15"))).toBeNull();
    expect(await 钟上三态提醒(钟(97, "08:30"))).toMatchObject({ 客户: 1 });
    expect(await getSetting<string>(三态提醒水位键)).toBe(日(97));
  });

  it("交接挂起兜底和汇总同一个时刻：08:29 不跑，08:30 跑", async () => {
    expect(await 钟上交接挂起兜底(钟(90, "08:29"))).toBeNull();
    expect(await getSetting<string>(交接兜底水位键)).toBeFalsy();
    expect(await 钟上交接挂起兜底(钟(90, "08:30"))).not.toBeNull();
    expect(await getSetting<string>(交接兜底水位键)).toBe(日(90));
  });
});

describe("文案同步", () => {
  const 读 = (p: string) => readFileSync(path.join(__dirname, "..", p), "utf8");
  it("设置页说明、开关表都写 08:30，不再留「每天 08:00」提醒", () => {
    const 设置页 = 读("src/app/(app)/settings/RecycleTab.tsx");
    expect(设置页).toContain("每天 08:30（北京时间）起");
    expect(设置页).toContain("过了 08:30 才打开的当天就发第一遍");
    expect(设置页).not.toContain("08:00");
    expect(读("src/lib/enterprise/switch-table.ts")).toContain("每天 08:30 给负责人和上级发提醒");
    expect(读("src/lib/enterprise/switch-table.ts"), "T-0673：待认领提醒说明写 08:30").toContain("每天 08:30（北京时间）起的汇总提醒里");
    expect(读("src/lib/enterprise/objection-judge.ts"), "T-0673：特殊裁定月通知用早间提醒时刻").toContain("过了早间提醒时刻(现在)");
  });
});
