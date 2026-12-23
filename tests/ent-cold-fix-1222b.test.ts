/**
 * 1222B 冷项目三处（T-0884 / T-0851 / T-0852），提醒、三选一卡、列表、客户页冷标四个入口同一口径：
 *   - T-0884：三选一点「结束项目」只是送了复核的，照实记、照实说；验证没走完的不出卡、不进「等你选」；走完还冷的照常出卡
 *   - T-0851：待分配的线索不算冷项目；分给负责人后从分的那天重新数（现有换负责人归零）
 *   - T-0852：列表按北京日算到没到标冷那天，和提醒同一天出现
 * 时间：基 = 固定毫秒（北京 10:00），之后一律「基 + 天数」，不写日历日期。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "x@local", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { beijingDay } from "@/lib/business-clock";
import { 默认组织规则, 默认三态规则 } from "@/lib/project/org-rules";
import { 生效组织规则 } from "@/lib/project/org-rules-store";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 注入开关读取 } from "@/lib/capability";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 读组织 } from "@/lib/enterprise/org";
import { 冷项目三选一开关, 读三选一卡 } from "@/lib/enterprise/cold-choice";
import { 冷项目新天数 } from "@/lib/enterprise/cold-days";
import { 冷项目分档, 选择结果文字 } from "@/lib/enterprise/cold-project-remind";
import { 读冷项目列表 } from "@/lib/enterprise/cold-choice-list";
import { 读冷项目 } from "@/lib/enterprise/tri-state-detail";
import { 市场复核, 销售终验 } from "@/lib/project/lead-verify";
import { 冷项目三选一 } from "@/app/(app)/projects/cold-choice-actions";
import { 分配线索 } from "@/app/(app)/leads/assign-actions";

const 天 = 86_400_000;
const 基 = new Date(1_700_013_600_000).getTime();
const 零点 = new Date(`${beijingDay(new Date(基))}T00:00:00+08:00`).getTime();
const 过 = (n: number) => new Date(基 + n * 天);
const 档 = 冷项目新天数;
const 旧档 = 默认三态规则.冷项目;

type 人 = { id: string; name: string; role: string };
const 人们 = {} as Record<"甲" | "乙" | "市管" | "市场" | "总内" | "系", 人>;
let 客户: string, 还原: (() => void) | null = null;
const 开 = (v: boolean | undefined) => { 还原?.(); 还原 = 注入开关读取((k) => ((k as string) === 冷项目三选一开关 ? v : undefined)); };
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...mocks.user, id: u.id, name: u.name, role: u.role }; return 以谁的身份(u.id, fn); };
async function 造人(key: string, role: string, bizRole: string, line: string | null, managerId?: string): Promise<人> {
  const u = await raw.user.create({ data: { email: key, name: key, title: "", role, password: "x" } });
  await raw.entMember.create({ data: { userId: u.id, bizRole, ...(line ? { line } : {}), managerId: managerId ?? null } });
  return { id: u.id, name: key, role };
}
const 造项目 = async (补: Record<string, unknown> = {}) =>
  (await raw.project.create({ data: { name: "线索一", customerId: 客户, ownerId: 人们.乙.id, creatorId: 人们.市场.id, phase: "线索", node: "潜客培育", createdAt: 过(0), ...补 } })).id;
const 分档 = async (现在: Date) => 冷项目分档(await 读组织(), await 生效组织规则(), 现在);
const 待选数 = async (n: number) => ((await 分档(过(n))).get(人们.乙.id)?.待选 ?? []).reduce((a, x) => a + x.数, 0);
const 列表 = (现在: Date) => 以(人们.乙, () => 读冷项目列表(人们.乙, 现在));
/** 审计的 at 是库默认时刻（不跟注入时钟），挪到选的那天，再看第二天给直属上级的结果 */
const 次日结果 = async (选那天: number) => {
  await raw.auditLog.updateMany({ where: { summary: { startsWith: "冷项目三选一：" } }, data: { at: 过(选那天) } });
  const 名 = (id: string) => Object.values(人们).find((x) => x.id === id)?.name ?? id;
  return ((await 分档(过(选那天 + 1))).get(人们.甲.id)?.结果 ?? []).map((x) => 选择结果文字(x, 名));
};
const 结束 = (id: string) => 以(人们.乙, () => 冷项目三选一(id, "结束项目", { 无效原因: "联系方式无效" })) as Promise<{ ok: boolean; error?: string; 成了话?: string }>;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(基);
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  人们.甲 = await 造人("甲", "MANAGER", "sales_mgr", "内贸");
  人们.乙 = await 造人("乙", "SALES", "sales", "内贸", 人们.甲.id);
  人们.市管 = await 造人("市管", "SALES", "marketing_mgr", null);
  人们.市场 = await 造人("市场", "SALES", "channel_ops", null, 人们.市管.id);
  人们.总内 = await 造人("总内", "ADMIN", "director", "内贸");
  人们.系 = await 造人("系", "ADMIN", "director", null);
  客户 = (await raw.customer.create({ data: { name: "客户一", phone: "", salesOwnerId: 人们.乙.id, bizLine: "内贸", createdAt: 过(-60), contacts: { create: { name: "联系人", phone: "13900001234", isPrimary: true } } } })).id;
  await raw.entCustomerClock.create({ data: { customerId: 客户, state: "活跃", enteredDay: beijingDay(过(-1)) } });
  await setSetting("business", { projectMode: true });
  await setSetting("orgRules", { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: beijingDay(过(-1)) }, 三态: { ...默认三态规则, 开: true } });
  invalidateSettingsCache();
  忘掉企业版范围();
  开(true);
});
afterEach(() => {
  还原?.(); 还原 = null;
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  invalidateSettingsCache();
  忘掉企业版范围();
});

