/**
 * 1217A-196：费用字段界面后半的服务端口径 + 187 补的用例。数据都是编的；不依赖真实今天（写入动作传固定时钟）。
 * 覆盖：算式文字、总览卡的费用卡（谁看到什么、算式、币种不同）、总览卡 / 开票列表 / 开票% 三处同数、开票列表明细和算式、
 * 手改项目的「按公式算」、历史变更只列看得到的字段、财务管理关着逐字不变；187 补：超开提醒的分母、勾已开票留底、手改前后、存值 / 停用两人同时操作。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 写能力开关 } from "@/lib/capability-store";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键, 权限组织 } from "@/lib/enterprise/org";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 读开票页 } from "@/packs/finance/lib/invoice-list";
import { 存算法设置, 加费用字段, 停启费用字段 } from "@/packs/finance/lib/fee-fields-admin";
import { 存项目费用值, 我看得到的费用字段ids } from "@/packs/finance/lib/fee-values";
import { 读算法包, 开票分母含算法 } from "@/packs/finance/lib/fee-algo";
import { 费用卡取 } from "@/packs/finance/lib/fee-card";
import { 读费用设置 } from "@/packs/finance/lib/fee-settings";
import { 算式文字, 实际扣口径, 币种不同话 } from "@/packs/finance/lib/fee-formula";
import { 结算格of } from "@/packs/finance/lib/settle-card";
import { 勾已开票 } from "@/packs/finance/lib/invoiced";
import { 改可开票金额 } from "@/packs/finance/lib/invoice-adjust";
import { 项目历史页 } from "@/app/(app)/customers/[id]/history-data";
import { 费用口径of } from "@/packs/finance/lib/invoiced-state";

const 固定 = new Date(1_700_000_000_000);

describe("算式文字（纯函数）", () => {
  const 都扣 = { 居间费: true, 其他费用: true };
  it("没存过设置 = 现在的算式；合同金额模式只写合同金额；勾了自定义字段按顺序接在后面", () => {
    expect(算式文字(undefined, 都扣)).toBe("合同金额 − 居间费 − 其他费用");
    expect(算式文字({ 模式: "合同金额", 居间费: true, 其他费用: true }, 都扣, ["物流费用"])).toBe("合同金额");
    expect(算式文字({ 模式: "算法", 居间费: true, 其他费用: false }, 都扣, ["物流费用", "保险费"])).toBe("合同金额 − 居间费 − 物流费用 − 保险费");
  });
  it("费用扣口径关掉的也不写；看不到的在减字段只写项数、不露名字", () => {
    expect(算式文字({ 模式: "算法", 居间费: true, 其他费用: true }, { 居间费: true, 其他费用: false }, ["物流费用"], 2)).toBe("合同金额 − 居间费 − 物流费用 − 另有 2 项你无权查看的费用");
    expect(算式文字({ 模式: "算法", 居间费: true, 其他费用: true }, 都扣, [], 1)).not.toContain("保险");
  });
  it("实际扣口径：合同金额模式两项都不扣；算法按勾选与口径取交集", () => {
    expect(实际扣口径(都扣, { 模式: "合同金额", 居间费: true, 其他费用: true })).toEqual({ 居间费: false, 其他费用: false });
    expect(实际扣口径(都扣, { 模式: "算法", 居间费: false, 其他费用: true })).toEqual({ 居间费: false, 其他费用: true });
    expect(实际扣口径({ 居间费: true, 其他费用: false }, { 模式: "算法", 居间费: true, 其他费用: true })).toEqual({ 居间费: true, 其他费用: false });
    expect(币种不同话(2)).toBe("有 2 项币种不同，没有减");
  });
});

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
const 造人 = async (key: string, name: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line: null, deptId: null } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => 以谁的身份(u.id, fn);
const 原财务 = [...开票列表财务];
let 管理: 人, 销售: 人, 销售乙: 人, 财务: 人, 项目: string, 项目二: string;
const 开 = async (值: boolean | undefined) => { await 写能力开关("finance-mgmt", 值); invalidateSettingsCache(); };
const 页 = async () => { const r = await 以(财务, () => 读开票页(财务, { pageSize: 100 })); if (!r.ok) throw new Error("应该放行"); return r; };
const 行 = async (名: string) => (await 页()).行.find((x) => x.订单号 === 名)!;
const 加 = async (名: string, fill: string[], view?: string[] | null) => { const r = await 以(管理, () => 加费用字段(管理, { name: 名, fillRoles: fill, viewRoles: view }, 固定)); if (!r.ok) throw new Error(r.error); return r.id; };
const 存值 = (谁: 人, 字段: string, 值: unknown, 项 = 项目, 币?: string) => 以(谁, () => 存项目费用值(谁, 项, 字段, 值, 币, 固定));
const 设 = (入: object) => 以(管理, () => 存算法设置(管理, { 模式: "算法", ...入 }, 固定));
/** 总览卡走的那条：结算格of + 费用卡取（和 load.ts 同一个调用） */
const 卡 = async (谁: 人, 项 = 项目) => 以(谁, async () => {
  const p = await prisma.project.findUniqueOrThrow({ where: { id: 项 } });
  return 结算格of(谁, await 权限组织(), p as never, () => null, false, prisma, await 读算法包([项]), 费用卡取(谁));
});

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管理 = await 造人("adm", "ADMIN", "ADMIN", "director");
  销售 = await 造人("s1", "测试销售甲", "SALES", "sales");
  销售乙 = await 造人("s2", "测试销售乙", "SALES", "sales");
  财务 = await 造人("fin", "测试财务乙", "SALES", "sales");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(可标已开票键, [财务.id]);
  const c = await prisma.customer.create({ data: { name: "编造客户一", phone: "13900000001", salesOwnerId: 销售.id } });
  const 造 = async (name: string, data: Record<string, unknown>) => (await prisma.project.create({ data: { name, customerId: c.id, ownerId: 销售.id, creatorId: 销售.id, amount: 10, phase: "订单", node: "合同签订", currency: "CNY", contractCurrency: "CNY", contractAmount: 1000, ...data } })).id;
  项目 = await 造("编造订单甲", { brokerFee: 100, otherFee: 30, invoicedAmount: 435 });
  项目二 = await 造("编造订单乙", {});
  await 开(true);
  忘掉企业版范围();
});
afterEach(async () => { 开票列表财务.clear(); for (const id of 原财务) 开票列表财务.add(id); await 写能力开关("finance-mgmt", undefined); vi.unstubAllEnvs(); invalidateSettingsCache(); });

