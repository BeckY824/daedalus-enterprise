/** T-1463：计划卡写进项目下一步后撤回。时钟注入 T0，数据编造。 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "t", role: "SALES", title: "" } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 北京日 } from "./helpers/beijing-date";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { applyProposal, undoProposal } from "@/app/(app)/dashboard/apply";
import { 计划可选项目 } from "@/app/(app)/dashboard/plan-target-actions";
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


/** 原来那件比卡上的远：卡上的顶上去当下一步，原来那件另记客户计划 */
const 原 = () => ({ nextStepAt: new Date(T0 + 5 * 天), nextStepText: "原来那件" });
/** 原来那件过期：直接替换，不另记 */
const 旧 = () => ({ nextStepAt: new Date(T0 - 天), nextStepText: "过期那件" });
async function 写(补: Record<string, unknown> = {}, 卡号?: string) {
  const c = 卡(补);
  const r = await applyProposal(c as never, 卡号 ? { 卡号 } : undefined);
  if (!r.ok || r.撤销?.kind !== "next_step") throw new Error(JSON.stringify(r));
  return { c, u: r.撤销 };
}
/** 时钟往后挪一分钟：改动的 updatedAt 才和写入时的不一样 */
const 过一分钟 = () => vi.setSystemTime(new Date(Date.now() + 60_000));
const 撤销留痕 = () => prisma.auditLog.findMany({ where: { action: "update", entity: "Project", summary: { contains: "撤销" } } });

