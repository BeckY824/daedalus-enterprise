/**
 * E-1021 起算往后挪 0–9 天小表（EntCustomerStartShift）：
 * 没记录 = 与改前完全一致；days=3 时客户钟与冷项目钟同日后移 3 天；清表恢复；挪的天数封顶 31（E-1021 第二次写：暂缓结束后补天 + 抽到的 0 至 9）。
 * 日子全是固定基准 + 相对天数（基准由时间戳 0 推出，不写年份字面量），时钟一律显式传入。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 收三态客户 } from "@/lib/enterprise/tri-state-db";
import { 读冷项目 } from "@/lib/enterprise/tri-state-detail";
import { 加天, 算三态, 计时起算日, 导入豁免天数 } from "@/lib/enterprise/tri-state";
import { 读组织 } from "@/lib/enterprise/org";
import { 默认组织规则, 默认三态规则, type 组织规则 } from "@/lib/project/org-rules";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { beijingDay } from "@/lib/business-clock";

const 基 = 加天(beijingDay(new Date(0)), 40000);
const 日 = (n: number) => 加天(基, n);
const 时 = (n: number, hm = "10:00") => new Date(`${日(n)}T${hm}:00+08:00`);
const 开三态: 组织规则 = { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: 基 }, 三态: { ...默认三态规则, 开: true } };

describe("计时起算日（纯函数）", () => {
  it("没传 / 0 = 不挪；挪 3 天 = 底日 + 3；底日为空不凭空造", () => {
    expect(计时起算日({ 系统起算日: 基, 导入完成日: null })).toBe(基);
    expect(计时起算日({ 系统起算日: 基, 导入完成日: null, 起算偏移天: 0 })).toBe(基);
    expect(计时起算日({ 系统起算日: 基, 导入完成日: null, 起算偏移天: 3 })).toBe(日(3));
    expect(计时起算日({ 系统起算日: 基, 导入完成日: 日(20), 起算偏移天: 3 })).toBe(日(20 + 导入豁免天数 + 3));
    expect(计时起算日({ 导入完成日: null, 起算偏移天: 3 })).toBeNull();
  });
});

let 乙: string, 客户: string, 项目: string;
beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  乙 = (await prisma.user.create({ data: { email: "乙", name: "乙", title: "", role: "SALES", password: "x" } })).id;
  客户 = (await prisma.customer.create({ data: { name: "测试客户", phone: "13800000001", salesOwnerId: 乙, createdAt: 时(-10) } })).id;
  项目 = (await prisma.project.create({ data: { name: "线索", customerId: 客户, ownerId: 乙, creatorId: 乙, createdAt: 时(0) } })).id;
  await setSetting("orgRules", 开三态);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

const 钟 = async (现在: Date) => {
  const c = (await 收三态客户(prisma, [客户], 开三态, await 读组织(), 现在)).get(客户)!;
  const r = 算三态(c.事实, 开三态.三态, beijingDay(现在));
  if (!r.计时) throw new Error("不计时");
  return { 归零日: r.归零日, 偏移: c.事实.起算偏移天 };
};

describe("小表接进客户钟和冷项目钟", () => {
  it("无记录：客户钟归零日、冷项目天数与改前一致；有记录 3 天：两钟同日后移 3 天；清表恢复", async () => {
    const 前 = { 钟: await 钟(时(100)), 冷: await 读冷项目([项目], 时(100)) };
    expect(前.钟.归零日).toBe(基);
    expect(前.钟.偏移).toBe(0);
    expect(前.冷).toEqual({ [项目]: 100 });

    await prisma.entCustomerStartShift.create({ data: { customerId: 客户, days: 3, basis: "t" } });
    const 后 = { 钟: await 钟(时(100)), 冷: await 读冷项目([项目], 时(100)) };
    expect(后.钟.归零日).toBe(日(3));
    expect(后.冷).toEqual({ [项目]: 97 });
    // 同一客户两钟同日：客户钟起点日 = 冷项目起点日（今天 − 冷天数）
    expect(加天(beijingDay(时(100)), -后.冷[项目])).toBe(后.钟.归零日);

    await prisma.entCustomerStartShift.deleteMany({});
    expect({ 钟: await 钟(时(100)), 冷: await 读冷项目([项目], 时(100)) }).toEqual(前);
  });

  it("上限 31（E-1021 暂缓后第二次写要挪到 9 以上）：挪 12 天照 12 天算，客户钟与冷项目钟同日；库里写了更大的数也只挪 31 天", async () => {
    await prisma.entCustomerStartShift.create({ data: { customerId: 客户, days: 12, basis: "t" } });
    expect((await 钟(时(100))).归零日).toBe(日(12));
    expect((await 钟(时(100))).偏移).toBe(12);
    await prisma.entCustomerStartShift.update({ where: { customerId: 客户 }, data: { days: 40 } });
    expect((await 钟(时(100))).归零日).toBe(日(31));
  });
  it("冷项目钟同一把尺：挪 12 天，项目没动静的天数比没挪少 12 天", async () => {
    // 标冷门槛以内的天数不出现在结果里，所以取远一点的「今天」：挪 12 天后仍在门槛之外
    const 前 = (await 读冷项目([项目], 时(130)))[项目];
    await prisma.entCustomerStartShift.create({ data: { customerId: 客户, days: 12, basis: "t" } });
    const 后 = (await 读冷项目([项目], 时(130)))[项目];
    expect(前).toBe(130);
    expect(后).toBe(118);
  });
  it("挪 9 天及以下、没小表的人完全不变（9 天仍是 9 天）", async () => {
    await prisma.entCustomerStartShift.create({ data: { customerId: 客户, days: 9, basis: "t" } });
    expect((await 钟(时(100))).归零日).toBe(日(9));
  });
});

describe("带导入批次：两批导入客户，只有一批在小表里挪 3 天", () => {
  it("挪的那位客户钟与冷项目钟同日后移（含导入 +30 天）；另一批的客户钟、冷项目天数与没小表时一致", async () => {
    const 造导入客户 = async (名: string, 手机: string) => {
      const c = (await prisma.customer.create({ data: { name: 名, phone: 手机, salesOwnerId: 乙, createdAt: 时(-10) } })).id;
      const p = (await prisma.project.create({ data: { name: `${名}线索`, customerId: c, ownerId: 乙, creatorId: 乙, createdAt: 时(0) } })).id;
      const 批 = await prisma.entImportBatch.create({ data: { source: "excel", kind: "full", status: "done", createdAt: 时(0), finishedAt: 时(0) } });
      await prisma.entImportRow.create({ data: { batchId: 批.id, entity: "customer", externalId: `ext-${名}`, targetId: c, kind: "create", written: "{}" } });
      return { c, p };
    };
    const 甲批 = await 造导入客户("导入甲", "13800000011");
    const 乙批 = await 造导入客户("导入乙", "13800000012");
    const 现在 = 时(150); // 冷项目只返回满标冷（默认 90）天的；挪后 150 − 33 = 117 仍在表里，且客户钟还没到待回收
    const 读 = async (x: { c: string; p: string }) => {
      const c = (await 收三态客户(prisma, [x.c], 开三态, await 读组织(), 现在)).get(x.c)!;
      const r = 算三态(c.事实, 开三态.三态, beijingDay(现在));
      if (!r.计时) throw new Error("不计时");
      return { 归零日: r.归零日, 冷: (await 读冷项目([x.p], 现在))[x.p] };
    };
    const 前 = { 甲: await 读(甲批), 乙: await 读(乙批) };
    // 导入完成日 + 30 天 = 起算日，晚于系统起算日：归零日落在它那天
    expect(前.甲.归零日).toBe(日(导入豁免天数));
    expect(前.乙.归零日).toBe(日(导入豁免天数));

    await prisma.entCustomerStartShift.create({ data: { customerId: 甲批.c, days: 3, basis: "t" } });
    const 后 = { 甲: await 读(甲批), 乙: await 读(乙批) };
    // 挪的一批：客户钟后移 3 天，冷项目钟起点与客户钟同日（今天 − 冷天数 = 归零日）
    expect(后.甲.归零日).toBe(日(导入豁免天数 + 3));
    expect(加天(beijingDay(现在), -后.甲.冷)).toBe(后.甲.归零日);
    // 另一批不变
    expect(后.乙).toEqual(前.乙);
  });
});