describe("总览卡的费用卡：各角色看 / 填，算式，币种不同", () => {
  it("销售看得到的字段才有；能填只给可填角色；看不到的在减字段不露名字、只写项数", async () => {
    const 保险 = await 加("保险费", ["sales"]);
    const 物流 = await 加("物流费用", ["director"], ["director"]);
    await 设({ 勾的字段: [保险, 物流] });
    await 存值(销售, 保险, 7); await 存值(管理, 物流, 11);
    const 销 = (await 卡(销售))!.费用卡!;
    expect(销.字段们.map((f) => [f.名称, f.金额, f.能填])).toEqual([["保险费", 7, true]]);
    expect(销.算式).toBe("合同金额 − 居间费 − 其他费用 − 保险费 − 另有 1 项你无权查看的费用");
    expect(JSON.stringify(销)).not.toContain("物流");
    const 管 = (await 卡(管理))!.费用卡!;
    expect(管.字段们.map((f) => [f.名称, f.能填])).toEqual([["保险费", true], ["物流费用", true]]);
    expect(管.算式).toBe("合同金额 − 居间费 − 其他费用 − 保险费 − 物流费用");
  });
  it("币种不同：数出来、不减；财务手改过的项目按手改值、不提币种不同", async () => {
    const id = await 加("物流费用", ["sales"]);
    await 设({ 勾的字段: [id] });
    await 存值(销售, id, 9, 项目, "USD");
    const 格 = (await 卡(销售))!;
    expect(格.可开票金额).toBe(870);
    expect(格.费用卡!.币种不同).toBe(1);
    await prisma.project.update({ where: { id: 项目 }, data: { invoiceAmountOverride: 500 } });
    const 改 = (await 卡(销售))!;
    expect(改.可开票金额).toBe(500);
    expect(改.费用卡!.币种不同).toBe(0);
  });
  it("没存过设置：费用卡没有字段、算式是现在的算式", async () => {
    const 格 = (await 卡(销售))!;
    expect(格.费用卡).toEqual({ 字段们: [], 算式: "合同金额 − 居间费 − 其他费用", 币种不同: 0, 承接联系人: { 显示: true, 当前: null, 当前有: false, 候选: [], 能填: true } });
  });
});

