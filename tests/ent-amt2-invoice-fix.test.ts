/**
 * 金额第二刀 审后必改 7 条（1215A-29，审回-27）：每条先红后改。
 *   1 作废光的订单：开票页筛选和显示对得上   2 作废光后可开票金额能改   3 回收站里的订单也占号码、话里写明在哪
 *   4 拦住的话写明订单和登记人；跨订单没超总额先列已录订单、带标记再存   5 整张票金额只给能写的人
 *   6 同号已有别的订单在用：改声明直接拒   7 超开提醒按多合同合计算
 *   另：号码去零宽字符、确认后发票附件不能删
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
import { 规整发票号码, 本项目同号话, 同号没声明话, 同号没声明回收站话, 同号超整张话, 同号声明不能改话, 同号要核对话, 确认后发票附件不能删话 } from "@/lib/project/proof-rules";
import { 口径, 列发票, 建发票, 改发票, 作废发票, 传凭证附件, 删凭证附件, 列凭证附件 } from "@/packs/finance/lib/proof-db";
import { 读开票页 } from "@/packs/finance/lib/invoice-list";
import { 改可开票金额 } from "@/packs/finance/lib/invoice-adjust";
import { 凭证卡数据of } from "@/packs/finance/lib/proof-card-db";
import { 权限组织 } from "@/lib/enterprise/org";
import { 看全部 } from "@/lib/team-scope";
import { 列合同 } from "@/lib/project/contracts-db";
import { 校验规格 } from "@/lib/agent/query";
import { 已开票金额说明, 已开票金额筛选说明 } from "@/lib/agent/query-contract-note";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 销售: 人, 财务: 人;
let 项目甲 = "", 项目乙 = "", 项目丙 = "";
const T0 = 1_900_000_000_000;
const 某日 = 北京日(new Date(T0));
const 口径原 = { ...口径 };

const 造人 = async (key: string, name: string, role: string, bizRole: string | null): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  if (bizRole) await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 票 = (号: string, 补: Record<string, unknown> = {}) => ({ amount: 1000, currency: "CNY", invoiceDate: 某日, invoiceNo: 号, ...补 });
const 录 = async (项目: string, 号: string, 补: Record<string, unknown> = {}) => {
  // 核对过: true = 财务看过清单再存：先取服务端随清单下发的指纹，再带着它提交（真界面就是这样走的）
  const { 核对过, ...余 } = 补;
  const 提 = (额外: Record<string, unknown> = {}) => 以(财务, () => 建发票({ ...财务 }, 项目, 票(号, { ...余, ...额外 })));
  if (!核对过) return 提();
  const 探 = (await 提({ crossChecked: "探" })) as { 核对指纹?: string };
  return 提(探.核对指纹 ? { crossChecked: 探.核对指纹 } : {});
};
const 造项目 = async (名: string, 补: Record<string, unknown> = {}) => {
  const c = await prisma.customer.create({ data: { name: `编造客户${名}`, phone: `139000000${Math.floor(Math.random() * 90) + 10}`, salesOwnerId: 销售.id } });
  return (await prisma.project.create({ data: { name: `编造订单${名}`, customerId: c.id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货", amount: 100000, currency: "CNY", contractAmount: 5000, contractCurrency: "CNY", ...补 } })).id;
};

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  清能力缓存();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  Object.assign(口径, 口径原);
  管 = await 造人("dir", "测试管", "ADMIN", "director");
  销售 = await 造人("s1", "测试销售甲", "SALES", "sales");
  财务 = await 造人("fin", "测试财务甲", "SALES", "admin");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [财务.id]);
  await 写能力开关("finance-mgmt", true);
  await 写能力开关("finance-proof", true);
  await 写能力开关("invoice-by-amount", true);
  项目甲 = await 造项目("甲");
  项目乙 = await 造项目("乙");
  项目丙 = await 造项目("丙");
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => { 开票列表财务.delete(财务.id); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); Object.assign(口径, 口径原) });
afterAll(async () => { await prisma.$disconnect(); });


const 全部 = async (项目: string) => (await prisma.entProjectInvoice.findMany({ where: { projectId: 项目 } })).length;
const 进回收站 = (项目: string) => prisma.project.update({ where: { id: 项目 }, data: { deletedAt: new Date(T0 - 1000) } });
const 名 = (项目: string) => `编造订单${项目 === 项目甲 ? "甲" : 项目 === 项目乙 ? "乙" : "丙"}`;

describe("1 作废光的订单：开票页筛选和显示对得上", () => {
  const 读 = async (状态?: string) => { const r = await 以(财务, () => 读开票页(财务, { 状态, page: 1, pageSize: 100 })); if (!r.ok) throw new Error("应放行"); return r; };
  const 名们 = (r: Awaited<ReturnType<typeof 读>>) => r.行.map((x) => x.订单号.replace("编造订单", "")).sort();
  it("手填 3000 又录一张、作废光：显示未开 0；筛未开有它，已开 / 部分 / 已开满 / 币种不同都没有；没发票的手填仍是已开", async () => {
    await prisma.project.update({ where: { id: 项目甲 }, data: { invoicedAmount: 3000 } });
    await prisma.project.update({ where: { id: 项目乙 }, data: { invoicedAmount: 3000 } }); // 乙：从没录过发票，手填仍算已开
    const a = await 录(项目甲, "N1", { amount: 100 });
    if (!a.ok) throw new Error("x");
    expect((await 以(财务, () => 作废发票({ ...财务 }, a.id, "开错了"))).ok).toBe(true);
    expect(名们(await 读("none"))).toEqual(["丙", "甲"]);
    expect(名们(await 读("no"))).toEqual(["丙", "甲"]);
    expect(名们(await 读("yes"))).toEqual(["乙"]);
    for (const s of ["partial", "full", "currency"]) expect(名们(await 读(s)), s).not.toContain("甲");
    const 全 = await 读();
    expect(全.行.find((x) => x.订单号.endsWith("甲"))).toMatchObject({ 开票态: "none", 开票: { 已开票金额: 0 } });
  });
});

describe("2 作废光之后，可开票金额能改", () => {
  it("有手填数 / 没手填数的订单，录一张再作废光：改可开票金额成功；还有有效发票时仍拦", async () => {
    await prisma.project.update({ where: { id: 项目甲 }, data: { invoicedAmount: 3000 } });
    const a = await 录(项目甲, "K1", { amount: 100 });
    const b = await 录(项目乙, "K2", { amount: 100 });
    if (!a.ok || !b.ok) throw new Error("x");
    const 改 = (项目: string) => 以(财务, () => 改可开票金额({ ...财务 }, 项目, 4321, "公式不对", new Date(T0)));
    expect(await 改(项目甲)).toMatchObject({ ok: false, error: expect.stringContaining("已有发票") });
    for (const x of [a, b]) expect((await 以(财务, () => 作废发票({ ...财务 }, x.id, "开错了"))).ok).toBe(true);
    expect(await 改(项目甲)).toMatchObject({ ok: true, 变了: true });
    expect(await 改(项目乙)).toMatchObject({ ok: true, 变了: true });
    expect((await prisma.project.findUnique({ where: { id: 项目甲 } }))!.invoiceAmountOverride).toBe(4321);
  });
});

describe("3 回收站里的订单也占号码", () => {
  it("没声明的票：订单进回收站后，别的订单录同号 = 先恢复订单再作废（T-1409）+ 写明订单在回收站（不再是「刚有人先录」）", async () => {
    expect((await 录(项目甲, "G1")).ok).toBe(true);
    await 进回收站(项目甲);
    const r = await 录(项目乙, "G1");
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining(同号没声明回收站话) });
    expect((r as { error: string }).error).toContain("先请系统管理员恢复这个订单，再作废");
    expect((r as { error: string }).error).toContain(名(项目甲));
    expect((r as { error: string }).error).toContain("回收站");
    expect(await 全部(项目乙)).toBe(0);
  });
  it("声明过的票：首张 250（整张 300）的订单进回收站后，另一单录 100 被总额拦（算上回收站里的）；录 10 先要核对、列出回收站那单", async () => {
    expect((await 录(项目甲, "G2", { amount: 250, orderCount: 3, invoiceTotal: 300 })).ok).toBe(true);
    await 进回收站(项目甲);
    expect(await 录(项目乙, "G2", { amount: 100 })).toMatchObject({ ok: false, error: expect.stringContaining(同号超整张话) });
    const 要 = await 录(项目乙, "G2", { amount: 10 });
    expect(要).toMatchObject({ ok: false, 需核对: [{ 订单名: 名(项目甲), 在回收站: true }] });
    expect(await 录(项目乙, "G2", { amount: 10, 核对过: true })).toMatchObject({ ok: true });
  });
});

describe("4 拦住的话写明订单和登记人；跨订单没超总额先核对、带标记再存", () => {
  it("同项目同号 / 没声明：话里有订单名和登记人", async () => {
    await 录(项目甲, "W1");
    const 同项目 = await 录(项目甲, "W1");
    expect(同项目).toMatchObject({ ok: false, error: expect.stringContaining(本项目同号话) });
    expect((同项目 as { error: string }).error).toContain("测试财务甲");
    const 别单 = await 录(项目乙, "W1");
    expect((别单 as { error: string }).error).toContain(名(项目甲));
    expect((别单 as { error: string }).error).toContain("测试财务甲");
  });
  it("声明过、没超：第一次回需核对 + 已录清单，库里不多一行；错标记也不存；带对标记才存；改发票换号走同一关", async () => {
    await 录(项目甲, "C1", { amount: 1000, orderCount: 3, invoiceTotal: 3000 });
    const 一 = await 录(项目乙, "C1", { amount: 500 });
    expect(一).toMatchObject({ ok: false, error: expect.stringContaining(同号要核对话), 需核对: [{ 订单名: 名(项目甲), 登记人: "测试财务甲", 在回收站: false }] });
    expect(await 全部(项目乙)).toBe(0);
    for (const 错 of [0, 2, 1, true, "1", "探"]) expect(await 录(项目乙, "C1", { amount: 500, crossChecked: 错 }), String(错)).toMatchObject({ ok: false });
    expect(await 全部(项目乙)).toBe(0);
    expect(await 录(项目乙, "C1", { amount: 500, 核对过: true })).toMatchObject({ ok: true });
    // 丙再录：已录两单，拿甲一单时的旧指纹不行
    expect(await 录(项目丙, "C1", { amount: 100, crossChecked: (一 as { 核对指纹?: string }).核对指纹 })).toMatchObject({ ok: false, 需核对: expect.arrayContaining([expect.objectContaining({ 订单名: 名(项目乙) })]) });
    expect(await 录(项目丙, "C1", { amount: 100, 核对过: true })).toMatchObject({ ok: true });
    // 改发票换号：把丙另一张票改成别人已声明的号，同样要核对
    const 丙 = await 录(项目丙, "C9", { amount: 1 });
    if (!丙.ok) throw new Error("x");
    // 总额 3000：甲 1000 + 乙 500 + 丙 100 已占，再占 1 仍没超；丙已在 C1，这里换进去算本项目同号
    expect(await 以(财务, () => 改发票({ ...财务 }, 丙.id, 票("C1", { amount: 1 })))).toMatchObject({ ok: false, error: expect.stringContaining(本项目同号话) });
  });
  it("指纹：拿别的号码的指纹、旧清单的指纹都存不了；单数没变但换了订单也不能存（只比个数不行）", async () => {
    await 录(项目甲, "F1", { amount: 100, orderCount: 3, invoiceTotal: 900 });
    await 录(项目甲, "F2", { amount: 100, orderCount: 3, invoiceTotal: 900 });
    const 指 = async (项目: string, 号: string) => ((await 录(项目, 号, { amount: 10 })) as { 核对指纹?: string }).核对指纹;
    const f1 = await 指(项目乙, "F1");
    const f2 = await 指(项目乙, "F2");
    expect(f1).toBeTruthy(); expect(f1).not.toBe(f2);
    // 别的号码的指纹：不行
    expect(await 录(项目乙, "F1", { amount: 10, crossChecked: f2 })).toMatchObject({ ok: false, 核对指纹: f1 });
    // 单数没变、换了订单：丙先录（清单 甲+丙），乙拿到指纹；丙那张作废、丁补录（清单 甲+丁，仍是两单）→ 乙旧指纹不行，新的行
    expect((await 录(项目丙, "F1", { amount: 10, 核对过: true })).ok).toBe(true);
    const 旧 = await 指(项目乙, "F1");
    const 丙票 = await prisma.entProjectInvoice.findFirstOrThrow({ where: { projectId: 项目丙, invoiceNo: "F1" } });
    expect((await 以(财务, () => 作废发票({ ...财务 }, 丙票.id, "开错了"))).ok).toBe(true);
    const 项目丁 = await 造项目("丁");
    expect((await 录(项目丁, "F1", { amount: 10, 核对过: true })).ok).toBe(true);
    const 现 = await 录(项目乙, "F1", { amount: 10, crossChecked: 旧 });
    expect(现).toMatchObject({ ok: false, 需核对: [{ 订单名: 名(项目甲) }, { 订单名: expect.stringContaining("丁") }] });
    expect(await 全部(项目乙)).toBe(0);
    expect((await 录(项目乙, "F1", { amount: 10, crossChecked: (现 as { 核对指纹?: string }).核对指纹 })).ok).toBe(true);
  });
  it("公海里的订单名照现有打码：整串是号码的名字不整号露出", async () => {
    const 号名项目 = await 造项目("X", { name: "13912345678" });
    await 录(号名项目, "P1", { amount: 100, orderCount: 2, invoiceTotal: 500 });
    await prisma.project.update({ where: { id: 号名项目 }, data: { pooledAt: new Date(T0 - 1000) } });
    const r = await 录(项目乙, "P1", { amount: 100 });
    expect(r).toMatchObject({ ok: false, 需核对: [{ 登记人: "测试财务甲" }] });
    expect(JSON.stringify(r)).not.toContain("13912345678");
  });
});

describe("5 整张票金额只给能写的人", () => {
  it("列发票 / 发票卡：销售（能看自己的订单、不能写）拿到的整张票金额是 null，含几单还在；财务拿得到", async () => {
    await 录(项目甲, "V1", { amount: 100, orderCount: 3, invoiceTotal: 300 });
    await 录(项目乙, "V1", { amount: 100, 核对过: true });
    const 销 = await 以(销售, () => 列发票(销售, 项目乙));
    if (!销.ok) throw new Error("销售应能看自己订单的发票");
    expect(销.能写).toBe(false);
    expect(销.发票们[0]).toMatchObject({ orderCount: 3, invoiceTotal: null });
    const 财 = await 以(财务, () => 列发票(财务, 项目乙));
    expect(财.ok && 财.发票们[0].invoiceTotal).toBe(300);
    const 卡 = async (u: 人, 项目: string) => 以(u, async () => {
      const p = await prisma.project.findUnique({ where: { id: 项目 }, include: { members: { where: { inviteStatus: "JOINED" }, select: { userId: true } } } });
      return 凭证卡数据of({ ...u }, await 权限组织(), { ...p!, 已加入: p!.members.map((m) => m.userId) });
    });
    expect((await 卡(销售, 项目乙))!.发票卡.发票们[0]).toMatchObject({ 含订单数: 3, 整张票金额: null });
    expect((await 卡(财务, 项目乙))!.发票卡.发票们[0]).toMatchObject({ 含订单数: 3, 整张票金额: 300 });
  });
});

describe("6 同号已有别的订单在用时，改声明不能假装成功", () => {
  it("首张改单数 / 整张金额：拒，库里不变、没留痕；不改声明照常能改金额；第二单录时填得不一样也拒", async () => {
    const a = await 录(项目甲, "E1", { amount: 100, orderCount: 3, invoiceTotal: 300 });
    if (!a.ok) throw new Error("x");
    await 录(项目乙, "E1", { amount: 100, 核对过: true });
    const 日志前 = await prisma.auditLog.count({ where: { action: "invoice-update" } });
    expect(await 以(财务, () => 改发票({ ...财务 }, a.id, 票("E1", { amount: 100, orderCount: 4, invoiceTotal: 800 })))).toMatchObject({ ok: false, error: expect.stringContaining(同号声明不能改话) });
    expect(await 以(财务, () => 改发票({ ...财务 }, a.id, 票("E1", { amount: 100, orderCount: 3, invoiceTotal: 800 })))).toMatchObject({ ok: false, error: expect.stringContaining(同号声明不能改话) });
    expect(await prisma.entProjectInvoice.findUnique({ where: { id: a.id } })).toMatchObject({ orderCount: 3, invoiceTotal: 300 });
    expect(await prisma.auditLog.count({ where: { action: "invoice-update" } })).toBe(日志前);
    expect((await 以(财务, () => 改发票({ ...财务 }, a.id, 票("E1", { amount: 150, orderCount: 3, invoiceTotal: 300, amountReason: "金额录错了" })))).ok).toBe(true);
    expect(await 录(项目丙, "E1", { amount: 10, orderCount: 5, invoiceTotal: 900, 核对过: true })).toMatchObject({ ok: false, error: expect.stringContaining(同号声明不能改话) });
    expect(await 全部(项目丙)).toBe(0);
  });
});

describe("7 超开提醒按多合同合计算", () => {
  it("两份合同合计 10000：录 8000 不提醒；录到合计 12000 才提醒；没开多合同仍按项目上那一格", async () => {
    await 写能力开关("multi-contract", true);
    await prisma.entProjectContract.createMany({ data: [{ projectId: 项目甲, kind: "主合同", amount: 6000, currency: "CNY" }, { projectId: 项目甲, kind: "补充协议", amount: 4000, currency: "CNY" }] });
    const 一 = await 录(项目甲, "O1", { amount: 8000 });
    expect(一).toMatchObject({ ok: true });
    expect(一.ok && 一.提醒).toBeFalsy();
    expect(await 录(项目甲, "O2", { amount: 4000 })).toMatchObject({ ok: true, 提醒: expect.stringContaining("超过") });
  });
});

describe("号码去零宽字符", () => {
  it("零宽空格 / 连接符 / BOM 都去掉：带零宽的号和不带的算同一个", async () => {
    expect(规整发票号码("a\u200b1\u200c2\u200d3\ufeff")).toBe("A123");
    expect((await 录(项目甲, "AB12")).ok).toBe(true);
    expect(await 录(项目甲, "ab\u200b12")).toMatchObject({ ok: false, error: expect.stringContaining(本项目同号话) });
  });
});

describe("确认后发票附件只能传、不能删", () => {
  const 文件 = () => ({ name: "票.pdf", mime: "application/pdf", 字节: new Uint8Array([1, 2, 3, 4]) });
  it("没确认能删（上传人）；确认后能再传，但上传人和系统管理员都删不了、列表里「能删」也是 false；撤销确认后又能删", async () => {
    const a = await 录(项目甲, "F1");
    if (!a.ok) throw new Error("x");
    const 前 = await 以(财务, () => 传凭证附件({ ...财务 }, { invoiceId: a.id }, 文件()));
    const 后 = await 以(财务, () => 传凭证附件({ ...财务 }, { invoiceId: a.id }, 文件()));
    if (!前.ok || !后.ok) throw new Error("x");
    expect((await 以(财务, () => 删凭证附件({ ...财务 }, 前.附件.id))).ok).toBe(true);
    await prisma.project.update({ where: { id: 项目甲 }, data: { settleStatus: "已确认" } });
    const 新 = await 以(财务, () => 传凭证附件({ ...财务 }, { invoiceId: a.id }, 文件()));
    expect(新.ok).toBe(true);
    for (const u of [财务, 管]) expect(await 以(u, () => 删凭证附件({ ...u }, 后.附件.id)), u.name).toEqual({ ok: false, error: 确认后发票附件不能删话 });
    expect(await 以(财务, () => 列凭证附件(财务, { invoiceId: a.id }))).toMatchObject({ ok: true, 能传: true, 能删: false });
    mocks.user = { ...财务 };
    await prisma.project.update({ where: { id: 项目甲 }, data: { settleStatus: null } });
    expect((await 以(财务, () => 删凭证附件({ ...财务 }, 后.附件.id))).ok).toBe(true);
  });
});

describe("AI 按已开票金额筛选 / 排序：明说用的是手填那一格", () => {
  const 规格 = (条件: object[], 排序?: object) => 校验规格({ 表: "项目", 条件, ...(排序 ? { 排序 } : {}), 取: 10 });
  it("凭证开着：按已开票金额筛选或排序加一句；别的字段不加；凭证关着不加", async () => {
    expect(已开票金额说明(规格([{ 字段: "已开票金额", 运算: "大于", 值: 100 }]))).toBe(已开票金额筛选说明);
    expect(已开票金额说明(规格([], { 字段: "已开票金额", 降序: true }))).toBe(已开票金额筛选说明);
    expect(已开票金额说明(规格([{ 字段: "金额", 运算: "大于", 值: 100 }]))).toBe("");
    await 写能力开关("finance-proof", false);
    expect(已开票金额说明(规格([{ 字段: "已开票金额", 运算: "大于", 值: 100 }]))).toBe("");
  });
});

describe("多合同 + 发票全开：看不到金额的人什么数字都拿不到", () => {
  it("市场管理（含创建人只读、公海里的）和渠道运营：列发票 / 发票卡 / 列合同 / 开票页都不带特征数字，也不带发票号码", async () => {
    await 写能力开关("multi-contract", true);
    const 市管 = await 造人("mkt", "测试市管", "SALES", "marketing_mgr");
    const 渠运 = await 造人("ch", "测试渠运", "SALES", "channel_ops");
    const 他 = await 造项目("市管建", { creatorId: 市管.id });
    const 公海 = await 造项目("公海", { creatorId: 市管.id, pooledAt: new Date(T0 - 1000) });
    for (const id of [他, 项目甲, 公海]) {
      await prisma.entProjectContract.createMany({ data: [{ projectId: id, kind: "主合同", amount: 31415, currency: "CNY" }, { projectId: id, kind: "补充协议", amount: 27182, currency: "CNY" }] });
      await prisma.entProjectInvoice.create({ data: { projectId: id, amount: 58597, currency: "CNY", invoiceDate: new Date(T0), invoiceNo: `SECRET${id.slice(-4)}`, orderCount: 2, invoiceTotal: 98765, noHead: 1, createdById: 财务.id } });
    }
    for (const u of [市管, 渠运]) {
      for (const id of [他, 项目甲, 公海]) {
        const 看 = await 以(u, async () => {
          const p = await 看全部(() => prisma.project.findUnique({ where: { id }, include: { members: { where: { inviteStatus: "JOINED" }, select: { userId: true } } } }));
          return JSON.stringify([await 列发票(u, id), await 列合同(u, id), await 凭证卡数据of({ ...u }, await 权限组织(), { ...p!, 已加入: p!.members.map((m) => m.userId) })]);
        });
        for (const 特征 of ["31415", "27182", "58597", "98765", "58,597", "SECRET"]) expect(看, `${u.name} ${特征}`).not.toContain(特征);
      }
      expect((await 以(u, () => 读开票页(u as never, { pageSize: 100 }))).ok).toBe(false);
    }
  });
});
