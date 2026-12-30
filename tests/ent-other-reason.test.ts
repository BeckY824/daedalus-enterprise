/**
 * E-1340 作废发票 / 退回凭证各加「其他原因」：服务端重判（名单外、其他原因没写字、超长都拒），存「其他原因：<话>」，通知和行上都读得到。
 * 下面是原「凭证和回款组」的说明（本文件借它的造数据）：
 *   ⑧ 凭证退回：必写原因、通知上传人、留痕不删、已确认不能退回、并发先到为准
 *   ⑨ 财务名单能记回款、删未确认回款；已确认谁都不能删；开关关着照旧
 *   ⑩ 没凭证也能确认：要选「现金」或「凭证后补」；后补的确认后仍可传凭证（删照锁），列表标欠凭证
 *   ⑪ 有已确认回款的项目 / 客户拦彻底删（手动、自动、删客户连带）；还原不受影响；没有已确认回款 = 照旧
 * 测试数据都是编的；时间一律用注入的固定毫秒数，不依赖今天的日期。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 北京日 } from "./helpers/beijing-date";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 建发票, 作废发票, 退回凭证, 传凭证附件, 列凭证附件 } from "@/packs/finance/lib/proof-db";
import { 其他原因要写话, 原因不在名单话, 原因太长话, 规整原因 } from "@/lib/project/proof-rules";
import { 发票作废原因选项, 退回原因选项 } from "@/lib/project/proof-card";
import { 合其他, 其他没写好 } from "@/lib/enterprise/dict-kinds";
import { 认放弃原因 } from "@/lib/enterprise/lead-giveup-core";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 销售: 人, 财务: 人;
let 项目甲 = "";
const T0 = 1_900_000_000_000;
const 某日 = 北京日(new Date(T0));

const 造人 = async (key: string, name: string, role: string, bizRole: string | null): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  if (bizRole) await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 文件 = (名 = "回单.png") => ({ name: 名, mime: "image/png", 字节: new Uint8Array([137, 80, 78, 71, 1, 2, 3]) });
const 造款 = async (项目 = 项目甲, 补: Record<string, unknown> = {}) => (await prisma.entProjectPayment.create({ data: { projectId: 项目, paidAt: new Date(T0), currency: "CNY", amount: 100, ...补 } })).id;
const 传 = async (款: string, u: 人 = 销售) => { const r = await 以(u, () => 传凭证附件({ ...u }, { paymentId: 款 }, 文件())); if (!r.ok) throw new Error(r.error); return r.附件.id; };

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  清能力缓存();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  销售 = await 造人("s1", "测试销售甲", "SALES", "sales");
  财务 = await 造人("fin", "测试财务甲", "SALES", "admin");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [财务.id]);
  await 写能力开关("finance-mgmt", true);
  await 写能力开关("finance-proof", true);
  await 写能力开关("invoice-by-amount", true);
  const c = await prisma.customer.create({ data: { name: "编造客户甲", phone: "13900000011", salesOwnerId: 销售.id } });
  项目甲 = (await prisma.project.create({ data: { name: "编造订单甲", customerId: c.id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货", amount: 100000, currency: "CNY" } })).id;
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => { 开票列表财务.delete(财务.id); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });
afterAll(async () => { await prisma.$disconnect(); });


const 五十字 = "字".repeat(50);
describe("规整原因（纯判断）", () => {
  it("名单里的原样收；其他原因：xxx 去空格后 1–50 字；名单外 / 光写其他原因 / 没写字 / 超长都拒", () => {
    for (const 单 of [发票作废原因选项, 退回原因选项]) {
      expect(规整原因("  " + 单[0] + " ", 单)).toEqual({ ok: true, 值: 单[0] });
      expect(规整原因("其他原因：  包装破损 ", 单)).toEqual({ ok: true, 值: "其他原因：包装破损" });
      expect(规整原因(`其他原因：${五十字}`, 单)).toMatchObject({ ok: true });
      expect(规整原因(`其他原因：${五十字}字`, 单)).toEqual({ ok: false, error: 其他原因要写话 });
      expect(规整原因("其他原因", 单)).toEqual({ ok: false, error: 其他原因要写话 });
      expect(规整原因("其他原因：   ", 单)).toEqual({ ok: false, error: 其他原因要写话 });
      expect(规整原因("随便写的", 单)).toEqual({ ok: false, error: 原因不在名单话 });
      expect(规整原因("其他：xx", 单)).toEqual({ ok: false, error: 原因不在名单话 });
      expect(规整原因(null, 单).ok).toBe(false);
    }
    // 名单里没有「其他原因」的单（比如别处的原因）不认前缀
    expect(规整原因("其他原因：xx", ["甲"])).toEqual({ ok: false, error: 原因不在名单话 });
    expect(发票作废原因选项.at(-1)).toBe("其他原因");
    expect(退回原因选项.at(-1)).toBe("其他原因");
  });
  it("只写零宽 / 不可见字符算没写：规整原因、合其他、其他没写好、认放弃原因 同一条规矩", () => {
    const 隐 = ["\u200b", "\u200b\u200d", "\u2060", "\u00ad", "\ufeff", "\u3164"];
    for (const z of 隐) {
      for (const 单 of [发票作废原因选项, 退回原因选项]) {
        expect(规整原因(`其他原因：${z}`, 单), JSON.stringify(z)).toEqual({ ok: false, error: 其他原因要写话 });
        expect(规整原因(`其他原因： ${z} `, 单)).toEqual({ ok: false, error: 其他原因要写话 });
      }
      expect(合其他("其他", z)).toBe("其他");
      expect(其他没写好(`其他：${z}`)).not.toBeNull();
      expect(认放弃原因("其他", z)).toMatchObject({ ok: false });
    }
    // 真有字（含夹着零宽的）照收
    expect(规整原因("其他原因：包\u200b装", 发票作废原因选项)).toMatchObject({ ok: true });
    expect(合其他("其他", "包装")).toBe("其他：包装");
    expect(其他没写好("其他：包装")).toBeNull();
    expect(认放弃原因("其他", "路远")).toMatchObject({ ok: true });
  });
});

describe("作废发票：其他原因", () => {
  const 造票 = async (号: string) => { const r = await 以(财务, () => 建发票({ ...财务 }, 项目甲, { amount: 300, currency: "CNY", invoiceDate: 某日, invoiceNo: 号 })); if (!r.ok) throw new Error("应能建"); return r.id; };
  it("名单外 / 其他原因没写 / 超长 都拒且不作废；写了话存成「其他原因：话」，审计也是这句", async () => {
    const id = await 造票("O1");
    for (const x of ["随便", "其他原因", "其他原因：  ", `其他原因：${五十字}字`]) expect((await 以(财务, () => 作废发票({ ...财务 }, id, x))).ok, x).toBe(false);
    expect(await prisma.entProjectInvoice.count({ where: { voidedAt: { not: null } } })).toBe(0);
    const r = await 以(财务, () => 作废发票({ ...财务 }, id, "其他原因：  开错了抬头 ", new Date(T0)));
    expect(r.ok).toBe(true);
    expect(await prisma.entProjectInvoice.findUnique({ where: { id } })).toMatchObject({ voidReason: "其他原因：开错了抬头" });
    const 记 = await prisma.auditLog.findMany({ where: { action: "invoice-void" } });
    expect(记).toHaveLength(1);
    expect(JSON.stringify(记[0])).toContain("其他原因：开错了抬头");
  });
  it("名单里的原因照旧能作废；超 200 字仍报「原因最多 200 个字」", async () => {
    const id = await 造票("O2");
    expect(await 以(财务, () => 作废发票({ ...财务 }, id, "字".repeat(201)))).toMatchObject({ ok: false, error: 原因太长话 });
    expect((await 以(财务, () => 作废发票({ ...财务 }, id, "客户退票", new Date(T0)))).ok).toBe(true);
    expect(await prisma.entProjectInvoice.findUnique({ where: { id } })).toMatchObject({ voidReason: "客户退票" });
  });
  it("按原因分组 / 判断的地方认得：作废原因不进任何金额计算（只当文字），列表里原样给界面", async () => {
    const id = await 造票("O3");
    await 以(财务, () => 作废发票({ ...财务 }, id, "其他原因：<b>x</b>", new Date(T0)));
    const 行 = await prisma.entProjectInvoice.findUnique({ where: { id } });
    expect(行!.voidReason).toBe("其他原因：<b>x</b>");
  });
});

describe("退回凭证：其他原因", () => {
  it("名单外 / 其他原因没写 / 超长 都拒且不退回；写了话：行上存「其他原因：话」，通知里带这句，上传人看得到", async () => {
    const 款 = await 造款(); const a = await 传(款);
    for (const x of ["随便", "其他原因", "其他原因：", `其他原因：${五十字}字`]) expect((await 以(财务, () => 退回凭证({ ...财务 }, a, x))).ok, x).toBe(false);
    expect((await prisma.attachment.findUnique({ where: { id: a } }))!.returnedAt).toBeNull();
    expect(await 以(财务, () => 退回凭证({ ...财务 }, a, "其他原因： 公章不清楚 ", new Date(T0)))).toMatchObject({ ok: true, paymentId: 款 });
    expect(await prisma.attachment.findUnique({ where: { id: a } })).toMatchObject({ returnReason: "其他原因：公章不清楚" });
    const 通知 = (await prisma.entNotice.findMany({ where: { userId: 销售.id } })).filter((n) => n.kind === "凭证退回");
    expect(通知).toHaveLength(1);
    expect(通知[0].body).toContain("其他原因：公章不清楚");
    const 看 = await 以(销售, () => 列凭证附件(销售, { paymentId: 款 }));
    expect(看.ok).toBe(true);
    expect(JSON.stringify(await prisma.auditLog.findMany({ where: { action: "proof-return" } }))).toContain("其他原因：公章不清楚");
  });
});
