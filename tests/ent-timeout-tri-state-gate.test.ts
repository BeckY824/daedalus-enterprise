/**
 * T-1174：企业版客户三态开着时项目超时回收不跑，写回收日、发提醒、预演、筛选的地方也都不能再说「某天回收」。
 * 「超时回收 × 三态」四种组合逐个入口对；时钟固定注入，数据虚构
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "乙", email: "yi", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 北京日期, 北京时刻 } from "./helpers/beijing-date";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 默认组织规则, 默认三态规则, type 组织规则 } from "@/lib/project-core/org-rules";
import { 超时回收日 } from "@/lib/project-core/timeout";
import { 公海超时收回, 超时预览 } from "@/lib/flows/timeout-reclaim"; import { 客户跟进后勾掉将回收提醒 } from "@/lib/biz-core/reclaim-day";
import { 读项目列表 } from "@/lib/project/list";
import { 读项目详情 } from "@/app/(app)/projects/[id]/load";
import { 项目沟通须知 } from "@/actions/project-followup-actions";
import { 建档向导数据 } from "@/app/(app)/projects/new/wizard-data";
import { 即将逾期紧筛 } from "@/lib/project/home-cards";
import { 即将逾期粗筛 } from "@/lib/project-core/home-cards";
import { 回收提醒 } from "@/lib/review/metrics";
import { 复盘概况of } from "@/packs/board/lib/review-extras-db";
import { 回收条们 } from "@/lib/project/review-extras";
import { 字典of } from "@/lib/project-core/stage-dict";
import { 钟上三态提醒 } from "@/lib/enterprise/tri-state-notice";

/** 注入的「现在」= 业务今天 10:00，别的时刻和日期都从它推 */
const 时 = (n: number) => 北京时刻(`${北京日期(n)} 10:00`);
const 现在 = 时(0);
const 规则 = (超时: boolean, 三态: boolean): 组织规则 => ({
  ...默认组织规则,
  超时回收: { ...默认组织规则.超时回收, 开: 超时, 节点天数: { 潜客培育: 3 } },
  三态: { ...默认三态规则, 开: 三态, 内贸: { ...默认三态规则.内贸, 沉睡: 10 } },
});
const 组合 = [[false, false], [false, true], [true, false], [true, true]] as const;

