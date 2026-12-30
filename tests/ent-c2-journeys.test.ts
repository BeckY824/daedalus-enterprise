/**
 * 关键旅程在 c2 现值开关下走一遍（T-0591）：直接调真的动作函数，每条走完核库和页面取数函数。
 * 单个动作的细则各有自己的用例（撤销、冷却、交接、合同、提成、超时转），这里只补「这组开关一起开着，一条龙走得通」。
 * 每条旅程里顺带让「只看某人」的人和教练试同一步：都该拒，库不变（第 7 条）。
 * 固定时钟；名字都是编的。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 设C2全部 } from "./helpers/c2-switches";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 清能力缓存 } from "@/lib/capability-store";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 只看某人键 } from "@/lib/enterprise/org-core";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 教练范围名单key } from "@/lib/enterprise/coach-scope";
import { 自动分配不参与key } from "@/lib/enterprise/lead-assign";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 超时转扫一遍 } from "@/lib/enterprise/reply-overdue";
import { 读公海页 } from "@/lib/enterprise/unified-pool-db";
import { 读离职交接 } from "@/lib/enterprise/offboard-handover";
import { 合计合同 } from "@/lib/project/contracts";
import { 数角标 } from "@/lib/reminders-db";
import { prisma } from "@/lib/prisma";
import { TOOLS } from "@/lib/agent/tools";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { 读项目详情 } from "@/app/(app)/projects/[id]/load";
import { 记项目沟通Action, 改项目节点, 看板推进预检, 填项目结算, 确认项目结算 } from "@/app/(app)/projects/actions";
import { 自动分配线索, 分配线索, 撤销自动分配 } from "@/app/(app)/leads/assign-actions";
import { 放进公海, 领取, 撤销公海, 退回原因选项 } from "@/app/(app)/customers/pool-actions";
import { 确认交接 } from "@/app/(app)/customers/handover-actions";
import { deactivateUser } from "@/app/(app)/settings/actions";
import { 交接客户 } from "@/app/(app)/projects/handover/actions";
import { 建合同Action } from "@/app/(app)/projects/[id]/contract-actions";
import { 确认回款Action } from "@/packs/finance/ui/projects/id/proof-actions";
import { 记回款 } from "@/packs/finance/ui/projects/payment-actions";
import { 存项目底价, 存提成分配 } from "@/packs/finance/ui/projects/commission-actions";

/** 工作日上午（北京）；造数和动作都从它推 */
const 现在 = 1_700_013_600_000;
const 分 = 60_000, 天 = 86_400_000;
const 前 = (n: number) => new Date(现在 - n * 天);
const 北京 = (t: number) => new Date(t + 8 * 60 * 分).toISOString().slice(0, 16).replace("T", " ");
const 到 = (t: number) => vi.setSystemTime(t);

const 人们 = {
  总管: { biz: "director", role: "ADMIN" },
  上级: { biz: "sales_mgr", 线: "内贸" },
  甲: { biz: "sales", 线: "内贸", 上: "上级" },
  乙: { biz: "sales", 线: "内贸", 上: "上级" },
  外: { biz: "sales", 线: "外贸" },
  财务: { biz: "admin" },
  盯人: { biz: "sales", 线: "内贸" }, // 只看甲
  教练: { biz: "coach" }, // 名单里有甲
} as const satisfies Record<string, { biz: string; role?: string; 线?: string; 上?: string }>;
type 名 = keyof typeof 人们;
const 名们 = Object.keys(人们) as 名[];
const id = (n: 名) => `cj_${名们.indexOf(n)}`;
const 当 = <T,>(n: 名, fn: () => Promise<T>): Promise<T> => {
  const x = 人们[n] as { role?: string };
  mocks.user = { ...mocks.user, id: id(n), name: n, email: id(n), role: x.role ?? "SALES" };
  忘掉企业版范围();
  return 以谁的身份(id(n), fn);
};
const 我 = (n: 名) => ({ id: id(n), name: n, role: (人们[n] as { role?: string }).role ?? "SALES" });
/** 动作该成的：没成就把原话抛出来 */
const 成 = <T extends { ok: boolean }>(r: T): Extract<T, { ok: true }> => {
  if (!r.ok) throw new Error(`没成：${JSON.stringify(r)}`);
  return r as Extract<T, { ok: true }>;
};

