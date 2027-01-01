/**
 * 金额第二刀 B1 单：发票、回款凭证、财务确认回款（只做后端）。
 *   一、纯规则：三处答案（A / B 都跑）、已开票合计、规整发票、回款已确认
 *   二、开关：默认关；随财务管理；关着不查库、同一个引用
 *   三、发票：建 / 改 / 作废；第一张发票手填数不丢；作废到不剩回到手填；不同币种不相加；角色表
 *   四、回款凭证附件：传 / 列 / 鉴权；项目附件列表不带凭证；回款删了 / 项目进回收站跟着藏、恢复跟着回来
 *   五、确认回款：确认 / 撤销（只有系统管理员、原因必填）；锁住；留痕；并发（真开两个连接）
 *   六、合并 / 导入撤回 / 换负责人
 * 测试数据都是编的；时间一律用注入的固定毫秒数，不依赖今天的日期。
 */
import { 去编号 } from "./helpers/strip-ids";
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { PrismaClient } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { 单连接 } from "@/lib/sqlite-url";
import { resetDb } from "./reset";
import { 北京日 } from "./helpers/beijing-date";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 看已删 } from "@/lib/enterprise/soft-delete-core";
import { 列附件, 项目分类附件数 } from "@/lib/attachments";
import { 阶段和钱拦, 钱 } from "@/lib/enterprise/project-merge";
import { 项目挂件 } from "@/lib/enterprise-import/project-target";
import { 记回款, 删回款 } from "@/packs/finance/lib/payment-db";
import { 凭证开着 } from "@/lib/project-core/proof-switch";
import {
  规整发票, 已开票合计of, 能传凭证口径, 确认后能改发票, 回款已确认, 手填话, 超可开票, 凭证谁能传, 发票录金额, 确认后财务能改已开票,
  凭证关着话, 已确认锁住话, 撤销要原因话, 结算确认后不能改发票话, 本项目同号话,
} from "@/lib/project-core/proof-rules";
import {
  口径, 列发票, 建发票, 改发票, 作废发票, 改写已开票列, 已开票合计们of, 传凭证附件, 删凭证附件, 列凭证附件, 认凭证挂件,
  确认回款, 撤销回款确认, 列回款确认,
} from "@/packs/finance/lib/proof-db";
import { 条件确认, 条件撤销 } from "@/packs/finance/lib/payment-confirm-step";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 销售: 人, 别的销售: 人, 销管: 人, 财务: 人, 只读: 人, 教练: 人, 市管: 人, 渠运: 人;
let 项目id = "";
const T0 = 1_900_000_000_000;
const 日串 = (ms: number) => 北京日(new Date(ms));
const 某日 = 日串(T0);