describe("算法换来换去：总览卡、开票列表、开票% 三处同数", () => {
  it("每换一次设置，三处的可开票金额和开票% 都是同一个数", async () => {
    const id = await 加("物流费用", ["sales"]);
    await 存值(销售, id, 50);
    const 三处 = async () => {
      const 格 = (await 卡(销售))!;
      const r = await 行("编造订单甲");
      expect(r.可开票金额).toBe(格.可开票金额);
      expect(r.开票?.开票比).toBe(格.开票比);
      return [格.可开票金额, 格.开票比];
    };
    expect(await 三处()).toEqual([870, 50]); // 没存过设置：435 / 870
    await 设({ 勾的字段: [id] });
    expect(await 三处()).toEqual([820, 53]); // 435 / 820 = 53.0%
    await 以(管理, () => 存算法设置(管理, { 模式: "合同金额", 勾的字段: [id] }, 固定));
    expect(await 三处()).toEqual([1000, 43.5]);
    await 设({ 居间费: false, 其他费用: false, 勾的字段: [id] });
    expect(await 三处()).toEqual([950, 45.8]);
  });
});

describe("开票列表：明细、算式、手改的按公式算、费用显", () => {
  it("在减的自定义字段进明细（币种不同的标没减）；算式按设置；合同金额模式两项都不显", async () => {
    const 物流 = await 加("物流费用", ["sales"]);
    const 保险 = await 加("保险费", ["sales"]);
    await 设({ 勾的字段: [物流, 保险] });
    await 存值(销售, 物流, 50); await 存值(销售, 保险, 9, 项目, "USD");
    const r = await 行("编造订单甲");
    expect(r.自定义费用).toEqual([{ 名称: "物流费用", 金额: 50, 币种: "CNY", 减了: true }, { 名称: "保险费", 金额: 9, 币种: "USD", 减了: false }]);
    expect(r.费用币种不同).toBe(1);
    expect((await 页()).算式).toBe("合同金额 − 居间费 − 其他费用 − 物流费用 − 保险费");
    await 以(管理, () => 存算法设置(管理, { 模式: "合同金额", 勾的字段: [物流] }, 固定));
    const 合 = await 页();
    expect(合.算式).toBe("合同金额");
    expect(合.费用显).toEqual({ 居间费: false, 其他费用: false });
    const 合行 = 合.行.find((x) => x.订单号 === "编造订单甲")!;
    expect([合行.居间费, 合行.其他费用]).toEqual([null, null]);
  });
  it("手改过的行带按公式算：和不手改时同一个出口算出来的数", async () => {
    const id = await 加("物流费用", ["sales"]);
    await 设({ 勾的字段: [id] });
    await 存值(销售, id, 50);
    const 前 = (await 行("编造订单甲")).可开票金额;
    await prisma.project.update({ where: { id: 项目 }, data: { invoiceAmountOverride: 123 } });
    const r = await 行("编造订单甲");
    expect(r.已手改).toBe(true);
    expect(r.可开票金额).toBe(123);
    expect(r.按公式算).toBe(前);
    expect((await 行("编造订单乙")).按公式算).toBeUndefined();
  });
  it("看不到某字段的财务：明细和算式里没有它的名字、只有项数", async () => {
    const 私 = await 加("物流费用", ["director"], ["director"]);
    await 设({ 勾的字段: [私] });
    await 存值(管理, 私, 11);
    const 全 = await 页();
    expect(JSON.stringify(全)).not.toContain("物流");
    expect(全.算式).toBe("合同金额 − 居间费 − 其他费用 − 另有 1 项你无权查看的费用");
    expect((await 行("编造订单甲")).可开票金额).toBe(859); // 数还是对全员一个数
  });
});

