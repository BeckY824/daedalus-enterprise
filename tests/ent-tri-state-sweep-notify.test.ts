/**
 * 夜扫自动进公海：「已回公海」按批发、崩后可补发（E-672 阶段 2）。
 *   - 一批（同一位负责人不拆）收完就发这一批的通知、写操作日志
 *   - 阶段 3：站内按人合成，同一位负责人同一轮 N 位 → 1 条「今天 N 位…」，两位负责人各 1 条；第 2 次起抄送上级同样合成
 *   - 收到一半崩了（模拟第 2 批发通知时进程没了），再跑一轮：前一批没重发，后一批补发上，每位负责人各 1 条合成通知
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

const 崩 = vi.hoisted(() => ({ 第几次调用崩: 0, 调用: 0 }));
vi.mock("@/lib/enterprise/tri-state-notice", async (orig) => {
  const m = await orig<typeof import("@/lib/enterprise/tri-state-notice")>();
  return {
    ...m,
    已回公海通知: async (...a: Parameters<typeof m.已回公海通知>) => {
      崩.调用++;
      if (崩.调用 === 崩.第几次调用崩) throw new Error("模拟：进程在发通知时没了");
      return m.已回公海通知(...a);
    },
  };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 三态夜扫, 夜扫回海批, 回海已通知键 } from "@/lib/enterprise/tri-state-db";
import { 默认组织规则, 默认三态规则 } from "@/lib/project/org-rules";
import { setSetting, getSetting, invalidateSettingsCache } from "@/lib/settings";
import { 加天 } from "@/lib/enterprise/tri-state";
import { 读组织 } from "@/lib/enterprise/org";
import { 已回公海通知, 回避说明 } from "@/lib/enterprise/tri-state-notice";

const 起 = "2026-11-01";
const 第 = (n: number) => new Date(`${加天(起, n)}T00:10:00+08:00`);

let 人: string[];
let 客户们: string[];

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  崩.第几次调用崩 = 0;
  崩.调用 = 0;
  夜扫回海批.大小 = 2;
  vi.stubEnv("CRM_ENTERPRISE", "1");
  vi.spyOn(console, "error").mockImplementation(() => {});
  人 = [];
  for (const [i, n] of ["乙", "丙"].entries()) {
    const id = (await prisma.user.create({ data: { email: `u${i}`, name: n, title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: id, bizRole: "sales" } });
    人.push(id);
  }
  客户们 = [];
  for (let i = 0; i < 4; i++) {
    客户们.push((await prisma.customer.create({ data: { name: `客户${i + 1}`, phone: `1380000000${i + 1}`, salesOwnerId: 人[i % 2], createdAt: new Date("2026-10-01T10:00:00+08:00") } })).id);
  }
  await setSetting("business", { projectMode: true });
  await setSetting("orgRules", { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: 起 }, 三态: { ...默认三态规则, 开: true } });
  await 三态夜扫(第(180));
  await prisma.entCustomerClock.updateMany({ data: { noticeCount: 3, lastNoticeDay: 加天(起, 200) } });
});
afterEach(() => {
  夜扫回海批.大小 = 500;
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

const 回海通知 = () => prisma.entNotice.findMany({ where: { dedupeKey: { startsWith: "tri-pooled:" } }, select: { userId: true, dedupeKey: true } });
const 日志 = () => prisma.auditLog.count({ where: { summary: { contains: "自动进客户公海" }, NOT: { summary: { contains: "出错" } } } });

describe("已回公海按批发、可补发", () => {
  it("自动进公海连走的项目：录音的人马上收到「1 天后删」（T-0889）", async () => {
    const p = (await prisma.project.create({ data: { name: "带录音的项目", customerId: 客户们[0], ownerId: 人[0], creatorId: 人[0], createdAt: 第(-30), updatedAt: 第(-30) } })).id;
    await prisma.entCoachRecording.create({ data: { projectId: p, authorId: 人[1], status: "待提交", sourceKind: "网页录" } });
    await 三态夜扫(第(211));
    expect((await prisma.project.findUniqueOrThrow({ where: { id: p } })).pooledAt).not.toBeNull();
    const 们 = await prisma.entNotice.findMany({ where: { kind: "录音" } });
    expect(们.map((n) => [n.userId, n.title])).toEqual([[人[1], "项目「带录音的项目」超时进了公海，你的 1 条没发出的录音 1 天后删"]]);
  });

  it("没崩：2 批各发各的，2 位负责人各 1 条（合成，见阶段 3）、日志 2 条（一批一条）", async () => {
    await 三态夜扫(第(211));
    expect(await 回海通知()).toHaveLength(2);
    expect(await 日志()).toBe(2);
    const 记 = await getSetting<Record<string, string[]>>(回海已通知键);
    expect(Object.values(记!).flat().sort()).toEqual([...客户们].sort());
  });

  it("收到一半崩了：再跑一轮补发前一半（没通知的那批），已通知的不重发", async () => {
    崩.第几次调用崩 = 2;
    await expect(三态夜扫(第(211))).rejects.toThrow("模拟");
    // 4 位都已在公海；第 1 批（乙）已通知，第 2 批（丙）没有
    expect(await prisma.customerPool.count()).toBe(4);
    const 半 = await 回海通知();
    expect(半).toHaveLength(1);
    expect(new Set(半.map((x) => x.userId))).toEqual(new Set([人[0]]));
    // 下一分钟再跑：补发丙那批，乙的不重复
    await 三态夜扫(第(211));
    const 全 = await 回海通知();
    expect(全).toHaveLength(2);
    expect(new Set(全.map((x) => x.dedupeKey)).size).toBe(2);
    expect(全.filter((x) => x.userId === 人[0])).toHaveLength(1);
    expect(全.filter((x) => x.userId === 人[1])).toHaveLength(1);
    expect(await prisma.customerPool.count()).toBe(4);
    expect(await 日志()).toBe(2);
    // 再跑一次（模拟再来一分钟）什么也不再发
    await 三态夜扫(第(211));
    expect(await 回海通知()).toHaveLength(2);
  });

  it("崩在隔天：补发认的是客户进公海那天的 key，不是补发那天", async () => {
    崩.第几次调用崩 = 1;
    await expect(三态夜扫(第(211))).rejects.toThrow("模拟");
    expect(await 回海通知()).toHaveLength(0);
    await 三态夜扫(第(212));
    const 全 = await 回海通知();
    expect(全).toHaveLength(2);
    // 崩的是第 1 批（乙），第 2 批当晚根本没收：乙那批补发用 211 那天的 key，丙那批 212 夜里才收、key 是 212
    expect(全.filter((x) => x.userId === 人[0]).every((x) => x.dedupeKey.startsWith(`tri-pooled:${加天(起, 211)}:`))).toBe(true);
    expect(全.filter((x) => x.userId === 人[1]).every((x) => x.dedupeKey.startsWith(`tri-pooled:${加天(起, 212)}:`))).toBe(true);
  });
});

describe("站内按人合成（阶段 3）", () => {
  const 一位 = (id: string, 负责人: string, 第几次 = 1) => ({ id, name: `客户-${id.slice(-4)}`, shortName: null, customerNo: null, 原负责人: 负责人, 第几次, bizLine: "内贸" as string | null });
  const 记 = (u: string) => prisma.entNotice.findMany({ where: { userId: u, dedupeKey: { startsWith: "tri-pooled:" } }, select: { title: true, body: true, link: true, dedupeKey: true } });

  it("同一负责人同一轮 5 位进公海 → 站内 1 条、N=5，正文逐家列、链到公海页", async () => {
    const org = await 读组织();
    const ids = Array.from({ length: 5 }, (_, i) => `c-${i}-xxxx`);
    await 已回公海通知(ids.map((id) => 一位(id, 人[0])), org, "2026-11-01");
    const 回 = await 记(人[0]);
    expect(回).toHaveLength(1);
    expect(回[0].title).toBe("今天 5 位客户即将回收阶段期满没人处理，已回客户公海");
    // 逐家 5 行 + 最后一行是原负责人本人才有的回避说明（1213A 小改 3）
    expect(回[0].body.split("\n")).toHaveLength(6);
    expect(回[0].body.split("\n").at(-1)).toBe(回避说明(5));
    expect(回[0].link).toBe("/pool");
    // 同一批重发不重复
    await 已回公海通知(ids.map((id) => 一位(id, 人[0])), org, "2026-11-01");
    expect(await 记(人[0])).toHaveLength(1);
  });

  it("两位负责人各自一批 → 各 1 条，只 1 位时仍是带客户名的那句", async () => {
    const org = await 读组织();
    await 已回公海通知([一位("a-1-xxxx", 人[0]), 一位("a-2-xxxx", 人[0]), 一位("b-1-xxxx", 人[1])], org, "2026-11-01");
    const 乙 = await 记(人[0]);
    const 丙 = await 记(人[1]);
    expect(乙).toHaveLength(1);
    expect(乙[0].title).toContain("今天 2 位客户");
    expect(丙).toHaveLength(1);
    expect(丙[0].title).toContain("「客户-xxxx」即将回收阶段期满没人处理，已回客户公海");
  });

  it("超过 30 位：只列 30 家，其余写「另有 N 家」", async () => {
    const org = await 读组织();
    await 已回公海通知(Array.from({ length: 35 }, (_, i) => 一位(`d-${i}-xxxx`, 人[0])), org, "2026-11-01");
    const [n] = await 记(人[0]);
    expect(n.title).toContain("今天 35 位");
    expect(n.body.split("\n")).toHaveLength(32); // 30 家 + 另有 5 家 + 回避说明
    expect(n.body).toContain("另有 5 家");
  });

  it("每次都抄送上级（E-1238 定 A，含第 1 次）：同一位上级也合成 1 条", async () => {
    // 乙、丙的直属上级都设成甲
    const 甲 = (await prisma.user.create({ data: { email: "jia", name: "甲", title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: 甲, bizRole: "sales_mgr", line: "内贸" } });
    await prisma.entMember.updateMany({ where: { userId: { in: 人 } }, data: { managerId: 甲, line: "内贸" } });
    const org = await 读组织();
    await 已回公海通知([一位("e-1-xxxx", 人[0], 2), 一位("e-2-xxxx", 人[1], 3), 一位("e-3-xxxx", 人[0], 1)], org, "2026-11-01");
    const 抄 = await 记(甲);
    expect(抄).toHaveLength(1);
    expect(抄[0].title).toBe("下属今天 3 位客户被自动收回，已回客户公海");
    expect(抄[0].dedupeKey).toBe(`tri-pooled:2026-11-01:抄送:${甲}`);
    expect(await 记(人[0])).toHaveLength(1); // 乙自己：2 位（含第 1 次那位）合成一条
    expect((await 记(人[0]))[0].title).toContain("今天 2 位");
  });

  it("夜扫端到端：同一负责人 4 位同晚进公海 → 站内 1 条 N=4", async () => {
    夜扫回海批.大小 = 500;
    await prisma.customer.updateMany({ data: { salesOwnerId: 人[0] } });
    await 三态夜扫(第(211));
    const 回 = await 记(人[0]);
    expect(回).toHaveLength(1);
    expect(回[0].title).toContain("今天 4 位客户");
    expect(await 记(人[1])).toHaveLength(0);
  });
});

describe("按收件人归堆与切批（复审 r2）", () => {
  const 回 = (u: string) => prisma.entNotice.findMany({ where: { userId: u, dedupeKey: { startsWith: "tri-pooled:" } }, select: { title: true, body: true } });

  it("两位停用负责人归到同一位上级 → 该上级 1 条（一位收件人一批）", async () => {
    const 甲 = (await prisma.user.create({ data: { email: "jia", name: "甲", title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: 甲, bizRole: "sales_mgr", line: "内贸" } });
    await prisma.entMember.updateMany({ where: { userId: { in: 人 } }, data: { managerId: 甲, line: "内贸" } });
    await prisma.customer.updateMany({ data: { bizLine: "内贸" } });
    await prisma.user.updateMany({ where: { id: { in: 人 } }, data: { active: false } });
    invalidateSettingsCache();
    夜扫回海批.大小 = 2;
    await 三态夜扫(第(211));
    expect(await prisma.customerPool.count()).toBe(4);
    const 给甲 = await 回(甲);
    expect(给甲).toHaveLength(1);
    expect(给甲[0].title).toContain("4 位客户");
    expect(await 日志()).toBe(1);
  });

  it("切批不超过上限：放这一堆会超就先切掉当前批（单人超上限的除外）", async () => {
    夜扫回海批.大小 = 3;
    // 乙 2 位、丙 2 位：2+2 > 3 → 两批，不是一批 4 位
    await 三态夜扫(第(211));
    expect(await prisma.customerPool.count()).toBe(4);
    expect(await 日志()).toBe(2);
  });
});

describe("已回公海正文字数与补发标题", () => {
  const 一位 = (id: string, 名: string) => ({ id, name: 名, shortName: null, customerNo: null, 原负责人: "", 第几次: 1, bizLine: "内贸" as string | null });

  it("长客户名：正文不超 2000 字，「另有 N 家」行不被截掉", async () => {
    const org = await 读组织();
    const 长 = "长".repeat(80);
    await 已回公海通知(Array.from({ length: 30 }, (_, i) => 一位(`z-${i}-xxxx`, `${长}${i}`)).map((x) => ({ ...x, 原负责人: 人[0] })), org, "2026-11-01");
    const [n] = await prisma.entNotice.findMany({ where: { userId: 人[0], dedupeKey: { startsWith: "tri-pooled:" } } });
    expect(n.body.length).toBeLessThanOrEqual(2000);
    expect(n.body.split("\n").at(-1)).toBe(回避说明(30));
    expect(n.body.split("\n").at(-2)).toMatch(/^……另有 \d+ 家/);
  });

  it("补发的标题带日期、不写「今天」", async () => {
    const org = await 读组织();
    await 已回公海通知(["a", "b"].map((id) => ({ ...一位(`${id}-1-xxxx`, `客户${id}`), 原负责人: 人[0] })), org, "2026-11-01", "11-01");
    const [n] = await prisma.entNotice.findMany({ where: { userId: 人[0], dedupeKey: { startsWith: "tri-pooled:" } } });
    expect(n.title).toBe("2 位客户（11-01 自动）即将回收阶段期满没人处理，已回客户公海");
  });
});
