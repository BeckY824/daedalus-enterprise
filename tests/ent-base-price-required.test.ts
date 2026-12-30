/**
 * T-0610 推进必填里的「底价」（Even E-1435「底价需要在方案环节就有」、E-1436 完成「方案敲定」时列进必填、由项目负责人填；E-1513 第 2 条本人填）：
 *   - 方案敲定配了「底价」：没填推不过去（项目页、看板、首页 AI 都走 改节点）；大于 0 才算填了（E-1540 第 4 条，库里旧的 0 当没填）
 *   - 按结算金额提成的人、已线下结清的项目不要底价；已经过了方案敲定的不回头拦
 *   - 没有底价填写权的人推：话里写明找谁填，任何一处不带底价的数
 *   - 填上底价后按必填自动推一格；没配「底价」的一切照旧
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "乙", email: "yi", role: "SALES", title: "", avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 默认组织规则 } from "@/lib/project/org-rules";
import { 改节点 } from "@/lib/project/db";
import { 看板推进预检, 补填项目底价 } from "@/app/(app)/projects/actions";
import { 商机漏底价 } from "@/packs/finance/lib/base-price-required";
import { 填底价后推进 } from "@/lib/project/auto-advance";
import { 存项目底价 } from "@/packs/finance/ui/projects/commission-actions";
import { 读项目详情 } from "@/app/(app)/projects/[id]/load";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 as 开关规则 } from "@/lib/enterprise/rules";

type 人 = { id: string; name: string; role: string };
let 乙: 人, 上级: 人;
let 客户: string;
const 方案 = { phase: "商机", node: "方案敲定" }, 成交 = { phase: "商机", node: "成交推进" };
const 规则 = (必填: Record<string, string[]> = { 方案敲定: ["底价"] }, 阶段: object = {}) =>
  setSetting("orgRules", { ...默认组织规则, 节点推进: { 开: true, 必填 }, 阶段: { ...默认组织规则.阶段, ...阶段 } });
const 项目 = (补: Record<string, unknown> = {}) =>
  prisma.project.create({ data: { name: "一号项目", customerId: 客户, ownerId: 乙.id, creatorId: 乙.id, ...方案, currency: "CNY", ...补 } });
const 在哪 = async (id: string) => (await prisma.project.findUniqueOrThrow({ where: { id } })).node;
const 填底价 = (projectId: string, basePrice: number | null) =>
  prisma.entCommission.upsert({ where: { projectId }, create: { projectId, basePrice, basePriceCurrency: "CNY" }, update: { basePrice } });
const 口径 = (v: object) => setSetting("entCommissionRatesByUser", v);
const 以 = (u: 人) => { mocks.user = { ...mocks.user, id: u.id, name: u.name, role: u.role }; 忘掉企业版范围(); };

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  清能力缓存();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await setSetting("business", { projectMode: true });
  const 建 = async (email: string, name: string): Promise<人> => { const u = await prisma.user.create({ data: { email, name, title: "", role: "SALES", password: "x" } }); return { id: u.id, name: u.name, role: "SALES" }; };
  上级 = await 建("shang", "上级");
  乙 = await 建("yi", "乙");
  await prisma.entMember.create({ data: { userId: 上级.id, bizRole: "sales_mgr" } });
  await prisma.entMember.create({ data: { userId: 乙.id, bizRole: "sales", managerId: 上级.id } });
  客户 = (await prisma.customer.create({ data: { name: "客户甲", phone: "13800000001", salesOwnerId: 乙.id } })).id;
  以(乙);
  await 规则();
});
afterEach(() => { vi.unstubAllEnvs(); });

describe("方案敲定配了底价", () => {
  it("没填：负责人推不过去，话里说在哪填；看板预检列「底价」；记一行被拦", async () => {
    const p = await 项目();
    const r = await 改节点(乙, p.id, 成交, undefined, { 入口: "完成节点" });
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("「方案敲定」还差必填：底价") });
    expect((r as { error: string }).error).toContain("项目底价");
    expect(await 在哪(p.id)).toBe("方案敲定");
    expect(await 看板推进预检(p.id, 成交)).toEqual({ ok: true, 还差: ["底价"] });
    expect(JSON.parse((await prisma.entRequiredBlock.findFirstOrThrow()).missing)).toEqual(["底价"]);
  });
  it("0 和清空都算没填，拦；0.01 能推（E-1540 第 4 条：必须大于 0）", async () => {
    const a = await 项目(), b = await 项目({ name: "二号" }), 零 = await 项目({ name: "三号" });
    await 填底价(a.id, 0.01);
    await 填底价(零.id, 0);
    expect(await 改节点(乙, 零.id, 成交)).toMatchObject({ ok: false, error: expect.stringContaining("底价") });
    await 填底价(b.id, null);
    expect(await 改节点(乙, a.id, 成交)).toMatchObject({ ok: true });
    expect(await 改节点(乙, b.id, 成交)).toMatchObject({ ok: false });
  });
  it("进方案敲定不拦；从痛点挖掘跳到成交推进拦；丢单后改回到成交推进也拦", async () => {
    const p = await 项目({ node: "痛点挖掘" });
    expect(await 改节点(乙, p.id, 成交)).toMatchObject({ ok: false, error: expect.stringContaining("不能往前跳") });
    expect(await 改节点(乙, p.id, 方案)).toMatchObject({ ok: true });
    const q = await 项目({ name: "丢了的", result: "丢单", closedAt: new Date(0) });
    expect(await 改节点(乙, q.id, 成交)).toMatchObject({ ok: false, error: expect.stringContaining("底价") });
  });
  it("已经过了方案敲定、没底价的老项目不回头拦", async () => {
    const p = await 项目(成交);
    expect(await 改节点(乙, p.id, { phase: "商机", node: "合同审批" })).toMatchObject({ ok: true });
  });
  it("线下结清的不要底价", async () => {
    const p = await 项目({ commissionOfflineSettledAt: new Date(0) });
    expect(await 改节点(乙, p.id, 成交)).toMatchObject({ ok: true });
  });
});

describe("结算口径三个开关", () => {
  const 开关 = async (财: boolean, 选: boolean, 隐: boolean) => {
    await 写能力开关("finance-mgmt", 财 ? true : undefined);
    await 写能力开关("settle-pick", 选 ? true : undefined);
    await 写能力开关("settle-base-off", 隐 ? true : undefined);
  };
  it.each([
    // 财务管理, 每人选, 隐底价, 他存的口径, 能推
    [false, false, false, "结算金额", false],
    [true, false, false, "结算金额", false],
    [true, true, false, undefined, false],
    [true, true, false, "结算金额", true],
    [true, true, true, "结算金额", true],
  ] as const)("财务管理 %s、每人选 %s、隐底价 %s、存的口径 %s → 没底价能不能推：%s", async (财, 选, 隐, 存, 能) => {
    await 开关(财, 选, 隐);
    if (存) await 口径({ [乙.id]: { 口径: 存, 结算金额比例: 5 } });
    const p = await 项目();
    expect((await 改节点(乙, p.id, 成交)).ok, `期望 ${能}`).toBe(能);
  });
});

describe("没有底价填写权的人", () => {
  it("仅上级推：上级推被拦，话里写明由负责人乙填；上级存底价被拒", async () => {
    await 规则(undefined, { 推进权限: "仅上级推" });
    await setSetting(开关规则.按组织看客户.key, true);
    const p = await 项目();
    以(上级);
    const r = await 改节点(上级, p.id, 成交);
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("底价由项目负责人「乙」填") });
    expect(await 存项目底价(p.id, 88)).toMatchObject({ ok: false });
    // 详情页带给补填框的：填不了 + 找谁；一个数都没有
    const d = await 以谁的身份(上级.id, () => 读项目详情(mocks.user as never, p.id));
    if (d.种 !== "有") throw new Error("上级应该看得到");
    expect(d.props.p.必填).toMatchObject({ 还差: ["底价"], 底价: { 能填: false, 话: expect.stringContaining("「乙」") } });
    expect(Object.keys(d.props.p.必填!.底价!).sort()).toEqual(["能填", "话"]);
  });
  it("负责人打开：框里能填；填好以后必填里不再带底价这一格", async () => {
    const p = await 项目();
    const 看 = async () => { const d = await 以谁的身份(乙.id, () => 读项目详情(mocks.user as never, p.id)); if (d.种 !== "有") throw new Error("看不到"); return d.props.p.必填!; };
    expect(await 看()).toMatchObject({ 还差: ["底价"], 底价: { 能填: true } });
    await 填底价(p.id, 73210);
    const 后 = await 看();
    expect(后.还差).toEqual([]);
    expect(JSON.stringify(后)).not.toContain("73210");
  });
});

describe("填上底价后自动推", () => {
  it("只差底价：填上就推一格，回推到哪，留自动推进的节点变更", async () => {
    const p = await 项目();
    expect(await 存项目底价(p.id, 5000)).toMatchObject({ ok: true, 变了: true, 自动推到: ["成交推进"] });
    expect(await 在哪(p.id)).toBe("成交推进");
    expect((await prisma.projectNodeLog.findFirstOrThrow({ where: { projectId: p.id } })).reason).toContain("自动推进");
  });
  it("清空底价、还差别的：不推", async () => {
    const p = await 项目();
    await 填底价(p.id, 5);
    expect(await 存项目底价(p.id, null)).toMatchObject({ ok: true });
    expect(await 在哪(p.id)).toBe("方案敲定");
    await 规则({ 方案敲定: ["底价", "价格感知"] });
    expect(await 存项目底价(p.id, 6)).not.toHaveProperty("自动推到");
    expect(await 在哪(p.id)).toBe("方案敲定");
  });
  it("没配底价的节点：存底价和原来一样，不推、回话不变", async () => {
    await 规则({ 方案敲定: ["项目名称"] });
    const p = await 项目();
    expect(await 存项目底价(p.id, 5000)).toEqual({ ok: true, 变了: true, 固定了: false });
    expect(await 在哪(p.id)).toBe("方案敲定");
  });
});

/* E-1436 答应过：已经过了方案敲定、没底价的，项目页提示补填（头部「没填底价」标记，商机阶段也要有） */
describe("过了配底价的节点还没底价：项目页标记", () => {
  const 标 = async (u: 人, id: string) => {
    以(u);
    const d = await 以谁的身份(u.id, () => 读项目详情(mocks.user as never, id));
    if (d.种 !== "有") throw new Error("看不到");
    return d.props.p.底价提示 ?? null;
  };
  it("停在成交推进没底价：负责人看到且能填，上级看到不能填；只带能不能填，不带数；填上就没了", async () => {
    await setSetting(开关规则.按组织看客户.key, true);
    const p = await 项目(成交);
    expect(await 标(乙, p.id)).toEqual({ 能填: true });
    expect(await 标(上级, p.id)).toEqual({ 能填: false });
    await 填底价(p.id, 73210);
    expect(await 标(乙, p.id)).toBeNull();
  });
  it("线下结清、还停在方案敲定、已丢单：都没有标记；库里旧的 0 照没填标（E-1540 第 4 条）", async () => {
    const 零 = await 项目(成交), 清 = await 项目({ ...成交, name: "二号", commissionOfflineSettledAt: new Date(0) });
    const 还在 = await 项目({ name: "三号" }), 丢 = await 项目({ ...成交, name: "四号", result: "丢单", closedAt: new Date(0) });
    await 填底价(零.id, 0);
    for (const x of [清, 还在, 丢]) expect(await 标(乙, x.id), x.name).toBeNull();
    expect(await 标(乙, 零.id)).toEqual({ 能填: true });
  });
  // T-0750：待判定还没选的不催；只是不标，必填照拦（线下结清才不要底价）
  it("提成待判定：没有标记；完成「方案敲定」照样拦底价", async () => {
    const 待判定 = { commissionOfflinePendingAt: new Date(0) };
    expect(await 标(乙, (await 项目({ ...成交, ...待判定 })).id)).toBeNull();
    const 还在 = await 项目({ name: "二号", ...待判定 });
    expect(await 改节点(乙, 还在.id, 成交)).toMatchObject({ ok: false, error: expect.stringContaining("底价") });
    expect(await 在哪(还在.id)).toBe("方案敲定");
  });
  it("按结算金额提成的人没有标记", async () => {
    for (const k of ["finance-mgmt", "settle-pick"]) await 写能力开关(k, true);
    const p = await 项目(成交);
    expect(await 标(乙, p.id)).toEqual({ 能填: true });
    await 口径({ [乙.id]: { 口径: "结算金额", 结算金额比例: 5 } });
    expect(await 标(乙, p.id)).toBeNull();
  });
  it("没配底价、节点推进没开、在公海：没有标记，一句库都不查", async () => {
    const p = await 项目(成交);
    await 规则({ 方案敲定: ["项目名称"] });
    expect(await 标(乙, p.id)).toBeNull();
    const 不许查 = new Proxy({}, { get: () => { throw new Error("不该查库"); } }) as never;
    const 配 = (开: boolean, 必填: Record<string, string[]>) => ({ ...默认组织规则, 节点推进: { ...默认组织规则.节点推进, 开, 必填 } }) as never;
    expect(await 商机漏底价(配(true, { 方案敲定: ["项目名称"] }), 乙, p, null, 不许查)).toBeNull();
    expect(await 商机漏底价(配(false, { 方案敲定: ["底价"] }), 乙, p, null, 不许查)).toBeNull();
    expect(await 商机漏底价(配(true, { 方案敲定: ["底价"] }), 乙, { ...p, pooledAt: new Date(0) }, null, 不许查)).toBeNull();
  });
});