/** 旅程会动到的表，整份比（通知、日志在内：被拒的一步什么都不该写；被拦的服务记录不算） */
const 照库 = async () => JSON.stringify(await Promise.all([
  raw.customer.findMany({ orderBy: { id: "asc" } }), raw.project.findMany({ orderBy: { id: "asc" } }),
  raw.customerPool.findMany({ orderBy: { customerId: "asc" } }), raw.task.findMany({ orderBy: { id: "asc" } }),
  raw.followUp.findMany({ orderBy: { id: "asc" } }), raw.followPlan.findMany({ orderBy: { id: "asc" } }),
  raw.projectNodeLog.findMany({ orderBy: { id: "asc" } }), raw.customerOwnerLog.findMany({ orderBy: { id: "asc" } }),
  raw.entHandover.findMany({ orderBy: { id: "asc" } }), raw.entLeadAssign.findMany({ orderBy: { id: "asc" } }),
  raw.entCommission.findMany({ orderBy: { projectId: "asc" } }), raw.entCommissionSplit.findMany({ orderBy: { id: "asc" } }),
  raw.entNotice.findMany({ orderBy: { id: "asc" } }), raw.user.findMany({ orderBy: { id: "asc" }, select: { id: true, active: true } }),
  raw.entProjectContract.findMany({ orderBy: { id: "asc" } }), raw.entProjectPayment.findMany({ orderBy: { id: "asc" } }),
]));
/** 只看某人的人、教练各做一遍：回 ok:false 或抛无权，且库不变 */
async function 都拒(步: string, 做: () => Promise<unknown>, 谁们: 名[] = ["盯人", "教练"]) {
  await 等通知推完();
  const 原 = await 照库();
  for (const n of 谁们) {
    const r = await 当(n, 做).catch((e: unknown) => ({ ok: false, 抛: String(e) }));
    expect(r, `${n} ${步}`).toMatchObject({ ok: false });
    await 等通知推完();
    expect(await 照库() === 原, `${n} ${步}：库变了`).toBe(true);
  }
}

const 建客户 = (cid: string, 属: 名, 线 = "内贸") => raw.customer.create({
  data: {
    id: cid, name: cid, phone: "", salesOwnerId: id(属), bizLine: 线, createdAt: 前(5), creator: { create: { userId: id(属), at: 前(5) } },
    contacts: { create: { id: `${cid}人`, name: `${cid}联系人`, phone: `1390000${String(cid.length * 100 + cid.charCodeAt(0) % 100).padStart(4, "0")}`, isPrimary: true } },
  },
});
const 建项目 = (pid: string, cid: string, 属: 名, 补: Record<string, unknown> = {}) => raw.project.create({
  data: { id: pid, name: pid, customerId: cid, ownerId: id(属), creatorId: id(属), bizLine: "内贸", phase: "线索", node: "线索推进", createdAt: 前(4), ...补 },
});
const 项 = (p: string) => raw.project.findUniqueOrThrow({ where: { id: p } });
const 客 = (c: string) => raw.customer.findUniqueOrThrow({ where: { id: c }, include: { pool: true } });
const 红数 = async (n: 名) => { const r = await 当(n, () => 数角标(id(n), false)); return r.逾期 + r.今天; };
const 看见客户 = (n: 名, c: string) => 当(n, async () => (await prisma.customer.count({ where: { id: c } })) === 1);
const 沟通 = (下一步: string, 时间: number, 内容 = "电话里确认了场地尺寸和预算范围，对方要对比两套方案") => ({
  type: "PHONE", initiator: "我方发起", content: 内容, occurredAt: 北京(Date.now() - 5 * 分), 阶段: "线索", 明确回复: true, 下一步, 下一步时间: 北京(时间),
}) as never;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: 现在 });
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  for (const n of 名们) {
    const x: { biz: string; role?: string; 线?: string; 上?: 名 } = 人们[n];
    await raw.user.create({ data: { id: id(n), email: id(n), name: n, title: "", role: x.role ?? "SALES", password: "x" } });
    await raw.entMember.create({ data: { userId: id(n), bizRole: x.biz, line: x.线 ?? null, managerId: x.上 ? id(x.上) : null } });
  }
  开票列表财务.add(id("财务"));
  await setSetting(可标已开票键, [id("财务")]);
  await setSetting(只看某人键, JSON.stringify({ [id("盯人")]: id("甲") }));
  await setSetting(教练范围名单key, { [id("教练")]: [id("甲")] });
  await setSetting(自动分配不参与key, 名们.filter((n) => n !== "甲" && n !== "乙").map(id));
  await 设C2全部(前(300));
});
afterEach(async () => {
  await 等通知推完();
  开票列表财务.delete(id("财务"));
  vi.useRealTimers();
  vi.unstubAllEnvs();
  清能力缓存();
  invalidateSettingsCache();
  忘掉企业版范围();
});

