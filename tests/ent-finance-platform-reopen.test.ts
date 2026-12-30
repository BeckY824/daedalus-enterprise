/**
 * 平台单「取消后又改回进行中」（T-1056）：每个能改回的入口各一条「清」、一条「拦」。
 * 清 = 批次里没有确认过的到账：取消标记和约定留下的金额当场清掉、通知财务；拦 = 已进确认过到账的批次：不许改回。
 * 测试数据都是编的；时间用注入的固定毫秒数。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
const 闸 = vi.hoisted(() => ({ 前: null as null | (() => Promise<void>) }));
// 只拦下一次开写事务（一次性），用来定两笔的先后
vi.mock("@/lib/check-then-write", async (原) => {
  const m = await 原<typeof import("@/lib/check-then-write")>();
  return { ...m, 查完再写: async (...a: Parameters<typeof m.查完再写>) => { const 停 = 闸.前; 闸.前 = null; if (停) await 停(); return m.查完再写(...a); } };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/packs/feishu/lib/feishu-push", () => ({ 推通知们: async () => {} }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { defaultClient as raw } from "@/lib/prisma";
import { 改回清取消 } from "@/packs/finance/lib/board/cancel-revert";
import { resetDb } from "./reset";
import { 北京日 } from "./helpers/beijing-date";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键, 权限组织 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 记启用时间 } from "@/packs/finance/lib/board/settings";
import * as 动 from "@/packs/finance/ui/projects/id/finance/platform-actions";
import { 改项目节点, 看板推进预检 } from "@/app/(app)/projects/actions";
import { 字典of } from "@/lib/project/nodes";
import { TOOLS } from "@/lib/agent/tools";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { 发起划转, 批准划转 } from "@/lib/enterprise/legacy-transfer";
import { 试跑, 重新试跑 } from "@/lib/enterprise-import/report";
import { 写一批, 定这批业务线 } from "@/lib/enterprise-import/apply";
import { 撤回一批, 恢复一批 } from "@/lib/enterprise-import/revert";
import { 定冲突 } from "@/lib/enterprise-import/resolve";
import { 导入没放行话 } from "@/lib/enterprise-import/project-target";
import type { 读出的表 } from "@/lib/enterprise-import/excel";

type 人 = { id: string; name: string; role: string };
const 管 = { id: "dir-id", name: "测试管", role: "ADMIN" }, 甲 = { id: "s1-id", name: "测试销售甲", role: "SALES" }, 财务 = { id: "fin-id", name: "测试财务", role: "SALES" };
const 字典 = 字典of(true);
const 节 = 字典.节点们.订单[0];
const T0 = 1_900_000_000_000, 天 = 86_400_000;
const 现在 = new Date(T0);
const 话 = "这单已算进结算批次 编造批号一，先请财务处理";
const 以 = async <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u, email: `${u.id}@x`, title: "", avatar: null }; try { return await 以谁的身份(u.id, fn); } finally { mocks.user = { ...管, email: "", title: "", avatar: null }; } };
const 成 = async <T extends { ok: boolean; error?: string }>(r: Promise<T>): Promise<T> => { const x = await r; expect(x.error).toBeUndefined(); return x; };
const 开 = async (板块: boolean) => { await 写能力开关("finance-mgmt", true); await 写能力开关("finance-board", 板块); invalidateSettingsCache(); 清能力缓存(); await 载入能力开关(); };

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(T0);
  await resetDb(); invalidateSettingsCache(); 清能力缓存(); vi.stubEnv("CRM_ENTERPRISE", "1");
  for (const [u, biz, 上] of [[管, "director", null], [甲, "sales", 管.id], [财务, "admin", null]] as const) {
    await raw.user.create({ data: { id: u.id, email: `${u.id}@x`, name: u.name, title: "", role: u.role, password: "x" } });
    await raw.entMember.create({ data: { userId: u.id, bizRole: biz, managerId: 上 } });
  }
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(可标已开票键, [财务.id]);
  await raw.projectExceptionCategory.createMany({ data: [{ id: "dispute-cancel", name: "纠纷取消" }, { id: "void", name: "作废" }] });
  忘掉企业版范围();
  await 开(true);
  await 记启用时间(new Date(T0 - 天));
  invalidateSettingsCache();
});
afterEach(() => { vi.useRealTimers(); 开票列表财务.delete(财务.id); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); 忘掉企业版范围(); });
afterAll(async () => { await raw.$disconnect(); });

const 项 = () => raw.project.findFirstOrThrow();
const 钱 = async () => raw.entProjectFinance.findUniqueOrThrow({ where: { projectId: (await 项()).id } });
const 财务通知 = () => raw.entNotice.findMany({ where: { userId: 财务.id, dedupeKey: { startsWith: "platform-cancel-reopen:" } } });
const 建项目 = async (补: Record<string, unknown> = {}) => {
  const c = await raw.customer.create({ data: { name: "编造客户一", phone: "13800000001", salesOwnerId: 甲.id } });
  await raw.project.create({ data: { name: "编造订单", customerId: c.id, ownerId: 甲.id, creatorId: 甲.id, phase: "订单", node: 节, ...补 } });
  忘掉企业版范围();
};
/** 挂进批次、登记到账（确认 = 要拦的那种）、转异常状态、财务确认取消并约定留 3 */
async function 取消掉(确认到账: boolean) {
  const { id, result } = await 项();
  await 成(以(甲, () => 动.标平台单Action(id, true)));
  await 成(以(甲, () => 动.填订单金额Action(id, { amount: 20, currency: "CNY" })));
  const b = (await 成(以(财务, () => 动.建批次Action({ platform: "编造平台甲", batchNo: "编造批号一", currency: "CNY", projectIds: [id] })))) as { ok: true; id: string };
  const r = (await 成(以(财务, () => 动.登记到账Action(b.id, { amount: 5, currency: "CNY", paidAt: 北京日(现在), 看到笔数: 0 })))) as { ok: true; id: string };
  if (确认到账) await 成(以(财务, () => 动.确认到账Action(r.id)));
  if (result !== "异常状态") await raw.project.update({ where: { id }, data: { result: "异常状态" } });
  await raw.project.update({ where: { id }, data: { exceptionCategoryId: "dispute-cancel" } });
  忘掉企业版范围();
  await 成(以(财务, () => 动.确认平台单取消Action(id, { keep: 3, currency: "CNY" })));
  expect(await 钱()).toMatchObject({ cancelStatus: "已核", cancelKeepAmount: 3 });
}
const 清了 = async (result: string | null = null) => {
  expect((await 项()).result).toBe(result);
  expect(await 钱()).toMatchObject({ cancelStatus: null, cancelKeepAmount: null, cancelKeepCurrency: null, cancelById: null, cancelAt: null });
  const n = await 财务通知();
  expect(n).toHaveLength(1);
  expect(n[0]).toMatchObject({ kind: "财务待办", feishuStatus: "没推" });
};
const 没动 = async () => {
  expect((await 项()).result).toBe("异常状态");
  expect(await 钱()).toMatchObject({ cancelStatus: "已核", cancelKeepAmount: 3 });
  expect(await 财务通知()).toHaveLength(0);
};