describe("T-0884 三选一点「结束项目」", () => {
  const 到 = 档.三选一;
  const 审计选 = async () => (await raw.auditLog.findMany({ where: { summary: { startsWith: "冷项目三选一：" } } })).map((x) => JSON.parse(x.detail ?? "{}").三选一);

  it("市场建的线索：只送市场复核 → 记「结束项目（待管理员复核）」、回的话说送复核、上级次日照实看到；卡、等你选都不再出，列表写在等复核", async () => {
    const id = await 造项目();
    vi.setSystemTime(过(到));
    expect(await 待选数(到)).toBe(1);
    const r = await 结束(id);
    expect(r.ok, r.error).toBe(true);
    expect(r.成了话).toContain("已送管理员复核");
    expect((await raw.project.findUniqueOrThrow({ where: { id } })).result).toBeNull();
    expect(await 审计选()).toEqual(["结束项目（待管理员复核）"]);
    expect(await 次日结果(到)).toEqual(["「客户一」冷项目：负责人 乙 选了结束项目（待管理员复核）"]);
    expect(await 读三选一卡(id, 人们.乙.id, 过(到))).toBeNull();
    for (const n of [到, 到 + 7]) expect(await 待选数(n), `第 ${n} 天`).toBe(0);
    expect((await 列表(过(到)))[0]).toMatchObject({ 到三选一: false, 验证中: true, 节点: "已送复核，等复核结果" });
  });

  it("没有市场管理：送管理员终判，照实写", async () => {
    await raw.entMember.update({ where: { userId: 人们.市管.id }, data: { bizRole: "sales", line: "内贸" } });
    忘掉企业版范围();
    const id = await 造项目();
    vi.setSystemTime(过(到));
    const r = await 结束(id);
    expect(r.ok, r.error).toBe(true);
    expect(r.成了话).toContain("管理员最终确认");
    expect(await 审计选()).toEqual(["结束项目（待管理员最终确认）"]);
    expect(await 读三选一卡(id, 人们.乙.id, 过(到))).toBeNull();
  });

  it("销售建的：当场结束，照旧记「结束项目」", async () => {
    const id = await 造项目({ creatorId: 人们.乙.id });
    vi.setSystemTime(过(到));
    expect((await 结束(id)).ok).toBe(true);
    expect((await raw.project.findUniqueOrThrow({ where: { id } })).result).toBe("线索流失");
    expect(await 审计选()).toEqual(["结束项目"]);
    expect(await 次日结果(到)).toEqual(["「客户一」冷项目：负责人 乙 选了结束项目"]);
  });

  it("复核判有效、负责人接受后项目还冷：照常出卡、照常进等你选；负责人还没接受（结束 / 放回仍被拦）先不出卡", async () => {
    const id = await 造项目();
    vi.setSystemTime(过(到));
    await 结束(id);
    expect(await 市场复核(人们.市管, id, true)).toEqual({ ok: true });
    expect(await 读三选一卡(id, 人们.乙.id, 过(到 + 7))).toBeNull();
    expect((await 列表(过(到 + 7)))[0]).toMatchObject({ 到三选一: false, 节点: "复核有结果了，等负责人在「线索验证」里处理" });
    expect((await 销售终验(人们.乙, id, true)).ok).toBe(true);
    expect(await 读三选一卡(id, 人们.乙.id, 过(到 + 7))).toMatchObject({ 能选: true, 天: 到 + 7 });
    expect(await 待选数(到 + 7)).toBe(1);
    expect((await 列表(过(到 + 7)))[0]).toMatchObject({ 到三选一: true });
  });

  it("开关关着：动作直接拒、什么都不送不记，没有卡和等你选", async () => {
    开(false);
    const id = await 造项目();
    vi.setSystemTime(过(到));
    expect((await 结束(id)).ok).toBe(false);
    expect(await raw.entLeadVerify.count()).toBe(0);
    expect(await 审计选()).toEqual([]);
    expect(await 读三选一卡(id, 人们.乙.id, 过(到))).toBeNull();
    expect(await 待选数(到)).toBe(0);
  });
});

