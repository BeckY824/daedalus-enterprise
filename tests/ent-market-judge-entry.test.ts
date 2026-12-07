/**
 * 市场建线索当场判合格 / 不合格（E-951，MQL = 市场判定）接进建线索入口：
 *   - 入口：建档只建客户（→ saveCustomer 项目分配）、建档向导（首页 AI 新线索卡同走它，项目.市场判定）、给客户建项目（客户页新增项目 / 首页卡「记到已有客户」，同样算建线索）
 *   - 开关关：不带判定照常建、不记；开着缺判定被拒、什么都不建
 *   - 合格配分配（记一行合格）；不合格转潜客培育缺下一步被拒；不合格终止缺原因被拒、给了原因走现有终止进程（线索流失）
 *   - 非市场成员（销售管理）开着开关也不受影响
 * 时钟：开关起点用固定毫秒常量，不写死日历日期
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null } as { id: string; name: string; email: string; role: string; title: string; avatar: null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => mocks.user, requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 自动分配不参与key } from "@/lib/enterprise/lead-assign";
import { 建档只建客户, 建档向导, type 建档向导输入 } from "@/app/(app)/projects/actions";
import { 给客户建项目 } from "@/app/(app)/customers/[id]/project-actions";
import { 写市场判定开关 } from "@/lib/enterprise/market-judge";
import { 市场判定步 } from "@/lib/enterprise/market-judge-core";
import { saveCustomer } from "@/app/(app)/customers/actions";
import { 读线索验证 } from "@/lib/project/lead-verify";
import { 读验证痕们 } from "@/lib/project/list";

afterAll(() => prisma.$disconnect());

const T0 = 1_000_000_000_000; // 固定毫秒常量：开关打开那一刻
let 老板: string, 市场: string, 销管: string;
const 当 = (id: string) => { mocks.user = { ...mocks.user, id, name: id }; };
let 号 = 0;

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  号 = 0;
  const 人 = async (email: string, bizRole: string, line: string | null = null) => {
    const id = (await prisma.user.create({ data: { email, name: email, title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: id, bizRole, line } });
    return id;
  };
  老板 = await 人("boss", "director");
  市场 = await 人("mkt", "marketing_mgr");
  销管 = await 人("smgr", "sales_mgr", "内贸");
  await 人("yi", "sales", "内贸");
  await setSetting(规则.线索分配.key, true);
  await setSetting(自动分配不参与key, { [老板]: "禁止", [销管]: "禁止" });
  当(市场);
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); });

const 开 = async () => { await 写市场判定开关(true, new Date(T0)); invalidateSettingsCache(); };
const 判们 = () => prisma.entLeadVerifyLog.findMany({ where: { step: 市场判定步 } });
const 现在 = () => new Date().toISOString();

function 只建(负责人: string, 项目分配?: unknown, 下一步?: string) {
  号++;
  return {
    客户: {
      name: `新客户${号}`, phone: `1390000${String(号).padStart(4, "0")}`, school: null, grade: null, major: null,
      followStatus: "待跟进", decisionStatus: "了解中", expectedSignAt: null, remark: null,
      salesOwnerId: 负责人, channelId: null, referrerCustomerId: null, touchpoint: "公司资源", 企业资料: { bizLine: "内贸" },
      ...(项目分配 === undefined ? {} : { 项目分配 }),
    },
    联系人: { name: "王经理", position: "采购", phone: "" },
    跟进: { type: "PHONE", content: "电话聊了需求", occurredAt: 现在(), ...(下一步 ? { 下一步 } : {}) },
  } as never;
}
function 向导(分配方式: number, 市场判定?: unknown, 下一步?: string, 负责人 = 市场) {
  const 入 = 只建(负责人) as unknown as 建档向导输入;
  return {
    ...入,
    项目: { name: "一期", amount: 0, currency: "CNY", ownerId: 负责人, 分配方式, 业务线: "内贸", ...(市场判定 === undefined ? {} : { 市场判定 }) },
    跟进: { ...入.跟进, 节点: "潜客培育", 明确回复: false, ...(下一步 ? { 下一步 } : {}) },
  } as 建档向导输入;
}
const 客户数 = () => prisma.customer.count();

/** 两个入口各自把「同一件事」建一次：分配方式 + 判定（+ 下一步），回统一的结果 */
const 入口们: { 名: string; 建: (分配方式: number, 判?: unknown, 下一步?: string) => Promise<{ ok: boolean; error?: string; customerId?: string }> }[] = [
  { 名: "建档只建客户（项目分配）", 建: (m, 判, 下) => 建档只建客户(只建(市场, { 分配方式: m, ...(判 === undefined ? {} : { 市场判定: 判 }) }, 下)) as never },
  { 名: "建档向导（含首页 AI 新线索卡）", 建: (m, 判, 下) => 建档向导(向导(m, 判, 下)) as never },
];