describe("页面改节点这一条路（页面、看板拖动、首页 AI、撤销条）", () => {
  const 勾齐 = { balanceSettled: true, acceptancePassed: true };
  const 异常位 = { phase: "订单", node: 节, result: "异常状态" }, 回 = { phase: "订单", node: 节, result: null };
  const 入口们 = [
    ["项目页", () => 项().then((p) => 改项目节点(p.id, 回))],
    ["看板拖动", () => 项().then((p) => 改项目节点(p.id, 回, null, null, "看板拖动"))],
    ["首页 AI", () => 项().then((p) => 改项目节点(p.id, 回, null, null, "首页AI"))],
    ["撤销条", () => 项().then((p) => 改项目节点(p.id, 回, null, { 期望在: 异常位 }))],
  ] as const;
  it.each(入口们)("%s：没有确认过的到账，改回就清掉取消并通知财务", async (_, 做) => {
    await 建项目(); await 取消掉(false);
    await 成(以(甲, 做));
    await 清了();
  });
  it.each(入口们)("%s：已进确认过到账的批次，不许改回", async (_, 做) => {
    await 建项目(); await 取消掉(true);
    expect(await 以(甲, 做)).toEqual({ ok: false, error: 话 });
    await 没动();
  });
  it("直接改到交付结清：通知写已改到交付结清，不写改回进行中", async () => {
    await 建项目(); await 取消掉(false);
    const { id } = await 项();
    await 以(甲, () => raw.$transaction(async (tx) => { await tx.project.update({ where: { id }, data: { result: "交付结清" } }); await 改回清取消(tx, id); }));
    await 清了("交付结清");
    expect((await 财务通知())[0].title).toBe("项目「编造订单」取消后已改到「交付结清」，取消金额已清掉");
  });
  it("组织规则存坏了：取消后改节点照样成，通知用默认叫法", async () => {
    await 建项目(); await 取消掉(false);
    const { id } = await 项();
    await raw.setting.upsert({ where: { key: "orgRules" }, update: { value: "{坏" }, create: { key: "orgRules", value: "{坏" } });
    await 以(甲, () => raw.$transaction(async (tx) => { await tx.project.update({ where: { id }, data: { result: "丢单" } }); await 改回清取消(tx, id); }));
    expect((await 财务通知())[0].title).toBe("项目「编造订单」取消后已改到「商机丢单」，取消金额已清掉");
  });
  it("取消后改成丢单：通知写已改到丢单的叫法，不写改回进行中", async () => {
    await 建项目(); await 取消掉(false);
    const { id } = await 项();
    await 以(甲, () => raw.$transaction(async (tx) => { await tx.project.update({ where: { id }, data: { result: "丢单" } }); await 改回清取消(tx, id); }));
    expect((await 财务通知())[0].title).toBe("项目「编造订单」取消后已改到「商机丢单」，取消金额已清掉");
  });
  it("只改异常类别、还在异常状态：不算改回，取消照旧", async () => {
    await 建项目(); await 取消掉(true);
    const { id } = await 项();
    await 成(以(甲, () => 改项目节点(id, 异常位, { categoryId: "void" })));
    await 没动();
  });
  // 单子停在生产备货：要有发货放行依据才结得清
  const 发过货了 = async () => { await raw.entProjectFinance.update({ where: { projectId: (await 项()).id }, data: { preShipped: true } }); };
  it("取消的单直接改成交付结清：照旧能改，通知写结清、不说改回进行中", async () => {
    await 建项目(勾齐); await 取消掉(false); await 发过货了();
    const { id } = await 项();
    await 成(以(甲, () => 改项目节点(id, { phase: "订单", node: 节, result: "交付结清" })));
    await 清了("交付结清");
    const [n] = await 财务通知();
    expect(n.title).toContain("取消后已改到「交付结清」");
    expect(n.title).not.toContain("改回进行中");
  });
  it("只提醒时预检带回还差的财务项（结束确认框用）", async () => {
    await 写能力开关("invoice-by-amount", true); await 写能力开关("finance-proof", true); 清能力缓存(); await 载入能力开关();
    // 财务两道拦只管节点推进管着的项目（哪一步），默认是关的
    await setSetting("orgRules", { 节点推进: { 开: true, 必填: {}, 生效于: null, 范围: "全部" } }); invalidateSettingsCache();
    // 节点推进开着时只能在「尾款结算」点交付结清
    await 建项目({ ...勾齐, node: "尾款结算" }); await 取消掉(false);
    const { id } = await 项();
    const r = await 以(甲, () => 看板推进预检(id, { phase: "订单", node: "尾款结算", result: "交付结清" }, "改进程"));
    expect(r).toMatchObject({ ok: true, 提醒: expect.stringMatching(/财务还差：结算财务确认、财务点「按实际到账结清」/) }); // 平台单：回款那项换成财务点结清
  });
  const 结清位 = { phase: "订单", node: 节, result: "交付结清" };
  const 预检结清 = async () => { const { id } = await 项(); return 以(甲, () => 看板推进预检(id, 结清位, "改进程")); };
  it("取消已确认且留了金额：结清预检说会清掉取消金额", async () => {
    await 建项目(勾齐); await 取消掉(false);
    expect(await 预检结清()).toMatchObject({ ok: true, 清取消金额: true });
  });
  it.each([["改回进行中", null], ["丢单", "丢单"], ["线索流失", "线索流失"]] as const)("取消且留了金额：预检%s也说会清掉", async (_, result) => {
    await 建项目(); await 取消掉(false);
    const { id } = await 项();
    expect(await 以(甲, () => 看板推进预检(id, { phase: "订单", node: 节, result }, "改进程"))).toEqual({ ok: true, 还差: [], 清取消金额: true });
    await raw.entProjectFinance.update({ where: { projectId: id }, data: { cancelKeepAmount: 0 } });
    expect(await 以(甲, () => 看板推进预检(id, { phase: "订单", node: 节, result }, "改进程"))).toEqual({ ok: true, 还差: [] });
  });
  it.each([[5, true], [0, false]] as const)("X³ 把取消过的单改回进程，留下 %i：确认卡提不提清金额 = %s（T-1275）", async (留, 提) => {
    await 建项目(); await 取消掉(false);
    const { id, name } = await 项();
    await raw.entProjectFinance.update({ where: { projectId: id }, data: { cancelKeepAmount: 留 } });
    const c = { userId: 甲.id, userName: 甲.name, b: { ...DEFAULT_BUSINESS, projectMode: true }, recordOffset: 0, proposals: [] as { kind: string; 清取消金额?: boolean }[] };
    await 以(甲, () => TOOLS.find((t) => t.name === "propose_project_node")!.run({ project: name, projectId: id, 目标: 节, reason: "人说不取消了" }, c as never));
    expect(c.proposals).toHaveLength(1);
    expect(c.proposals[0].清取消金额 === true).toBe(提);
  });
  it("取消没留金额，或没取消过：不提清金额", async () => {
    await 建项目(勾齐);
    await raw.project.updateMany({ data: { result: "异常状态", exceptionCategoryId: "dispute-cancel" } });
    忘掉企业版范围();
    expect(await 预检结清()).not.toHaveProperty("清取消金额");
    await raw.entProjectFinance.upsert({ where: { projectId: (await 项()).id }, create: { projectId: (await 项()).id, cancelStatus: "已核", cancelKeepAmount: 0 }, update: { cancelStatus: "已核", cancelKeepAmount: 0 } });
    expect(await 预检结清()).not.toHaveProperty("清取消金额");
  });
  it("没取消的单点结清：不提清金额", async () => {
    await 建项目(勾齐);
    const r = await 预检结清();
    expect(r).toMatchObject({ ok: true });
    expect(r).not.toHaveProperty("清取消金额");
  });
  it("财务板块关着：照旧能改回，取消那几格不碰", async () => {
    await 建项目(); await 取消掉(true);
    await 开(false);
    const { id } = await 项();
    await 成(以(甲, () => 改项目节点(id, 回)));
    expect(await 钱()).toMatchObject({ cancelStatus: "已核", cancelKeepAmount: 3 });
    expect(await 财务通知()).toHaveLength(0);
  });
});