const 造人 = async (key: string, name: string, role: string, bizRole: string | null): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  if (bizRole) await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 开 = async (财务管理: boolean, 凭证: boolean) => { await 写能力开关("finance-mgmt", 财务管理); await 写能力开关("finance-proof", 凭证); await 写能力开关("invoice-by-amount", 凭证); };
const 回款 = async (金额 = 100, currency = "CNY") => (await prisma.entProjectPayment.create({ data: { projectId: 项目id, paidAt: new Date(T0), currency, amount: 金额, userId: 销售.id } })).id;
let 号计数 = 0;
/** 每次取都是一个新号码（发票号码必填，同项目同号会被拦） */
const 票 = { amount: 1000, currency: "CNY", invoiceDate: 某日, get invoiceNo() { return `T${++号计数}`; } };
const 文件 = (name = "凭证.pdf") => ({ name, mime: "application/pdf", 字节: new Uint8Array([1, 2, 3, 4]) });
const 口径原 = { ...口径 };

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  清能力缓存();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  Object.assign(口径, 口径原);
  管 = await 造人("dir", "测试管", "ADMIN", "director");
  销售 = await 造人("s1", "测试销售甲", "SALES", "sales");
  别的销售 = await 造人("s2", "测试销售乙", "SALES", "sales");
  销管 = await 造人("sm", "测试销管", "MANAGER", "sales_mgr");
  财务 = await 造人("fin", "测试财务甲", "SALES", "admin");
  只读 = await 造人("ro", "测试只读", "SALES", "admin");
  教练 = await 造人("co", "测试教练", "SALES", "coach");
  市管 = await 造人("mk", "测试市管", "SALES", "marketing_mgr");
  渠运 = await 造人("ch", "测试渠运", "SALES", "channel_ops");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [财务.id]);
  const c = await prisma.customer.create({ data: { name: "编造客户一", phone: "13900000001", salesOwnerId: 销售.id } });
  const p = await prisma.project.create({ data: { name: "编造订单一", customerId: c.id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货", amount: 100000, currency: "CNY", contractAmount: 120000, contractCurrency: "CNY" } });
  项目id = p.id;
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => { 开票列表财务.delete(财务.id); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); Object.assign(口径, 口径原) });
afterAll(async () => { await prisma.$disconnect(); });

describe("一、纯规则", () => {
  it("三处默认答案都是 A", () => {
    expect(发票录金额).toBe(true);
    expect(凭证谁能传).toBe("负责人和财务");
    expect(确认后财务能改已开票).toBe(true);
  });
  it("② 谁能传：A 负责人和财务都行、B 只有财务；系统管理员两种都行；别人不行", () => {
    const 人们 = { 负责人: { 系统管理员: false, 负责人: true, 财务: false }, 财务: { 系统管理员: false, 负责人: false, 财务: true }, 管: { 系统管理员: true, 负责人: false, 财务: false }, 别人: { 系统管理员: false, 负责人: false, 财务: false } };
    expect(Object.entries(人们).map(([k, v]) => [k, 能传凭证口径(v, "负责人和财务")])).toEqual([["负责人", true], ["财务", true], ["管", true], ["别人", false]]);
    expect(Object.entries(人们).map(([k, v]) => [k, 能传凭证口径(v, "仅财务")])).toEqual([["负责人", false], ["财务", true], ["管", true], ["别人", false]]);
  });
  it("③ 确认后财务能不能改：A 能、B 不能；没确认都能；系统管理员都能", () => {
    expect(确认后能改发票({ 结算已确认: true, 系统管理员: false }, true)).toBe(true);
    expect(确认后能改发票({ 结算已确认: true, 系统管理员: false }, false)).toBe(false);
    expect(确认后能改发票({ 结算已确认: true, 系统管理员: true }, false)).toBe(true);
    expect(确认后能改发票({ 结算已确认: false, 系统管理员: false }, false)).toBe(true);
  });
  it("回款已确认：确认时刻有值才算；空 / null / 空串都不算", () => {
    expect(回款已确认({ confirmedAt: new Date(T0) })).toBe(true);
    expect(回款已确认({ confirmedAt: new Date(T0).toISOString() })).toBe(true);
    for (const x of [{ confirmedAt: null }, {}, null, undefined, { confirmedAt: "" }]) expect(回款已确认(x)).toBe(false);
  });
  it("规整发票：A 金额、币种、开票日都要；B 金额存空、币种缺省取项目币种、开票日可空；发票号码必填", () => {
    const 号 = { invoiceNo: "N1" };
    expect(规整发票({ amount: 12.345, currency: "CNY", invoiceDate: 某日, ...号 }, "CNY", true)).toEqual({ error: "发票金额最多两位小数" });
    expect(规整发票({ amount: 0, currency: "CNY", invoiceDate: 某日, ...号 }, "CNY", true)).toEqual({ error: "发票金额要大于 0" });
    expect(规整发票({ amount: 5, currency: "CNY", ...号 }, "CNY", true)).toEqual({ error: "开票日期要选一天" });
    expect(规整发票({ amount: 5, invoiceDate: 某日, ...号 }, "CNY", true)).toEqual({ error: "币种要选一个" });
    expect(规整发票({ amount: 5, currency: "ZZZ", invoiceDate: 某日, ...号 }, "CNY", true)).toEqual({ error: "币种要选一个" });
    expect(规整发票({ amount: 5.5, currency: "USD", invoiceDate: 某日, ...号 }, "CNY", true)).toMatchObject({ amount: 5.5, currency: "USD" });
    expect(规整发票({ amount: 999, ...号 }, "EUR", false)).toEqual({ amount: null, currency: "EUR", invoiceDate: null, invoiceNo: "N1", orderCount: null, invoiceTotal: null });
    expect(规整发票({ amount: 999, currency: "USD", invoiceDate: 某日, ...号 }, "EUR", false)).toMatchObject({ amount: null, currency: "USD" });
    // 号码必填：空、全空白都拦；全角 / 小写 / 中间空格规整成同一个
    for (const 空 of [undefined, "", "   ", null, 5]) expect(规整发票({ amount: 5, currency: "CNY", invoiceDate: 某日, invoiceNo: 空 }, "CNY", true)).toEqual({ error: "发票号码要填" });
    expect(规整发票({ amount: 5, currency: "CNY", invoiceDate: 某日, invoiceNo: " ab 12ＣＤ " }, "CNY", true)).toMatchObject({ invoiceNo: "AB12CD" });
  });
  it("已开票合计：没有有效发票 = 手填数；有 = 发票加总，手填原值带着并标需核对；不同币种不相加", () => {
    expect(已开票合计of(500, [], "CNY")).toMatchObject({ 数: 500, 来源: "手填", 需核对: false });
    expect(已开票合计of(null, [], "CNY")).toMatchObject({ 数: null, 来源: "手填" });
    const 一 = 已开票合计of(500, [{ amount: 300, currency: "CNY" }], "CNY");
    expect(一).toMatchObject({ 数: 300, 来源: "发票", 手填: 500, 需核对: true, 多币种: false });
    expect(手填话(500)).toBe("手填 500，请财务核对");
    expect(已开票合计of(500, [{ amount: 200, currency: "CNY" }, { amount: 300, currency: "CNY" }], "CNY")).toMatchObject({ 数: 500, 需核对: false });
    expect(已开票合计of(null, [{ amount: 10, currency: "CNY" }], "CNY")).toMatchObject({ 数: 10, 需核对: false });
    const 多 = 已开票合计of(null, [{ amount: 100, currency: "CNY" }, { amount: 7, currency: "USD" }, { amount: 50, currency: "CNY" }], "CNY");
    expect(多).toMatchObject({ 数: 150, 币种: "CNY", 多币种: true });
    expect(多.分币种).toEqual([{ 币种: "CNY", 数: 150 }, { 币种: "USD", 数: 7 }]);
    expect(已开票合计of(null, [{ amount: 7, currency: "USD" }], "CNY")).toMatchObject({ 数: 7, 币种: "USD" });
    expect(已开票合计of(500, [{ amount: 7, currency: "USD" }], "CNY").需核对).toBe(true);
  });
  it("① B（不录金额）：有发票也一律用手填数", () => {
    expect(已开票合计of(500, [{ amount: null, currency: "CNY" }], "CNY", false)).toMatchObject({ 数: 500, 来源: "手填", 有效发票数: 1 });
    expect(已开票合计of(500, [{ amount: 300, currency: "CNY" }], "CNY", false)).toMatchObject({ 数: 500, 来源: "手填" });
  });
  it("超可开票：同币种才比；币种不同、算不出都不报", () => {
    expect(超可开票(11, 10, "CNY", "CNY")).toBe(true);
    expect(超可开票(10, 10, "CNY", "CNY")).toBe(false);
    expect(超可开票(11, 10, "USD", "CNY")).toBe(false);
    expect(超可开票(11, null, "CNY", "CNY")).toBe(false);
  });
});

describe("二、开关：默认关；随财务管理；关着不查库", () => {
  it("没设 = 关；只开新开关（财务管理关着）= 关；只开财务管理 = 关；两个都开 = 开；拨回 = 关", async () => {
    expect(凭证开着()).toBe(false);
    await 开(false, true); expect(凭证开着()).toBe(false);
    await 写能力开关("finance-mgmt", true); await 写能力开关("invoice-by-amount", false); await 写能力开关("finance-proof", true);
    expect(凭证开着(), "去勾选关着，发票合计对不上开票页的旧勾选，不生效").toBe(false);
    await 开(true, false); expect(凭证开着()).toBe(false);
    await 开(true, true); expect(凭证开着()).toBe(true);
    await 开(true, false); expect(凭证开着()).toBe(false);
  });
  it("关着：每个入口第一句就拒（话一样），库里一行不动、不查库；改写已开票列同一个引用", async () => {
    const 款 = await 回款();
    await prisma.entProjectInvoice.create({ data: { projectId: 项目id, amount: 5, currency: "CNY" } });
    const spy = vi.spyOn(prisma.entProjectInvoice, "findMany");
    const 拒 = { ok: false, error: 凭证关着话 };
    for (const [名, r] of [
      ["列发票", await 以(销售, () => 列发票(销售, 项目id))], ["建发票", await 以(财务, () => 建发票({ ...财务 }, 项目id, 票))],
      ["确认", await 以(财务, () => 确认回款({ ...财务 }, 款, undefined, "cash"))], ["撤销", await 以(管, () => 撤销回款确认({ ...管 }, 款, "x"))],
      ["传", await 以(财务, () => 传凭证附件({ ...财务 }, { paymentId: 款 }, 文件()))], ["列凭证", await 以(销售, () => 列凭证附件(销售, { paymentId: 款 }))],
      ["列确认", await 以(销售, () => 列回款确认(销售, 项目id))],
    ] as const) expect(r, 名).toEqual(拒);
    const 行们 = [{ id: 项目id, invoicedAmount: 77, currency: "CNY", contractCurrency: "CNY" }];
    expect(await 改写已开票列(行们)).toBe(行们);
    expect((await 已开票合计们of(行们)).get(项目id)).toMatchObject({ 数: 77, 来源: "手填" });
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
    expect(await prisma.entProjectInvoice.count()).toBe(1);
    expect(await prisma.attachment.count()).toBe(0);
    expect((await prisma.entProjectPayment.findUnique({ where: { id: 款 } }))!.confirmedAt).toBeNull();
    expect(await prisma.auditLog.count({ where: { action: { in: ["invoice-create", "payment-confirm", "proof-upload"] } } })).toBe(0);
  });
  it("关着：老的回款记、删照旧（没确认过的行不受影响）", async () => {
    const r = await 以(销售, () => 记回款(销售, 项目id, { paidAt: 某日, currency: "CNY", amount: 9 }));
    expect(r.ok).toBe(true);
    const d = await 以(销售, () => 删回款(销售, r.id!));
    expect(d.ok).toBe(true);
  });
});

describe("三、发票", () => {
  beforeEach(async () => { await 开(true, true); });
  it("角色表：财务、系统管理员能写；负责人、别的销售、销管、只读、教练不能；市管 / 渠运连看都不行；公海里谁都不能写", async () => {
    const 写 = async (u: 人) => (await 以(u, () => 建发票({ ...u }, 项目id, 票))).ok;
    expect(await 写(财务)).toBe(true);
    expect(await 写(管)).toBe(true);
    for (const u of [销售, 别的销售, 销管, 只读, 教练, 市管, 渠运]) expect(await 写(u), u.name).toBe(false);
    expect(await prisma.entProjectInvoice.count()).toBe(2);
    for (const u of [市管, 渠运]) expect(await 以(u, () => 列发票(u, 项目id)), u.name).toMatchObject({ ok: false });
    expect(await 以(销售, () => 列发票(销售, 项目id))).toMatchObject({ ok: true, 能写: false });
    expect(await 以(财务, () => 列发票(财务, 项目id))).toMatchObject({ ok: true, 能写: true });
    await prisma.project.update({ where: { id: 项目id }, data: { pooledAt: new Date(T0) } });
    for (const u of [财务, 管]) expect(await 以(u, () => 建发票({ ...u }, 项目id, 票)), u.name).toMatchObject({ ok: false });
    expect(await prisma.entProjectInvoice.count()).toBe(2);
  });
  it("看不到金额的人（金额遮）：列发票不返回任何数", async () => {
    const r = await 以(市管, () => 列发票(市管, 项目id));
    expect(r).toMatchObject({ ok: false });
    expect(去编号(r)).not.toMatch(/1000|120000/);
  });
  it("第一张发票传上来：手填数不丢（库里原值不动，合计里带着，标需核对）；作废到一张不剩，合计 0、不退回手填数（E-1296 补）", async () => {
    await prisma.project.update({ where: { id: 项目id }, data: { invoicedAmount: 500 } });
    const a = await 以(财务, () => 建发票({ ...财务 }, 项目id, { ...票, amount: 300 }));
    expect(a).toMatchObject({ ok: true, 合计: { 数: 300, 来源: "发票", 手填: 500, 需核对: true } });
    expect((await prisma.project.findUnique({ where: { id: 项目id } }))!.invoicedAmount).toBe(500);
    const b = await 以(财务, () => 建发票({ ...财务 }, 项目id, { ...票, amount: 200 }));
    expect(b).toMatchObject({ ok: true, 合计: { 数: 500, 需核对: false } });
    if (!a.ok || !b.ok) throw new Error("x");
    expect(await 以(财务, () => 作废发票({ ...财务 }, a.id, "开错了"))).toMatchObject({ ok: true, 合计: { 数: 200, 来源: "发票" } });
    expect(await 以(财务, () => 作废发票({ ...财务 }, b.id, "开错了"))).toMatchObject({ ok: true, 合计: { 数: 0, 来源: "发票", 有效发票数: 0, 手填: 500, 需核对: false } });
    expect(await prisma.entProjectInvoice.count()).toBe(2); // 软作废：行留着
    expect(await prisma.entProjectInvoice.count({ where: { voidedAt: null } })).toBe(0);
    expect(await prisma.auditLog.count({ where: { action: "invoice-void" } })).toBe(2);
    expect((await prisma.auditLog.findFirst({ where: { action: "invoice-create" }, orderBy: { at: "asc" } }))!.detail).toContain("\"手填\":500");
  });
  it("改发票：金额、币种、日期都能改，合计跟着；不同币种不相加；不存在的回一句话", async () => {
    const a = await 以(财务, () => 建发票({ ...财务 }, 项目id, 票));
    if (!a.ok) throw new Error("x");
    await 以(财务, () => 建发票({ ...财务 }, 项目id, { amount: 9, currency: "USD", invoiceDate: 某日, invoiceNo: "B2" }));
    const l = await 以(财务, () => 列发票(财务, 项目id));
    expect(l).toMatchObject({ ok: true, 合计: { 数: 1000, 币种: "CNY", 多币种: true } });
    expect(await 以(财务, () => 改发票({ ...财务 }, a.id, { ...票, amount: 1500.5, amountReason: "金额录错了" }))).toMatchObject({ ok: true, 合计: { 数: 1500.5 } });
    expect(await 以(销售, () => 改发票({ ...销售 }, a.id, { ...票, amount: 1 }))).toMatchObject({ ok: false });
    expect(await 以(财务, () => 改发票({ ...财务 }, "不存在", 票))).toMatchObject({ ok: false });
    expect(await 以(财务, () => 作废发票({ ...财务 }, "不存在", "开错了"))).toMatchObject({ ok: false });
  });
  it("T-0458 老式票：代码 + 号码连着填，空格 / 全角 / 小写不同写法按整串规整后查重（同项目同号被拦）", async () => {
    expect(规整发票({ amount: 5, currency: "CNY", invoiceDate: 某日, invoiceNo: " 044001900111 0012\u30003456 " }, "CNY", true)).toMatchObject({ invoiceNo: "044001900111" + "00123456" });
    expect(规整发票({ amount: 5, currency: "CNY", invoiceDate: 某日, invoiceNo: "０４４００１９００１１１００１２３４５６" }, "CNY", true)).toMatchObject({ invoiceNo: "04400190011100123456" });
    const a = await 以(财务, () => 建发票({ ...财务 }, 项目id, { amount: 1, currency: "CNY", invoiceDate: 某日, invoiceNo: "044001900111 00123456" }));
    expect(a.ok).toBe(true);
    const b = await 以(财务, () => 建发票({ ...财务 }, 项目id, { amount: 1, currency: "CNY", invoiceDate: 某日, invoiceNo: "０４４００１９００１１１　００１２３４５６" }));
    expect(b).toMatchObject({ ok: false });
    expect((b as { error: string }).error).toContain(本项目同号话);
    expect((await prisma.entProjectInvoice.findMany())[0].invoiceNo).toBe("04400190011100123456");
  });
  it("① B（不录金额）：金额一律存空，已开票金额仍是手填数", async () => {
    口径.发票录金额 = false;
    await prisma.project.update({ where: { id: 项目id }, data: { invoicedAmount: 500 } });
    const a = await 以(财务, () => 建发票({ ...财务 }, 项目id, { amount: 300, invoiceNo: "B1" }));
    expect(a).toMatchObject({ ok: true, 合计: { 数: 500, 来源: "手填", 有效发票数: 1 } });
    expect((await prisma.entProjectInvoice.findMany())[0]).toMatchObject({ amount: null, currency: "CNY" });
    const 行们 = [{ id: 项目id, invoicedAmount: 500, currency: "CNY", contractCurrency: "CNY" }];
    expect(await 改写已开票列(行们)).toBe(行们);
  });
  it("③ 结算确认之后：A 财务能录；B 财务不能、系统管理员能", async () => {
    await prisma.project.update({ where: { id: 项目id }, data: { settleStatus: "已确认" } });
    expect((await 以(财务, () => 建发票({ ...财务 }, 项目id, 票))).ok).toBe(true);
    口径.确认后财务能改已开票 = false;
    expect(await 以(财务, () => 建发票({ ...财务 }, 项目id, 票))).toEqual({ ok: false, error: 结算确认后不能改发票话 });
    expect((await 以(管, () => 建发票({ ...管 }, 项目id, 票))).ok).toBe(true);
  });
  it("改写已开票列：有发票的项目换成发票合计，没发票的原样；其它币种的发票不并进主币种", async () => {
    await prisma.project.update({ where: { id: 项目id }, data: { invoicedAmount: 5 } });
    const c2 = await prisma.customer.create({ data: { name: "编造客户二", phone: "13900000002", salesOwnerId: 销售.id } });
    const 另 = await prisma.project.create({ data: { name: "编造订单二", customerId: c2.id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货", amount: 1, currency: "CNY", invoicedAmount: 8 } });
    await prisma.entProjectInvoice.createMany({ data: [{ projectId: 项目id, amount: 40, currency: "CNY" }, { projectId: 项目id, amount: 2, currency: "USD" }] });
    const 前 = [{ id: 项目id, invoicedAmount: 5, currency: "CNY", contractCurrency: "CNY" }, { id: 另.id, invoicedAmount: 8, currency: "CNY", contractCurrency: null }];
    const 后 = await 改写已开票列(前);
    expect(后.map((x) => x.invoicedAmount)).toEqual([40, 8]);
    expect(前[0].invoicedAmount).toBe(5);
  });
});

describe("四、回款凭证附件", () => {
  beforeEach(async () => { await 开(true, true); });
  it("② A：负责人、财务、系统管理员能传；别的销售、销管、只读、教练不能；市管 / 渠运连列都看不到", async () => {
    const 款 = await 回款();
    const 传 = async (u: 人) => (await 以(u, () => 传凭证附件({ ...u }, { paymentId: 款 }, 文件()))).ok;
    for (const u of [销售, 财务, 管]) expect(await 传(u), u.name).toBe(true);
    for (const u of [别的销售, 销管, 只读, 教练, 市管, 渠运]) expect(await 传(u), u.name).toBe(false);
    const 行们 = await prisma.attachment.findMany();
    expect(行们).toHaveLength(3);
    expect(行们.every((a) => a.paymentId === 款 && a.projectId === 项目id)).toBe(true);
    expect(await 以(销售, () => 列凭证附件(销售, { paymentId: 款 }))).toMatchObject({ ok: true, 能传: true });
    // 现底（销售只看得到自己的项目）：别的销售连项目都读不到，列凭证拒掉（找不到）、不返回任何附件；T2 原写「能看不能传」是合并前别的销售还看得到他人项目时的写法
    const 别人看 = await 以(别的销售, () => 列凭证附件(别的销售, { paymentId: 款 }));
    expect(别人看).toMatchObject({ ok: false });
    expect(JSON.stringify(别人看)).not.toContain("凭证.pdf");
    for (const u of [市管, 渠运]) {
      const r = await 以(u, () => 列凭证附件(u, { paymentId: 款 }));
      expect(r, u.name).toMatchObject({ ok: false });
      expect(JSON.stringify(r)).not.toContain("凭证.pdf");
    }
  });
  it("② B：只有财务（和系统管理员）能传，负责人不能", async () => {
    口径.凭证谁能传 = "仅财务";
    const 款 = await 回款();
    expect(await 以(销售, () => 传凭证附件({ ...销售 }, { paymentId: 款 }, 文件()))).toMatchObject({ ok: false });
    expect((await 以(财务, () => 传凭证附件({ ...财务 }, { paymentId: 款 }, 文件()))).ok).toBe(true);
    expect((await 以(管, () => 传凭证附件({ ...管 }, { paymentId: 款 }, 文件()))).ok).toBe(true);
  });
  it("发票附件：只有能写发票的人能传；传到别的发票 id / 不存在的回一句话", async () => {
    const a = await 以(财务, () => 建发票({ ...财务 }, 项目id, 票));
    if (!a.ok) throw new Error("x");
    expect((await 以(财务, () => 传凭证附件({ ...财务 }, { invoiceId: a.id }, 文件("发票.pdf")))).ok).toBe(true);
    expect(await 以(销售, () => 传凭证附件({ ...销售 }, { invoiceId: a.id }, 文件()))).toMatchObject({ ok: false });
    expect(await 以(财务, () => 传凭证附件({ ...财务 }, { invoiceId: "不存在" }, 文件()))).toMatchObject({ ok: false });
    expect(await 以(销售, () => 列发票(销售, 项目id))).toMatchObject({ ok: true, 发票们: [{ 附件数: 1 }] });
  });
  it("项目附件列表和计数不带凭证附件（它们另有鉴权）", async () => {
    const 款 = await 回款();
    await 以(销售, () => 传凭证附件({ ...销售 }, { paymentId: 款 }, 文件()));
    await prisma.attachment.create({ data: { projectId: 项目id, name: "合同.pdf", mime: "application/pdf", size: 1, sha256: "x", tag: "合同" } });
    const 列 = await 列附件(prisma as never, { projectId: 项目id });
    expect(列.map((x) => x.name)).toEqual(["合同.pdf"]);
    expect(await 项目分类附件数(prisma as never, 项目id)).toMatchObject({ 合同: 1, 其它: 0 });
  });
  it("下载 / 删除鉴权（认凭证挂件）：能看的人能取、看不到金额的人 404、关着 404；删要上传人或系统管理员", async () => {
    const 款 = await 回款();
    const r = await 以(销售, () => 传凭证附件({ ...销售 }, { paymentId: 款 }, 文件()));
    if (!r.ok) throw new Error("x");
    const 行 = (await prisma.attachment.findUnique({ where: { id: r.附件.id } }))!;
    expect(await 以(销售, () => 认凭证挂件(行, false))).toEqual({ 叫法: "回款凭证" });
    expect(await 以(财务, () => 认凭证挂件(行, false))).toEqual({ 叫法: "回款凭证" });
    for (const u of [市管, 渠运]) expect(await 以(u, () => 认凭证挂件(行, false)), u.name).toMatchObject({ 状态: 404 });
    expect(await 以(财务, () => 认凭证挂件(行, "删"))).toMatchObject({ 状态: 403 });
    expect(await 以(管, () => 认凭证挂件(行, "删"))).toEqual({ 叫法: "回款凭证" });
    expect(await 以(销售, () => 认凭证挂件(行, "删"))).toEqual({ 叫法: "回款凭证" });
    expect(await 认凭证挂件({ id: "x", paymentId: null, invoiceId: null }, false)).toBeNull();
    await 开(true, false);
    expect(await 以(销售, () => 认凭证挂件(行, false))).toMatchObject({ 状态: 404 });
  });
  it("回款删了：凭证跟着藏（行留着）；项目进回收站：跟着藏，恢复跟着回来", async () => {
    const 款 = await 回款();
    const r = await 以(销售, () => 传凭证附件({ ...销售 }, { paymentId: 款 }, 文件()));
    if (!r.ok) throw new Error("x");
    const 行 = (await prisma.attachment.findUnique({ where: { id: r.附件.id } }))!;
    await prisma.project.update({ where: { id: 项目id }, data: { deletedAt: new Date(T0) } });
    expect(await 以(销售, () => 列凭证附件(销售, { paymentId: 款 }))).toMatchObject({ ok: false });
    expect(await 以(销售, () => 认凭证挂件(行, false))).toMatchObject({ 状态: 404 });
    await 看已删(() => prisma.project.update({ where: { id: 项目id }, data: { deletedAt: null } }));
    expect(await 以(销售, () => 列凭证附件(销售, { paymentId: 款 }))).toMatchObject({ ok: true, 附件们: [{ id: r.附件.id }] });
    expect((await 以(销售, () => 删回款(销售, 款))).ok).toBe(true);
    expect(await 以(销售, () => 列凭证附件(销售, { paymentId: 款 }))).toMatchObject({ ok: false });
    expect(await 以(销售, () => 认凭证挂件(行, false))).toMatchObject({ 状态: 404 });
    expect(await prisma.attachment.count()).toBe(1);
  });
  it("删凭证附件：上传人本人或系统管理员；别人不行", async () => {
    const 款 = await 回款();
    const r = await 以(销售, () => 传凭证附件({ ...销售 }, { paymentId: 款 }, 文件()));
    if (!r.ok) throw new Error("x");
    expect(await 以(财务, () => 删凭证附件({ ...财务 }, r.附件.id))).toMatchObject({ ok: false });
    expect(await 以(销售, () => 删凭证附件({ ...销售 }, r.附件.id))).toEqual({ ok: true });
    expect(await prisma.attachment.count()).toBe(0);
  });
});

describe("五、确认回款", () => {
  beforeEach(async () => { await 开(true, true); });
  it("确认：财务、系统管理员能；负责人、别的销售、销管、只读、教练、市管、渠运都不能；留痕有确认人和时刻", async () => {
    const 款 = await 回款();
    for (const u of [销售, 别的销售, 销管, 只读, 教练, 市管, 渠运]) expect(await 以(u, () => 确认回款({ ...u }, 款, new Date(T0), "cash")), u.name).toMatchObject({ ok: false });
    expect(await 以(财务, () => 确认回款({ ...财务 }, 款, new Date(T0 + 1000), "cash"))).toMatchObject({ ok: true, 变了: true, 确认人: 财务.id, 确认时刻: new Date(T0 + 1000).toISOString() });
    expect(回款已确认(await prisma.entProjectPayment.findUnique({ where: { id: 款 } }))).toBe(true);
    const 痕 = await prisma.auditLog.findMany({ where: { action: "payment-confirm" } });
    expect(痕).toHaveLength(1);
    expect(痕[0]).toMatchObject({ userId: 财务.id, at: new Date(T0 + 1000) });
    expect(痕[0].detail).toContain(财务.id);
    expect(await 以(销售, () => 列回款确认(销售, 项目id))).toMatchObject({ ok: true, 各笔: [{ paymentId: 款, 已确认: true, 确认人: 财务.id }], 能确认: false, 能撤销: false, 能传: true });
    expect(await 以(管, () => 列回款确认(管, 项目id))).toMatchObject({ ok: true, 能确认: true, 能撤销: true });
  });
  it("再确认一次：当作成功、没变、不重复留痕、确认人不被换", async () => {
    const 款 = await 回款();
    await 以(财务, () => 确认回款({ ...财务 }, 款, new Date(T0), "cash"));
    expect(await 以(管, () => 确认回款({ ...管 }, 款, new Date(T0 + 5000), "cash"))).toMatchObject({ ok: true, 变了: false, 确认人: 财务.id });
    expect(await prisma.auditLog.count({ where: { action: "payment-confirm" } })).toBe(1);
  });
  it("确认后锁住：回款删不掉、凭证传不进也删不掉；撤销后恢复", async () => {
    const 款 = await 回款();
    const r = await 以(销售, () => 传凭证附件({ ...销售 }, { paymentId: 款 }, 文件()));
    if (!r.ok) throw new Error("x");
    await 以(财务, () => 确认回款({ ...财务 }, 款, new Date(T0), "cash"));
    expect(await 以(销售, () => 删回款(销售, 款))).toEqual({ ok: false, error: 已确认锁住话 });
    expect(await 以(销售, () => 传凭证附件({ ...销售 }, { paymentId: 款 }, 文件()))).toEqual({ ok: false, error: 已确认锁住话 });
    expect(await 以(管, () => 传凭证附件({ ...管 }, { paymentId: 款 }, 文件()))).toEqual({ ok: false, error: 已确认锁住话 });
    expect(await 以(销售, () => 删凭证附件({ ...销售 }, r.附件.id))).toEqual({ ok: false, error: 已确认锁住话 });
    expect(await prisma.entProjectPayment.count()).toBe(1);
    await 以(管, () => 撤销回款确认({ ...管 }, 款, "录错金额"));
    expect((await 以(销售, () => 传凭证附件({ ...销售 }, { paymentId: 款 }, 文件()))).ok).toBe(true);
    expect((await 以(销售, () => 删回款(销售, 款))).ok).toBe(true);
  });
  it("撤销：只有系统管理员；原因必填、最多 200 字；没确认的撤销不了；留痕记原因和原确认人", async () => {
    const 款 = await 回款();
    expect(await 以(管, () => 撤销回款确认({ ...管 }, 款, "原因"))).toMatchObject({ ok: false });
    await 以(财务, () => 确认回款({ ...财务 }, 款, new Date(T0), "cash"));
    for (const u of [财务, 销售, 销管, 只读]) expect(await 以(u, () => 撤销回款确认({ ...u }, 款, "原因")), u.name).toMatchObject({ ok: false });
    expect(await 以(管, () => 撤销回款确认({ ...管 }, 款, "   "))).toEqual({ ok: false, error: 撤销要原因话 });
    expect(await 以(管, () => 撤销回款确认({ ...管 }, 款, "长".repeat(201)))).toMatchObject({ ok: false });
    expect(回款已确认(await prisma.entProjectPayment.findUnique({ where: { id: 款 } }))).toBe(true);
    expect(await 以(管, () => 撤销回款确认({ ...管 }, 款, "录错了", new Date(T0 + 9000)))).toMatchObject({ ok: true, 确认人: null, 确认时刻: null });
    const 行 = (await prisma.entProjectPayment.findUnique({ where: { id: 款 } }))!;
    expect([行.confirmedById, 行.confirmedAt]).toEqual([null, null]);
    const 痕 = (await prisma.auditLog.findFirst({ where: { action: "payment-revoke" } }))!;
    expect(痕.detail).toContain("录错了");
    expect(痕.detail).toContain(财务.id);
    expect(await 以(管, () => 撤销回款确认({ ...管 }, 款, "再撤"))).toMatchObject({ ok: false });
  });
  it("公海里的项目、回收站里的项目：谁都不能确认", async () => {
    const 款 = await 回款();
    await prisma.project.update({ where: { id: 项目id }, data: { pooledAt: new Date(T0) } });
    for (const u of [财务, 管]) expect(await 以(u, () => 确认回款({ ...u }, 款, undefined, "cash")), u.name).toMatchObject({ ok: false });
    await prisma.project.update({ where: { id: 项目id }, data: { pooledAt: null, deletedAt: new Date(T0) } });
    expect(await 以(财务, () => 确认回款({ ...财务 }, 款, undefined, "cash"))).toMatchObject({ ok: false });
  });
});

describe("五（续）、并发：真开两个连接", () => {
  const 开连接 = () => new PrismaClient({ datasourceUrl: 单连接(process.env.DATABASE_URL) });
  it("两个连接同时确认同一笔：只有一个赢；确认人是赢的那个", async () => {
    const 款 = await 回款();
    const a = 开连接(), b = 开连接();
    try {
      const r = await Promise.all([条件确认(a, 款, "甲", new Date(T0)), 条件确认(b, 款, "乙", new Date(T0 + 1))]);
      expect(r.filter(Boolean)).toHaveLength(1);
      const 行 = (await prisma.entProjectPayment.findUnique({ where: { id: 款 } }))!;
      expect(行.confirmedById).toBe(r[0] ? "甲" : "乙");
    } finally { await a.$disconnect(); await b.$disconnect(); }
  });
  it("两个连接同时撤销同一笔：只退一次", async () => {
    const 款 = await 回款();
    await prisma.entProjectPayment.update({ where: { id: 款 }, data: { confirmedById: "甲", confirmedAt: new Date(T0) } });
    const a = 开连接(), b = 开连接();
    try {
      const r = await Promise.all([条件撤销(a, 款), 条件撤销(b, 款)]);
      expect(r.filter(Boolean)).toHaveLength(1);
      expect(回款已确认(await prisma.entProjectPayment.findUnique({ where: { id: 款 } }))).toBe(false);
    } finally { await a.$disconnect(); await b.$disconnect(); }
  });
  it("两人同时点确认（整条路径）：一笔确认、一条留痕", async () => {
    await 开(true, true);
    const 款 = await 回款();
    mocks.user = { ...财务 };
    const [甲, 乙] = await Promise.all([以(财务, () => 确认回款({ ...财务 }, 款, new Date(T0), "cash")), 以(管, () => 确认回款({ ...管 }, 款, new Date(T0 + 1), "cash"))]);
    expect([甲, 乙].every((x) => x.ok)).toBe(true);
    expect([甲, 乙].filter((x) => x.ok && x.变了)).toHaveLength(1);
    expect(await prisma.auditLog.count({ where: { action: "payment-confirm" } })).toBe(1);
  });
});

describe("六、合并 / 删除恢复 / 导入撤回 / 换负责人", () => {
  beforeEach(async () => { await 开(true, true); });
  it("合并：有发票记录、有回款（含确认的）都拦；不看开关", async () => {
    await prisma.entProjectInvoice.create({ data: { projectId: 项目id, amount: 1, currency: "CNY" } });
    await 回款();
    const 数 = await 钱(prisma, 项目id);
    expect(数).toMatchObject({ 回款: 1, 发票: 1 });
    const 因 = 阶段和钱拦({ name: "编造订单一", phase: "线索" }, "并掉", 数);
    expect(因.some((x) => x.includes("发票记录"))).toBe(true);
    expect(因.some((x) => x.includes("回款"))).toBe(true);
    await 开(false, false);
    expect((await 钱(prisma, 项目id)).发票).toBe(1);
  });
  it("项目进回收站：发票、回款确认、凭证都读不到；恢复后原样回来、合计不变", async () => {
    const 款 = await 回款();
    await 以(财务, () => 建发票({ ...财务 }, 项目id, 票));
    await 以(财务, () => 确认回款({ ...财务 }, 款, undefined, "cash"));
    await prisma.project.update({ where: { id: 项目id }, data: { deletedAt: new Date(T0) } });
    expect(await 以(财务, () => 列发票(财务, 项目id))).toMatchObject({ ok: false });
    expect(await 以(财务, () => 列回款确认(财务, 项目id))).toMatchObject({ ok: false });
    expect(await 以(管, () => 确认回款({ ...管 }, 款, undefined, "cash"))).toMatchObject({ ok: false });
    await 看已删(() => prisma.project.update({ where: { id: 项目id }, data: { deletedAt: null } }));
    expect(await 以(财务, () => 列发票(财务, 项目id))).toMatchObject({ ok: true, 合计: { 数: 1000 } });
    expect(await 以(财务, () => 列回款确认(财务, 项目id))).toMatchObject({ ok: true, 各笔: [{ 已确认: true }] });
  });
  it("导入撤回：有发票、有财务确认过的回款拦；没确认过的回款照旧不拦", async () => {
    const 查 = () => prisma.$transaction((tx) => 项目挂件(tx as never, 项目id, "批次"));
    expect(await 查()).toBeNull();
    const 款 = await 回款();
    expect(await 查()).toBeNull();
    await prisma.entProjectPayment.update({ where: { id: 款 }, data: { confirmedById: "甲", confirmedAt: new Date(T0) } });
    expect(await 查()).toBe("项目下有财务确认过的回款");
    await prisma.entProjectPayment.update({ where: { id: 款 }, data: { confirmedById: null, confirmedAt: null } });
    await prisma.entProjectInvoice.create({ data: { projectId: 项目id, amount: 1, currency: "CNY" } });
    expect(await 查()).toBe("项目下录过发票");
  });
  it("换负责人：发票和凭证跟着项目走；新负责人能传、原负责人不能", async () => {
    const 款 = await 回款();
    const a = await 以(财务, () => 建发票({ ...财务 }, 项目id, 票));
    await 以(销售, () => 传凭证附件({ ...销售 }, { paymentId: 款 }, 文件()));
    await prisma.project.update({ where: { id: 项目id }, data: { ownerId: 别的销售.id } });
    expect(await prisma.entProjectInvoice.count({ where: { projectId: 项目id } })).toBe(a.ok ? 1 : -1);
    expect(await prisma.attachment.count({ where: { paymentId: 款 } })).toBe(1);
    expect((await 以(别的销售, () => 传凭证附件({ ...别的销售 }, { paymentId: 款 }, 文件()))).ok).toBe(true);
    expect(await 以(销售, () => 传凭证附件({ ...销售 }, { paymentId: 款 }, 文件()))).toMatchObject({ ok: false });
  });
});
