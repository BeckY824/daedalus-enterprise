/** 财务 × 切换视图：直接打开开票页按被看那位的权限读；财务写动作一律拒、库里一笔不动 */
import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";

const 罐 = vi.hoisted(() => ({ 票: new Map<string, string>() }));
const 假头 = vi.hoisted(() => () => ({
  cookies: async () => ({
    get: (n: string) => (罐.票.has(n) ? { name: n, value: 罐.票.get(n)! } : undefined),
    set: (n: string, v: string) => void 罐.票.set(n, v),
    delete: (n: string) => void 罐.票.delete(n),
  }),
  headers: async () => new Headers(),
}));
vi.mock("next/headers", 假头);
vi.mock("next/headers.js", 假头);
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { SignJWT } from "jose";
import { defaultClient, prisma } from "@/lib/prisma";
import { readSecret } from "@/lib/secret";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { requireUser } from "@/lib/auth";
import { 读开票页 } from "@/packs/finance/lib/invoice-list";
import { 开始视图 } from "@/app/(app)/view-as-actions";
import { 请财务填Action } from "@/packs/finance/ui/projects/id/finance/price-actions";
import { 拦的话与提醒 } from "@/packs/finance/lib/finance-required-db";
import { 读组织 } from "@/lib/enterprise/org";
import { 存开票意向Action, 提开票申请Action } from "@/packs/finance/ui/projects/id/finance/invoice-ask-actions";
import { 勾开票列表 } from "@/packs/finance/ui/invoicing/actions";
import { 设提醒天数Action } from "@/packs/finance/ui/settings/finance-gate-actions";
import { 设指定人 } from "@/app/(app)/settings/org-actions";
import { POST as 传签好件 } from "@/app/api/finance/contract-change/route";
import { POST as 传同意图 } from "@/app/api/finance/price-agree/route";

const 人 = { 总管: "", 销售: "", 财务: "" };
let 项目 = "";
const 造人 = async (key: string, role: string, bizRole: string) => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return u.id;
};
const 看 = async (谁: string) => {
  罐.票.clear();
  罐.票.set("crm_session", await new SignJWT({}).setProtectedHeader({ alg: "HS256" }).setSubject(人.总管).setIssuedAt().setExpirationTime("1h").sign(new TextEncoder().encode(readSecret())));
  忘掉企业版范围();
  expect(await 开始视图(谁)).toMatchObject({ ok: true });
  忘掉企业版范围();
};
const 本人 = async (谁: string) => {
  罐.票.clear();
  罐.票.set("crm_session", await new SignJWT({}).setProtectedHeader({ alg: "HS256" }).setSubject(谁).setIssuedAt().setExpirationTime("1h").sign(new TextEncoder().encode(readSecret())));
  忘掉企业版范围();
};
const 通知数 = () => defaultClient.entNotice.count();
const 快照 = async () => JSON.stringify([
  await defaultClient.project.findMany(), await defaultClient.entInvoiceRequest.findMany(), await defaultClient.setting.findMany({ orderBy: { key: "asc" } }),
]);

beforeEach(async () => {
  罐.票.clear(); // 上一条留下的视图票先清，不然清库也被只读拦下
  await resetDb();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  invalidateSettingsCache(); 清能力缓存();
  人.总管 = await 造人("dir", "ADMIN", "director");
  人.销售 = await 造人("s1", "SALES", "sales");
  人.财务 = await 造人("fin", "SALES", "admin");
  开票列表财务.add(人.财务);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [人.财务]);
  for (const k of ["finance-mgmt", "invoice-by-amount", "finance-proof", "multi-contract", "finance-board"] as const) await 写能力开关(k, true);
  invalidateSettingsCache(); 清能力缓存(); await 载入能力开关();
  const 客户 = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13800000001", salesOwnerId: 人.销售 } })).id;
  项目 = (await prisma.project.create({ data: { name: "编造项目甲", customerId: 客户, ownerId: 人.销售, creatorId: 人.销售, phase: "订单", node: "生产备货", amount: 10000, currency: "CNY" } })).id;
});
afterAll(() => { vi.unstubAllEnvs(); });

describe("财务 × 看别人视角", () => {
  it("开票页按被看那位的权限读：看销售读不到，看财务读得到", async () => {
    await 看(人.销售);
    expect((await requireUser()).id).toBe(人.销售);
    expect((await 读开票页(await requireUser(), {})).ok).toBe(false);
    await 看(人.财务);
    expect((await 读开票页(await requireUser(), {})).ok).toBe(true);
  });

  it("请财务填：看别人时回失败话、不发；本人点照旧发 1 条", async () => {
    await 看(人.销售);
    expect(await 请财务填Action(项目)).toMatchObject({ ok: false, error: expect.stringContaining("只读") });
    expect(await 通知数()).toBe(0);
    await 本人(人.销售);
    expect(await 请财务填Action(项目)).toBe("已提醒");
    expect(await 请财务填Action(项目)).toBe("已提醒"); // 当天再点：早发过，notify 回 0 也照实说已提醒
    expect(await 通知数()).toBe(1);
  });

  it("请财务填：通知没记上，不说已提醒", async () => {
    await 本人(人.销售);
    await defaultClient.$executeRawUnsafe(`CREATE TRIGGER fake_notice_fail BEFORE INSERT ON "EntNotice" BEGIN SELECT RAISE(ABORT, 'x'); END`);
    try {
      expect(await 请财务填Action(项目)).toEqual({ ok: false, error: "没发出去，再点一次" });
    } finally {
      await defaultClient.$executeRawUnsafe("DROP TRIGGER fake_notice_fail");
    }
    expect(await 通知数()).toBe(0);
  });

  it("两道拦的提醒：看别人时改口、不发；本人发 1 条，话照旧", async () => {
    const 拦 = async () => 拦的话与提醒(prisma, await 读组织(), { id: 项目, name: "编造项目甲" }, "首款到账", ["首款回款财务确认"]);
    await 看(人.销售);
    const 看时 = await 拦();
    const 改话 = await 看时.发提醒();
    expect(改话).toContain("只读");
    expect(改话).not.toContain("已提醒");
    expect(await 通知数()).toBe(0);
    await 本人(人.销售);
    const x = await 拦();
    expect(x.话).toContain("已提醒财务名单里的测试fin");
    expect(await x.发提醒()).toBeNull();
    expect(await x.发提醒()).toBeNull();
    expect(await 通知数()).toBe(1);
  });

  it("写动作和两条上传路由都拒，库里不动", async () => {
    for (const 谁 of [人.销售, 人.财务]) {
      await 看(谁);
      const 前 = await 快照();
      const 动作 = [
        () => 存开票意向Action(项目, "要票"),
        () => 提开票申请Action(项目, { title: "编造抬头", taxNo: "", invoiceKind: "普票", taxRate: null, amount: 100, currency: "CNY", note: "", payerName: "", billingInfo: "" }),
        () => 勾开票列表(项目, true),
        () => 设提醒天数Action("到期", 9),
        () => 设指定人("财务", [人.销售]),
      ];
      for (const 做 of 动作) {
        const r = await 做().catch((e: Error) => ({ ok: false, error: e.message }));
        expect(r.ok, JSON.stringify(r)).toBe(false);
      }
      for (const 传 of [传签好件, 传同意图]) {
        const res = await 传(new Request(`http://x/api?id=a&projectId=${项目}&name=a.png`, { method: "POST", body: "图", headers: { "Content-Type": "image/png" } }));
        expect(res.status).toBe(403);
      }
      expect(await 快照()).toBe(前);
    }
  });
});
