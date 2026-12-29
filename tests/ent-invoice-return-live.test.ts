/** 开票申请被退回的消息算不算「要处理」（T-1557）：真库，数据编造，时刻固定 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: null as null | { id: string; name: string; email: string; role: string } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh() {} }), usePathname: () => "/", useSearchParams: () => new URLSearchParams(), redirect: (u: string) => { throw new Error(`redirect:${u}`); } }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 补内贸线 } from "./helpers/seed-line";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 消息现况们 } from "@/lib/enterprise/notice-live";
import { 提开票申请, 撤回开票申请, 退回开票申请, 存开票意向 } from "@/lib/project/finance-board/invoice-ask-db";
import { 读我的通知, 读消息页 } from "@/app/(app)/notice-actions";

const T0 = 1_900_000_000_000;
const 刻 = (分: number) => new Date(T0 + 分 * 60_000);
type 人 = { id: string; name: string; email: string; role: string };
let 管: 人, 甲: 人, 乙: 人, 号 = 0;
const 建 = async (key: string, role: string, bizRole: string, managerId?: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, managerId } });
  return { id: u.id, name: u.name, email: u.email, role };
};
const 刷 = () => { invalidateSettingsCache(); 清能力缓存(); 忘掉企业版范围(); };
const 板块 = async (开: boolean) => { for (const k of ["finance-mgmt", "finance-proof"] as const) await 写能力开关(k, true); await 写能力开关("finance-board", 开); 刷(); await 载入能力开关(); };
/** 一个项目，一张刚被退回的申请 */
const 造 = async () => {
  const n = ++号;
  const c = await prisma.customer.create({ data: { name: `编造客户${n}`, phone: `1380000${String(n).padStart(4, "0")}`, salesOwnerId: 甲.id, followStatus: "待跟进" } });
  const p = await prisma.project.create({ data: { name: `编造项目${n}`, customerId: c.id, ownerId: 甲.id, creatorId: 甲.id, phase: "订单", node: "生产备货", amount: 500, currency: "CNY" } });
  await prisma.entProjectFinance.create({ data: { projectId: p.id, invoiceWish: "要票" } });
  const 单 = await prisma.entInvoiceRequest.create({ data: { projectId: p.id, title: "编造抬头", invoiceKind: "普票", amount: 500, currency: "CNY", byUserId: 甲.id, status: "已退回", returnReason: "税号不对", createdAt: 刻(0), handledAt: 刻(1) } });
  return { p: p.id, 单: 单.id };
};
const 发 = (u: 人, dedupeKey: string, 分 = 2) => prisma.entNotice.create({ data: { userId: u.id, kind: "财务待办", title: "编造", dedupeKey, createdAt: 刻(分) } });
const 态 = async (u: 人, n: { id: string }) => (await 消息现况们(u, [n], 刻(60)))[n.id].态;
const 表单 = { title: "编造抬头", invoiceKind: "普票", amount: 500, currency: "CNY" };
const 重提 = async (u: 人, p: string, 分: number) => { const r = await 提开票申请(u, p, 表单, 刻(分)); if (!r.ok) throw new Error(r.error); return r.id; };
const 转 = (p: string, u: 人) => prisma.project.update({ where: { id: p }, data: { ownerId: u.id } });

beforeEach(async () => {
  await resetDb(); 号 = 0; 刷();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 建("管", "ADMIN", "director");
  甲 = await 建("甲", "SALES", "sales", 管.id);
  乙 = await 建("乙", "SALES", "sales", 管.id);
  await setSetting("business", { projectMode: true });
  await setSetting("enterprise.rule.org_scope", true);
  await 补内贸线();
  await 板块(true);
});
afterEach(() => { vi.unstubAllEnvs(); 刷(); });
afterAll(async () => { await resetDb(); await prisma.$disconnect(); });

