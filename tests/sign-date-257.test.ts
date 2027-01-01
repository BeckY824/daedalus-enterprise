/**
 * 257：签约日期二次审后修（1 空圈 / 2 起算日 / 3 链接带人和批次 / 4 改节点收签约日期权限 / 5 弹窗提示）。固定年份、不依赖今天。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 数没填签约两类 } from "@/lib/enterprise/home-cards-db";
import { 统计起算key } from "@/lib/biz-core/stats-start-pure";
import { 公海超时收回 } from "@/lib/flows/timeout-reclaim";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: string | null };
const 造人 = async (key: string, name: string, role: string, bizRole: string | null): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  if (bizRole) await prisma.entMember.create({ data: { userId: u.id, bizRole, line: null } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
let 管: 人, 甲: 人, 乙: 人, 无: 人, 客户: string;
const 日 = (s: string) => new Date(`${s}T00:00:00+08:00`);
const 建 = async (name: string, owner: 人, o: Record<string, unknown> = {}) =>
  (await prisma.project.create({ data: { name, customerId: 客户, ownerId: owner.id, creatorId: owner.id, phase: "订单", node: "生产备货", amount: 100, currency: "CNY", ...o } as never })).id;
const 留痕 = (projectId: string, u: 人) => prisma.projectNodeLog.create({ data: { projectId, userId: u.id, kind: "node", fromPhase: "商机", fromNode: "首款到账", toPhase: "订单", toNode: "生产备货", at: 日("2001-05-10") } });

beforeEach(async () => {
  await resetDb(); invalidateSettingsCache(); vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "测试管", "ADMIN", "director"); 甲 = await 造人("s1", "测试销售甲", "SALES", "sales"); 乙 = await 造人("s2", "测试销售乙", "SALES", "sales"); 无 = await 造人("none", "无业务角色", "SALES", null);
  await setSetting("business", { projectMode: true });
  客户 = (await prisma.customer.create({ data: { name: "编造客户", phone: "13900000004", salesOwnerId: 甲.id } })).id;
  invalidateSettingsCache(); 忘掉企业版范围();
});
afterEach(() => { vi.unstubAllEnvs(); invalidateSettingsCache(); });

describe("257-1：圈里一个人都没有 = 0，不是全部", () => {
  it("人 = []、可选范围为空的账号：暂按 / 没算 都是 0", async () => {
    await 建("老订单没填", 甲); await 留痕(await 建("有留痕没填", 甲), 甲);
    expect(await 以(管, () => 数没填签约两类(管, { 人: [] }))).toEqual({ 暂按: 0, 没算: 0 });
    expect(await 以(无, () => 数没填签约两类(无, {}))).toEqual({ 暂按: 0, 没算: 0 });
    expect(await 以(管, () => 数没填签约两类(管, {}))).toEqual({ 暂按: 1, 没算: 1 }); // 对照：不给人 = 看得到的全部
  });
});

describe("257-2：设了起算日，两类数和点开的名单同口径", () => {
  const 造 = async () => {
    await setSetting(统计起算key, "2001-05-01"); invalidateSettingsCache();
    await 建("起算前留痕", 甲, { createdAt: 日("2001-04-01") }).then((id) => 留痕(id, 甲));
    await 建("起算前老订单", 甲, { createdAt: 日("2001-04-02") });
    await 建("起算后留痕", 甲, { createdAt: 日("2001-05-02") }).then((id) => 留痕(id, 甲));
    await 建("起算后老订单", 甲, { createdAt: 日("2001-05-03") });
    await 建("公海留痕", 甲, { createdAt: 日("2001-05-04"), pooledAt: 日("2001-05-20") }).then((id) => 留痕(id, 甲));
    忘掉企业版范围();
  };
  it("选了人：暂按不数公海、起算前的；没算 = 点开名单条数", async () => {
    await 造();
    expect(await 以(管, () => 数没填签约两类(管, { 人: 甲.id }))).toEqual({ 暂按: 1, 没算: 1 });
    const { 读项目列表 } = await import("@/lib/project/list");
    const d = await 以(管, () => 读项目列表(管 as never, { f: "no-sign-date", ss: "1", ownerId: 甲.id } as never, 公海超时收回));
    expect(d.行.length).toBe(1);
  });
  it("没选人的销售（一圈人）同样：暂按不数公海；不设起算日 = 逐字不变（起算前的也数）", async () => {
    await 造();
    expect(await 以(甲, () => 数没填签约两类(甲, {}))).toEqual({ 暂按: 1, 没算: 1 });
    await setSetting(统计起算key, ""); invalidateSettingsCache(); 忘掉企业版范围();
    expect(await 以(甲, () => 数没填签约两类(甲, {}))).toEqual({ 暂按: 2, 没算: 2 });
  });
  it("起算截的卡含 no-sign-date，卡链接带 ss=1", async () => {
    const { 起算截的卡, 首页卡链接带起算 } = await import("@/lib/project/home-cards");
    expect(起算截的卡).toContain("no-sign-date");
    expect(首页卡链接带起算("no-sign-date", true)).toBe("/projects?f=no-sign-date&ss=1");
    expect(首页卡链接带起算("no-sign-date", false)).toBe("/projects?f=no-sign-date");
  });
});

describe("257-3：选了人 / 批次后，说明里的 N = 链接点开的条数", () => {
  const 链的参数 = (el: unknown): URLSearchParams => {
    const 找 = (n: unknown): string | null => {
      if (!n || typeof n !== "object") return null;
      const o = n as { props?: { href?: string; children?: unknown } };
      if (typeof o.props?.href === "string" && o.props.href.startsWith("/projects")) return o.props.href;
      const c = o.props?.children;
      for (const x of Array.isArray(c) ? c : [c]) { const r = 找(x); if (r) return r; }
      return null;
    };
    return new URL(找(el) ?? "/none", "http://x").searchParams;
  };
  it("组件：链接带 ownerId、batch、ss；不给 = 原链接", async () => {
    const { default: 注 } = await import("@/components/UnsignedDateNote");
    const 带 = 链的参数(注({ n: 2, 链接: { ownerId: "u1", batch: "-b1", ss: true } }));
    expect([带.get("f"), 带.get("ownerId"), 带.get("batch"), 带.get("ss")]).toEqual(["no-sign-date", "u1", "-b1", "1"]);
    expect([...链的参数(注({ n: 2 })).keys()]).toEqual(["f"]);
  });
  const 顶条 = async (u: 人, sp: Record<string, string>) => {
    const { 项目页 } = await import("@/app/(app)/projects/board-page");
    const el = (await 以(u, () => 项目页(u as never, sp as never))) as { props: { 顶条?: { props?: { n?: number; 暂按?: number; 链接?: object } } | null } };
    // 顶条 = 说明＋「签约的单已转走看不到」那句，取前面的说明
    return ([(el.props.顶条?.props as { children?: unknown } | undefined)?.children].flat()[0] as { props?: { n?: number; 暂按?: number; 链接?: { ss?: boolean } } } | undefined)?.props ?? null;
  };
  const 造 = async () => {
    await 建("甲老订单", 甲); await 建("甲老订单二", 甲); await 建("乙老订单", 乙);
    await 留痕(await 建("甲有留痕", 甲), 甲);
    忘掉企业版范围();
  };
  it("总管理选一个销售：n 是那个人的、点开条数相同；换人数字跟着变；链接带 ownerId", async () => {
    await 造();
    const { 读项目列表 } = await import("@/lib/project/list");
    const { 公海超时收回 } = await import("@/lib/flows/timeout-reclaim");
    for (const [谁, 没算] of [[甲, 2], [乙, 1]] as const) {
      const p = await 顶条(管, { f: "month-won", ownerId: 谁.id });
      expect([谁.name, p?.n]).toEqual([谁.name, 没算]);
      expect(p?.链接).toMatchObject({ ownerId: 谁.id });
      const d = await 以(管, () => 读项目列表(管 as never, { f: "no-sign-date", ownerId: 谁.id } as never, 公海超时收回));
      expect(d.行.length).toBe(没算);
    }
    expect((await 顶条(管, { f: "month-won" }))?.n).toBe(3);
  });
  it("销售地址栏塞别人的 id：不越权，只回自己那一圈的（0 或自己的数），不泄露别人的", async () => {
    await 造();
    const p = await 顶条(甲, { f: "month-won", ownerId: 乙.id });
    expect(p === null || p.n === undefined || p.n === 0).toBe(true);
    expect((await 顶条(甲, { f: "month-won", ownerId: 甲.id }))?.n).toBe(2);
  });
  it("批次：选了批次后 n 只数那一批", async () => {
    await 造();
    await prisma.project.updateMany({ where: { name: "乙老订单" }, data: { importBatch: "batch-a" } });
    expect((await 顶条(管, { f: "month-won", batch: "batch-a" }))?.n).toBe(1);
    expect((await 顶条(管, { f: "month-won", batch: "-batch-a" }))?.n).toBe(2);
  });
});

describe("257-4：能推进、但「商机金额」不可改的人，推进到订单时能填签约日期", () => {
  const 商机 = async (owner: 人) => (await prisma.project.create({ data: { name: "商机一单", customerId: 客户, ownerId: owner.id, creatorId: owner.id, phase: "商机", node: "首款到账", amount: 100, currency: "CNY" } })).id;
  const 到 = { phase: "订单", node: "生产备货" };
  it("商机金额只能看：改节点带签约日期推进成功并写上；存签约日期（别处）仍拦；只读管理员 / 别人的项目仍拦", async () => {
    const { 改节点 } = await import("@/lib/project/db");
    const { 存签约日期 } = await import("@/lib/project/sign-date-db");
    const { 字段权限key } = await import("@/lib/biz-core/field-perm");
    const { 规则 } = await import("@/lib/biz-core/rules");
    await setSetting(规则.字段权限.key, true); await setSetting(字段权限key, { 商机金额: { sales: "看" } });
    invalidateSettingsCache(); 忘掉企业版范围();
    const id = await 商机(甲);
    const r = await 以(甲, () => 改节点(甲, id, 到, undefined, { 签约日期: "2001-06-02" }));
    expect(r).toMatchObject({ ok: true });
    expect((await prisma.project.findUniqueOrThrow({ where: { id } })).signDate?.getTime()).toBe(日("2001-06-02").getTime());
    const 另 = await 商机(甲);
    const 改 = await 以(甲, () => 存签约日期(甲, 另, "2001-06-03"));
    expect(改.ok).toBe(false); // 别处改签约日期的权限不变：仍要商机金额可改
    const 别人的 = await 商机(乙);
    expect(await 以(甲, () => 改节点(甲, 别人的, 到, undefined, { 签约日期: "2001-06-02" }))).toMatchObject({ ok: false });
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 别人的 } })).phase).toBe("商机");
  });
  it("只读管理员推一次、公海项目推一次：都 ok:false，阶段和签约日期都没变", async () => {
    const { 改节点 } = await import("@/lib/project/db");
    const 只读 = await 造人("ro", "只读管理员", "ADMIN", "admin");
    忘掉企业版范围();
    const 没变 = async (id: string) => { const p = await prisma.project.findUniqueOrThrow({ where: { id } }); return [p.phase, p.signDate]; };
    const 一 = await 商机(甲);
    expect(await 以(只读, () => 改节点(只读, 一, 到, undefined, { 签约日期: "2001-06-02" }))).toMatchObject({ ok: false });
    expect(await 没变(一)).toEqual(["商机", null]);
    const 公海 = await 商机(甲);
    await prisma.project.update({ where: { id: 公海 }, data: { pooledAt: 日("2001-05-20") } });
    expect(await 以(甲, () => 改节点(甲, 公海, 到, undefined, { 签约日期: "2001-06-02" }))).toMatchObject({ ok: false });
    expect(await 没变(公海)).toEqual(["商机", null]);
  });
});
