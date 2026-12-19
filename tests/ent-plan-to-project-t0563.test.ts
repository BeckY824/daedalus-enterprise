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
import { buildProposal } from "@/lib/agent/proposals";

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
    await applyProposal(卡() as never);
    expect((await 取(b.id)).nextStepText).toBe("确认报价细节");
    expect((await 取(a.id)).nextStepText).toBeNull();
    await applyProposal(卡({ projectId: c.id, subject: "改选丙" }) as never);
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
  it("回执：项目原来有下一步时写明「替换了原来的下一步」", async () => {
    const p = await 项目("甲", { nextStepAt: new Date(T0 + 5 * 天), nextStepText: "旧的" });
    const r = await applyProposal(卡({ subject: "新的" }) as never);
    expect((r as { message: string }).message).toContain("替换了原来的下一步");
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
    expect(readFileSync("src/lib/enterprise/feishu-card-action.ts", "utf8")).not.toContain('split("；").pop()');
  });
});
