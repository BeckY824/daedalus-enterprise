/**
 * 只读建档人（E-846 / E-1122）看不到金额：真实角色 + 真实取数。
 * 渠道运营、市场管理建档的客户分给销售后，他们打开客户页：
 *   1. 页面传给浏览器的项目行（page.tsx 的 项目们，RSC payload）里别人负责的项目不带预计 / 合同金额和币种；同客户下他自己负责的项目照常带；
 *   2. 「历史变更」弹窗（读项目历史们 / 读项目历史）：别人负责的项目整条去掉开票类记录（可开票金额、手改前后），条数跟着不算；
 *      不是金额的记录（转让、放回公海）一条不少；自己负责的项目照常有开票记录。
 * 有权的人（负责销售、销售管理、总管理、项目组员）和普通销售建档人：照常。
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NOT_FOUND"); },
  redirect: (url: string) => { throw new Error(`REDIRECT:${url}`); },
}));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});
vi.mock("@/app/(app)/projects/[id]/ProjectDetail", () => ({ default: () => null }));
vi.mock("@/app/(app)/projects/[id]/SameNumberBanner", () => ({ default: () => null }));
vi.mock("@/app/(app)/customers/[id]/CustomerDetail", () => ({ default: () => null }));

import { readFileSync } from "node:fs";
import type { ReactElement } from "react";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import CustomerPage from "@/app/(app)/customers/[id]/page";
import { 读项目历史们, 读项目历史 } from "@/app/(app)/customers/[id]/history-actions";
import { 清看不到项目的金额 } from "@/app/(app)/customers/[id]/project-zone";
import { 写能力开关 } from "@/lib/capability-store";
import { 放回留痕字段 } from "@/lib/enterprise/pool-release-trace";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
const 造人 = async (key: string, bizRole: string, managerId?: string, role = "SALES"): Promise<人> => {
  const email = `${key}@x`;
  const u = await prisma.user.create({ data: { email, name: key, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(managerId ? { managerId } : {}) } });
  return { id: u.id, name: key, email, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };

type 页项目 = { id: string; amount: number; currency: string; contractAmount?: number | null; contractCurrency?: string | null };
const 页项目们 = async (u: 人, 客户: string): Promise<页项目[]> => {
  const el = (await 以(u, () => CustomerPage({ params: Promise.resolve({ id: 客户 }), searchParams: Promise.resolve({}) } as never))) as ReactElement<{ 项目们: 页项目[] | null }>;
  return el.props.项目们 ?? [];
};
type 事件 = { 标: string; 文: string; 因: string[] };
const 抽事件 = (行们: unknown[]): 事件[] => (行们 as { 种: string; 事件?: 事件; 事件们?: 事件[] }[]).flatMap((r) => (r.种 === "事件" ? [r.事件!] : r.事件们 ?? []));

const 钱 = { 预计: 111111, 合同: 222222, 自己预计: 333333, 自己合同: 444444, 开票: 765432, 改前: 654321, 自己开票: 987654 };
const 钱串 = /111,?111|222,?222|765,?432|654,?321/;
let 渠运: 人, 市管: 人, 甲: 人, 乙: 人, 销售管理: 人, 总管: 人, 组员: 人, 丙: 人;
let K1: string, K2: string, K3: string;
let P1: string, P2: string, P3: string, P4: string, P5: string;

async function 开票痕(projectId: string, 负责人: string, 额: number) {
  await prisma.auditLog.create({ data: { action: "invoice", entity: "Project", entityId: projectId, userId: 总管.id, userName: "zong", summary: "标为已开票", detail: JSON.stringify({ 负责人, 可开票金额: 额, 已手改: false, 币种: "CNY" }) } });
  await prisma.auditLog.create({ data: { action: "invoice-amount", entity: "Project", entityId: projectId, userId: 总管.id, userName: "zong", summary: "手改可开票金额", detail: JSON.stringify({ 改前: 钱.改前, 改后: 额, 改后已手改: true, 币种: "CNY", 负责人 }) } });
}

beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  await setSetting("enterprise.rule.org_scope", true);
  销售管理 = await 造人("smgr", "sales_mgr");
  总管 = await 造人("zong", "director", undefined, "ADMIN");
  甲 = await 造人("jia", "sales", 销售管理.id);
  乙 = await 造人("yi", "sales", 销售管理.id);
  组员 = await 造人("zu", "sales", 销售管理.id);
  丙 = await 造人("bing", "sales");
  市管 = await 造人("shiguan", "marketing_mgr");
  渠运 = await 造人("quyun", "channel_ops", 市管.id);
  const 客 = (name: string, owner: string, creator: string) => prisma.customer.create({ data: { name, phone: "", salesOwnerId: owner, creator: { create: { userId: creator } } } }).then((c) => c.id);
  K1 = await 客("渠运建的客户", 甲.id, 渠运.id);
  K2 = await 客("市管建的客户", 甲.id, 市管.id);
  K3 = await 客("销售建的客户", 丙.id, 丙.id);
  const 项 = (name: string, customerId: string, ownerId: string, creatorId: string, amount: number, contractAmount: number) =>
    prisma.project.create({ data: { name, customerId, ownerId, creatorId, phase: "订单", node: "生产备货", amount, currency: "USD", contractAmount, contractCurrency: "EUR" } }).then((p) => p.id);
  // K1：甲负责、渠运建（渠运只读）；渠运自己负责的另一个项目；乙负责的第三个项目（组员加入）
  P1 = await 项("渠运建甲负责", K1, 甲.id, 渠运.id, 钱.预计, 钱.合同);
  P2 = await 项("渠运自己负责", K1, 渠运.id, 渠运.id, 钱.自己预计, 钱.自己合同);
  P3 = await 项("乙负责", K1, 乙.id, 乙.id, 555555, 666666);
  await prisma.projectMember.create({ data: { projectId: P1, userId: 组员.id, inviteStatus: "JOINED" } });
  P4 = await 项("市管建甲负责", K2, 甲.id, 市管.id, 钱.预计, 钱.合同);
  P5 = await 项("销售自建自负责", K3, 丙.id, 丙.id, 钱.自己预计, 钱.自己合同);
  for (const [p, 负] of [[P1, 甲.id], [P4, 甲.id]] as const) await 开票痕(p, 负, 钱.开票);
  await 开票痕(P2, 渠运.id, 钱.自己开票);
  await 开票痕(P5, 丙.id, 钱.自己开票);
  // 不是金额的记录：转让、放回公海留痕，必须一条不少
  for (const p of [P1, P4]) {
    await prisma.projectNodeLog.create({ data: { projectId: p, userId: 渠运.id, kind: "transfer", fromOwnerId: 渠运.id, toOwnerId: 甲.id, toPhase: "订单", toNode: "生产备货", reason: "市场分配给销售" } });
    await prisma.auditLog.create({ data: { action: "update", entity: "Project", entityId: p, userId: 甲.id, userName: "jia", summary: "放回公海留痕", detail: JSON.stringify([{ 字段: 放回留痕字段, 原值: "", 新值: "管理员代放回" }]) } });
  }
  忘掉企业版范围();
});
afterAll(async () => { vi.unstubAllEnvs(); invalidateSettingsCache(); await prisma.$disconnect(); });

const 历史项目 = async (u: 人, 客户: string, 项目: string) => {
  const 们 = await 以(u, () => 读项目历史们(客户, 项目));
  if (!们.ok) throw new Error(`读项目历史们：${们.error}`);
  const 页 = await 以(u, () => 读项目历史(客户, 项目));
  if (!页.ok) throw new Error(`读项目历史：${页.error}`);
  return { 们, 展开: 们.展开, 页 };
};
const 条数 = (r: Awaited<ReturnType<typeof 历史项目>>, 项目: string) => r.们.项目们.find((p) => p.id === 项目)?.条数;

describe("页面取数链：项目们（RSC payload）", () => {
  it.each([["渠道运营", () => 渠运, () => K1, () => P1], ["市场管理", () => 市管, () => K2, () => P4]] as const)(
    "%s建档的客户：别人负责的项目不带预计 / 合同金额和币种",
    async (_n, 谁, 客, 项) => {
      const 行 = (await 页项目们(谁(), 客())).find((p) => p.id === 项())!;
      expect(行.amount).toBe(0);
      expect(行.currency).toBe("");
      expect(行.contractAmount).toBeNull();
      expect(行.contractCurrency).toBeNull();
      expect(JSON.stringify(await 页项目们(谁(), 客()))).not.toMatch(/111,?111|222,?222/);
    },
  );

  it("渠道运营：同客户下自己负责的项目照常带钱，别人的（甲）没有", async () => {
    const 们 = await 页项目们(渠运, K1);
    const 自己 = 们.find((p) => p.id === P2)!;
    expect([自己.amount, 自己.currency, 自己.contractAmount, 自己.contractCurrency]).toEqual([钱.自己预计, "USD", 钱.自己合同, "EUR"]);
    expect(们.find((p) => p.id === P1)).toMatchObject({ amount: 0, currency: "", contractAmount: null, contractCurrency: null });
  });

  it.each([["负责销售", () => 甲], ["销售管理", () => 销售管理], ["总管理", () => 总管], ["项目组员", () => 组员]] as const)("%s：P1 的金额照常", async (_n, 谁) => {
    const 行 = (await 页项目们(谁(), K1)).find((p) => p.id === P1)!;
    expect([行.amount, 行.currency, 行.contractAmount, 行.contractCurrency]).toEqual([钱.预计, "USD", 钱.合同, "EUR"]);
  });

  it("普通销售建档人（自己负责）：不变", async () => {
    const 行 = (await 页项目们(丙, K3)).find((p) => p.id === P5)!;
    expect([行.amount, 行.currency, 行.contractAmount, 行.contractCurrency]).toEqual([钱.自己预计, "USD", 钱.自己合同, "EUR"]);
  });

  it("纯函数：不在集合里的行清，在集合里的原样，null 原样", () => {
    const a = { id: "a", amount: 1, currency: "USD", contractAmount: 2, contractCurrency: "EUR" };
    const b = { ...a, id: "b" };
    const [x, y] = 清看不到项目的金额([a, b], new Set(["b"]))!;
    expect(x).toMatchObject({ amount: 0, currency: "", contractAmount: null, contractCurrency: null });
    expect(y).toEqual(b);
    expect(清看不到项目的金额(null, new Set())).toBeNull();
  });
  it("纯函数：结算开着多带的结算金额、币种、状态也清（不在集合里的行）：整行序列化后找不到尾号", () => {
    const 带结算 = { id: "a", amount: 1, currency: "USD", contractAmount: 2, contractCurrency: "EUR", settleAmount: 555551, settleCurrency: "JPY", settleStatus: "已确认" };
    const [r] = 清看不到项目的金额([带结算], new Set())! as Record<string, unknown>[];
    expect(JSON.stringify(r)).not.toMatch(/555551|JPY|已确认/);
    expect(清看不到项目的金额([带结算], new Set(["a"]))![0]).toEqual(带结算);
  });

  it("真实取数链：财务管理开着，渠道运营看别人负责的项目没有结算三列，自己负责的照常有", async () => {
    await prisma.project.update({ where: { id: P1 }, data: { settleAmount: 555551, settleCurrency: "JPY", settleStatus: "已确认" } });
    await prisma.project.update({ where: { id: P2 }, data: { settleAmount: 666662, settleCurrency: "GBP", settleStatus: "已确认" } });
    await 写能力开关("finance-mgmt", true);
    invalidateSettingsCache();
    try {
      const 们 = await 页项目们(渠运, K1) as unknown as Record<string, unknown>[];
      const 别 = 们.find((p) => p.id === P1)!;
      const 自 = 们.find((p) => p.id === P2)!;
      expect(JSON.stringify(别)).not.toMatch(/555551|JPY|已确认/);
      expect([自.settleAmount, 自.settleCurrency, 自.settleStatus]).toEqual([666662, "GBP", "已确认"]);
      const 甲们 = await 页项目们(甲, K1) as unknown as Record<string, unknown>[];
      expect(甲们.find((p) => p.id === P1)!.settleAmount).toBe(555551);
    } finally {
      await 写能力开关("finance-mgmt", false);
      invalidateSettingsCache();
    }
  });
});

describe("历史变更：只读建档人整条去掉开票类记录", () => {
  it.each([["渠道运营", () => 渠运, () => K1, () => P1], ["市场管理", () => 市管, () => K2, () => P4]] as const)(
    "%s：别人负责的项目没有开票类记录、没有金额串，转让和放回公海记录都在，条数 = 看到的行数",
    async (_n, 谁, 客, 项) => {
      const r = await 历史项目(谁(), 客(), 项());
      for (const 页 of [r.展开, r.页]) {
        const 个 = 页 === r.展开 ? r.们.展开 : r.页;
        const 事件们 = 抽事件(个!.行们 as unknown[]);
        expect(事件们.some((e) => e.标 === "开票")).toBe(false);
        expect(事件们.some((e) => e.标 === "转让")).toBe(true);
        expect(事件们.some((e) => e.标 === "公海")).toBe(true);
        expect(JSON.stringify(个)).not.toMatch(钱串);
      }
      expect(JSON.stringify(r.们)).not.toMatch(钱串);
      expect(条数(r, 项())).toBe(抽事件(r.页.行们 as unknown[]).length);
    },
  );

  it("渠道运营：自己负责的 P2 的开票记录照常有", async () => {
    const r = await 历史项目(渠运, K1, P2);
    const 开票 = 抽事件(r.页.行们 as unknown[]).filter((e) => e.标 === "开票");
    expect(开票.length).toBe(2);
    expect(JSON.stringify(开票)).toMatch(/987,?654/);
  });

  it.each([["负责销售", () => 甲], ["销售管理", () => 销售管理], ["总管理", () => 总管], ["项目组员", () => 组员]] as const)("%s：P1 的开票记录照常有，金额在", async (_n, 谁) => {
    const r = await 历史项目(谁(), K1, P1);
    const 事件们 = 抽事件(r.页.行们 as unknown[]);
    expect(事件们.filter((e) => e.标 === "开票").length).toBe(2);
    expect(JSON.stringify(事件们)).toMatch(/765,?432/);
    expect(事件们.some((e) => e.标 === "转让")).toBe(true);
  });

  it("普通销售建档人（自己负责）：开票记录照常", async () => {
    const r = await 历史项目(丙, K3, P5);
    expect(抽事件(r.页.行们 as unknown[]).filter((e) => e.标 === "开票").length).toBe(2);
  });
});

describe("接线", () => {
  it("page.tsx 的 项目们 过 清看不到项目的金额（按页签可看逐项目判），不再按客户整体的 仅创建 判", () => {
    const src = readFileSync("src/app/(app)/customers/[id]/page.tsx", "utf8");
    expect(src).toMatch(/项目们=\{清看不到项目的金额\(项目们, new Set\(项目区\?\.页签们/);
    expect(src).not.toMatch(/项目们=\{项目们\}/);
    expect(src).not.toMatch(/清创建人只读金额/);
  });
});
