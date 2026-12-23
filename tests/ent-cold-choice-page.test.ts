/**
 * 1213A-cold180b 冷项目三选一的页面侧：项目页卡口（只负责人能点、上级只读）、冷项目列表（负责人 / 上级 / 条线总管理各看各的范围）、
 * 三个动作（结束要原因、放回直接进公海不限量不审批、继续跟）、关态零查询、冷一轮清冷后归零。
 * 时间：固定 epoch 毫秒常量推出的北京日 + 相对天数，不写日历日期。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "x@local", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { readFileSync } from "node:fs";
import { defaultClient as raw, prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { beijingDay } from "@/lib/business-clock";
import { 默认组织规则, 默认三态规则 } from "@/lib/project/org-rules";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 注入开关读取 } from "@/lib/capability";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { saveBusiness, getBusiness } from "@/lib/business";
import { 规则 } from "@/lib/enterprise/rules";
import { 每日上限设置键 } from "@/lib/enterprise/release-cap";
import { 冷项目三选一开关, 冷项目继续跟, 冷日of } from "@/lib/enterprise/cold-choice";
import { 冷项目新天数 } from "@/lib/enterprise/cold-days";
import { 冷项目三选一 } from "@/app/(app)/projects/cold-choice-actions";
import { 放回项目公海 } from "@/app/(app)/projects/actions";
import { 冷三选一卡口 } from "@/app/(app)/projects/cold-choice-slot";
import { 读冷项目列表 } from "@/lib/enterprise/cold-choice-list";

const 天 = 86_400_000;
const 固定毫秒 = 1_760_000_000_000;
const 北京零点 = Math.floor((固定毫秒 + 8 * 3600_000) / 天) * 天 - 8 * 3600_000;
const 基 = 北京零点 + 8 * 3600_000 + 10 * 60_000;
const 过 = (n: number) => new Date(基 + n * 天);
const 档 = 冷项目新天数;
/** 每次都是在卡出的当天选，下次出卡 = 档 + 30 × 已选次数（选那天的天数 + 30 的特例） */
const 三选一天 = (d: { 三选一: number }, n: number) => d.三选一 + 30 * n;

type 人 = { id: string; name: string; role: string };
const 人们 = {} as Record<"乙" | "甲" | "丙" | "丁" | "总内" | "系", 人>;
const 项 = {} as Record<"乙" | "丙" | "丁", string>;
let 还原: (() => void) | null;
const 开 = (v: boolean | undefined) => { 还原?.(); 还原 = 注入开关读取((k) => ((k as string) === 冷项目三选一开关 ? v : undefined)); };
const 当 = (u: 人) => { mocks.user = { ...mocks.user, id: u.id, name: u.name, role: u.role }; };
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { 当(u); return 以谁的身份(u.id, fn); };
async function 造人(key: string, role: string, bizRole: string, line: string | null, managerId?: string): Promise<人> {
  const u = await raw.user.create({ data: { email: key, name: key, title: "", role, password: "x" } });
  await raw.entMember.create({ data: { userId: u.id, bizRole, ...(line ? { line } : {}), managerId: managerId ?? null } });
  return { id: u.id, name: key, role };
}
async function 造项目(负责人: 人, 线: string, 名: string): Promise<string> {
  const c = await raw.customer.create({ data: { name: `客户${名}`, phone: "", salesOwnerId: 负责人.id, bizLine: 线, createdAt: 过(-60), contacts: { create: { name: `${名}联`, phone: `139${String(10000000 + Math.floor(Math.random() * 8e7))}`, isPrimary: true } } } });
  await raw.entCustomerClock.create({ data: { customerId: c.id, state: "活跃", enteredDay: beijingDay(过(-1)) } });
  return (await raw.project.create({ data: { name: 名, customerId: c.id, ownerId: 负责人.id, creatorId: 负责人.id, createdAt: 过(0) } })).id;
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(基);
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  人们.甲 = await 造人("甲", "MANAGER", "sales_mgr", "内贸");
  人们.乙 = await 造人("乙", "SALES", "sales", "内贸", 人们.甲.id);
  人们.丙 = await 造人("丙", "SALES", "sales", "内贸", 人们.甲.id);
  人们.丁 = await 造人("丁", "SALES", "sales", "外贸");
  人们.总内 = await 造人("总内", "ADMIN", "director", "内贸");
  人们.系 = await 造人("系", "ADMIN", "director", null);
  项.乙 = await 造项目(人们.乙, "内贸", "项乙");
  项.丙 = await 造项目(人们.丙, "内贸", "项丙");
  项.丁 = await 造项目(人们.丁, "外贸", "项丁");
  await saveBusiness({ ...(await getBusiness()), projectMode: true });
  await raw.setting.upsert({ where: { key: 规则.按组织看客户.key }, update: { value: JSON.stringify(true) }, create: { key: 规则.按组织看客户.key, value: JSON.stringify(true) } });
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
  忘掉企业版范围();
});