describe("开票申请被退回的消息", () => {
  it("没动 = 要处理；重提了就已办并标已读，撤回也不回来；又被退回只有新那条要处理", async () => {
    const x = await 造(), 旧 = await 发(甲, `invoice-ask-return:${x.单}`);
    expect(await 态(甲, 旧)).toBe("要办");
    const 二 = await 重提(甲, x.p, 3);
    expect(await 态(甲, 旧)).toBe("已办");
    expect((await prisma.entNotice.findUniqueOrThrow({ where: { id: 旧.id } })).readAt).not.toBeNull();
    expect(await 撤回开票申请(甲, 二)).toEqual({ ok: true });
    expect(await 态(甲, 旧)).toBe("已办");
    const 三 = await 重提(甲, x.p, 4);
    expect(await 退回开票申请(管, 三, "抬头不对", 刻(5))).toEqual({ ok: true });
    const 新 = await prisma.entNotice.findFirstOrThrow({ where: { userId: 甲.id, dedupeKey: `invoice-ask-return:${三}` } });
    expect([await 态(甲, 旧), await 态(甲, 新)]).toEqual(["已办", "要办"]);
  });

  it("已开、不要票了、丢单、进了公海或回收站：不再要处理", async () => {
    const 改: ((x: { p: string; 单: string }) => Promise<unknown>)[] = [
      (x) => prisma.entInvoiceRequest.update({ where: { id: x.单 }, data: { status: "已开" } }),
      (x) => 存开票意向(甲, x.p, "不要票", 刻(3)),
      (x) => prisma.project.update({ where: { id: x.p }, data: { result: "丢单" } }),
      (x) => prisma.project.update({ where: { id: x.p }, data: { pooledAt: 刻(3) } }),
      (x) => prisma.project.update({ where: { id: x.p }, data: { deletedAt: 刻(3) } }),
    ];
    for (const f of 改) {
      const x = await 造(), n = await 发(甲, `invoice-ask-return:${x.单}`);
      expect(await 态(甲, n)).toBe("要办");
      await f(x);
      expect(await 态(甲, n)).toBe("已办");
    }
  });

  it("转给别人：原负责人已办，接手人要处理；几个项目剩一个没重提仍要处理；重提又被退回不占两条", async () => {
    const x = await 造(), y = await 造(), 原 = await 发(甲, `invoice-ask-return:${x.单}`);
    await 转(x.p, 乙); await 转(y.p, 乙);
    const 接 = await 发(乙, `invoice-ask-taken:${x.p},${y.p}:${乙.id}:1`);
    expect([await 态(甲, 原), await 态(乙, 接)]).toEqual(["已办", "要办"]);
    const 二 = await 重提(乙, x.p, 3);
    expect(await 态(乙, 接)).toBe("要办");
    await 重提(乙, y.p, 3);
    expect(await 态(乙, 接)).toBe("已办");
    expect(await 退回开票申请(管, 二, "抬头不对", 刻(5))).toEqual({ ok: true });
    expect(await 态(乙, 接)).toBe("已办");
  });

  it("转走又转回：只认最新那条接手提醒；旧的里还有别的项目就还算", async () => {
    const x = await 造(), y = await 造(), 退 = await 发(乙, `invoice-ask-return:${x.单}`, 2);
    await 转(x.p, 乙); await 转(y.p, 乙);
    const 旧 = await 发(乙, `invoice-ask-taken:${x.p},${y.p}:${乙.id}:1`, 3), 新 = await 发(乙, `invoice-ask-taken:${x.p}:${乙.id}:2`, 4);
    expect([await 态(乙, 退), await 态(乙, 旧), await 态(乙, 新)]).toEqual(["已办", "要办", "要办"]);
    await 重提(乙, y.p, 5);
    expect([await 态(乙, 旧), await 态(乙, 新)]).toEqual(["已办", "要办"]);
  });

  it("负责人停用：上级收到的算要处理；没停用时上级那条不算", async () => {
    const x = await 造(), n = await 发(管, `invoice-ask-return:${x.单}`);
    expect(await 态(管, n)).toBe("已办");
    await prisma.user.update({ where: { id: 甲.id }, data: { active: false } }); await 板块(true);
    expect(await 态(管, n)).toBe("要办");
  });

  it("铃铛和消息页判得一样；财务板块关着不出现在要处理", async () => {
    const x = await 造(), y = await 造();
    const a = await 发(甲, `invoice-ask-return:${x.单}`), b = await 发(甲, `invoice-ask-return:${y.单}`);
    await 存开票意向(甲, y.p, "不要票", 刻(3));
    mocks.user = { ...甲 };
    const 铃 = await 读我的通知(), 页 = await 读消息页();
    expect(铃.未读).toBe(1);
    expect(铃.行们.filter((r) => r.现况?.态 === "要办").map((r) => r.id)).toEqual([a.id]);
    expect(页.要办.map((r) => r.id)).toEqual([a.id]);
    expect(页.现况[b.id].态).toBe("已办");
    await 板块(false);
    expect((await 读消息页()).要办).toEqual([]);
  });
});