let 乙: string;
let 客户: string;
let 快到: string;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(现在);
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  const 建人 = async (email: string, name: string, role: string, bizRole: string) => {
    const id = (await prisma.user.create({ data: { email, name, title: "", role, password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: id, bizRole } });
    return id;
  };
  await 建人("boss", "老板", "ADMIN", "director");
  乙 = await 建人("yi", "乙", "SALES", "sales");
  mocks.user = { ...mocks.user, id: 乙 };
  客户 = (await prisma.customer.create({ data: { name: "客户甲", phone: "13800000001", salesOwnerId: 乙, createdAt: 时(-45) } })).id;
  await prisma.contact.create({ data: { name: "联系人甲", customerId: 客户 } });
  await setSetting("business", { projectMode: true });
  // 两天前建、3 天 → 明天回收
  快到 = (await prisma.project.create({ data: { name: "快到项目", customerId: 客户, ownerId: 乙, creatorId: 乙, createdAt: 时(-2) } })).id;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

const 存 = async (r: 组织规则) => { await setSetting("orgRules", r); invalidateSettingsCache(); };
const 将回收待办 = () => prisma.task.findMany({ where: { title: { contains: "再不跟进" } } });

describe.each(组合)("超时回收=%s 三态=%s", (超时, 三态) => {
  const 在跑 = 超时 && !三态;

  it("纯算法：回收日、首页筛、复盘回收提醒", () => {
    const r = 规则(超时, 三态);
    const 字典 = 字典of(true);
    const p = { phase: "线索", node: "潜客培育" };
    expect(超时回收日(r, p, 时(-2).toISOString(), 字典) !== null).toBe(在跑);
    expect(即将逾期粗筛(r, 字典, 现在) !== null).toBe(在跑);
    expect(即将逾期紧筛(r, 字典, 现在) !== null).toBe(在跑);
    const 数 = new Map([["潜客培育", 1]]);
    expect(回收提醒(r, 字典, 数).开).toBe(在跑);
    expect(回收条们(r, 字典, 数).开).toBe(在跑);
    // 开着但不在跑 = 被客户回收接管，界面不能说成没开
    expect(回收条们(r, 字典, 数).接管).toBe(r.超时回收.开 && !在跑 ? true : undefined);
  });

  it("夜扫：预览、收回、明天收的提醒", async () => {
    await 存(规则(超时, 三态));
    const 过期 = (await prisma.project.create({ data: { name: "过期项目", customerId: 客户, ownerId: 乙, creatorId: 乙, createdAt: 时(-14) } })).id;
    expect(await 超时预览(规则(超时, 三态), 现在)).toBe(在跑 ? 1 : 0);
    await 公海超时收回({ id: 乙, name: "乙" }, 现在);
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 过期 } })).pooledAt !== null).toBe(在跑);
    expect((await 将回收待办()).length).toBe(在跑 ? 1 : 0);
  });

  it("页面：列表、详情、记沟通预演、新建向导预估", async () => {
    await 存(规则(超时, 三态));
    const 行 = (await 读项目列表(mocks.user as never, {}, 公海超时收回)).行.find((x) => x.id === 快到)!;
    expect(!!行.回收日).toBe(在跑);
    expect(!!行.即将回收).toBe(在跑);
    const 详 = await 读项目详情(mocks.user as never, 快到);
    if (详.种 !== "有") throw new Error(`详情没读到：${详.种}`);
    expect(!!详.props.p.回收日).toBe(在跑);
    expect(!!详.props.p.回收预演).toBe(在跑);
    const 知 = await 项目沟通须知(快到);
    if (!知.ok || !知.能记) throw new Error("应当能记");
    expect(!!知.回收预演).toBe(在跑);
    expect(!!(await 建档向导数据(mocks.user as never)).企业?.回收预估).toBe(在跑);
  });
  // 依据：用户 12-25 一轮审看，任务页要分清「超时回收没开」和「三态接管」两种不摆
  it("复盘概况：超时回收和三态都开时才算三态接管", async () => {
    await 存(规则(超时, 三态));
    const { 概况 } = await 复盘概况of(undefined, mocks.user as never, "CNY");
    expect(概况.回收接管 === true).toBe(超时 && 三态);
    expect(概况.将回公海 === null).toBe(!在跑);
  });
});

describe("两个开关同开", () => {
  it("不把三态的提醒一起关掉：记跟进只勾项目超时那条，三态提醒照发", async () => {
    const r = 规则(true, true);
    await 存({ ...r, 超时回收: { ...r.超时回收, 起算日: 北京日期(-10) } });
    // 另一位没有项目的客户：从起算日（10 天前）到今天正好 10 天，今天进沉睡待定
    await prisma.customer.create({ data: { name: "客户乙", phone: "13800000002", salesOwnerId: 乙, createdAt: 时(-10) } });
    const 别的 = await prisma.task.create({ data: { title: "客户甲即将回收，尽快跟进", ownerId: 乙, customerId: 客户 } });
    await 客户跟进后勾掉将回收提醒(客户, 现在);
    expect((await prisma.task.findUniqueOrThrow({ where: { id: 别的.id } })).done).toBe(false);
    const 明细 = await 钟上三态提醒(现在);
    expect(明细).not.toBeNull();
    expect(await prisma.entNotice.count({ where: { userId: 乙, kind: "三态" } })).toBeGreaterThan(0);
  });

  it("不是企业版：三态那一格不影响项目超时回收", () => {
    vi.stubEnv("CRM_ENTERPRISE", "");
    expect(超时回收日(规则(true, true), { phase: "线索", node: "潜客培育" }, 时(-2).toISOString())).toBe(北京日期(1));
  });
});