describe("历史留存划转（申请、通过）", () => {
  const 到 = { phase: "订单", node: 节 };
  const 申请 = async () => { const { id } = await 项(); return 以(甲, async () => 发起划转(甲, await 权限组织(), id, 到, "编造理由", 字典, 现在, 北京日(现在))); };
  const 通过 = (id: string) => 以(管, async () => 批准划转(管, await 权限组织(), id, 字典, false, 现在));
  it("清：没有确认过的到账，申请通过后清掉取消", async () => {
    await 建项目({ legacyAt: new Date(T0 - 天) }); await 取消掉(false);
    const r = await 申请();
    if (!r.ok) throw new Error(r.error);
    await 成(通过(r.id));
    await 清了();
  });
  it("拦申请：已进确认过到账的批次", async () => {
    await 建项目({ legacyAt: new Date(T0 - 天) }); await 取消掉(true);
    expect(await 申请()).toEqual({ ok: false, error: 话 });
    await 没动();
  });
  it("拦通过：申请之后财务才确认到账", async () => {
    await 建项目({ legacyAt: new Date(T0 - 天) }); await 取消掉(false);
    const r = await 申请();
    if (!r.ok) throw new Error(r.error);
    const 款 = await raw.entPlatformReceipt.findFirstOrThrow();
    await 成(以(财务, () => 动.确认到账Action(款.id)));
    expect(await 通过(r.id)).toEqual({ ok: false, error: `这条申请已作废：${话}` });
    await 没动();
  });
});