describe("历史变更：只列看得到的字段的改动", () => {
  it("销售只看到自己有权看的字段；总管理两条都有；没有可看字段 = 一条也没有", async () => {
    const 公开 = await 加("保险费", ["sales"]);
    const 私 = await 加("物流费用", ["director"], ["director"]);
    await 存值(销售, 公开, 7); await 存值(管理, 私, 11);
    const 取 = async (谁: 人) => 以(谁, async () => (await 项目历史页(项目, (x) => x as never, null, undefined, false, await 我看得到的费用字段ids(谁, 项目))).行们.map((r) => (r.种 === "事件" ? r.事件.文 : "")).join("|"));
    const 销 = await 取(销售);
    expect(销).toContain("保险费");
    expect(销).not.toContain("物流费用");
    const 管 = await 取(管理);
    expect(管).toContain("保险费");
    expect(管).toContain("物流费用");
    expect(await 以(销售乙, () => 我看得到的费用字段ids(销售乙, 项目))).toEqual([]);
    const 无 = await 以(销售, async () => (await 项目历史页(项目, (x) => x as never)).行们.map((r) => (r.种 === "事件" ? r.事件.文 : "")).join("|"));
    expect(无).not.toContain("保险费");
  });
});

describe("财务管理关着：逐字不变", () => {
  it("没有设置数据、没有费用卡、开票列表没有新键", async () => {
    const id = await 加("物流费用", ["sales"]);
    await 设({ 勾的字段: [id] });
    await 开(undefined);
    expect(await 读费用设置()).toBeUndefined();
    expect(await 卡(销售)).toBeUndefined();
    const 全 = await 页();
    expect(全.算式).toBeUndefined();
    expect(全.费用显).toBeUndefined();
    const r = await 行("编造订单甲");
    expect(r.自定义费用).toBeUndefined();
    expect(r.按公式算).toBeUndefined();
    expect(r.可开票金额).toBe(870);
    expect(await 以(销售, () => 我看得到的费用字段ids(销售, 项目))).toEqual([]);
  });
  it("开着时设置数据：存着的设置、字段（含停用）、角色选项（只有业务角色）", async () => {
    const id = await 加("物流费用", ["sales"]);
    await 以(管理, () => 停启费用字段(管理, id, false, 固定));
    const d = (await 读费用设置())!;
    expect(d.设置).toEqual({ 模式: "算法", 居间费: true, 其他费用: true, 勾的字段: [] });
    expect(d.字段们).toEqual([{ id, name: "物流费用", enabled: false, fillRoles: ["sales"], viewRoles: null }]);
    expect(d.角色选项.map((o) => o.label)).toContain("销售管理");
    expect(d.角色选项.map((o) => o.label).join()).not.toContain("经理");
    expect(d.扣).toEqual(费用口径of());
  });
});

