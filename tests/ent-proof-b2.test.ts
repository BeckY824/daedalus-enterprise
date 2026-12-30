/**
 * 金额第二刀 B2（1214A）：发票卡、回款凭证、财务确认的界面 —— 服务端取数 / 规则部分（界面交互在 ent-proof-b2.ui.test.ts）。
 *   一、纯函数：排序（作废最后）、合计分币种、凭证文件类型（只收图片和 PDF）、按钮规则
 *   二、凭证卡数据of：关着不查；角色；三处口径 A / B（①录不录金额 ②谁能传 ③确认后财务能不能改）；手填对不上；作废；登记人
 *   三、上传：服务端只收图片和 PDF（txt、exe 拒），pdf / png 收
 *   四、必填：多合同开着、有有效合同行、项目那一格为空 → 「合同金额」算齐（赢单校验、待补提示、资料完整度都走 读必填数据）
 *   五、合并候选「能选」：有发票记录（含只有作废的）不能选，和真合并拦截一致
 * 测试数据都是编的；时间用注入的固定毫秒数，不依赖今天的日期。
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
import { 可标已开票键, 权限组织 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 口径, 建发票, 作废发票, 传凭证附件 } from "@/packs/finance/lib/proof-db";
import { 凭证卡数据of } from "@/packs/finance/lib/proof-card-db";
import { 手填话 } from "@/lib/project/proof-rules";
import { 发票排序, 发票合计分行, 凭证不收说明, 发票行按钮, 回款凭证按钮, 核对话of } from "@/lib/project/proof-card";
import { 读必填数据 } from "@/lib/project/db";
import { 齐了 } from "@/lib/project/required";
import { 能并进的候选们 } from "@/lib/enterprise/project-merge";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 销售: 人, 别的销售: 人, 财务: 人, 市管: 人;
let 项目id = "", 客户id = "";
const T0 = 1_900_000_000_000;
const 某日 = 北京日(new Date(T0));
const 口径原 = { ...口径 };
/** 固定时刻 + n 天的日历日（不写日历日期字面量） */
const 日 = (n: number) => 北京日(new Date(T0 + n * 86_400_000));
const 造人 = async (key: string, name: string, role: string, bizRole: string | null): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  if (bizRole) await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 开 = async (v: { 凭证?: boolean; 多合同?: boolean } = {}) => {
  await 写能力开关("finance-mgmt", true); await 写能力开关("invoice-by-amount", true);
  await 写能力开关("finance-proof", v.凭证 ?? true); await 写能力开关("multi-contract", v.多合同 ?? false);
  invalidateSettingsCache();
};
const 项目行 = async () => (await prisma.project.findUnique({ where: { id: 项目id }, include: { members: { where: { inviteStatus: "JOINED" }, select: { userId: true } } } }))!;
const 卡 = async (u: 人) => { const p = await 项目行(); return 以(u, async () => 凭证卡数据of(u, await 权限组织(), { ...p, 已加入: p.members.map((m) => m.userId) })); };
/** 带上「页面上这个人能改项目」的那一旗（load.ts 的 能改）：负责人 true，财务 / 别的销售 false */
const 卡改 = async (u: 人, 能改: boolean) => { const p = await 项目行(); return 以(u, async () => 凭证卡数据of(u, await 权限组织(), { ...p, 已加入: p.members.map((m) => m.userId) }, 能改)); };
const 发票 = (amount: number | null, currency = "CNY", extra: Record<string, unknown> = {}) => prisma.entProjectInvoice.create({ data: { projectId: 项目id, amount, currency, invoiceDate: new Date(T0), createdById: 财务.id, ...extra } });
const 回款 = (extra: Record<string, unknown> = {}) => prisma.entProjectPayment.create({ data: { projectId: 项目id, paidAt: new Date(T0), currency: "CNY", amount: 500, userId: 销售.id, ...extra } });

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  清能力缓存();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  Object.assign(口径, 口径原);
  管 = await 造人("dir", "测试管", "ADMIN", "director");
  销售 = await 造人("s1", "测试销售甲", "SALES", "sales");
  别的销售 = await 造人("s2", "测试销售乙", "SALES", "sales");
  财务 = await 造人("fin", "测试财务甲", "SALES", "admin");
  市管 = await 造人("mk", "测试市管", "SALES", "marketing_mgr");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [财务.id]);
  const c = await prisma.customer.create({ data: { name: "编造客户一", phone: "13900000001", salesOwnerId: 销售.id } });
  客户id = c.id;
  const p = await prisma.project.create({ data: { name: "编造订单一", customerId: c.id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货", amount: 100000, currency: "CNY", contractAmount: 120000, contractCurrency: "CNY" } });
  项目id = p.id;
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => { 开票列表财务.delete(财务.id); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); Object.assign(口径, 口径原); });
afterAll(async () => { await prisma.$disconnect(); });

describe("一、纯函数", () => {
  it("排序：有效的在前，作废的灰显排最后", () => {
    const 们 = [
      { id: "a", invoiceDate: 日(2), 已作废: true, 作废时刻: "2" }, { id: "b", invoiceDate: 日(5), 已作废: false, 作废时刻: null },
      { id: "c", invoiceDate: 日(3), 已作废: false, 作废时刻: null }, { id: "d", invoiceDate: null, 已作废: false, 作废时刻: null },
    ];
    expect(发票排序(们).map((x) => x.id)).toEqual(["c", "b", "d", "a"]);
  });
  it("合计按币种分行，作废、没金额的不进，最多两位小数", () => {
    const 行 = (amount: number | null, currency: string, 已作废 = false) => ({ amount, currency, 已作废 });
    expect(发票合计分行([行(0.1, "CNY"), 行(0.2, "CNY"), 行(50, "USD"), 行(999, "CNY", true), 行(null, "EUR")])).toEqual([{ 币种: "USD", 数: 50 }, { 币种: "CNY", 数: 0.3 }]);
  });
  it("核对话：对不上才有，写「手填 X，请财务核对」", () => {
    expect(核对话of(500, true)).toBe(手填话(500));
    expect(核对话of(500, true)).toBe("手填 500，请财务核对");
    expect(核对话of(500, false)).toBeNull();
    expect(核对话of(null, true)).toBeNull();
  });
  it("凭证文件：只收图片和 PDF（浏览器给空类型时按扩展名认）", () => {
    for (const [n, m] of [["a.pdf", "application/pdf"], ["a.PNG", "image/png"], ["a.jpg", "image/jpeg"], ["a.webp", "image/webp"], ["a.pdf", ""], ["a.jpeg", "application/octet-stream"]]) expect(凭证不收说明(n, m), `${n} ${m}`).toBeNull();
    for (const [n, m] of [["a.txt", "text/plain"], ["a.exe", "application/octet-stream"], ["a.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"], ["a.svg", "image/svg+xml"], ["a", ""]]) expect(凭证不收说明(n, m), `${n} ${m}`).toContain("只收图片");
  });
  it("按钮：作废的发票没有按钮；已确认的回款不能传 / 删凭证、不能删回款、不能改汇率；撤销只给能撤销的", () => {
    expect(发票行按钮(true, true)).toEqual({ 改: false, 作废: false, 传附件: false, 删附件: false });
    expect(发票行按钮(false, false)).toEqual({ 改: false, 作废: false, 传附件: false, 删附件: false });
    expect(发票行按钮(true, false)).toEqual({ 改: true, 作废: true, 传附件: true, 删附件: true });
    const 权 = { 能确认: true, 能撤销: false, 能传: true };
    expect(回款凭证按钮({ 已确认: false, 确认人: null, 确认时刻: null, 凭证数: 0 }, 权)).toMatchObject({ 传凭证: true, 确认: true, 撤销确认: false, 删回款: true, 改汇率: true, 看凭证: false });
    expect(回款凭证按钮({ 已确认: true, 确认人: "x", 确认时刻: "t", 凭证数: 2 }, { ...权, 能撤销: true })).toEqual({ 传凭证: false, 删凭证: false, 看凭证: true, 确认: false, 退回: false, 撤销确认: true, 删回款: false, 改汇率: false });
    expect(回款凭证按钮({ 已确认: true, 确认人: "x", 确认时刻: "t", 凭证数: 2 }, 权).撤销确认).toBe(false);
  });
});

describe("二、凭证卡取数", () => {
  it("开关关着：不给、不查发票表 / 回款表 / 附件表", async () => {
    await 开({ 凭证: false });
    const spies = [vi.spyOn(prisma.entProjectInvoice, "findMany"), vi.spyOn(prisma.entProjectPayment, "findMany"), vi.spyOn(prisma.attachment, "groupBy")];
    expect(await 卡(财务)).toBeNull();
    for (const s of spies) { expect(s).not.toHaveBeenCalled(); s.mockRestore(); }
  });
  it("角色：财务 / 系统管理员能写，负责人能传凭证不能写发票，别的销售只能看，市场管理看不到", async () => {
    await 开();
    await 回款();
    expect(await 卡(财务)).toMatchObject({ 发票卡: { 能写: true, 锁话: null }, 回款: { 能确认: true, 能撤销: false, 能传: true } });
    expect(await 卡(管)).toMatchObject({ 发票卡: { 能写: true }, 回款: { 能确认: true, 能撤销: true, 能传: true } });
    expect(await 卡(销售)).toMatchObject({ 发票卡: { 能写: false }, 回款: { 能确认: false, 能撤销: false, 能传: true } });
    expect(await 卡(别的销售)).toMatchObject({ 发票卡: { 能写: false }, 回款: { 能确认: false, 能撤销: false, 能传: false } });
    expect(await 卡(市管)).toBeNull();
  });
  it("能管回款：财务名单（凭证开着）和能改项目的人为真；别的销售、只能看的人为假；开关关着财务拿不到卡", async () => {
    await 开();
    await 回款();
    expect((await 卡改(财务, false))!.回款.能管回款).toBe(true);
    expect((await 卡改(管, false))!.回款.能管回款).toBe(true);
    expect((await 卡改(销售, true))!.回款.能管回款).toBe(true);
    expect((await 卡改(销售, false))!.回款.能管回款).toBe(false);
    expect((await 卡改(别的销售, false))!.回款.能管回款).toBe(false);
    await 开({ 凭证: false });
    expect(await 卡改(财务, false)).toBeNull();
  });
  it("口径 ② B（仅财务能传）：负责人不再有传凭证的旗，财务照旧", async () => {
    await 开();
    口径.凭证谁能传 = "仅财务";
    expect((await 卡(销售))!.回款.能传).toBe(false);
    expect((await 卡(财务))!.回款.能传).toBe(true);
    expect((await 卡(管))!.回款.能传).toBe(true);
  });
  it("口径 ③ A / B：结算已确认后，A 财务还能写；B 财务不能写并带一句话，系统管理员照旧能写", async () => {
    await 开();
    await prisma.project.update({ where: { id: 项目id }, data: { settleAmount: 900, settleCurrency: "CNY", settleStatus: "已确认" } });
    expect(await 卡(财务)).toMatchObject({ 发票卡: { 能写: true, 锁话: null } });
    口径.确认后财务能改已开票 = false;
    expect(await 卡(财务)).toMatchObject({ 发票卡: { 能写: false, 锁话: expect.stringContaining("结算已确认") } });
    expect((await 卡(管))!.发票卡.能写).toBe(true);
    // 没有写权限的人（别的销售）不带这句话，不多说
    expect((await 卡(别的销售))!.发票卡.锁话).toBeNull();
  });
  it("口径 ① A / B：A 录金额、合计分币种；B 不录金额，没有合计、已开票金额仍是手填（不只读）", async () => {
    await 开();
    await 发票(400); await 发票(300); await 发票(50, "USD");
    expect(await 卡(财务)).toMatchObject({ 发票卡: { 录金额: true, 合计: [{ 币种: "CNY", 数: 700 }, { 币种: "USD", 数: 50 }], 有有效发票: true } });
    口径.发票录金额 = false;
    expect(await 卡(财务)).toMatchObject({ 发票卡: { 录金额: false, 合计: [], 有有效发票: false } });
  });
  it("手填数对不上：写「手填 X，请财务核对」；对得上不写；作废的不计入、列表带作废原因和作废人；登记人是名字", async () => {
    await 开();
    await prisma.project.update({ where: { id: 项目id }, data: { invoicedAmount: 500 } });
    await 发票(400);
    const a = await 卡(财务);
    expect(a!.发票卡.核对话).toBe("手填 500，请财务核对");
    expect(a!.发票卡.发票们[0]).toMatchObject({ 登记人: "测试财务甲", 已作废: false, 附件数: 0 });
    await prisma.project.update({ where: { id: 项目id }, data: { invoicedAmount: 400 } });
    expect((await 卡(财务))!.发票卡.核对话).toBeNull();
    const x = await 发票(100);
    expect((await 以(财务, () => 作废发票({ ...财务 }, x.id, "开错了", new Date(T0)))).ok).toBe(true);
    const b = (await 卡(财务))!.发票卡;
    expect(b.合计).toEqual([{ 币种: "CNY", 数: 400 }]);
    expect(b.发票们.find((i) => i.id === x.id)).toMatchObject({ 已作废: true, 作废原因: "开错了", 作废人: "测试财务甲" });
  });
  it("只有作废的发票：已开票金额由发票合计管（0，不退回手填；只读、去发票卡），分币种合计为空（1215A-27 ②）", async () => {
    await 开();
    await 发票(400, "CNY", { voidedAt: new Date(T0), voidedById: 财务.id, voidReason: "x" });
    expect(await 卡(财务)).toMatchObject({ 发票卡: { 有有效发票: true, 合计: [] } });
  });
  it("凭证数：回款和发票上各自的附件个数", async () => {
    await 开();
    const r = await 回款(); const i = await 发票(400);
    const 传 = (挂: { paymentId: string } | { invoiceId: string }) => 以(财务, () => 传凭证附件({ ...财务 }, 挂, { name: "凭证.pdf", mime: "application/pdf", 字节: new Uint8Array([1, 2, 3]) }));
    expect((await 传({ paymentId: r.id })).ok).toBe(true);
    expect((await 传({ invoiceId: i.id })).ok).toBe(true);
    const c = (await 卡(财务))!;
    expect(c.回款.各笔[r.id].凭证数).toBe(1);
    expect(c.发票卡.发票们.find((x) => x.id === i.id)!.附件数).toBe(1);
  });
});

describe("三、上传只收图片和 PDF（服务端判）", () => {
  it("txt / exe 拒，pdf / png 收；被拒的没落库", async () => {
    await 开();
    const r = await 回款();
    const 传 = (name: string, mime: string) => 以(财务, () => 传凭证附件({ ...财务 }, { paymentId: r.id }, { name, mime, 字节: new Uint8Array([1, 2, 3]) }));
    for (const [n, m] of [["a.txt", "text/plain"], ["a.exe", "application/octet-stream"]]) expect(await 传(n, m), n).toMatchObject({ ok: false, error: expect.stringContaining("只收图片") });
    expect(await prisma.attachment.count({ where: { paymentId: r.id } })).toBe(0);
    expect((await 传("a.pdf", "application/pdf")).ok).toBe(true);
    expect((await 传("a.png", "image/png")).ok).toBe(true);
    expect(await prisma.attachment.count({ where: { paymentId: r.id } })).toBe(2);
  });
  it("建发票不受影响：A 口径录一张照常成功", async () => {
    await 开();
    expect((await 以(财务, () => 建发票({ ...财务 }, 项目id, { amount: 100, currency: "CNY", invoiceDate: 某日, invoiceNo: "S1" }))).ok).toBe(true);
  });
});

describe("四、必填：多合同开着、有有效合同行、项目那一格为空，不再报「缺合同金额」", () => {
  const 齐 = async () => {
    const p = await prisma.project.findUniqueOrThrow({ where: { id: 项目id } });
    return 齐了("合同金额", await prisma.$transaction((tx) => 读必填数据(tx, p as never)));
  };
  const 合同行 = (amount: number, status = "生效") => prisma.entProjectContract.create({ data: { projectId: 项目id, kind: "主合同", amount, currency: "CNY", status, createdById: 管.id } });
  it("开着 + 有有效合同行 + 项目格为空 → 算齐", async () => {
    await 开({ 多合同: true });
    await prisma.project.update({ where: { id: 项目id }, data: { contractAmount: null, contractCurrency: null } });
    await 合同行(1000);
    expect(await 齐()).toBe(true);
  });
  it("开着、有合同行但全部作废 / 合计不大于 0、或没有合同行：仍报缺", async () => {
    await 开({ 多合同: true });
    await prisma.project.update({ where: { id: 项目id }, data: { contractAmount: null, contractCurrency: null } });
    expect(await 齐()).toBe(false);
    await 合同行(1000, "作废");
    expect(await 齐()).toBe(false);
  });
  it("关着：项目格为空仍报缺（一字不差）；项目格有数照旧算齐", async () => {
    await 开({ 多合同: false });
    await prisma.project.update({ where: { id: 项目id }, data: { contractAmount: null, contractCurrency: null } });
    await 合同行(1000);
    expect(await 齐()).toBe(false);
    await prisma.project.update({ where: { id: 项目id }, data: { contractAmount: 5 } });
    expect(await 齐()).toBe(true);
  });
});

describe("五、合并候选「能选」和真合并拦截对齐：有发票记录的不能选", () => {
  it("只有作废发票的项目、有有效发票的项目都不在能选里（灰着写原因）；没发票的能选", async () => {
    await 开();
    const 造 = async (name: string) => (await prisma.project.create({ data: { name, customerId: 客户id, ownerId: 销售.id, creatorId: 销售.id, phase: "线索", node: "潜客培育" } })).id;
    const 留 = await 造("留下的"), 干净 = await 造("干净的"), 只作废 = await 造("只有作废发票"), 有效 = await 造("有有效发票");
    const 票 = (projectId: string, 作废: boolean) => prisma.entProjectInvoice.create({ data: { projectId, amount: 10, currency: "CNY", invoiceDate: new Date(T0), ...(作废 ? { voidedAt: new Date(T0), voidedById: 财务.id, voidReason: "x" } : {}) } });
    await 票(只作废, true); await 票(有效, false);
    const r = await 能并进的候选们(prisma, { id: 留, customerId: 客户id, ownerId: 销售.id });
    const 能选 = r.列.filter((x) => !x.不能).map((x) => x.id);
    expect(能选).toEqual([干净]);
    expect(r.列.find((x) => x.id === 只作废)).toMatchObject({ 不能: expect.stringContaining("有发票记录，不能合并") });
    expect(r.列.find((x) => x.id === 有效)?.不能).toBeTruthy();
    // 灰的共 3 个：这两个有发票记录的 + beforeEach 里那个订单阶段的项目（阶段不对）
    expect(r.灰共).toBe(3);
  });
});
