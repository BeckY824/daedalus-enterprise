/**
 * 1217A-211 项 3–5：可填角色（去掉只读角色、加财务名单、系统管理员总能填）、改算法前的影响数（不数已删的、手改的，币种不同另数）。
 * 数据都是编的；不依赖真实今天（写入动作传固定时钟）。
 */
import { readFileSync } from "node:fs";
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
import { 存算法设置, 加费用字段, 改费用字段, 停启费用字段, 只读角色话 } from "@/packs/finance/lib/fee-fields-admin";
import { 读项目费用, 存项目费用值, 费用值动作, 读可见费用日志页, 费用日志翻页上限 } from "@/packs/finance/lib/fee-values";
import { 算法改动影响, 停用影响 } from "@/packs/finance/lib/fee-impact";
import { 读费用设置 } from "@/packs/finance/lib/fee-settings";

const 固定 = new Date(1_700_000_000_000);
type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
const 造人 = async (key: string, name: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line: null, deptId: null } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => 以谁的身份(u.id, fn);
const 原财务 = [...开票列表财务];
let 管理: 人, 销售: 人, 只读管理: 人, 教练: 人, 财务: 人, 项目: string, 财务项目: string, c: string;
const 造 = async (name: string, owner: string, data: Record<string, unknown> = {}) => (await prisma.project.create({ data: { name, customerId: c, ownerId: owner, creatorId: owner, amount: 10, phase: "订单", node: "合同签订", currency: "CNY", contractCurrency: "CNY", contractAmount: 1000, ...data } })).id;
const 开 = async (值: boolean | undefined) => { await 写能力开关("finance-mgmt", 值); invalidateSettingsCache(); };

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管理 = await 造人("adm", "ADMIN", "ADMIN", "director");
  销售 = await 造人("s1", "测试销售甲", "SALES", "sales");
  只读管理 = await 造人("ro", "测试管理员", "SALES", "admin");
  教练 = await 造人("co", "测试教练", "SALES", "coach");
  财务 = await 造人("fin", "测试财务乙", "SALES", "sales");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(可标已开票键, [财务.id]);
  c = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13900000001", salesOwnerId: 销售.id } })).id;
  项目 = await 造("编造订单甲", 销售.id, { brokerFee: 100, otherFee: 30 });
  财务项目 = await 造("编造订单丙", 财务.id);
  await 开(true);
  忘掉企业版范围();
});
afterEach(async () => { 开票列表财务.clear(); for (const id of 原财务) 开票列表财务.add(id); await 写能力开关("finance-mgmt", undefined); vi.unstubAllEnvs(); invalidateSettingsCache(); });

const 加 = async (fill: string[], 名 = "物流费用") => { const r = await 以(管理, () => 加费用字段(管理, { name: 名, fillRoles: fill }, 固定)); if (!r.ok) throw new Error(r.error); return r.id; };
const 存值 = (谁: 人, 字段: string, 值: unknown, 项 = 项目, 币?: string) => 以(谁, () => 存项目费用值(谁, 项, 字段, 值, 币, 固定));