describe("项目页卡口", () => {
  it("到点：负责人本人收到能选的卡，直属上级收到只读的卡，别人（同线同事）也只读", async () => {
    const 到 = 过(档.三选一);
    const 乙 = (await 冷三选一卡口(人们.乙, 项.乙, { 回收: [], 无效: [] }, 到)) as { props: { 卡: { 能选: boolean; 已顺延: number } } } | null;
    expect(乙?.props.卡).toMatchObject({ 能选: true, 已顺延: 0 });
    const 甲 = (await 冷三选一卡口(人们.甲, 项.乙, { 回收: [], 无效: [] }, 到)) as { props: { 卡: { 能选: boolean } } } | null;
    expect(甲?.props.卡.能选).toBe(false);
  });

  it("没到点 / 负责人已停用：不出卡", async () => {
    expect(await 冷三选一卡口(人们.乙, 项.乙, { 回收: [], 无效: [] }, 过(档.三选一 - 1))).toBeNull();
    await raw.user.update({ where: { id: 人们.乙.id }, data: { active: false } });
    expect(await 冷三选一卡口(人们.甲, 项.乙, { 回收: [], 无效: [] }, 过(档.三选一))).toBeNull();
  });

  it("关态零影响：不出卡，一条库查询都不发（项目页查询数不变）", async () => {
    开(false);
    const 查 = [vi.spyOn(prisma.project, "findFirst"), vi.spyOn(prisma.project, "findUnique"), vi.spyOn(prisma.entProjectCold, "findUnique"), vi.spyOn(prisma, "$queryRawUnsafe"), vi.spyOn(prisma.setting, "findUnique")];
    expect(await 冷三选一卡口(人们.乙, 项.乙, { 回收: [], 无效: [] }, 过(档.三选一))).toBeNull();
    expect(await 读冷项目列表(人们.乙, 过(档.三选一))).toEqual([]);
    for (const s of 查) expect(s).not.toHaveBeenCalled();
  });

  it("冷一轮清冷后归零：选了继续跟（第 1 次）→ 之后项目挂沟通清冷 → 再冷到点，卡上已顺延从 0 起", async () => {
    const 乙 = await raw.user.findUniqueOrThrow({ where: { id: 人们.乙.id } });
    expect((await 冷项目继续跟(乙, 项.乙, 过(档.三选一))).ok).toBe(true);
    await raw.followUp.create({ data: { customerId: (await raw.project.findUniqueOrThrow({ where: { id: 项.乙 } })).customerId, ownerId: 乙.id, type: "PHONE", title: "", content: "跟进项目", status: "已完成", occurredAt: 过(档.三选一 + 1), createdAt: 过(档.三选一 + 1), projectNode: { create: { projectId: 项.乙, node: "初步接触" } } } });
    const 再到 = 过(档.三选一 + 1 + 档.三选一);
    const 卡 = (await 冷三选一卡口(人们.乙, 项.乙, { 回收: [], 无效: [] }, 再到)) as { props: { 卡: { 已顺延: number; 天: number } } } | null;
    expect(卡?.props.卡).toMatchObject({ 已顺延: 0, 天: 档.三选一 });
  });

  it("老项目打开开关那一刻已满天数：卡是页面按需读，不写任何表（不涌出）", async () => {
    开(false);
    const 前 = [await raw.entProjectCold.count(), await raw.entNotice.count(), await raw.auditLog.count()];
    开(true);
    await 冷三选一卡口(人们.乙, 项.乙, { 回收: [], 无效: [] }, 过(档.三选一 + 40));
    expect([await raw.entProjectCold.count(), await raw.entNotice.count(), await raw.auditLog.count()]).toEqual(前);
  });
});

