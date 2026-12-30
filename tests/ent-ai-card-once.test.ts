/** T-1361：带卡号的记沟通卡只落一次库（回包丢了、改了字都不重），撤销后能重写，没写成不留记号 */
import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "小王", email: "s1", role: "SALES", title: "", avatar: null } }));
const 留底 = vi.hoisted(() => ({ 开: false }));
vi.mock("@/lib/capability", async (原) => { const 真 = await 原<typeof import("@/lib/capability")>(); return { ...真, 新功能开着: (k: Parameters<typeof 真.新功能开着>[0]) => (k === "ai-card-trace" ? 留底.开 : 真.新功能开着(k)) }; });
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/enterprise/switch", () => ({ 企业版: () => true }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/business", async (原) => ({ ...(await 原<object>()), getBusiness: async () => ({ ...(await import("@/lib/business-config")).DEFAULT_BUSINESS, projectMode: true }) }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { dayjs } from "@/lib/utils";
import { applyProposal, undoProposal } from "@/app/(app)/dashboard/apply";
import { 记项目进程Action } from "@/app/(app)/projects/process-actions";
import { 发卡号, 画像卡撤了, 删卡记号, 状态记录, 删本卡记号, 记卡记号, 卡写记号 } from "@/lib/enterprise/ai-card-once";
import { 记原卡, 记确认, 关留底连接 } from "@/lib/enterprise/ai-card-trace";

let 客户 = "", 项目 = "";
afterAll(() => 关留底连接());

beforeEach(async () => {
  留底.开 = false;
  await resetDb();
  invalidateSettingsCache();
  mocks.user.id = (await prisma.user.create({ data: { email: "s1", name: "小王", title: "", role: "SALES", password: "x" } })).id;
  await prisma.entMember.create({ data: { userId: mocks.user.id, bizRole: "sales" } });
  客户 = (await prisma.customer.create({ data: { name: "客户甲", phone: "13800000001", salesOwnerId: mocks.user.id, contacts: { create: { name: "测试联系人", isPrimary: true } } } })).id;
  项目 = (await prisma.project.create({ data: { name: "项目一", customerId: 客户, ownerId: mocks.user.id, creatorId: mocks.user.id, phase: "商机", node: "明确需求" } })).id;
});

const 卡 = (content: string) => ({ id: "add_followup-1", kind: "add_followup" as const, customerId: 客户, customerName: "客户甲", projectId: 项目, type: "PHONE", title: "", content, occurredAt: dayjs().format("YYYY-MM-DD HH:mm"), reason: "测试" });
const 条数 = () => prisma.followUp.count({ where: { customerId: 客户 } });

describe("AI 记沟通卡只落一次库", () => {
  it("同时点两下、改字再点都只有一条；撤销后能重写", async () => {
    const 号 = { 卡号: "home:t1:add_followup-1" };
    const [a, b] = await Promise.all([applyProposal(卡("聊了报价方案"), 号), applyProposal(卡("聊了报价方案"), 号)]);
    expect([a.ok, b.ok]).toEqual([true, true]);
    const 改 = await applyProposal(卡("聊了报价方案和交期"), 号);
    expect(改.ok && 改.message).toContain("已经记过了");
    expect(await 条数()).toBe(1);
    expect(a.ok && a.撤销 && (await undoProposal(a.撤销)).ok).toBe(true);
    expect((await applyProposal(卡("聊了报价方案和交期"), 号)).ok).toBe(true);
    expect(await 条数()).toBe(1);
  });

  it("没写成不留记号，改好能再点", async () => {
    const 号 = { 卡号: "home:t2:add_followup-1" };
    expect((await applyProposal(卡(""), 号)).ok).toBe(false);
    expect(await prisma.entAiCardOnce.count()).toBe(0);
    expect((await applyProposal(卡("聊了报价方案"), 号)).ok).toBe(true);
    expect(await 条数()).toBe(1);
  });
});

const 项目卡 = (要卡点 = false) => ({ id: "project_followup-1", kind: "project_followup" as const, customerId: 客户, customerName: "客户甲", targetId: 项目, targetName: "项目一", type: "PHONE", content: "聊了报价方案", 下一步: "下周报方案", 下一步时间: dayjs().add(3, "day").format("YYYY-MM-DD HH:mm"), 要卡点, 卡点类型: "中度卡点", 影响等级: "", 阻碍原因: ["预算不够"], reason: "测试" });
const 成 = (r: { ok: boolean; error?: string }) => expect(r.ok ? "" : r.error).toBe("");

describe("AI 项目沟通卡只落一次库", () => {
  it("出卡编号每张不同", () => {
    expect(发卡号({ a: 1 }).卡号).not.toBe(发卡号({ a: 1 }).卡号);
  });

  it("再点、改字再点只有一条；那条删了回「后来删了」不再写；别人拿这个号查不到记号", async () => {
    const 号 = { 卡号: "n1" };
    成(await applyProposal(项目卡(), 号));
    const 改 = await applyProposal({ ...项目卡(), content: "聊了报价方案和交期" }, 号);
    expect(改.ok && 改.message).toContain("已经记过了");
    expect(await 条数()).toBe(1);
    await prisma.followUp.updateMany({ data: { deletedAt: new Date(1_800_000_000_000) } });
    const 删后 = await applyProposal(项目卡(), 号);
    expect(!删后.ok && 删后.error).toBe("这条记过，后来删了");
    expect(await 条数()).toBe(0); // 删掉的那条不计，0 = 没再写
    mocks.user.id = (await prisma.user.create({ data: { email: "s2", name: "小李", title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: mocks.user.id, bizRole: "sales" } });
    const 别人 = await applyProposal(项目卡(), 号);
    expect(别人.ok).toBe(false);
    expect(!别人.ok && 别人.error).not.toContain("记过");
    expect(await 条数()).toBe(0);
  });

  it("沟通记成了、卡点没在：再点只补发卡点，不重记沟通", async () => {
    const 号 = { 卡号: "n2" };
    成(await applyProposal(项目卡(true), 号));
    expect(await prisma.entBlocker.count()).toBe(1);
    await prisma.entBlocker.deleteMany();
    const 补 = await applyProposal(项目卡(true), 号);
    expect(补.ok && 补.message).toContain("已发布");
    expect(await prisma.entBlocker.count()).toBe(1);
    const 再 = await applyProposal(项目卡(true), 号);
    expect(再.ok && 再.message).toBe("已记下");
    expect([await prisma.entBlocker.count(), await 条数()]).toEqual([1, 1]);
  });

  it("客户没联系人转记进程：两次只有一条进程", async () => {
    await prisma.contact.deleteMany();
    const 号 = { 卡号: "n3" };
    const [a, b] = await Promise.all([applyProposal(项目卡(), 号), applyProposal(项目卡(), 号)]);
    成(a); 成(b);
    expect([await prisma.entProjectNote.count(), await 条数()]).toEqual([1, 0]);
  });

  it("「记成进程」键带卡号：再点、改字、再走确认都只有一条", async () => {
    const kind = (await import("@/lib/project/process-note-words")).默认进程类型;
    const 记 = (content: string) => 记项目进程Action(项目, { kind, content, 卡号: "n4" });
    成(await 记("聊了报价方案"));
    成(await 记("聊了报价方案和交期"));
    成(await applyProposal(项目卡(), { 卡号: "n4" }));
    expect([await prisma.entProjectNote.count(), await 条数()]).toEqual([1, 0]);
  });
});

const 回款卡 = (amount: number) => ({ id: "payment_add-1", kind: "payment_add" as const, customerId: 客户, customerName: "客户甲", targetId: 项目, targetName: "项目一", paidAt: dayjs().format("YYYY-MM-DD"), currency: "CNY", amount, reason: "测试" });
const 笔数 = () => prisma.entProjectPayment.count();

describe("AI 记回款卡只落一次库", () => {
  beforeEach(async () => { await prisma.project.update({ where: { id: 项目 }, data: { amount: 100000 } }); });

  it("连点、改了金额再点只有一笔；撤销后能重记；那笔删了回「后来改动了」", async () => {
    const 号 = { 卡号: "p1" };
    const [a, b] = await Promise.all([applyProposal(回款卡(1000) as never, 号), applyProposal(回款卡(1000) as never, 号)]);
    成(a); 成(b);
    const 改 = await applyProposal(回款卡(2000) as never, 号);
    expect(改.ok && 改.message).toContain("已经记过 CNY 1000");
    expect(await 笔数()).toBe(1);
    expect(a.ok && a.撤销 && (await undoProposal(a.撤销)).ok).toBe(true);
    成(await applyProposal(回款卡(2000) as never, 号));
    expect(await 笔数()).toBe(1);
    await prisma.entProjectPayment.deleteMany();
    const 删后 = await applyProposal(回款卡(2000) as never, 号);
    expect(!删后.ok && 删后.error).toBe("这条记过，后来改动了");
    expect(await 笔数()).toBe(0);
  });

  it("被拦不留记号，改好能再点", async () => {
    const 号 = { 卡号: "p2" };
    expect((await applyProposal(回款卡(-1) as never, 号)).ok).toBe(false);
    expect(await prisma.entAiCardOnce.count()).toBe(0);
    成(await applyProposal(回款卡(1000) as never, 号));
    expect(await 笔数()).toBe(1);
  });
});

describe("出卡留底：撤销（T-1672）", () => {
  const 号 = "home:t9:add_followup-1";
  const 行 = () => prisma.entAiCardTrace.findUniqueOrThrow({ where: { userId_cardNo: { userId: mocks.user.id, cardNo: 号 } } });
  const 出 = () => { 留底.开 = true; return 记原卡(mocks.user, [{ ...卡("聊了报价方案"), 卡号: 号 }]); };

  it("出卡、改一格确认、撤销、再确认：留底每步都对", async () => {
    await 出();
    expect(await 行()).toMatchObject({ result: "", changed: "" });
    const a = await applyProposal(卡("聊了交期"), { 卡号: 号 });
    expect(await 行()).toMatchObject({ result: "确认", confirmMode: "人点" });
    expect(JSON.parse((await 行()).changed).content).toEqual({ 原: "聊了报价方案", 新: "聊了交期" });
    expect(a.ok && a.撤销 && (await undoProposal(a.撤销)).ok).toBe(true);
    expect((await 行()).result).toBe("撤销");
    成(await applyProposal(卡("聊了报价方案"), { 卡号: 号, 来源: "粘贴直写" }));
    expect(await 行()).toMatchObject({ result: "确认", confirmMode: "自动", changed: "" });
  });

  it("撤销失败：留底不变", async () => {
    await 出();
    const a = await applyProposal(卡("聊了报价方案"), { 卡号: 号 });
    expect(a.ok && a.撤销).toBeTruthy();
    await prisma.followUp.deleteMany();
    expect((await undoProposal((a as { 撤销: Parameters<typeof undoProposal>[0] }).撤销)).ok).toBe(false);
    expect((await 行()).result).toBe("确认");
  });

  it("补画像卡撤了：凭写入留痕里的卡号标撤销，别人的不动；开关关着不查不写", async () => {
    await 出();
    await 记确认(null, mocks.user.id, 号, 卡("聊了报价方案"));
    const 痕 = (userId: string) => prisma.auditLog.create({ data: { userId, userName: "x", action: "ai_apply", entity: "Ai", entityId: "project_profile", summary: "x", detail: JSON.stringify({ 卡号: 号, 撤: "q1" }) } });
    await 痕("别人");
    await 画像卡撤了(mocks.user.id, { 号: "q1" });
    expect((await 行()).result).toBe("确认");
    await 痕(mocks.user.id);
    留底.开 = false;
    await 画像卡撤了(mocks.user.id, { 号: "q1" });
    expect((await 行()).result).toBe("确认");
    留底.开 = true;
    await 画像卡撤了(mocks.user.id, { 号: "q1" });
    expect((await 行()).result).toBe("撤销");
  });

  it("同一客户同一格确认过两张改状态卡：撤后一张，只有它标撤销", async () => {
    留底.开 = true;
    const 号们 = ["home:s:1", "home:s:2"];
    await 记原卡(mocks.user, 号们.map((n) => ({ ...卡("x"), 卡号: n })));
    const 键 = 状态记录("c9", "level");
    for (const [i, n] of 号们.entries()) {
      await 记确认(null, mocks.user.id, n, 卡("x"));
      await prisma.entAiCardOnce.create({ data: { userId: mocks.user.id, key: `${n}:1`, result: JSON.stringify({ 记录: 键, 客户: "c9", 摘要: "x" }), at: new Date(1_700_000_000_000 + i * 1000) } });
    }
    await 删卡记号(mocks.user.id, 键);
    expect((await prisma.entAiCardTrace.findMany({ orderBy: { cardNo: "asc" }, select: { result: true } })).map((x) => x.result)).toEqual(["确认", "撤销"]);
    expect(await prisma.entAiCardOnce.count()).toBe(1);
    await 删卡记号(mocks.user.id, 键);
    expect((await prisma.entAiCardTrace.findMany({ select: { result: true } })).map((x) => x.result)).toEqual(["撤销", "撤销"]);
    expect(await prisma.entAiCardOnce.count()).toBe(0);
  });

  // 真走确认和撤销两个入口：两张改跟进状态的卡
  const 甲 = "home:u:1", 乙 = "home:u:2";
  const 改到 = async (卡号: string, to: string) => {
    const 卡片 = { id: "set_status-1", kind: "set_status" as const, customerId: 客户, customerName: "客户甲", field: "followStatus" as const, to, reason: "测试" };
    留底.开 = true;
    await 记原卡(mocks.user, [{ ...卡片, 卡号 }]);
    const r = await applyProposal(卡片, { 卡号 });
    成(r);
    return (r as { 撤销: Parameters<typeof undoProposal>[0] }).撤销;
  };
  const 改回 = (followStatus: string) => prisma.customer.update({ where: { id: 客户 }, data: { followStatus } });
  const 现状 = async () => (await prisma.customer.findUniqueOrThrow({ where: { id: 客户 } })).followStatus;
  const 结果们 = async () => (await prisma.entAiCardTrace.findMany({ orderBy: { cardNo: "asc" }, select: { result: true } })).map((x) => x.result);
  const 记号们 = async () => (await prisma.entAiCardOnce.findMany({ orderBy: { key: "asc" }, select: { key: true } })).map((x) => x.key);

  it("甲改一次、乙再改一次：撤乙只标乙，再撤甲也标到甲", async () => {
    const 原 = await 现状();
    const a = await 改到(甲, "跟进中");
    const b = await 改到(乙, "意向较高");
    成(await undoProposal(b));
    expect(await 结果们()).toEqual(["确认", "撤销"]);
    expect(await 记号们()).toEqual([`${甲}:1`]);
    成(await undoProposal(a));
    expect(await 现状()).toBe(原);
    expect(await 结果们()).toEqual(["撤销", "撤销"]);
    expect(await 记号们()).toEqual([]);
  });

  it.each([
    ["凭据带号：点甲的撤销标到甲", true, ["撤销", "确认"], 乙],
    ["老凭据没有号：按最近那条", false, ["确认", "撤销"], 甲],
  ])("同一格两次改成同一个值，%s", async (_, 带号, 期望, 剩) => {
    const 原 = await 现状();
    const a = await 改到(甲, "跟进中");
    await 改回(原);
    await 改到(乙, "跟进中");
    expect((a as { 号?: string }).号).toBeTruthy();
    成(await undoProposal(带号 ? a : ({ ...a, 号: undefined } as never)));
    expect(await 结果们()).toEqual(期望);
    expect(await 记号们()).toEqual([`${剩}:1`]);
  });

  const 造两张 = async (几: number) => {
    const 键 = 状态记录("c9", "level");
    const 张们 = [];
    for (let i = 0; i < 几; i++) {
      const n = `home:r:${i}`;
      留底.开 = true;
      await 记原卡(mocks.user, [{ ...卡("x"), 卡号: n }]);
      await 记确认(null, mocks.user.id, n, 卡("x"));
      await prisma.entAiCardOnce.create({ data: { userId: mocks.user.id, key: `${n}:1`, result: JSON.stringify({ 记录: 键, 客户: "c9", 摘要: "x" }), at: new Date(1_700_000_000_000 + i * 1000) } });
      const 痕 = await prisma.auditLog.create({ data: { userId: mocks.user.id, userName: "x", action: "ai_apply", entity: "Ai", entityId: "set_status", summary: "x", detail: JSON.stringify({ 卡号: n }) } });
      张们.push({ i, 号: 痕.id });
    }
    return { 键, 张们 };
  };

  it("随机顺序撤同一格的几张：撤过的正好是撤销，记号只剩没撤的", async () => {
    const 种子 = Math.floor(Math.random() * 1e9);
    let x = 种子;
    const 随 = () => (x = (x * 48271 + 1) % 2147483647) / 2147483647;
    const { 键, 张们 } = await 造两张(4);
    const 剩 = [...张们], 序: number[] = [];
    while (剩.length) {
      const [张] = 剩.splice(Math.floor(随() * 剩.length), 1);
      序.push(张.i);
      await 删卡记号(mocks.user.id, 键, 张.号);
      const 话 = `种子 ${种子}，撤的顺序 ${序.join(",")}`;
      expect(await 结果们(), 话).toEqual(张们.map((z) => (序.includes(z.i) ? "撤销" : "确认")));
      expect(await 记号们(), 话).toEqual(张们.filter((z) => !序.includes(z.i)).map((z) => `home:r:${z.i}:1`));
    }
  });

  it("开关关着：带号撤也只跑那一句删，不另查、不开事务、不建单独连接", async () => {
    const { 键, 张们 } = await 造两张(2);
    留底.开 = false;
    await 关留底连接();
    // 不给 prisma.$transaction 装替身（还原后会自己调自己，撑爆内存）；「不开事务」由下面占住主连接那条带号的用例核
    const 查 = [vi.spyOn(prisma.auditLog, "findFirst"), vi.spyOn(prisma.entAiCardOnce, "findFirst")];
    try {
      await 删卡记号(mocks.user.id, 键, 张们[0].号);
      for (const s of 查) expect(s).not.toHaveBeenCalled();
      // 替身真拦得到：开着时同一个调用会去查留痕和记号
      留底.开 = true;
      await 删卡记号(mocks.user.id, "没有这条", "没有这个号");
      for (const s of 查) expect(s).toHaveBeenCalled();
      留底.开 = false;
      await 关留底连接();
    } finally { for (const s of 查) s.mockRestore(); }
    expect((globalThis as { __留底连接?: unknown }).__留底连接).toBeUndefined();
    expect(await 记号们()).toEqual([]);
    expect(await 结果们()).toEqual(["确认", "确认"]);
  });

  it.each([false, true])("主连接被别的事务占住 3 秒，删记号照样成（留底开关 %s）", async (开) => {
    if (开) await 出();
    await prisma.entAiCardOnce.create({ data: { userId: mocks.user.id, key: `${号}:1`, result: JSON.stringify({ 记录: "r7", 客户: "c1", 摘要: "x" }), at: new Date() } });
    const 占 = prisma.$transaction(async (tx) => { await tx.user.count(); await new Promise((r) => setTimeout(r, 3000)); }, { timeout: 8000 });
    await new Promise((r) => setTimeout(r, 50));
    await 删卡记号(mocks.user.id, "r7", "没有这个号");
    await 占;
    expect(await prisma.entAiCardOnce.count()).toBe(0);
  }, 15000);

  it("只删本卡记号（下一步撤销走这条）：留底标撤销", async () => {
    await 出();
    await 卡写记号.run({ 用户id: mocks.user.id, key: `${号}:1`, 摘要: "x", 交: 卡("聊了报价方案") }, () => prisma.$transaction((tx) => 记卡记号(tx, mocks.user.id, { 记录: "r1", 客户: 客户 })));
    expect((await 行()).result).toBe("确认");
    await 删本卡记号(mocks.user.id, `${号}:1`);
    expect((await 行()).result).toBe("撤销");
    expect(await prisma.entAiCardOnce.count()).toBe(0);
  });
});
