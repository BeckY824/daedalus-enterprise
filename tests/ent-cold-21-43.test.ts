/**
 * 1214A-cold-21-43（E-1275 回 2B 改回 21 到 43 天、E-1279 回 1A 客户同日进公海的项目跟着进）：
 *   ① 起点：项目计时起点 = 它的客户回收起点（同一个函数 客户回收起点，和客户钟 算三态 的基准日对得上）：导入 + 30、分散天数、挪 0 天但在表里的、暂缓中负责人顺延、自己有新动静的照旧按最近的算
 *   ② 天数集中在 cold-days.ts 一处，整套包在默认关的开关里；关着时读冷项目一字不变
 *   ③ 第 43 天客户同日进公海的项目不出三选一（卡 / 列表 / 汇总三处）
 *   ④ 打开开关当天：在途的项目（已过 21 天、已过 43 天）只有踩到各自 7 天坎的才出行，不一次涌出
 * 时间：全部由注入的固定时钟推出，日子 = 固定基准日 + 相对天数；不写日历日期、不依赖真实今天。先红后绿：开关关着时「起点」类断言都是红的（旧算法起点是组织起算日 + 散列）。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { beijingDay } from "@/lib/business-clock";
import { 收三态客户 } from "@/lib/enterprise/tri-state-db";
import { 读冷项目 } from "@/lib/enterprise/tri-state-detail";
import { 加天, 算三态, 导入豁免天数, 客户回收起点 } from "@/lib/enterprise/tri-state";
import { 读组织 } from "@/lib/enterprise/org";
import { 默认组织规则, 默认三态规则, type 组织规则 } from "@/lib/project/org-rules";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 注入开关读取 } from "@/lib/capability";
import { 驻场暂缓键 } from "@/lib/enterprise/tri-state-onsite";
import { 冷档of, 冷项目新天数, 冷项目新口径开关 } from "@/lib/enterprise/cold-days";
import { 冷项目分档, 冷命中, 冷补扫封顶 } from "@/lib/enterprise/cold-project-remind";
import { 读三选一卡 } from "@/lib/enterprise/cold-choice";
import { 读冷项目列表 } from "@/lib/enterprise/cold-choice-list";
import { 生效组织规则 } from "@/lib/project/org-rules-store";

const 基 = 加天(beijingDay(new Date(0)), 40000);
const 日 = (n: number) => 加天(基, n);
const 时 = (n: number, hm = "10:00") => new Date(`${日(n)}T${hm}:00+08:00`);
/** 客户规则：沉睡 21 / 待回收 42 / 进公海 +1（Even 现行的客户回收那套），冷项目四个数故意写成旧默认，证明开着时不读它 */
const 规则: 组织规则 = { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: 基 }, 三态: { ...默认三态规则, 开: true, 内贸: { 沉睡: 21, 待回收: 42, 进公海: 1 }, 外贸: { 沉睡: 21, 待回收: 42, 进公海: 1 } } };

let 乙: string, 甲: string, 客户: string, 项目: string, 还原: (() => void) | null;
const 开 = (v: boolean | undefined) => { 还原?.(); 还原 = 注入开关读取((k) => ((k as string) === 冷项目新口径开关 ? v : undefined)); };
/** 项目的冷起点日 = 今天 − 没动静天数（今天取远一点，天数都过标冷门槛才会出现在结果里） */
const 起点 = async (p: string, 今: Date = 时(100)) => { const 天 = (await 读冷项目([p], 今))[p]; return 天 === undefined ? null : 加天(beijingDay(今), -天); };
const 客户基准 = async (c: string, 今: Date = 时(100)) => {
  const 客 = (await 收三态客户(prisma, [c], 规则, await 读组织(), 今)).get(c)!;
  const r = 算三态(客.事实, 规则.三态, beijingDay(今));
  if (!r.计时) throw new Error("不计时");
  return { 基准日: r.基准日, 事实: 客.事实 };
};
const 造导入客户 = async (名: string, 手机: string, 完成: number) => {
  const c = (await prisma.customer.create({ data: { name: 名, phone: 手机, salesOwnerId: 乙, createdAt: 时(-10) } })).id;
  const p = (await prisma.project.create({ data: { name: `${名}线索`, customerId: c, ownerId: 乙, creatorId: 乙, createdAt: 时(0) } })).id;
  const 批 = await prisma.entImportBatch.create({ data: { source: "excel", kind: "full", status: "done", createdAt: 时(完成), finishedAt: 时(完成) } });
  await prisma.entImportRow.create({ data: { batchId: 批.id, entity: "customer", externalId: `ext-${名}`, targetId: c, kind: "create", written: "{}" } });
  return { c, p };
};

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(时(0));
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  乙 = (await prisma.user.create({ data: { email: "b", name: "乙", title: "", role: "SALES", password: "x" } })).id;
  甲 = (await prisma.user.create({ data: { email: "a", name: "甲", title: "", role: "SALES", password: "x" } })).id;
  await prisma.entMember.create({ data: { userId: 乙, bizRole: "sales", line: "内贸", managerId: 甲 } });
  await prisma.entMember.create({ data: { userId: 甲, bizRole: "sales_mgr", line: "内贸" } });
  客户 = (await prisma.customer.create({ data: { name: "测试客户", phone: "13800000001", salesOwnerId: 乙, createdAt: 时(-10) } })).id;
  项目 = (await prisma.project.create({ data: { name: "线索", customerId: 客户, ownerId: 乙, creatorId: 乙, createdAt: 时(0) } })).id;
  await prisma.entCustomerClock.create({ data: { customerId: 客户, state: "活跃", enteredDay: 日(-1) } });
  await setSetting("business", { projectMode: true });
  await setSetting("orgRules", 规则);
  invalidateSettingsCache();
  开(true);
});
afterEach(() => { 还原?.(); 还原 = null; vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllEnvs(); });

