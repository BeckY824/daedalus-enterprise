/**
 * T-0499：「其他费用」标准字段迁成同名自定义金额字段（E-1146 4、E-1147 二.4、E-1149 未反对）。数据都是编的；时钟固定注入。
 * 覆盖：空跑不写、期望数对不上不写、写入后可开票金额不变（开票按金额关 / 开）、同名字段冲突停、列原值不改、
 *       撤回（原样 / 值被改过的跳过 / 设置被改过的不动）、重跑 = 0 条、名单文件 600 且不覆盖。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { mkdtempSync, statSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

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
import { 读开票页 } from "@/lib/project/invoice-list";
import { 数其他费用, 迁其他费用, 撤回其他费用迁移 } from "@/lib/project/other-fee-migrate";
import { 读已存算法设置, 其他费用已迁出 } from "@/lib/project/fee-algo";
import { 存算法设置, 加费用字段 } from "@/lib/project/fee-fields-admin";

const 固定 = new Date(1_700_000_000_000);
let 管理: { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 财务: typeof 管理;
let 目录: string;
let 甲: string, 乙: string, 丙: string, 零: string;
const 开 = async (键: string, 值: boolean | undefined) => { await 写能力开关(键, 值); invalidateSettingsCache(); };
const 造人 = async (key: string, role: string, biz: string) => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: key, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole: biz, line: null, deptId: null } });
  return { id: u.id, name: key, email: `${key}@x`, role, title: "", avatar: null as null };
};
const 开票行 = async (名: string) => {
  const r = await 以谁的身份(财务.id, () => 读开票页(财务, { pageSize: 100 }));
  if (!r.ok) throw new Error("应该放行");
  return r.行.find((x) => x.订单号 === 名)!;
};
const 参数 = (o: Record<string, unknown> = {}) => ({ 现在: 固定, 操作人: { id: 管理.id, name: 管理.name }, 可填角色: ["finance_roster", "sales"], ...o });

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  目录 = mkdtempSync(path.join(tmpdir(), "t0499-"));
  管理 = await 造人("adm", "ADMIN", "director");
  财务 = await 造人("fin", "SALES", "sales");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(可标已开票键, [财务.id]);
  const c = await prisma.customer.create({ data: { name: "编造客户一", phone: "13900000001", salesOwnerId: 管理.id } });
  const 造 = async (name: string, data: Record<string, unknown>) => (await prisma.project.create({ data: { name, customerId: c.id, ownerId: 管理.id, creatorId: 管理.id, amount: 10, phase: "订单", node: "合同签订", currency: "CNY", contractCurrency: "CNY", contractAmount: 1000, ...data } })).id;
  甲 = await 造("编造订单甲", { brokerFee: 100, otherFee: 30 });
  乙 = await 造("编造订单乙", { otherFee: 12.5, contractCurrency: "USD" });
  丙 = await 造("编造订单丙", { otherFee: 0, brokerFee: 5 });
  零 = await 造("编造订单丁", {});
  await 开("finance-mgmt", true);
  忘掉企业版范围();
});
afterEach(async () => { 开票列表财务.clear(); await 写能力开关("finance-mgmt", undefined); await 写能力开关("invoice-by-amount", undefined); vi.unstubAllEnvs(); invalidateSettingsCache(); rmSync(目录, { recursive: true, force: true }); });

describe("空跑：只数不写", () => {
  it("数出非 0 的项目数、币种按合同币种；0 和空不算；不建字段不写设置", async () => {
    const r = await 数其他费用();
    expect(r.项目数).toBe(2);
    expect(r.币种分布).toEqual({ CNY: 1, USD: 1 });
    expect(await prisma.entCustomFeeField.count()).toBe(0);
    expect(await 读已存算法设置()).toBeNull();
  });
});

describe("写入", () => {
  it("没带 apply / 期望数对不上 / 没给可填角色 / 角色是只读角色：什么都不写", async () => {
    const 名单 = path.join(目录, "改前.json");
    expect((await 迁其他费用(参数({ 名单路径: 名单 }))).状态).toBe("只数");
    const 错数 = await 迁其他费用(参数({ apply: true, 期望项目数: 3, 名单路径: 名单 }));
    expect(错数.状态).toBe("停");
    expect((await 迁其他费用(参数({ apply: true, 期望项目数: 2, 名单路径: 名单, 可填角色: [] }))).状态).toBe("停");
    expect((await 迁其他费用(参数({ apply: true, 期望项目数: 2, 名单路径: 名单, 可填角色: ["coach"] }))).状态).toBe("停");
    expect(await prisma.entCustomFeeField.count()).toBe(0);
    expect(await prisma.entProjectFeeValue.count()).toBe(0);
    expect(await 读已存算法设置()).toBeNull();
  });

  it("写入：建同名字段、值带合同币种、设置里取消其他费用并勾上新字段；列原值不改；可开票金额不变（开票按金额关）", async () => {
    const 前甲 = (await 开票行("编造订单甲")).可开票金额, 前乙 = (await 开票行("编造订单乙")).可开票金额;
    expect(前甲).toBe(870);
    const 名单 = path.join(目录, "改前.json");
    const r = await 迁其他费用(参数({ apply: true, 期望项目数: 2, 名单路径: 名单 }));
    expect(r.状态).toBe("已写");
    const 字段 = await prisma.entCustomFeeField.findMany();
    expect(字段.map((f) => f.name)).toEqual(["其他费用"]);
    expect(字段[0].enabled).toBe(true);
    expect(JSON.parse(字段[0].fillRoles)).toEqual(["finance_roster", "sales"]);
    const 值 = await prisma.entProjectFeeValue.findMany({ orderBy: { amount: "asc" } });
    expect(值.map((v) => [v.projectId, v.amount, v.currency])).toEqual([[乙, 12.5, "USD"], [甲, 30, "CNY"]]);
    const 设 = await 读已存算法设置();
    expect(设).toEqual({ 模式: "算法", 居间费: true, 其他费用: false, 勾的字段: [字段[0].id] });
    // 列原值不改
    expect((await prisma.project.findUnique({ where: { id: 甲 } }))!.otherFee).toBe(30);
    expect((await prisma.project.findUnique({ where: { id: 乙 } }))!.otherFee).toBe(12.5);
    invalidateSettingsCache();
    expect((await 开票行("编造订单甲")).可开票金额).toBe(前甲);
    // 币种不同（乙：合同币种 USD，值也是 USD）不应被当成「币种不同」少减
    expect((await 开票行("编造订单乙")).可开票金额).toBe(前乙);
    expect(statSync(名单).mode & 0o777).toBe(0o600);
    // 留痕：每个项目一条 + 设置一条
    expect(await prisma.auditLog.count({ where: { action: "other-fee-migrate", entity: "Project" } })).toBe(2);
    expect(await prisma.auditLog.count({ where: { action: "other-fee-migrate", entity: "Setting" } })).toBe(1);
  });

  it("重跑 = 0 条（期望写 0 才放行）；名单文件已存在不覆盖", async () => {
    const 名单 = path.join(目录, "改前.json");
    expect((await 迁其他费用(参数({ apply: true, 期望项目数: 2, 名单路径: 名单 }))).状态).toBe("已写");
    const 内容 = readFileSync(名单, "utf8");
    expect((await 迁其他费用(参数({ apply: true, 期望项目数: 2, 名单路径: 名单 }))).状态).toBe("停");
    expect(readFileSync(名单, "utf8")).toBe(内容);
    const 二 = await 迁其他费用(参数({ apply: true, 期望项目数: 0, 名单路径: path.join(目录, "二.json") }));
    expect(二.状态).toBe("已写");
    expect(await prisma.entCustomFeeField.count()).toBe(1);
  });

  it("库里已有同名「其他费用」自定义字段：停，不写", async () => {
    await 以谁的身份(管理.id, () => 加费用字段(管理, { name: "其他费用2", fillRoles: ["sales"] }, 固定));
    await prisma.entCustomFeeField.updateMany({ data: { name: "其他费用" } });
    const r = await 迁其他费用(参数({ apply: true, 期望项目数: 2, 名单路径: path.join(目录, "改前.json") }));
    expect(r.状态).toBe("停");
    expect(await prisma.entProjectFeeValue.count()).toBe(0);
  });

  it("设置已存且模式是合同金额：保持模式，只取消其他费用、勾上新字段（可开票仍是合同金额）", async () => {
    await 以谁的身份(管理.id, () => 存算法设置(管理, { 模式: "合同金额", 勾的字段: [] }, 固定));
    await 迁其他费用(参数({ apply: true, 期望项目数: 2, 名单路径: path.join(目录, "改前.json") }));
    const 设 = (await 读已存算法设置())!;
    expect(设.模式).toBe("合同金额");
    expect(设.其他费用).toBe(false);
    expect(设.勾的字段).toHaveLength(1);
    invalidateSettingsCache();
    expect((await 开票行("编造订单甲")).可开票金额).toBe(1000);
  });

  it("开票按金额开着：迁前其他费用不扣，迁后字段扣——空跑要把「会变的项目数」报出来，期望数对不上不写", async () => {
    await 开("invoice-by-amount", true);
    const 数 = await 数其他费用();
    expect(数.可开票会变项目数).toBe(2);
    const 错 = await 迁其他费用(参数({ apply: true, 期望项目数: 2, 期望可开票会变: 0, 名单路径: path.join(目录, "改前.json") }));
    expect(错.状态).toBe("停");
    expect(await prisma.entCustomFeeField.count()).toBe(0);
  });
});

describe("迁出后不再摆标准字段", () => {
  it("迁前 false；迁后 true（项目详情、设置页据此不摆）；撤回后又 false；财务管理关着一律 false", async () => {
    expect(await 其他费用已迁出()).toBe(false);
    const 名单 = path.join(目录, "改前.json");
    await 迁其他费用(参数({ apply: true, 期望项目数: 2, 名单路径: 名单 }));
    expect(await 其他费用已迁出()).toBe(true);
    await 开("finance-mgmt", false);
    expect(await 其他费用已迁出()).toBe(false);
    await 开("finance-mgmt", true);
    await 撤回其他费用迁移({ 名单路径: 名单, 期望行数: 2, apply: true, 现在: 固定, 操作人: { id: 管理.id, name: 管理.name } });
    expect(await 其他费用已迁出()).toBe(false);
  });
});

describe("撤回", () => {
  it("原样撤回：删迁出的值和字段、设置还原成迁前；列不动", async () => {
    await 以谁的身份(管理.id, () => 存算法设置(管理, { 模式: "算法", 居间费: false, 其他费用: true, 勾的字段: [] }, 固定));
    const 前设 = await 读已存算法设置();
    const 名单 = path.join(目录, "改前.json");
    await 迁其他费用(参数({ apply: true, 期望项目数: 2, 名单路径: 名单 }));
    const r = await 撤回其他费用迁移({ 名单路径: 名单, 期望行数: 2, apply: true, 现在: 固定, 操作人: { id: 管理.id, name: 管理.name } });
    expect(r.状态).toBe("已撤");
    expect(await prisma.entProjectFeeValue.count()).toBe(0);
    expect(await prisma.entCustomFeeField.count()).toBe(0);
    expect(await 读已存算法设置()).toEqual(前设);
    expect((await prisma.project.findUnique({ where: { id: 甲 } }))!.otherFee).toBe(30);
  });

  it("迁后有人改过某个值：那个项目跳过并列出，字段留着；设置被改过：设置不动", async () => {
    const 名单 = path.join(目录, "改前.json");
    await 迁其他费用(参数({ apply: true, 期望项目数: 2, 名单路径: 名单 }));
    await prisma.entProjectFeeValue.updateMany({ where: { projectId: 甲 }, data: { amount: 99 } });
    const 字段 = (await prisma.entCustomFeeField.findFirst())!;
    await 以谁的身份(管理.id, () => 存算法设置(管理, { 模式: "算法", 居间费: true, 其他费用: false, 勾的字段: [字段.id] }, 固定)); // 内容同写入时 = 没变，所以先改成别的
    await 以谁的身份(管理.id, () => 存算法设置(管理, { 模式: "合同金额", 勾的字段: [字段.id] }, 固定));
    const r = await 撤回其他费用迁移({ 名单路径: 名单, 期望行数: 2, apply: true, 现在: 固定, 操作人: { id: 管理.id, name: 管理.name } });
    expect(r.状态).toBe("已撤");
    if (r.状态 !== "已撤") return;
    expect(r.跳过.值被改过).toEqual([甲]);
    expect(r.设置已变没动).toBe(true);
    expect(await prisma.entProjectFeeValue.count()).toBe(1);
    expect(await prisma.entCustomFeeField.count()).toBe(1);
    expect((await 读已存算法设置())!.模式).toBe("合同金额");
  });

  it("名单行数对不上：停，什么都不动", async () => {
    const 名单 = path.join(目录, "改前.json");
    await 迁其他费用(参数({ apply: true, 期望项目数: 2, 名单路径: 名单 }));
    const r = await 撤回其他费用迁移({ 名单路径: 名单, 期望行数: 5, apply: true, 现在: 固定, 操作人: { id: 管理.id, name: 管理.name } });
    expect(r.状态).toBe("停");
    expect(await prisma.entProjectFeeValue.count()).toBe(2);
  });
});