describe("撤回写进项目下一步", () => {
  it("原来有下一步：事和日子退回原样，留痕不带原文", async () => {
    const p = await 项目("甲", 旧());
    const { u } = await 写();
    expect(await undoProposal(u)).toMatchObject({ ok: true });
    expect(await 取(p.id)).toEqual(旧());
    expect(await 计划数()).toBe(0);
    const 志 = await 撤销留痕();
    expect(志).toHaveLength(1);
    expect(志[0].summary).not.toContain("过期那件");
  });
  it("原来没有下一步：退成空；同卡号能重新确认", async () => {
    const p = await 项目("甲");
    const { c, u } = await 写({}, "k1:1");
    expect(await undoProposal(u)).toMatchObject({ ok: true });
    expect(await 取(p.id)).toEqual({ nextStepAt: null, nextStepText: null });
    expect(await applyProposal(c as never, { 卡号: "k1:1" })).toMatchObject({ ok: true });
    expect((await 取(p.id)).nextStepText).toBe(c.subject);
  });
  it("多张各自能撤：撤一张不动别的，别的卡的记号还在", async () => {
    const a = await 项目("甲");
    const b = await 项目("乙");
    const 一 = await 写({ projectId: a.id }, "k2:1");
    await 写({ projectId: b.id }, "k2:2");
    const 前 = await prisma.entAiCardOnce.count();
    expect(await undoProposal(一.u)).toMatchObject({ ok: true });
    expect((await 取(b.id)).nextStepText).toBe("确认报价细节");
    expect(await prisma.entAiCardOnce.count()).toBe(前 - 1);
  });
  it("写完后被人改过：不动，说现在是什么", async () => {
    const p = await 项目("甲", 旧());
    const { u } = await 写();
    await prisma.project.update({ where: { id: p.id }, data: { nextStepText: "别人改的" } });
    expect(await undoProposal(u)).toMatchObject({ ok: false, error: expect.stringContaining("别人改的") });
    expect((await 取(p.id)).nextStepText).toBe("别人改的");
  });
  it("顶下另记的计划没动过：撤回时一起收掉", async () => {
    const p = await 项目("甲", 原());
    const { u } = await 写();
    expect(await 计划数()).toBe(1);
    expect(await undoProposal(u)).toMatchObject({ ok: true });
    expect(await 取(p.id)).toEqual(原());
    expect(await 计划数()).toBe(0);
  });
  it.each([
    ["改过", { subject: "计划被改过" }],
    ["做完", { done: true }],
  ])("另记的那条计划已%s：下一步退回，计划不动并说明", async (_名, 改) => {
    const p = await 项目("甲", 原());
    const { u } = await 写();
    过一分钟();
    await prisma.followPlan.updateMany({ where: { customerId: 客户 }, data: 改 });
    expect(await undoProposal(u)).toMatchObject({ ok: true, 另说: expect.stringContaining("没有收掉") });
    expect(await 取(p.id)).toEqual(原());
    expect(await 计划数()).toBe(1);
  });
  it.each([
    ["转给别人", () => ({ ownerId: 他 }), "不归你"],
    ["进公海", () => ({ pooledAt: new Date(T0) }), "公海"],
    ["结束", () => ({ result: "丢单" }), "结束"],
  ])("项目%s：不动，说明原因", async (_名, 改, 词) => {
    const p = await 项目("甲", 旧());
    const { u } = await 写();
    await prisma.project.update({ where: { id: p.id }, data: 改() as never });
    expect(await undoProposal(u)).toMatchObject({ ok: false, error: expect.stringContaining(词) });
    expect((await 取(p.id)).nextStepText).toBe("确认报价细节");
  });
  it("连点两次：只退一次", async () => {
    const p = await 项目("甲", 原());
    const { u } = await 写();
    const 两次 = await Promise.all([undoProposal(u), undoProposal(u)]);
    expect(两次.filter((x) => x.ok)).toHaveLength(1);
    expect(await 取(p.id)).toEqual(原());
    expect(await 计划数()).toBe(0);
    expect(await 撤销留痕()).toHaveLength(1);
  });
  it("两个窗口各点一次：后点的说不用再撤", async () => {
    const p = await 项目("甲", 旧());
    const { u } = await 写();
    expect(await undoProposal({ ...u })).toMatchObject({ ok: true });
    过一分钟();
    expect(await undoProposal({ ...u })).toMatchObject({ ok: false, error: expect.stringContaining("不用再撤") });
    expect(await 取(p.id)).toEqual(旧());
  });
  it("别人拿凭据撤不了", async () => {
    const p = await 项目("甲", 旧());
    const { u } = await 写();
    当(他);
    expect(await undoProposal(u)).toMatchObject({ ok: false });
    expect((await 取(p.id)).nextStepText).toBe("确认报价细节");
  });
  it("过了时限撤不了", async () => {
    const p = await 项目("甲", 旧());
    const { u } = await 写();
    vi.setSystemTime(new Date(T0 + 11 * 60_000));
    expect(await undoProposal(u)).toMatchObject({ ok: false, error: expect.stringContaining("10 分钟") });
    expect((await 取(p.id)).nextStepText).toBe("确认报价细节");
  });
  it("10 分钟内同一张卡再点：还带撤销凭据且能撤", async () => {
    const p = await 项目("甲", 旧());
    const { c, u } = await 写({}, "k3:1");
    vi.setSystemTime(new Date(T0 + 9 * 60_000));
    const 再 = await applyProposal(c as never, { 卡号: "k3:1" });
    expect(再).toMatchObject({ ok: true, 撤销: u });
    expect(await undoProposal(u)).toMatchObject({ ok: true });
    expect(await 取(p.id)).toEqual(旧());
  });
  it("过了 10 分钟同一张卡再点：带回的凭据撤不动", async () => {
    const p = await 项目("甲", 旧());
    const { c } = await 写({}, "k4:1");
    vi.setSystemTime(new Date(T0 + 11 * 60_000));
    const 再 = await applyProposal(c as never, { 卡号: "k4:1" });
    if (!再.ok || !再.撤销) throw new Error(JSON.stringify(再));
    expect(await undoProposal(再.撤销)).toMatchObject({ ok: false, error: expect.stringContaining("10 分钟") });
    expect((await 取(p.id)).nextStepText).toBe("确认报价细节");
  });
  it("随机顺序：确认、别人改、撤销打乱（含再点一次），下一步不串、计划不多不少", async () => {
    type 步 = { nextStepAt: Date; nextStepText: string };
    const 别人 = () => ({ nextStepAt: new Date(T0 + 5 * 天), nextStepText: "别人改的" });
    for (let 种子 = 1; 种子 <= 12; 种子++) {
      vi.setSystemTime(new Date(T0));
      let x = 种子;
      const 抽 = (n: number) => { x = (x * 48271) % 2147483647; return x % n; };
      await prisma.followPlan.deleteMany({ where: { customerId: 客户 } });
      const p = await 项目(`随机${种子}`, 原());
      const c = 卡({ projectId: p.id });
      const 号 = `r${种子}:1`;
      const 动作: string[] = [];
      let 现: 步 = 原();
      /** 还没撤掉的那次写入之前的样子；null = 现在没有写着这张卡 */
      let 写前: 步 | null = null;
      let 被改 = false;
      let u: Parameters<typeof undoProposal>[0] | undefined;
      const 撤 = async () => {
        if (!u) return;
        const r = await undoProposal(u);
        expect(r.ok).toBe(!!写前 && !被改);
        if (r.ok) { 现 = 写前!; 写前 = null; }
      };
      try {
        for (let i = 0; i < 8; i++) {
          const k = 抽(3);
          vi.setSystemTime(new Date(T0 + (i + 1) * 1000)); // 全程在撤销时限内
          if (k === 0) {
            动作.push("确认");
            const r = await applyProposal(c as never, { 卡号: 号 });
            expect(r.ok).toBe(true);
            if (r.ok && r.撤销) u = r.撤销;
            // 记号还在（含改过撤不掉的）就不重写
            if (!写前) { 写前 = 现; 现 = { nextStepAt: new Date(T0 + 3 * 天), nextStepText: c.subject }; 被改 = false; }
          } else if (k === 1) {
            动作.push("别人改");
            await prisma.project.update({ where: { id: p.id }, data: 别人() });
            现 = 别人(); 被改 = true;
          } else { 动作.push("撤销"); await 撤(); }
          expect((await 取(p.id)).nextStepText).toBe(现.nextStepText);
        }
        动作.push("末尾撤销"); await 撤();
        const 得 = await 取(p.id);
        expect(["原来那件", "别人改的"]).toContain(得.nextStepText);
        expect(得.nextStepText).toBe(现.nextStepText);
        expect(await 计划数()).toBe(写前 ? 1 : 0);
      } catch (e) {
        throw new Error(`种子 ${种子}，动作 ${动作.join(" → ")}：${(e as Error).message}`);
      }
    }
  });
});
