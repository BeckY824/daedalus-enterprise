/**
 * 1213A 条线总管理转「本线非下属」的客户：页面入口要的名单（只读但能转让）和服务端同一个判定——真库 + 真 action。
 *   - 本线能转的（lib/enterprise/line-transfer.ts）：条线总管理只回本线的（含实线下属、本线同事）；别线 / 别线虚线下属的、普通销售管理 / 销售一律空；
 *   - 页面名单 = 只读名单里再取这一份：本线非下属在只读名单里、也在能转名单里；别线虚线下属在只读名单里、不在能转名单里；
 *   - 转让真 action 成功；退回公海 / 删除 / 批量改状态对混进只读行的照旧整批拦、一位没动；
 *   - 跨页全选（取全部客户ids）不把本线非下属当只读剔掉。
 * 没有日期相关逻辑，不依赖真实今天。
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const 当前 = vi.hoisted(() => ({ 我: { id: "", name: "", email: "", role: "ADMIN", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => 当前.我, getCurrentUser: async () => 当前.我 }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { assignSalesOwner, bulkFollowStatus, deleteCustomers, 取全部客户ids } from "@/app/(app)/customers/actions";
import { 放进公海 } from "@/app/(app)/customers/pool-actions";
import { 本线能转的 } from "@/lib/enterprise/line-transfer";
import { 虚线只读的 } from "@/lib/team-scope";

const ID = { 总: "ld-dir", 下属: "ld-sub", 同线: "ld-peer", 接手: "ld-recv", 外虚: "ld-outv", 外无关: "ld-outn", 销管: "ld-mgr" } as const;
const 客户号 = { 下属: "ld-c-sub", 同线: "ld-c-peer", 外虚: "ld-c-outv", 外无关: "ld-c-outn" } as const;

const 造人 = async (id: string, role: string, bizRole: string, 额外: Record<string, unknown>) => {
  await prisma.user.create({ data: { id, email: `${id}@x`, name: id, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: id, bizRole, ...额外 } });
};
const 谁 = (id: string, role = "SALES") => ({ id, name: id, email: `${id}@x`, role, title: "", avatar: null });
const 以条线总 = <T,>(fn: () => Promise<T>): Promise<T> => { 当前.我 = 谁(ID.总, "ADMIN"); return 以谁的身份(ID.总, fn); };
const 负责人of = async (c: string) => (await prisma.customer.findUniqueOrThrow({ where: { id: c }, select: { salesOwnerId: true } })).salesOwnerId;

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await setSetting(规则.按组织看客户.key, true); // 线上开着：按组织范围看 / 写，本线非下属的客户才会落进「只读」名单（不开这条，限定层不拦、用例白过）
  invalidateSettingsCache();
  await 造人(ID.总, "ADMIN", "director", { line: "内贸" });
  await 造人(ID.下属, "SALES", "sales", { line: "内贸", managerId: ID.总 });
  await 造人(ID.同线, "SALES", "sales", { line: "内贸" });
  await 造人(ID.接手, "SALES", "sales", { line: "内贸" });
  await 造人(ID.销管, "SALES", "sales_mgr", { line: "内贸" });
  await 造人(ID.外虚, "SALES", "sales_mgr", { line: "外贸", dottedManagerId: ID.总 });
  await 造人(ID.外无关, "SALES", "sales", { line: "外贸" });
  for (const [k, 负责] of [["下属", ID.下属], ["同线", ID.同线], ["外虚", ID.外虚], ["外无关", ID.外无关]] as const) {
    await prisma.customer.create({ data: { id: 客户号[k], name: `线客户${k}`, phone: "", salesOwnerId: 负责, bizLine: k.startsWith("外") ? "外贸" : "内贸" } });
  }
});
afterAll(async () => { vi.unstubAllEnvs(); 忘掉企业版范围(); await prisma.$disconnect(); });

const 以销管 = <T,>(fn: () => Promise<T>): Promise<T> => { 当前.我 = 谁(ID.销管); return 以谁的身份(ID.销管, fn); };
const 以销售 = <T,>(fn: () => Promise<T>): Promise<T> => { 当前.我 = 谁(ID.下属); return 以谁的身份(ID.下属, fn); };

describe("1213A 页面入口名单：只读但能转让", () => {
  it("条线总管理：只读名单里有本线非下属 + 别线虚线下属；能转名单只有本线的，别线的不在", async () => {
    const 全 = Object.values(客户号);
    const 只读 = await 以条线总(() => 虚线只读的(raw, 全));
    expect(只读, "本线非下属在只读名单（读得到、写不了）").toContain(客户号.同线);
    expect(只读, "别线虚线下属在只读名单").toContain(客户号.外虚);
    const 能转 = [...(await 以条线总(() => 本线能转的(谁(ID.总, "ADMIN"), 只读))).keys()];
    expect(能转).toContain(客户号.同线);
    expect(能转).not.toContain(客户号.外虚);
    expect(能转).not.toContain(客户号.外无关);
    const 整 = [...(await 以条线总(() => 本线能转的(谁(ID.总, "ADMIN"), 全))).keys()].sort();
    expect(整, "实线下属也在转让名单里（只是它不在只读名单，页面本来就能勾）").toEqual([客户号.下属, 客户号.同线].sort());
  });

  it("普通销售管理 / 销售：本线能转的一律空（页面不会多出可勾的只读行）", async () => {
    const 全 = Object.values(客户号);
    expect((await 以销管(() => 本线能转的(谁(ID.销管), 全))).size).toBe(0);
    expect((await 以销售(() => 本线能转的(谁(ID.下属), 全))).size).toBe(0);
  });

  it("转让真 action：本线非下属成功；别线虚线下属、别线无关的照旧拦", async () => {
    const ok = await 以条线总(() => assignSalesOwner([客户号.同线], ID.接手, null, undefined, { 说明: "测试原因" }));
    expect(ok).toMatchObject({ ok: true });
    expect(await 负责人of(客户号.同线)).toBe(ID.接手);
    for (const c of [客户号.外虚, 客户号.外无关]) {
      const r = await 以条线总(() => assignSalesOwner([c], ID.接手, null, undefined, { 说明: "测试原因" }));
      expect(r.ok, c).toBe(false);
      expect(await 负责人of(c)).not.toBe(ID.接手);
    }
  });

  it("其他批量动作对混进只读行（本线非下属）的照旧拦、一位没动：退回公海、删除、批量改状态（含和实线下属混选）", async () => {
    for (const ids of [[客户号.同线], [客户号.下属, 客户号.同线]]) {
      const 池 = await 以条线总(() => 放进公海(ids, "测试"));
      expect(池.ok, "退回公海").toBe(false);
      expect(await prisma.customerPool.count({ where: { customerId: { in: ids } } }), "没进公海").toBe(0);
      const 删 = await 以条线总(() => deleteCustomers(ids));
      expect(删.ok, "删除").toBe(false);
      expect(await prisma.customer.count({ where: { id: { in: ids } } }), "没删").toBe(ids.length);
      const 状 = await 以条线总(() => bulkFollowStatus(ids, "已成交"));
      expect(状.ok, "批量状态").toBe(false);
      expect(await prisma.customer.count({ where: { id: { in: ids }, followStatus: "已成交" } }), "状态没改").toBe(0);
    }
  });

  it("跨页全选（取全部客户ids）：本线非下属不当只读剔掉；别线虚线下属照旧算只读剔掉", async () => {
    const r = await 以条线总(() => 取全部客户ids({} as never));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.ids).toContain(客户号.同线);
    expect(r.ids).toContain(客户号.下属);
    expect(r.ids).not.toContain(客户号.外虚);
    expect(r.只读, "只有别线虚线下属那一位算只读").toBe(1);
  });
});
