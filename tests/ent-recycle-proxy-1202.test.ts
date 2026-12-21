/**
 * E-726（客户 12-02）：客户回收三格 21 / 42 / 1（沉睡第 21 天、即将回收第 42 天、第 43 天 00:05 进公海）。
 *   ① 即将回收提醒在第 42 天北京 08:30 前发出（E-1475 起 08:30 第一个 tick，和 08:30 同一分钟）、只发一次，收件 = 条线总管理 + 负责人 + 直属上级
 *   ② 上级代选「我还在跟」只在第 42 天开放，必须同时填有效沟通记录；不做「点一下就归零」；员工本人现行为不变
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 继续持有, 读一位三态, 能代选了 } from "@/lib/enterprise/tri-state-hold";
import { 三态夜扫 } from "@/lib/enterprise/tri-state-db";
import { 钟上三态提醒, 三态提醒时刻, 三态提醒最晚时刻 } from "@/lib/enterprise/tri-state-notice";
import { 默认发起主体, 定沟通方式 } from "@/lib/enterprise/dict";
import { 首条起键 } from "@/lib/enterprise/tri-state-quota";
import { 默认组织规则, 默认三态规则, type 组织规则 } from "@/lib/project/org-rules";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 加天 } from "@/lib/enterprise/tri-state";
import { 只看某人键 } from "@/lib/enterprise/org-core";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";

// 固定注入的起点（2000 年，date-guard 放行的反例年）；所有钟点、客户 createdAt、期望值都从它推，不取真实今天
const 起 = "2000-01-01";
const 规则: 组织规则 = { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: 起 }, 三态: { ...默认三态规则, 开: true, 内贸: { 沉睡: 21, 待回收: 42, 进公海: 1 }, 外贸: { 沉睡: 21, 待回收: 42, 进公海: 1 } } };
const 钟点 = (n: number, hm: string) => new Date(`${加天(起, n)}T${hm}:00+08:00`);

const 人 = {} as Record<"乙" | "丙" | "甲" | "总内", { id: string; name: string }>;
let 客户: string;
const 收到 = (id: string) => prisma.entNotice.findMany({ where: { userId: id, title: { contains: "客户三态提醒" } } });
const 痕 = () => prisma.entCustomerStateLog.count({ where: { customerId: 客户, via: { not: "自动" } } });

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(钟点(0, "09:00"));
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  for (const k of ["乙", "丙", "甲", "总内"] as const) {
    const u = await prisma.user.create({ data: { email: k, name: k, title: "", role: "SALES", password: "x" } });
    人[k] = { id: u.id, name: u.name };
  }
  await prisma.entMember.createMany({
    data: [
      { userId: 人.乙.id, bizRole: "sales", line: "内贸", managerId: 人.甲.id },
      { userId: 人.丙.id, bizRole: "sales", line: "内贸", managerId: 人.甲.id },
      { userId: 人.甲.id, bizRole: "sales_mgr", line: "内贸" },
      { userId: 人.总内.id, bizRole: "director", line: "内贸" },
    ],
  });
  客户 = (await prisma.customer.create({ data: { name: "客户甲", phone: "13800000001", salesOwnerId: 人.乙.id, createdAt: 钟点(-100, "09:00") } })).id;
  await setSetting("business", { projectMode: true });
  await setSetting("orgRules", 规则);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("① 即将回收提醒第 42 天 08:30 前发出、只发一次", () => {
  it("提醒时刻不晚于 08:30", () => {
    expect(三态提醒时刻.时 * 60 + 三态提醒时刻.分).toBeLessThanOrEqual(三态提醒最晚时刻.时 * 60 + 三态提醒最晚时刻.分);
    expect(三态提醒最晚时刻).toEqual({ 时: 8, 分: 30 });
  });

  it("第 42 天 00:05 夜扫进即将回收；08:29 不发，08:30 第一个 tick 就发给条线总管理、负责人、直属上级；08:31 再跑和整天重跑都不重发", async () => {
    await 三态夜扫(钟点(42, "00:05"));
    expect(await 钟上三态提醒(钟点(42, "08:29"))).toBeNull();
    expect(await 收到(人.总内.id)).toHaveLength(0);
    expect(await 钟上三态提醒(钟点(42, "08:30"))).toMatchObject({ 客户: 1 });
    for (const k of ["总内", "乙", "甲"] as const) {
      const n = await 收到(人[k].id);
      expect(n).toHaveLength(1);
      expect(n[0].title).toContain("即将回收");
      expect(n[0].createdAt.getTime()).toBeGreaterThan(0);
    }
    expect(await 收到(人.丙.id)).toHaveLength(0);
    expect(await 钟上三态提醒(钟点(42, "08:31"))).toBeNull();
    await 钟上三态提醒(钟点(42, "20:00"));
    for (const k of ["总内", "乙", "甲"] as const) expect(await 收到(人[k].id)).toHaveLength(1);
  });

  it("第 43 天 00:05 进公海（21 / 42 / 1）", async () => {
    await 三态夜扫(钟点(42, "00:05"));
    await 钟上三态提醒(钟点(42, "08:30"));
    await 三态夜扫(钟点(43, "00:05"));
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: 客户 }, select: { pool: true } })).pool).not.toBeNull();
  });
});

describe("② 上级代选只在第 42 天、必须同时填有效沟通", () => {
  const 沟通 = "电话确认客户下月要追加采购";

  it("沉睡期、第 41 天不给；第 42 天不填 / 填无效不能提交；填了才算，沟通记成一条、钟归零", async () => {
    await 三态夜扫(钟点(25, "00:05"));
    expect(await 继续持有(人.甲, 客户, null, 钟点(25, "10:00"), 沟通)).toMatchObject({ ok: false });
    await 三态夜扫(钟点(41, "00:05"));
    expect(await 继续持有(人.甲, 客户, null, 钟点(41, "10:00"), 沟通)).toMatchObject({ ok: false });
    await 三态夜扫(钟点(42, "00:05"));
    for (const 坏 of [undefined, null, "", "  ", "跟进", "收到"]) expect(await 继续持有(人.甲, 客户, null, 钟点(42, "10:00"), 坏)).toMatchObject({ ok: false });
    expect(await 痕()).toBe(0);
    expect(await prisma.followUp.count({ where: { customerId: 客户 } })).toBe(0);
    expect(await 继续持有(人.甲, 客户, null, 钟点(42, "10:00"), 沟通)).toMatchObject({ ok: true });
    expect(await prisma.followUp.count({ where: { customerId: 客户, ownerId: 人.甲.id } })).toBe(1);
    // 没有「点一下就归零」：不是靠留痕顺延，靠的是那条有效沟通；第 43 天 00:05 没进公海
    await 三态夜扫(钟点(43, "00:05"));
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: 客户 }, select: { pool: true } })).pool).toBeNull();
  });

  it("员工本人「我还在跟」现行为不变：沉睡期理由可空、不要沟通记录、顺延 30 天", async () => {
    await 三态夜扫(钟点(21, "00:05"));
    expect(await 继续持有(人.乙, 客户, null, 钟点(21, "10:00"))).toMatchObject({ ok: true });
    expect(await prisma.followUp.count({ where: { customerId: 客户 } })).toBe(0);
    expect(await prisma.entCustomerStateLog.findFirst({ where: { customerId: 客户, via: "本人" } })).toMatchObject({ holdDays: 30, reason: "我还在跟" });
  });
});

const 钟 = () => prisma.entCustomerClock.findUniqueOrThrow({ where: { customerId: 客户 } });
const 置规则 = async (继续持有: { 每次天数: number; 累计次数: number; 累计天数: number }) =>
  setSetting("orgRules", { ...规则, 三态: { ...规则.三态, 继续持有 } });

describe("③ 审查补强（E-726 第 2 单）", () => {
  const 沟通 = "电话确认客户下月要追加采购";

  it("必改 2：代选记的沟通同事务更新客户最近跟进（lastFollowAt = 那条沟通的时间）", async () => {
    await 三态夜扫(钟点(42, "00:05"));
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: 客户 } })).lastFollowAt).toBeNull();
    expect(await 继续持有(人.甲, 客户, null, 钟点(42, "10:00"), 沟通)).toMatchObject({ ok: true });
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: 客户 } })).lastFollowAt?.getTime()).toBe(钟点(42, "10:00").getTime());
  });

  it("建议 6：代选后钟上 holdCount / holdDays / holdUntil 不变（不扣额度、不顺延），留痕 holdDays 空", async () => {
    await 三态夜扫(钟点(42, "00:05"));
    const 前 = await 钟();
    expect(前).toMatchObject({ holdCount: 0, holdDays: 0, holdUntil: null });
    expect(await 继续持有(人.甲, 客户, null, 钟点(42, "10:00"), 沟通)).toMatchObject({ ok: true });
    const 后 = await 钟();
    expect({ c: 后.holdCount, d: 后.holdDays, u: 后.holdUntil }).toEqual({ c: 前.holdCount, d: 前.holdDays, u: 前.holdUntil });
    expect(await prisma.entCustomerStateLog.findFirst({ where: { customerId: 客户, via: { not: "自动" } } })).toMatchObject({ holdDays: null });
  });

  it("必改 3：负责人额度用满，第 42 天上级仍能代选（不查额度，只看代选窗口）", async () => {
    await 置规则({ 每次天数: 30, 累计次数: 1, 累计天数: 30 });
    await 三态夜扫(钟点(21, "00:05"));
    expect(await 继续持有(人.乙, 客户, null, 钟点(21, "10:00"))).toMatchObject({ ok: true }); // 负责人用掉唯一一次，三个节点往后挪 30 天：待回收第一天 = 第 72 天
    await 三态夜扫(钟点(72, "00:05"));
    const r = await 读一位三态(客户, 钟点(72, "10:00"));
    expect(r).toMatchObject({ 状态: "待回收" });
    expect(r!.继续持有.能推).toBe(false);
    expect(await 继续持有(人.乙, 客户, "还在谈", 钟点(72, "10:00"))).toMatchObject({ ok: false }); // 负责人本人被额度挡
    expect(await 继续持有(人.甲, 客户, null, 钟点(72, "10:00"), 沟通)).toMatchObject({ ok: true }); // 上级不被挡
    expect(await prisma.followUp.count({ where: { customerId: 客户, ownerId: 人.甲.id } })).toBe(1);
  });

  it("建议 4：代选沟通和自己 24 小时内上一条一字不差（重复上一条）→ 拒，写审计，不留沟通和痕；换一句话就行", async () => {
    await 三态夜扫(钟点(42, "00:05"));
    // 甲补录了一条发生在第 0 天的沟通，写入在第 41 天 20:00（补录旧沟通只把钟推到它发生那天，不会拨到第 41 天）；
    // 它是 24 小时内、和自己一字不差的「上一条」，代选再填同一段话要拒
    await prisma.followUp.create({ data: { type: "OTHER", title: "电话", content: 沟通, status: "已完成", occurredAt: 钟点(0, "09:00"), createdAt: 钟点(41, "20:00"), customerId: 客户, ownerId: 人.甲.id } });
    const r = await 继续持有(人.甲, 客户, null, 钟点(42, "10:00"), `  ${沟通} `);
    expect(r).toMatchObject({ ok: false });
    expect((r as { error: string }).error).toContain("重复上一条");
    expect(await prisma.followUp.count({ where: { customerId: 客户, ownerId: 人.甲.id } })).toBe(1);
    expect(await 痕()).toBe(0);
    expect(await prisma.auditLog.count({ where: { action: "update", entity: "Customer", entityId: 客户, summary: { contains: "代选" } } })).toBe(1);
    expect(await 继续持有(人.甲, 客户, null, 钟点(42, "10:00"), "客户确认了下月的追加采购数量")).toMatchObject({ ok: true });
    expect(await prisma.auditLog.count({ where: { action: "create", entity: "FollowUp" } })).toBe(1); // 代选成功也留审计
  });

  it("建议 5：停机跨日——第 42 天没跑，第 44 天夜扫后补发第一次提醒，当天开放代选；提醒前、第二天都不开放", async () => {
    await 三态夜扫(钟点(0, "00:05"));
    await 三态夜扫(钟点(44, "00:05"));
    expect(await 继续持有(人.甲, 客户, null, 钟点(44, "07:00"), 沟通)).toMatchObject({ ok: false }); // 提醒还没发
    expect(await 钟上三态提醒(钟点(44, "08:30"))).toMatchObject({ 客户: 1 });
    expect(await 继续持有(人.甲, 客户, null, 钟点(44, "10:00"), 沟通)).toMatchObject({ ok: true });
  });

  it("建议 5：补发那天没代选，第二天关窗（只开第一次提醒发出的那一天）", async () => {
    await 三态夜扫(钟点(0, "00:05"));
    await 三态夜扫(钟点(44, "00:05"));
    await 钟上三态提醒(钟点(44, "08:30"));
    await 三态夜扫(钟点(45, "00:05"));
    expect(await 继续持有(人.甲, 客户, null, 钟点(45, "10:00"), 沟通)).toMatchObject({ ok: false });
    expect(await 痕()).toBe(0);
  });

  it("纯函数：能代选了 = 第 42 天 或 第一次提醒就在今天（次数 1 且最近提醒日 = 今天）", async () => {
    await 三态夜扫(钟点(42, "00:05"));
    const r = (await 读一位三态(客户, 钟点(42, "10:00")))!;
    const 事实 = (次数: number, 日: string | null) => ({ 事实: { 本轮待回收提醒次数: 次数, 本轮最近待回收提醒日: 日 } }) as never;
    expect(能代选了(r, 事实(0, null), 加天(起, 42))).toBe(true); // 第 42 天
    expect(能代选了({ ...r, 第几天: 44 }, 事实(1, 加天(起, 44)), 加天(起, 44))).toBe(true);
    expect(能代选了({ ...r, 第几天: 44 }, 事实(1, 加天(起, 44)), 加天(起, 45))).toBe(false);
    expect(能代选了({ ...r, 第几天: 44 }, 事实(2, 加天(起, 44)), 加天(起, 44))).toBe(false);
  });

  it("建议 6：只读角色（销售教练）/ 设了「只看某人」的上级调代选被拒，不留沟通、不留痕", async () => {
    await 三态夜扫(钟点(42, "00:05"));
    await prisma.entMember.update({ where: { userId: 人.甲.id }, data: { bizRole: "coach" } });
    忘掉企业版范围();
    expect(await 继续持有(人.甲, 客户, null, 钟点(42, "10:00"), 沟通)).toMatchObject({ ok: false });
    await prisma.entMember.update({ where: { userId: 人.甲.id }, data: { bizRole: "sales_mgr" } });
    忘掉企业版范围();
    await prisma.setting.upsert({ where: { key: 只看某人键 }, update: { value: JSON.stringify({ [人.甲.id]: 人.丙.id }) }, create: { key: 只看某人键, value: JSON.stringify({ [人.甲.id]: 人.丙.id }) } });
    invalidateSettingsCache();
    忘掉企业版范围();
    expect(await 继续持有(人.甲, 客户, null, 钟点(42, "10:00"), 沟通)).toMatchObject({ ok: false });
    expect(await prisma.followUp.count({ where: { customerId: 客户 } })).toBe(0);
    expect(await 痕()).toBe(0);
    await prisma.setting.delete({ where: { key: 只看某人键 } });
    invalidateSettingsCache();
    忘掉企业版范围();
    expect(await 继续持有(人.甲, 客户, null, 钟点(42, "10:00"), 沟通)).toMatchObject({ ok: true }); // 对照：去掉限制就能代选，说明上面是被权限挡的
  });

  it("总控口径（M-公海-38）：负责人额度用满，第 72 天上级代选记了有效沟通 → 额度回满（次数回满、holdCount 归 0）、钟重新计时", async () => {
    await 置规则({ 每次天数: 30, 累计次数: 1, 累计天数: 30 });
    await 三态夜扫(钟点(21, "00:05"));
    expect(await 继续持有(人.乙, 客户, null, 钟点(21, "10:00"))).toMatchObject({ ok: true });
    await 三态夜扫(钟点(72, "00:05"));
    expect((await 钟()).holdCount).toBe(1);
    const 前 = (await 读一位三态(客户, 钟点(72, "10:00")))!;
    expect(前.继续持有.能推).toBe(false);
    expect(await 继续持有(人.甲, 客户, null, 钟点(72, "10:00"), 沟通)).toMatchObject({ ok: true });
    const 后 = (await 读一位三态(客户, 钟点(72, "10:30")))!;
    expect(后.继续持有.已用次数).toBe(0);
    expect(后.继续持有.剩次数).toBe(1);
    expect((await 钟()).holdCount).toBe(0);
    expect(后.状态).toBe("活跃"); // 钟从那条沟通重新计时，回到活跃、不再停在待回收
  });

  it("总控口径：上级原样抄负责人上一条沟通 → 被拒（和普通记沟通同一个判定：同客户上一条、不限作者），不留沟通、不留痕", async () => {
    await setSetting(首条起键, 钟点(-1, "00:00").toISOString());
    await 三态夜扫(钟点(42, "00:05"));
    await prisma.followUp.create({ data: { type: "OTHER", title: "电话", content: 沟通, status: "已完成", occurredAt: 钟点(0, "09:00"), createdAt: 钟点(41, "20:00"), customerId: 客户, ownerId: 人.乙.id } });
    const r = await 继续持有(人.甲, 客户, null, 钟点(42, "10:00"), 沟通);
    expect(r).toMatchObject({ ok: false });
    expect((r as { error: string }).error).toContain("重复上一条");
    expect(await prisma.followUp.count({ where: { customerId: 客户, ownerId: 人.甲.id } })).toBe(0);
    expect(await 痕()).toBe(0);
  });

  it("总控口径：代选记的沟通 method / initiator 照普通记沟通的默认值（不加选择框）", async () => {
    await 三态夜扫(钟点(42, "00:05"));
    expect(await 继续持有(人.甲, 客户, null, 钟点(42, "10:00"), 沟通)).toMatchObject({ ok: true });
    const f = await prisma.followUp.findFirstOrThrow({ where: { customerId: 客户, ownerId: 人.甲.id } });
    expect(f.initiator).toBe(默认发起主体);
    expect(f.method ?? null).toBe((await 定沟通方式(undefined, "OTHER") as { method?: string | null }).method ?? null);
  });
});