describe("导入（改项目、采用原系统、撤回、恢复）", () => {
  const 表 = (名: string, 实体: 读出的表["实体"], 表头: string[], 行: string[][]): 读出的表 => ({ 名, 实体, 表头, 行, 行号: 行.map((_, i) => i + 2), 提醒: [] });
  const 客户表 = () => 表("客户.xlsx", "customer", ["记录ID", "客户名称", "手机号码", "客户负责人"], [["C1", "编造客户有限公司", "13800000001", 甲.name]]);
  const 商机表 = (阶段: string) => 表("商机.xlsx", "opportunity", ["商机ID", "客户ID", "商机名称", "商机阶段", "商机状态", "商机金额", "预计成交日期", "成交日期"], [["O1", "C1", "编造项目", 阶段, "", "12万", "", ""]]);
  async function 导(表们: 读出的表[]) {
    const { 批次Id } = await 试跑({ 来源: "excel", 用户Id: 管.id, 表: 表们, 建议器: null });
    await 重新试跑(批次Id, { 默认负责人Id: 甲.id }, 管.id);
    await 定这批业务线(批次Id, "外贸");
    expect((await 写一批(批次Id, 管)).完了).toBe(true);
    return 批次Id;
  }
  const 明细 = async (id: string) => (JSON.parse((await raw.entImportBatch.findUniqueOrThrow({ where: { id } })).note ?? "[]") as { 原因: string }[]).map((x) => x.原因);
  const 留下 = async (id: string) => (await raw.entImportBatch.findUniqueOrThrow({ where: { id } })).revertNote ?? "";

  it("没放行发货的单，原系统给交付结清：结局不写、不记冲突，写明原因", async () => {
    await 导([客户表(), 商机表("备货安装")]); await 取消掉(false);
    const 二 = await 导([商机表("交付结清")]);
    expect(await raw.entConflict.count({ where: { status: "待定" } })).toBe(0);
    expect(await 明细(二)).toContain(导入没放行话);
    expect((await 项()).result).toBe("异常状态");
  });

  for (const 拦 of [false, true]) {
    const 名 = 拦 ? "拦" : "清";
    it(`${名}：原系统把阶段改回进行中再导入`, async () => {
      await 导([客户表(), 商机表("异常状态")]); await 取消掉(拦);
      const 二 = await 导([商机表(节)]);
      if (拦) { await 没动(); expect(await 明细(二)).toContain(话); } else await 清了();
    });
    it(`${名}：冲突点「采用原系统」`, async () => {
      await 导([客户表(), 商机表("备货安装")]); await 取消掉(false);
      // 能交付结清的单得是发过货的：没放行的单导入不写结局（另一条用例）
      await raw.entProjectFinance.update({ where: { projectId: (await 项()).id }, data: { preShipped: true, preShippedAt: 现在 } });
      await 导([商机表("交付结清")]);
      const 冲 = await raw.entConflict.findMany({ where: { status: "待定" } });
      expect(冲.length).toBeGreaterThan(0);
      // 冲突记下之后财务才确认到账（导入那一步就拦住的话根本记不成冲突）
      if (拦) { const 款 = await raw.entPlatformReceipt.findFirstOrThrow(); await 成(以(财务, () => 动.确认到账Action(款.id))); }
      const r = await 定冲突(冲.map((c) => c.id), "采用原系统", 管);
      if (拦) { await 没动(); expect(await 明细(r.批次Id!)).toContain(话); } else await 清了("交付结清");
    });
    it(`${名}：撤回导入`, async () => {
      await 导([客户表(), 商机表(节)]);
      const 二 = await 导([商机表("异常状态")]); await 取消掉(拦);
      await 撤回一批(二, 管);
      if (拦) { await 没动(); expect(await 留下(二)).toContain(话); } else await 清了();
    });
    it(`${名}：恢复撤回过的导入`, async () => {
      await 导([客户表(), 商机表("异常状态")]);
      const 二 = await 导([商机表(节)]);
      await 撤回一批(二, 管); await 取消掉(拦);
      await 恢复一批(二, 管);
      if (拦) { await 没动(); expect(await 留下(二)).toContain(话); } else await 清了();
    });
  }
});

