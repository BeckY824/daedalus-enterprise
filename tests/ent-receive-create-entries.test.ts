/**
 * T-0222 余项（1214A recv2）：入口真走。接收关着的人自己新建（负责人是自己）各入口「关 = 拦、库里没多一行」「开 = 照建」；
 * 市场 / 销售管理替别人建不拦这位建的人；过渡建（自动分配 / 公海捞取 / 指定时间）不拦、暂不分配要拦；个人自持（留在自己名下）要拦。
 * 线索录入 / 线索转化在企业版走老入口那句（「请在新建线索里录」），到不了这道判，所以不在这里；新线索（项目）= 建档向导那一路。
 * 数据全是编的；接收开关只认「关」，不依赖今天是不是休息日（存的是 接收 = false，主动方式休息日也拦）。
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { saveCustomer } from "@/app/(app)/customers/actions";
import { 建档向导, 建档只建客户 } from "@/app/(app)/projects/actions";
import { 给客户建项目 } from "@/app/(app)/customers/[id]/project-actions";
import { 执行导入, 预览导入 } from "@/app/(app)/customers/import-actions";
import { 接收现在 } from "@/lib/enterprise/receive-clock";
import { 存本人接收 } from "@/lib/enterprise/receive-self";
import { 自建不接收话, 过渡建 } from "@/lib/enterprise/receive-create";
import { BUSINESS_PRESETS } from "@/lib/business-config";
import { 字段表, 猜列 } from "@/lib/import/fields";

afterAll(() => prisma.$disconnect());
afterEach(() => { vi.unstubAllEnvs(); invalidateSettingsCache(); });

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 总管理: 人, 销管: 人, 销售: 人, 别人: 人;
let 号序 = 0;
const 造人 = async (key: string, role: string, bizRole: string, line?: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: key, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(line ? { line } : {}) } });
  return { id: u.id, name: key, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; 忘掉企业版范围(); invalidateSettingsCache(); return 以谁的身份(u.id, fn); };
const 新号 = () => `139100${String(++号序).padStart(5, "0")}`;
const 客户入参 = (负责: string, 名: string) => ({
  name: 名, phone: 新号(), school: null, grade: null, major: null, followStatus: "待跟进", decisionStatus: "了解中", expectedSignAt: null, remark: null,
  salesOwnerId: 负责, channelId: null, referrerCustomerId: null, touchpoint: "公司资源", 企业资料: { bizLine: "内贸" },
});
const 跟进 = { type: "PHONE", content: "电话聊了需求", occurredAt: new Date(接收现在().getTime() - 30 * 24 * 3600_000).toISOString(), 节点: "潜客培育", 明确回复: false };
const 向导入参 = (负责: string, 名: string, 分配方式?: number) => ({
  客户: 客户入参(负责, 名), 联系人: { name: "王经理", position: "采购", phone: 新号() },
  项目: { name: "一期", amount: 0, currency: "CNY", ownerId: 负责, 业务线: "内贸", ...(分配方式 === undefined ? {} : { 分配方式 }) }, 跟进, 向导页: true, // 真页面（ProjectWizard）交 true；首页 AI 卡不交（下面「首页 AI 建档卡」组钉住：服务端按最终负责人判，替别人建不误拦）
}) as never;
const 只建入参 = (负责: string, 名: string) => ({ 客户: 客户入参(负责, 名), 联系人: { name: "李经理", position: "采购", phone: "" }, 跟进 }) as never;
const 行数 = async () => ({ 客户: await prisma.customer.count(), 项目: await prisma.project.count(), 联系人: await prisma.contact.count() });
const 关接收 = (u: 人) => 存本人接收(u.id, { 接收: false });
const 拦了 = (r: unknown) => (r as { ok?: boolean; error?: string }).ok === false && (r as { error?: string }).error === 自建不接收话;
const 成了 = (r: unknown) => (r as { ok?: boolean }).ok === true;

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  总管理 = await 造人("director", "ADMIN", "director");
  销管 = await 造人("mgr", "MANAGER", "sales_mgr");
  销售 = await 造人("sales", "SALES", "sales");
  别人 = await 造人("other", "SALES", "sales", "内贸");
});

describe("新建客户（saveCustomer，含首页 AI 建档卡 / 手机宽走的同一动作）", () => {
  it("关：拦（原句）、库里不多行；开：照建", async () => {
    await 关接收(销售);
    const 前 = await 行数();
    expect(拦了(await 以(销售, () => saveCustomer(客户入参(销售.id, "示例关着") as never)))).toBe(true);
    expect(await 行数()).toEqual(前);
    await 存本人接收(销售.id, { 接收: true });
    const r = await 以(销售, () => saveCustomer(客户入参(销售.id, "开着") as never));
    expect(成了(r), JSON.stringify(r)).toBe(true);
    expect((await 行数()).客户).toBe(前.客户 + 1);
  });
  it("总管理替别人建（自己关着）：不拦、建出来", async () => {
    await 关接收(总管理);
    const r = await 以(总管理, () => saveCustomer(客户入参(别人.id, "替别人建") as never));
    expect(成了(r), JSON.stringify(r)).toBe(true);
    expect(await prisma.customer.count({ where: { name: "替别人建" } })).toBe(1);
  });
});

describe("建档向导（新客户 + 项目，含新线索）", () => {
  it("关：拦、不多行；开：照建", async () => {
    await 关接收(销售);
    const 前 = await 行数();
    expect(拦了(await 以(销售, () => 建档向导(向导入参(销售.id, "向导关着"))))).toBe(true);
    expect(await 行数()).toEqual(前);
    await 存本人接收(销售.id, { 接收: true });
    const r = await 以(销售, () => 建档向导(向导入参(销售.id, "向导开着")));
    expect(成了(r), JSON.stringify(r)).toBe(true);
    expect((await 行数()).项目).toBe(前.项目 + 1);
  });
  it("个人自持（分配方式 4，留在自己名下）：关着照拦", async () => {
    await 关接收(销售);
    const 前 = await 行数();
    expect(拦了(await 以(销售, () => 建档向导(向导入参(销售.id, "自持关着", 4))))).toBe(true);
    expect(await 行数()).toEqual(前);
  });
  it("总管理替别人建（自己关着）：不拦这位建的人", async () => {
    await 关接收(总管理);
    const r = await 以(总管理, () => 建档向导(向导入参(别人.id, "向导替别人", 0)));
    expect(r, JSON.stringify(r)).not.toMatchObject({ error: 自建不接收话 });
    expect(成了(r), JSON.stringify(r)).toBe(true);
  });
  it("暂不分配（向导页）：关着拦、不多行", async () => {
    await 关接收(销售);
    const 前 = await 行数();
    expect(拦了(await 以(销售, () => 建档向导(向导入参(销售.id, "向导暂不关着", 3))))).toBe(true);
    expect(await 行数()).toEqual(前);
  });
  it("销售管理替别人建项目（自己关着）：不拦，客户留在建的人名下（总控定：上线告知写明）", async () => {
    await 关接收(销管);
    const r = await 以(销管, () => 建档向导(向导入参(别人.id, "管替别人建", 0)));
    expect(成了(r), JSON.stringify(r)).toBe(true);
    const c = await prisma.customer.findFirstOrThrow({ where: { name: "管替别人建" } });
    expect(c.salesOwnerId).toBe(销管.id);
    expect((await prisma.project.findFirstOrThrow({ where: { customerId: c.id } })).ownerId).toBe(别人.id);
  });
});

describe("首页 AI 建档卡（建档向导不带向导页：客户那一步没带入口，由服务端按最终负责人判）", () => {
  const AI入参 = (负责: string, 名: string, 分配方式?: number) => { const { 向导页: _略, ...余 } = 向导入参(负责, 名, 分配方式) as unknown as Record<string, unknown>; return 余 as never; };
  it("关 + 别人负责：照建（客户落建的人名下，不误拦）", async () => {
    await 关接收(总管理);
    const r = await 以(总管理, () => 建档向导(AI入参(别人.id, "AI替别人", 0)));
    expect(成了(r), JSON.stringify(r)).toBe(true);
    expect(await prisma.customer.count({ where: { name: "AI替别人" } })).toBe(1);
    expect(await prisma.project.count()).toBe(1);
  });
  it("关 + 自己负责：拦、库里不多行；开：照建", async () => {
    await 关接收(销售);
    const 前 = await 行数();
    expect(拦了(await 以(销售, () => 建档向导(AI入参(销售.id, "AI自建关着"))))).toBe(true);
    expect(拦了(await 以(销售, () => 建档向导(AI入参(销售.id, "AI自持关着", 4))))).toBe(true);
    expect(await 行数()).toEqual(前);
    await 存本人接收(销售.id, { 接收: true });
    const r = await 以(销售, () => 建档向导(AI入参(销售.id, "AI自建开着")));
    expect(成了(r), JSON.stringify(r)).toBe(true);
    expect((await 行数()).项目).toBe(前.项目 + 1);
  });
  it("关 + 暂不分配：拦、库里不多行（Even E-1111「关闭时连新建都不允许」：建好就算他持有）；开：照建", async () => {
    await 关接收(销售);
    const 前 = await 行数();
    expect(拦了(await 以(销售, () => 建档向导(AI入参(销售.id, "AI暂不分配", 3))))).toBe(true);
    expect(await 行数()).toEqual(前);
    await 存本人接收(销售.id, { 接收: true });
    const r = await 以(销售, () => 建档向导(AI入参(销售.id, "AI暂不分配开着", 3)));
    expect(成了(r), JSON.stringify(r)).toBe(true);
  });
  it("直调 saveCustomer 传「建档向导」入口字样不能绕过（放行只认服务端登记的接着）", async () => {
    await 关接收(销售);
    const 前 = await 行数();
    expect(拦了(await 以(销售, () => saveCustomer(客户入参(销售.id, "伪造入口") as never, undefined, "建档向导")))).toBe(true);
    expect(await 行数()).toEqual(前);
  });
});

describe("建档只建客户", () => {
  it("关：拦、不多行；开：照建", async () => {
    await 关接收(销售);
    const 前 = await 行数();
    expect(拦了(await 以(销售, () => 建档只建客户(只建入参(销售.id, "只建关着"))))).toBe(true);
    expect(await 行数()).toEqual(前);
    await 存本人接收(销售.id, { 接收: true });
    const r = await 以(销售, () => 建档只建客户(只建入参(销售.id, "只建开着")));
    expect(成了(r), JSON.stringify(r)).toBe(true);
    expect((await 行数()).客户).toBe(前.客户 + 1);
  });
});

describe("建档只建客户：市场成员选项目分配方式（关着）", () => {
  let 市场: 人;
  beforeEach(async () => {
    市场 = await 造人("mkt", "SALES", "marketing_mgr");
    await setSetting(规则.线索分配.key, true);
    await 关接收(市场);
  });
  const 只建分配 = (负责: string, 名: string, 分配方式: number) => ({ ...(只建入参(负责, 名) as unknown as Record<string, unknown>), 客户: { ...客户入参(负责, 名), 项目分配: { 分配方式 } } }) as never;
  it("指定分配、负责人是自己：拦、不多行；指定别人：照建", async () => {
    const 前 = await 行数();
    expect(拦了(await 以(市场, () => 建档只建客户(只建分配(市场.id, "市场指定自己", 0))))).toBe(true);
    expect(await 行数()).toEqual(前);
    const r = await 以(市场, () => 建档只建客户(只建分配(别人.id, "市场指定别人", 0)));
    expect(成了(r), JSON.stringify(r)).toBe(true);
    expect(await prisma.customer.count({ where: { name: "市场指定别人" } })).toBe(1);
  });
  it("暂不分配：拦、不多行；自动分配（过渡建）不拦", async () => {
    const 前 = await 行数();
    expect(拦了(await 以(市场, () => 建档只建客户(只建分配(市场.id, "市场暂不分配", 3))))).toBe(true);
    expect(await 行数()).toEqual(前);
    const r = await 以(市场, () => 建档只建客户(只建分配(市场.id, "市场自动分配", 1)));
    expect(r, JSON.stringify(r)).not.toMatchObject({ error: 自建不接收话 });
  });
});

describe("同号协同在前：关着的人录一个已有人跟的号码，只往现有项目记一笔、不新建（拦住不挡这一笔）", () => {
  const 号 = "13800138001";
  const 现有 = async () => {
    const c = await prisma.customer.create({ data: { name: "现有客户", phone: "", salesOwnerId: 别人.id, bizLine: "内贸", contacts: { create: { name: "", phone: 号, isPrimary: true } } } });
    const p = await prisma.project.create({ data: { name: "现有项目", customerId: c.id, ownerId: 别人.id, creatorId: 别人.id, phase: "线索", node: "潜客培育" } });
    return { c, p };
  };
  const 带号 = (入: Record<string, unknown>) => ({ ...入, 客户: { ...(入.客户 as object), phone: "", 企业号码: { 类型: "手机号", 值: 号 } } }) as never;
  it("建档向导：关着也记上，不多客户 / 项目", async () => {
    const { c } = await 现有();
    await 关接收(销售);
    const 前 = await 行数();
    const r = await 以(销售, () => 建档向导(带号(向导入参(销售.id, "同号向导") as unknown as Record<string, unknown>)));
    expect(r).toMatchObject({ ok: false, 同号协同: true });
    expect(await 行数()).toEqual(前);
    expect(await prisma.followUp.count({ where: { customerId: c.id } })).toBeGreaterThan(0);
  });
  it("建档只建客户：关着也记上，不多客户", async () => {
    const { c } = await 现有();
    await 关接收(销售);
    const 前 = await 行数();
    const r = await 以(销售, () => 建档只建客户(带号(只建入参(销售.id, "同号只建") as unknown as Record<string, unknown>)));
    expect(r).toMatchObject({ ok: false, 同号协同: true });
    expect(await 行数()).toEqual(前);
    expect(await prisma.followUp.count({ where: { customerId: c.id } })).toBeGreaterThan(0);
  });
});

describe("客户下新建项目", () => {
  const 入参 = (客户id: string, 负责: string, 分配方式?: number) => ({ customerId: 客户id, 项目: { name: "新一单", amount: 0, currency: "CNY", ownerId: 负责, 业务线: "内贸", ...(分配方式 === undefined ? {} : { 分配方式 }) }, 跟进 }) as never;
  it("关：拦、不多项目；开：照建；个人自持关着照拦", async () => {
    const c = await prisma.customer.create({ data: { name: "自己的客户", phone: 新号(), salesOwnerId: 销售.id, bizLine: "内贸" } });
    await 关接收(销售);
    expect(拦了(await 以(销售, () => 给客户建项目(入参(c.id, 销售.id))))).toBe(true);
    expect(拦了(await 以(销售, () => 给客户建项目(入参(c.id, 销售.id, 4))))).toBe(true);
    expect(await prisma.project.count({ where: { customerId: c.id } })).toBe(0);
    await 存本人接收(销售.id, { 接收: true });
    const r = await 以(销售, () => 给客户建项目(入参(c.id, 销售.id)));
    expect(成了(r), JSON.stringify(r)).toBe(true);
    expect(await prisma.project.count({ where: { customerId: c.id } })).toBe(1);
  });
});

describe("Excel 导入（总管理，新行都落在自己名下）", () => {
  const 表头 = ["姓名", "手机"];
  const 方案 = (数据: string[][]) => ({ 表头, 数据, 映射: 猜列(表头, 字段表(BUSINESS_PRESETS["通用销售"])), 重复行: "补空" as const });
  it("关：预览写出「有 N 行是新增，因你的接收关着或被暂停，不会建」，真导入新建行进不了、库里不多客户；开：照建、预览没有这句", async () => {
    await 关接收(总管理);
    const 数据 = [["导入甲", 新号()], ["导入乙", 新号()]];
    const 看 = await 以(总管理, () => 预览导入(方案(数据)));
    if (!看.ok) throw new Error(看.error);
    expect(看.预览.新建被拦).toEqual({ 行: 2, 话: 自建不接收话 });
    const 关 = await 以(总管理, () => 执行导入(方案(数据), "a.xlsx"));
    if (!关.ok) throw new Error(关.error);
    expect([关.新建, 关.进不了]).toEqual([0, 2]);
    expect(await prisma.customer.count()).toBe(0);
    await 存本人接收(总管理.id, { 接收: true });
    const 看2 = await 以(总管理, () => 预览导入(方案(数据)));
    if (!看2.ok) throw new Error(看2.error);
    expect(看2.预览.新建被拦).toBeUndefined();
    const 开 = await 以(总管理, () => 执行导入(方案(数据), "b.xlsx"));
    if (!开.ok) throw new Error(开.error);
    expect(开.新建).toBe(2);
    expect(await prisma.customer.count()).toBe(2);
  });
});

describe("过渡建不拦（自动分配 / 公海捞取 / 指定时间）；暂不分配不是过渡建", () => {
  it("过渡建：1 自动、2 公海捞取、有定时 = true；0 指定、3 暂不分配、4 个人自持、没选 = false", () => {
    expect([1, 2].map((i) => 过渡建(i, null))).toEqual([true, true]);
    expect([0, 3, 4, undefined, null].map((i) => 过渡建(i, null))).toEqual([false, false, false, false, false]);
    expect([0, 4].map((i) => 过渡建(i, { 接手人: "x" }))).toEqual([true, true]);
  });
});