describe("天数集中一处、整套一个开关", () => {
  it("四个数 21 / 42 / 42 / 43，一处常量；开着取常量不读组织规则，关着原样读组织规则", () => {
    expect(冷项目新天数).toEqual({ 标冷: 21, 抄上级: 21, 推总管理: 42, 三选一: 43 });
    expect(冷档of(规则, true)).toEqual(冷项目新天数);
    expect(冷档of(规则, false)).toEqual(默认三态规则.冷项目);
    expect(冷档of({ ...规则, 三态: { ...规则.三态, 冷项目: { 标冷: 5, 抄上级: 6, 三选一: 7, 推总管理: 8 } } }, true)).toEqual(冷项目新天数);
  });
  it("负责人那一层第 21 / 28 / 35 / 42 天各命中一次，中间的天不命中", () => {
    const 命中 = Array.from({ length: 50 }, (_, i) => i).filter((n) => 冷命中(n, 冷项目新天数.标冷, 1) && n <= 42);
    expect(命中).toEqual([21, 28, 35, 42]);
  });
});

describe("起点 = 客户回收起点（同一个函数）", () => {
  it("没记录：项目起点 = 组织起算日 = 客户钟基准日（不再散列 0–9 天）", async () => {
    expect(await 起点(项目)).toBe(基);
    expect(await 起点(项目)).toBe((await 客户基准(客户)).基准日);
  });
  it("导入 + 30：导入客户的项目起点 = 导入完成日 + 30，和客户钟同一天", async () => {
    const x = await 造导入客户("导入甲", "13800000011", 5);
    expect(await 起点(x.p)).toBe(日(5 + 导入豁免天数));
    expect(await 起点(x.p)).toBe((await 客户基准(x.c)).基准日);
  });
  it("分散天数：挪 3 天的客户，项目起点 = 客户钟基准日（同日后移）", async () => {
    await prisma.entCustomerStartShift.create({ data: { customerId: 客户, days: 3, basis: "t" } });
    expect(await 起点(项目)).toBe(日(3));
    expect(await 起点(项目)).toBe((await 客户基准(客户)).基准日);
  });
  it("挪 0 天但在表里的导入客户：起点也含导入 + 30（以前落回组织起算日、比客户早约一个月）", async () => {
    const x = await 造导入客户("导入乙", "13800000012", 5);
    await prisma.entCustomerStartShift.create({ data: { customerId: x.c, days: 0, basis: "t" } });
    expect(await 起点(x.p)).toBe(日(5 + 导入豁免天数));
    expect(await 起点(x.p)).toBe((await 客户基准(x.c)).基准日);
  });
  it("暂缓中负责人顺延：负责人历史暂缓一段 5 天，项目起点和客户钟基准日一起后移 5 天", async () => {
    await setSetting(驻场暂缓键, { 当前们: [], 历史: [{ userId: 乙, 起日: 日(10), 止日: 日(15) }] });
    invalidateSettingsCache();
    const 客 = await 客户基准(客户);
    expect(客.基准日).toBe(日(5));
    expect(await 起点(项目)).toBe(日(5));
    // 共用同一个函数：直接用客户事实喂函数也是这一天
    expect(客户回收起点(客.事实)).toBe(日(5));
  });
  it("自己有新沟通 / 新节点的照旧按最近的算：项目 40 天后记了一条沟通，从那天起数", async () => {
    const f = await prisma.followUp.create({ data: { customerId: 客户, ownerId: 乙, type: "PHONE", title: "", content: "跟进了项目的具体情况和下一步", status: "已完成", occurredAt: 时(40), createdAt: 时(40) } });
    await prisma.followUpProject.create({ data: { followUpId: f.id, projectId: 项目, node: "潜客培育" } });
    expect(await 起点(项目)).toBe(日(40));
    await prisma.projectNodeLog.create({ data: { projectId: 项目, userId: 乙, kind: "node", at: 时(60), toPhase: "线索", toNode: "初步接触" } });
    expect(await 起点(项目)).toBe(日(60));
  });
  it("开关关着：一字不变——还是组织起算日（不叠导入 + 30、不跟暂缓），冷项目标冷门槛读组织规则", async () => {
    开(false);
    const x = await 造导入客户("导入丙", "13800000013", 5);
    expect(await 起点(x.p)).toBe(基); // 旧算法：导入客户没挪的，起点是组织起算日（客户钟那边是 +30）
    expect(await 起点(项目)).toBe(基);
    // 旧口径标冷 90：第 100 天的项目在，第 80 天的不在
    expect((await 读冷项目([项目], 时(80)))[项目]).toBeUndefined();
    expect((await 读冷项目([项目], 时(100)))[项目]).toBe(100);
  });
  it("开着时标冷门槛 21：第 20 天不在、第 21 天在", async () => {
    expect((await 读冷项目([项目], 时(20)))[项目]).toBeUndefined();
    expect((await 读冷项目([项目], 时(21)))[项目]).toBe(21);
  });
});

