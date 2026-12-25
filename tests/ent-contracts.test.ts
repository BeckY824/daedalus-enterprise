/**
 * 金额第二刀 A 单：加表加列的迁移 + 一个项目多份合同（后端和取数）。
 *   一、迁移与 schema：只加不删、全部可空或有默认值
 *   二、纯计算：合计、币种不相加、作废不计、没有合同行退回项目上那一格、规整
 *   三、开关：默认关；随财务管理，两个都开才开
 *   四、对拍：关着时读合同金额的入口数字和改前一分不差、不查库；开着有行取合计、没行取项目那一格
 *   五、权限：负责人、系统管理员、财务能写；市场管理 / 渠道运营看不到；只读只读；服务端判
 *   六、合并、删除恢复、汇率缓存表、带入函数和只读计数
 * 测试数据都是编的；不依赖今天的日期。
 */
import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键, 权限组织 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 合计合同, 规整合同, 取项目合同金额, type 合同行 } from "@/lib/project/contracts";
import { 多合同开着 } from "@/lib/project/contracts-switch";
import {
  改写合同列, 合同金额们of, 列合同, 建合同, 改合同, 作废合同, 能写合同, 能看合同, 带入计数, 带入现有单合同, 多合同关着话, 不能写合同话,
} from "@/lib/project/contracts-db";
import { 阶段和钱拦, 钱 } from "@/lib/enterprise/project-merge";
import { 看已删 } from "@/lib/enterprise/soft-delete-core";
import { dbFxCache, 汇率缓存键 } from "@/lib/project/fx-cache-db";

const ROOT = path.resolve(__dirname, "..");
type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 销售: 人, 别的销售: 人, 销管: 人, 财务: 人, 只读: 人, 教练: 人, 市管: 人, 渠运: 人;
let 项目id = "";

const 造人 = async (key: string, name: string, role: string, bizRole: string | null): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  if (bizRole) await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 开 = async (财务管理: boolean, 多合同: boolean) => { await 写能力开关("finance-mgmt", 财务管理); await 写能力开关("multi-contract", 多合同); };

const 行 = (kind: string, amount: number, currency = "CNY", status = "生效", id = `c${Math.abs(amount)}${kind}${currency}${status}`): 合同行 => ({ id, contractNo: null, kind, amount, currency, status });

