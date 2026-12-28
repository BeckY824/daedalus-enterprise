/**
 * T-1145：分配时「指定回复时间」那格下面的灰字 —— 不填的话销售最晚什么时候要回。
 * 时刻和超时转同一套口径（首条：30 分钟提醒、90 分钟收回），时钟都是注入的。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 公司自定日key, 刷新公司自定日 } from "@/lib/enterprise/cn-workday";
import { 算分配回复提示 } from "@/lib/enterprise/assign-reply-hint";

const 京 = (s: string) => new Date(`${s.replace(" ", "T")}:00+08:00`);
let 老板 = "", 甲 = "";
const 造人 = async (email: string, name: string) => (await prisma.user.create({ data: { email, name, title: "", role: "SALES", password: "x" } })).id;
const 话 = (提醒: string, 转: string) => `不填的话，销售最晚 ${提醒} 前没回会收到提醒，${转} 还没回就转给下一位`;

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  老板 = await 造人("boss", "老板");
  甲 = await 造人("jia", "甲");
  await prisma.entMember.createMany({ data: [{ userId: 老板, bizRole: "director" }, { userId: 甲, bizRole: "sales", line: "内贸" }] });
  await setSetting("business", { projectMode: true });
  await setSetting(规则.超时自动转.key, true);
  invalidateSettingsCache();
  await 刷新公司自定日(true);
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); invalidateSettingsCache(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("分配时回复时间下面的灰字（T-1145）", () => {
  it("工作时间内分配：30 分钟提醒、90 分钟收回", async () => {
    expect(await 算分配回复提示({ ownerId: 甲, 我id: 老板 }, 京("2015-11-30 10:00"))).toBe(话("今天 10:30", "今天 11:30"));
  });

  it("夜里、周末、放假：顺到下一工作时段", async () => {
    const 算 = (t: string) => 算分配回复提示({ ownerId: 甲, 我id: 老板 }, 京(t));
    expect(await 算("2015-11-30 22:00")).toBe(话("明天（12-01）09:00", "明天（12-01）10:00"));
    expect(await 算("2015-12-05 10:00")).toBe(话("12-07（周一）09:00", "12-07（周一）10:00"));
    await setSetting(公司自定日key, [{ 日: "2015-12-07", 类型: "放假", 说明: "测试" }]);
    invalidateSettingsCache();
    await 刷新公司自定日(true);
    expect(await 算("2015-12-05 10:00")).toBe(话("12-08（周二）09:00", "12-08（周二）10:00"));
  });

  it("超时自动转关着：不出字", async () => {
    await setSetting(规则.超时自动转.key, false);
    invalidateSettingsCache();
    忘掉企业版范围();
    expect(await 算分配回复提示({ ownerId: 甲, 我id: 老板 }, 京("2015-11-30 10:00"))).toBeNull();
  });

  it("不是销售的人指定给自己：不计时，不出字；销售给自己、指定给别人照出", async () => {
    const t = 京("2015-11-30 10:00");
    expect(await 算分配回复提示({ ownerId: 老板, 我id: 老板 }, t)).toBeNull();
    expect(await 算分配回复提示({ ownerId: 甲, 我id: 甲 }, t)).toBe(话("今天 10:30", "今天 11:30"));
    expect(await 算分配回复提示({ ownerId: 甲, 我id: 老板 }, t)).toBe(话("今天 10:30", "今天 11:30"));
  });

  it("还没选接手人（含自动分配）：按默认工作时间出字，不报错", async () => {
    for (const ownerId of [undefined, null, ""]) {
      expect(await 算分配回复提示({ ownerId, 我id: 老板 }, 京("2015-11-30 10:00"))).toBe(话("今天 10:30", "今天 11:30"));
    }
  });
});
