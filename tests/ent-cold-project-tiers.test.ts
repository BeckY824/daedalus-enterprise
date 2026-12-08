/**
 * 冷项目新节奏分档提醒（E-982 / E-989，开关 cold-rhythm）：21 / 28 / 35 本人 + 上级「项目即将停滞」，42 起每 7 天「项目停滞」本人 + 上级 + 总管理，43 起出三选一卡。期望值都按 cold-rhythm.ts 常量推。
 * 时间：基 = 真实 now 取整到北京当天 08:10，之后一律「基 + 天数」传给钟上那一遍，不冻结 Date、不写日历日期。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 三态夜扫 } from "@/lib/enterprise/tri-state-db";
import { 钟上三态提醒 } from "@/lib/enterprise/tri-state-notice";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { beijingDay } from "@/lib/business-clock";
import { 默认组织规则, 默认三态规则 } from "@/lib/project/org-rules";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 驻场暂缓键 } from "@/lib/enterprise/tri-state-onsite";
import { 注入授权读取, 注入开关读取, 新功能开着 } from "@/lib/capability";
import { 冷项目新节奏key } from "@/lib/enterprise/cold-rhythm";
import { 能力表 } from "@/lib/capability-data";
import { 新节奏档, 再提天, 停滞再提间隔 } from "@/lib/enterprise/cold-rhythm";
import { 冷档 } from "@/lib/enterprise/cold-project-choice";
import { 生效组织规则 } from "@/lib/project/org-rules-store";
import { 读冷项目 } from "@/lib/enterprise/tri-state-detail";

const 基 = new Date(`${beijingDay(new Date())}T08:10:00+08:00`).getTime();
const 天 = 86_400_000;
const 过 = (n: number) => new Date(基 + n * 天);

const 人 = {} as Record<"乙" | "甲" | "总内" | "系", string>;
let 客户: string, 项目: string;
const 当天汇总 = (u: string, n: number) => prisma.entNotice.findMany({ where: { userId: u, dedupeKey: `tri-daily:${beijingDay(过(n))}` } });
const 冷行 = async (u: string, n: number) => (await 当天汇总(u, n)).map((x) => x.body).join("\n").split("\n").filter((l) => l.includes("冷项目"));
/** 过到第 n 天：客户前一天有一条挂客户（不挂项目）的沟通保持活跃，00:05 夜扫、08:10 钟上汇总 */
async function 跑(n: number) {
  await prisma.followUp.create({ data: { customerId: 客户, ownerId: 人.乙, type: "PHONE", title: "", content: "客户沟通", status: "已完成", occurredAt: 过(n - 1), createdAt: 过(n - 1) } });
  await 三态夜扫(new Date(过(n).getTime() - 8 * 3600_000));
  await 钟上三态提醒(过(n));
  await 等通知推完();
}

const 还原: (() => void)[] = [];
const 授权 = (试验田: boolean, 启用功能: string[] = []) => 注入授权读取(() => ({
  状态: "有效",
  授权: { 版本: 1, 客户: "测试", 席位: null, 到期: null, 点数月额: null, 点数只记账: true, 启用功能, 试验田, 签发时间: new Date().toISOString() },
}));
/** 开：试验田授权 + cold-rhythm 显式 true；关：不注入（现状模式） */
const 开 = (值: boolean | undefined = true) => { 还原.push(授权(true)); 还原.push(注入开关读取((k) => (k === 冷项目新节奏key ? 值 : undefined))); };
const 档 = 新节奏档;
const 负 = (n: number, 数 = 1) => `「客户甲」有 ${数} 个冷项目超过 ${档.标冷} 天没动静，记一条沟通或推进节点即可${n >= 档.推总管理 ? "（项目停滞）" : "（项目即将停滞）"}`;
const 上 = (n: number) => `「客户甲」有 1 个冷项目超过 ${档.抄上级} 天没动静（${n >= 档.推总管理 ? "项目停滞" : "项目即将停滞"}，抄送你），负责人 乙`;
const 总 = `「客户甲」有 1 个冷项目超过 ${档.推总管理} 天没动静（项目停滞，需裁决），负责人 乙`;