/** 先读的 读完、要开写事务时停住，让 插进来的 整笔做完再放行：两笔都是真跑，只定先后 */
const 插队 = async <A, B>(先读的: () => Promise<A>, 插进来的: () => Promise<B>): Promise<[A, B]> => {
  let 到了!: () => void, 放行!: () => void;
  const 停住 = new Promise<void>((r) => { 到了 = r; }), 门 = new Promise<void>((r) => { 放行 = r; });
  闸.前 = async () => { 到了(); await 门; };
  const 甲笔 = 先读的();
  await 停住;
  const 乙 = await 插进来的();
  放行();
  return [await 甲笔, 乙];
};

describe("改回进行中和确认取消同时点", () => {
  it("改回插在确认取消读完和写之间：确认被拒，不留下进行中但已取消的单", async () => {
    await 建项目({ result: "异常状态", exceptionCategoryId: "dispute-cancel" });
    const { id } = await 项();
    await 成(以(甲, () => 动.标平台单Action(id, true)));
    await 成(以(甲, () => 动.填订单金额Action(id, { amount: 10, currency: "CNY" })));
    const [确, 回] = await 插队(() => 以(财务, () => 动.确认平台单取消Action(id, { keep: null })), () => 以(甲, () => 改项目节点(id, { phase: "订单", node: 节, result: null })));
    expect(回).toMatchObject({ ok: true });
    expect(确).toMatchObject({ ok: false });
    expect((await 项()).result).toBeNull();
    expect((await 钱()).cancelStatus).toBeNull();
  });
});

