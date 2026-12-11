/**
 * 冷项目分档提醒（M-公海-22 第 120 天抄直属上级、第 210 天推条线总管理；M-公海-26 并进每日汇总；M-公海-41 含端点）。
 * 时间：基 = 固定 epoch 毫秒常量推出的某个北京 08:10，vi.setSystemTime 钉住系统时钟，之后一律「基 + 天数」传给钟上那一遍；不写日历日期，期望值从基推算。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 三态夜扫 } from "@/lib/enterprise/tri-state-db";
import { 钟上三态提醒, 汇总文字 } from "@/lib/enterprise/tri-state-notice";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { beijingDay } from "@/lib/business-clock";
import { 默认组织规则, 默认三态规则 } from "@/lib/project/org-rules";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 冷命中, 冷项目行文字, 冷项目行排序 } from "@/lib/enterprise/cold-project-remind";
import { 驻场暂缓键 } from "@/lib/enterprise/tri-state-onsite";

const 天 = 86_400_000;
const 固定毫秒 = 1_760_000_000_000;
/** 固定常量所在北京日的 08:10 */
const 北京零点 = Math.floor((固定毫秒 + 8 * 3600_000) / 天) * 天 - 8 * 3600_000;
const 基 = 北京零点 + 8 * 3600_000 + 10 * 60_000;
const 过 = (n: number) => new Date(基 + n * 天);

