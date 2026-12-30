/** 改合同主链（T-1056）：发起、审、撤回、签好件生效 / 待重审、关着拦。数据都是编的 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 能力表 } from "@/lib/capability";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 发起变更, 撤回变更, 审变更, 传签好件, 先撤结算话, 丢单话, 没开话, 已有在走话, 不能审自己话, 不能审话, 被抢话, 没签完话 } from "@/packs/finance/lib/board/contract-change-db";

import { GET as 列 } from "@/app/api/attachments/route";
import { GET as 取, DELETE as 删 } from "@/app/api/attachments/[id]/route";
import { 项目附件入口 } from "@/app/api/attachments/access";
import { 改项目 } from "@/lib/enterprise-import/project-target";
import { 读财务待办 } from "@/packs/finance/lib/board/board-todo";
import { 填结算, 确认结算, 撤销确认结算 } from "@/packs/finance/lib/settle-write";
import { 退多收 } from "@/packs/finance/lib/board/stage-view-db";
import { 读合同变更卡 } from "@/packs/finance/lib/board/contract-change-read";
import { 读组织 } from "@/lib/enterprise/org";
import { 读退款卡 } from "@/packs/finance/lib/board/refund-card";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 销售: 人, 财务: 人, 旁人: 人, 项目id = "";
const 造人 = async (key: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name: u.name, email: u.email, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 开 = async (板块: boolean) => { await 写能力开关("finance-mgmt", true); await 写能力开关("finance-board", 板块); await 写能力开关(能力表.多合同, true); invalidateSettingsCache(); 清能力缓存(); await 载入能力开关(); };
const 件 = { name: "signed.pdf", mime: "application/pdf", 字节: new Uint8Array([1, 2, 3]) };
const 发起 = (u: 人, amount: number) => 以(u, () => 发起变更(u, 项目id, { kind: "改金额", amount, currency: "CNY", reason: "客户加量" }));
const 现额 = async () => (await prisma.entProjectContract.findMany({ where: { projectId: 项目id, status: "生效" } })).map((c) => c.amount);
const 成 = <T extends { ok: boolean }>(r: T) => { expect(r).toMatchObject({ ok: true }); return r as T & { ok: true; id: string; status: string }; };
let 合同id = "";
const 改 = (u: 人, amount: number) => 以(u, () => 发起变更(u, 项目id, { kind: "改金额", contractId: 合同id, amount, currency: "CNY", reason: "客户加量" }));

beforeEach(async () => {
  await resetDb(); invalidateSettingsCache(); 清能力缓存(); vi.stubEnv("CRM_ENTERPRISE", "1");
  销售 = await 造人("s1", "SALES", "sales"); 财务 = await 造人("fin", "SALES", "admin"); 旁人 = await 造人("s2", "SALES", "sales");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(可标已开票键, [财务.id]);
  const 客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13800000001", salesOwnerId: 销售.id } })).id;
  项目id = (await prisma.project.create({ data: { name: "编造订单一", customerId: 客户id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货", contractAmount: 100, contractCurrency: "CNY" } })).id;
  合同id = (await prisma.entProjectContract.create({ data: { projectId: 项目id, kind: "主合同", amount: 100, currency: "CNY" } })).id;
  忘掉企业版范围();
  await 开(true);
});
afterEach(() => { 开票列表财务.delete(财务.id); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("改合同", () => {
  it("关着：发起不了，什么都不写", async () => {
    await 开(false);
    expect(await 改(销售, 120)).toEqual({ ok: false, error: 没开话 });
    expect(await prisma.entContractChange.count()).toBe(0);
  });
  it("负责人发起 → 财务同意 → 传签好件生效；等审时金额照旧；同一份只能一份在走", async () => {
    const r = 成(await 改(销售, 120));
    expect(await 现额()).toEqual([100]);
    expect(await 改(销售, 130)).toEqual({ ok: false, error: 已有在走话 });
    expect(await 以(销售, () => 审变更(销售, r.id, { 同意: true, 看到的: "待审" }))).toEqual({ ok: false, error: 不能审话 });
    成(await 以(财务, () => 审变更(财务, r.id, { 同意: true, 看到的: "待审" })));
    expect(await 现额()).toEqual([100]);
    expect(成(await 以(销售, () => 传签好件(销售, r.id, { amount: 120, currency: "CNY", 文件: 件 }))).status).toBe("已生效");
    expect(await 现额()).toEqual([120]);
    expect(await prisma.attachment.count({ where: { contractChangeId: r.id, userId: 销售.id } })).toBe(1);
  });
  it("有变更在走：合同变更卡那份合同带 在走，撤回后没有；作废、改金额受限，补充协议照常能发起（T-1777）", async () => {
    const 卡上 = async () => (await 以(销售, async () => 读合同变更卡({ me: 销售, org: await 读组织(), p: { id: 项目id } } as never)))?.合同们.find((c) => c.id === 合同id);
    const r = 成(await 改(销售, 120));
    expect((await 卡上())?.在走).toBe(true);
    expect(await 改(销售, 130)).toEqual({ ok: false, error: 已有在走话 });
    expect(await 以(销售, () => 发起变更(销售, 项目id, { kind: "作废", contractId: 合同id, reason: "客户取消" }))).toEqual({ ok: false, error: 已有在走话 });
    成(await 以(销售, () => 发起变更(销售, 项目id, { kind: "补充协议", amount: 20, currency: "CNY", reason: "客户加量" })));
    成(await 以(销售, () => 撤回变更(销售, r.id, "待审")));
    expect((await 卡上())?.在走).toBeUndefined();
  });
  it("签回金额和审过的不同：转待重审，再同意、再传才生效", async () => {
    const r = 成(await 改(销售, 120));
    成(await 以(财务, () => 审变更(财务, r.id, { 同意: true, 看到的: "待审" })));
    expect(成(await 以(销售, () => 传签好件(销售, r.id, { amount: 110, currency: "CNY", 文件: 件 }))).status).toBe("待重审");
    expect(await 现额()).toEqual([100]);
    成(await 以(财务, async () => { const c = await prisma.entContractChange.findUniqueOrThrow({ where: { id: r.id } }); return 审变更(财务, r.id, { 同意: true, 看到的: "待重审", 看到的钱: { 金额: c.newAmount, 币种: c.newCurrency } }); }));
    成(await 以(销售, () => 传签好件(销售, r.id, { amount: 110, currency: "CNY", 文件: 件 })));
    expect(await 现额()).toEqual([110]);
  });
  it("财务发起的自己不能审；旁人发起不了；没签完合同的单不用发起", async () => {
    const r = 成(await 改(财务, 90));
    expect(await 以(财务, () => 审变更(财务, r.id, { 同意: true, 看到的: "待审" }))).toEqual({ ok: false, error: 不能审自己话 });
    expect((await 发起(旁人, 80)).ok).toBe(false);
    await prisma.project.update({ where: { id: 项目id }, data: { phase: "商机", node: "签订合同" } });
    expect(await 发起(销售, 80)).toEqual({ ok: false, error: 没签完话 });
  });
  it("撤回只认发起人和系统管理员：负责人、财务撤不了别人的", async () => {
    const 管 = await 造人("adm", "SALES", "director"); 忘掉企业版范围();
    const 撤 = (u: 人, id: string) => 以(u, () => 撤回变更(u, id, "待审"));
    const 话 = { ok: false, error: "只有发起人或系统管理员能撤回" };
    const 财发 = 成(await 改(财务, 90));
    expect(await 撤(销售, 财发.id)).toEqual(话);
    成(await 撤(财务, 财发.id));
    const 销发 = 成(await 改(销售, 120));
    expect(await 撤(财务, 销发.id)).toEqual(话);
    成(await 撤(管, 销发.id));
    const 管发 = 成(await 改(管, 130));
    成(await 撤(管, 管发.id));
  });
  it("前任发起、财务已同意，项目换了负责人：现任能撤、能重新发起，旁人不行；发起人停用也一样（T-1614）", async () => {
    const 丙 = await 造人("s3", "SALES", "sales"); 忘掉企业版范围();
    const 甲 = 成(await 改(销售, 120));
    成(await 以(财务, () => 审变更(财务, 甲.id, { 同意: true, 看到的: "待审" })));
    const 换给 = async (u: 人) => { const p = await prisma.project.update({ where: { id: 项目id }, data: { ownerId: u.id } }); await prisma.customer.update({ where: { id: p.customerId }, data: { salesOwnerId: u.id } }); 忘掉企业版范围(); };
    const 能撤 = async (u: 人) => (await 以(u, async () => 读合同变更卡({ me: u, org: await 读组织(), p: { id: 项目id } } as never)))?.变更们.find((c) => c.status === "已同意")?.能撤;
    await setSetting("enterprise.rule.org_scope", true); await 换给(旁人);
    expect(await 能撤(旁人)).toBe(true);
    expect((await 以(丙, () => 撤回变更(丙, 甲.id, "已同意"))).ok).toBe(false);
    expect((await 以(财务, () => 撤回变更(财务, 甲.id, "已同意"))).ok).toBe(false);
    成(await 以(旁人, () => 撤回变更(旁人, 甲.id, "已同意")));
    const 乙 = 成(await 改(旁人, 130));
    成(await 以(财务, () => 审变更(财务, 乙.id, { 同意: true, 看到的: "待审" })));
    await prisma.user.update({ where: { id: 旁人.id }, data: { active: false } }); await 换给(丙);
    expect(await 能撤(丙)).toBe(true);
    成(await 以(丙, () => 撤回变更(丙, 乙.id, "已同意")));
  });
  it("财务同意过又撤回：没动手的那位收到「不用签了」；没同意过的撤回不发（T-1548）", async () => {
    const 管 = await 造人("adm", "SALES", "director"); 忘掉企业版范围();
    const 收 = (id: string) => prisma.entNotice.findMany({ where: { dedupeKey: { startsWith: `contract-change:${id}:已撤回:` } } });
    const 甲 = 成(await 改(销售, 120));
    成(await 以(销售, () => 撤回变更(销售, 甲.id, "待审")));
    expect(await 收(甲.id)).toHaveLength(0);
    const 乙 = 成(await 改(销售, 130));
    成(await 以(财务, () => 审变更(财务, 乙.id, { 同意: true, 看到的: "待审" })));
    成(await 以(管, () => 撤回变更(管, 乙.id, "已同意")));
    expect((await 收(乙.id)).map((n) => [n.userId, n.readAt])).toEqual([[销售.id, null]]);
  });
  it("撤回和同意撞上只能成一个", async () => {
    const r = 成(await 改(销售, 120));
    const 两 = [await 以(销售, () => 撤回变更(销售, r.id, "待审")), await 以(财务, () => 审变更(财务, r.id, { 同意: true, 看到的: "待审" }))];
    expect(两.filter((x) => x.ok)).toHaveLength(1);
    expect(两[1]).toEqual({ ok: false, error: 被抢话 });
    expect((await prisma.entContractChange.findUniqueOrThrow({ where: { id: r.id } })).status).toBe("已撤回");
  });
  it("老单只在项目上填了金额：第一次发起先补成主合同", async () => {
    await prisma.entProjectContract.deleteMany({ where: { projectId: 项目id } });
    成(await 发起(销售, 150));
    expect(await 现额()).toEqual([100]);
  });
  it("系统管理员代审财务发起的；补充协议生效多一行；生效时清掉点收齐", async () => {
    const 管 = await 造人("adm", "SALES", "director"); 忘掉企业版范围();
    await prisma.entProjectFinance.create({ data: { projectId: 项目id, actualSettledById: 财务.id, actualSettledAt: new Date(0), actualSettledNote: "收齐" } });
    const r = 成(await 以(财务, () => 发起变更(财务, 项目id, { kind: "补充协议", amount: 30, currency: "CNY", reason: "加配件" })));
    成(await 以(管, () => 审变更(管, r.id, { 同意: true, 看到的: "待审" })));
    expect((await prisma.entProjectFinance.findUniqueOrThrow({ where: { projectId: 项目id } })).actualSettledAt).not.toBeNull();
    成(await 以(销售, () => 传签好件(销售, r.id, { amount: 30, currency: "CNY", 文件: 件 })));
    expect((await 现额()).sort()).toEqual([100, 30].sort());
    expect(await prisma.entProjectFinance.findUniqueOrThrow({ where: { projectId: 项目id } })).toMatchObject({ actualSettledById: null, actualSettledAt: null, actualSettledNote: null });
  });
  it("作废生效：合同行作废，已收的提示退款", async () => {
    await prisma.entProjectPayment.create({ data: { projectId: 项目id, paidAt: new Date(0), currency: "CNY", amount: 40, confirmedAt: new Date(0), confirmedById: 财务.id } });
    const r = 成(await 以(销售, () => 发起变更(销售, 项目id, { kind: "作废", contractId: 合同id, reason: "客户取消" })));
    成(await 以(财务, () => 审变更(财务, r.id, { 同意: true, 看到的: "待审" })));
    const 出 = 成(await 以(销售, () => 传签好件(销售, r.id, { 文件: 件 })));
    expect(出.status).toBe("已生效");
    expect(await 现额()).toEqual([]);
    expect((出 as { 提示?: string[] }).提示?.join()).toContain("退款");
    expect((await prisma.entNotice.findMany({ where: { dedupeKey: { startsWith: "contract-change-after:" } } })).map((n) => n.title)).toEqual(["合同作废了，多收的钱要退：编造订单一"]);
    // 生效后退款卡真能办：收的 40 都能登记退款，销售和财务都给入口
    for (const u of [销售, 财务]) expect(await 以(u, () => 读退款卡(u, 项目id))).toMatchObject({ 能登记: true, 可退: [{ max: 40, currency: "CNY" }] });
  });
  it("改少了：提示退款、作废重开、提成差额；提成不动", async () => {
    await prisma.entProjectPayment.create({ data: { projectId: 项目id, paidAt: new Date(0), currency: "CNY", amount: 80, confirmedAt: new Date(0), confirmedById: 财务.id } });
    await prisma.entProjectInvoice.create({ data: { projectId: 项目id, amount: 90, currency: "CNY" } });
    await prisma.entCommission.create({ data: { projectId: 项目id, fixedAt: new Date(0), fixedTotal: 5 } });
    const r = 成(await 改(销售, 60)) as { id: string; 提示?: string[] };
    成(await 以(财务, () => 审变更(财务, r.id, { 同意: true, 看到的: "待审" })));
    const 出 = 成(await 以(销售, () => 传签好件(销售, r.id, { amount: 60, currency: "CNY", 文件: 件 }))) as { 提示?: string[] };
    for (const 话 of [r.提示, 出.提示]) {
      expect(话).toHaveLength(3);
      expect(话![0]).toContain("20"); expect(话![0]).toContain("退款");
      expect(话![1]).toContain("30"); expect(话![1]).toContain("作废重开");
      expect(话![2]).toContain("40"); expect(话![2]).toContain("提成");
    }
    expect((await prisma.entCommission.findUniqueOrThrow({ where: { projectId: 项目id } })).fixedTotal).toBe(5);
  });
  it("丢单以后审不了、传不了签好件；进回收站的不能审", async () => {
    const r = 成(await 改(销售, 120));
    const 设 = (data: object) => prisma.project.update({ where: { id: 项目id }, data });
    await 设({ result: "丢单" });
    expect(await 以(财务, () => 审变更(财务, r.id, { 同意: true, 看到的: "待审" }))).toEqual({ ok: false, error: 丢单话 });
    await 设({ result: null });
    成(await 以(财务, () => 审变更(财务, r.id, { 同意: true, 看到的: "待审" })));
    await 设({ result: "丢单" });
    expect(await 以(销售, () => 传签好件(销售, r.id, { amount: 120, currency: "CNY", 文件: 件 }))).toEqual({ ok: false, error: 丢单话 });
    await 设({ result: null, deletedAt: new Date(0) });
    expect((await 以(财务, () => 审变更(财务, r.id, { 同意: false, 原因: "不做了", 看到的: "已同意" }))).ok).toBe(false);
  });
  it("结算已确认：发起、传签好件都要先撤结算", async () => {
    const r = 成(await 改(销售, 120));
    成(await 以(财务, () => 审变更(财务, r.id, { 同意: true, 看到的: "待审" })));
    await prisma.project.update({ where: { id: 项目id }, data: { settleStatus: "已确认" } });
    expect(await 以(销售, () => 传签好件(销售, r.id, { amount: 120, currency: "CNY", 文件: 件 }))).toEqual({ ok: false, error: 先撤结算话 });
    await prisma.entContractChange.deleteMany({});
    expect(await 改(销售, 130)).toEqual({ ok: false, error: 先撤结算话 });
  });
});

describe("改合同：通知、版本号、上传上限", () => {
  const 收到 = async () => (await prisma.entNotice.findMany({ where: { kind: "合同变更" } })).map((n) => n.userId).sort();
  const 清通知 = () => prisma.entNotice.deleteMany({});
  const 审 = (id: string, 同意: boolean, 看到的: "待审" | "待重审" = "待审") => 以(财务, () => 审变更(财务, id, { 同意, 原因: "编造原因", 看到的 }));
  const 传 = (id: string, amount: number, 字节 = 件.字节) => 以(销售, () => 传签好件(销售, id, { amount, currency: "CNY", 文件: { ...件, 字节 } }));

  it("发起通知财务；同意、拒绝通知发起人和负责人；待重审连财务一起；正文不带金额", async () => {
    const 链 = async (u: 人) => (await prisma.entNotice.findMany({ where: { kind: "合同变更", userId: u.id } })).map((n) => n.link);
    const r = 成(await 改(销售, 120));
    const 财务页 = `/invoicing?tab=${encodeURIComponent("待办")}&todo=${encodeURIComponent(`合同:${r.id}`)}`; // 点通知直接打开这一条（T-1237）
    expect(await 收到()).toEqual([财务.id]);
    expect(await 链(财务)).toEqual([财务页]);
    await 清通知();
    成(await 审(r.id, true));
    expect(await 收到()).toEqual([销售.id]);
    await 清通知();
    成(await 传(r.id, 110));
    expect(await 收到()).toEqual([销售.id, 财务.id].sort());
    // 同一件事：进得了财务页的去财务页，进不了的链接不变
    expect(await 链(财务)).toEqual([财务页]);
    expect(await 链(销售)).toEqual([`/projects/${项目id}?card=contract-change-card#contract-change-card`]);
    for (const n of await prisma.entNotice.findMany({ where: { kind: "合同变更" } })) expect(`${n.title}${JSON.stringify(n)}`).not.toMatch(/110\.00|120\.00|¥|CNY/);
    await 清通知();
    成(await 审(r.id, false, "待重审"));
    expect(await 收到()).toEqual([销售.id]);
  });
  it("改少了、签回来生效：再告诉财务一次要跟着办什么，不带金额；没有要办的不发；财务自己传的不发给自己（T-1569）", async () => {
    const 后 = () => prisma.entNotice.findMany({ where: { dedupeKey: { startsWith: "contract-change-after:" } } });
    const 甲 = 成(await 改(销售, 120));
    成(await 审(甲.id, true)); 成(await 传(甲.id, 120));
    expect(await 后()).toHaveLength(0);
    await prisma.entProjectPayment.create({ data: { projectId: 项目id, paidAt: new Date(0), currency: "CNY", amount: 80, confirmedAt: new Date(0), confirmedById: 财务.id } });
    const 乙 = 成(await 改(销售, 60));
    成(await 审(乙.id, true));
    expect(await 后()).toHaveLength(0);
    成(await 传(乙.id, 60));
    expect((await 后()).map((n) => [n.userId, n.title, n.link])).toEqual([[财务.id, "合同改好了，多收的钱要退：编造订单一", `/projects/${项目id}?card=contract-change-card#contract-change-card`]]);
    // 点进来的卡上写着多收多少；退完就没了
    const 卡话 = async () => (await 以(财务, async () => 读合同变更卡({ me: 财务, org: await 读组织(), p: await prisma.project.findUniqueOrThrow({ where: { id: 项目id } }) } as never)))!.提示;
    expect(await 卡话()).toEqual([expect.stringMatching(/多收了 .*20.*要走退款/)]);
    // 再签一份只改交期的 0 元补充协议：前一份没退的那句还在
    const 零 = await prisma.entContractChange.create({ data: { projectId: 项目id, kind: "补充协议", status: "已生效", newAmount: 0, newCurrency: "CNY", reason: "编造原因", byUserId: 销售.id, effectiveAt: new Date(4_000_000_000_000) } });
    expect(await 卡话()).toEqual([expect.stringMatching(/多收了 .*20.*要走退款/)]);
    await prisma.entContractChange.delete({ where: { id: 零.id } });
    const 款 = await prisma.entProjectPayment.findFirstOrThrow({ where: { projectId: 项目id } });
    // 部分退款：登记没确认不减，确认了写还剩多少（T-1712）
    const 半 = await prisma.entRefund.create({ data: { projectId: 项目id, kind: "多收退回", paymentId: 款.id, amount: 5, currency: "CNY", reason: "编造原因", status: "待确认", byUserId: 财务.id } });
    expect(await 卡话()).toEqual([expect.stringMatching(/多收了 ¥ 20，要走退款/)]);
    await prisma.entRefund.update({ where: { id: 半.id }, data: { status: "已确认" } });
    expect(await 卡话()).toEqual([expect.stringMatching(/多收了 ¥ 15，要走退款/)]);
    await prisma.entRefund.delete({ where: { id: 半.id } });
    const 退 = await prisma.entRefund.create({ data: { projectId: 项目id, kind: "多收退回", paymentId: 款.id, amount: 20, currency: "CNY", reason: "编造原因", status: "已确认", byUserId: 财务.id } });
    expect(await 卡话()).toEqual([]);
    await prisma.entRefund.delete({ where: { id: 退.id } });
    await 清通知();
    const 丙 = 成(await 改(销售, 50));
    成(await 审(丙.id, true));
    成(await 以(财务, () => 传签好件(财务, 丙.id, { amount: 50, currency: "CNY", 文件: 件 })));
    expect(await 后()).toHaveLength(0);
  });

  it("关着：不发通知", async () => {
    await 开(false);
    await 改(销售, 120);
    expect(await prisma.entNotice.count()).toBe(0);
  });
  it("版本号按这份合同累计，不按整个项目", async () => {
    const 二 = (await prisma.entProjectContract.create({ data: { projectId: 项目id, kind: "补充协议", amount: 10, currency: "CNY" } })).id;
    const 走 = async (contractId: string, amount: number) => {
      const r = 成(await 以(销售, () => 发起变更(销售, 项目id, { kind: "改金额", contractId, amount, currency: "CNY", reason: "客户加量" })));
      成(await 审(r.id, true));
      成(await 传(r.id, amount));
      return (await prisma.attachment.findFirstOrThrow({ where: { contractChangeId: r.id } })).contractVersion;
    };
    expect([await 走(合同id, 120), await 走(二, 20), await 走(合同id, 130)]).toEqual([1, 1, 2]);
  });
  it("签好件超过附件大小上限、个数上限都不收，变更停在已同意", async () => {
    const r = 成(await 改(销售, 120));
    成(await 审(r.id, true));
    expect((await 传(r.id, 120, new Uint8Array(20 * 1024 * 1024 + 1))).ok).toBe(false);
    await prisma.attachment.createMany({ data: Array.from({ length: 100 }, (_, i) => ({ projectId: 项目id, name: `f${i}`, mime: "application/pdf", size: 1, sha256: "x" })) });
    expect((await 传(r.id, 120)).ok).toBe(false);
    expect((await prisma.entContractChange.findUniqueOrThrow({ where: { id: r.id } })).status).toBe("已同意");
  });
});

describe("改合同：签好件按能看合同给，撤回导入不改签完的金额", () => {
  const 请 = (id: string, q = "") => [new Request(`http://x/api/attachments/${id}${q}`), { params: Promise.resolve({ id }) }] as const;
  const 传好 = async () => {
    const r = 成(await 改(销售, 120));
    成(await 以(财务, () => 审变更(财务, r.id, { 同意: true, 看到的: "待审" })));
    成(await 以(销售, () => 传签好件(销售, r.id, { amount: 120, currency: "CNY", 文件: 件 })));
    return (await prisma.attachment.findFirstOrThrow({ where: { contractChangeId: r.id } })).id;
  };
  const 列出 = async () => {
    const res = await 列(new Request(`http://x/api/attachments?projectId=${项目id}`));
    const j = (await res.json()) as { 附件?: { id: string }[]; error?: string };
    expect(j.error).toBeUndefined();
    return j.附件!.map((a) => a.id).sort();
  };

  it("看得到项目、看不了合同的人：列表没有、按编号打开和下载和删除都 404、个数不算；能看的照给；开关拨回去也不放出来", async () => {
    const 市管 = await 造人("mk", "SALES", "marketing_mgr");
    await prisma.projectMember.create({ data: { projectId: 项目id, userId: 市管.id, inviteStatus: "JOINED" } });
    忘掉企业版范围();
    const 签 = await 传好();
    const 普通 = (await prisma.attachment.create({ data: { projectId: 项目id, name: "plan.pdf", mime: "application/pdf", size: 1, sha256: "x", userId: 销售.id } })).id;
    for (const 板块 of [true, false]) {
      await 开(板块);
      await 以(市管, async () => {
        expect(await 列出()).toEqual([普通]);
        expect((await 取(...请(签))).status).toBe(404);
        expect((await 取(...请(签, "?download=1"))).status).toBe(404);
        expect((await 删(...请(签))).status).toBe(404);
        expect(await 项目附件入口(项目id)).toMatchObject({ 其它: 1 });
      });
      await 以(销售, async () => {
        expect(await 列出()).toEqual([签, 普通].sort());
        expect((await 取(...请(签, "?download=1"))).status).toBe(200);
        expect(await 项目附件入口(项目id)).toMatchObject({ 其它: 2 });
      });
    }
  });
  it("撤回导入：签完单的合同金额不改回去", async () => {
    await prisma.entProjectContract.deleteMany({});
    await prisma.$transaction((tx) => 改项目(tx, 项目id, { contractAmount: 80 }, { contractAmount: 100, stage: "生产备货" }, new Date(1_900_000_000_000).toISOString(), undefined, true));
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 项目id } })).contractAmount).toBe(100);
  });
});

describe("减款只收合同里已有的币种", () => {
  const 混话 = "减少的金额要用合同里的币种填。按别的币种谈的，先折成合同币种再填";
  const 减 = (currency: string) => 以(销售, () => 发起变更(销售, 项目id, { kind: "补充协议", amount: -20, currency, reason: "客户减量" }));
  it("发起减 20 美元：拒，没有变更记录", async () => {
    expect(await 减("USD")).toEqual({ ok: false, error: 混话 });
    expect(await prisma.entContractChange.count()).toBe(0);
    expect(await 现额()).toEqual([100]);
  });
  it("审过的减款，签好件填成别的币种：拒，仍是已同意、附件没多", async () => {
    const r = 成(await 减("CNY"));
    成(await 以(财务, () => 审变更(财务, r.id, { 同意: true, 看到的: "待审" })));
    expect(await 以(销售, () => 传签好件(销售, r.id, { amount: -20, currency: "USD", 文件: 件 }))).toEqual({ ok: false, error: 混话 });
    expect(await prisma.entContractChange.findUniqueOrThrow({ where: { id: r.id } })).toMatchObject({ status: "已同意", signedAmount: null, newCurrency: "CNY" });
    expect(await prisma.attachment.count()).toBe(0);
  });
});

describe("改合同：待重审的待办行看得到原申请数", () => {
  const 同意 = (id: string, 看到的: "待审" | "待重审", 金额?: number) => 以(财务, () => 审变更(财务, id, { 同意: true, 看到的, 看到的钱: 金额 === undefined ? undefined : { 金额, 币种: "CNY" } }));
  const 传 = (id: string, amount: number) => 以(销售, () => 传签好件(销售, id, { amount, currency: "CNY", 文件: 件 }));
  const 行 = async (id: string) => (await 以(财务, () => 读财务待办(财务 as never)))!.合同.find((c) => c.id === id)!;
  const 存的 = (id: string) => prisma.entContractChange.findUniqueOrThrow({ where: { id }, select: { askedAmount: true, askedCurrency: true } });

  it("申请 120、签回 110 带出 120；财务再同意后签回 105 仍是 120", async () => {
    const r = 成(await 改(销售, 120));
    expect(await 行(r.id)).not.toHaveProperty("申请金额");
    成(await 同意(r.id, "待审"));
    expect(await 行(r.id)).toBeUndefined();
    expect(成(await 传(r.id, 110)).status).toBe("待重审");
    expect(await 行(r.id)).toMatchObject({ 金额: 110, 币种: "CNY", 申请金额: 120, 申请币种: "CNY" });
    成(await 同意(r.id, "待重审", 110));
    expect(成(await 传(r.id, 105)).status).toBe("待重审");
    expect(await 行(r.id)).toMatchObject({ 金额: 105, 申请金额: 120, 申请币种: "CNY" });
  });

  it("签回相同：不写原申请数", async () => {
    const r = 成(await 改(销售, 120));
    成(await 同意(r.id, "待审"));
    expect(成(await 传(r.id, 120)).status).toBe("已生效");
    expect(await 存的(r.id)).toEqual({ askedAmount: null, askedCurrency: null });
  });

  it("旧单两列为空：待办行不带申请金额", async () => {
    const r = 成(await 改(销售, 120));
    成(await 同意(r.id, "待审"));
    成(await 传(r.id, 110));
    await prisma.entContractChange.update({ where: { id: r.id }, data: { askedAmount: null, askedCurrency: null } });
    const x = await 行(r.id);
    expect(x.金额).toBe(110);
    expect(x).not.toHaveProperty("申请金额");
  });

  it("上线前已签回不同的旧单（两列空），再同意后又签回不同：不把上次签回的数当申请数", async () => {
    const r = 成(await 改(销售, 120));
    成(await 同意(r.id, "待审"));
    成(await 传(r.id, 110));
    await prisma.entContractChange.update({ where: { id: r.id }, data: { askedAmount: null, askedCurrency: null } });
    成(await 同意(r.id, "待重审", 110));
    成(await 传(r.id, 105));
    expect(await 行(r.id)).not.toHaveProperty("申请金额");
  });
});

describe("提成早于结算确认就固定的老单（T-1388）", () => {
  const 基 = 1_950_000_000_000; // 只当基准的毫秒时刻
  const 时 = (分: number) => new Date(基 + 分 * 60_000);
  const 读提成 = () => prisma.entCommission.findUniqueOrThrow({ where: { projectId: 项目id } });
  const 早固定 = () => prisma.entCommission.create({ data: { projectId: 项目id, basePrice: 50, basePriceCurrency: "CNY", fixedAt: 时(-600), fixedDeal: 100, fixedBase: 50, fixedTotal: 5 } });
  const 确认 = async (分: number) => {
    expect(await 以(财务, () => 填结算(财务, 项目id, { 结算金额: 90, 币种: "CNY" }, 时(分)))).toMatchObject({ ok: true });
    expect(await 以(财务, () => 确认结算(财务, 项目id, { 结算金额: 90, 币种: "CNY", 底价: 50 }, 时(分 + 1)))).toMatchObject({ ok: true });
  };
  const 撤 = async (u: 人, 分: number) => {
    const at = (await prisma.project.findUniqueOrThrow({ where: { id: 项目id } })).settleConfirmedAt!.getTime();
    return 以(u, () => 撤销确认结算(u, 项目id, "合同要改", at, 时(分)));
  };
  const 造管 = async () => { const 管 = await 造人("adm", "SALES", "director"); 忘掉企业版范围(); return 管; };

  it("管理员能撤结算确认，提成数和固定时刻不变；财务、负责人撤不了", async () => {
    const 管 = await 造管(); await 早固定(); await 确认(1);
    const 前 = await 读提成();
    for (const u of [财务, 销售]) expect((await 撤(u, 3)).ok).toBe(false);
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 项目id } })).settleStatus).toBe("已确认");
    expect(await 撤(管, 4)).toMatchObject({ ok: true, 退回提成: 0 });
    expect(await 读提成()).toEqual(前);
  });
  it("撤销后改合同、登记退款按新合同算多收、再确认结算：都走得通，提成不变", async () => {
    const 管 = await 造管(); await 早固定();
    await prisma.entProjectPayment.create({ data: { projectId: 项目id, paidAt: new Date(0), currency: "CNY", amount: 80, confirmedAt: new Date(0), confirmedById: 财务.id } });
    await 确认(1);
    const 前 = await 读提成();
    expect(await 改(销售, 60)).toMatchObject({ ok: false, error: 先撤结算话 });
    expect(await 撤(管, 3)).toMatchObject({ ok: true });
    const r = 成(await 改(销售, 60));
    成(await 以(财务, () => 审变更(财务, r.id, { 同意: true, 看到的: "待审" })));
    成(await 以(销售, () => 传签好件(销售, r.id, { amount: 60, currency: "CNY", 文件: 件 })));
    expect(await 以(财务, () => 退多收(财务, 项目id, "CNY", 时(5)))).toEqual({ ok: true });
    expect(await prisma.entRefund.findMany({ where: { projectId: 项目id }, select: { amount: true } })).toEqual([{ amount: 20 }]);
    await 确认(6);
    expect(await 读提成()).toEqual(前);
  });
  it("负责人销售看得到合同变更卡", async () => {
    成(await 改(销售, 120));
    const 出 = await 以(销售, async () => 读合同变更卡({ me: 销售, org: await 读组织(), p: { id: 项目id } } as never));
    expect(出?.变更们).toHaveLength(1);
    expect(出?.可发起).toBe(true);
  });
});
