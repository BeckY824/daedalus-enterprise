/**
 * 金额待核（E-658 二）：待核单照旧计入合计，但看得出来——
 *   看板列头「含待核 N 单」、卡片带标；渠道统计累计成交、数据页阶段金额各带个数；
 *   只有系统管理员能切，其他角色（销售、销售管理、只读管理员）切不了；切换写操作日志（改前改后）。数据全是编的。
 */
import { describe, it, expect, beforeAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "a@x", role: "ADMIN", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT:${u}`); }, notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 读项目列表 } from "@/lib/project/list";
import { 公海超时收回 } from "@/lib/flows/timeout-reclaim";
import { 看板分列 } from "@/lib/project/board";
import { 字典of } from "@/lib/project-core/stage-dict";
import { 项目现在, 项目一段 } from "@/packs/board/ui/overview/project-stats";
import { 读渠道统计 } from "@/packs/channels/lib/channel-stats-db";
import { 待核旁注 } from "@/lib/project-core/amount-pending-words";
import { 切项目金额待核 } from "@/app/(app)/projects/actions";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 销售: 人, 销管: 人, 只读: 人, 线总: 人;
let 客户id = "", 渠道id = "", 待核项目 = "";

const 造人 = async (key: string, name: string, role: string, bizRole: string, line?: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(line ? { line } : {}) } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; 忘掉企业版范围(); return 以谁的身份(u.id, fn); };

describe("金额待核", () => {
  beforeAll(async () => {
    vi.stubEnv("CRM_ENTERPRISE", "1");
    await resetDb();
    invalidateSettingsCache();
    管 = await 造人("dir", "测试管", "ADMIN", "director");
    销售 = await 造人("s1", "测试销售", "SALES", "sales");
    销管 = await 造人("sm", "测试销管", "SALES", "sales_mgr");
    只读 = await 造人("ad", "测试只读", "SALES", "admin");
    线总 = await 造人("ld", "测试线总", "SALES", "director", "外贸");
    await setSetting("business", { projectMode: true });
    invalidateSettingsCache();
    渠道id = (await prisma.channel.create({ data: { name: "渠道甲|官方", attr: "公域引流", platform: "抖音", channelOwnerId: 管.id } })).id;
    客户id = (await prisma.customer.create({ data: { name: "编造客户", phone: "13900000001", salesOwnerId: 管.id, channelId: 渠道id } })).id;
    const 建 = (名: string, o: Record<string, unknown>) => prisma.project.create({ data: { name: 名, customerId: 客户id, ownerId: 管.id, creatorId: 管.id, channelId: 渠道id, currency: "CNY", ...o } as never });
    待核项目 = (await 建("待核订单", { phase: "订单", node: "生产备货", amount: 5000000, amountPending: true })).id;
    await 建("已核订单", { phase: "订单", node: "生产备货", amount: 1000 });
    await 建("待核商机", { phase: "商机", node: "共识方案", amount: 300, amountPending: true });
    await 建("待核成交", { phase: "订单", node: "尾款结算", result: "成功交付", closedAt: new Date(), amount: 200, amountPending: true });
  });

  it("看板：待核单仍计入合计，列头多一句含待核 1 单，卡片带待核标记", async () => {
    const d = await 以(管, () => 读项目列表(管, {}, 公海超时收回, undefined, { 每列: true, 要列表页: false }));
    const 列 = 看板分列(d.行, 字典of(true), undefined, d.看板合计, d.每列);
    const 备货 = 列.find((c) => c.列 === "生产备货")!;
    expect(备货.数).toBe(2);
    expect(备货.合计).toEqual([{ 币种: "CNY", 合计: 5001000 }]);
    expect(备货.待核数).toBe(1);
    expect(待核旁注(备货.待核数)).toBe("含待核 1 单");
    expect(备货.行.filter((r) => r.amountPending).map((r) => r.name)).toEqual(["待核订单"]);
    expect(列.filter((c) => c.阶段 === "商机").reduce((n, c) => n + c.待核数, 0)).toBe(1);
  });

  it("数据页：在跟的商机 / 订单里的待核单数；渠道统计累计成交带待核数", async () => {
    const 现 = await 以(管, () => 项目现在("CNY"));
    expect(现.待核).toEqual({ 商机: 1, 订单: 1 });
    const 统 = await 以(管, () => 读渠道统计([{ id: 渠道id, createdAt: new Date("2020-01-01"), endDate: null }], new Date()));
    // 订单阶段（在跟 + 交付）里待核的两单：5000000 那单和 200 那单
    expect(统[渠道id].累计成交待核).toBe(2);
  });

  it("只有系统管理员能切：销售、销售管理、只读管理员、条线总管理切不了，库里不动、不记日志", async () => {
    for (const u of [销售, 销管, 只读, 线总]) {
      const r = await 以(u, () => 切项目金额待核(待核项目, false));
      expect(r.ok).toBe(false);
    }
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 待核项目 } })).amountPending).toBe(true);
    expect(await prisma.auditLog.count({ where: { entityId: 待核项目, action: { in: ["amount-pending", "amount-pending-off"] } } })).toBe(0);
  });

  it("系统管理员切：写操作日志带改前改后；重复切不变、不重记", async () => {
    expect(await 以(管, () => 切项目金额待核(待核项目, false))).toEqual({ ok: true, 变了: true });
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 待核项目 } })).amountPending).toBe(false);
    const 痕 = await prisma.auditLog.findMany({ where: { entityId: 待核项目, action: { in: ["amount-pending", "amount-pending-off"] } } });
    expect(痕).toHaveLength(1);
    expect(痕[0]).toMatchObject({ action: "amount-pending-off", userId: 管.id });
    expect(JSON.parse(痕[0].detail!)).toMatchObject({ 改前: { 金额待核: true }, 改后: { 金额待核: false } });
    expect(痕[0].summary).toContain("是 → 否");
    expect(await 以(管, () => 切项目金额待核(待核项目, false))).toEqual({ ok: true, 变了: false });
    expect(await 以(管, () => 切项目金额待核(待核项目, true))).toEqual({ ok: true, 变了: true });
    expect(await prisma.auditLog.count({ where: { entityId: 待核项目, action: { in: ["amount-pending", "amount-pending-off"] } } })).toBe(2);
  });
  it("只数展示币种是本位币的、在跟的待核单：外币待核、公海里的、仅记录用的都不进「含待核 N 单」（一段页同）", async () => {
    const 建 = (名: string, o: Record<string, unknown>) => prisma.project.create({ data: { name: 名, customerId: 客户id, ownerId: 管.id, creatorId: 管.id, channelId: 渠道id, currency: "CNY", ...o } as never });
    const 前 = await 以(管, () => 项目现在("CNY"));
    const 前段 = await 以(管, () => 项目一段(new Date(Date.now() - 86400000), new Date(Date.now() + 86400000), "day", "CNY"));
    expect(前段.合计.交付金额待核).toBe(1); // 正向：人民币「待核成交」要数进一段待核，防止被改成恒 0
    const 新建 = [
      await 建("外币待核商机", { phase: "商机", node: "共识方案", amount: 300, currency: "USD", amountPending: true }),
      await 建("外币待核订单", { phase: "订单", node: "生产备货", amount: 1, currency: "CNY", contractAmount: 900, contractCurrency: "USD", amountPending: true }),
      await 建("公海待核商机", { phase: "商机", node: "共识方案", amount: 300, amountPending: true, pooledAt: new Date() }),
      await 建("仅记录用待核", { phase: "线索", node: "潜客培育", source: "record-only", amount: 300, amountPending: true }),
      await 建("外币待核成交", { phase: "订单", node: "尾款结算", result: "成功交付", closedAt: new Date(), amount: 200, currency: "USD", amountPending: true }),
    ];
    try {
      const 后 = await 以(管, () => 项目现在("CNY"));
      expect(后.待核).toEqual(前.待核);
      const 后段 = await 以(管, () => 项目一段(new Date(Date.now() - 86400000), new Date(Date.now() + 86400000), "day", "CNY"));
      expect(后段.合计.交付金额待核).toBe(前段.合计.交付金额待核);
      expect(后段.合计.成功交付).toBe(前段.合计.成功交付 + 1);
    } finally {
      await prisma.project.deleteMany({ where: { id: { in: 新建.map((x) => x.id) } } });
    }
  });
});
