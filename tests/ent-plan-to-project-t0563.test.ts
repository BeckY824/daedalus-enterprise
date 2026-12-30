/**
 * T-0563 联动 D：首页 AI 跟进计划建议卡在企业版项目模式里写到项目的下一步。
 * 0 / 1 / 3 个进行中项目、公海项目、已结局项目；多项目默认选最近到期、可改选；他人项目 / 非进行中项目被服务端拒；无权限角色拒。
 * 时钟注入 T0（固定毫秒常量），号码 138 0000 段，数据编造。真 AI 接口留给 3703 实操。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "t", role: "SALES", title: "" } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { applyProposal } from "@/app/(app)/dashboard/apply";
import { 计划可选项目 } from "@/app/(app)/dashboard/plan-target-actions";
import { 默认落点项目, 写项目下一步 } from "@/lib/agent/plan-to-project";
import { readFileSync } from "node:fs";
import { 下一步文字上限 } from "@/lib/project/project-fields";
import { 解析相对日期 } from "@/lib/agent/plan-relative-date";
import { 北京日 } from "./helpers/beijing-date";
import { buildProposal, type Proposal } from "@/lib/agent/proposals";
import { 按日期近到远 } from "@/lib/agent/plan-order";
import { TOOL_MAP } from "@/lib/agent/tools";
import { getBusiness } from "@/lib/business";

afterAll(() => prisma.$disconnect());
const T0 = 1_700_000_000_000;
const 天 = 86_400_000;
const 日 = (n: number) => 北京日(new Date(T0 + n * 天));
let 我: string, 他: string, 观察: string, 客户: string;
const 当 = (id: string) => { mocks.user = { ...mocks.user, id, name: id }; };
let 序 = 0;
const 卡 = (补: Record<string, unknown> = {}) => ({
  id: `p${++序}`, kind: "add_plan" as const, customerId: 客户, customerName: "编造公司", reason: "测试",
  subject: "确认报价细节", plannedAt: 日(3), method: "电话沟通", ...补,
});
const 项目 = (name: string, 补: Record<string, unknown> = {}) =>
  prisma.project.create({ data: { name, customerId: 客户, ownerId: 我, creatorId: 我, phase: "商机", node: "需求确认", ...补 } as never });

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(T0));
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  const 人 = async (email: string, bizRole: string, line: string | null = null) => {
    const id = (await prisma.user.create({ data: { email, name: email, title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: id, bizRole, line } });
    return id;
  };
  await 人("boss", "director");
  我 = await 人("yi", "sales", "内贸");
  他 = await 人("bing", "sales", "内贸");
  观察 = await 人("fin", "finance");
  await setSetting("business", { projectMode: true });
  invalidateSettingsCache();
  客户 = (await prisma.customer.create({ data: { name: "编造公司", phone: "13800000001", salesOwnerId: 我 } })).id;
  当(我);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); 忘掉企业版范围(); });

const 取 = (id: string) => prisma.project.findUniqueOrThrow({ where: { id }, select: { nextStepAt: true, nextStepText: true } });
const 计划数 = () => prisma.followPlan.count({ where: { customerId: 客户 } });

describe("AI 跟进计划卡 · 落点", () => {
  it("0 个进行中项目：照旧写客户跟进计划", async () => {
    const r = await applyProposal(卡() as never);
    expect(r).toMatchObject({ ok: true });
    expect(await 计划数()).toBe(1);
  });
  it("1 个进行中项目：写到项目下一步（时间 + 文字），不另建客户计划", async () => {
    const p = await 项目("甲项目");
    const r = await applyProposal(卡() as never);
    expect(r).toMatchObject({ ok: true, 项目: p.id });
    const 后 = await 取(p.id);
    expect(后.nextStepText).toBe("确认报价细节");
    expect(北京日(后.nextStepAt!)).toBe(日(3));
    expect(await 计划数()).toBe(0);
  });
  it("3 个进行中项目：不带选择 = 默认下一步最近到期的；带选择 = 写选的", async () => {
    const a = await 项目("甲", { nextStepAt: new Date(T0 + 9 * 天) });
    const b = await 项目("乙", { nextStepAt: new Date(T0 + 2 * 天) });
    const c = await 项目("丙", { nextStepAt: new Date(T0 + 5 * 天) });
    expect((await 计划可选项目(客户))).toMatchObject({ ok: true, 默认: b.id });
    await applyProposal(卡({ plannedAt: 日(1) }) as never); // 比现有的近才进下一步（没标两件都留，T-1373）
    expect((await 取(b.id)).nextStepText).toBe("确认报价细节");
    expect((await 取(a.id)).nextStepText).toBeNull();
    await applyProposal(卡({ projectId: c.id, subject: "改选丙", plannedAt: 日(1) }) as never);
    expect((await 取(c.id)).nextStepText).toBe("改选丙");
    expect((await 取(a.id)).nextStepText).toBeNull();
  });
  it("默认选：都没有下一步选最近更新的", () => {
    const m = (id: string, 刻: number) => ({ id, name: id, nextStepAt: null, nextStepText: null, updatedAt: new Date(刻) });
    expect(默认落点项目([m("x", T0), m("y", T0 + 天), m("z", T0 - 天)])).toBe("y");
    expect(默认落点项目([])).toBeNull();
  });
  it("公海项目 / 已结局项目：不算进行中，照旧写客户跟进计划", async () => {
    await 项目("海里", { pooledAt: new Date(T0) });
    await 项目("已丢", { result: "丢单" });
    const r = await applyProposal(卡() as never);
    expect(r).toMatchObject({ ok: true });
    expect(await 计划数()).toBe(1);
  });
  it("选了别人客户的项目 / 公海 / 已结局项目：服务端拒，什么都不写", async () => {
    await 项目("自己的");
    const 别客 = await prisma.customer.create({ data: { name: "别家", phone: "13800000002", salesOwnerId: 我 } });
    const 别 = await prisma.project.create({ data: { name: "别家项目", customerId: 别客.id, ownerId: 我, creatorId: 我, phase: "商机", node: "需求确认" } as never });
    const 海 = await 项目("海里", { pooledAt: new Date(T0) });
    const 丢 = await 项目("已丢", { result: "丢单" });
    for (const id of [别.id, 海.id, 丢.id]) {
      const r = await applyProposal(卡({ projectId: id }) as never);
      expect(r).toMatchObject({ ok: false });
    }
    expect((await 取(别.id)).nextStepText).toBeNull();
    expect(await 计划数()).toBe(0);
  });
  it("别人负责的项目：服务端拒（无写权限），不退回写客户计划", async () => {
    const p = await 项目("他的项目", { ownerId: 他 });
    const r = await applyProposal(卡({ projectId: p.id }) as never);
    expect(r).toMatchObject({ ok: false });
    expect((await 取(p.id)).nextStepText).toBeNull();
    const r2 = await applyProposal(卡() as never);
    expect(r2).toMatchObject({ ok: false });
    expect(await 计划数()).toBe(0);
  });
  it("无权限角色（财务）：拒，项目不动", async () => {
    const p = await 项目("甲");
    当(观察);
    const r = await applyProposal(卡({ projectId: p.id }) as never);
    expect(r).toMatchObject({ ok: false });
    expect((await 取(p.id)).nextStepText).toBeNull();
  });
  it("计划可选项目只给我能写的进行中项目", async () => {
    const a = await 项目("甲");
    await 项目("他的", { ownerId: 他 });
    await 项目("已丢", { result: "丢单" });
    const r = await 计划可选项目(客户);
    expect(r).toMatchObject({ ok: true, 项目们: [{ id: a.id, name: "甲" }] });
  });
  it("早于今天的时间拒（北京日界）", async () => {
    await 项目("甲");
    const r = await applyProposal(卡({ plannedAt: 日(-2) }) as never);
    expect(r).toMatchObject({ ok: false });
  });
});

describe("相对日期按北京日界解析（D15，注入时钟）", () => {
  it("今天 / 明天 / 周X / 下周X / 下下周X", () => {
    const 今 = new Date(T0);
    expect(解析相对日期("今天", 今)).toBe(日(0));
    expect(解析相对日期("明天", 今)).toBe(日(1));
    expect(解析相对日期("后天", 今)).toBe(日(2));
    const 周 = (n: string) => new Date(解析相对日期(n, 今)! + "T00:00:00Z").getUTCDay();
    expect(周("下周三")).toBe(3);
    const 差 = (n: string) => (new Date(解析相对日期(n, 今)! + "T00:00:00Z").getTime() - new Date(日(0) + "T00:00:00Z").getTime()) / 天;
    expect(差("下周三")).toBeGreaterThan(0);
    expect(差("下周三")).toBeLessThanOrEqual(13);
    expect(差("下下周三") - 差("下周三")).toBe(7);
    expect(解析相对日期("随便", 今)).toBeNull();
  });
  it("日界按北京：UTC 傍晚已是北京次日", () => {
    const 零点 = T0 - (T0 % 天); // 某个 UTC 零点
    const 傍晚 = new Date(零点 + 18 * 3600_000); // 北京已是次日 02:00
    expect(解析相对日期("今天", 傍晚)).toBe(北京日(new Date(零点 + 天 + 12 * 3600_000)));
  });
  it("buildProposal 认「下周三」并带 projectId", () => {
    const r = buildProposal("p", "add_plan", { id: "c", name: "x" }, { reason: "r", plannedAt: "下周三", subject: "s", method: "电话沟通", projectId: "pj" }, { sources: [], fields: [], grades: [] } as never, new Date(T0));
    expect(r).toMatchObject({ ok: true, proposal: { projectId: "pj", plannedAt: 解析相对日期("下周三", new Date(T0)) } });
  });
});

describe("T-0563 审后修复", () => {
  const 现在 = new Date(T0);
  const 我人 = () => ({ id: 我, name: "yi", role: "SALES" });
  it("必改1：写项目下一步的查与写在同一事务（查完再写），条件不满足不写", async () => {
    const 源 = readFileSync("src/lib/agent/plan-to-project.ts", "utf8");
    expect(/写项目下一步[\s\S]*查完再写\(async \(tx\)/.test(源)).toBe(true);
    const 海 = await 项目("核完被放海", { pooledAt: new Date(T0) });
    const 丢 = await 项目("核完点结局", { result: "丢单" });
    for (const p of [海, 丢]) {
      const r = await 写项目下一步(我人(), p.id, "不该写", 日(2), 现在);
      expect(r).toMatchObject({ ok: false });
      expect((await 取(p.id)).nextStepText).toBeNull();
    }
    const 审计 = await prisma.auditLog.count({ where: { entity: "Project" } });
    expect(审计).toBe(0);
  });
  it("必改2：不是项目模式 → 项目们 = null", async () => {
    await 项目("甲");
    vi.stubEnv("CRM_ENTERPRISE", "0");
    invalidateSettingsCache();
    expect(await 计划可选项目(客户)).toMatchObject({ ok: true, 项目们: null });
  });
  it("必改3：同批同一客户多张 add_plan：第一张写项目，后面退回写客户计划、不覆盖", async () => {
    const p = await 项目("甲");
    const r1 = await applyProposal(卡({ subject: "第一张" }) as never, { 同批已占客户: [] });
    expect(r1).toMatchObject({ ok: true, 项目: p.id });
    expect((r1 as { message: string }).message).not.toContain("替换了原来的下一步");
    const r2 = await applyProposal(卡({ subject: "第二张" }) as never, { 同批已占客户: [客户] });
    expect(r2).toMatchObject({ ok: true, 退回: true });
    expect((r2 as { message: string }).message).toContain("没有覆盖");
    expect((await 取(p.id)).nextStepText).toBe("第一张");
    expect(await 计划数()).toBe(1);
  });
  it("回执：没标、旧的更远 → 两件都写明，旧的进客户计划", async () => {
    const p = await 项目("甲", { nextStepAt: new Date(T0 + 5 * 天), nextStepText: "旧的" });
    const r = await applyProposal(卡({ subject: "新的" }) as never);
    expect((r as { message: string }).message).toContain(`「新的」${日(3).slice(5)}当下一步；原来那件「旧的」${日(5).slice(5)}`);
    expect(await 计划数()).toBe(1);
    expect((await 取(p.id)).nextStepText).toBe("新的");
  });
  it("⑤ 有进行中项目但都不是我负责：拒；可选项目回 有进行中但不能写", async () => {
    await 项目("他的", { ownerId: 他 });
    expect(await 计划可选项目(客户)).toMatchObject({ ok: true, 项目们: [], 有进行中但不能写: true });
    expect(await applyProposal(卡() as never)).toMatchObject({ ok: false });
    expect(await 计划数()).toBe(0);
  });
  it("下一步文字按常量截断；时间和文字都没变不写不留痕", async () => {
    const p = await 项目("甲");
    const 长 = "字".repeat(下一步文字上限 + 20);
    expect((await 写项目下一步(我人(), p.id, 长, 日(3), 现在)).ok).toBe(true);
    expect((await 取(p.id)).nextStepText).toHaveLength(下一步文字上限);
    const 前 = await prisma.auditLog.count({ where: { entity: "Project", entityId: p.id } });
    const r = await 写项目下一步(我人(), p.id, 长, 日(3), 现在);
    expect(r).toMatchObject({ ok: true, 替换: false });
    expect(await prisma.auditLog.count({ where: { entity: "Project", entityId: p.id } })).toBe(前);
  });
  it("④ 周X：本周没过（含今天）用本周，已过顺延下周；下周X 不变", () => {
    const 周三 = new Date(T0); // 北京周三
    const 周五 = new Date(T0 + 2 * 天); // 北京周五
    expect(解析相对日期("周三", 周三)).toBe(日(0));
    expect(解析相对日期("本周三", 周三)).toBe(日(0));
    expect(解析相对日期("这周五", 周三)).toBe(日(2));
    expect(解析相对日期("周三", 周五)).toBe(日(7));
    expect(解析相对日期("这周三", 周五)).toBe(日(7));
    expect(解析相对日期("下周三", 周三)).toBe(日(7));
    expect(解析相对日期("下下周三", 周三)).toBe(日(14));
    expect(解析相对日期("周日", 周三)).toBe(日(4));
  });
  it("必改2：批量确认不清空已占客户；撤销成功把客户还回集合；项目那句由 ApplyResult 带", () => {
    const 批 = readFileSync("src/components/ProposalBatch.tsx", "utf8");
    expect(批).not.toContain("已占客户.current.clear");
    const 卡 = readFileSync("src/components/ProposalCard.tsx", "utf8");
    expect(卡).toContain("批?.已占客户?.current.delete(占着.current)");
    expect(readFileSync("src/packs/feishu/lib/feishu-card-action.ts", "utf8")).not.toContain('split("；").pop()');
  });
});

describe("T-1364 几张一起写：最近的进项目下一步", () => {
  const 一张 = (n: number, subject: string) => 卡({ subject, plannedAt: 日(n) }) as never;
  const 计划们 = () => prisma.followPlan.findMany({ where: { customerId: 客户 }, orderBy: { plannedAt: "asc" } });
  const 况 = async (id: string) => { const x = await 取(id); return [x.nextStepText, x.nextStepAt ? 北京日(x.nextStepAt) : null]; };

  it("按日期从近到远排，没日期的排最后，别种卡位置不动", () => {
    const 们 = [{ kind: "add_followup" }, { kind: "add_plan", plannedAt: 日(9) }, { kind: "add_plan", plannedAt: "" }, { kind: "add_plan", plannedAt: 日(2) }];
    expect(按日期近到远(们, (x) => x).map((x) => x.plannedAt)).toEqual([undefined, 日(2), 日(9), ""]);
  });
  it("先点了远的、再点近的：下一步是近的，远的记成客户计划", async () => {
    const p = await 项目("甲");
    await applyProposal(一张(8, "远的"), { 同批多张: true });
    const r = await applyProposal(一张(2, "近的"), { 同批多张: true, 同批已占客户: [客户] });
    expect(r).toMatchObject({ ok: true, 项目: p.id });
    expect((r as { message: string }).message).toContain("改记成了客户跟进计划");
    expect(await 况(p.id)).toEqual(["近的", 日(2)]);
    expect((await 计划们()).map((x) => [x.subject, 北京日(x.plannedAt)])).toEqual([["远的", 日(8)]]);
  });
  it("先点了近的、再点远的（页面刷过、不带已占）：近的不被顶掉", async () => {
    const p = await 项目("甲");
    await applyProposal(一张(2, "近的"), { 同批多张: true });
    const r = await applyProposal(一张(8, "远的"), { 同批多张: true });
    expect(r).toMatchObject({ ok: true, 退回: true });
    expect(await 况(p.id)).toEqual(["近的", 日(2)]);
    expect((await 计划们()).map((x) => x.subject)).toEqual(["远的"]);
  });
  it("近的那件已经过期或清掉了：远的进下一步，不另记计划", async () => {
    const p = await 项目("甲", { nextStepAt: new Date(T0 - 2 * 天), nextStepText: "做过的" });
    await applyProposal(一张(8, "远的"), { 同批多张: true, 同批已占客户: [客户] });
    expect(await 况(p.id)).toEqual(["远的", 日(8)]);
    await prisma.project.update({ where: { id: p.id }, data: { nextStepAt: null, nextStepText: null } });
    await applyProposal(一张(9, "更远"), { 同批多张: true, 同批已占客户: [客户] });
    expect(await 况(p.id)).toEqual(["更远", 日(9)]);
    expect(await 计划数()).toBe(0);
  });
  it("只有一张、没标：两件都在，远的进客户计划", async () => {
    const p = await 项目("甲", { nextStepAt: new Date(T0 + 2 * 天), nextStepText: "原定" });
    const r = await applyProposal(一张(8, "另一件"));
    expect((r as { message: string }).message).toContain(`项目下一步还是「原定」${日(2).slice(5)}`);
    expect((r as { message: string }).message).toContain(`「另一件」${日(8).slice(5)}记进了客户跟进计划`);
    expect(await 况(p.id)).toEqual(["原定", 日(2)]);
    expect(await 计划数()).toBe(1);
  });
});

describe("T-1364 审出的 4 条：改期认同一件、认不准点名、同批沿用项目、回执不自相矛盾", () => {
  const 张 = (n: number, subject: string, 补 = {}) => 卡({ subject, plannedAt: 日(n), ...补 }) as never;
  const 况 = async (id: string) => { const x = await 取(id); return [x.nextStepText, x.nextStepAt ? 北京日(x.nextStepAt) : null]; };
  const 计划 = async () => (await prisma.followPlan.findMany({ where: { customerId: 客户 }, orderBy: { plannedAt: "asc" } })).map((x) => [x.subject, 北京日(x.plannedAt)]);
  type 果 = { ok: boolean; message?: string; 项目?: string; 点名?: string };
  const 逐张 = async (们: never[]) => {
    const 占: string[] = []; const 出: 果[] = []; let 首项目: string | undefined;
    for (const c of 们) {
      const r = (await applyProposal(c, { 同批多张: true, 同批已占客户: [...占], ...(首项目 ? { 同批项目: 首项目 } : {}) })) as 果;
      if (r.项目) { 占.push(客户); 首项目 ??= r.项目; }
      出.push(r);
    }
    return 出;
  };
  const 下一步项目 = (n: number, text: string, name = "甲") => 项目(name, { nextStepAt: new Date(T0 + n * 天), nextStepText: text });

  const 标 = (p: { id: string }, n: number, 事: string) => ({ 改下一步: { 项目: p.id, 事, 时: new Date(T0 + n * 天).toISOString() } });
  const 合并确认 = (们: never[]) => 逐张(按日期近到远(们, (x) => x as { kind: string }) as never[]);
  it("A 改晚：现有上门改到第5天，另有第8天寄样", async () => {
    const p = await 下一步项目(2, "上门拜访");
    await 合并确认([张(5, "上门拜访", 标(p, 2, "上门拜访")), 张(8, "寄样品")]);
    expect([await 况(p.id), await 计划()]).toEqual([["上门拜访", 日(5)], [["寄样品", 日(8)]]]);
  });
  it("B 改早：现有上门第8天改到第2天，另有第5天寄样", async () => {
    const p = await 下一步项目(8, "上门拜访");
    await 合并确认([张(2, "上门拜访", 标(p, 8, "上门拜访")), 张(5, "寄样品")]);
    expect([await 况(p.id), await 计划()]).toEqual([["上门拜访", 日(2)], [["寄样品", 日(5)]]]);
  });
  it.each([["原来更早", 2], ["原来更晚", 4]])("G/H %s：第3天报价、上门改到第5天 → 下一步是报价，旧日子不留", async (_名, 原) => {
    const p = await 下一步项目(原, "上门拜访");
    await 合并确认([张(3, "报价"), 张(5, "去工厂看看", 标(p, 原, "上门拜访"))]);
    expect([await 况(p.id), await 计划()]).toEqual([["报价", 日(3)], [["去工厂看看", 日(5)]]]);
  });
  it("卡出来以后同事改了原来那件的日子：第一次不写、回现在的样子；第二次换日子", async () => {
    const p = await 下一步项目(3, "上门拜访");
    const c = 张(5, "上门拜访", 标(p, 2, "上门拜访")) as unknown as Record<string, unknown>;
    const r = await applyProposal(c as never) as { ok: boolean; error: string; 改下一步: unknown };
    expect(r).toMatchObject({ ok: false, 改下一步: 标(p, 3, "上门拜访").改下一步 });
    expect([await 况(p.id), await 计划()]).toEqual([["上门拜访", 日(3)], []]);
    const 二 = { ...c, 改下一步: r.改下一步 } as never;
    const r2 = await applyProposal(二) as { ok: boolean; message: string };
    expect(r2.message).toContain(`「上门拜访」从 ${日(3).slice(5)} 改到 ${日(5).slice(5)}`);
    expect(await applyProposal(二)).toEqual(r2);
    expect([await 况(p.id), await 计划()]).toEqual([["上门拜访", 日(5)], []]);
  });
  it("退回后现在那件是另一件事：再点按新加一条记，两件都留", async () => {
    const p = await 下一步项目(2, "别人刚改的");
    const c = 张(5, "上门拜访", 标(p, 2, "上门拜访")) as unknown as Record<string, unknown>;
    const r = await applyProposal(c as never) as { ok: boolean; error: string; 改下一步: unknown };
    expect(r).toMatchObject({ ok: false, 改下一步: { 事: "别人刚改的", 另记: true } });
    expect(r.error).toContain(`现在的下一步是「别人刚改的」${日(2).slice(5)}`);
    expect(await applyProposal({ ...c, 改下一步: r.改下一步 } as never)).toMatchObject({ ok: true });
    expect([await 况(p.id), await 计划()]).toEqual([["别人刚改的", 日(2)], [["上门拜访", 日(5)]]]);
  });
  it("原来那件已办完：先不写，再确认一次才记", async () => {
    const p = await 项目("甲");
    const c = 张(5, "上门拜访", 标(p, 2, "上门拜访")) as unknown as Record<string, unknown>;
    const r = await applyProposal(c as never) as { error: string; 改下一步: unknown };
    expect(r.error).toContain("原来那件已办完");
    expect((await 况(p.id))[0]).toBeNull();
    expect(await applyProposal({ ...c, 改下一步: r.改下一步 } as never)).toMatchObject({ ok: true });
    expect(await 况(p.id)).toEqual(["上门拜访", 日(5)]);
  });
  it("同一天卡上只有日期：钟点照旧、不说改期；换钟点写从几点到几点", async () => {
    const p = await 下一步项目(2, "上门拜访");
    const r = await applyProposal(张(2, "上门拜访", 标(p, 2, "上门拜访"))) as { message: string };
    expect(r.message).not.toContain("改期");
    expect((await 取(p.id)).nextStepAt!.getTime()).toBe(Math.floor((T0 + 2 * 天) / 60_000) * 60_000); // 写库到分钟
    const 晚 = new Date(T0 + 2 * 天 + 3_600_000).toISOString();
    const r2 = await applyProposal(卡({ subject: "上门拜访", plannedAt: 晚, 改下一步: { 项目: p.id, 事: "上门拜访", 时: (await 取(p.id)).nextStepAt!.toISOString() } }) as never) as { message: string };
    expect(r2.message).toMatch(/从 \d\d:\d\d 改到 \d\d:\d\d/);
    expect(await 计划()).toEqual([]);
  });
  it("原来那件没写事：回执写「原来约的」哪天改到哪天", async () => {
    const p = await 项目("甲", { nextStepAt: new Date(T0 + 2 * 天) });
    const r = await applyProposal(张(5, "上门拜访", 标(p, 2, ""))) as { message: string };
    expect(r.message).toContain(`原来约的 ${日(2).slice(5)} 改到 ${日(5).slice(5)}`);
  });
  it("C 两个项目都过期：第二张不许写到另一个项目", async () => {
    const p = await 下一步项目(-5, "甲旧");
    const q = await 下一步项目(-3, "乙旧", "乙");
    await 逐张([张(2, "报价"), 张(5, "寄样品")]);
    expect([await 况(p.id), await 况(q.id), await 计划()]).toEqual([["报价", 日(2)], ["乙旧", 日(-3)], [["寄样品", 日(5)]]]);
  });
  it("卡上指明了乙：不被同批项目盖掉", async () => {
    const p = await 下一步项目(-5, "甲旧");
    const q = await 下一步项目(-3, "乙旧", "乙");
    await 逐张([张(2, "报价"), 张(5, "寄样品", { projectId: q.id })]);
    expect([await 况(p.id), await 况(q.id)]).toEqual([["报价", 日(2)], ["寄样品", 日(5)]]);
  });
  it("D 同一天另有一件：新的进下一步，原来那件另记客户计划，回执点名、不说没另建", async () => {
    const p = await 下一步项目(2, "寄合同");
    const [r] = await 逐张([张(2, "报价"), 张(5, "寄样品")]);
    expect([await 况(p.id), await 计划()]).toEqual([["报价", 日(2)], [["寄合同", 日(2)], ["寄样品", 日(5)]]]);
    expect(r.message).toContain(`「寄合同」${日(2).slice(5)}`);
    expect(r.message).not.toContain("没有另建");
  });
  it("换下日子更远的另一件：回执点名、不说没另建", async () => {
    await 下一步项目(8, "寄合同");
    const [r] = await 逐张([张(2, "报价"), 张(5, "寄样品")]);
    expect(r.message).toContain(`「寄合同」${日(8).slice(5)}日子更远`);
    expect(r.message).not.toContain("没有另建");
  });
  it("文字对不上且更晚：下一步不动，回执带现有那件的文字和日子", async () => {
    const p = await 下一步项目(2, "寄合同");
    const [r] = await 逐张([张(5, "上门拜访"), 张(8, "寄样品")]);
    expect((await 况(p.id))).toEqual(["寄合同", 日(2)]);
    expect(r.message).toContain(`「寄合同」${日(2).slice(5)}`);
    expect(r.点名).toContain("请到项目里改下一步");
  });
  it.each([
    ["寄样品", "寄样品后回访"], ["出报价", "出报价后跟进"], ["上门拜访", "上门拜访后出报价"], ["确认报价", "催客户确认报价"],
    ["出报价", "催报价"], ["寄样", "寄样后回访"],
  ])("F 没标的两件 %s / %s：文字再像，旧的也不丢", async (原, 新) => {
    const p = await 下一步项目(2, 原);
    await 逐张([张(5, 新), 张(8, "签合同")]);
    expect([await 况(p.id), await 计划()]).toEqual([[原, 日(2)], [[新, 日(5)], ["签合同", 日(8)]]]);
  });
});

describe("T-1373 拟卡给改期标记：模型只说是不是，标记由服务端拼", () => {
  const ctx = async () => ({ userId: 我, userName: "yi", b: await getBusiness(), recordOffset: 0, proposals: [] as (Proposal & { 改下一步?: { 事: string } })[] });
  const 拟 = (c: Awaited<ReturnType<typeof ctx>>, 补: Record<string, unknown>) =>
    TOOL_MAP.get("propose_plan")!.run({ id: 客户, subject: "上门拜访", plannedAt: 日(5), reason: "测", ...补 }, c);
  const 原时 = () => new Date(T0 + 2 * 天);
  const 现有 = (补: Record<string, unknown> = {}) => 项目("甲", { nextStepAt: 原时(), nextStepText: "上门拜访", ...补 });

  it("没见过原来那件：先不出卡，回现在的事和日子；再带一次才出，标记是库里现值；模型给的对象形式丢掉", async () => {
    const p = await 现有();
    const c = await ctx();
    const 头 = await 拟(c, { 改下一步: true });
    expect(头).toMatchObject({ 待重调: true, data: { 现在的下一步: "上门拜访", 日期: 日(2) } });
    expect(c.proposals).toHaveLength(0);
    await 拟(c, { 改下一步: true });
    expect(c.proposals[0].改下一步).toEqual({ 项目: p.id, 事: "上门拜访", 时: 原时().toISOString() });
    const d = await ctx();
    await 拟(d, { 改下一步: { 项目: p.id, 事: "编的", 时: "x" } });
    expect(d.proposals).toHaveLength(1);
    expect(d.proposals[0].改下一步).toBeUndefined();
  });
  it("查客户回过下一步的直接认；没带布尔的照常出卡不多一轮", async () => {
    await 现有();
    const c = await ctx();
    await TOOL_MAP.get("get_customer")!.run({ id: 客户 }, c);
    await 拟(c, { 改下一步: true });
    expect(c.proposals[0].改下一步).toMatchObject({ 事: "上门拜访" });
    const d = await ctx();
    await 拟(d, {});
    expect(d.proposals).toHaveLength(1);
    expect(d.proposals[0].改下一步).toBeUndefined();
  });
  it("两个进行中项目 / 不能写 / 没有下一步：当没给，照常出卡", async () => {
    const p = await 现有({ ownerId: 他 });
    const 出 = async () => { const c = await ctx(); await 拟(c, { 改下一步: true }); return c.proposals; };
    expect((await 出())[0].改下一步).toBeUndefined();
    await prisma.project.update({ where: { id: p.id }, data: { ownerId: 我, nextStepAt: null } });
    expect((await 出())[0].改下一步).toBeUndefined();
    await prisma.project.update({ where: { id: p.id }, data: { nextStepAt: 原时() } });
    await 项目("乙");
    expect((await 出())[0].改下一步).toBeUndefined();
  });
  it("公海客户：回给模型的、卡上标记里的都打码，不带出原号", async () => {
    await 现有({ nextStepText: "打 13800000009 约上门" });
    await prisma.customerPool.create({ data: { customerId: 客户 } as never });
    const c = await ctx();
    const 头 = await 拟(c, { 改下一步: true });
    expect(JSON.stringify(头.data)).not.toContain("13800000009");
    await 拟(c, { 改下一步: true });
    expect(c.proposals[0].改下一步?.事).toContain("约上门");
    expect(JSON.stringify(c.proposals)).not.toContain("13800000009");
  });
  it("同一天已有别的事的卡、这次是改期：各出一张，不并（T-1373 总控定）；再调不多出", async () => {
    await 现有();
    const c = await ctx();
    await 拟(c, { subject: "出报价" });
    await 拟(c, { 改下一步: true });
    await 拟(c, { 改下一步: true });
    await 拟(c, { 改下一步: true });
    expect(c.proposals).toHaveLength(2);
    expect(c.proposals[0]).toMatchObject({ subject: "出报价" }); expect(c.proposals[0].改下一步).toBeUndefined();
    expect(c.proposals[1]).toMatchObject({ 改下一步: { 事: "上门拜访" } });
  });
});