describe.each(入口们)("市场判定 · $名", ({ 建 }) => {
  it("开关关着：不带判定照常建，不记判定", async () => {
    const r = await 建(1);
    expect(r.ok, r.error).toBe(true);
    expect(await 判们()).toHaveLength(0);
  });

  it("开关开着：缺判定被拒，什么都不建", async () => {
    await 开();
    const r = await 建(1);
    expect(r).toMatchObject({ ok: false, error: "请先判一下这条线索合格还是不合格" });
    expect(await 客户数()).toBe(0);
    expect(await 判们()).toHaveLength(0);
  });

  it("判合格 + 自动分配：建成，同一事务记一行合格（谁判的）", async () => {
    await 开();
    const r = await 建(1, { 结论: "合格" });
    expect(r.ok, r.error).toBe(true);
    const 行们 = await 判们();
    expect(行们).toHaveLength(1);
    expect(行们[0]).toMatchObject({ verdict: "合格", reason: null, userId: 市场 });
    const p = await prisma.project.findFirstOrThrow({ where: { customerId: r.customerId } });
    expect(行们[0].projectId).toBe(p.id);
  });

  it("判合格但选了暂不分配：被拒", async () => {
    await 开();
    const r = await 建(3, { 结论: "合格" });
    expect(r.ok).toBe(false);
    expect(await 客户数()).toBe(0);
  });

  it("判不合格转潜客培育：缺下一步被拒；填了下一步建成，暂不分配、记一行不合格（去向潜客培育）", async () => {
    await 开();
    const 缺 = await 建(3, { 结论: "不合格", 去向: "潜客培育" });
    expect(缺).toMatchObject({ ok: false, error: "转潜客培育要填下一步（培育计划）" });
    expect(await 客户数()).toBe(0);
    const r = await 建(3, { 结论: "不合格", 去向: "潜客培育" }, "三天后再电话确认预算");
    expect(r.ok, r.error).toBe(true);
    expect(await 判们()).toMatchObject([{ verdict: "不合格", reason: "潜客培育", userId: 市场 }]);
    expect((await prisma.project.findFirstOrThrow({ where: { customerId: r.customerId } })).assignMode).toBe("暂不分配");
  });

  it("判不合格终止：缺原因被拒；给了原因建成并走现有终止进程（线索流失）", async () => {
    await 开();
    const 缺 = await 建(3, { 结论: "不合格", 去向: "终止" });
    expect(缺).toMatchObject({ ok: false, error: "判不合格选终止，要填终止原因" });
    expect(await 客户数()).toBe(0);
    const r = await 建(3, { 结论: "不合格", 去向: "终止", 原因: "客户明确不需要" });
    expect(r.ok, r.error).toBe(true);
    expect(await 判们()).toMatchObject([{ verdict: "不合格", reason: "终止", userId: 市场 }]);
    // P-看-06：市场成员是暂不分配项目的负责人兼创建人，能走终止进程
    const p = await prisma.project.findFirstOrThrow({ where: { customerId: r.customerId } });
    expect(p.result).toBe("线索流失");
  });
});

describe("市场判定 · 非市场成员不受影响", () => {
  it("销售管理开着开关建线索（建档向导）：不要判定、不记", async () => {
    await 开();
    当(销管);
    const r = await 建档向导(向导(3, undefined, undefined, 销管));
    expect((r as { ok: boolean; error?: string }).ok, (r as { error?: string }).error).toBe(true);
    expect(await 判们()).toHaveLength(0);
  });

  it("销售管理交了判定也忽略（不校验、不记）", async () => {
    await 开();
    当(销管);
    const r = await 建档向导(向导(3, { 结论: "乱写" }, undefined, 销管));
    expect((r as { ok: boolean }).ok).toBe(true);
    expect(await 判们()).toHaveLength(0);
  });
});