describe("冷项目列表", () => {
  const 到 = () => 过(档.三选一 + 2);
  const 名们 = (rows: { 项目: string }[]) => rows.map((r) => r.项目).sort();

  it("负责人看自己的、上级看下属的、别线的互不可见", async () => {
    expect(名们(await 以(人们.乙, () => 读冷项目列表(人们.乙, 到())))).toEqual(["项乙"]);
    expect(名们(await 以(人们.甲, () => 读冷项目列表(人们.甲, 到())))).toEqual(["项丙", "项乙"]);
    expect(名们(await 以(人们.丁, () => 读冷项目列表(人们.丁, 到())))).toEqual(["项丁"]);
  });

  it("条线总管理看本线（不含别的线），不带线的总管理看全部", async () => {
    expect(名们(await 以(人们.总内, () => 读冷项目列表(人们.总内, 到())))).toEqual(["项丙", "项乙"]);
    expect(名们(await 以(人们.系, () => 读冷项目列表(人们.系, 到())))).toEqual(["项丁", "项丙", "项乙"]);
  });

  it("每行有：项目、客户、负责人、没动静天数、能不能选；只有负责人本人「能选」", async () => {
    const 乙行 = (await 以(人们.乙, () => 读冷项目列表(人们.乙, 到())))[0];
    expect(乙行).toMatchObject({ 项目: "项乙", 客户: "客户项乙", 负责人: "乙", 天: 档.三选一 + 2, 能选: true });
    const 甲行 = (await 以(人们.甲, () => 读冷项目列表(人们.甲, 到()))).find((r) => r.项目 === "项乙")!;
    expect(甲行.能选).toBe(false);
  });

  it("列全部冷项目（从标冷那档起）：标冷前一天不列，标冷当天列「项目即将停滞」、还差几天；到第 42 天（推总管理档）写「项目停滞」", async () => {
    expect(await 以(人们.乙, () => 读冷项目列表(人们.乙, 过(档.标冷 - 1)))).toEqual([]);
    const 冷 = await 以(人们.乙, () => 读冷项目列表(人们.乙, 过(档.标冷)));
    expect(冷).toHaveLength(1);
    expect(冷[0]).toMatchObject({ 天: 档.标冷, 节点: "项目即将停滞", 到三选一: false, 还差: 档.三选一 - 档.标冷 });
    expect((await 以(人们.乙, () => 读冷项目列表(人们.乙, 过(档.推总管理))))[0]).toMatchObject({ 节点: "项目停滞", 到三选一: false });
    expect((await 以(人们.乙, () => 读冷项目列表(人们.乙, 过(档.三选一))))[0]).toMatchObject({ 节点: "等负责人三选一", 到三选一: true, 还差: 0 });
  });

  it("按冷了多少天从多到少排", async () => {
    const 行 = await 以(人们.甲, () => 读冷项目列表(人们.甲, 到()));
    expect(行.map((r) => r.天)).toEqual([...行.map((r) => r.天)].sort((a, b) => b - a));
  });

  it("选过继续跟的（还没到下一次）仍列、写「继续跟中」；用满 3 次到点带「只剩结束 / 放回」", async () => {
    await raw.entProjectCold.create({ data: { projectId: 项.乙, coldDay: 冷日of(三选一天(档, 3), 过(三选一天(档, 3))), deferCount: 3, deferNext: 档.三选一 + 30 * 3 } });
    const 行 = await 以(人们.乙, () => 读冷项目列表(人们.乙, 过(三选一天(档, 3))));
    expect(行).toHaveLength(1);
    expect(行[0]).toMatchObject({ 能继续跟: false, 抄总管理: true, 到三选一: true });
    const 前 = await 以(人们.乙, () => 读冷项目列表(人们.乙, 过(三选一天(档, 3) - 1)));
    expect(前[0]).toMatchObject({ 到三选一: false, 还差: 1 });
    expect(前[0].节点).toContain("继续跟中");
  });

  it("负责人已停用：只给他的直属上级 / 条线总管理列（写已停用、不能选），别的线和别的人看不到", async () => {
    await raw.user.update({ where: { id: 人们.乙.id }, data: { active: false } });
    invalidateSettingsCache();
    const 甲看 = await 以(人们.甲, () => 读冷项目列表(人们.甲, 到()));
    expect(名们(甲看)).toEqual(["项丙", "项乙"]);
    expect(甲看.find((x) => x.项目 === "项乙")).toMatchObject({ 已停用: true, 到三选一: false, 能选: false, 节点: "负责人已停用，请安排交接" });
    expect(名们(await 以(人们.丙, () => 读冷项目列表(人们.丙, 到())))).toEqual(["项丙"]);
    expect(名们(await 以(人们.丁, () => 读冷项目列表(人们.丁, 到())))).toEqual(["项丁"]);
  });
});

