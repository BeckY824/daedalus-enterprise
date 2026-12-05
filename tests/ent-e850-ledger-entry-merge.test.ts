/**
 * E-850 审查必改：撞号台账「结果更新」（出口 C 新建线索、写进现有项目、没建）不带入口，要并进建档向导那一行，不另起一行：
 *   向导查号码撞上（拦截、entry=建档向导）→ 出口 C 新建线索（无入口）→ 10 分钟内只一行、entry 仍是建档向导、result=新建线索、不计预警；
 *   对照：「拦截」类（首页「+」查重）不带入口仍不并进向导那一行；带入口的写入先找同入口的行，不把别的入口的行升级。数据全是编造的。
 */
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (f: unknown) => f }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));

import { resetDb } from "./reset";
import { prisma } from "@/lib/prisma";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 号码撞上, 入口建档向导 } from "@/lib/enterprise/dupe-ledger";
import { 验号码 } from "@/lib/enterprise/contact-format";

let 录入人 = "";
let 负责人 = "";
const 号 = () => {
  const r = 验号码("手机号", "13800138000");
  if (!r.ok) throw new Error("号码验不过");
  return r as never;
};

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  await setSetting(规则.按组织看客户.key, true);
  负责人 = (await prisma.user.create({ data: { id: "own1", email: "own1@x.test", name: "小甲", title: "", role: "SALES", password: "x" } })).id;
  录入人 = (await prisma.user.create({ data: { id: "rec1", email: "rec1@x.test", name: "小乙", title: "", role: "SALES", password: "x" } })).id;
  await prisma.entMember.createMany({ data: [{ userId: 负责人, bizRole: "sales", line: "内贸" }, { userId: 录入人, bizRole: "marketing_mgr" }] });
  await prisma.customer.create({ data: { name: "编的客户甲", phone: "", salesOwnerId: 负责人, contacts: { create: { name: "", phone: "13800138000", isPrimary: true } } } });
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); invalidateSettingsCache(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("撞号台账：结果更新并进向导那一行", () => {
  it("向导查号码撞上 → 出口 C 新建线索：10 分钟内只一行、entry=建档向导、result=新建线索、不计预警", async () => {
    await 号码撞上(录入人, null, 号(), "拦截", 入口建档向导);
    await 号码撞上(录入人, null, 号(), "新建线索");
    const 行们 = await prisma.entDupeHit.findMany({ where: { userId: 录入人 } });
    expect(行们).toHaveLength(1);
    expect(行们[0]).toMatchObject({ entry: 入口建档向导, result: "新建线索", warnTier: 0 });
  });

  it("写进现有项目、没人接同样并进向导行", async () => {
    await 号码撞上(录入人, null, 号(), "拦截", 入口建档向导);
    await 号码撞上(录入人, null, 号(), "写进现有项目");
    const 行们 = await prisma.entDupeHit.findMany({ where: { userId: 录入人 } });
    expect(行们).toHaveLength(1);
    expect(行们[0]).toMatchObject({ entry: 入口建档向导, result: "写进现有项目" });
  });

  it("对照：不带入口的「拦截」（首页查重）不并进向导那一行，另起一行、entry 为空", async () => {
    await 号码撞上(录入人, null, 号(), "拦截", 入口建档向导);
    await 号码撞上(录入人, null, 号(), "拦截");
    const 行们 = await prisma.entDupeHit.findMany({ where: { userId: 录入人 }, orderBy: { createdAt: "asc" } });
    expect(行们.map((r) => r.entry)).toEqual([入口建档向导, null]);
  });

  it("向导 → 首页 → 向导：第二次向导写入并回第一行，不升级首页那一行", async () => {
    await 号码撞上(录入人, null, 号(), "拦截", 入口建档向导);
    await 号码撞上(录入人, null, 号(), "拦截");
    await 号码撞上(录入人, null, 号(), "拦截", 入口建档向导);
    const 行们 = await prisma.entDupeHit.findMany({ where: { userId: 录入人 }, orderBy: { createdAt: "asc" } });
    expect(行们.map((r) => r.entry)).toEqual([入口建档向导, null]);
  });
});