describe("取消且退完的单不能改成交付结清（T-1290）", () => {
  const 结清 = { phase: "订单", node: 节, result: "交付结清" };
  const 话退完 = "这单已经取消、款也退完了，不能改成「交付结清」；取消的单留在异常状态就行";
  /** 收 10、确认退掉 退 */
  async function 造(退: number, 补: Record<string, unknown> = {}) {
    await 建项目({ balanceSettled: true, acceptancePassed: true, result: "异常状态", exceptionCategoryId: "dispute-cancel", ...补 });
    const { id } = await 项();
    const 款 = await raw.entProjectPayment.create({ data: { projectId: id, paidAt: 现在, currency: "CNY", amount: 10, confirmedAt: 现在 } });
    if (退) await raw.entRefund.create({ data: { projectId: id, kind: "取消订单", paymentId: 款.id, amount: 退, currency: "CNY", status: "已确认", byUserId: 甲.id, createdAt: 现在 } });
    await raw.entProjectFinance.create({ data: { projectId: id, preShipped: true } });
    return id;
  }
  it("预检和改节点都拦，项目不动", async () => {
    const id = await 造(10);
    expect(await 以(甲, () => 看板推进预检(id, 结清, "改进程"))).toEqual({ ok: false, error: 话退完 });
    expect(await 以(甲, () => 改项目节点(id, 结清))).toEqual({ ok: false, error: 话退完 });
    expect((await 项()).result).toBe("异常状态");
  });
  it.each([["只退了一部分", 4, {}], ["没退过", 0, {}], ["退完但不是取消类异常", 10, { exceptionCategoryId: null }]] as const)("%s：照旧能结清", async (_, 退, 补) => {
    const id = await 造(退, 补);
    await 成(以(甲, () => 改项目节点(id, 结清)));
    expect((await 项()).result).toBe("交付结清");
  });
  const 话未收 = "这单已经取消，系统里没有登记过到账，不能改成「交付结清」；要是点错了，先改回进行中再结清";
  const 话待确认 = "这单已经取消，退款还在等确认，不能改成「交付结清」；取消的单留在异常状态就行";
  const 拦 = async (id: string, 话: string) => expect(await 以(甲, () => 改项目节点(id, 结清))).toEqual({ ok: false, error: 话 });
  it("一分没收过、约定留 0：也拦", async () => {
    await 建项目({ balanceSettled: true, acceptancePassed: true, result: "异常状态", exceptionCategoryId: "void" });
    const { id } = await 项();
    await raw.entProjectFinance.create({ data: { projectId: id, preShipped: true, cancelStatus: "已核", cancelKeepAmount: 0 } });
    await 拦(id, 话未收);
  });
  it("全额退款还在等确认：按已退算，提示写退款还在等确认", async () => {
    const id = await 造(10);
    await raw.entRefund.updateMany({ data: { status: "待确认" } });
    await 拦(id, 话待确认);
  });
  it("约定留了款：净收款是 0 也照旧能结清", async () => {
    const id = await 造(10);
    await raw.entProjectFinance.update({ where: { projectId: id }, data: { cancelStatus: "已核", cancelKeepAmount: 3 } });
    await 成(以(甲, () => 改项目节点(id, 结清)));
  });
  it("平台单有确认过的到账：算收过钱，没约定留款也能结清（纠纷取消、财务还没确认）", async () => {
    await 建项目({ balanceSettled: true, acceptancePassed: true }); await 取消掉(true);
    const { id } = await 项();
    await raw.entProjectFinance.update({ where: { projectId: id }, data: { preShipped: true, cancelStatus: null, cancelKeepAmount: null } });
    await 成(以(甲, () => 改项目节点(id, 结清)));
  });
  const 加款 = (id: string, amount: number, currency: string) => raw.entProjectPayment.create({ data: { projectId: id, paidAt: 现在, currency, amount } });
  const 加退 = (id: string, paymentId: string, amount: number, currency: string, status: string) => raw.entRefund.create({ data: { projectId: id, kind: "取消订单", paymentId, amount, currency, status, byUserId: 甲.id, createdAt: 现在 } });
  it("多币种：美元没退能结清；美元退款在等确认就拦", async () => {
    const id = await 造(10);
    const k = await 加款(id, 5, "USD");
    await 加退(id, k.id, 5, "USD", "待确认");
    await 拦(id, 话待确认);
    await raw.entRefund.deleteMany({ where: { currency: "USD" } });
    await 成(以(甲, () => 改项目节点(id, 结清)));
  });
  it.each(["已退回", "已撤回"])("退款单%s不算退：能结清", async (st) => {
    const id = await 造(0);
    const k = await raw.entProjectPayment.findFirstOrThrow();
    await 加退(id, k.id, 10, "CNY", st);
    await 成(以(甲, () => 改项目节点(id, 结清)));
  });
  it("老单没登记过回款：话里指路，先改回进行中再结清就成", async () => {
    const id = await 造(0);
    await raw.entProjectPayment.deleteMany();
    await 拦(id, 话未收);
    await 成(以(甲, () => 改项目节点(id, { ...结清, result: null })));
    await 成(以(甲, () => 改项目节点(id, 结清)));
  });
  it("平台到账作废了：不算收过钱，拦", async () => {
    await 建项目({ balanceSettled: true, acceptancePassed: true }); await 取消掉(true);
    const { id } = await 项();
    await raw.entProjectFinance.update({ where: { projectId: id }, data: { preShipped: true, cancelStatus: null, cancelKeepAmount: null } });
    await raw.entPlatformReceipt.updateMany({ data: { voidedAt: 现在 } });
    await 拦(id, 话未收);
  });
});