beforeEach(async () => {
  开();
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  for (const k of ["乙", "甲", "总内", "系"] as const) 人[k] = (await prisma.user.create({ data: { email: k, name: k, title: "", role: "SALES", password: "x" } })).id;
  await prisma.entMember.createMany({
    data: [
      { userId: 人.乙, bizRole: "sales", line: "内贸", managerId: 人.甲 },
      { userId: 人.甲, bizRole: "sales_mgr", line: "内贸" },
      { userId: 人.总内, bizRole: "director", line: "内贸" },
      { userId: 人.系, bizRole: "director" },
    ],
  });
  客户 = (await prisma.customer.create({ data: { name: "客户甲", phone: "13800000001", salesOwnerId: 人.乙, createdAt: 过(-1) } })).id;
  项目 = (await prisma.project.create({ data: { name: "线索", customerId: 客户, ownerId: 人.乙, creatorId: 人.乙, createdAt: 过(0) } })).id;
  await setSetting("business", { projectMode: true });
  await setSetting("orgRules", { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: beijingDay(过(-1)) }, 三态: { ...默认三态规则, 开: true } });
});
afterEach(async () => {
  await 等通知推完();
  while (还原.length) 还原.pop()!();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("冷项目新节奏分档提醒（开关开）", () => {
  it("第 20 天：谁也不发", async () => {
    await 跑(档.标冷 - 1);
    for (const u of [人.乙, 人.甲, 人.总内]) expect(await 冷行(u, 档.标冷 - 1)).toEqual([]);
  });

  it.each(再提天)("第 %i 天（含端点）：本人 + 直属上级收「项目即将停滞」，总管理不收", async (n) => {
    await 跑(n);
    expect(await 冷行(人.乙, n)).toEqual([负(n)]);
    expect(await 冷行(人.甲, n)).toEqual([上(n)]);
    expect(await 冷行(人.总内, n)).toEqual([]);
  });

  it("再提天之间的日子（22、29）不发", async () => {
    for (const n of [再提天[0] + 1, 再提天[1] + 1]) { await 跑(n); expect(await 冷行(人.乙, n)).toEqual([]); expect(await 冷行(人.甲, n)).toEqual([]); }
  });

  it("第 42 天起：「项目停滞」本人 + 上级 + 总管理；之后每 7 天再提，中间天不发", async () => {
    const 提 = 档.推总管理;
    await 跑(提);
    expect(await 冷行(人.乙, 提)).toEqual([负(提)]);
    expect(await 冷行(人.甲, 提)).toEqual([上(提)]);
    expect(await 冷行(人.总内, 提)).toEqual([总]);
    await 跑(提 + 1);
    for (const u of [人.乙, 人.甲, 人.总内]) expect((await 冷行(u, 提 + 1)).filter((l) => !l.includes("需你处理"))).toEqual([]); // 43 天本人改收待选行
  });

  it("第 49 天（42 + 7）再提一次：总管理照收", async () => {
    const n = 档.推总管理 + 停滞再提间隔;
    await 跑(n);
    expect(await 冷行(人.总内, n)).toEqual([总]);
    expect(await 冷行(人.甲, n)).toEqual([上(n)]);
  });

  it("三选一档（43）当天：本人不再收标冷行（改收待选），总管理不收", async () => {
    await 跑(档.三选一);
    expect(await 冷行(人.总内, 档.三选一)).toEqual([]);
    expect((await 冷行(人.乙, 档.三选一)).filter((l) => !l.includes("需你处理"))).toEqual([]);
  });

  it("同一天再跑一遍不重发（一人一天一条）", async () => {
    await 跑(档.标冷);
    await setSetting("entTriNoticeDay", "");
    await 钟上三态提醒(过(档.标冷));
    await 等通知推完();
    expect(await 当天汇总(人.甲, 档.标冷)).toHaveLength(1);
  });

  it("清冷后不发：第 20 天挂项目的沟通，第 21 天起算 1 天", async () => {
    await prisma.followUp.create({ data: { customerId: 客户, ownerId: 人.乙, type: "PHONE", title: "", content: "跟进项目", status: "已完成", occurredAt: 过(档.标冷 - 1), createdAt: 过(档.标冷 - 1), projectNode: { create: { projectId: 项目, node: "初步接触" } } } });
    await 跑(档.标冷);
    expect(await 冷行(人.乙, 档.标冷)).toEqual([]);
    expect(await 冷行(人.甲, 档.标冷)).toEqual([]);
  });

  it("补录旧沟通（沟通日期早、写入时间晚）不清冷：照发", async () => {
    await prisma.followUp.create({ data: { customerId: 客户, ownerId: 人.乙, type: "PHONE", title: "", content: "补录", status: "已完成", occurredAt: 过(3), createdAt: 过(档.标冷 - 1), projectNode: { create: { projectId: 项目, node: "初步接触" } } } });
    await 跑(档.标冷);
    expect(await 冷行(人.甲, 档.标冷)).toEqual([上(档.标冷)]);
  });

  it("同一客户两个冷项目合一行", async () => {
    await prisma.project.create({ data: { name: "线索二", customerId: 客户, ownerId: 人.乙, creatorId: 人.乙, createdAt: 过(0) } });
    await 跑(档.标冷);
    expect(await 冷行(人.乙, 档.标冷)).toEqual([负(档.标冷, 2)]);
  });

  it("负责人停用：负责人不发，上级照发（代管行 + 不重复抄送）", async () => {
    await prisma.user.update({ where: { id: 人.乙 }, data: { active: false } });
    await 跑(档.标冷);
    expect(await 冷行(人.乙, 档.标冷)).toEqual([]);
    expect(await 冷行(人.甲, 档.标冷)).toEqual([`「客户甲」有 1 个冷项目超过 ${档.标冷} 天没动静，负责人 乙，请安排项目转让`]);
  });

  it("负责人没有直属上级（上级 = 总管）：42 天该人收上级行 + 总管行各 1 条", async () => {
    await prisma.entMember.update({ where: { userId: 人.乙 }, data: { managerId: null } });
    await 跑(档.推总管理);
    expect((await 冷行(人.总内, 档.推总管理)).sort()).toEqual([上(档.推总管理), 总].sort());
  });

  it("驻场暂缓：负责人暂缓中第 21 天不出任何行；暂缓结束当天照出", async () => {
    await setSetting(驻场暂缓键, { 当前: { userId: 人.乙, 起日: beijingDay(过(10)), 到期日: beijingDay(过(再提天[1])), 发起人Id: 人.系, 撤销日: null, 续了几次: 0, 到期已提醒: false, 免已定: true, 不受影响ids: [] }, 历史: [] });
    invalidateSettingsCache();
    await 跑(再提天[0]);
    for (const u of [人.甲, 人.乙, 人.总内]) expect(await 冷行(u, 再提天[0])).toEqual([]);
    await 跑(再提天[1]);
    expect(await 冷行(人.甲, 再提天[1])).toEqual([上(再提天[1])]);
  });
});

describe("冷项目新节奏分档提醒（开关关 / 授权不含）", () => {
  it("开关关（设 false）：不出任何冷项目行，标冷天数照组织规则", async () => {
    while (还原.length) 还原.pop()!();
    开(false);
    for (const n of [档.标冷, 档.推总管理, 默认三态规则.冷项目.标冷]) {
      await 跑(n);
      for (const u of [人.乙, 人.甲, 人.总内]) expect(await 冷行(u, n)).toEqual([]);
    }
    expect(冷档(await 生效组织规则()).标冷).toBe(默认三态规则.冷项目.标冷);
    expect((await 读冷项目([项目], 过(档.标冷)))[项目]).toBeUndefined();
    expect((await 读冷项目([项目], 过(默认三态规则.冷项目.标冷)))[项目]).toBe(默认三态规则.冷项目.标冷);
  });

  it("没注入任何授权（c2 现状）：同样全关", async () => {
    while (还原.length) 还原.pop()!();
    await 跑(档.标冷);
    for (const u of [人.乙, 人.甲, 人.总内]) expect(await 冷行(u, 档.标冷)).toEqual([]);
  });

  it("key 不在能力表：现状模式（无授权文件）下开关写 true 能打开，没设 / false 仍关", () => {
    while (还原.length) 还原.pop()!();
    还原.push(注入授权读取(() => ({ 状态: "缺失", 原因: "无" })));
    expect(Object.values(能力表)).not.toContain(冷项目新节奏key);
    还原.push(注入开关读取((k) => (k === 冷项目新节奏key ? true : undefined)));
    expect(新功能开着(冷项目新节奏key)).toBe(true);
    还原.push(注入开关读取((k) => (k === 冷项目新节奏key ? false : undefined)));
    expect(新功能开着(冷项目新节奏key)).toBe(false);
  });

  it("按授权模式授权含 * 且开关未设值：关（不再默认开）", () => {
    while (还原.length) 还原.pop()!();
    还原.push(授权(false, ["*"]));
    还原.push(注入开关读取(() => undefined));
    expect(新功能开着(冷项目新节奏key)).toBe(false);
    还原.push(注入开关读取(() => true));
    expect(新功能开着(冷项目新节奏key)).toBe(true);
  });
});
