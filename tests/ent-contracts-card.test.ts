/**
 * 金额第二刀 H 单：项目详情「合同」卡 + 项目合同金额那一格只读 + 导入跳过 + 首页 AI 说明。
 *   一、纯函数：排序（作废最后）、补充协议 +/−、合计按币种分行
 *   二、取数 合同卡数据of：关着不查；角色（负责人 / 非负责人 / 财务 / 系统管理员 / 市场管理）；没合同行时只有能写的人看到；结算已确认旗
 *   三、并发：两人同时改，后存的收到「刚有人改过」；作废带原因写进留痕
 *   四、项目合同金额那一格：开着有合同行 = 改项目拦；没合同行、关着照旧
 *   五、导入：开着有合同行跳过这两格并说明；关着、没合同行不跳
 *   六、首页 AI：开着按合同金额分组明说「按项目上登记的」；筛选 / 排序按合计、不加；关着、别的字段不加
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
import { 建合同, 改合同, 作废合同 } from "@/lib/project/contracts-db";
import { 合同卡数据of, 合同格被占话 } from "@/lib/project/contract-card-db";
import { 合同排序, 合同金额字, 合计分行, 刚有人改过话, 合同格有合同话, 结算已确认提示, 生效份数 } from "@/lib/project/contract-card";
import { 合同格没写话 } from "@/lib/enterprise-import/contract-cell-skip";
import { 跳过合同格 } from "@/lib/enterprise-import/contract-cell-skip";
import { 改项目 } from "@/lib/project/db";
import { 校验规格 } from "@/lib/agent/query";
import { 合同金额说明, 合同金额筛选说明 } from "@/lib/agent/query-contract-note";

const ROOT = path.resolve(__dirname, "..");
type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 销售: 人, 别的销售: 人, 财务: 人, 市管: 人;
let 项目id = "";
const 造人 = async (key: string, name: string, role: string, bizRole: string | null): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  if (bizRole) await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 开 = async (财务管理: boolean, 多合同: boolean) => { await 写能力开关("finance-mgmt", 财务管理); await 写能力开关("multi-contract", 多合同); };
const 项目行 = async () => (await prisma.project.findUnique({ where: { id: 项目id }, include: { members: { where: { inviteStatus: "JOINED" }, select: { userId: true } } } }))!;
const 卡 = async (u: 人) => { const p = await 项目行(); return 以(u, async () => 合同卡数据of(u, await 权限组织(), { ...p, 已加入: p.members.map((m) => m.userId) })); };

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  清能力缓存();
  vi.stubEnv("CRM_ENTERPRISE", "1");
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
  const p = await prisma.project.create({ data: { name: "编造订单一", customerId: c.id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货", amount: 100000, currency: "CNY", contractAmount: 120000, contractCurrency: "CNY" } });
  项目id = p.id;
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => { 开票列表财务.delete(财务.id); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });

describe("一、纯函数", () => {
  it("排序：生效的按建的先后在前，作废的灰显排最后", () => {
    const 们 = [
      { id: "a", status: "作废", createdAt: "1" }, { id: "b", status: "生效", createdAt: "3" }, { id: "c", status: "生效", createdAt: "2" }, { id: "d", status: "作废", createdAt: "0" },
    ];
    expect(合同排序(们).map((x) => x.id)).toEqual(["c", "b", "d", "a"]);
  });
  it("金额字：补充协议写 + / −，主合同不带符号，千分位", () => {
    expect(合同金额字({ kind: "补充协议", amount: 1500.5, currency: "CNY" })).toMatch(/^\+ .*1,500\.5/);
    expect(合同金额字({ kind: "补充协议", amount: -300, currency: "CNY" })).toMatch(/^− .*300/);
    expect(合同金额字({ kind: "主合同", amount: 1234567, currency: "CNY" })).toContain("1,234,567");
    expect(合同金额字({ kind: "主合同", amount: 1234567, currency: "CNY" })).not.toMatch(/^[+−]/);
  });
  it("合计按币种分行，作废不计入", () => {
    const 行 = (id: string, amount: number, currency: string, status = "生效") => ({ id, contractNo: null, kind: "主合同", amount, currency, status });
    expect(合计分行([行("1", 100, "CNY"), 行("2", 50, "USD"), 行("3", 20, "CNY"), 行("4", 999, "CNY", "作废")])).toEqual([{ 币种: "CNY", 数: 120 }, { 币种: "USD", 数: 50 }]);
    expect(合计分行([行("4", 999, "CNY", "作废")])).toEqual([]);
  });
});

describe("二、合同卡取数", () => {
  it("开关关着：不给、不查合同表", async () => {
    await 开(true, false);
    const spy = vi.spyOn(prisma.entProjectContract, "findMany");
    expect(await 卡(销售)).toBeNull();
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
  it("开着：负责人 / 财务 / 系统管理员能写；非负责人销售没合同行时不给、有合同行时只读；市场管理看不到", async () => {
    await 开(true, true);
    expect(await 卡(销售)).toMatchObject({ 能写: true, 合同们: [], 项目格: { 数: 120000, 币: "CNY" } });
    expect(await 卡(财务)).toMatchObject({ 能写: true });
    expect(await 卡(管)).toMatchObject({ 能写: true });
    expect(await 卡(别的销售)).toBeNull();
    expect(await 卡(市管)).toBeNull();
    const a = await 以(销售, () => 建合同(销售, 项目id, { contractNo: "H-1", amount: 1000, currency: "CNY" }));
    expect(a.ok).toBe(true);
    expect(await 卡(别的销售)).toMatchObject({ 能写: false, 合同们: [{ contractNo: "H-1" }], 合计: [{ 币种: "CNY", 数: 1000 }] });
    expect(await 卡(市管)).toBeNull();
  });
  it("结算已确认带旗，提示句不拦写", async () => {
    await 开(true, true);
    await prisma.project.update({ where: { id: 项目id }, data: { settleStatus: "已确认" } });
    const d = await 卡(销售);
    expect(d).toMatchObject({ 结算已确认: true, 能写: true });
    expect(结算已确认提示).toBe("结算已确认，改合同不影响结算金额");
    expect(await 以(销售, () => 建合同(销售, 项目id, { amount: 10, currency: "CNY" }))).toMatchObject({ ok: true });
  });
});

describe("三、并发与作废", () => {
  it("两人同时改：后存的收到「刚有人改过」，库里是先存的那版", async () => {
    await 开(true, true);
    const a = await 以(销售, () => 建合同(销售, 项目id, { contractNo: "H-1", amount: 1000, currency: "CNY" }));
    if (!a.ok) throw new Error("建失败");
    const 看到 = { contractNo: "H-1", kind: "主合同", amount: 1000, currency: "CNY", status: "生效" };
    expect(await 以(销售, () => 改合同(销售, a.id, { contractNo: "H-1", amount: 2000, currency: "CNY" }, 看到))).toMatchObject({ ok: true });
    expect(await 以(财务, () => 改合同(财务, a.id, { contractNo: "H-1", amount: 3000, currency: "CNY" }, 看到))).toEqual({ ok: false, error: 刚有人改过话 });
    expect((await prisma.entProjectContract.findUnique({ where: { id: a.id } }))!.amount).toBe(2000);
    // 作废也一样：看到的是旧版就拒
    expect(await 以(财务, () => 作废合同(财务, a.id, { 原因: "签错了", 期望: 看到 }))).toEqual({ ok: false, error: 刚有人改过话 });
    expect((await prisma.entProjectContract.findUnique({ where: { id: a.id } }))!.status).toBe("生效");
  });
  it("作废原因写进留痕；不传期望的老调用照旧", async () => {
    await 开(true, true);
    const a = await 以(销售, () => 建合同(销售, 项目id, { amount: 1000, currency: "CNY" }));
    if (!a.ok) throw new Error("建失败");
    expect(await 以(销售, () => 作废合同(销售, a.id, { 原因: "签错了" }))).toMatchObject({ ok: true });
    const 日志 = await prisma.auditLog.findFirst({ where: { action: "contract-void" } });
    expect(JSON.parse(日志!.detail ?? "{}").原因).toBe("签错了");
  });
  it("作废动作：原因没写 = 拦在服务端（静态）", () => {
    const 文 = fs.readFileSync(path.join(ROOT, "src/app/(app)/projects/[id]/contract-actions.ts"), "utf8");
    expect(文.indexOf("作废原因必填话")).toBeGreaterThan(-1);
    expect(文.indexOf("作废原因必填话")).toBeLessThan(文.indexOf("作废合同(me"));
  });
});

describe("四、项目合同金额那一格", () => {
  const 改格 = (u: 人) => 以(u, () => 改项目(u, 项目id, { contractAmount: 5000, contractCurrency: "CNY" }));
  it("开着、有合同行：改不了，说「有 N 份合同，请在项目里改」，项目格不动", async () => {
    await 开(true, true);
    await 以(销售, () => 建合同(销售, 项目id, { amount: 1000, currency: "CNY" }));
    await 以(销售, () => 建合同(销售, 项目id, { kind: "补充协议", amount: -100, currency: "CNY" }));
    expect(await 改格(销售)).toMatchObject({ ok: false, error: 合同格有合同话(2) });
    expect((await prisma.project.findUnique({ where: { id: 项目id } }))!.contractAmount).toBe(120000);
  });
  it("开着、没合同行：照旧能改；关着有合同行也照旧能改（不多查一句）", async () => {
    await 开(true, true);
    expect(await 改格(销售)).toMatchObject({ ok: true });
    await 以(销售, () => 建合同(销售, 项目id, { amount: 1000, currency: "CNY" }));
    await 开(true, false);
    const spy = vi.spyOn(prisma.entProjectContract, "count");
    expect(await 以(销售, () => 改项目(销售, 项目id, { contractAmount: 7000, contractCurrency: "CNY" }))).toMatchObject({ ok: true });
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
  it("没改这两格的编辑不受影响；合同格被占话 只在改了这两格时回话", async () => {
    await 开(true, true);
    await 以(销售, () => 建合同(销售, 项目id, { amount: 1000, currency: "CNY" }));
    expect(await 以(销售, () => 改项目(销售, 项目id, { remark: "备注一下" }))).toMatchObject({ ok: true });
    expect(await 合同格被占话(prisma, 项目id, ["remark"])).toBeNull();
    expect(await 合同格被占话(prisma, 项目id, ["contractCurrency"])).toBe(合同格有合同话(1));
  });
});

describe("四之二、「N 份合同」只数生效的（T-1076）", () => {
  it("作废一份后：服务端两句都只数生效的，项目格照旧改不了", async () => {
    await 开(true, true);
    const a = await 以(销售, () => 建合同(销售, 项目id, { amount: 1000, currency: "CNY" }));
    await 以(销售, () => 建合同(销售, 项目id, { amount: 2000, currency: "CNY" }));
    if (!a.ok) throw new Error(a.error);
    expect(await 以(销售, () => 作废合同(销售, a.id, { 原因: "签错了" }))).toMatchObject({ ok: true });
    expect(await 合同格被占话(prisma, 项目id, ["contractAmount"])).toBe(合同格有合同话(1));
    expect(await 合同格没写话(prisma, 项目id)).toBe(合同格有合同话(1));
    expect(生效份数([{ status: "生效" }, { status: "作废" }])).toBe(1);
  });
});

describe("五、导入跳过合同格", () => {
  const 材料 = () => ({ 改动: { contractAmount: 5, contractCurrency: "USD", name: "新名" } as Record<string, unknown>, 冲: {} as Record<string, unknown>, before: { contractAmount: 1, name: "旧" } as Record<string, unknown>, 上次: { contractAmount: 9 } as Record<string, unknown>, 新上次: { contractAmount: 5, contractCurrency: "USD", name: "新名" } as Record<string, unknown> });
  it("开着有合同行：这两格去掉、上次已写留旧值、其余照写，记说明", async () => {
    await 开(true, true);
    await prisma.entProjectContract.createMany({ data: [{ projectId: 项目id, kind: "主合同", amount: 100, currency: "CNY" }, { projectId: 项目id, kind: "补充协议", amount: 5, currency: "CNY" }] });
    const m = 材料();
    const 记: string[] = [];
    expect(await 跳过合同格(prisma, 项目id, m, async (话) => { 记.push(话); })).toBe(true);
    expect(m.改动).toEqual({ name: "新名" });
    expect(m.before).toEqual({ name: "旧" });
    expect(m.新上次).toEqual({ contractAmount: 9, name: "新名" });
    expect(记).toEqual([合同格有合同话(2)]);
  });
  it("关着、没合同行、没动这两格：不跳、不查", async () => {
    await 开(true, false);
    await prisma.entProjectContract.create({ data: { projectId: 项目id, kind: "主合同", amount: 100, currency: "CNY" } });
    const m = 材料();
    expect(await 跳过合同格(prisma, 项目id, m, async () => {})).toBe(false);
    expect(m.改动).toHaveProperty("contractAmount");
    await 开(true, true);
    await prisma.entProjectContract.deleteMany({});
    expect(await 跳过合同格(prisma, 项目id, 材料(), async () => {})).toBe(false);
    await prisma.entProjectContract.create({ data: { projectId: 项目id, kind: "主合同", amount: 100, currency: "CNY" } });
    const 没动 = 材料();
    delete 没动.改动.contractAmount; delete 没动.改动.contractCurrency;
    expect(await 跳过合同格(prisma, 项目id, 没动, async () => {})).toBe(false);
  });
  it("三处都接上了（静态）：再导入、采用原系统、写库兜底", () => {
    for (const f of ["apply.ts", "resolve.ts", "project-target.ts"]) {
      expect(fs.readFileSync(path.join(ROOT, "src/lib/enterprise-import", f), "utf8"), f).toMatch(/合同格要跳过|跳过合同格/);
    }
  });
});

describe("六、首页 AI 按合同金额筛选 / 排序", () => {
  const 规格 = (条件: object[], 排序?: object, 分组?: string) => 校验规格({ 表: "项目", 条件, ...(排序 ? { 排序 } : {}), ...(分组 ? { 分组 } : {}), 取: 10 });
  it("开着：筛选、排序按合计不加说明；按合同金额分组仍明说按项目上登记的；别的字段、关着不加", async () => {
    await 开(true, true);
    expect(合同金额说明(规格([{ 字段: "合同金额", 运算: "大于", 值: 100 }]))).toBe("");
    expect(合同金额说明(规格([], { 字段: "合同金额", 降序: true }))).toBe("");
    expect(合同金额说明(规格([], undefined, "合同金额"))).toBe(合同金额筛选说明);
    expect(合同金额说明(规格([{ 字段: "金额", 运算: "大于", 值: 100 }]))).toBe("");
    await 开(true, false);
    expect(合同金额说明(规格([], undefined, "合同金额"))).toBe("");
  });
});

describe("七、界面静态约束（方案 C、手机宽）", () => {
  const 读 = (f: string) => fs.readFileSync(path.join(ROOT, f), "utf8");
  it("合同卡：不用原生 title、不写行内样式；手机宽点击区 ≥44（--hit-touch）；样式只在 page.tsx 引入", () => {
    const 卡 = 读("src/app/(app)/projects/[id]/ProjectContractsCard.tsx");
    expect(卡).not.toMatch(/\btitle=\{?["'`]/);
    expect(卡).not.toMatch(/style=\{\{/);
    expect(卡).not.toMatch(/import\s+["'][^"']+\.css["']/);
    const css = 读("src/app/(app)/projects/[id]/contract-card.css");
    expect(css).toMatch(/@media \(max-width: 767px\), \(pointer: coarse\)[\s\S]*min-height: var\(--hit-touch\)/);
    expect(css).not.toMatch(/!important/);
    expect(读("src/app/(app)/projects/[id]/page.tsx")).toMatch(/import "\.\/contract-card\.css"/);
  });
  it("挂载：ProjectDetail 只在两处布局各挂一行；合同金额格有合同行时只读", () => {
    const 详 = 读("src/app/(app)/projects/[id]/ProjectDetail.tsx");
    expect(详.match(/合同卡落点\)/g)?.length).toBe(2);
    // 1217A-179：合同金额格搬进 ProjectAmountCard.tsx
    expect(读("src/packs/finance/ui/projects/id/ProjectAmountCard.tsx")).toMatch(/字段能改\("商机金额"\) && !p\.合同卡\?\.合同们\.length/);
  });
  it("load.ts：合同卡只在多合同开着时取（关着不查）", () => {
    expect(读("src/app/(app)/projects/[id]/load.ts")).toMatch(/多合同开着\(\) \? await 合同卡数据of/);
  });
});
