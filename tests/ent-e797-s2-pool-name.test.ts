/**
 * E-797 第 2 条：客户档案「客户分配」的「公海领取」曾改叫「出公海归您（含他人分配）」，T-0304 起统一为「公海捞取」（字典用 assign 五值）；换人记录分「自己领取」/「他人分配（分配人）」；
 * 导入旧备注里「公海状态：…」标「导入时原备注」；原「老库字典项还叫旧名时读字典顺带改客户值」那一路 T-0304 起取消（数据迁移脚本统一换）
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { 领取, 分配公海 } from "@/app/(app)/customers/pool-actions";
import { 不设配额key } from "@/lib/enterprise/lead-assign";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
const 公海捞取 = "公海捞取";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 总管: 人, 甲: 人, 乙: 人, 丙: 人;
const 造人 = async (key: string, name: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(bizRole === "sales" ? { line: "内贸" } : {}) } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
let 序号 = 0;
const 客户 = async (ownerId: string, assignWay: string | null = null) =>
  (await prisma.customer.create({ data: { name: `客户${++序号}`, phone: `139${String(序号).padStart(8, "0")}`, salesOwnerId: ownerId, assignWay } })).id;
const 分配of = async (c: string) => (await prisma.customer.findUniqueOrThrow({ where: { id: c }, select: { assignWay: true } })).assignWay;

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  总管 = await 造人("dir", "总管理", "ADMIN", "director");
  甲 = await 造人("jia", "销售甲某", "SALES", "sales");
  乙 = await 造人("yi", "销售乙某", "SALES", "sales");
  丙 = await 造人("bing", "销售丙某", "SALES", "sales");
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(规则.线索分配.key, true);
  await setSetting(不设配额key, true);
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => { vi.unstubAllEnvs(); invalidateSettingsCache(); });

import { 企业字典, 可选项, 客户分配叫法, 是客户分配项 } from "@/lib/enterprise/dict";
import { 看已删 } from "@/lib/enterprise/soft-delete-core";
import { 历史负责人of } from "@/lib/owner-log-db";
import { 换负责人一句, 出公海怎么来的 } from "@/lib/owner-log";
import { 导入原备注提示of } from "@/lib/enterprise/import-remark-hint";

const 公海客户 = async (原: string | null) => {
  const c = await 客户(乙.id, 原);
  await prisma.customerPool.create({ data: { customerId: c, reason: "手动" } });
  return c;
};

describe("叫法与可选项", () => {
  it("显示文案：客户分配用 assign 五值（同序），默认叫法、可选项、是不是客户分配项都认五值", async () => {
    expect(await 客户分配叫法(2)).toBe(公海捞取);
    expect(await 可选项("assign")).toEqual(["指定分配", "自动分配", "公海捞取", "暂不分配", "个人自持"]);
    expect(await 是客户分配项(公海捞取)).toBe(true);
  });

  it("筛选：客户分配选项里选新叫法能存、客户行按新叫法查得到", async () => {
    const c = await 客户(甲.id, "个人自持");
    const 行 = await prisma.customer.update({ where: { id: c }, data: { assignWay: 公海捞取 } });
    expect(行.assignWay).toBe(公海捞取);
    expect(await prisma.customer.count({ where: { assignWay: 公海捞取 } })).toBe(1);
    expect(await prisma.customer.count({ where: { assignWay: "公海领取" } })).toBe(0);
  });
});

describe("换人记录：自己领取 / 他人分配", () => {
  it("销售自己领：记 claim，记录说「自己领取」，客户分配写新叫法", async () => {
    const c = await 公海客户("个人自持");
    expect(await 以(丙, () => 领取([c]))).toMatchObject({ ok: true, updated: 1 });
    expect(await 分配of(c)).toBe(公海捞取);
    const 记 = (await 历史负责人of(c)).filter((r) => r.kind === "claim");
    expect(记).toHaveLength(1);
    expect(记[0]).toMatchObject({ 自己领: true });
    expect(出公海怎么来的(记[0])).toBe("自己领取");
    expect(换负责人一句(记[0])).toBe("出公海归 销售丙某（自己领取）");
  });

  it("总管理分配公海：记 pool-assign，记录说「他人分配（总管理）」，客户分配同样写新叫法", async () => {
    const c = await 公海客户("指定分配");
    expect(await 以(总管, () => 分配公海([c], 丙.id))).toMatchObject({ ok: true, updated: 1 });
    expect(await 分配of(c)).toBe(公海捞取);
    const 记 = (await 历史负责人of(c)).filter((r) => r.kind === "pool-assign");
    expect(记).toHaveLength(1);
    expect(记[0]).toMatchObject({ 自己领: false });
    expect(出公海怎么来的(记[0])).toBe("他人分配（总管理）");
    expect(换负责人一句(记[0])).toBe("出公海归 销售丙某（他人分配（总管理））");
  });

  it("推不出谁操作的（老记录没有自己领这一项、操作人没了）：只写「出公海」；别的种类不管", () => {
    expect(出公海怎么来的({ kind: "claim", 操作人: "甲" })).toBe("出公海");
    expect(出公海怎么来的({ kind: "pool-assign", 操作人: null, 自己领: false })).toBe("出公海");
    expect(出公海怎么来的({ kind: "assign", 操作人: "甲", 自己领: false })).toBeNull();
    expect(换负责人一句({ at: "", 操作人: "甲", 从: "乙", 到: "丙", kind: "assign" })).toBe("甲 把负责人从 乙 换成 丙（改负责人）");
  });
});

describe("导入旧备注标「导入时原备注」", () => {
  it("备注里有「公海状态：…」一行才提示；没有、空备注不提示", () => {
    expect(导入原备注提示of("公海状态：未退回公海")).toContain("导入时原备注");
    expect(导入原备注提示of("销售：王某\n公海状态：未退回公海")).toContain("导入时原备注");
    expect(导入原备注提示of("来源：展会；公海状态：未退回公海")).toContain("导入时原备注");
    expect(导入原备注提示of("客户在公海里躺了很久")).toBeNull();
    expect(导入原备注提示of("")).toBeNull();
    expect(导入原备注提示of(null)).toBeNull();
  });
});

describe("T-0304：字典不再有 custAssign 一类，读 assign 字典不碰客户上的值", () => {
  it("读分配方式字典不改客户上的旧值（旧值由数据迁移脚本统一换）；旧值只读不转、也不再算「客户分配项」（T-0710）", async () => {
    const a = await 客户(甲.id, "公海领取"), b = await 客户(甲.id, "自持");
    await 企业字典("assign");
    expect(await 分配of(a)).toBe("公海领取");
    expect(await 分配of(b)).toBe("自持");
    expect(await 是客户分配项("公海领取")).toBe(false); // T-0710：旧三值不再放行（过渡期结束，c2 旧值 0 条）
    expect(await 是客户分配项("自持")).toBe(false);
    expect(await 是客户分配项("乱写")).toBe(false);
  });
});