describe("项 3：可填角色", () => {
  it("管理员、销售教练不能当可填角色（新增、修改都拦，原句）；财务名单能选", async () => {
    for (const k of ["admin", "coach"]) {
      expect(await 以(管理, () => 加费用字段(管理, { name: "物流费用", fillRoles: [k, "sales"] }, 固定))).toEqual({ ok: false, error: 只读角色话 });
    }
    const id = await 加(["finance_roster"]);
    expect(await 以(管理, () => 改费用字段(管理, id, { fillRoles: ["coach"] }, 固定))).toEqual({ ok: false, error: 只读角色话 });
    expect((await 以(管理, () => 改费用字段(管理, id, { fillRoles: ["finance_roster", "sales"] }, 固定))).ok).toBe(true);
    const 设 = await 以(管理, () => 读费用设置());
    expect(设?.填角色选项.map((o) => o.value)).not.toEqual(expect.arrayContaining(["admin"]));
    expect(设?.填角色选项.map((o) => o.value)).not.toContain("coach");
    expect(设?.填角色选项.find((o) => o.value === "finance_roster")?.label).toBe("财务名单");
  });
  it("财务名单：名单里的人能填、别的销售不能；系统管理员不勾也总能填；停用的谁都不能填", async () => {
    const id = await 加(["finance_roster"]);
    expect((await 存值(销售, id, 5)).ok).toBe(false);
    expect((await 存值(财务, id, 5, 财务项目)).ok).toBe(true);
    const 只销 = await 加(["sales"], "保险费");
    expect((await 存值(管理, 只销, 7)).ok).toBe(true);
    const 财读 = await 以(财务, () => 读项目费用(财务, 财务项目));
    expect(财读.ok && 财读.字段们.find((f) => f.字段Id === id)?.能填).toBe(true);
    await 以(管理, () => 停启费用字段(管理, id, false, 固定));
    expect((await 存值(管理, id, 6)).ok).toBe(false);
  });
  it("老设置里已勾的只读角色按没勾处理：这两个角色填不了，设置页读出来带提示；别的角色照旧", async () => {
    const f = await prisma.entCustomFeeField.create({ data: { name: "老字段", sortOrder: 1, fillRoles: JSON.stringify(["admin", "coach", "sales"]) } });
    const 设 = await 以(管理, () => 读费用设置());
    expect(设?.字段们).toEqual([{ id: f.id, name: "老字段", enabled: true, fillRoles: ["sales"], viewRoles: null, 只读已勾: ["admin", "coach"] }]);
    expect((await 存值(只读管理, f.id, 1)).ok).toBe(false);
    expect((await 存值(教练, f.id, 1)).ok).toBe(false);
    expect((await 存值(销售, f.id, 1)).ok).toBe(true);
  });
});

describe("项 4、5：改算法前的影响数", () => {
  it("不数已删的、手改过的；币种不同另数；没变的设置影响 0", async () => {
    const id = await 加(["sales"]);
    const 乙 = await 造("编造订单乙", 销售.id);
    const 删 = await 造("编造订单删", 销售.id, { deletedAt: 固定 });
    const 手 = await 造("编造订单手", 销售.id, { invoiceAmountOverride: 5 });
    const 美 = await 造("编造订单美", 销售.id);
    for (const [p, 币] of [[项目, "CNY"], [乙, "CNY"], [删, "CNY"], [手, "CNY"], [美, "USD"]] as const) await prisma.entProjectFeeValue.create({ data: { fieldId: id, projectId: p, amount: 10, currency: 币 } });
    expect(await 算法改动影响({ 模式: "算法", 勾的字段: [] })).toEqual({ 影响: 0, 币种不同: 0 });
    expect(await 算法改动影响({ 模式: "算法", 勾的字段: [id] })).toEqual({ 影响: 2, 币种不同: 1 });
    // 改成合同金额：项目甲（居间费 + 其他费用）会变，乙和美没有成本项不变；删的、手改的不数
    expect((await 算法改动影响({ 模式: "合同金额", 勾的字段: [] })).影响).toBe(1);
    // 存了之后停用：影响数 = 现在在减的 2 个，不数删的和手改的
    await 以(管理, () => 存算法设置(管理, { 模式: "算法", 勾的字段: [id] }, 固定));
    // 238 甲 2：停用数「改前有、改后没有」的币种不同项目（美元那个，本来就没减）
    expect(await 停用影响(id)).toEqual({ 影响: 2, 币种不同: 1 });
    expect(await 以(管理, () => 停启费用字段(管理, id, false, 固定))).toEqual({ ok: true, 影响项目数: 2 });
  });
});

describe("项 4、7：设置卡的界面", () => {
  const 卡 = readFileSync("src/packs/finance/lib/components/FeeAlgoCard.tsx", "utf8");
  it("谁能看旁有那句小字；保存算法前先问影响（后果框），可填选项用去掉只读角色的那份", () => {
    expect(卡).toContain("看不到的人仍能看到可开票金额总数，只有这一项时能推算出来");
    expect(卡.indexOf("算法影响Action")).toBeLessThan(卡.indexOf("存算法设置Action({ ...现 })"));
    expect(卡).toContain("options={数据.填角色选项}");
    expect(卡).toContain("已按没勾处理");
  });
});