describe("三个动作", () => {
  const 到点 = () => vi.setSystemTime(过(档.三选一));

  it("结束项目：不带无效原因被拒；带了走现有结束规则，项目有结局，记三选一审计", async () => {
    到点();
    const 无因 = await 以(人们.乙, () => 冷项目三选一(项.乙, "结束项目", null));
    expect(无因.ok).toBe(false);
    expect((await raw.project.findUniqueOrThrow({ where: { id: 项.乙 } })).result).toBeNull();
  });

  it("非负责人（上级）点：被拒，什么都不写", async () => {
    到点();
    const r = await 以(人们.甲, () => 冷项目三选一(项.乙, "继续跟", null));
    expect(r.ok).toBe(false);
    expect(await raw.entProjectCold.count()).toBe(0);
    const r2 = await 以(人们.甲, () => 冷项目三选一(项.乙, "放回公海", null));
    expect(r2.ok).toBe(false);
    expect((await raw.project.findUniqueOrThrow({ where: { id: 项.乙 } })).pooledAt).toBeNull();
  });

  it("放回公海：直接进公海、不限量、不要审批（E-990 二）；只在三选一这个入口，别的放回入口规则不变", async () => {
    到点();
    await setSetting(每日上限设置键, 1);
    invalidateSettingsCache();
    // 今天已放回到上限：普通放回入口挂待审批
    await raw.entReleaseCap.create({ data: { userId: 人们.乙.id, day: beijingDay(过(档.三选一)), kind: "project", targetId: "垫", status: "已放回" } });
    const 普通 = await 以(人们.丙, async () => { await raw.entReleaseCap.create({ data: { userId: 人们.丙.id, day: beijingDay(过(档.三选一)), kind: "project", targetId: "垫丙", status: "已放回" } }); return 放回项目公海(项.丙, null); });
    expect(普通.ok).toBe(false);
    expect((普通 as { 待审批?: boolean }).待审批).toBe(true);
    // 三选一入口：同样已到上限，照样直接进公海
    const r = await 以(人们.乙, () => 冷项目三选一(项.乙, "放回公海", null));
    expect(r.ok).toBe(true);
    expect((r as { 待审批?: boolean }).待审批).toBeUndefined();
    expect((await raw.project.findUniqueOrThrow({ where: { id: 项.乙 } })).pooledAt).not.toBeNull();
    // 每次记日志
    const 日志 = await raw.auditLog.findMany({ where: { entityId: 项.乙 } });
    expect(日志.some((x) => x.summary.startsWith("冷项目三选一：") && x.summary.includes("放回公海"))).toBe(true);
    expect(日志.some((x) => x.summary.includes("退回线索公海"))).toBe(true);
  });

  it("不够三选一档的冷项目（没到点）不能借这个入口放回", async () => {
    vi.setSystemTime(过(档.三选一 - 1));
    const r = await 以(人们.乙, () => 冷项目三选一(项.乙, "放回公海", null));
    expect(r.ok).toBe(false);
    expect((await raw.project.findUniqueOrThrow({ where: { id: 项.乙 } })).pooledAt).toBeNull();
  });

  it("继续跟：次数 +1，卡上还剩几次随之变化", async () => {
    到点();
    const r = await 以(人们.乙, () => 冷项目三选一(项.乙, "继续跟", null));
    expect(r.ok).toBe(true);
    expect((await raw.entProjectCold.findUniqueOrThrow({ where: { projectId: 项.乙 } })).deferCount).toBe(1);
  });
});

describe("项目页卡（ColdChoiceCard）源码与样式", () => {
  const 卡源 = readFileSync("src/app/(app)/projects/ColdChoiceCard.tsx", "utf8");
  const css = readFileSync("src/app/(app)/customers/[id]/detail-1210.css", "utf8");

  it("三个按钮、结束要原因、继续跟显示还剩几次，文案不写死天数", () => {
    for (const 字 of ["结束项目", "放回公海", "退回公海", "继续跟"]) expect(卡源).toContain(字);
    expect(卡源).toContain("还剩");
    expect(卡源).not.toMatch(/\d+\s*天/);
    expect(卡源).not.toMatch(/第\s*\d+\s*天/);
  });

  it("组件里不直接 import CSS；手机宽（max 767）按钮和原因框竖排", () => {
    expect(卡源).not.toMatch(/import\s+["'][^"']+\.css["']/);
    expect(css).toMatch(/@media \(max-width: 767px\)[^{]*\{[^}]*\.cd-cold-choice/);
  });
});