describe("第 43 天客户同日进公海的项目不出三选一", () => {
  it("卡：同日进公海的不出；换成客户另有更晚动静（不同日）的照常出", async () => {
    expect(await 读三选一卡(项目, 乙, 时(42))).toBeNull();
    expect(await 读三选一卡(项目, 乙, 时(43))).toBeNull(); // 客户无动静：沉睡 21 / 待回收 42 / 进公海 +1 = 第 43 天同日
    // 客户另一个项目 30 天时有动静：客户钟后移到 30 + 43，这个项目第 43 天时客户远没到进公海
    await prisma.project.create({ data: { name: "另一个", customerId: 客户, ownerId: 甲, creatorId: 甲, createdAt: 时(30) } });
    expect(await 读三选一卡(项目, 乙, 时(43))).not.toBeNull();
  });
  it("列表：同日的行写「客户同日进公海，项目跟着进」、不到三选一；汇总：同日的不出等你选", async () => {
    const 行 = (await 读冷项目列表({ id: 乙, role: "SALES" }, 时(43)))[0];
    expect(行).toMatchObject({ 天: 43, 到三选一: false, 能选: true });
    expect(行.节点).toContain("同日进公海");
    const org = await 读组织();
    const 收 = (await 冷项目分档(org, await 生效组织规则(), 时(43), 1)).get(乙);
    expect(收?.待选 ?? []).toEqual([]);
    await prisma.project.create({ data: { name: "另一个", customerId: 客户, ownerId: 甲, creatorId: 甲, createdAt: 时(30) } });
    const 收2 = (await 冷项目分档(org, await 生效组织规则(), 时(43), 1)).get(乙);
    expect(收2?.待选?.length).toBe(1);
  });
});

describe("打开开关当天不一次涌出（在途的项目：已过 21 天、已过 43 天）", () => {
  it("50 个项目分别已冷 20～69 天：当天只有踩到各自 7 天坎的出行（补扫封顶 2，哪怕水位很旧），不是全部", async () => {
    const 现在 = 时(70);
    // 客户层面一直有动静（客户级沟通，不挂项目）：客户不会因为客户进公海把项目带走，这里只看冷项目自己的节奏
    await prisma.followUp.create({ data: { customerId: 客户, ownerId: 乙, type: "PHONE", title: "", content: "客户有跟进的具体内容记录", status: "已完成", occurredAt: 时(69), createdAt: 时(69) } });
    await prisma.project.delete({ where: { id: 项目 } });
    const 天们 = Array.from({ length: 50 }, (_, i) => 20 + i);
    for (const 天 of 天们) await prisma.project.create({ data: { name: `冷${天}`, customerId: 客户, ownerId: 乙, creatorId: 乙, createdAt: 时(70 - 天) } });
    const 全收 = await 冷项目分档(await 读组织(), await 生效组织规则(), 现在, 9999);
    const 收 = 全收.get(乙);
    const 上级收 = 全收.get(甲); // 乙的直属上级收「上级」那一档
    const 数 = (行们: { 数: number }[] | undefined) => (行们 ?? []).reduce((a, x) => a + x.数, 0);
    const 命中 = (起: number) => new Set(天们.filter((d) => d >= 起 && 冷命中(d, 起, 冷补扫封顶)));
    const 负 = 命中(冷项目新天数.标冷), 上 = 命中(冷项目新天数.抄上级), 待 = 命中(冷项目新天数.三选一);
    // 一人同一项目一天一行：负责人那层只扣掉他自己已在待选行里的
    expect(数(收?.待选)).toBe(待.size);
    expect(数(上级收?.上级)).toBe(上.size);
    expect(数(收?.负责)).toBe([...负].filter((d) => d < 冷项目新天数.三选一).length); // 到了三选一档（第 43 天起）在职负责人不再收普通行，只收待选（1214A 可改 3）；上级那行发给直属上级，不挡负责人自己的行
    // 不涌出：当天出行的项目数远少于已过 21 天的在途项目数，已过 43 天的在途里也只有踩坎的进待选
    const 已过21 = 天们.filter((d) => d >= 冷项目新天数.标冷).length;
    const 已过43 = 天们.filter((d) => d >= 冷项目新天数.三选一).length;
    expect(负.size).toBeLessThan(已过21 / 2);
    expect(待.size).toBeGreaterThan(0);
    expect(待.size).toBeLessThan(已过43 / 2);
  });
});