describe("审后修复", () => {
  it("并发两次填底价后推进：只推一格，不会从成交推进再多推", async () => {
    await 规则({ 方案敲定: ["底价"], 成交推进: ["底价", "项目名称"] });
    const p = await 项目();
    await 填底价(p.id, 5000);
    const r = await Promise.all([填底价后推进(乙, p.id), 填底价后推进(乙, p.id)]);
    expect(await 在哪(p.id)).toBe("成交推进");
    expect(r.flatMap((x) => x.自动推到 ?? [])).toEqual(["成交推进"]);
    expect(await prisma.projectNodeLog.count({ where: { projectId: p.id } })).toBe(1);
  });
  it("市场管理当负责人（不能填底价）：不叫他找自己，写找系统管理员；存底价照旧被拒", async () => {
    await prisma.entMember.update({ where: { userId: 乙.id }, data: { bizRole: "marketing_mgr" } });
    忘掉企业版范围();
    const p = await 项目();
    const d = await 以谁的身份(乙.id, () => 读项目详情(mocks.user as never, p.id));
    if (d.种 !== "有") throw new Error("看不到");
    const 底 = d.props.p.必填!.底价!;
    expect(底.能填).toBe(false);
    expect(底.话).toContain("系统管理员");
    expect(底.话).not.toContain("找 TA");
    expect(await 存项目底价(p.id, 88)).toMatchObject({ ok: false });
  });
});