describe("一、迁移与 schema：只加不删", () => {
  const 迁移们 = ["project-contract", "project-invoice", "payment-fx-cols", "fx-rate", "attachment-proof-cols"];
  const 文件 = (名: string) => { const f = fs.readdirSync(path.join(ROOT, "migrations")).filter((x) => x.endsWith(`-ent-${名}.sql`)); expect(f, 名).toHaveLength(1); return f[0]; };
  const 句们 = (名: string) => fs.readFileSync(path.join(ROOT, "migrations", 文件(名)), "utf8").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("--"));
  it("五个迁移文件：号接在现有最大号后面、不重号；非注释行没有 UPDATE / DELETE / DROP，没有日历日期", () => {
    const 全部 = fs.readdirSync(path.join(ROOT, "migrations")).filter((x) => /^\d{14}-/.test(x)).sort();
    const 号们 = 迁移们.map((n) => 文件(n).slice(0, 14));
    expect(new Set(号们).size).toBe(号们.length);
    for (const 号 of 号们) expect(全部.filter((x) => x.startsWith(号))).toHaveLength(1);
    for (const n of 迁移们) for (const l of 句们(n)) { expect(l.replace(/ON (DELETE|UPDATE) (CASCADE|SET NULL)/g, ""), n).not.toMatch(/\b(UPDATE|DELETE|DROP|INSERT)\b/i); expect(l, n).not.toMatch(/20\d\d-\d\d-\d\d/); }
  });
  it("回款加列：只有 ADD COLUMN，全部可空或有默认值；附件两列可空", () => {
    for (const n of ["payment-fx-cols", "attachment-proof-cols"]) for (const l of 句们(n).filter((x) => x.startsWith("ALTER"))) {
      expect(l).toMatch(/^ALTER TABLE "(EntProjectPayment|Attachment)" ADD COLUMN "\w+" (REAL|TEXT|DATETIME|BOOLEAN)( NOT NULL DEFAULT false)?;$/);
    }
    expect(句们("payment-fx-cols").filter((x) => x.startsWith("ALTER"))).toHaveLength(7);
  });
  it("新表全是 IF NOT EXISTS；汇率缓存币种 + 日唯一；发票金额可空；合同金额不可空", () => {
    for (const n of ["project-contract", "project-invoice", "fx-rate"]) for (const l of 句们(n).filter((x) => /^CREATE (TABLE|UNIQUE INDEX|INDEX)/.test(x))) expect(l).toMatch(/IF NOT EXISTS/);
    expect(句们("fx-rate").join("\n")).toMatch(/UNIQUE INDEX IF NOT EXISTS "EntFxRate_currency_day_key" ON "EntFxRate"\("currency", "day"\)/);
    expect(句们("project-invoice").join("\n")).toMatch(/"amount" REAL,/);
    expect(句们("project-contract").join("\n")).toMatch(/"amount" REAL NOT NULL/);
  });
  it("库里真有这些表和列；老回款行读出来新列全是空 / 默认", async () => {
    await resetDb();
    for (const t of ["EntProjectContract", "EntProjectInvoice", "EntFxRate"]) expect(((await prisma.$queryRawUnsafe(`PRAGMA table_info("${t}")`)) as unknown[]).length, t).toBeGreaterThan(3);
    const 列 = (await prisma.$queryRawUnsafe(`PRAGMA table_info("EntProjectPayment")`)) as { name: string; notnull: number }[];
    for (const c of ["fxRate", "fxRateDay", "fxSource", "fxManual", "fxManualReason", "confirmedById", "confirmedAt"]) expect(列.some((x) => x.name === c), c).toBe(true);
    const 附 = (await prisma.$queryRawUnsafe(`PRAGMA table_info("Attachment")`)) as { name: string; notnull: number }[];
    for (const c of ["paymentId", "invoiceId"]) expect(Number(附.find((x) => x.name === c)?.notnull), c).toBe(0);
    const u = await prisma.user.create({ data: { email: "m0@t", name: "甲", title: "", role: "ADMIN", password: "x" } });
    const cu = await prisma.customer.create({ data: { name: "编造客户", phone: "13900000003", salesOwnerId: u.id } });
    const p = await prisma.project.create({ data: { name: "老回款", customerId: cu.id, ownerId: u.id, creatorId: u.id, phase: "订单", node: "生产备货", amount: 5 } });
    const 笔 = await prisma.entProjectPayment.create({ data: { projectId: p.id, paidAt: new Date(1_900_000_000_000), currency: "USD", amount: 10 } });
    expect(笔).toMatchObject({ fxRate: null, fxRateDay: null, fxSource: null, fxManual: false, fxManualReason: null, confirmedById: null, confirmedAt: null });
    const 票 = await prisma.entProjectInvoice.create({ data: { projectId: p.id, currency: "CNY" } });
    expect(票.amount).toBeNull();
  });
});

