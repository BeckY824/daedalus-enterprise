/** T-1054：界面上回避期的天数跟「冷却天数」设置走。默认 90 字样照旧、设 30 写 30、永久不写天数 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 as 开关 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 权限组织 } from "@/lib/enterprise/org";
import { 无负责人占位Id } from "@/lib/no-owner-db";
import { 冷却设置键 } from "@/lib/enterprise/return-cooldown";
import { 读冷却天数 } from "@/lib/enterprise/return-cooldown-setting";
import { 回避说明, 回海文字 } from "@/lib/enterprise/tri-state-notice";
import { 领回避话们 } from "@/lib/enterprise/pool-say";
import { 冷却内容不显示 } from "@/lib/enterprise/cooldown-talk-hide";
import { 领取公海项目 } from "@/lib/project/db";
import { 读删除设定 } from "@/app/(app)/delete-requests/setting";
import { 写能力开关, 载入能力开关 } from "@/lib/capability-store";
import { 能力表 } from "@/lib/capability";
import { 问申请删除 } from "@/components/DeleteAsk";

const 现在 = 1_800_000_000_000;
const 一天 = 86_400_000;
type 人 = { id: string; role: string; name: string };
let 管理员: 人, 销售: 人;
const 造人 = async (key: string, role: string, bizRole: string, line: string | null): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `名-${key}`, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line } });
  return { id: u.id, role, name: u.name };
};

/** 销售放回公海的客户（1 天前），名下挂一个别人放回的公海项目 */
const 放回过的客户 = async () => {
  const c = await prisma.customer.create({ data: { name: "公海客户甲", phone: "", salesOwnerId: await 无负责人占位Id(prisma), poolPrevOwnerId: 销售.id } });
  const at = new Date(现在 - 一天);
  await prisma.customerPool.create({ data: { customerId: c.id, reason: "手动", userId: 销售.id, at } });
  await prisma.customerOwnerLog.create({ data: { customerId: c.id, userId: 销售.id, at, kind: "pool-release", fromOwnerId: 销售.id, toOwnerId: c.salesOwnerId } });
  const p = await prisma.project.create({ data: { name: "公海项目甲", customerId: c.id, ownerId: "", creatorId: 管理员.id, pooledAt: at, poolPrevOwnerId: 管理员.id } });
  return { 客户: c.id, 项目: p.id };
};

/** 领项目那句写的是还剩几天（放回已满 1 天）；三处要读库的入口，各拿一句实际给用户看的话 */
const 三句 = async () => {
  const { 客户, 项目 } = await 放回过的客户();
  const 回执 = (await 以谁的身份(销售.id, () => 领回避话们([客户], 销售.id)))[客户];
  const 领 = await 以谁的身份(销售.id, () => 领取公海项目(销售 as never, 项目));
  const 设定 = await 以谁的身份(管理员.id, async () => 读删除设定(管理员 as never, await 权限组织()));
  let 删 = "";
  await 问申请删除(async (框) => { 删 = (框.后果 as { 话: string }[])[0].话; return false; },
    { 题: "申请删除", 设定: { ...设定!, 申请: async () => ({ ok: false, error: "" }) as never }, kind: "customer", ids: [客户] });
  return { 回执, 领项目: 领.ok ? "" : 领.error, 删 };
};

const 回海条 = (id: string) => ({ x: { id, name: id, shortName: null, customerNo: 1, 原负责人: "u1", 第几次: 1, bizLine: "内贸" } as never, 负责人: "u1" });
/** 回公海提醒：天数照夜间任务的读法传进去 */
const 回海句 = async (几位: number) => 回海文字("本人", Array.from({ length: 几位 }, (_, i) => 回海条(`c${i}`)), () => "甲", undefined, await 读冷却天数()).body.split("\n").at(-1);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(现在);
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管理员 = await 造人("dir", "ADMIN", "director", null);
  销售 = await 造人("ns", "SALES", "sales", "内贸");
  await setSetting("business", { projectMode: true });
  await setSetting(开关.按组织看客户.key, true);
  invalidateSettingsCache();
  await 写能力开关(能力表.删除申请, true);
  await 载入能力开关();
  忘掉企业版范围();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); invalidateSettingsCache(); });

const 设天数 = async (天: number | null) => { await setSetting(冷却设置键, { 冷却天数: 天 }); invalidateSettingsCache(); };

describe("冷却天数的字跟设置走", () => {
  it("默认 90：字样照旧；收起那一句不写天数", async () => {
    expect(await 三句()).toEqual({
      回执: "这家客户是你放回公海的，90 天内领不回来",
      领项目: "这家客户是你放回公海的，89 天内领不回来",
      删: "不想跟了请退回公海，退回后 90 天内自己领不回来；建错、重复、测试的，或实在要不到联系方式的，才申请删除",
    });
    expect(await 回海句(1)).toBe("这位你暂时看不到也领不回（进公海起 90 天内）");
    expect(await 回海句(2)).toBe("这几位你暂时看不到也领不回（进公海起 90 天内）");
    expect(回避说明(1)).toBe("这位你暂时看不到也领不回（进公海起 90 天内）");
    expect(冷却内容不显示).toBe("客户或项目已退回公海或被收回，冷却期内不显示内容");
  });
  it("设 30：都写 30 天", async () => {
    await 设天数(30);
    expect(await 三句()).toEqual({
      回执: "这家客户是你放回公海的，30 天内领不回来",
      领项目: "这家客户是你放回公海的，29 天内领不回来",
      删: "不想跟了请退回公海，退回后 30 天内自己领不回来；建错、重复、测试的，或实在要不到联系方式的，才申请删除",
    });
    expect(await 回海句(1)).toBe("这位你暂时看不到也领不回（进公海起 30 天内）");
    expect(await 回海句(2)).toBe("这几位你暂时看不到也领不回（进公海起 30 天内）");
  });
  it("永久：不写天数", async () => {
    await 设天数(null);
    expect(await 三句()).toEqual({
      回执: "这家客户是你放回公海的，领不回来",
      领项目: "这家客户是你放回公海的，领不回来",
      删: "不想跟了请退回公海，退回后自己领不回来；建错、重复、测试的，或实在要不到联系方式的，才申请删除",
    });
    expect(await 回海句(1)).toBe("这位你暂时看不到也领不回");
    expect(await 回海句(2)).toBe("这几位你暂时看不到也领不回");
  });
});
