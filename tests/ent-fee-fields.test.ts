/**
 * 1217A-187：可开票算法（合同金额 / 算法）+ 自定义费用字段。数据都是编的；不依赖真实今天（写入动作传固定时钟）。
 * 覆盖：默认设置数一分不变、算法换来换去、币种不同、没填按 0、停用再启用、各角色看 / 填 / 直接调服务端、日志按字段可见、财务管理关着。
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
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 读开票页 } from "@/packs/finance/lib/invoice-list";
import { 可开票金额, type 可开票算法 } from "@/lib/project/invoice-amount";
import { 存算法设置, 加费用字段, 改费用字段, 停启费用字段, 排序费用字段 } from "@/packs/finance/lib/fee-fields-admin";
import { 读项目费用, 存项目费用值, 读费用日志 } from "@/packs/finance/lib/fee-values";
import { 读算法包 } from "@/packs/finance/lib/fee-algo";
import { 停用影响项目数 } from "@/packs/finance/lib/fee-impact";
import { 钱 } from "@/lib/enterprise/project-merge";

const 固定 = new Date(1_700_000_000_000);
const 算 = (模式: "合同金额" | "算法", ids: string[] = [], 居 = true, 他 = true): 可开票算法 => ({ 模式, 居间费: 居, 其他费用: 他, 字段Ids: new Set(ids) });

// M-金额-03
describe("纯函数：可开票金额 + 算法", () => {
  const 底 = { contractAmount: 1000, brokerFee: 100, otherFee: 30, invoiceAmountOverride: null, contractCurrency: "CNY", currency: "CNY" };
  it("不传算法 = 改前；默认算法（算法、两项都勾、无字段）数一分不变", () => {
    expect(可开票金额(底)).toEqual({ 值: 870, 手改: false });
    expect(可开票金额(底, undefined, 算("算法"))).toEqual({ 值: 870, 手改: false });
  });
  it("合同金额模式不减任何项；手改仍优先", () => {
    expect(可开票金额(底, undefined, 算("合同金额")).值).toBe(1000);
    expect(可开票金额({ ...底, invoiceAmountOverride: 7 }, undefined, 算("合同金额"))).toEqual({ 值: 7, 手改: true });
  });
  it("系统成本项可勾可不勾；还要过费用扣口径", () => {
    expect(可开票金额(底, undefined, 算("算法", [], false, true)).值).toBe(970);
    expect(可开票金额(底, undefined, 算("算法", [], true, false)).值).toBe(900);
    expect(可开票金额(底, { 居间费: true, 其他费用: false }, 算("算法")).值).toBe(900);
  });
  it("自定义费用：勾的才减；没填按 0；停用的（不在字段Ids）不减；币种不同不减并数出来；算出负数照实给", () => {
    const 自 = [{ 字段Id: "a", 金额: 50, 币种: "CNY" }, { 字段Id: "b", 金额: null, 币种: "CNY" }, { 字段Id: "c", 金额: 9, 币种: "USD" }, { 字段Id: "d", 金额: 5, 币种: "CNY" }];
    expect(可开票金额({ ...底, 自定义费用: 自 }, undefined, 算("算法", ["a", "b", "c"]))).toEqual({ 值: 820, 手改: false, 币种不同: 1 });
    expect(可开票金额({ ...底, 自定义费用: [{ 字段Id: "a", 金额: 5000, 币种: "CNY" }] }, undefined, 算("算法", ["a"])).值).toBe(-4130);
  });
  it("合同金额没填 = 算不出", () => {
    expect(可开票金额({ ...底, contractAmount: null }, undefined, 算("算法", ["a"]))).toEqual({ 值: null, 手改: false });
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
const 行 = async (名: string) => { const r = await 以(财务, () => 读开票页(财务, { pageSize: 100 })); if (!r.ok) throw new Error("应该放行"); return r.行.find((x) => x.订单号 === 名)!; };
const 开 = async (值: boolean | undefined) => { await 写能力开关("finance-mgmt", 值); invalidateSettingsCache(); };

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
  项目 = await 造("编造订单甲", { brokerFee: 100, otherFee: 30 });
  项目二 = await 造("编造订单乙", {});
  await 开(true);
  忘掉企业版范围();
});
afterEach(async () => { 开票列表财务.clear(); for (const id of 原财务) 开票列表财务.add(id); await 写能力开关("finance-mgmt", undefined); vi.unstubAllEnvs(); invalidateSettingsCache(); });

const 加 = async (名 = "物流费用", fill: string[] = ["sales"], view?: string[] | null) => {
  const r = await 以(管理, () => 加费用字段(管理, { name: 名, fillRoles: fill, viewRoles: view }, 固定));
  if (!r.ok) throw new Error(r.error);
  return r.id;
};
const 存值 = (谁: 人, 字段: string, 值: unknown, 项 = 项目, 币?: string) => 以(谁, () => 存项目费用值(谁, 项, 字段, 值, 币, 固定));

describe("默认设置下旧数逐分一致；算法换来换去", () => {
  it("没存过设置 = 不查值；加了字段没勾 = 数不变；勾上才减；换合同金额模式；换回", async () => {
    expect((await 行("编造订单甲")).可开票金额).toBe(870);
    expect(await 读算法包([项目])).toBeUndefined();
    const id = await 加();
    expect((await 存值(销售, id, 50)).ok).toBe(true);
    expect((await 行("编造订单甲")).可开票金额).toBe(870);
    expect((await 以(管理, () => 存算法设置(管理, { 模式: "算法", 勾的字段: [id] }, 固定))).ok).toBe(true);
    expect((await 行("编造订单甲")).可开票金额).toBe(820);
    expect((await 行("编造订单乙")).可开票金额).toBe(1000);
    await 以(管理, () => 存算法设置(管理, { 模式: "合同金额", 勾的字段: [id] }, 固定));
    expect((await 行("编造订单甲")).可开票金额).toBe(1000);
    await 以(管理, () => 存算法设置(管理, { 模式: "算法", 居间费: false, 其他费用: true, 勾的字段: [] }, 固定));
    expect((await 行("编造订单甲")).可开票金额).toBe(970);
  });
  it("批量取：一批项目只查一次值表", async () => {
    const id = await 加();
    await 以(管理, () => 存算法设置(管理, { 模式: "算法", 勾的字段: [id] }, 固定));
    await 存值(销售, id, 10);
    let 次 = 0;
    const 数库 = { setting: prisma.setting, entCustomFeeField: prisma.entCustomFeeField, entProjectFeeValue: { findMany: (...a: Parameters<typeof prisma.entProjectFeeValue.findMany>) => { 次 += 1; return prisma.entProjectFeeValue.findMany(...a); } } } as unknown as Parameters<typeof 读算法包>[1];
    const 包 = await 读算法包([项目, 项目二], 数库);
    expect(次).toBe(1);
    expect(包!.值of(项目)).toEqual([{ 字段Id: id, 金额: 10, 币种: "CNY" }]);
  });
  it("币种不同：不减、行里标 1 项", async () => {
    const id = await 加();
    await 以(管理, () => 存算法设置(管理, { 模式: "算法", 勾的字段: [id] }, 固定));
    await 存值(销售, id, 9, 项目, "USD");
    const r = await 行("编造订单甲");
    expect(r.可开票金额).toBe(870);
    expect(r.费用币种不同).toBe(1);
  });
});

describe("设置：谁能改、必填、校验", () => {
  it("销售直接调服务端被拦；总管理能加；可填角色不选存不了；不认经理等非业务角色；重名拦", async () => {
    expect((await 以(销售, () => 加费用字段(销售, { name: "物流费用", fillRoles: ["sales"] }, 固定))).ok).toBe(false);
    expect((await 以(销售, () => 存算法设置(销售, { 模式: "合同金额", 勾的字段: [] }, 固定))).ok).toBe(false);
    expect(await 以(管理, () => 加费用字段(管理, { name: "物流费用", fillRoles: [] }, 固定))).toEqual({ ok: false, error: "请选择至少一个可填人员角色" });
    expect((await 以(管理, () => 加费用字段(管理, { name: "物流费用", fillRoles: ["经理"] }, 固定))).ok).toBe(false);
    expect((await 以(管理, () => 加费用字段(管理, { name: "居间费", fillRoles: ["sales"] }, 固定))).ok).toBe(false);
    const id = await 加();
    expect((await 以(管理, () => 加费用字段(管理, { name: "物流费用", fillRoles: ["sales"] }, 固定))).ok).toBe(false);
    expect((await 以(管理, () => 改费用字段(管理, id, { fillRoles: [] }, 固定))).ok).toBe(false);
    expect((await 以(管理, () => 改费用字段(管理, id, { name: "运输费" }, 固定))).ok).toBe(true);
    const 二 = await 加("保险费");
    expect((await 以(管理, () => 排序费用字段(管理, [二, id], 固定))).ok).toBe(true);
    expect((await prisma.entCustomFeeField.findUnique({ where: { id: 二 } }))!.sortOrder).toBe(1);
  });
  it("写操作日志：加、改、设置各一条", async () => {
    const id = await 加();
    await 以(管理, () => 存算法设置(管理, { 模式: "算法", 勾的字段: [id] }, 固定));
    const 日志 = await prisma.auditLog.findMany({ where: { entity: "Setting" } });
    expect(日志.map((a) => a.entityId).sort()).toEqual([`feeField:${id}`, "feeAlgo"].sort());
  });
});

describe("存取值：谁能填 / 谁能看，直接调服务端也拦", () => {
  it("可填角色才能填；看不到项目的人也拦；值不合法拦", async () => {
    const id = await 加("物流费用", ["director"]);
    expect((await 存值(销售, id, 5)).ok).toBe(false); // 销售不在可填角色
    expect((await 存值(管理, id, 5)).ok).toBe(true);
    expect((await 存值(管理, id, -1)).ok).toBe(false);
    expect((await 存值(管理, id, 5, 项目, "乱码")).ok).toBe(false);
    const id2 = await 加("保险费", ["sales"]);
    expect((await 存值(销售乙, id2, 5)).ok).toBe(false); // 有角色但看不到这个项目的金额
    expect((await 存值(销售, id2, 5)).ok).toBe(true);
  });
  it("看不到的字段返回里就没有；日志按字段可见，看不到的人日志里也没有", async () => {
    const 公开 = await 加("保险费", ["sales"]);
    const 私 = await 加("物流费用", ["director"], ["director"]);
    await 存值(销售, 公开, 7); await 存值(管理, 私, 11);
    const 销 = await 以(销售, () => 读项目费用(销售, 项目));
    expect(销.ok && 销.字段们.map((f) => f.名称)).toEqual(["保险费"]);
    // 不用 toContain("11")：随机字段 Id（如 cmxw1511s0…）里会恰好含「11」而误红；只断言看不到的字段名与金额值不出现
    const 销串 = JSON.stringify(销);
    expect(销串).not.toContain("物流费用");
    expect(销串).not.toContain('"金额":11');
    const 管 = await 以(管理, () => 读项目费用(管理, 项目));
    expect(管.ok && 管.字段们.map((f) => [f.名称, f.金额, f.能填])).toEqual([["保险费", 7, true], ["物流费用", 11, true]]);
    expect((await 以(销售, () => 读费用日志(销售, 项目))).map((a) => a.文)).toEqual([expect.stringContaining("保险费")]);
    expect((await 以(管理, () => 读费用日志(管理, 项目))).length).toBe(2);
    expect((await 以(销售乙, () => 读项目费用(销售乙, 项目))).ok).toBe(false);
    expect(await 以(销售乙, () => 读费用日志(销售乙, 项目))).toEqual([]);
  });
});

describe("停用再启用 / 开关关着", () => {
  it("停用即不减、历史值照旧能看；影响项目数；再启用恢复", async () => {
    const id = await 加();
    await 以(管理, () => 存算法设置(管理, { 模式: "算法", 勾的字段: [id] }, 固定));
    await 存值(销售, id, 50);
    expect(await 停用影响项目数(id)).toBe(1);
    const 停 = await 以(管理, () => 停启费用字段(管理, id, false, 固定));
    expect(停).toEqual({ ok: true, 影响项目数: 1 });
    expect((await 行("编造订单甲")).可开票金额).toBe(870);
    const 看 = await 以(销售, () => 读项目费用(销售, 项目));
    expect(看.ok && 看.字段们).toEqual([expect.objectContaining({ 名称: "物流费用", 启用: false, 金额: 50, 能填: false })]);
    expect((await 存值(销售, id, 60)).ok).toBe(false);
    await 以(管理, () => 停启费用字段(管理, id, true, 固定));
    expect((await 行("编造订单甲")).可开票金额).toBe(820);
  });
  // M-金额-05
  it("财务管理关着：设置、存值被拒，取值空，算法包不出，可开票金额和没这功能时一样", async () => {
    const id = await 加();
    await 以(管理, () => 存算法设置(管理, { 模式: "合同金额", 勾的字段: [id] }, 固定));
    await 存值(销售, id, 50);
    await 开(undefined);
    expect(await 读算法包([项目])).toBeUndefined();
    expect((await 以(管理, () => 加费用字段(管理, { name: "x", fillRoles: ["sales"] }, 固定))).ok).toBe(false);
    expect((await 存值(销售, id, 1)).ok).toBe(false);
    expect(await 以(销售, () => 读项目费用(销售, 项目))).toEqual({ ok: true, 字段们: [] });
    expect((await 行("编造订单甲")).可开票金额).toBe(870);
  });
});

describe("项目合并", () => {
  it("填过自定义费用金额的项目算「有钱」（合并会拦）；只有空值行不算", async () => {
    const id = await 加();
    expect((await 钱(prisma, 项目)).费用).toBe(0);
    await 存值(销售, id, null);
    expect((await 钱(prisma, 项目)).费用).toBe(0);
    await 存值(销售, id, 5);
    expect((await 钱(prisma, 项目)).费用).toBe(1);
  });
});