describe("二、纯计算", () => {
  const 项目 = { contractAmount: 100, contractCurrency: "CNY", currency: "CNY" };
  it("主合同 + 补充协议增减额（可负）；作废不计", () => {
    const r = 合计合同([行("主合同", 1000), 行("补充协议", 200), 行("补充协议", -50), 行("补充协议", 9999, "CNY", "作废")], 项目);
    expect(r).toMatchObject({ 数: 1150, 币种: "CNY", 多币种: false, 来源: "合同表", 生效份数: 3, 作废份数: 1 });
  });
  it("币种不同不相加：分币种合计，多币种标明，主币种取最早一份生效的", () => {
    const r = 合计合同([行("主合同", 1000, "USD"), 行("主合同", 500, "CNY")], 项目);
    expect(r.多币种).toBe(true);
    expect(r.币种).toBe("USD");
    expect(r.数).toBe(1000);
    expect(r.分币种).toEqual([{ 币种: "USD", 数: 1000 }, { 币种: "CNY", 数: 500 }]);
  });
  it("没有任何合同行：退回项目上那一格（和关着时一样）；全部作废 = 0、来源合同表", () => {
    expect(合计合同([], 项目)).toEqual(取项目合同金额(项目));
    expect(合计合同([], 项目)).toMatchObject({ 数: 100, 币种: "CNY", 来源: "项目" });
    expect(合计合同([], { contractAmount: null, contractCurrency: null, currency: "CNY" })).toMatchObject({ 数: null, 币种: null });
    expect(合计合同([行("主合同", 300, "CNY", "作废")], 项目)).toMatchObject({ 数: 0, 来源: "合同表", 生效份数: 0, 作废份数: 1 });
  });
  it("两位小数；规整：类型、金额（主合同 > 0、补充协议可负、都不能 0）、币种、合同号", () => {
    expect(合计合同([行("主合同", 0.1), 行("补充协议", 0.2)], 项目).数).toBe(0.3);
    expect(规整合同({ amount: 5, currency: "CNY" })).toEqual({ contractNo: null, kind: "主合同", amount: 5, currency: "CNY" });
    expect(规整合同({ kind: "补充协议", amount: -5.456, currency: "USD", contractNo: " A-1 " })).toEqual({ contractNo: "A-1", kind: "补充协议", amount: -5.46, currency: "USD" });
    for (const x of [{ kind: "别的", amount: 1, currency: "CNY" }, { amount: 0, currency: "CNY" }, { kind: "补充协议", amount: 0, currency: "CNY" }, { amount: -1, currency: "CNY" }, { amount: Number.NaN, currency: "CNY" }, { amount: 1, currency: "ZZ" }, { amount: 1, currency: "CNY", contractNo: "x".repeat(61) }, null]) {
      expect(规整合同(x), JSON.stringify(x)).toHaveProperty("error");
    }
  });
});

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  清能力缓存();
  vi.stubEnv("CRM_ENTERPRISE", "1");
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
afterEach(() => { 开票列表财务.delete(财务.id); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });

describe("三、开关：默认关；随财务管理", () => {
  it("没设 = 关；只开多合同（财务管理关着）= 关；两个都开 = 开；拨回 = 关", async () => {
    expect(多合同开着()).toBe(false);
    await 开(false, true); expect(多合同开着()).toBe(false);
    await 开(true, false); expect(多合同开着()).toBe(false);
    await 开(true, true); expect(多合同开着()).toBe(true);
    await 开(true, false); expect(多合同开着()).toBe(false);
  });
  it("关着时写函数、列合同第一句就拒（话一样），库里一行不动", async () => {
    await 开(true, false);
    expect(await 以(销售, () => 建合同({ ...销售 }, 项目id, { amount: 5, currency: "CNY" }))).toEqual({ ok: false, error: 多合同关着话 });
    expect(await 以(销售, () => 列合同(销售, 项目id))).toEqual({ ok: false, error: 多合同关着话 });
    expect(await prisma.entProjectContract.count()).toBe(0);
  });
});

