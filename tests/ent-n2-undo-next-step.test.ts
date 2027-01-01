// 删了沟通、撤了计划卡以后，项目下一步要退到还在的那件：删沟通和撤卡两种先后、中间同事改没改过、有没有撞上同事
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "x", role: "SALES", title: "", avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 改项目下一步时间, 删项目沟通 } from "@/app/(app)/projects/actions";
import { 记项目沟通Action } from "@/actions/project-followup-actions";
import { 下一步版of } from "@/lib/biz-core/follow-next-step";
import { buildProjectProposal } from "@/lib/agent/project-proposals";
import { applyProposal, undoProposal } from "@/app/(app)/dashboard/apply";

const 天 = 86_400_000;
/** 随便一个北京上午 10 点，只当固定时钟用 */
const T0 = 20_000 * 天 + 2 * 3_600_000;
const 日 = (n: number) => 北京日(T0 + n * 天);
const 刻 = (n: number) => new Date(T0 + n * 天);
const 墙 = (n: number) => `${日(n)} 10:00`;
let 我: string, 同事: string, 客户: string, 项目: string;
const 当 = (id: string, name: string, role = "SALES") => { mocks.user = { ...mocks.user, id, name, role }; };
const 当我 = () => 当(我, "小王");
const 当同事 = () => 当(同事, "老周", "ADMIN");

const 下一步 = () => raw.project.findUniqueOrThrow({ where: { id: 项目 }, select: { nextStepText: true, nextStepAt: true } });
const 看到 = async () => 下一步版of(项目, await 下一步());
const 设 = (nextStepText: string | null, nextStepAt: Date | null) => raw.project.update({ where: { id: 项目 }, data: { nextStepText, nextStepAt } });
const 计划们 = () => raw.followPlan.findMany({ where: { customerId: 客户 }, orderBy: { createdAt: "asc" } });
let 序 = 0;
const 记 = async (x: Record<string, unknown> = {}) => {
  const r = await 记项目沟通Action(项目, { type: "PHONE", content: `聊了报价第 ${++序} 回`, occurredAt: 墙(-1), 阶段: "线索", 明确回复: true, 下一步: "丙：寄样品", 下一步时间: 墙(5), ...x } as never);
  if (!r.ok || !r.followUpId) throw new Error(JSON.stringify(r));
  return r as typeof r & { followUpId: string; 撞上话?: string };
};
const 丙 = { nextStepText: "丙：寄样品", nextStepAt: 刻(5) };

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(T0));
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  const 人 = async (name: string, role: string, bizRole: string) => {
    const id = (await raw.user.create({ data: { email: name, name, title: "", role, password: "x" } })).id;
    await raw.entMember.create({ data: { userId: id, bizRole } });
    return id;
  };
  同事 = await 人("老周", "ADMIN", "director");
  我 = await 人("小王", "SALES", "sales_mgr");
  当我();
  客户 = (await raw.customer.create({ data: { contacts: { create: { name: "编造联系人", isPrimary: true } }, name: "编造公司", phone: "13800000001", salesOwnerId: 我 } })).id;
  项目 = (await raw.project.create({ data: { customerId: 客户, ownerId: 我, creatorId: 我, name: "编造项目", phase: "线索", node: "潜客培育", nextStepText: "甲：发报价", nextStepAt: 刻(2) } })).id;
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); 忘掉企业版范围(); });
afterAll(async () => { await prisma.$disconnect(); });


import { deleteFollowUp } from "@/app/(app)/customers/[id]/actions";
import { 读改前, 记改日, 退改日 } from "@/packs/feishu/lib/feishu-late-resched-undo";
import { 改项目节点 } from "@/lib/biz-core/node-write";
import { 确认过的卡, 凭据对应卡 } from "@/lib/flows/ai-card-seen";
import { 北京日 } from "./helpers/beijing-date";
const 走 = (秒 = 5) => vi.setSystemTime(new Date(Date.now() + 秒 * 1000));
const 清内存 = () => { 确认过的卡.clear(); 凭据对应卡.clear(); };
const 同事改成乙 = async () => { 走(); 当同事(); const r = await 记({ 下一步: "乙：约见面", 下一步时间: 墙(3) }); 当我(); 走(); return r; };
const 乙 = { nextStepText: "乙：约见面", nextStepAt: 刻(3) };
const 甲 = { nextStepText: "甲：发报价", nextStepAt: 刻(2) };
const 名们 = async () => (await 计划们()).map((x) => x.subject).sort();
const 沟通数 = () => raw.followUp.count({ where: { customerId: 客户, deletedAt: null } });
const 沟通卡 = async (版: string) => {
  const 收 = buildProjectProposal({ id: "f1", customerId: 客户, customerName: "编造公司", reason: "人说的" }, "project_followup", { targetId: 项目, targetName: "编造项目", projectId: 项目, type: "PHONE", content: "X³ 记的一条", 下一步: "丙：寄样品", 下一步时间: 墙(5), 下一步版: 版 });
  if (!收.ok) throw new Error(收.error);
  return 收.proposal;
};
const 计划卡 = (subject: string, n: number, 补: object = {}) => ({ id: "p1", kind: "add_plan", customerId: 客户, customerName: "编造公司", reason: "测试", subject, plannedAt: 刻(n).toISOString(), method: "电话沟通", ...补 });
const 点 = async (c: unknown, n: string) => { 走(); const r = await applyProposal(c as never, { 卡号: `home:t:${n}` }); return r as typeof r & { 撤销?: never; 改下一步?: unknown; error?: string }; };
const 撤 = async (r: { 撤销?: never }) => {
  走(); if (r.撤销) return undoProposal(r.撤销);
  // 项目沟通卡没有撤销钮：走项目页删沟通
  const f = await raw.followUp.findFirst({ where: { customerId: 客户, deletedAt: null, content: { contains: "X³ 记的一条" } }, orderBy: { createdAt: "desc" } });
  if (!f) throw new Error("没有撤销 " + JSON.stringify(r));
  return 删项目沟通(项目, f.id);
};