describe("238 甲：审后修", () => {
  it("1 多合同开着：影响数按合同表合计算，项目行上没有合同金额也算得出", async () => {
    await 写能力开关("multi-contract", true); invalidateSettingsCache();
    const 多 = await 造("编造订单多", 销售.id, { contractAmount: null, brokerFee: 100, otherFee: 0 });
    await prisma.entProjectContract.create({ data: { projectId: 多, kind: "主合同", amount: 5000, currency: "CNY" } });
    // 合同金额 5000 → 算法（减居间费 100）：真改完这一个项目的数变了；项目甲（合同 1000）也变，一共 2 个（财务项目没有成本项不变）
    const r = await 算法改动影响({ 模式: "合同金额", 勾的字段: [] });
    expect(r.影响).toBe(2);
    await 写能力开关("multi-contract", undefined);
  });
  it("3 谁能看只选销售管理：系统管理员、财务名单仍能填；停用字段的历史值给系统管理员和财务名单看", async () => {
    const a = await 加(["sales"], "甲费");
    await 以(管理, () => 改费用字段(管理, a, { viewRoles: ["sales_mgr"] }, 固定));
    expect((await 存值(管理, a, 3)).ok).toBe(true);
    const b = await 加(["finance_roster"], "乙费");
    await 以(管理, () => 改费用字段(管理, b, { viewRoles: ["sales_mgr"] }, 固定));
    expect((await 存值(财务, b, 4, 财务项目)).ok).toBe(true);
    expect((await 存值(销售, a, 5)).ok).toBe(true); // 销售本来就能填，能填的人都能看
    const 财读 = await 以(财务, () => 读项目费用(财务, 财务项目));
    expect(财读.ok && 财读.字段们.map((f) => f.字段Id)).toContain(b);
    // 停用后：系统管理员、财务名单照看历史值，普通销售看不到
    await 以(管理, () => 停启费用字段(管理, a, false, 固定));
    const 管读 = await 以(管理, () => 读项目费用(管理, 项目));
    expect(管读.ok && 管读.字段们.find((f) => f.字段Id === a)?.金额).toBe(5);
    const 销读 = await 以(销售, () => 读项目费用(销售, 项目));
    expect(销读.ok && 销读.字段们.map((f) => f.字段Id)).not.toContain(a);
  });
  it("4 再启用一个仍勾着的字段：先数影响，日志写个数", async () => {
    const id = await 加(["sales"]);
    await prisma.entProjectFeeValue.create({ data: { fieldId: id, projectId: 项目, amount: 10, currency: "CNY" } });
    await 以(管理, () => 存算法设置(管理, { 模式: "算法", 勾的字段: [id] }, 固定));
    await 以(管理, () => 停启费用字段(管理, id, false, 固定));
    expect(await 停用影响(id)).toEqual({ 影响: 1, 币种不同: 0 });
    expect(await 以(管理, () => 停启费用字段(管理, id, true, 固定))).toEqual({ ok: true, 影响项目数: 1 });
    const 日志 = await prisma.auditLog.findFirst({ where: { entityId: `feeField:${id}`, summary: { startsWith: "启用" } } });
    expect(日志?.summary).toContain("会改变 1 个项目的可开票金额");
    const 卡 = readFileSync("src/packs/finance/lib/components/FeeAlgoCard.tsx", "utf8");
    expect(卡).toContain("启用费用字段「");
    expect(卡).toContain("能填的人都能看");
  });
  it("5 销售管理看费用日志：往旧翻有页数上限，到上限回「到上限」让界面给加载更早的", async () => {
    const 他 = 销售.id;
    await prisma.auditLog.createMany({ data: Array.from({ length: 费用日志翻页上限 + 5 }, (_, i) => ({ userId: 他, userName: "x", action: 费用值动作, entity: "Project", entityId: 项目, at: new Date(固定.getTime() - i * 1000), summary: "x", detail: "{}" })) });
    const id = await 加(["sales"]);
    void id;
    const r = await 以(管理, () => 读可见费用日志页(管理, ["不在这些日志里的人"], 1));
    expect(r).toEqual({ 行们: [], 到上限: true });
    const 少 = await 以(管理, () => 读可见费用日志页(管理, ["不在这些日志里的人"], 1000));
    expect(少.到上限).toBe(false);
  });
});
