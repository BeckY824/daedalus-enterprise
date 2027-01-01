/**
 * 1213A-cold180b 冷项目三选一并进每日汇总（cold-project-remind.ts / tri-state-notice.ts）：
 * 待选（负责人）、选择结果（只给直属上级）、3 次用满（抄条线总管理）、第 42 天三方都收、已收扣行、老项目打开开关当天不涌出。
 * 时间：基 = 固定 epoch 毫秒常量推出的某个北京 08:40，之后一律「基 + 天数」；不写日历日期。天数档位全取默认三态规则或测试里显式给的配置。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 三态夜扫 } from "@/lib/enterprise/tri-state-db";
import { 钟上三态提醒, 汇总文字 } from "@/lib/enterprise/tri-state-notice";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { beijingDay } from "@/lib/business-clock";
import { 默认组织规则, 默认三态规则 } from "@/lib/project-core/org-rules";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 注入开关读取 } from "@/lib/capability";
import { 冷项目三选一开关, 冷项目继续跟, 冷日of } from "@/lib/enterprise/cold-choice";
import { 冷项目新天数 } from "@/lib/enterprise/cold-days";

const 天 = 86_400_000;
const 固定毫秒 = 1_760_000_000_000;
const 北京零点 = Math.floor((固定毫秒 + 8 * 3600_000) / 天) * 天 - 8 * 3600_000;
const 基 = 北京零点 + 8 * 3600_000 + 40 * 60_000;
const 过 = (n: number) => new Date(基 + n * 天);
const 档 = 冷项目新天数;
/** 每次都是在卡出的当天选，下次出卡 = 档 + 30 × 已选次数（选那天的天数 + 30 的特例） */
const 三选一天 = (d: { 三选一: number }, n: number) => d.三选一 + 30 * n;