describe("删沟通 × 撤计划卡 × 撞同事", () => {
  it("c 沟通卡撞乙后重点：一条沟通一条计划；删了退回乙、计划 0；再点旧卡说记过后删了、不写", async () => {
    const c = await 沟通卡(await 看到());
    await 同事改成乙(); const 前 = await 沟通数();
    const 一 = await 点(c, "c"); expect(一.ok).toBe(true);
    清内存(); 走(); const 二 = await 点(c, "c"); expect(二.ok).toBe(true);
    expect(await 沟通数()).toBe(前 + 1); expect(await 名们()).toEqual(["乙：约见面"]); expect(await 下一步()).toEqual(丙);
    expect(await 撤(二)).toMatchObject({ ok: true });
    expect(await 沟通数()).toBe(前); expect(await 名们()).toEqual([]); expect(await 下一步()).toEqual(乙);
    // 删掉以后旧卡就失效了，再点说清楚、什么都不写
    清内存(); expect(await 点(c, "c")).toMatchObject({ ok: false, error: "这条记过，后来删了" });
    expect(await 沟通数()).toBe(前); expect(await 名们()).toEqual([]); expect(await 下一步()).toEqual(乙);
  });
  const 叠 = async () => {
    const c = await 沟通卡(await 看到()); await 同事改成乙();
    const 沟 = await 点(c, "d1"); expect(沟.ok).toBe(true);
    const 计 = await 点(计划卡("丁：量尺寸", 1), "d2"); expect(计.ok).toBe(true);
    expect((await 下一步()).nextStepText).toBe("丁：量尺寸"); expect(await 名们()).toEqual(["丙：寄样品", "乙：约见面"]);
    return { 沟, 计 };
  };
  it("d 撞出乙→丁顶丙：先撤丁再撤沟通，全退回乙、计划 0", async () => {
    const { 沟, 计 } = await 叠();
    expect(await 撤(计)).toMatchObject({ ok: true }); expect(await 下一步()).toEqual(丙); expect(await 名们()).toEqual(["乙：约见面"]);
    expect(await 撤(沟)).toMatchObject({ ok: true }); expect(await 下一步()).toEqual(乙); expect(await 名们()).toEqual([]);
  });
  it("e 反着撤：先撤沟通再撤丁", async () => {
    const { 沟, 计 } = await 叠();
    expect(await 撤(沟)).toMatchObject({ ok: true });
    expect((await 下一步()).nextStepText).toBe("丁：量尺寸");
    expect(await 撤(计)).toMatchObject({ ok: true }); expect(await 下一步()).toEqual(乙); expect(await 名们()).toEqual([]);
  });
  it("f 改期把丙挪日子，再撤沟通、撤改期（两个顺序）", async () => {
    for (const 反 of [false, true]) {
      await raw.followPlan.deleteMany({}); await raw.project.update({ where: { id: 项目 }, data: 甲 });
      const c = await 沟通卡(await 看到()); await 同事改成乙();
      const 沟 = await 点({ ...c, id: `f${反}` }, `f1${反}`); expect(沟.ok).toBe(true);
      const 改 = await 点(计划卡("丙：寄样品", 6, { 改下一步: { 项目, 事: "丙：寄样品", 时: 刻(5).toISOString() } }), `f2${反}`); expect(改.ok, JSON.stringify(改)).toBe(true);
      expect(await 下一步()).toEqual({ nextStepText: "丙：寄样品", nextStepAt: 刻(6) }); expect(await 名们()).toEqual(["乙：约见面"]);
      for (const r of 反 ? [沟, 改] : [改, 沟]) expect(await 撤(r)).toMatchObject({ ok: true });
      expect.soft(await 下一步(), `反=${反}`).toEqual(乙); expect.soft(await 名们(), `反=${反}`).toEqual([]);
    }
  });

  it("没撞同事：两种先后都清空，丙不回来、计划 0", async () => {
    for (const 反 of [false, true]) {
      await raw.followPlan.deleteMany({}); await 设(甲.nextStepText, 甲.nextStepAt); 走();
      const 沟 = await 点({ ...(await 沟通卡(await 看到())), id: `h${反}` }, `h1${反}`); expect(沟.ok).toBe(true);
      const 计 = await 点(计划卡("丁：量尺寸", 1), `h2${反}`); expect(await 名们()).toEqual(["丙：寄样品"]);
      for (const r of 反 ? [沟, 计] : [计, 沟]) expect(await 撤(r)).toMatchObject({ ok: true });
      expect(await 下一步(), `反=${反}`).toEqual({ nextStepText: null, nextStepAt: null }); expect(await 名们()).toEqual([]);
    }
  });
  it("中间同事把日子改走又改回：撤丁再删沟通，丙不动、乙留在计划里", async () => {
    const { 沟, 计 } = await 叠();
    当同事(); await raw.project.update({ where: { id: 项目 }, data: { ownerId: 同事 } });
    走(); expect(await 改项目下一步时间(项目, 墙(4))).toEqual({ ok: true }); 走(); expect(await 改项目下一步时间(项目, 墙(1))).toEqual({ ok: true });
    await raw.project.update({ where: { id: 项目 }, data: { ownerId: 我 } }); 当我();
    expect(await 撤(计)).toMatchObject({ ok: true }); expect(await 下一步()).toEqual(丙);
    expect(await 撤(沟)).toMatchObject({ ok: true }); expect(await 下一步()).toEqual(丙); expect(await 名们()).toEqual(["乙：约见面"]);
  });
  it("中间同事改走了没改回：撤丁被拒，删沟通也不动", async () => {
    const { 沟, 计 } = await 叠();
    await raw.project.update({ where: { id: 项目 }, data: { ownerId: 同事 } }); 当同事(); 走();
    expect(await 改项目下一步时间(项目, 墙(4))).toEqual({ ok: true });
    await raw.project.update({ where: { id: 项目 }, data: { ownerId: 我 } }); 当我();
    const 现 = await 下一步();
    expect((await 撤(计)).ok).toBe(false); expect(await 撤(沟)).toMatchObject({ ok: true });
    expect(await 下一步()).toEqual(现); expect(await 名们()).toEqual(["丙：寄样品", "乙：约见面"]);
  });
  it("同事的沟通也删了：两条都删再撤丁，一直退到空，计划 0", async () => {
    const c = await 沟通卡(await 看到()); const 同 = await 同事改成乙();
    const 沟 = await 点(c, "k1"); const 计 = await 点(计划卡("丁：量尺寸", 1), "k2");
    当同事(); 走(); expect(await deleteFollowUp(同.followUpId, 客户)).toMatchObject({ ok: true }); 当我();
    expect(await 撤(沟)).toMatchObject({ ok: true }); expect(await 撤(计)).toMatchObject({ ok: true });
    expect(await 下一步()).toEqual({ nextStepText: null, nextStepAt: null }); expect(await 名们()).toEqual([]);
  });
  it("飞书改期卡挪丙的日子，和客户页删沟通两种先后：都退回乙、计划 0", async () => {
    for (const 反 of [false, true]) {
      await raw.followPlan.deleteMany({}); await 设(甲.nextStepText, 甲.nextStepAt); 走();
      const c = await 沟通卡(await 看到()); await 同事改成乙();
      expect((await 点({ ...c, id: `m${反}` }, `m${反}`)).ok).toBe(true); 走();
      const f = await raw.followUp.findFirstOrThrow({ where: { deletedAt: null, content: "X³ 记的一条" } });
      const 前 = await 读改前(项目); expect(await 改项目下一步时间(项目, 墙(6))).toEqual({ ok: true });
      const 改 = await 记改日(项目, 前!); 走();
      const 退 = async () => expect(await 退改日(mocks.user, [改!])).toBe(true);
      const 删它 = async () => { 当同事(); expect(await deleteFollowUp(f.id, 客户)).toMatchObject({ ok: true }); 当我(); };
      for (const 做 of 反 ? [删它, 退] : [退, 删它]) { await 做(); 走(); }
      expect(await 下一步(), `反=${反}`).toEqual(乙); expect(await 名们(), `反=${反}`).toEqual([]);
    }
  });
  it("写进下一步→丢单→改回在推→撤销：另记的那条照收，甲只剩一份", async () => {
    const 计 = await 点(计划卡("丁：量尺寸", 1), "n"); expect(await 名们()).toEqual(["甲：发报价"]);
    const 在推 = { phase: "线索", node: "潜客培育" };
    const 转 = (从: string | null, 到: string | null) => { 走(); return prisma.$transaction((tx) => 改项目节点(tx, { projectId: 项目, 从: { ...在推, result: 从 }, 到: { ...在推, result: 到 }, 操作人: { id: 我 }, 另写: {}, 留痕: { userId: 我, at: new Date() } })); };
    await 转(null, "丢单"); await 转("丢单", null);
    expect(await 撤(计)).toEqual({ ok: true }); expect(await 下一步()).toEqual(甲); expect(await 名们()).toEqual([]);
  });
});