/* 补填框按「按 X 填」提示填的底价：X 和要记进库的币种不是一个，就不存（金额没存上、别人刚改了币种都由这一道挡住） */
describe("补填框存底价：币种对不上就拒", () => {
  const 底价行 = (id: string) => prisma.entCommission.findUnique({ where: { projectId: id }, select: { basePrice: true, basePriceCurrency: true } });
  it("按 USD 填、项目是 CNY：拒并说清两个币种，库里不动、不推进", async () => {
    const p = await 项目();
    expect(await 补填项目底价(p.id, 5000, "USD")).toEqual({ ok: false, error: "底价是按 USD 填的，项目现在按 CNY 记，没存；请按 CNY 核对底价后再保存" });
    expect(await 底价行(p.id)).toBeNull();
    expect(await 在哪(p.id)).toBe("方案敲定");
  });
  it("币种一致：照存、照推；项目改成 USD 后按 USD 填记成 USD", async () => {
    const p = await 项目(), q = await 项目({ name: "二号", currency: "USD" });
    expect(await 补填项目底价(p.id, 5000, "CNY")).toMatchObject({ ok: true, 变了: true, 自动推到: ["成交推进"] });
    expect(await 补填项目底价(q.id, 5000, "USD")).toMatchObject({ ok: true, 变了: true });
    expect(await 底价行(p.id)).toEqual({ basePrice: 5000, basePriceCurrency: "CNY" });
    expect(await 底价行(q.id)).toEqual({ basePrice: 5000, basePriceCurrency: "USD" });
  });
  it("没带币种（旧页面）：拒；提成卡那个入口不带币种照旧能存", async () => {
    const p = await 项目();
    expect(await 补填项目底价(p.id, 5000, undefined as never)).toMatchObject({ ok: false, error: expect.stringContaining("刷新") });
    expect(await 底价行(p.id)).toBeNull();
    expect(await 存项目底价(p.id, 5000)).toMatchObject({ ok: true, 变了: true });
  });
  it("提成卡按 CNY 填、项目已改 USD：拒，库里不动", async () => {
    const p = await 项目({ currency: "USD" });
    expect(await 存项目底价(p.id, 5000, null, null, "CNY")).toMatchObject({ ok: false, error: expect.stringContaining("按 CNY 填的，项目现在按 USD 记") });
    expect(await 底价行(p.id)).toBeNull();
    expect(await 存项目底价(p.id, 5000, null, null, "USD")).toMatchObject({ ok: true, 变了: true });
    expect(await 底价行(p.id)).toEqual({ basePrice: 5000, basePriceCurrency: "USD" });
  });
  it("传来的不是合法币种：拒，那串字不拼进话里", async () => {
    const p = await 项目();
    const r = await 补填项目底价(p.id, 5000, "<b>乱写</b>");
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("刷新") });
    expect(JSON.stringify(r)).not.toContain("乱写");
    expect(await 底价行(p.id)).toBeNull();
  });
  it("订单阶段按合同币种核：填的是项目币种就拒，是合同币种才存", async () => {
    const p = await 项目({ phase: "订单", node: "合同审批", contractAmount: 9000, contractCurrency: "USD" });
    expect(await 补填项目底价(p.id, 5000, "CNY")).toMatchObject({ ok: false, error: expect.stringContaining("按 USD 记") });
    expect(await 底价行(p.id)).toBeNull();
    expect(await 补填项目底价(p.id, 5000, "USD")).toMatchObject({ ok: true, 变了: true });
    expect(await 底价行(p.id)).toEqual({ basePrice: 5000, basePriceCurrency: "USD" });
  });
  it("14 位超大底价：拒", async () => {
    const p = await 项目();
    expect(await 补填项目底价(p.id, 99999999999999, "CNY")).toMatchObject({ ok: false, error: expect.stringContaining("太大了") });
    expect(await 底价行(p.id)).toBeNull();
  });
});
