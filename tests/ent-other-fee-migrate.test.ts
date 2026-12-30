/**
 * T-0499：「其他费用」标准字段迁成同名自定义金额字段（E-1146 4、E-1147 二.4、E-1149 未反对）。数据都是编的；时钟固定注入。
 * 覆盖：空跑不写、期望数对不上不写、写入后可开票金额不变（开票按金额关 / 开）、同名字段冲突停、列原值不改、
 *       撤回（原样 / 值被改过的跳过 / 设置被改过的不动）、重跑 = 0 条、名单文件 600 且不覆盖。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { mkdtempSync, statSync, rmSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
// 事务里「按新设置重算」靠 读算法包：包一层，让用例能在第二次取（写完之后）时把算法换成别的，模拟「迁移把可开票金额改了」
const 钩 = vi.hoisted(() => ({ 后次改: false, 次数: 0 }));
vi.mock("@/packs/finance/lib/fee-algo", async (原) => {
  const m = await 原<typeof import("@/packs/finance/lib/fee-algo")>();
  return { ...m, 读算法包: async (...a: Parameters<typeof m.读算法包>) => { const r = await m.读算法包(...a); 钩.次数 += 1; return 钩.后次改 && 钩.次数 >= 2 && r ? { ...r, 算法: { ...r.算法, 其他费用: true } } : r; } };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 写能力开关 } from "@/lib/capability-store";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 读开票页 } from "@/packs/finance/lib/invoice-list";
import { 数其他费用, 迁其他费用, 撤回其他费用迁移, 默认可填角色 } from "@/packs/finance/lib/other-fee-migrate";
import { 读已存算法设置, 其他费用已迁出, 刷新其他费用迁出镜像, 可填角色键们 } from "@/packs/finance/lib/fee-algo";
import { 读费用设置 } from "@/packs/finance/lib/fee-settings";
import { 查询表 } from "@/lib/agent/query";
import { 设其他费用已迁出镜像 } from "@/packs/finance/lib/fee-other-mirror";
import { 看已删 } from "@/lib/enterprise/soft-delete-core";
import { 规则 } from "@/lib/enterprise/rules";
import { 字段权限key } from "@/lib/enterprise/field-perm";
import { 存算法设置, 加费用字段 } from "@/packs/finance/lib/fee-fields-admin";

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
afterEach(async () => { 钩.后次改 = false; 钩.次数 = 0; 设其他费用已迁出镜像(false); 开票列表财务.clear(); await 写能力开关("finance-mgmt", undefined); await 写能力开关("invoice-by-amount", undefined); vi.unstubAllEnvs(); invalidateSettingsCache(); rmSync(目录, { recursive: true, force: true }); });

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

  it("开票按金额开着（E-1147）：只写「其他费用: false」、不勾新字段；空跑报会变 0；迁后每个项目可开票金额和迁前一样；新字段和值照写", async () => {
    await 开("invoice-by-amount", true);
    const 数 = await 数其他费用();
    expect(数.可开票会变项目数).toBe(0);
    expect(数.勾新字段).toBe(false);
    const 前 = [(await 开票行("编造订单甲")).可开票金额, (await 开票行("编造订单乙")).可开票金额];
    const r = await 迁其他费用(参数({ apply: true, 期望项目数: 2, 名单路径: path.join(目录, "改前.json") }));
    expect(r.状态).toBe("已写");
    const 字段 = await prisma.entCustomFeeField.findMany();
    expect(字段).toHaveLength(1);
    expect(await prisma.entProjectFeeValue.count()).toBe(2);
    expect(await 读已存算法设置()).toEqual({ 模式: "算法", 居间费: true, 其他费用: false, 勾的字段: [] });
    invalidateSettingsCache();
    expect([(await 开票行("编造订单甲")).可开票金额, (await 开票行("编造订单乙")).可开票金额]).toEqual(前);
    expect(前).toEqual([900, 1000]); // 其他费用本来就不扣；居间费跟财务管理
  });

  it("事务里按新设置用真算法重算，可开票金额变了的项目 > 0：整批回滚（字段、值、设置、标记、名单文件都没留下）", async () => {
    钩.次数 = 0; 钩.后次改 = true; // 写完后的那次取算法，其他费用被改成扣 → 甲（有居间费和其他费用）金额会变
    const 名单 = path.join(目录, "改前.json");
    const r = await 迁其他费用(参数({ apply: true, 期望项目数: 2, 名单路径: 名单 }));
    expect(r.状态).toBe("停");
    if (r.状态 === "停") expect(r.原因.join("；")).toContain("可开票金额会变");
    expect(await prisma.entCustomFeeField.count()).toBe(0);
    expect(await prisma.entProjectFeeValue.count()).toBe(0);
    expect(await 读已存算法设置()).toBeNull();
    expect(await prisma.setting.count({ where: { key: "feeOtherMigrated" } })).toBe(0);
    expect(existsSync(名单)).toBe(false);
  });
});

describe("回收站里的项目（企业版全局软删过滤要绕开）", () => {
  it("已软删、其他费用非 0 的项目：只数计入「其中已软删」、写入迁入新字段、撤回还原", async () => {
    const c = await prisma.customer.findFirstOrThrow();
    const 删 = (await prisma.project.create({ data: { name: "编造订单己", customerId: c.id, ownerId: 管理.id, creatorId: 管理.id, amount: 10, phase: "订单", node: "合同签订", currency: "CNY", contractCurrency: "CNY", contractAmount: 800, otherFee: 9 } })).id;
    await prisma.project.update({ where: { id: 删 }, data: { deletedAt: 固定 } });
    const 数 = await 数其他费用();
    expect(数.项目数).toBe(3);
    expect(数.已删项目数).toBe(1);
    expect(数.项目们.map((p) => p.id)).toContain(删);
    const 名单 = path.join(目录, "删.json");
    const r = await 迁其他费用(参数({ apply: true, 期望项目数: 3, 名单路径: 名单 }));
    expect(r.状态).toBe("已写");
    const 值 = await 看已删(() => prisma.entProjectFeeValue.findMany({ where: { projectId: 删 } }));
    expect(值.map((v) => v.amount)).toEqual([9]);
    expect((await 数其他费用()).项目数).toBe(0);
    const 撤 = await 撤回其他费用迁移({ 名单路径: 名单, 期望行数: 3, apply: true, 现在: 固定, 操作人: { id: 管理.id, name: 管理.name } });
    expect(撤.状态).toBe("已撤");
    expect(await 看已删(() => prisma.entProjectFeeValue.count())).toBe(0);
    expect(await 看已删(() => prisma.project.findUnique({ where: { id: 删 } }))).toMatchObject({ otherFee: 9 });
  });
});

describe("可填角色默认值（口径②）", () => {
  it("字段权限规则关着：全部可填角色；开着：「商机金额」级别为「改」的角色，去管理员和销售教练；不给 --fill-roles 写入就用这份", async () => {
    expect(await 默认可填角色()).toEqual([...可填角色键们]);
    await setSetting(规则.字段权限.key, true);
    await setSetting(字段权限key, { 商机金额: { sales: "看", channel_ops: "看" } });
    invalidateSettingsCache();
    const 角色们 = await 默认可填角色();
    expect(角色们).toContain("sales_mgr");
    expect(角色们).toContain("director");
    for (const 不该有 of ["sales", "channel_ops", "admin", "coach"]) expect(角色们).not.toContain(不该有);
    const r = await 迁其他费用(参数({ apply: true, 期望项目数: 2, 名单路径: path.join(目录, "改前.json"), 可填角色: undefined }));
    expect(r.状态).toBe("已写");
    expect(JSON.parse((await prisma.entCustomFeeField.findFirstOrThrow()).fillRoles)).toEqual(角色们);
  });
});

describe("已迁过再跑：只补值，不动算法设置（口径③）", () => {
  it("迁后有人把设置改成别的、又冒出一个有其他费用的项目：重跑补这一个的值，设置原样不动；撤回这一批也不动设置和标记", async () => {
    const 名单 = path.join(目录, "改前.json");
    expect((await 迁其他费用(参数({ apply: true, 期望项目数: 2, 名单路径: 名单 }))).状态).toBe("已写");
    await 以谁的身份(管理.id, () => 存算法设置(管理, { 模式: "合同金额", 勾的字段: [] }, 固定)); // 合同金额模式：不扣任何费用，补值不会改可开票金额
    const 设后 = await 读已存算法设置();
    const c = await prisma.customer.findFirstOrThrow();
    const 新 = (await prisma.project.create({ data: { name: "编造订单戊", customerId: c.id, ownerId: 管理.id, creatorId: 管理.id, amount: 10, phase: "订单", node: "合同签订", currency: "CNY", contractCurrency: "CNY", contractAmount: 500, otherFee: 7 } })).id;
    const 数 = await 数其他费用();
    expect(数.项目数).toBe(1);
    expect(数.只补值).toBe(true);
    const 二 = path.join(目录, "二.json");
    expect((await 迁其他费用(参数({ apply: true, 期望项目数: 1, 名单路径: 二 }))).状态).toBe("已写");
    expect(await 读已存算法设置()).toEqual(设后);
    expect(await prisma.entProjectFeeValue.count({ where: { projectId: 新 } })).toBe(1);
    const 撤 = await 撤回其他费用迁移({ 名单路径: 二, 期望行数: 1, apply: true, 现在: 固定, 操作人: { id: 管理.id, name: 管理.name } });
    expect(撤.状态).toBe("已撤");
    expect(await 读已存算法设置()).toEqual(设后);
    invalidateSettingsCache();
    expect(await 其他费用已迁出()).toBe(true);
  });
});

describe("已迁出只看标记（口径④）", () => {
  it("设置里手动取消「其他费用」勾、没迁过：不算迁出，设置页卡照旧摆这个勾；迁后设置页卡不摆", async () => {
    await 以谁的身份(管理.id, () => 存算法设置(管理, { 模式: "算法", 居间费: true, 其他费用: false, 勾的字段: [] }, 固定));
    invalidateSettingsCache();
    expect(await 其他费用已迁出()).toBe(false);
    expect((await 读费用设置())!.其他费用已迁出).toBe(false);
    await prisma.setting.deleteMany({ where: { key: "feeAlgo" } });
    invalidateSettingsCache();
    await 迁其他费用(参数({ apply: true, 期望项目数: 2, 名单路径: path.join(目录, "改前.json") }));
    expect((await 读费用设置())!.其他费用已迁出).toBe(true);
  });

  it("AI 查询的项目表：没迁 = 有「其他费用」列；迁后（刷新镜像）= 没有，和页面同数；撤回后又有", async () => {
    await 刷新其他费用迁出镜像();
    expect(Object.keys(查询表("项目").字段)).toContain("其他费用");
    const 名单 = path.join(目录, "改前.json");
    await 迁其他费用(参数({ apply: true, 期望项目数: 2, 名单路径: 名单 }));
    await 刷新其他费用迁出镜像();
    expect(Object.keys(查询表("项目").字段)).not.toContain("其他费用");
    await 撤回其他费用迁移({ 名单路径: 名单, 期望行数: 2, apply: true, 现在: 固定, 操作人: { id: 管理.id, name: 管理.name } });
    await 刷新其他费用迁出镜像();
    expect(Object.keys(查询表("项目").字段)).toContain("其他费用");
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
