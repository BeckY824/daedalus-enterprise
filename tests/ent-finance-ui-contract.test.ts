/**
 * T-1056 界面-10 合同补充卡：无定金、订单确认（财务能退回）、首份合同请重传、改合同页的建议成交价。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";

const mocks = vi.hoisted(() => ({ user: null as null | { id: string; name: string; email: string; role: string } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`redirect:${u}`); }, useRouter: () => ({ push() {}, refresh() {} }), useSearchParams: () => new URLSearchParams(), usePathname: () => "/projects" }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键, 权限组织 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 能力表 } from "@/lib/capability";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 读必填数据 } from "@/lib/project/db";
import { 还差 } from "@/lib/project/required";
import { 记启用时间 } from "@/packs/finance/lib/board/settings";
import { 默认组织规则, type 组织规则 } from "@/lib/project-core/org-rules";
import { 读合同补充卡, type 合同补充卡数据 } from "@/packs/finance/lib/board/contract-extra-db";
import { 读合同变更卡 } from "@/packs/finance/lib/board/contract-change-read";
import { 发起变更 } from "@/packs/finance/lib/board/contract-change-db";
import { 编辑项目 } from "@/app/(app)/projects/actions";
import { 建合同 } from "@/lib/project/contracts-db";
import { 设无定金Action, 确认订单Action, 退回订单确认Action, 请重传合同Action } from "@/packs/finance/ui/projects/id/finance/contract-extra-actions";
import { 标平台单Action, 填订单金额Action } from "@/packs/finance/ui/projects/id/finance/platform-actions";
import { 读开票卡 } from "@/packs/finance/lib/board/invoice-ask-db";
import ContractExtraCard from "@/packs/finance/ui/projects/id/finance/ContractExtraCard";
import type { SessionUser } from "@/lib/auth";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 销售: 人, 别的销售: 人, 销管: 人, 财务: 人, 客户: string;
const T0 = 1_900_000_000_000;
const 造人 = async (key: string, name: string, role: string, bizRole: string, 补: Record<string, unknown> = {}): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...补 } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = async <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; try { return await 以谁的身份(u.id, fn); } finally { mocks.user = { ...管 }; } };
const 刷 = () => { invalidateSettingsCache(); 清能力缓存(); };
const 开 = async (板块: boolean) => { await 写能力开关("finance-mgmt", true); await 写能力开关("finance-board", 板块); await 写能力开关(能力表.多合同, true); 刷(); await 载入能力开关(); };
const 建 = (补: Record<string, unknown> = {}) => prisma.project.create({ data: { name: "编造项目甲", customerId: 客户, ownerId: 销售.id, creatorId: 销售.id, amount: 3000, currency: "CNY", phase: "商机", node: "签订合同", ...补 } as never });
const 传件 = (projectId: string) => prisma.attachment.create({ data: { projectId, tag: "其它", name: "订单确认.pdf", mime: "application/pdf", size: 1, sha256: "x", userId: 销售.id } });
const 卡 = async (u: 人, id: string) => (await 以(u, () => 读合同补充卡(u as unknown as SessionUser, id)))!;
const 读合同补充卡Of = (u: 人, id: string) => 以(u, () => 读合同补充卡(u as unknown as SessionUser, id));
const 推进规则: 组织规则 = { ...默认组织规则, 节点推进: { 开: true, 必填: { 首款到账: ["回款"], 签订合同: ["合同附件", "合同金额", "定金金额"], 签约审批: ["合同已生效"] }, 生效于: null, 范围: "全部" } };
const 缺 = async (id: string, node: string): Promise<string[]> => {
  const p = (await prisma.project.findUnique({ where: { id } }))!;
  const d = await 读必填数据(prisma as never, p, 推进规则);
  return 还差(推进规则, { ...d, 项目: { ...d.项目, node } });
};
const 确认 = async (id: string, amount = 3000, u = 销售) => { const c = await 卡(u, id); return 以(u, () => 确认订单Action(id, { amount, currency: "CNY", 看到的: c.版 })); };

beforeEach(async () => {
  await resetDb(); 刷();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "测试管", "ADMIN", "director");
  销售 = await 造人("s1", "测试销售甲", "SALES", "sales");
  别的销售 = await 造人("s2", "测试销售乙", "SALES", "sales");
  销管 = await 造人("sm", "测试销管", "MANAGER", "sales_mgr");
  财务 = await 造人("fin", "测试财务甲", "SALES", "admin");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [财务.id]);
  客户 = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13800000001", salesOwnerId: 销售.id } })).id;
  mocks.user = { ...管 };
  await 开(true); 忘掉企业版范围();
});
afterEach(() => { 开票列表财务.delete(财务.id); vi.restoreAllMocks(); vi.unstubAllEnvs(); 刷(); });
afterAll(async () => { await resetDb(); await prisma.$disconnect(); });

describe("无定金", () => {
  it("选了以后首款不要回款、定金金额不再要；取消照旧要", async () => {
    const p = await 建();
    expect(await 缺(p.id, "首款到账")).toContain("回款");
    expect(await 缺(p.id, "签订合同")).toContain("定金金额");
    expect((await 以(销售, () => 设无定金Action(p.id, true))).ok).toBe(true);
    expect(await 缺(p.id, "首款到账")).not.toContain("回款");
    expect(await 缺(p.id, "签订合同")).not.toContain("定金金额");
    expect(await 缺(p.id, "签订合同")).toContain("合同附件");
    expect((await 以(销售, () => 设无定金Action(p.id, false))).ok).toBe(true);
    expect(await 缺(p.id, "首款到账")).toContain("回款");
  });
  it("别人、销售管理、财务直接带编号调也拦", async () => {
    const p = await 建();
    for (const u of [别的销售, 销管, 财务]) expect((await 以(u, () => 设无定金Action(p.id, true))).ok).toBe(false);
    expect(await prisma.entProjectFinance.count()).toBe(0);
  });
});

describe("订单确认", () => {
  it("没填过订单金额：带出预计金额；预计金额是 0 不带", async () => {
    const p = await 建();
    expect((await 卡(销售, p.id)).订单).toEqual({ 金额: 3000, 币: "CNY", 已确认: false });
    const 零 = await 建({ name: "编造项目乙", amount: 0 });
    expect((await 卡(销售, 零.id)).订单?.金额).toBeNull();
  });
  it("确认后能过签订合同、合同已生效；财务写原因退回后又拦上，原金额带回", async () => {
    const p = await 建();
    expect((await 确认(p.id)).ok).toBe(false); // 没传件
    await 传件(p.id);
    expect((await 确认(p.id, 2500)).ok).toBe(true);
    expect(await 缺(p.id, "签订合同")).toEqual([]);
    expect(await 缺(p.id, "签约审批")).not.toContain("合同已生效");
    const 财卡 = await 卡(财务, p.id);
    expect(财卡).toMatchObject({ 能退回: true, 能确认: false, 订单: { 金额: 2500, 币: "CNY", 已确认: true } });
    expect((await 以(财务, () => 退回订单确认Action(p.id, "  ", 财卡.版))).ok).toBe(false);
    expect((await 以(销售, () => 退回订单确认Action(p.id, "原因", 财卡.版))).ok).toBe(false);
    expect((await 以(财务, () => 退回订单确认Action(p.id, "确认件看不清", 财卡.版))).ok).toBe(true);
    expect(await 缺(p.id, "签订合同")).toContain("合同附件");
    expect(await 卡(销售, p.id)).toMatchObject({ 能确认: true, 订单: { 金额: 2500, 已确认: false }, 退回原因: "确认件看不清" });
    expect(await prisma.entNotice.count({ where: { userId: 销售.id } })).toBeGreaterThan(0);
    const 记 = await prisma.auditLog.findMany({ where: { entityId: p.id } });
    expect(JSON.stringify(记, (键, 值) => (/^(id|at|.*Id)$/.test(键) ? undefined : 值))).not.toContain("2500"); // 随机编号、时刻里会碰巧带 2500，不比
  });
  it("零金额允许；负数、认不出的币种、空不收，原数不清", async () => {
    const p = await 建(); await 传件(p.id);
    expect((await 确认(p.id, 0)).ok).toBe(true);
    expect((await prisma.entProjectFinance.findUnique({ where: { projectId: p.id } }))!.orderAmount).toBe(0);
    const q = await 建({ name: "编造项目乙" }); await 传件(q.id);
    for (const amount of [-1, null, "" , Number.NaN]) expect((await 确认(q.id, amount as number)).ok).toBe(false);
    expect(await prisma.entProjectFinance.count({ where: { projectId: q.id } })).toBe(0);
  });
  it("页面看到的数旧了就拒；确认过的不能直接改；平台单、有合同的拒", async () => {
    const p = await 建(); await 传件(p.id);
    const 旧版 = (await 卡(销售, p.id)).版;
    expect((await 确认(p.id, 100)).ok).toBe(true);
    const r = await 以(销售, () => 确认订单Action(p.id, { amount: 200, currency: "CNY", 看到的: 旧版 }));
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("刷新") });
    expect((await 确认(p.id, 200)).ok).toBe(false);
    const 财版 = (await 卡(财务, p.id)).版;
    expect((await 以(财务, () => 退回订单确认Action(p.id, "重来", 旧版))).ok).toBe(false);
    expect((await 以(财务, () => 退回订单确认Action(p.id, "重来", 财版))).ok).toBe(true);

    const 平 = await 建({ name: "编造平台单" }); await 传件(平.id);
    await prisma.entProjectFinance.create({ data: { projectId: 平.id, platformOrder: true } });
    expect((await 卡(销售, 平.id)).订单).toBeUndefined();
    expect((await 确认(平.id)).ok).toBe(false);

    const 有 = await 建({ name: "编造有合同" }); await 传件(有.id);
    await prisma.entProjectContract.create({ data: { projectId: 有.id, kind: "主合同", amount: 500, currency: "CNY", status: "生效" } as never });
    const c = await 卡(销售, 有.id);
    expect(c.订单).toBeUndefined();
    expect((await 以(销售, () => 确认订单Action(有.id, { amount: 1, currency: "CNY", 看到的: c.版 }))).ok).toBe(false);
  });
});

describe("首份合同请重传", () => {
  it("只记日志和通知负责人，不改合同状态；没原因、不是财务、没合同都拒", async () => {
    const p = await 建({ contractAmount: 9000, contractCurrency: "CNY", contractStatus: "已生效" });
    expect((await 卡(财务, p.id)).能请重传).toBe(true);
    expect((await 卡(销售, p.id)).能请重传).toBe(false);
    expect((await 以(财务, () => 请重传合同Action(p.id, " ", ""))).ok).toBe(false);
    expect((await 以(销售, () => 请重传合同Action(p.id, "少了盖章页", ""))).ok).toBe(false);
    expect((await 以(财务, () => 请重传合同Action(p.id, "少了盖章页", ""))).ok).toBe(true);
    expect((await prisma.project.findUnique({ where: { id: p.id } }))!.contractStatus).toBe("已生效");
    expect(await prisma.auditLog.count({ where: { entityId: p.id, action: "contract-reupload" } })).toBe(1);
    expect(await prisma.entNotice.count({ where: { userId: 销售.id } })).toBe(1);
    expect((await 卡(销售, p.id)).重传原因).toBe("少了盖章页");
    const 无 = await 建({ name: "编造无合同" });
    expect((await 以(财务, () => 请重传合同Action(无.id, "原因", ""))).ok).toBe(false);
  });
});

describe("改合同页的建议成交价", () => {
  it("负责人、财务、系统管理员有；销售管理没有", async () => {
    const p = await 建({ node: "首款到账", contractAmount: 9000, contractCurrency: "CNY" });
    await prisma.entProjectFinance.create({ data: { projectId: p.id, suggestedPrice: 8800, suggestedCurrency: "CNY", quotedBy: "测试定价人" } });
    const 读 = async (u: 人) => 以(u, async () => 读合同变更卡({ me: u as unknown as SessionUser, 规则: 默认组织规则, org: await 权限组织(), p: (await prisma.project.findUnique({ where: { id: p.id } }))! }));
    for (const u of [销售, 财务, 管]) {
      await prisma.entContractChange.deleteMany();
      await prisma.entContractChange.create({ data: { projectId: p.id, kind: "改金额", status: "待审", oldAmount: 9000, oldCurrency: "CNY", newAmount: 8000, newCurrency: "CNY", reason: "编造原因", byUserId: 销售.id } });
      expect((await 读(u))?.建议价, u.name).toContain("8,800");
    }
    // 销售管理看得到这一单（是负责人的直属上级），但没有建议价
    await prisma.entMember.update({ where: { userId: 销售.id }, data: { managerId: 销管.id } });
    忘掉企业版范围();
    const 管看 = await 读(销管);
    expect(管看).not.toBeNull();
    expect(管看!.建议价).toBeUndefined();
    expect(JSON.stringify(管看)).not.toContain("8,800");
  });
});

describe("关着照旧、画法", () => {
  it("总开关关着：读法回 null、动作全拒、必填不带豁免", async () => {
    const p = await 建(); await 传件(p.id);
    await prisma.entProjectFinance.create({ data: { projectId: p.id, noDeposit: true, orderAmount: 1, orderCurrency: "CNY", orderConfirmAt: new Date(T0) } });
    await 开(false);
    expect(await 以(销售, () => 读合同补充卡(销售 as unknown as SessionUser, p.id))).toBeNull();
    for (const r of [
      await 以(销售, () => 设无定金Action(p.id, false)),
      await 以(销售, () => 确认订单Action(p.id, { amount: 1, currency: "CNY", 看到的: "" })),
      await 以(财务, () => 退回订单确认Action(p.id, "原因", "")),
      await 以(财务, () => 请重传合同Action(p.id, "原因", "")),
    ]) expect(r.ok).toBe(false);
    expect(await 缺(p.id, "签订合同")).toEqual(["合同附件", "合同金额", "定金金额"]);
  });
  it("看不了的人没有卡；按钮只认服务端标志", async () => {
    const p = await 建();
    for (const u of [别的销售, 销管]) expect(await 以(u, () => 读合同补充卡(u as unknown as SessionUser, p.id))).toBeNull();
    const 画 = (数据: 合同补充卡数据) => renderToStaticMarkup(createElement(ContractExtraCard, { projectId: p.id, 数据 }));
    const 主 = 画(await 卡(销售, p.id));
    expect(主).toContain("无定金");
    expect(主).toContain("以订单确认为准");
    expect(主).not.toContain("请重传");
    // 下拉框选中值自带的 title 是组件库默认行为，只查我们自己有没有写
    expect(主.replace(/(class="ant-select-content[^"]*") title="[^"]*"/g, "$1")).not.toContain("title=");
    // 财务在这一单上没有要办的 = 没卡；有合同的单只有请重传
    expect(await 卡(财务, p.id)).toBeNull();
    const 有 = await 建({ name: "编造项目丙", contractAmount: 9000, contractCurrency: "CNY" });
    const 财 = 画(await 卡(财务, 有.id));
    expect(财).toContain("请重传合同");
    expect(财).not.toContain("以订单确认为准");
    expect(财).not.toContain("退回</");
  });
});

describe("返修：确认只认确认时的金额", () => {
  const 确认列 = async (id: string) => prisma.entProjectFinance.findUnique({ where: { projectId: id }, select: { orderAmount: true, orderConfirmAt: true, orderConfirmById: true } });
  it("确认过再标平台单、改金额、取消标记：确认清掉，要重新点", async () => {
    const p = await 建(); await 传件(p.id);
    expect((await 确认(p.id, 1000)).ok).toBe(true);
    expect((await 以(销售, () => 标平台单Action(p.id, true))).ok).toBe(true);
    expect(await 确认列(p.id)).toMatchObject({ orderConfirmAt: null, orderConfirmById: null });
    expect((await 以(销售, () => 填订单金额Action(p.id, { amount: 5000, currency: "CNY", 看到金额: 1000, 看到币种: "CNY" }))).ok).toBe(true);
    expect((await 以(财务, () => 标平台单Action(p.id, false))).ok).toBe(true);
    expect((await 卡(销售, p.id)).订单).toMatchObject({ 金额: 5000, 已确认: false });
    expect(await 确认列(p.id)).toMatchObject({ orderConfirmAt: null, orderConfirmById: null });
  });
  it("库里带着旧确认的单：改订单金额、取消标记都清掉", async () => {
    const 旧 = { platformOrder: true, orderAmount: 1000, orderCurrency: "CNY", orderConfirmAt: new Date(T0), orderConfirmById: 销售.id };
    const a = await 建(); await prisma.entProjectFinance.create({ data: { projectId: a.id, ...旧 } });
    expect((await 以(销售, () => 填订单金额Action(a.id, { amount: 1000, currency: "USD", 看到金额: 1000, 看到币种: "CNY" }))).ok).toBe(true);
    expect(await 确认列(a.id)).toMatchObject({ orderConfirmAt: null, orderConfirmById: null });
    const b = await 建({ name: "编造项目乙" }); await prisma.entProjectFinance.create({ data: { projectId: b.id, ...旧 } });
    expect((await 以(财务, () => 标平台单Action(b.id, false))).ok).toBe(true);
    expect(await 确认列(b.id)).toMatchObject({ orderConfirmAt: null, orderConfirmById: null });
  });
  it("清掉以后不翻出更早的退回原因", async () => {
    const p = await 建(); await 传件(p.id);
    await 确认(p.id, 1000);
    await 以(财务, async () => 退回订单确认Action(p.id, "确认件看不清", (await 读合同补充卡(财务 as unknown as SessionUser, p.id))!.版));
    expect((await 确认(p.id, 1000)).ok).toBe(true);
    await 以(销售, () => 标平台单Action(p.id, true));
    await 以(财务, () => 标平台单Action(p.id, false));
    expect((await 卡(销售, p.id)).退回原因).toBeUndefined();
  });
});

describe("财务自己退回订单确认以后", () => {
  it("财务卡上只剩「已退回」那一行，再读也在、只出最近一次；负责人重新确认后两边收起；别人不多看", async () => {
    const p = await 建(); await 传件(p.id);
    await 确认(p.id, 1000);
    const 退 = async (原因: string) => { const 版 = (await 卡(财务, p.id)).版; return 以(财务, () => 退回订单确认Action(p.id, 原因, 版)); };
    expect((await 退("编造原因一")).ok).toBe(true);
    expect(await 卡(财务, p.id)).toMatchObject({ 退回原因: "编造原因一", 财务看: true, 能退回: false, 能确认: false, 能请重传: false, 能设无定金: false });
    expect((await 卡(财务, p.id)).订单).toBeUndefined();
    expect((await 卡(销售, p.id)).财务看).toBeUndefined();
    for (const u of [别的销售, 销管]) expect(await 读合同补充卡Of(u, p.id)).toBeNull();
    // 名单外的系统管理员看到的和原来一样，不多「已退回」这一行的卡
    expect((await 读合同补充卡Of(管, p.id))?.财务看).toBeUndefined();
    await 确认(p.id, 1000);
    expect((await 卡(财务, p.id)).退回原因).toBeUndefined();
    expect((await 卡(销售, p.id)).退回原因).toBeUndefined();
    expect((await 退("编造原因二")).ok).toBe(true);
    expect((await 卡(财务, p.id)).退回原因).toBe("编造原因二");
  });
});

describe("返修：合同金额 0 算有合同", () => {
  it("确认订单要拒并说清；卡上不画订单确认；开票卡不当没合同", async () => {
    const p = await 建({ contractAmount: 0, contractCurrency: "CNY" }); await 传件(p.id);
    const c = await 卡(销售, p.id);
    expect(c.订单).toBeUndefined();
    expect(c.能确认).toBe(false);
    expect(await 以(销售, () => 确认订单Action(p.id, { amount: 100, currency: "CNY", 看到的: c.版 }))).toEqual({ ok: false, error: "合同金额是 0，先改合同金额" });
    expect(await prisma.entProjectFinance.count({ where: { orderConfirmAt: { not: null } } })).toBe(0);
    expect((await 以(销售, () => 读开票卡(销售 as unknown as SessionUser, p.id)))!.没合同).toBe(false);
  });
});

describe("返修：已核取消的单", () => {
  it("取消了平台单标记也不能确认、不能改订单金额", async () => {
    const p = await 建(); await 传件(p.id);
    await prisma.entProjectFinance.create({ data: { projectId: p.id, platformOrder: false, orderAmount: 5000, orderCurrency: "CNY", cancelStatus: "已核", cancelKeepAmount: 800, cancelKeepCurrency: "CNY" } });
    const c = await 卡(销售, p.id);
    expect(c.能确认).toBe(false);
    const r = await 以(销售, () => 确认订单Action(p.id, { amount: 1, currency: "CNY", 看到的: c.版 }));
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("核过取消") });
    await prisma.entProjectFinance.update({ where: { projectId: p.id }, data: { platformOrder: true } });
    expect((await 以(销售, () => 填订单金额Action(p.id, { amount: 1, currency: "CNY" }))).ok).toBe(false);
    expect(await prisma.entProjectFinance.findUnique({ where: { projectId: p.id } })).toMatchObject({ orderAmount: 5000, cancelKeepAmount: 800 });
  });
});

describe("返修：公海里的单", () => {
  it("退回、请重传不通知原负责人；领走的人在卡上看得到原因", async () => {
    const p = await 建({ contractAmount: null }); await 传件(p.id);
    await 确认(p.id, 1000);
    const 合 = await 建({ name: "编造有合同", contractAmount: 9000, contractCurrency: "CNY" });
    await prisma.project.updateMany({ data: { pooledAt: new Date(T0) } });
    忘掉企业版范围();
    const 财卡 = await 卡(财务, p.id);
    expect((await 以(财务, () => 退回订单确认Action(p.id, "确认件看不清", 财卡.版))).ok).toBe(true);
    expect((await 以(财务, async () => 请重传合同Action(合.id, "少了盖章页", (await 读合同补充卡(财务 as unknown as SessionUser, 合.id))!.重传版))).ok).toBe(true);
    expect(await prisma.entNotice.count({ where: { userId: 销售.id } })).toBe(0);
    await prisma.project.updateMany({ data: { pooledAt: null, ownerId: 别的销售.id } });
    忘掉企业版范围();
    expect((await 卡(别的销售, p.id)).退回原因).toBe("确认件看不清");
    expect((await 卡(别的销售, 合.id)).重传原因).toBe("少了盖章页");
  });
});

describe("返修：退回原因和请重传", () => {
  it("退回以后补了正式合同，退回原因不再挂着", async () => {
    const p = await 建(); await 传件(p.id);
    await 确认(p.id, 1000);
    const 财卡 = await 卡(财务, p.id);
    await 以(财务, () => 退回订单确认Action(p.id, "确认件看不清", 财卡.版));
    await prisma.entProjectContract.create({ data: { projectId: p.id, kind: "主合同", amount: 1000, currency: "CNY", status: "生效" } as never });
    expect((await 读合同补充卡(销售 as unknown as SessionUser, p.id).catch(() => null))?.退回原因).toBeUndefined();
  });
  it("两位财务拿同一页面点请重传：只记一条，后点的要刷新", async () => {
    const p = await 建({ contractAmount: 9000, contractCurrency: "CNY" });
    const 版 = (await 卡(财务, p.id)).重传版;
    const rs = await 以(财务, () => Promise.all([请重传合同Action(p.id, "少了盖章页", 版), 请重传合同Action(p.id, "缺签字", 版)]));
    expect(rs.filter((r) => r.ok)).toHaveLength(1);
    expect(await prisma.auditLog.count({ where: { entityId: p.id, action: "contract-reupload" } })).toBe(1);
  });
});

describe("返修 2：金额 0 的已签单不卡死", () => {
  const 零单 = (补: Record<string, unknown> = {}) => 建({ phase: "订单", node: "备货安装", contractAmount: 0, contractCurrency: "CNY", ...补 });
  const 改 = (u: 人, id: string, contractAmount: number) => 以(u, () => 编辑项目(id, { contractAmount }));
  const 金额of = async (id: string) => (await prisma.project.findUnique({ where: { id } }))!.contractAmount;
  const 留痕 = (id: string) => prisma.auditLog.findMany({ where: { entityId: id, action: "contract-zero-fill" } });

  it("负责人直接从 0 改成正数，记一条日志；再改要走变更", async () => {
    const p = await 零单();
    // 变更这条路对 0 本来就走不通，所以直接改是唯一出口
    expect(await 以(销售, () => 发起变更(销售, p.id, { kind: "改金额", amount: 500, currency: "CNY", reason: "编造原因" }))).toMatchObject({ ok: false });
    expect(await 改(销售, p.id, 500)).toMatchObject({ ok: true });
    expect(await 金额of(p.id)).toBe(500);
    expect(await 留痕(p.id)).toHaveLength(1);
    const 再 = await 改(销售, p.id, 600);
    expect(再).toMatchObject({ ok: false, error: expect.stringContaining("发起变更") });
    expect(await 金额of(p.id)).toBe(500);
  });
  it("系统管理员也行；销售管理、别的销售、财务不行", async () => {
    const p = await 零单();
    for (const u of [销管, 别的销售, 财务]) expect((await 改(u, p.id, 500)).ok).toBe(false);
    expect(await 金额of(p.id)).toBe(0);
    expect(await 留痕(p.id)).toHaveLength(0);
    expect(await 改(管, p.id, 500)).toMatchObject({ ok: true });
    expect(await 金额of(p.id)).toBe(500);
  });
  it("已有付款阶段的：改完照调平规则跟上", async () => {
    await 记启用时间(new Date(T0)); 刷(); // 开通后才进订单阶段的新单
    const p = await 零单();
    await prisma.projectNodeLog.create({ data: { projectId: p.id, kind: "node", fromPhase: "商机", toPhase: "订单", toNode: "备货安装", at: new Date(T0 + 1), userId: 销售.id } as never });
    await prisma.entPaymentStage.create({ data: { projectId: p.id, name: "尾款", sort: 1, amount: 0, currency: "CNY", createdById: 销售.id } });
    expect(await 改(销售, p.id, 500)).toMatchObject({ ok: true });
    const 段们 = await prisma.entPaymentStage.findMany({ where: { projectId: p.id, voidedAt: null } });
    expect(段们.reduce((n, s) => n + (s.amount ?? 0), 0)).toBe(500);
  });
  const 录 = (u: 人, id: string, amount: number) => 以(u, () => 建合同(u, id, { kind: "主合同", amount, currency: "CNY" }));
  const 份数 = (id: string) => prisma.entProjectContract.count({ where: { projectId: id } });
  it("没有合同记录：负责人能建第一份合同，记一条日志；再建要走变更", async () => {
    const p = await 零单();
    const 首 = await 录(销售, p.id, 500);
    expect(首.ok ? "" : 首.error).toBe("");
    expect(首).toMatchObject({ 合计: { 数: 500 } });
    expect(await 留痕(p.id)).toHaveLength(1);
    expect(await 录(销售, p.id, 100)).toMatchObject({ ok: false, error: expect.stringContaining("发起变更") });
    expect(await 份数(p.id)).toBe(1);
  });
  it("建合同：系统管理员也行；销售管理、别的销售、财务不行", async () => {
    const p = await 零单();
    for (const u of [销管, 别的销售, 财务]) expect((await 录(u, p.id, 500)).ok).toBe(false);
    expect(await 份数(p.id)).toBe(0);
    expect(await 留痕(p.id)).toHaveLength(0);
    expect(await 录(管, p.id, 500)).toMatchObject({ ok: true });
  });
  it("卡上给负责人改金额的地方；改成正数后收起；别人没有", async () => {
    const p = await 零单();
    expect((await 卡(销售, p.id)).零合同).toEqual({ 币: "CNY" });
    expect((await 卡(财务, p.id))?.零合同).toBeUndefined();
    await 改(销售, p.id, 500);
    expect((await 读合同补充卡Of(销售, p.id))?.零合同).toBeUndefined();
  });
});

describe("三小件：丢单、已取消、已结束的 0 元单不补零", () => {
  const 零单 = (补: Record<string, unknown> = {}) => 建({ phase: "订单", node: "备货安装", contractAmount: 0, contractCurrency: "CNY", ...补 });
  const 改 = (u: 人, id: string) => 以(u, () => 编辑项目(id, { contractAmount: 500 }));
  const 录 = (u: 人, id: string) => 以(u, () => 建合同(u, id, { kind: "主合同", amount: 500, currency: "CNY" }));
  const 没动 = async (id: string) => {
    expect((await prisma.project.findUnique({ where: { id } }))!.contractAmount).toBe(0);
    expect(await prisma.entProjectContract.count({ where: { projectId: id } })).toBe(0);
    expect(await prisma.auditLog.count({ where: { entityId: id, action: "contract-zero-fill" } })).toBe(0);
    expect((await 读合同补充卡Of(销售, id))?.零合同).toBeUndefined();
  };
  it.each(["丢单", "线索流失"])("%s：改格、建合同都拒，和发起变更同一句", async (result) => {
    const p = await 零单({ result });
    const 变 = await 以(销售, () => 发起变更(销售, p.id, { kind: "改金额", amount: 500, currency: "CNY", reason: "编造原因" }));
    const 话 = 变.ok ? "" : 变.error;
    expect(话).toContain("丢单");
    for (const u of [销售, 管]) {
      expect(await 改(u, p.id)).toMatchObject({ ok: false, error: 话 });
      expect(await 录(u, p.id)).toMatchObject({ ok: false, error: 话 });
    }
    await 没动(p.id);
  });
  it.each(["异常状态", "交付结清"])("结束状态 %s：改格、建合同都拒", async (result) => {
    const p = await 零单({ result });
    for (const u of [销售, 管]) {
      expect((await 改(u, p.id)).ok).toBe(false);
      expect((await 录(u, p.id)).ok).toBe(false);
    }
    await 没动(p.id);
  });
  it("财务已核取消：改格、建合同都拒", async () => {
    const p = await 零单();
    await prisma.entProjectFinance.create({ data: { projectId: p.id, cancelStatus: "已核" } });
    for (const u of [销售, 管]) {
      expect((await 改(u, p.id)).ok).toBe(false);
      expect((await 录(u, p.id)).ok).toBe(false);
    }
    await 没动(p.id);
  });
});

describe("三小件：本来没有合同金额的单，卡上不催改合同金额", () => {
  const 零单 = () => 建({ phase: "订单", node: "备货安装", contractAmount: 0, contractCurrency: "CNY" });
  it("平台单", async () => {
    const p = await 零单();
    await prisma.entProjectFinance.create({ data: { projectId: p.id, platformOrder: true } });
    expect((await 读合同补充卡Of(销售, p.id))?.零合同).toBeUndefined();
  });
  it("订单确认过的小单（赠品样机，金额 0）", async () => {
    const p = await 零单();
    await prisma.entProjectFinance.create({ data: { projectId: p.id, orderAmount: 0, orderCurrency: "CNY", orderConfirmAt: new Date(T0), orderConfirmById: 销售.id } });
    expect((await 读合同补充卡Of(销售, p.id))?.零合同).toBeUndefined();
  });
});

describe("三小件：合同金额从空直接填数，付款阶段跟着调", () => {
  const 空单 = async (进订单: number) => {
    const p = await 建({ phase: "订单", node: "备货安装" });
    await prisma.projectNodeLog.create({ data: { projectId: p.id, kind: "node", fromPhase: "商机", toPhase: "订单", toNode: "备货安装", at: new Date(进订单), userId: 销售.id } as never });
    await prisma.entPaymentStage.create({ data: { projectId: p.id, name: "尾款", sort: 1, amount: 200, currency: "CNY", createdById: 销售.id } });
    return p;
  };
  const 合计 = async (id: string) => (await prisma.entPaymentStage.findMany({ where: { projectId: id, voidedAt: null } })).reduce((n, s) => n + (s.amount ?? 0), 0);
  it("新单：调到新金额", async () => {
    await 记启用时间(new Date(T0)); 刷();
    const p = await 空单(T0 + 1);
    expect(await 以(销售, () => 编辑项目(p.id, { contractAmount: 500 }))).toMatchObject({ ok: true });
    expect(await 合计(p.id)).toBe(500);
  });
  it("老单：阶段照旧不加", async () => {
    await 记启用时间(new Date(T0)); 刷();
    const p = await 空单(T0 - 1);
    expect(await 以(销售, () => 编辑项目(p.id, { contractAmount: 500 }))).toMatchObject({ ok: true });
    expect(await 合计(p.id)).toBe(200);
  });
});
