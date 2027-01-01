/**
 * [T-0747] 项目详情互不相干的取数一起发：最长「先后」查询条数不许涨回去；一段抛错照样抛给页面。
 * 量法：给 Prisma 套一层，查询先攒着，上一波都回来、又安静一会儿才一起放行，波数就是最长先后条数（不靠耗时）
 */
import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "QA", email: "qa-rd", role: "SALES", title: "", avatar: null } as { id: string; name: string; email: string; role: string; title: string; avatar: null },
}));
const 闸 = vi.hoisted(() => {
  const s = { 开: false, 波: 0, 坏: {} as Record<string, number>, 队: [] as (() => void)[], 在跑: 0, 钟: undefined as ReturnType<typeof setTimeout> | undefined };
  const 放 = () => { s.钟 = undefined; if (!s.队.length) return; s.波++; for (const 走 of s.队.splice(0)) 走(); };
  // 有在跑的就多等（事务占着唯一连接时不能死等，半秒兜底放行）
  const 约 = () => { clearTimeout(s.钟); s.钟 = setTimeout(放, s.在跑 ? 500 : 30); };
  const 过 = async (model: string | undefined, 发: () => Promise<unknown>) => {
    const 迟 = model ? s.坏[model] : undefined;
    if (迟 !== undefined) { await new Promise((r) => setTimeout(r, 迟)); throw new Error(`故意坏：${model}`); }
    if (!s.开) return 发();
    await new Promise<void>((走) => { s.队.push(() => { s.在跑++; 走(); }); 约(); });
    try { return await 发(); } finally { s.在跑--; if (s.队.length) 约(); }
  };
  return { s, 过 };
});
vi.mock("@/generated/prisma", async (原) => {
  const m = await 原<typeof import("@/generated/prisma")>();
  type 请求 = (p: { model?: string }) => Promise<unknown>;
  class 套 extends m.PrismaClient {
    constructor(o?: ConstructorParameters<typeof m.PrismaClient>[0]) {
      super(o);
      const 自 = this as unknown as { _request: 请求 };
      const 原请求 = 自._request;
      自._request = function (this: unknown, p) { return 闸.过(p.model, () => 原请求.call(this, p)); };
    }
  }
  return { ...m, PrismaClient: 套 };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); }, redirect: (u: string) => { throw new Error(`REDIRECT:${u}`); } }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), getCurrentUser: async () => mocks.user, requireUser: async () => mocks.user }));
vi.mock("@/lib/enterprise/switch", () => ({ 企业版: () => true }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});
vi.mock("@/app/(app)/projects/[id]/ProjectDetail", () => ({ default: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 读项目详情 } from "@/app/(app)/projects/[id]/load";

const 此刻 = new Date(1_700_020_000_000);
const 天前 = (n: number) => new Date(此刻.getTime() - n * 86_400_000);
afterAll(async () => { vi.useRealTimers(); await prisma.$disconnect(); });

type 身份 = "财务" | "负责人" | "只读同事" | "公海项目";
const 人 = {} as Record<"负责人" | "财务" | "只读同事" | "路人", string>;
let 项目 = "", 公海项目 = "";

const 读 = async (谁: 身份) => {
  const id = 人[谁 === "公海项目" ? "路人" : 谁];
  mocks.user = { ...mocks.user, id, name: id };
  invalidateSettingsCache();
  清能力缓存();
  忘掉企业版范围();
  return 以谁的身份(id, () => 读项目详情(mocks.user as never, 谁 === "公海项目" ? 公海项目 : 项目));
};
const 量 = async (谁: 身份) => {
  Object.assign(闸.s, { 开: true, 波: 0 });
  try { const 载 = await 读(谁); return { 载, 波: 闸.s.波 }; } finally { 闸.s.开 = false; }
};

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(此刻);
  闸.s.坏 = {};
  await resetDb();
  invalidateSettingsCache();
  清能力缓存();
  忘掉企业版范围();
  开票列表财务.clear();
  for (const [名, 业] of [["负责人", "sales"], ["财务", "admin"], ["只读同事", "admin"], ["路人", "director"]] as const) {
    人[名] = (await prisma.user.create({ data: { email: `rd-${业}-${名}`, name: `编造${名}`, title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: 人[名], bizRole: 业 } });
  }
  开票列表财务.add(人.财务);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [人.财务]);
  await 写能力开关("finance-mgmt", true);
  await 写能力开关("multi-contract", true);

  const 客户 = (await prisma.customer.create({ data: { name: "编造客户丙", phone: "13800000003", salesOwnerId: 人.负责人 } })).id;
  await prisma.contact.create({ data: { name: "编造联系人", customerId: 客户 } });
  const 建项目 = (name: string, 多: object) => prisma.project.create({ data: { name, customerId: 客户, ownerId: 人.负责人, creatorId: 人.负责人, phase: "订单", node: "生产备货", amount: 100000, currency: "CNY", contractAmount: 120000, contractCurrency: "CNY", createdAt: 天前(30), ...多 } }).then((p) => p.id);
  项目 = await 建项目("编造订单丙", {});
  公海项目 = await 建项目("编造公海项目", { phase: "商机", node: "方案报价", pooledAt: 天前(2) });
  for (const id of [项目, 公海项目]) {
    const f = await prisma.followUp.create({ data: { type: "PHONE", title: "编造沟通", content: "聊了交期", customerId: 客户, ownerId: 人.负责人, createdAt: 天前(3) } });
    await prisma.followUpProject.create({ data: { followUpId: f.id, projectId: id, node: "生产备货" } });
    await prisma.projectNodeLog.create({ data: { projectId: id, userId: 人.负责人, toPhase: "订单", toNode: "生产备货", at: 天前(5) } });
    await prisma.entProjectContract.create({ data: { projectId: id, kind: "主合同", amount: 120000, currency: "CNY", createdAt: 天前(4) } });
  }
  await prisma.projectNodeLog.create({ data: { projectId: 公海项目, userId: 人.负责人, kind: "pool-release", toPhase: "商机", toNode: "方案报价", at: 天前(2) } });
});

// 改后实量的最长先后查询条数（改前依次是 72 / 91 / 72 / 69）
const 上限: [身份, number][] = [["财务", 40], ["负责人", 55], ["只读同事", 40], ["公海项目", 32]];

describe("[T-0747] 项目详情并行取数", () => {
  it.each(上限)("%s 打开：最长先后查询条数不超过 %i", async (谁, n) => {
    await 读(谁); // 先读一次，进程级的缓存热起来
    const { 载, 波 } = await 量(谁);
    expect(载.种).toBe("有");
    expect(波).toBeGreaterThan(0);
    expect(波).toBeLessThanOrEqual(n);
  }, 90_000);

  it("一段抛错：照样抛那个错，别的段随后失败也没有未处理的拒绝", async () => {
    const 漏: unknown[] = [];
    const 记 = (e: unknown) => { 漏.push(e); };
    process.on("unhandledRejection", 记);
    try {
      闸.s.坏 = { EntProjectContract: 0, Attachment: 50 };
      await expect(读("负责人")).rejects.toThrow("故意坏：EntProjectContract");
      闸.s.坏 = { Attachment: 0 };
      await expect(读("负责人")).rejects.toThrow("故意坏：Attachment");
      await new Promise((r) => setTimeout(r, 200));
      expect(漏).toEqual([]);
    } finally {
      process.off("unhandledRejection", 记);
    }
  });
});