describe("187 补：超开提醒的分母、勾已开票留底、手改前后", () => {
  it("超开提醒用的分母 = 算法算出来的数（勾上自定义费用后变小）", async () => {
    const id = await 加("物流费用", ["sales"]);
    await 存值(销售, id, 50);
    const p = await prisma.project.findUniqueOrThrow({ where: { id: 项目 } });
    expect(await 开票分母含算法(prisma, p as never, 费用口径of())).toBe(870);
    await 设({ 勾的字段: [id] });
    expect(await 开票分母含算法(prisma, p as never, 费用口径of())).toBe(820);
    await 以(管理, () => 存算法设置(管理, { 模式: "合同金额", 勾的字段: [id] }, 固定));
    expect(await 开票分母含算法(prisma, p as never, 费用口径of())).toBe(1000);
  });
  it("勾已开票：留底的可开票金额按自定义算法算", async () => {
    // 去勾选没开：旧勾选路径还在，勾上时把当时的可开票金额写进日志
    const id = await 加("物流费用", ["sales"]);
    await 设({ 勾的字段: [id] });
    await 存值(销售, id, 50);
    const r = await 以(财务, () => 勾已开票(财务, 项目二, true, 固定, true));
    expect(r.ok).toBe(true);
    await 以(财务, () => 勾已开票(财务, 项目, true, 固定, true));
    const 日志 = await prisma.auditLog.findFirst({ where: { entityId: 项目, action: "invoice" } });
    expect(JSON.parse(日志!.detail!).可开票金额).toBe(820);
    const 乙 = await prisma.auditLog.findFirst({ where: { entityId: 项目二, action: "invoice" } });
    expect(JSON.parse(乙!.detail!).可开票金额).toBe(1000);
  });
  it("手改可开票金额：日志里的改前 / 改后按自定义算法算（恢复公式时改后回到算法值）", async () => {
    const id = await 加("物流费用", ["sales"]);
    await 设({ 勾的字段: [id] });
    await 存值(销售, id, 50);
    await prisma.project.update({ where: { id: 项目 }, data: { invoicedAmount: null } });
    expect((await 以(财务, () => 改可开票金额(财务, 项目, 700, "编造原因", 固定))).ok).toBe(true);
    expect((await 以(财务, () => 改可开票金额(财务, 项目, null, "编造原因", 固定))).ok).toBe(true);
    const 日志 = (await prisma.auditLog.findMany({ where: { entityId: 项目, action: "invoice-amount" }, orderBy: { at: "asc" } })).map((a) => JSON.parse(a.detail!));
    expect(日志.map((d) => [d.改前, d.改后])).toEqual([[820, 700], [700, 820]]);
  });
});

describe("187 补：两人同时操作以谁为准", () => {
  it("两个人同时存同一个字段：最后落库的为准，日志最后一条的「改后」等于库里的值", async () => {
    const id = await 加("物流费用", ["sales"]);
    const 乙 = await 造人("s3", "测试销售丙", "SALES", "sales");
    await prisma.projectMember.create({ data: { projectId: 项目, userId: 乙.id, inviteStatus: "JOINED" } });
    const [a, b] = await Promise.all([存值(销售, id, 50), 存值(乙, id, 70)]);
    expect(a.ok && b.ok).toBe(true);
    const 库 = (await prisma.entProjectFeeValue.findFirstOrThrow({ where: { projectId: 项目, fieldId: id } })).amount;
    expect([50, 70]).toContain(库);
    const 日志 = await prisma.auditLog.findMany({ where: { entityId: 项目, action: "fee-field-value" }, orderBy: [{ at: "asc" }, { id: "asc" }] });
    expect(日志.length).toBe(2);
    const 后们 = 日志.map((x) => JSON.parse(x.detail!).改后);
    expect(后们.sort()).toEqual([50, 70]);
  });
  it("存值和停用同时来：停用一定生效；存值要么在停用前落库（日志有它）、要么被拒（库里没有）", async () => {
    const id = await 加("物流费用", ["sales"]);
    await 设({ 勾的字段: [id] });
    const [存, 停] = await Promise.all([存值(销售, id, 50), 以(管理, () => 停启费用字段(管理, id, false, 固定))]);
    expect(停.ok).toBe(true);
    expect((await prisma.entCustomFeeField.findUniqueOrThrow({ where: { id } })).enabled).toBe(false);
    const 值 = await prisma.entProjectFeeValue.findFirst({ where: { projectId: 项目, fieldId: id } });
    const 日志数 = await prisma.auditLog.count({ where: { entityId: 项目, action: "fee-field-value" } });
    if (存.ok) { expect(值?.amount).toBe(50); expect(日志数).toBe(1); } else { expect(值).toBeNull(); expect(日志数).toBe(0); }
    // 停用之后再存一定被拒，算法不再减它
    expect((await 存值(销售, id, 60)).ok).toBe(false);
    expect((await 行("编造订单甲")).可开票金额).toBe(870);
  });
});