const 人 = {} as Record<"乙" | "甲" | "总内" | "系", string>;
let 客户: string, 项目: string, 还原: (() => void) | null;
type 用户 = NonNullable<Awaited<ReturnType<typeof prisma.user.findUnique>>>;
const 用 = async (id: string) => (await prisma.user.findUniqueOrThrow({ where: { id } })) as 用户;
const 开 = (v: boolean | undefined) => { 还原?.(); 还原 = 注入开关读取((k) => ((k as string) === 冷项目三选一开关 ? v : undefined)); };
/** 组织规则里的冷项目四个数：开关关着时读它（默认 90 / 120 / 180 / 210，原样）；开着时一律认 cold-days.ts 那一处常量，不读它 */
const 旧档 = 默认三态规则.冷项目;
const 设规则 = async (冷项目: typeof 档, 起算前: number, 三态覆盖: Partial<typeof 默认三态规则> = {}) => {
  await setSetting("orgRules", { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: beijingDay(过(-起算前)) }, 三态: { ...默认三态规则, ...三态覆盖, 开: true, 冷项目 } });
  invalidateSettingsCache();
};
const 当天汇总 = (u: string, n: number) => prisma.entNotice.findMany({ where: { userId: u, dedupeKey: `tri-daily:${beijingDay(过(n))}` } });
const 冷行 = async (u: string, n: number) => (await 当天汇总(u, n)).map((x) => x.body).join("\n").split("\n").filter((l) => l.includes("冷项目"));
/** 审计行的 at 是库默认时刻（不跟测试钟），把三选一的审计行挪到注入时钟那一天 */
/** 动作读卡要客户钟是活跃（夜扫还没跑过时先造一行） */
const 造活跃钟 = () => prisma.entCustomerClock.upsert({ where: { customerId: 客户 }, create: { customerId: 客户, state: "活跃", enteredDay: beijingDay(过(-1)) }, update: {} });
const 审计落到 = (n: number) => prisma.auditLog.updateMany({ where: { summary: { startsWith: "冷项目三选一：" } }, data: { at: 过(n) } });
async function 跑(n: number, 隔 = 400) {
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
  await 设规则(旧档, 1);
  开(true);
});
afterEach(async () => {
  await 等通知推完();
  还原?.(); 还原 = null;
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("三选一汇总行：待选", () => {
  it("到三选一天（含端点）负责人收「等你选」一行，前一天不收；上级、总管理不收这一行", async () => {
    await 跑(档.三选一 - 1);
    expect((await 冷行(人.乙, 档.三选一 - 1)).filter((l) => l.includes("等你选"))).toEqual([]);
    await 跑(档.三选一, 1);
    expect(await 冷行(人.乙, 档.三选一)).toEqual(["「客户甲」有 1 个冷项目等你选：结束、退回公海或继续跟"]);
    expect((await 冷行(人.甲, 档.三选一)).filter((l) => l.includes("等你选"))).toEqual([]);
    expect(await 冷行(人.总内, 档.三选一)).toEqual([]);
    expect((await 当天汇总(人.乙, 档.三选一))[0].title).toContain("1 个冷项目等你选");
  });

  it("不选的卡一直挂着：之后每满 7 天在汇总再提一次，中间的天不提；不自动结束 / 放回", async () => {
    await 跑(档.三选一 + 3, 1);
    expect((await 冷行(人.乙, 档.三选一 + 3)).filter((l) => l.includes("等你选"))).toEqual([]);
    await 跑(档.三选一 + 7, 1);
    expect((await 冷行(人.乙, 档.三选一 + 7)).filter((l) => l.includes("等你选"))).toHaveLength(1);
    const p = await prisma.project.findUniqueOrThrow({ where: { id: 项目 } });
    expect(p.result).toBeNull();
    expect(p.pooledAt).toBeNull();
  });

  it("开着时天数只认 cold-days.ts 那一处：组织规则里把三选一改成 40，第 40 天不提、第 43 天才提", async () => {
    await 设规则({ 标冷: 30, 抄上级: 35, 三选一: 40, 推总管理: 50 }, 1);
    await 跑(40, 1);
    expect(await 冷行(人.乙, 40)).toEqual([]);
    await 跑(档.三选一, 1);
    expect(await 冷行(人.乙, 档.三选一)).toContain("「客户甲」有 1 个冷项目等你选：结束、退回公海或继续跟");
  });

  it("已收扣行：同一天负责人那一层（标冷坎）和待选撞上（继续跟推到第 77 天 = 第 21 + 56 天），同一项目只出一行", async () => {
    await prisma.entProjectCold.create({ data: { projectId: 项目, coldDay: 冷日of(77, 过(77)), deferCount: 1, deferNext: 77 } });
    await 跑(77, 1);
    expect(await 冷行(人.乙, 77)).toEqual(["「客户甲」有 1 个冷项目等你选：结束、退回公海或继续跟"]);
  });

  it("第 21 / 28 / 35 / 42 天负责人各收一次提醒，中间的天不收", async () => {
    for (const n of [20, 21, 22, 27, 28, 35, 41, 42]) {
      await 跑(n, 1);
      const 行 = (await 冷行(人.乙, n)).filter((l) => l.includes("没动静"));
      expect(行.length, `第 ${n} 天`).toBe([21, 28, 35, 42].includes(n) ? 1 : 0);
    }
  });

  it("开关关着：没有待选行，也没有新增任何行（行为同没做这件事）；第 21 / 43 天一概不提，210 天照旧推总管理", async () => {
    开(false);
    for (const n of [档.标冷, 档.三选一]) { await 跑(n, 1); expect(await 冷行(人.乙, n)).toEqual([]); }
    await 跑(旧档.三选一, 1);
    expect((await 冷行(人.乙, 旧档.三选一)).filter((l) => l.includes("等你选"))).toEqual([]);
    await 跑(旧档.推总管理, 1);
    expect(await 冷行(人.总内, 旧档.推总管理)).toEqual([`「客户甲」有 1 个冷项目（${旧档.推总管理} 天没动静，需裁决），负责人 乙`]);
  });

  it("开关开着：第 42 天条线总管理和直属上级都收「抄送你」（1214A 定三方都收，取代 180 版「推总管理那档不发」）", async () => {
    await 跑(档.推总管理, 1);
    expect(await 冷行(人.总内, 档.推总管理)).toEqual([`「客户甲」有 1 个冷项目（${档.推总管理} 天没动静，项目停滞，抄送你），负责人 乙`]);
    expect(await 冷行(人.甲, 档.推总管理)).toEqual([`「客户甲」有 1 个冷项目（${档.推总管理} 天没动静，项目停滞，抄送你），负责人 乙`]);
  });
});

describe("三选一汇总行：3 次用满抄条线总管理", () => {
  it("用满 3 次后到下一档：负责人仍收待选（只剩结束 / 放回），条线总管理收「继续跟已用完」；同一项目同一天总管理只收这一条（用满盖过需裁决）", async () => {
    const 起 = 三选一天(档, 3);
    await prisma.entProjectCold.create({ data: { projectId: 项目, coldDay: 冷日of(起, 过(起)), deferCount: 3, deferNext: 档.三选一 + 30 * 3 } });
    await 跑(起, 1);
    expect(await 冷行(人.总内, 起)).toEqual(["「客户甲」有 1 个冷项目继续跟已用完，负责人 乙 只能选结束或退回公海（抄送你）"]);
    expect((await 冷行(人.乙, 起)).filter((l) => l.includes("等你选"))).toHaveLength(1);
    expect((await 当天汇总(人.总内, 起))[0].title).toContain("1 个冷项目继续跟已用完（抄送你）");
  });

  it("没用满（第 2 次）：总管理不收", async () => {
    const 起 = 三选一天(档, 2);
    await prisma.entProjectCold.create({ data: { projectId: 项目, coldDay: 冷日of(起, 过(起)), deferCount: 2, deferNext: 档.三选一 + 30 * 2 } });
    await 跑(起, 1);
    expect(await 冷行(人.总内, 起)).toEqual([]);
    expect((await 冷行(人.乙, 起)).filter((l) => l.includes("等你选"))).toHaveLength(1);
  });
});

describe("三选一汇总行：选择结果只给直属上级", () => {
  it("负责人选了继续跟：第二天直属上级收一行结果，负责人自己、总管理不收", async () => {
    vi.setSystemTime(过(档.三选一));
    await 造活跃钟();
    expect((await 冷项目继续跟(await 用(人.乙), 项目, 过(档.三选一))).ok).toBe(true);
    await 审计落到(档.三选一);
    await 跑(档.三选一 + 1, 1);
    expect(await 冷行(人.甲, 档.三选一 + 1)).toEqual(["「客户甲」冷项目：负责人 乙 选了继续跟"]);
    expect((await 冷行(人.乙, 档.三选一 + 1)).filter((l) => l.includes("选了"))).toEqual([]);
    expect(await 冷行(人.总内, 档.三选一 + 1)).toEqual([]);
    expect((await 当天汇总(人.甲, 档.三选一 + 1))[0].title).toContain("1 条冷项目选择结果");
  });

  it("两家同名客户同一天都选了继续跟：各出一行，不并成一行", async () => {
    vi.setSystemTime(过(档.三选一));
    await 造活跃钟();
    const 客二 = (await prisma.customer.create({ data: { name: "客户甲", phone: "13800000002", salesOwnerId: 人.乙, createdAt: 过(-1) } })).id;
    const 项二 = (await prisma.project.create({ data: { name: "线索二", customerId: 客二, ownerId: 人.乙, creatorId: 人.乙, createdAt: 过(0) } })).id;
    await prisma.entCustomerClock.create({ data: { customerId: 客二, state: "活跃", enteredDay: beijingDay(过(-1)) } });
    for (const p of [项目, 项二]) expect((await 冷项目继续跟(await 用(人.乙), p, 过(档.三选一))).ok).toBe(true);
    await 审计落到(档.三选一);
    await 跑(档.三选一 + 1, 1);
    expect((await 冷行(人.甲, 档.三选一 + 1)).filter((l) => l.includes("选了继续跟"))).toHaveLength(2);
  });

  it("同一条结果只报一次：再往后一天不重复", async () => {
    vi.setSystemTime(过(档.三选一));
    await 造活跃钟();
    await 冷项目继续跟(await 用(人.乙), 项目, 过(档.三选一));
    await 审计落到(档.三选一);
    await 跑(档.三选一 + 1, 1);
    await 跑(档.三选一 + 2, 1);
    expect((await 冷行(人.甲, 档.三选一 + 2)).filter((l) => l.includes("选了"))).toEqual([]);
  });

  it("开关关着：不加结果行", async () => {
    vi.setSystemTime(过(档.三选一));
    await 造活跃钟();
    await 冷项目继续跟(await 用(人.乙), 项目, 过(档.三选一));
    await 审计落到(档.三选一);
    开(false);
    await 跑(档.三选一 + 1, 1);
    expect((await 冷行(人.甲, 档.三选一 + 1)).filter((l) => l.includes("选了"))).toEqual([]);
  });
});

describe("三选一汇总行：老项目打开开关那天不涌出", () => {
  it("21 个项目分别已冷 43～63 天：打开开关当天只有踩到各自 7 天坎的进待选行（补扫封顶 2），不是全部", async () => {
    await prisma.customer.update({ where: { id: 客户 }, data: { createdAt: 过(-60) } });
    await 设规则(旧档, 40);
    for (let k = 1; k <= 20; k++) await prisma.project.create({ data: { name: `老${k}`, customerId: 客户, ownerId: 人.乙, creatorId: 人.乙, createdAt: 过(-k) } });
    // 项目：本体 createdAt = 过(0) → 天 = 当天；老 k → 天 = 当天 + k。当天取 三选一天（本体刚到点）
    await 跑(档.三选一);
    const 待选 = (await 冷行(人.乙, 档.三选一)).filter((l) => l.includes("等你选"));
    const 数 = Number(/有 (\d+) 个冷项目等你选/.exec(待选[0] ?? "")?.[1] ?? 0);
    // 封顶 2：只补「昨天漏扫」那一天 → 距各自到点 0 或 1 天的、或踩 7 天坎的（k % 7 ∈ {0,1}）：k = 0（本体）, 1, 7, 8, 14, 15 共 6 个
    expect(数).toBe(6);
  });
});

describe("汇总文字（单元）", () => {
  const 名 = (id: string) => id;
  const 行 = (数: number) => ({ 客户名: "客户甲", 负责人: "乙", 数, 天: 200, 序: "p1" });
  it("标题和正文按类写，3 类都在", () => {
    const { title, body } = 汇总文字([], 名, "u", { 收: { 负责: [], 代收: [], 上级: [], 总管: [], 待选: [行(2)], 用满: [行(1)], 结果: [{ 客户名: "客户甲", 负责人: "乙", 选: "结束项目", 数: 1, 序: "p1" }] }, 天数: { 标冷: 90, 抄上级: 120, 推总管理: 210 } });
    expect(title).toContain("2 个冷项目等你选");
    expect(title).toContain("1 个冷项目继续跟已用完（抄送你）");
    expect(title).toContain("1 条冷项目选择结果");
    expect(body).toContain("「客户甲」有 2 个冷项目等你选：结束、退回公海或继续跟");
    expect(body).toContain("「客户甲」冷项目：负责人 乙 选了结束项目");
  });
  it("文案里不写死天数档位", () => {
    const { body } = 汇总文字([], 名, "u", { 收: { 负责: [], 代收: [], 上级: [], 总管: [], 待选: [行(1)], 用满: [行(1)], 结果: [] }, 天数: { 标冷: 90, 抄上级: 120, 推总管理: 210 } });
    for (const n of ["90", "120", "180", "210", "30", "365"]) expect(body.includes(n), `正文里不该有 ${n}`).toBe(false);
  });
});

describe("选了继续跟的那 30 天：负责人和直属上级都不再收这个项目的冷项目提醒（总控 12-13 五）", () => {
  it("对照：没选继续跟，第 49 天（第 42 天的 7 天坎）直属上级收抄送行", async () => {
    await 跑(49, 1);
    expect((await 冷行(人.甲, 49)).filter((l) => l.includes("抄送你"))).toHaveLength(1);
  });
  it("第 43 天选了继续跟 → 第 49 天上级、负责人都不收；到期（第 73 天）重新按档走：负责人收「等你选」", async () => {
    vi.setSystemTime(过(档.三选一));
    await 造活跃钟();
    expect((await 冷项目继续跟(await 用(人.乙), 项目, 过(档.三选一))).ok).toBe(true);
    await 跑(49, 1);
    expect(await 冷行(人.甲, 49)).toEqual([]);
    expect(await 冷行(人.乙, 49)).toEqual([]);
    await 跑(73, 1);
    expect((await 冷行(人.乙, 73)).filter((l) => l.includes("等你选"))).toHaveLength(1);
  });
  it("第 50 天选 → 第 79 天不提、第 80 天（自己的 7 天坎之外也）按到期当天提一次", async () => {
    await prisma.entProjectCold.create({ data: { projectId: 项目, coldDay: 冷日of(50, 过(50)), deferCount: 1, deferNext: 80 } });
    await 跑(79, 1);
    expect((await 冷行(人.乙, 79)).filter((l) => l.includes("等你选"))).toEqual([]);
    await 跑(80, 1);
    expect((await 冷行(人.乙, 80)).filter((l) => l.includes("等你选"))).toHaveLength(1);
  });
});

describe("汇总里选择结果行的溢出提示与链接", () => {
  const 名 = (id: string) => id;
  const 行 = (序: string) => ({ 客户名: `客户${序}`, 负责人: "乙", 数: 1, 天: 200, 序 });
  const 果 = (序: string) => ({ 客户名: `客户${序}`, 负责人: "乙", 选: "结束项目", 数: 1, 序 });
  const 天数 = { 标冷: 90, 抄上级: 120, 推总管理: 210 };
  it("「到冷项目页看」只数待选 / 用满行，不含选择结果行；结果行超出另写", async () => {
    const 待 = Array.from({ length: 28 }, (_, i) => 行(`p${i}`));
    const 结 = Array.from({ length: 6 }, (_, i) => 果(`q${i}`));
    const { body } = 汇总文字([], 名, "u", { 收: { 负责: [], 代收: [], 上级: [], 总管: [], 待选: 待, 结果: 结 }, 天数 });
    expect(body).not.toContain("行冷项目三选一，到「冷项目」页看");
    expect(body).toContain("……另有 4 条选择结果没列出");
    const 多 = Array.from({ length: 33 }, (_, i) => 行(`r${i}`));
    const 二 = 汇总文字([], 名, "u", { 收: { 负责: [], 代收: [], 上级: [], 总管: [], 待选: 多, 结果: 结 }, 天数 }).body;
    expect(二).toContain("……另有 3 行冷项目三选一，到「冷项目」页看");
    expect(二).toContain("……另有 6 条选择结果没列出");
  });
  it("只有「选择结果」的汇总链接不指到冷项目页（那里看不到）；有待选行的指到冷项目页", async () => {
    vi.setSystemTime(过(档.三选一));
    await 造活跃钟();
    await 冷项目继续跟(await 用(人.乙), 项目, 过(档.三选一));
    await 审计落到(档.三选一);
    await 跑(档.三选一 + 1, 1);
    const 结果通知 = (await 当天汇总(人.甲, 档.三选一 + 1))[0];
    expect(结果通知.body).toContain("选了继续跟");
    expect(结果通知.link).toBe("/customers");
    await 跑(档.三选一 + 30, 1);
    const 待选通知 = (await 当天汇总(人.乙, 档.三选一 + 30))[0];
    expect(待选通知.body).toContain("等你选");
    expect(待选通知.link).toBe("/projects/cold");
  });

  it("同一天既有客户提醒又有冷项目行：冷项目行单独一条通知（链接直达冷项目页），客户提醒那条仍指客户列表；仍是每人每天各一条、不按项目发", async () => {
    await 设规则(旧档, 1, { 内贸: { ...默认三态规则.内贸, 沉睡: 86 }, 外贸: { ...默认三态规则.外贸, 沉睡: 86 } });
    // 另一位客户（没沟通）第 85 天进入沉睡待定（沉睡天数设 86），和项目第 85 天的「等你选」（43 + 6 × 7）撞在同一天（到三选一档后负责人只收待选，1214A 可改 3）
    await prisma.customer.create({ data: { name: "客户乙", phone: "13800000002", salesOwnerId: 人.乙, createdAt: 过(-1) } });
    await 跑(85, 1);
    const 条 = (await prisma.entNotice.findMany({ where: { userId: 人.乙, dedupeKey: { startsWith: `tri-daily:${beijingDay(过(85))}` } }, orderBy: { dedupeKey: "asc" } }));
    expect(条.map((x) => x.link).sort()).toEqual(["/customers", "/projects/cold"]);
    const 客户条 = 条.find((x) => x.link === "/customers")!;
    const 冷条 = 条.find((x) => x.link === "/projects/cold")!;
    expect(客户条.title).toContain("进入沉睡待定");
    expect(客户条.body).not.toContain("冷项目");
    expect(冷条.title).toContain("1 个冷项目等你选");
    expect(冷条.body).toContain("1 个冷项目");
  });
  it("只有冷项目行（没有客户提醒）：只一条，链接直达冷项目页", async () => {
    await 跑(85, 1);
    const 条 = await 当天汇总(人.乙, 85);
    expect(条).toHaveLength(1);
    expect(条[0].link).toBe("/projects/cold");
  });
});