describe("T-0851 待分配的线索不算冷项目", () => {
  it("开关开着：第 21 / 42 / 43 天提醒、卡、列表、客户页冷标都不出", async () => {
    const id = await 造项目({ awaitAssignAt: 过(0) });
    for (const n of [档.标冷, 档.推总管理, 档.三选一]) {
      expect(await 读冷项目([id], 过(n)), `第 ${n} 天冷标`).toEqual({});
      expect((await 分档(过(n))).size, `第 ${n} 天提醒`).toBe(0);
      expect(await 列表(过(n)), `第 ${n} 天列表`).toEqual([]);
      expect(await 读三选一卡(id, 人们.乙.id, 过(n))).toBeNull();
    }
  });

  it("开关关着（老天数）：到标冷、抄上级、推总管理那天冷标和提醒也不出；不是待分配的照旧出", async () => {
    开(false);
    const id = await 造项目({ awaitAssignAt: 过(0) });
    for (const n of [旧档.标冷, 旧档.抄上级, 旧档.推总管理]) {
      expect(await 读冷项目([id], 过(n))).toEqual({});
      expect((await 分档(过(n))).size, `第 ${n} 天`).toBe(0);
    }
    await raw.project.update({ where: { id }, data: { awaitAssignAt: null } });
    expect(Object.keys(await 读冷项目([id], 过(旧档.标冷)))).toEqual([id]);
    expect((await 分档(过(旧档.标冷))).size).toBe(1);
  });

  it("已经推到商机、待分配标记没清掉的：不是在等分配，照旧算冷、照旧提醒", async () => {
    const id = await 造项目({ phase: "商机", node: "需求确认", awaitAssignAt: 过(0) });
    expect(await 读冷项目([id], 过(档.标冷))).toEqual({ [id]: 档.标冷 });
    expect((await 分档(过(档.标冷))).get(人们.乙.id)?.负责).toHaveLength(1);
  });

  it("分给负责人后照常算：从分的那天重新数（现有换负责人归零），满 21 天才标冷、满 43 天才出卡", async () => {
    const id = await 造项目({ awaitAssignAt: 过(0), ownerId: 人们.市场.id });
    const 分 = 50;
    await setSetting(规则.线索分配.key, true);
    invalidateSettingsCache();
    vi.setSystemTime(过(分));
    const r = await 以(人们.系, () => 分配线索({ projectId: id, toUserId: 人们.乙.id }));
    expect(r, JSON.stringify(r)).toMatchObject({ ok: true });
    expect(await raw.project.findUniqueOrThrow({ where: { id } })).toMatchObject({ ownerId: 人们.乙.id, awaitAssignAt: null });
    // 换人痕的 at 走库默认时刻，挪到分的那天
    await raw.projectNodeLog.updateMany({ where: { projectId: id }, data: { at: 过(分) } });
    expect(await 读冷项目([id], 过(分 + 档.标冷 - 1))).toEqual({});
    expect(await 读冷项目([id], 过(分 + 档.标冷))).toEqual({ [id]: 档.标冷 });
    expect(await 读三选一卡(id, 人们.乙.id, 过(分 + 档.三选一 - 1))).toBeNull();
    expect(await 读三选一卡(id, 人们.乙.id, 过(分 + 档.三选一))).toMatchObject({ 天: 档.三选一 });
  });
});

describe("T-0852 列表按北京日算到没到标冷", () => {
  // 建档那天的几个钟点，都在第 21 个北京日的早上看
  const 早上 = (n: number) => new Date(零点 + n * 天 + 8 * 3600_000);
  it.each([["当天 0 点", 零点], ["当天 18 点", 零点 + 18 * 3600_000], ["当天最后一毫秒", 零点 + 天 - 1]])("%s 建的：第 20 天不列，第 21 天早上就列，和提醒同一天", async (_名, 建于) => {
    const id = await 造项目({ createdAt: new Date(建于) });
    expect(await 列表(new Date(零点 + 档.标冷 * 天 - 1))).toEqual([]);
    expect((await 列表(早上(档.标冷))).map((x) => [x.id, x.天])).toEqual([[id, 档.标冷]]);
    expect((await 分档(早上(档.标冷))).get(人们.乙.id)?.负责).toHaveLength(1);
  });

  it("第二天 0 点建的：第 21 天整天不列、不提醒", async () => {
    await 造项目({ createdAt: new Date(零点 + 天) });
    expect(await 列表(new Date(零点 + (档.标冷 + 1) * 天 - 1))).toEqual([]);
    expect((await 分档(早上(档.标冷))).size).toBe(0);
  });

  it("开关关着：列表照旧是空的", async () => {
    开(false);
    await 造项目({ createdAt: new Date(零点 + 18 * 3600_000) });
    expect(await 列表(早上(档.标冷))).toEqual([]);
  });
});