const 人 = {} as Record<"乙" | "甲" | "总内" | "系", string>;
let 客户: string, 项目: string;
const 当天汇总 = (u: string, n: number) => prisma.entNotice.findMany({ where: { userId: u, dedupeKey: `tri-daily:${beijingDay(过(n))}` } });
const 冷行 = async (u: string, n: number) => (await 当天汇总(u, n)).map((x) => x.body).join("\n").split("\n").filter((l) => l.includes("冷项目"));
/** 过到第 n 天：客户前一天有一条挂客户（不挂项目）的沟通保持活跃，00:05 夜扫、08:10 钟上汇总 */
async function 跑(n: number, 隔 = 400) {
  // 隔 = 距上次扫成那天隔了几天（水位）。默认隔很久 = 当天凡到档的都提；测节奏时显式传 1（每天都扫）或 2（漏一天）
  await setSetting("entTriNoticeDay", beijingDay(过(n - 隔)));
  await prisma.followUp.create({ data: { customerId: 客户, ownerId: 人.乙, type: "PHONE", title: "", content: "客户沟通", status: "已完成", occurredAt: 过(n - 1), createdAt: 过(n - 1) } });
  await 三态夜扫(new Date(过(n).getTime() - 8 * 3600_000));
  await 钟上三态提醒(过(n));
  await 等通知推完();
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(基);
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
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("冷项目分档提醒", () => {
  it("第 119 天：谁也不发", async () => {
    await 跑(119);
    expect(await 冷行(人.甲, 119)).toEqual([]);
    expect(await 冷行(人.总内, 119)).toEqual([]);
  });

  it("第 120 天（含端点）：抄直属上级一行；负责人 90 天行今天不踩 7 天坎不收；总管理不收", async () => {
    await 跑(120);
    const 行 = await 冷行(人.甲, 120);
    expect(行).toEqual(["「客户甲」有 1 个冷项目（120 天没动静，抄送你），负责人 乙"]);
    expect(await 冷行(人.总内, 120)).toEqual([]);
    expect(await 冷行(人.乙, 120)).toEqual([]);
    expect((await 当天汇总(人.甲, 120))[0].title).toContain("1 个冷项目久没动静（抄送你）");
  });

  it("第 204 天（抄上级后第 12 周坎，未满 210）：仍只有上级，总管理不收", async () => {
    await 跑(204);
    expect(await 冷行(人.甲, 204)).toHaveLength(1);
    expect(await 冷行(人.总内, 204)).toEqual([]);
  });

  it("第 209 天（不踩任何 7 天坎、差 1 天不到 210）：总管理不收", async () => {
    await 跑(209);
    expect(await 冷行(人.总内, 209)).toEqual([]);
  });

  it("第 210 天（含端点）：条线总管理收「需裁决」一行", async () => {
    await 跑(210);
    expect(await 冷行(人.总内, 210)).toEqual(["「客户甲」有 1 个冷项目（210 天没动静，需裁决），负责人 乙"]);
    expect((await 当天汇总(人.总内, 210))[0].title).toContain("1 个冷项目需裁决");
  });

  it("天数用组织规则里的配置值：抄上级改 100，第 100 天就发", async () => {
    await setSetting("orgRules", { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: beijingDay(过(-1)) }, 三态: { ...默认三态规则, 开: true, 冷项目: { ...默认三态规则.冷项目, 抄上级: 100 } } });
    await 跑(100);
    expect(await 冷行(人.甲, 100)).toEqual(["「客户甲」有 1 个冷项目（100 天没动静，抄送你），负责人 乙"]);
  });

  it("同一天再跑一遍不重发（一人一天一条）", async () => {
    await 跑(120);
    await setSetting("entTriNoticeDay", "");
    await 钟上三态提醒(过(120));
    await 等通知推完();
    expect(await 当天汇总(人.甲, 120)).toHaveLength(1);
  });

  it("清冷后不发：第 119 天挂项目的沟通，第 120 天起算 1 天，不抄", async () => {
    await prisma.followUp.create({ data: { customerId: 客户, ownerId: 人.乙, type: "PHONE", title: "", content: "跟进项目", status: "已完成", occurredAt: 过(119), createdAt: 过(119), projectNode: { create: { projectId: 项目, node: "初步接触" } } } });
    await 跑(120);
    expect(await 冷行(人.甲, 120)).toEqual([]);
  });

  it("负责人停用：照原直属上级发（停用前的上级）", async () => {
    await prisma.user.update({ where: { id: 人.乙 }, data: { active: false } });
    await 跑(120);
    expect(await 冷行(人.甲, 120)).toEqual(["「客户甲」有 1 个冷项目（120 天没动静，抄送你），负责人 乙"]);
    expect(await 冷行(人.乙, 120)).toEqual([]);
  });

  it("负责人行：第 89 天不发，第 90 天（含端点）发", async () => {
    await 跑(89, 1);
    expect(await 冷行(人.乙, 89)).toEqual([]);
    await 跑(90, 1);
    expect(await 冷行(人.乙, 90)).toEqual(["「客户甲」有 1 个冷项目（90 天没动静），记一条沟通或推进节点即可"]);
    expect(await 冷行(人.甲, 90)).toEqual([]);
  });

  it("负责人行：天数取配置（标冷改 60，第 60 天就发，文案写 60）", async () => {
    await setSetting("orgRules", { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: beijingDay(过(-1)) }, 三态: { ...默认三态规则, 开: true, 冷项目: { ...默认三态规则.冷项目, 标冷: 60 } } });
    await 跑(60);
    expect(await 冷行(人.乙, 60)).toEqual(["「客户甲」有 1 个冷项目（60 天没动静），记一条沟通或推进节点即可"]);
  });

  it("负责人行：同一客户两个冷项目合一行", async () => {
    await prisma.project.create({ data: { name: "线索二", customerId: 客户, ownerId: 人.乙, creatorId: 人.乙, createdAt: 过(0) } });
    await 跑(90);
    expect(await 冷行(人.乙, 90)).toEqual(["「客户甲」有 2 个冷项目（最久 90 天没动静），记一条沟通或推进节点即可"]);
  });

  it("负责人行：清冷后不发（第 89 天挂项目的沟通，第 90 天起算 1 天）", async () => {
    await prisma.followUp.create({ data: { customerId: 客户, ownerId: 人.乙, type: "PHONE", title: "", content: "跟进项目", status: "已完成", occurredAt: 过(89), createdAt: 过(89), projectNode: { create: { projectId: 项目, node: "初步接触" } } } });
    await 跑(90);
    expect(await 冷行(人.乙, 90)).toEqual([]);
  });

  it("负责人行：负责人停用不发给他（上级行照旧，上级那一行已含该项目，不再多出代收行）", async () => {
    await prisma.user.update({ where: { id: 人.乙 }, data: { active: false } });
    await 跑(120);
    expect(await 冷行(人.乙, 120)).toEqual([]);
    expect(await 冷行(人.甲, 120)).toHaveLength(1);
  });

  it("负责人同时是上级：只出最高一档（第 120 天只有抄送行，没有负责人行）", async () => {
    await prisma.entMember.update({ where: { userId: 人.乙 }, data: { managerId: null } });
    await prisma.entMember.update({ where: { userId: 人.总内 }, data: { managerId: null } });
    await prisma.entMember.update({ where: { userId: 人.乙 }, data: { bizRole: "director" } });
    await 跑(210);
    const 行 = await 冷行(人.乙, 210);
    expect(行).toHaveLength(1);
    expect(行[0]).toContain("需裁决");
  });

  it("驻场暂缓：负责人暂缓中，冷项目第 120 天不出任何行；暂缓结束后照出", async () => {
    await setSetting(驻场暂缓键, { 当前: { userId: 人.乙, 起日: beijingDay(过(100)), 到期日: beijingDay(过(121)), 发起人Id: 人.系, 撤销日: null, 续了几次: 0, 到期已提醒: false, 免已定: true, 不受影响ids: [] }, 历史: [] });
    invalidateSettingsCache();
    await 跑(120);
    expect(await 冷行(人.甲, 120)).toEqual([]);
    expect(await 冷行(人.乙, 120)).toEqual([]);
    expect(await 冷行(人.总内, 120)).toEqual([]);
    await 跑(127);
    expect(await 冷行(人.甲, 127)).toEqual(["「客户甲」有 1 个冷项目（127 天没动静，抄送你），负责人 乙"]);
  });

  it("混档（第 217 天）：同一客户三个项目 → 上级行 1 个（127 天）、总管理行 1 个（217 天）、负责人行 1 个（111 天，踩 90 + 21）", async () => {
    await prisma.project.create({ data: { name: "线索二", customerId: 客户, ownerId: 人.乙, creatorId: 人.乙, createdAt: 过(0) } });
    const 三 = await prisma.project.create({ data: { name: "线索三", customerId: 客户, ownerId: 人.乙, creatorId: 人.乙, createdAt: 过(0) } });
    // 项目第 90 天挂一条沟通 → 第 217 天是 127 天；线索三第 106 天挂一条 → 111 天；线索二不动 → 217 天
    await prisma.followUp.create({ data: { customerId: 客户, ownerId: 人.乙, type: "PHONE", title: "", content: "跟进项目", status: "已完成", occurredAt: 过(90), createdAt: 过(90), projectNode: { create: { projectId: 项目, node: "初步接触" } } } });
    await prisma.followUp.create({ data: { customerId: 客户, ownerId: 人.乙, type: "PHONE", title: "", content: "跟进项目", status: "已完成", occurredAt: 过(106), createdAt: 过(106), projectNode: { create: { projectId: 三.id, node: "初步接触" } } } });
    await 跑(217, 1);
    expect(await 冷行(人.甲, 217)).toEqual(["「客户甲」有 1 个冷项目（217 天没动静，抄送你），负责人 乙"]);
    expect(await 冷行(人.总内, 217)).toEqual(["「客户甲」有 1 个冷项目（217 天没动静，需裁决），负责人 乙"]);
    expect(await 冷行(人.乙, 217)).toEqual(["「客户甲」有 1 个冷项目（217 天没动静），记一条沟通或推进节点即可"]);
  });

  it("驻场暂缓判客户负责人：项目负责人 ≠ 客户负责人，只暂缓客户负责人 → 不出任何行；只暂缓项目负责人 → 照出", async () => {
    await prisma.project.update({ where: { id: 项目 }, data: { ownerId: 人.甲 } });
    const 暂缓 = (userId: string) => setSetting(驻场暂缓键, { 当前: { userId, 起日: beijingDay(过(100)), 到期日: beijingDay(过(130)), 发起人Id: 人.系, 撤销日: null, 续了几次: 0, 到期已提醒: false, 免已定: true, 不受影响ids: [] }, 历史: [] });
    await 暂缓(人.乙);
    invalidateSettingsCache();
    await 跑(120, 1);
    for (const u of [人.甲, 人.乙, 人.总内]) expect(await 冷行(u, 120)).toEqual([]);
    await prisma.entNotice.deleteMany({});
    await setSetting("entTriNoticeDay", "");
    await 暂缓(人.甲);
    invalidateSettingsCache();
    await 跑(127, 1);
    // 项目负责人是甲（无直属上级 → 上级 = 条线总管理）：总内收抄送行（暂缓的是甲，但判的是客户负责人乙，所以照出），乙（只是客户负责人）不收
    expect(await 冷行(人.总内, 127)).toEqual(["「客户甲」有 1 个冷项目（127 天没动静，抄送你），负责人 甲"]);
    expect(await 冷行(人.乙, 127)).toEqual([]);
  });

  it("负责人没有直属上级（上级 = 总管）：同一客户 127 天 + 217 天 → 该人收上级行 1 个 + 总管行 1 个", async () => {
    await prisma.entMember.update({ where: { userId: 人.乙 }, data: { managerId: null } });
    await prisma.project.create({ data: { name: "线索二", customerId: 客户, ownerId: 人.乙, creatorId: 人.乙, createdAt: 过(0) } });
    await prisma.followUp.create({ data: { customerId: 客户, ownerId: 人.乙, type: "PHONE", title: "", content: "跟进项目", status: "已完成", occurredAt: 过(90), createdAt: 过(90), projectNode: { create: { projectId: 项目, node: "初步接触" } } } });
    await 跑(217);
    expect((await 冷行(人.总内, 217)).sort()).toEqual([
      "「客户甲」有 1 个冷项目（127 天没动静，抄送你），负责人 乙",
      "「客户甲」有 1 个冷项目（217 天没动静，需裁决），负责人 乙",
    ]);
  });

  it("负责人本人就是总管：名下 217 天 + 97 天 → 收总管行 1 个 + 负责人行 1 个（97 天那个）", async () => {
    await prisma.entMember.update({ where: { userId: 人.乙 }, data: { managerId: null, bizRole: "director" } });
    await prisma.project.create({ data: { name: "线索二", customerId: 客户, ownerId: 人.乙, creatorId: 人.乙, createdAt: 过(0) } });
    await prisma.followUp.create({ data: { customerId: 客户, ownerId: 人.乙, type: "PHONE", title: "", content: "跟进项目", status: "已完成", occurredAt: 过(120), createdAt: 过(120), projectNode: { create: { projectId: 项目, node: "初步接触" } } } });
    await 跑(217);
    expect((await 冷行(人.乙, 217)).sort()).toEqual([
      "「客户甲」有 1 个冷项目（217 天没动静，需裁决），负责人 乙",
      "「客户甲」有 1 个冷项目（97 天没动静），记一条沟通或推进节点即可",
    ]);
  });

  it("补录旧沟通（沟通日期早、写入时间晚）不清冷：第 120 天照发", async () => {
    await prisma.followUp.create({ data: { customerId: 客户, ownerId: 人.乙, type: "PHONE", title: "", content: "补录", status: "已完成", occurredAt: 过(10), createdAt: 过(119), projectNode: { create: { projectId: 项目, node: "初步接触" } } } });
    await 跑(120);
    expect(await 冷行(人.甲, 120)).toEqual(["「客户甲」有 1 个冷项目（120 天没动静，抄送你），负责人 乙"]);
  });

  describe("提醒节奏（E-907 三）：到档一次，没处理每满 7 天再提", () => {
    const 负责话 = (n: number) => `「客户甲」有 1 个冷项目（${n} 天没动静），记一条沟通或推进节点即可`;
    const 上级话 = (n: number) => `「客户甲」有 1 个冷项目（${n} 天没动静，抄送你），负责人 乙`;
    it("冷命中：到档当天、第 7 / 14 天命中，第 1–6 天不命中；漏扫补一次、同一坎不重复", () => {
      expect(冷命中(89, 90)).toBe(false);
      expect(冷命中(90, 90)).toBe(true);
      for (let d = 91; d <= 96; d++) expect(冷命中(d, 90)).toBe(false);
      expect(冷命中(97, 90)).toBe(true);
      expect(冷命中(104, 90)).toBe(true);
      // 第 97 天没扫，第 98 天隔 2 天补：补一次；第 99 天（隔 1）不再提
      expect(冷命中(98, 90, 2)).toBe(true);
      expect(冷命中(99, 90, 1)).toBe(false);
      // 第 98 天隔 2 天但中间没跨坎（96→98 之间无坎）不提
      expect(冷命中(96, 90, 2)).toBe(false);
    });

    it("负责人行：第 90 天 1 次、第 91–96 天 0 次、第 97 天 1 次", async () => {
      const 逐天: Record<number, number> = {};
      for (let n = 90; n <= 97; n++) { await 跑(n, 1); 逐天[n] = (await 冷行(人.乙, n)).filter((l) => l === 负责话(n)).length; }
      expect(逐天).toEqual({ 90: 1, 91: 0, 92: 0, 93: 0, 94: 0, 95: 0, 96: 0, 97: 1 });
    });

    it("上级行：第 120 天 1 次、第 121–126 天 0 次、第 127 天 1 次", async () => {
      const 逐天: Record<number, number> = {};
      for (let n = 120; n <= 127; n++) { await 跑(n, 1); 逐天[n] = (await 冷行(人.甲, n)).filter((l) => l === 上级话(n)).length; }
      expect(逐天).toEqual({ 120: 1, 121: 0, 122: 0, 123: 0, 124: 0, 125: 0, 126: 0, 127: 1 });
    });

    it("总管理行：第 210 天 1 次、第 211–216 天 0 次、第 217 天 1 次（抄上级那一层第 210 天起停发，只剩总管理行）", async () => {
      const 总话 = (n: number) => `「客户甲」有 1 个冷项目（${n} 天没动静，需裁决），负责人 乙`;
      const 逐天: Record<number, number> = {};
      const 上级逐天: Record<number, number> = {};
      for (let n = 210; n <= 217; n++) {
        await 跑(n, 1);
        逐天[n] = (await 冷行(人.总内, n)).filter((l) => l === 总话(n)).length;
        上级逐天[n] = (await 冷行(人.甲, n)).filter((l) => l.includes("抄送你")).length;
      }
      expect(逐天).toEqual({ 210: 1, 211: 0, 212: 0, 213: 0, 214: 0, 215: 0, 216: 0, 217: 1 });
      // 第 211 天恰是抄上级的坎（120 + 91），但已进总管理档，不再回头抄上级
      expect(上级逐天).toEqual({ 210: 0, 211: 0, 212: 0, 213: 0, 214: 0, 215: 0, 216: 0, 217: 0 });
    });

    it("北京 23:30（UTC 15:30）挂项目的沟通：按北京日算当天，第 120 天仍抄上级（不因差半天少算一天）", async () => {
      await prisma.followUp.create({ data: { customerId: 客户, ownerId: 人.乙, type: "PHONE", title: "", content: "跟进项目", status: "已完成", occurredAt: new Date(北京零点 + 15 * 3600_000 + 30 * 60_000), createdAt: new Date(北京零点 + 15 * 3600_000 + 30 * 60_000), projectNode: { create: { projectId: 项目, node: "初步接触" } } } });
      // 沟通在基准日 23:30（基准日 = 第 0 天）：第 119 天算 119 天，不抄；第 120 天算 120 天，抄（按北京日差，不按毫秒差 119.35 天取整）
      await 跑(119, 1);
      expect(await 冷行(人.甲, 119)).toEqual([]);
      await 跑(120, 1);
      expect(await 冷行(人.甲, 120)).toEqual(["「客户甲」有 1 个冷项目（120 天没动静，抄送你），负责人 乙"]);
    });

    it("处理后不再提：第 94 天记挂项目的沟通，第 97 天（原第 7 天）不再提", async () => {
      await 跑(90, 1);
      await prisma.followUp.create({ data: { customerId: 客户, ownerId: 人.乙, type: "PHONE", title: "", content: "跟进项目", status: "已完成", occurredAt: 过(94), createdAt: 过(94), projectNode: { create: { projectId: 项目, node: "初步接触" } } } });
      await 跑(97, 7);
      expect(await 冷行(人.乙, 97)).toEqual([]);
    });

    it("夜扫漏一天：第 97 天没扫，第 98 天补一条；第 99 天不重复", async () => {
      await 跑(96, 1);
      await 跑(98, 2);
      expect(await 冷行(人.乙, 98)).toEqual([负责话(98)]);
      await 跑(99, 1);
      expect(await 冷行(人.乙, 99)).toEqual([]);
    });

    it("负责人已停用：第 90 天起改发原直属上级（代收行），不发给停用账号；第 1–6 天无、第 7 天再提", async () => {
      await prisma.user.update({ where: { id: 人.乙 }, data: { active: false } });
      const 话 = (n: number) => `「客户甲」有 1 个冷项目（${n} 天没动静），负责人 乙 已停用，请安排跟进`;
      const 逐天: Record<number, number> = {};
      for (let n = 90; n <= 97; n++) {
        await 跑(n, 1);
        逐天[n] = (await 冷行(人.甲, n)).filter((l) => l === 话(n)).length;
        expect(await 冷行(人.乙, n)).toEqual([]);
        expect(await 冷行(人.总内, n)).toEqual([]);
      }
      expect(逐天).toEqual({ 90: 1, 91: 0, 92: 0, 93: 0, 94: 0, 95: 0, 96: 0, 97: 1 });
      expect((await 当天汇总(人.甲, 90))[0].title).toContain("1 个冷项目没动静（负责人已停用）");
    });

    it("负责人已停用且上级也停用 / 没有：兜到条线总管理，再没有才系统管理员，都不发给停用账号", async () => {
      await prisma.user.update({ where: { id: 人.乙 }, data: { active: false } });
      await prisma.user.update({ where: { id: 人.甲 }, data: { active: false } });
      await prisma.customer.update({ where: { id: 客户 }, data: { bizLine: "内贸" } });
      await 跑(90);
      expect(await 冷行(人.甲, 90)).toEqual([]);
      expect(await 冷行(人.乙, 90)).toEqual([]);
      expect(await 冷行(人.总内, 90)).toHaveLength(1);
      // 条线总管理也停用：系统管理员收
      await prisma.entNotice.deleteMany({});
      await prisma.user.update({ where: { id: 人.总内 }, data: { active: false } });
      await 跑(97, 7);
      expect(await 冷行(人.总内, 97)).toEqual([]);
      expect(await 冷行(人.系, 97)).toHaveLength(1);
    });

    it("同一人同一天多个项目：合成一条汇总（一人一天一条）", async () => {
      const 客户二 = (await prisma.customer.create({ data: { name: "客户乙", phone: "13800000002", salesOwnerId: 人.乙, createdAt: 过(-1) } })).id;
      await prisma.project.create({ data: { name: "线索乙", customerId: 客户二, ownerId: 人.乙, creatorId: 人.乙, createdAt: 过(0) } });
      await prisma.project.create({ data: { name: "线索二", customerId: 客户, ownerId: 人.乙, creatorId: 人.乙, createdAt: 过(0) } });
      await prisma.followUp.create({ data: { customerId: 客户二, ownerId: 人.乙, type: "PHONE", title: "", content: "客户沟通", status: "已完成", occurredAt: 过(89), createdAt: 过(89) } });
      await 跑(90, 1);
      expect(await 当天汇总(人.乙, 90)).toHaveLength(1);
      expect((await 冷行(人.乙, 90)).sort()).toEqual([
        "「客户乙」有 1 个冷项目（90 天没动静），记一条沟通或推进节点即可",
        "「客户甲」有 2 个冷项目（最久 90 天没动静），记一条沟通或推进节点即可",
      ]);
    });
  });

  describe("上线在途 / 并发（T-0060）", () => {
    /** 每个客户前一天有一条挂客户的沟通保持活跃，再 00:05 夜扫、08:10 钟上汇总 */
    async function 跑全(n: number, 客户们: string[], 隔: number) {
      await setSetting("entTriNoticeDay", beijingDay(过(n - 隔)));
      for (const c of 客户们) await prisma.followUp.create({ data: { customerId: c, ownerId: 人.乙, type: "PHONE", title: "", content: "客户沟通", status: "已完成", occurredAt: 过(n - 1), createdAt: 过(n - 1) } });
      await 三态夜扫(new Date(过(n).getTime() - 8 * 3600_000));
      await 钟上三态提醒(过(n));
      await 等通知推完();
    }
    const 总管行数 = async (n: number) => (await 冷行(人.总内, n)).filter((l) => l.includes("需裁决")).length;

    it("在途：上线那天 7 个早已超阈值的项目（水位很旧）不集中补发：上线当天最多 2 行，之后每天只出自己踩坎的 1 个", async () => {
      const 客户们: string[] = [];
      for (let k = 0; k < 7; k++) {
        const c = await prisma.customer.create({ data: { name: `在途${k}`, phone: `1390000000${k}`, salesOwnerId: 人.乙, createdAt: 过(-1 - k) } });
        await prisma.project.create({ data: { name: `在途项目${k}`, customerId: c.id, ownerId: 人.乙, creatorId: 人.乙, createdAt: 过(-k) } });
        客户们.push(c.id);
      }
      await prisma.project.delete({ where: { id: 项目 } });
      // 起算日提前，项目钟不被夹在「昨天」
      await setSetting("orgRules", { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: beijingDay(过(-30)) }, 三态: { ...默认三态规则, 开: true } });
      invalidateSettingsCache();
      await 跑全(300, 客户们, 400);
      // 水位很旧：只补「昨天漏扫」那一天（封顶 2），当天最多 2 行，不是 7 行全发
      expect(await 总管行数(300)).toBeLessThanOrEqual(2);
      expect(await 总管行数(300)).toBeGreaterThanOrEqual(1);
      for (let d = 301; d <= 306; d++) {
        await 跑全(d, 客户们, 1);
        expect(await 总管行数(d)).toBe(1);
      }
      // 水位停了 30 天后恢复：同样只出当天踩坎的，不补 30 天
      await 跑全(337, 客户们, 31);
      expect(await 总管行数(337)).toBeLessThanOrEqual(2);
    });

    it("并发：夜扫之后、汇总之前负责人记了挂项目的沟通 → 汇总按当时事实现算，不再提醒", async () => {
      await setSetting("entTriNoticeDay", beijingDay(过(119)));
      await prisma.followUp.create({ data: { customerId: 客户, ownerId: 人.乙, type: "PHONE", title: "", content: "客户沟通", status: "已完成", occurredAt: 过(119), createdAt: 过(119) } });
      await 三态夜扫(new Date(过(120).getTime() - 8 * 3600_000));
      const 早 = new Date(过(120).getTime() - 3600_000);
      await prisma.followUp.create({ data: { customerId: 客户, ownerId: 人.乙, type: "PHONE", title: "", content: "跟进项目", status: "已完成", occurredAt: 早, createdAt: 早, projectNode: { create: { projectId: 项目, node: "初步接触" } } } });
      await 钟上三态提醒(过(120));
      await 等通知推完();
      expect(await 冷行(人.甲, 120)).toEqual([]);
      expect(await 冷行(人.乙, 120)).toEqual([]);
    });

    it("并发：同一天夜扫 / 汇总重跑 + 水位被清，同一人同一天仍只有 1 条汇总、冷行不重复", async () => {
      await 跑(120);
      await 跑(120);
      await setSetting("entTriNoticeDay", "");
      await 钟上三态提醒(过(120));
      await 等通知推完();
      expect(await 当天汇总(人.甲, 120)).toHaveLength(1);
      expect(await 冷行(人.甲, 120)).toHaveLength(1);
    });
  });
  describe("汇总正文冷项目行：实际天数、按天数降序、超 30 行（只影响之后生成的正文，已发出的不补发）", () => {
    const 行 = (客户名: string, 天: number, 序: string, 数 = 1) => ({ 客户名, 负责人: "u", 数, 天, 序 });
    const 名 = (id: string) => id;
    it("天数显示：写实际天数，不写档位门槛；多个项目写最久", () => {
      expect(冷项目行文字(行("甲", 253, "a"), "总管", 名)).toBe("「甲」有 1 个冷项目（253 天没动静，需裁决），负责人 u");
      expect(冷项目行文字(行("甲", 130, "a", 3), "负责", 名)).toBe("「甲」有 3 个冷项目（最久 130 天没动静），记一条沟通或推进节点即可");
    });
    it("排序：天数降序、同天数按序（项目 id）稳定，跨档混排", () => {
      const 入 = [{ 行: 行("丙", 100, "c") }, { 行: 行("甲", 300, "z") }, { 行: 行("乙", 100, "b") }, { 行: 行("丁", 250, "a") }];
      expect(冷项目行排序(入).map((x) => x.行.客户名)).toEqual(["甲", "丁", "乙", "丙"]);
      expect(冷项目行排序([...入].reverse()).map((x) => x.行.客户名)).toEqual(["甲", "丁", "乙", "丙"]);
    });
    it("超 30 行：前 30 行是天数最大的，末尾「另有 N 行」", () => {
      const 收 = { 负责: Array.from({ length: 35 }, (_, i) => 行(`客${i}`, 90 + i, `p${String(i).padStart(2, "0")}`)), 代收: [], 上级: [], 总管: [] };
      const { body } = 汇总文字([], 名, undefined, { 收, 天数: { 标冷: 90, 抄上级: 120, 推总管理: 210 } });
      const 线 = body.split("\n");
      expect(线).toHaveLength(31);
      expect(线[0]).toContain("「客34」");
      expect(线[0]).toContain("124 天");
      expect(线[29]).toContain("「客5」");
      expect(线[30]).toBe("……另有 5 行冷项目，到客户详情的项目页签看");
    });
  });

});