describe("市场判定 · 给客户建项目（客户页新增项目、首页卡记到已有客户）也算建线索", () => {
  /** 先在开关关着时建一位老客户（市场名下），再开开关给他新增项目 */
  async function 老客户() {
    const r = (await 建档只建客户(只建(市场, { 分配方式: 3 }))) as { ok: boolean; customerId?: string; error?: string };
    expect(r.ok, r.error).toBe(true);
    await 开();
    return r.customerId!;
  }
  const 建 = (customerId: string, 分配方式: number, 市场判定?: unknown, 下一步?: string) => 给客户建项目({
    customerId,
    项目: { name: "二期", amount: 0, currency: "CNY", ownerId: 市场, 分配方式, 业务线: "内贸", ...(市场判定 === undefined ? {} : { 市场判定 }) },
    跟进: { type: "PHONE", content: "再聊了需求", occurredAt: 现在(), 节点: "潜客培育", ...(下一步 ? { 下一步 } : {}) },
  } as never);

  it("开着缺判定被拒、不建项目", async () => {
    const id = await 老客户();
    const 前 = await prisma.project.count();
    const r = await 建(id, 1);
    expect(r).toMatchObject({ ok: false, error: "请先判一下这条线索合格还是不合格" });
    expect(await prisma.project.count()).toBe(前);
  });
  it("判合格 + 自动分配：建成，记一行合格挂在新项目上", async () => {
    const id = await 老客户();
    const r = await 建(id, 1, { 结论: "合格" });
    expect(r.ok, (r as { error?: string }).error).toBe(true);
    const 行们 = await 判们();
    expect(行们).toHaveLength(1);
    expect(行们[0]).toMatchObject({ verdict: "合格", userId: 市场, projectId: (r as { projectId: string }).projectId });
  });
  it("判不合格终止：给了原因建成，走终止进程（线索流失）", async () => {
    const id = await 老客户();
    const r = await 建(id, 3, { 结论: "不合格", 去向: "终止", 原因: "客户明确不需要" });
    expect(r.ok, (r as { error?: string }).error).toBe(true);
    expect(await 判们()).toMatchObject([{ verdict: "不合格", reason: "终止" }]);
    expect((await prisma.project.findUniqueOrThrow({ where: { id: (r as { projectId: string }).projectId } })).result).toBe("线索流失");
  });
  it("销售管理给已有客户建项目：不要判定、不记", async () => {
    const id = await 老客户();
    await prisma.customer.update({ where: { id }, data: { salesOwnerId: 销管 } });
    当(销管);
    const r = await 给客户建项目({
      customerId: id,
      项目: { name: "三期", amount: 0, currency: "CNY", ownerId: 销管, 分配方式: 3, 业务线: "内贸" },
      跟进: { type: "PHONE", content: "再聊", occurredAt: 现在(), 节点: "潜客培育" },
    } as never);
    expect(r.ok, (r as { error?: string }).error).toBe(true);
    expect(await 判们()).toHaveLength(0);
  });
});

describe("市场判定 · 判定行不混进线索验证时间线", () => {
  it("只有市场判定行：线索验证 痕 为空（面板空态仍「还没验证过」）、列表悬停全文不含该行", async () => {
    await 开();
    const r = (await 建档向导(向导(1, { 结论: "合格" }))) as { ok: boolean; customerId?: string; error?: string };
    expect(r.ok, r.error).toBe(true);
    expect(await 判们()).toHaveLength(1);
    const p = await prisma.project.findFirstOrThrow({ where: { customerId: r.customerId } });
    const 验 = await 读线索验证({ id: 市场, name: "mkt", email: "a@x", role: "SALES", title: "", avatar: null } as never, p as never);
    expect(验?.痕 ?? []).toHaveLength(0);
    const 全文 = await 读验证痕们([p.id]);
    expect(全文.get(p.id) ?? "").not.toContain(市场判定步);
    expect(全文.has(p.id)).toBe(false);
  });
});

describe("市场判定 · saveCustomer 直接新建不能绕过判定", () => {
  const 直建 = () => {
    const 入 = (只建(市场) as { 客户: Record<string, unknown> }).客户;
    return saveCustomer({ ...入, id: undefined, updatedAt: null, base: null } as never);
  };
  it("市场成员 + 开关开 + 不带项目分配 → 拒，什么都不建", async () => {
    await 开();
    const r = await 直建();
    expect(r).toMatchObject({ ok: false, error: "请先选项目分配方式并判合格 / 不合格" });
    expect(await 客户数()).toBe(0);
  });
  it("开关关 → 照旧能建", async () => {
    const r = await 直建();
    expect((r as { ok: boolean; error?: string }).ok, (r as { error?: string }).error).toBe(true);
  });
});

describe("设市场判定 · 开关入口", () => {
  it("非企业版：回「只有企业版有这个设置」，不写开关", async () => {
    const { 设市场判定 } = await import("@/app/(app)/leads/assign-actions");
    vi.stubEnv("CRM_ENTERPRISE", "");
    忘掉企业版范围();
    当(老板);
    expect(await 设市场判定(true)).toEqual({ ok: false, error: "只有企业版有这个设置" });
    vi.stubEnv("CRM_ENTERPRISE", "1");
    忘掉企业版范围();
    expect(await prisma.setting.count({ where: { key: { contains: "market_judge" } } })).toBe(0);
  });
});