describe("c2 现值开关下的关键旅程", () => {
  it("1. 记沟通写下一步 → 红数加一 → 到点跟完再记一条 → 红数回去", async () => {
    await 建客户("一号客", "甲");
    await 建项目("一号项", "一号客", "甲");
    const 起 = await 红数("甲");
    await 都拒("记沟通", () => 记项目沟通Action("一号项", 沟通("发方案", 现在 + 60 * 分)));
    成(await 当("甲", () => 记项目沟通Action("一号项", 沟通("下午发方案", 现在 + 60 * 分))));
    expect(await 项("一号项")).toMatchObject({ nextStepText: "下午发方案", nextStepAt: new Date(现在 + 60 * 分) });
    expect(await 红数("甲")).toBe(起 + 1);
    到(现在 + 90 * 分);
    成(await 当("甲", () => 记项目沟通Action("一号项", 沟通("下周回访", 现在 + 7 * 天, "方案已经发过去，对方说内部讨论后答复我们"))));
    expect(await 红数("甲")).toBe(起);
    expect(await raw.followUpProject.count({ where: { projectId: "一号项" } })).toBe(2);
  });

  it("2. 必填缺着推不动 → 填齐推一格 → 撤销：节点、下一步还原，留痕对得上", async () => {
    await 建客户("二号客", "甲");
    await 建项目("二号项", "二号客", "甲", { phase: "商机", node: "痛点挖掘", budgetLevel: "已有预算", nextStepText: "约技术会", nextStepAt: new Date(现在 + 天) });
    const 从 = { phase: "商机", node: "痛点挖掘" }, 往 = { phase: "商机", node: "方案敲定" };
    expect(await 当("甲", () => 看板推进预检("二号项", 往))).toMatchObject({ ok: true, 还差: [expect.stringContaining("痛点")] });
    expect(await 当("甲", () => 改项目节点("二号项", 往))).toMatchObject({ ok: false, error: expect.stringContaining("还差必填") });
    expect(await 项("二号项")).toMatchObject(从);
    await raw.project.update({ where: { id: "二号项" }, data: { painPoints: "现有场地噪声大，换季时要重新调试" } });
    await 都拒("推进", () => 改项目节点("二号项", 往));
    成(await 当("甲", () => 改项目节点("二号项", 往)));
    expect(await 项("二号项")).toMatchObject(往);
    await 都拒("撤销推进", () => 改项目节点("二号项", 从, null, { 期望在: 往 }));
    成(await 当("甲", () => 改项目节点("二号项", 从, null, { 期望在: 往, 下一步: { 文字: "约技术会", 时间: 北京(现在 + 天) } })));
    expect(await 项("二号项")).toMatchObject({ ...从, nextStepText: "约技术会", nextStepAt: new Date(现在 + 天) });
    const 痕 = await raw.projectNodeLog.findMany({ where: { projectId: "二号项" }, orderBy: [{ at: "asc" }, { id: "asc" }], select: { fromNode: true, toNode: true, userId: true } });
    expect(痕).toEqual([
      { fromNode: 从.node, toNode: 往.node, userId: id("甲") },
      { fromNode: 往.node, toNode: 从.node, userId: id("甲") },
    ]);
    const 页 = await 当("甲", () => 读项目详情(我("甲") as never, "二号项"));
    expect(JSON.stringify(页)).toContain("痛点挖掘");
  });

  it("3. 待分配 → 自动分配 → 撤销还原；再分 → 超时改派：旧撤销单撤不动，两边负责人和通知都对", async () => {
    await 建客户("三号客", "上级");
    await 建项目("三号项", "三号客", "上级", { node: "潜客培育", awaitAssignAt: 前(0), flowLine: "内贸" });
    const 分一次 = () => 自动分配线索("三号项", { 项目: true, 原负责人: id("上级") });
    const 通知 = async (u: string) => (await raw.entNotice.findMany({ where: { userId: u }, select: { kind: true, title: true } }));
    await 都拒("自动分配", 分一次);
    await 都拒("指派", () => 分配线索({ projectId: "三号项", toUserId: id("乙"), 原负责人: id("上级") }));
    const r = 成(await 当("总管", 分一次));
    await 等通知推完();
    const 首 = r.toUserId;
    expect([id("甲"), id("乙")]).toContain(首);
    expect(await 项("三号项")).toMatchObject({ ownerId: 首, awaitAssignAt: null });
    const 首通知 = await 通知(首);
    expect(首通知.filter((x) => x.kind === "自动分配")).toHaveLength(1);
    await 都拒("撤销分配", () => 撤销自动分配("三号项", r.还原));
    成(await 当("总管", () => 撤销自动分配("三号项", r.还原)));
    expect(await 项("三号项")).toMatchObject({ ownerId: id("上级"), awaitAssignAt: 前(0) });
    expect((await 通知(首)).filter((x) => x.kind === "自动分配")).toHaveLength(0);

    const r2 = 成(await 当("总管", 分一次));
    // 留痕、分配记录的时刻是库默认的真实时间，不跟假时钟走：拨到分配那一刻，超时从它起算
    await raw.projectNodeLog.updateMany({ where: { projectId: "三号项" }, data: { at: new Date(现在) } });
    await raw.entLeadAssign.updateMany({ where: { projectId: "三号项" }, data: { createdAt: new Date(现在) } });
    const 原 = r2.toUserId, 新 = 原 === id("甲") ? id("乙") : id("甲");
    let 转 = 0;
    for (let i = 1; i <= 8 && !转; i++) { 到(现在 + i * 30 * 分); 转 = (await 超时转扫一遍(new Date(现在 + i * 30 * 分))).转出; }
    await 等通知推完();
    expect(转).toBe(1);
    expect(await 项("三号项")).toMatchObject({ ownerId: 新 });
    const 标题们 = async (u: string) => (await 通知(u)).map((x) => x.title);
    expect(await 标题们(原)).toContain("超时未跟进已自动收回并分配给其他成员：三号项");
    expect(await 标题们(新)).toContain("自动分配给你一条新线索：三号项");
    // 客户原来就不在被转走的人名下（在上级名下），超时改派不动客户
    expect((await 客("三号客")).salesOwnerId).toBe(id("上级"));
    expect(await 当("总管", () => 撤销自动分配("三号项", r2.还原))).toMatchObject({ ok: false });
    expect(await 项("三号项")).toMatchObject({ ownerId: 新 });
  });

  it("4. 退回公海 → 原负责人领不回 → 同事领取 → 撤销领取回公海", async () => {
    await 建客户("四号客", "甲");
    await 建项目("四号项", "四号客", "甲");
    const 因 = (await 当("甲", () => 退回原因选项()))[0];
    await 都拒("退回公海", () => 放进公海(["四号客"], 因).then((r) => (r.ok && !r.updated ? { ok: false } : r)));
    const 放 = 成(await 当("甲", () => 放进公海(["四号客"], 因)));
    expect((await 客("四号客")).pool).not.toBeNull();
    const 领 = (n: 名) => 当(n, () => 领取(["四号客"]));
    到(现在 + 10 * 分);
    const 自领 = await 领("甲");
    expect(自领).toEqual({ ok: false, error: "还在冷却期，原负责人暂时不能领回" });
    expect((await 客("四号客")).pool).not.toBeNull();
    await 都拒("领取", () => 领取(["四号客"]).then((r) => (r.ok && !r.updated ? { ok: false } : r)));
    const 得 = 成(await 领("乙"));
    expect(得.updated).toBe(1);
    expect(await 客("四号客")).toMatchObject({ salesOwnerId: id("乙"), pool: null });
    expect(await 项("四号项")).toMatchObject({ ownerId: id("乙"), pooledAt: null });
    expect(await 看见客户("甲", "四号客")).toBe(false);
    成(await 当("乙", () => 撤销公海("领取", 得.原负责人!, 得.带过来, undefined, 得.公海项目)));
    expect((await 客("四号客")).pool).not.toBeNull();
    expect((await 项("四号项")).pooledAt).not.toBeNull();
    expect((await 领("甲")) as object).toEqual(自领);
  });

  it("5. 销售停用 → 上级能看能接 → 交接给同事 → 待办跟着走", async () => {
    await 建客户("五号客", "甲");
    await 建项目("五号项", "五号客", "甲");
    await raw.task.create({ data: { id: "五号办", title: "回电话", customerId: "五号客", ownerId: id("甲"), dueOn: 北京(现在).slice(0, 10), dueAt: new Date(现在) } });
    const 起 = await 红数("乙");
    await 都拒("停用同事", () => deactivateUser(id("甲"), ""));
    成(await 当("总管", () => deactivateUser(id("甲"), "")) as { ok: boolean });
    expect(await 客("五号客")).toMatchObject({ salesOwnerId: id("甲"), pool: null });
    expect(await 看见客户("上级", "五号客")).toBe(true);
    expect(JSON.stringify(await 当("上级", () => 读离职交接(我("上级") as never)))).toContain("五号客");
    await 都拒("离职交接", () => 交接客户(id("甲"), "五号客", id("乙")));
    const r = 成(await 当("上级", () => 交接客户(id("甲"), "五号客", id("乙"))));
    expect(await 客("五号客")).toMatchObject({ salesOwnerId: id("甲") });
    await 都拒("替人确认交接", () => 确认交接(r.交接!));
    成(await 当("乙", () => 确认交接(r.交接!)));
    expect(await 客("五号客")).toMatchObject({ salesOwnerId: id("乙") });
    expect(await 项("五号项")).toMatchObject({ ownerId: id("乙") });
    expect(await raw.task.findUniqueOrThrow({ where: { id: "五号办" } })).toMatchObject({ ownerId: id("乙"), done: false });
    expect(await 红数("乙")).toBe(起 + 1);
  });

  it("6. 两份合同 → 回款 → 财务确认结算 → 提成固定，销售和财务的提成表里都有", async () => {
    await 建客户("六号客", "甲");
    await 建项目("六号项", "六号客", "甲", { phase: "订单", node: "首款支付", amount: 100_000, currency: "CNY" });
    const 合同 = (kind: string, amount: number) => 建合同Action("六号项", { kind, amount, currency: "CNY", contractNo: `${kind}-测` });
    await 都拒("建合同", () => 合同("主合同", 100_000));
    成(await 当("甲", () => 合同("主合同", 100_000)));
    成(await 当("甲", () => 合同("补充协议", 20_000)));
    const 合同们 = await raw.entProjectContract.findMany({ where: { projectId: "六号项" }, orderBy: { createdAt: "asc" } });
    expect(合计合同(合同们 as never, await 项("六号项"))).toMatchObject({ 数: 120_000, 币种: "CNY", 生效份数: 2 });
    expect(合同们.map((x) => x.amount).sort((a, b) => a - b)).toEqual([20_000, 100_000]);
    const 款 = { paidAt: 北京(现在).slice(0, 10), currency: "CNY", amount: 120_000 };
    await 都拒("记回款", () => 记回款("六号项", 款));
    成(await 当("甲", () => 记回款("六号项", 款)));
    const 笔 = await raw.entProjectPayment.findFirstOrThrow({ where: { projectId: "六号项" } });
    // c2 没有凭证那个开关：逐笔确认回款谁都做不了，财务确认的是结算（下面）
    await 都拒("确认回款", () => 确认回款Action(笔.id, "cash"), ["盯人", "教练", "甲", "财务"]);
    const 底 = () => 存项目底价("六号项", 80_000, { 结算币种: null, 底价: null, 底价币种: null });
    await 都拒("填底价", 底);
    成(await 当("甲", 底));
    await raw.projectMember.create({ data: { projectId: "六号项", userId: id("乙"), inviteStatus: "JOINED" } });
    const 分配 = () => 存提成分配("六号项", { [id("乙")]: 30 });
    await 都拒("分提成", 分配);
    成(await 当("总管", 分配));
    const 填 = () => 填项目结算("六号项", { 结算金额: 120_000, 币种: "CNY", 看到的: { 结算金额: null, 币种: null, 底价: 80_000, 底价币种: "CNY", 已开票金额: null } });
    await 都拒("填结算", 填);
    成(await 当("财务", 填));
    const 确 = () => 确认项目结算("六号项", { 结算金额: 120_000, 币种: "CNY", 底价: 80_000, 底价币种: "CNY" });
    await 都拒("确认结算", 确);
    成(await 当("财务", 确));
    const 固 = await raw.entCommission.findUniqueOrThrow({ where: { projectId: "六号项" } });
    expect(固).toMatchObject({ fixedDeal: 120_000, fixedBase: 80_000 });
    expect(固.fixedAt).not.toBeNull();
    const 提成表 = (n: 名) => 当(n, async () => {
      const ctx = { userId: id(n), userName: n, b: { ...DEFAULT_BUSINESS, projectMode: true }, recordOffset: 0, proposals: [] } as never;
      const r = (await TOOLS.find((t) => t.name === "query_records")!.run({ 表: "提成" }, ctx)) as { data: unknown };
      return JSON.stringify(r.data).includes(String(固.fixedTotal));
    });
    expect(固.fixedTotal).toBeGreaterThan(0);
    expect({ 甲: await 提成表("甲"), 财务: await 提成表("财务"), 外: await 提成表("外"), 盯人: await 提成表("盯人"), 教练: await 提成表("教练") })
      .toEqual({ 甲: true, 财务: true, 外: false, 盯人: false, 教练: false });
  });

  it("8. 内贸、外贸互相看不到公海：列表、领取都分线", async () => {
    await 建客户("内公海客", "上级");
    await 建客户("外海客", "外", "外贸");
    for (const c of ["内公海客", "外海客"]) await raw.customerPool.create({ data: { customerId: c, userId: id("总管"), reason: "手动", at: 前(1) } });
    const 列 = async (n: 名) => JSON.stringify(await 当(n, () => 读公海页(我(n) as never, {}, 1, 20)));
    const 有 = async (n: 名) => { const s = await 列(n); return ["内公海客", "外海客"].map((c) => s.includes(c)); };
    expect({ 甲: await 有("甲"), 外: await 有("外"), 总管: await 有("总管") }).toEqual({ 甲: [true, false], 外: [false, true], 总管: [true, true] });
    for (const [n, c] of [["甲", "外海客"], ["外", "内公海客"]] as const) {
      await 都拒("领别线公海", () => 领取([c]).then((r) => (r.ok && !r.updated ? { ok: false } : r)), [n]);
      expect((await 客(c)).pool).not.toBeNull();
    }
    expect(成(await 当("外", () => 领取(["外海客"]))).updated).toBe(1);
  });
});