describe("四、对拍：关着一分不差；开着有行取合计、没行取项目那一格", () => {
  const 项目行 = async () => (await prisma.project.findMany({ select: { id: true, contractAmount: true, contractCurrency: true, currency: true } }));
  it("关着：就算合同表里有行，改写合同列原样返回同一个数组引用、不查库、数字不变", async () => {
    await prisma.entProjectContract.create({ data: { projectId: 项目id, amount: 5, currency: "USD" } });
    const 前 = await 项目行();
    const spy = vi.spyOn(prisma.entProjectContract, "findMany");
    expect(await 改写合同列(前)).toBe(前);
    expect((await 合同金额们of(前)).get(项目id)).toEqual(取项目合同金额(前[0]));
    expect(spy).not.toHaveBeenCalled();
    await 开(true, false); // 财务管理开着、多合同关着，同样不读
    expect(await 改写合同列(前)).toBe(前);
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
  it("开着、这个项目没有合同行：数字和关着时逐字段一样（刚打开开关、还没带入时不掉数）", async () => {
    const 前 = await 项目行();
    await 开(true, true);
    expect(await 改写合同列(前)).toEqual(前);
    expect((await 合同金额们of(前)).get(项目id)).toMatchObject({ 数: 120000, 币种: "CNY", 来源: "项目" });
  });
  it("开着、有合同行：取合计（作废不计、币种不同不相加）；别的没有行的项目不受影响", async () => {
    const c2 = await prisma.customer.create({ data: { name: "编造客户二", phone: "13900000002", salesOwnerId: 销售.id } });
    const 另 = await prisma.project.create({ data: { name: "编造订单二", customerId: c2.id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货", amount: 1, currency: "CNY", contractAmount: 777, contractCurrency: "CNY" } });
    await prisma.entProjectContract.createMany({ data: [
      { projectId: 项目id, kind: "主合同", amount: 1000, currency: "CNY", createdAt: new Date(1_900_000_000_000) },
      { projectId: 项目id, kind: "补充协议", amount: -100, currency: "CNY", createdAt: new Date(1_900_000_001_000) },
      { projectId: 项目id, kind: "补充协议", amount: 55, currency: "CNY", status: "作废", createdAt: new Date(1_900_000_002_000) },
      { projectId: 项目id, kind: "主合同", amount: 9, currency: "USD", createdAt: new Date(1_900_000_003_000) },
    ] });
    await 开(true, true);
    const 后 = await 改写合同列(await 项目行());
    expect(后.find((x) => x.id === 项目id)).toMatchObject({ contractAmount: 900, contractCurrency: "CNY" });
    expect(后.find((x) => x.id === 另.id)).toMatchObject({ contractAmount: 777, contractCurrency: "CNY" });
    const m = (await 合同金额们of(await 项目行())).get(项目id)!;
    expect(m).toMatchObject({ 多币种: true, 生效份数: 3, 作废份数: 1 });
    expect(m.分币种).toEqual([{ 币种: "CNY", 数: 900 }, { 币种: "USD", 数: 9 }]);
  });
  it("读合同金额清单里已接的三处文件都经 改写合同列（开着才查、关着原样）", () => {
    for (const f of ["src/app/(app)/projects/[id]/load.ts", "src/lib/project/invoice-list.ts", "src/lib/project/review-extras-db.ts"]) {
      expect(fs.readFileSync(path.join(ROOT, f), "utf8"), f).toMatch(/改写合同列|换合同合计/);
    }
  });
});

describe("五、权限（服务端判）", () => {
  const 查 = async (项目: { ownerId?: string; pooledAt?: Date | null } = {}) => {
    const org = await 权限组织();
    const p = { ownerId: 项目.ownerId ?? 销售.id, creatorId: 销售.id, pooledAt: 项目.pooledAt ?? null };
    return Object.fromEntries([["管", 管], ["负责人", 销售], ["别的销售", 别的销售], ["销管", 销管], ["财务", 财务], ["只读", 只读], ["教练", 教练], ["市管", 市管], ["渠运", 渠运]].map(([k, u]) => [k as string, [能看合同(u as 人, org, p), 能写合同(u as 人, org, p)]]));
  };
  it("角色表：负责人、系统管理员、财务能写；别的销售、销管（非负责人）、只读、教练只读或看不到；市管 / 渠运看不到", async () => {
    expect(await 查()).toEqual({
      管: [true, true], 负责人: [true, true], 别的销售: [true, false], 销管: [true, false], 财务: [true, true],
      只读: [true, false], 教练: [true, false], 市管: [false, false], 渠运: [false, false],
    });
  });
  it("公海里的项目：谁都不能写（先领取）；市管 / 渠运、别的人也看不到金额遮的那些", async () => {
    const r = await 查({ pooledAt: new Date(1_900_000_000_000) });
    for (const [k, v] of Object.entries(r)) expect(v[1], k).toBe(false);
    expect(r.市管[0]).toBe(false);
    expect(r.渠运[0]).toBe(false);
  });
  it("写函数：有权限的写成功并留痕；没权限的拒、库里不动、没留痕", async () => {
    await 开(true, true);
    for (const u of [别的销售, 销管, 只读, 教练, 市管, 渠运]) {
      expect(await 以(u, () => 建合同(u, 项目id, { amount: 5, currency: "CNY" })), u.name).toMatchObject({ ok: false });
    }
    expect(await prisma.entProjectContract.count()).toBe(0);
    expect(await prisma.auditLog.count({ where: { action: { startsWith: "contract-" } } })).toBe(0);
    const a = await 以(销售, () => 建合同(销售, 项目id, { contractNo: "H-1", amount: 1000, currency: "CNY" }));
    expect(a).toMatchObject({ ok: true, 合计: { 数: 1000 } });
    const b = await 以(财务, () => 建合同(财务, 项目id, { kind: "补充协议", amount: -200, currency: "CNY" }));
    expect(b).toMatchObject({ ok: true, 合计: { 数: 800 } }); // 财务业务角色是只读管理员，靠 合同写 放行
    const c = await 以(管, () => 建合同(管, 项目id, { kind: "补充协议", amount: 50, currency: "CNY" }));
    expect(c).toMatchObject({ ok: true, 合计: { 数: 850 } });
    expect(await prisma.auditLog.count({ where: { action: "contract-create" } })).toBe(3);
  });
  it("财务写合同只放 EntProjectContract 这一张表：包在外面写别的表照样被拦（不扩权）", async () => {
    await 开(true, true);
    await expect(以(财务, () => prisma.project.update({ where: { id: 项目id }, data: { name: "改名" } }))).rejects.toThrow();
  });
  it("改、作废：只有能写的人；作废的不能改；作废不计入合计；重复作废不重复留痕；看合同的人（含只读）能列", async () => {
    await 开(true, true);
    const a = await 以(销售, () => 建合同(销售, 项目id, { amount: 1000, currency: "CNY" }));
    const b = await 以(销售, () => 建合同(销售, 项目id, { kind: "补充协议", amount: 300, currency: "CNY" }));
    if (!a.ok || !b.ok) throw new Error("建失败");
    expect(await 以(别的销售, () => 改合同(别的销售, a.id, { amount: 1, currency: "CNY" }))).toEqual({ ok: false, error: 不能写合同话 });
    expect(await 以(只读, () => 作废合同(只读, b.id))).toEqual({ ok: false, error: 不能写合同话 });
    expect(await 以(销售, () => 改合同(销售, a.id, { amount: 2000, currency: "CNY" }))).toMatchObject({ ok: true, 合计: { 数: 2300 } });
    expect(await 以(财务, () => 作废合同(财务, b.id))).toMatchObject({ ok: true, 合计: { 数: 2000 } });
    expect(await 以(财务, () => 作废合同(财务, b.id))).toMatchObject({ ok: true, 合计: { 数: 2000 } });
    expect(await prisma.auditLog.count({ where: { action: "contract-void" } })).toBe(1);
    expect(await 以(销售, () => 改合同(销售, b.id, { kind: "补充协议", amount: 1, currency: "CNY" }))).toEqual({ ok: false, error: "作废的合同不能改" });
    const 列 = await 以(只读, () => 列合同(只读, 项目id));
    expect(列).toMatchObject({ ok: true, 合计: { 数: 2000 } });
    // 市管 / 渠运看不到：连这个项目本身都不在他们的读范围里（说「不在了」），读范围里的（自己负责的）由 能看合同 挡（上面角色表）
    expect(await 以(市管, () => 列合同(市管, 项目id))).toMatchObject({ ok: false });
    expect(await 以(渠运, () => 列合同(渠运, 项目id))).toMatchObject({ ok: false });
  });
  it("静态：写函数第一句开关、再视图写拦、再事务里判身份（顺序不能颠倒）", () => {
    const 文 = fs.readFileSync(path.join(ROOT, "src/lib/project/contracts-db.ts"), "utf8");
    const 体 = 文.slice(文.indexOf("async function 开头"), 文.indexOf("const 项目选"));
    expect(体.indexOf("多合同开着()")).toBeGreaterThan(-1);
    expect(体.indexOf("多合同开着()")).toBeLessThan(体.indexOf("视图写拦"));
  });
});

describe("六、合并、删除恢复、带入、汇率缓存表", () => {
  it("合并：录过合同 / 发票的项目同回款一样拦（不看开关）；没录的不拦", async () => {
    const p = { name: "甲", phase: "线索" };
    expect(阶段和钱拦(p, "并掉", { 回款: 0, 提成: 0 })).toEqual([]);
    expect(阶段和钱拦(p, "并掉", { 回款: 0, 提成: 0, 合同: 0, 发票: 0 })).toEqual([]);
    expect(阶段和钱拦(p, "并掉", { 回款: 0, 提成: 0, 合同: 1 }).join()).toMatch(/有合同记录/);
    expect(阶段和钱拦(p, "留下", { 回款: 0, 提成: 0, 发票: 2 }).join()).toMatch(/有发票记录/);
    expect(await 钱(prisma, 项目id)).toEqual({ 回款: 0, 提成: 0, 合同: 0, 发票: 0, 费用: 0 });
    await prisma.entProjectContract.create({ data: { projectId: 项目id, amount: 5, currency: "CNY" } });
    await prisma.entProjectInvoice.create({ data: { projectId: 项目id, currency: "CNY" } });
    expect(await 钱(prisma, 项目id)).toEqual({ 回款: 0, 提成: 0, 合同: 1, 发票: 1, 费用: 0 });
  });
  it("删除恢复：软删项目时合同、发票留着，恢复后还在、合计不变；真删（级联）一起没", async () => {
    await 开(true, true);
    await prisma.entProjectContract.create({ data: { projectId: 项目id, amount: 500, currency: "CNY" } });
    await prisma.entProjectInvoice.create({ data: { projectId: 项目id, currency: "CNY", amount: 3 } });
    await prisma.project.update({ where: { id: 项目id }, data: { deletedAt: new Date(1_900_000_000_000) } });
    // 软删期间默认查询按父项目的 deletedAt 把子表一起藏起来（看已删 才看得到）：行还在，没丢
    expect(await prisma.entProjectContract.count({ where: { projectId: 项目id } })).toBe(0);
    expect(await 看已删(() => prisma.entProjectContract.count({ where: { projectId: 项目id } }))).toBe(1);
    expect(await 看已删(() => prisma.entProjectInvoice.count({ where: { projectId: 项目id } }))).toBe(1);
    await 看已删(() => prisma.project.update({ where: { id: 项目id }, data: { deletedAt: null } }));
    expect(await prisma.entProjectContract.count({ where: { projectId: 项目id } })).toBe(1);
    const 行 = await prisma.project.findMany({ select: { id: true, contractAmount: true, contractCurrency: true, currency: true } });
    expect((await 合同金额们of(行)).get(项目id)).toMatchObject({ 数: 500, 来源: "合同表" });
    await prisma.project.delete({ where: { id: 项目id } });
    expect(await prisma.entProjectContract.count()).toBe(0);
    expect(await prisma.entProjectInvoice.count()).toBe(0);
  });
  it("带入：只读计数不写库；带入函数只有开着的系统管理员能跑、只带有金额且没有合同行的、重复跑不多写；没有任何自动调用", async () => {
    const c2 = await prisma.customer.create({ data: { name: "编造客户二", phone: "13900000002", salesOwnerId: 销售.id } });
    await prisma.project.create({ data: { name: "无合同金额", customerId: c2.id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货", amount: 1, currency: "CNY" } });
    expect(await 带入计数()).toEqual({ 可带入项目数: 1, 已有合同行项目数: 0 });
    expect(await prisma.entProjectContract.count()).toBe(0);
    expect(await 以(管, () => 带入现有单合同(管))).toEqual({ ok: false, error: 多合同关着话 });
    await 开(true, true);
    expect(await 以(销售, () => 带入现有单合同(销售))).toMatchObject({ ok: false });
    expect(await prisma.entProjectContract.count()).toBe(0);
    const r = await 以(管, () => 带入现有单合同(管));
    expect(r).toMatchObject({ ok: true, 写了: 1, 创建的项目ids: [项目id] });
    expect(await prisma.entProjectContract.findFirst({ where: { projectId: 项目id } })).toMatchObject({ kind: "主合同", amount: 120000, currency: "CNY", status: "生效", createdById: 管.id });
    expect(await 以(管, () => 带入现有单合同(管))).toMatchObject({ ok: true, 写了: 0 });
    expect(await 带入计数()).toEqual({ 可带入项目数: 0, 已有合同行项目数: 1 });
    // 没有任何自动调用：src 里除了定义文件和本测试，没人 import 带入现有单合同
    const 谁用 = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => d.isDirectory() ? 谁用(path.join(dir, d.name)) : /\.(ts|tsx)$/.test(d.name) && fs.readFileSync(path.join(dir, d.name), "utf8").includes("带入现有单合同(") ? [path.join(dir, d.name)] : []);
    expect(谁用(path.join(ROOT, "src")).map((f) => path.relative(ROOT, f))).toEqual(["src/lib/project/contracts-db.ts"]);
  });
  it("汇率缓存表：币种 + 日唯一、只增不改；get / set 和 FxCache 接口同形", async () => {
    const 缓 = dbFxCache();
    const k = 汇率缓存键("USD", "2000-01-03");
    expect(await 缓.get(k)).toBeUndefined();
    await 缓.set(k, { rate: 7.1, rateDate: "2000-01-01", source: "测试源" });
    await 缓.set(k, { rate: 9.9, rateDate: "2000-01-02", source: "后来的" });
    expect(await 缓.get(k)).toEqual({ rate: 7.1, rateDate: "2000-01-01", source: "测试源" });
    await 缓.set(汇率缓存键("USD", "2000-01-04"), { rate: 0, rateDate: "2000-01-04", source: "x" });
    await 缓.set("坏键", { rate: 1, rateDate: "2000-01-04", source: "x" });
    expect(await prisma.entFxRate.count()).toBe(1);
    await expect(prisma.entFxRate.create({ data: { currency: "USD", day: "2000-01-03", rate: 1, rateDay: "x", source: "x" } })).rejects.toThrow();
  });
});

describe("减款只收合同里已有的币种", () => {
  const 混话 = "减少的金额要用合同里的币种填。按别的币种谈的，先折成合同币种再填";
  const 行们 = () => prisma.entProjectContract.findMany({ orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
  const 建 = async (amount: number, currency: string, kind = "补充协议") => { const r = await 以(销售, () => 建合同(销售, 项目id, { kind, amount, currency })); expect(r).toMatchObject({ ok: true }); return (r as { id: string }).id; };
  beforeEach(async () => { await 开(true, true); });
  it("1000 元的合同：录减 80 美元、把人民币减款改成美元都拒，合同行不变", async () => {
    await 建(1000, "CNY", "主合同");
    const 前 = await 行们();
    expect(await 以(销售, () => 建合同(销售, 项目id, { kind: "补充协议", amount: -80, currency: "USD" }))).toEqual({ ok: false, error: 混话 });
    expect(await 行们()).toEqual(前);
    const 减 = await 建(-80, "CNY");
    const 中 = await 行们();
    expect(await 以(销售, () => 改合同(销售, 减, { kind: "补充协议", amount: -80, currency: "USD" }))).toEqual({ ok: false, error: 混话 });
    expect(await 行们()).toEqual(中);
  });
  it("作废掉正数那份只剩别币种减款：拒；先作废减款再作废它：成", async () => {
    await 建(1000, "CNY", "主合同");
    const 加 = await 建(500, "USD");
    const 减 = await 建(-80, "USD");
    expect(await 以(销售, () => 作废合同(销售, 加))).toEqual({ ok: false, error: 混话 });
    expect((await 行们()).map((c) => c.status)).toEqual(["生效", "生效", "生效"]);
    expect(await 以(销售, () => 作废合同(销售, 减))).toMatchObject({ ok: true });
    expect(await 以(销售, () => 作废合同(销售, 加))).toMatchObject({ ok: true });
  });
});
