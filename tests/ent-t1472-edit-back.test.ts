/**
 * T-1472 乙：30 分钟内改沟通。改回同事那件要收掉另记的计划；后来有人动过下一步的，按项目现在的事项和日子留。
 * 数据全是编的；时钟固定注入。
 */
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
import { 改项目下一步时间, 删项目沟通, 改项目沟通 } from "@/app/(app)/projects/actions";
import { 记项目沟通Action } from "@/actions/project-followup-actions";
import { 写项目下一步 } from "@/lib/agent/plan-to-project";
import { 下一步版of } from "@/lib/biz-core/follow-next-step";
import { 北京日 } from "./helpers/beijing-date";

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
const 计划们 = () => raw.followPlan.findMany({ where: { customerId: 客户 }, orderBy: { createdAt: "asc" } });
let 序 = 0;
const 记 = async (x: Record<string, unknown> = {}) => {
  const r = await 记项目沟通Action(项目, { type: "PHONE", content: `聊了报价第 ${++序} 回`, occurredAt: 墙(-1), 阶段: "线索", 明确回复: true, 下一步: "丙：寄样品", 下一步时间: 墙(5), ...x } as never);
  if (!r.ok || !r.followUpId) throw new Error(JSON.stringify(r));
  return r as typeof r & { followUpId: string; 撞上话?: string };
};
const 删 = async (id: string) => expect(await 删项目沟通(项目, id)).toEqual({ ok: true });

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

/** 同事走真入口记一条沟通 */
const 同事记 = async (下一步: string, n: number) => { 当同事(); await 记({ 下一步, 下一步时间: 墙(n) }); 当我(); };
const 同事改日 = async (n: number) => { 当同事(); expect(await 改项目下一步时间(项目, 墙(n))).toMatchObject({ ok: true }); 当我(); };
let 分 = 0;
/** 每动一次往后挪两分钟：日志按时刻排先后 */
const 过 = () => vi.setSystemTime(new Date(T0 + (分 += 2) * 60_000));
const 改 = async (id: string, 下一步: string, n: number, x: Record<string, unknown> = {}) => {
  过();
  const r = await 改项目沟通(项目, id, { type: "PHONE", content: "改过的内容", occurredAt: 墙(-1), 下一步, 下一步时间: 墙(n), ...x });
  expect(r).toMatchObject({ ok: true });
  过();
  return r as { 提示?: string };
};
const 天数 = (d: Date | null) => d && Math.round((d.getTime() - T0) / 天);
const 项目上 = async () => { const p = await 下一步(); return [p.nextStepText, 天数(p.nextStepAt)]; };
const 计划上 = async () => (await 计划们()).map((x) => [x.subject, 天数(x.plannedAt)]);
const [乙, 丙, 丁, 戊] = ["乙：约见面", "丙：寄样品", "丁：催合同", "戊：约复盘"];
/** 同事先写了 他的（第 3 天），我拿旧版记「丙」第 5 天 */
const 撞着记 = async (他的: string) => { const 下一步版 = await 看到(); await 同事记(他的, 3); 过(); const r = await 记({ 下一步版 }); 过(); return r.followUpId; };
beforeEach(() => { 分 = 0; });

describe("改回同事那件：另记的计划收掉", () => {
  it.each([3, 5])("记的同一件，改成别的再改回（第 %i 天）：计划 0 条，删了退回同事的日子", async (n) => {
    const id = await 撞着记(丙);
    await 改(id, 丁, 6);
    expect(await 计划上()).toEqual([[丙, 3]]);
    expect((await 改(id, 丙, n)).提示).toBeUndefined();
    expect(await 项目上()).toEqual([丙, n]);
    expect(await 计划上()).toEqual([]);
    await 删(id);
    expect(await 项目上()).toEqual([丙, 3]);
    expect(await 计划上()).toEqual([]);
  });

  it.each([3, 5])("一开始就撞上，再改成同事那件（第 %i 天）：一样", async (n) => {
    const id = await 撞着记(乙);
    expect(await 计划上()).toEqual([[乙, 3]]);
    await 改(id, 乙, n);
    expect(await 项目上()).toEqual([乙, n]);
    expect(await 计划上()).toEqual([]);
    await 删(id);
    expect(await 项目上()).toEqual([乙, 3]);
  });

  it("改回以后再改成别的：计划仍是 1 条，删了退回同事那件", async () => {
    const id = await 撞着记(丙);
    await 改(id, 丁, 6); await 改(id, 丙, 5); await 改(id, 戊, 7);
    expect(await 计划上()).toEqual([[丙, 3]]);
    await 删(id);
    expect(await 项目上()).toEqual([丙, 3]);
    expect(await 计划上()).toEqual([]);
  });

  it("同一次改动又交一遍：只做一次", async () => {
    const id = await 撞着记(丙);
    await 改(id, 丁, 6); await 改(id, 丁, 6);
    expect(await 计划上()).toEqual([[丙, 3]]);
    await 改(id, 丙, 5); await 改(id, 丙, 5);
    expect(await 计划上()).toEqual([]);
    expect(await raw.auditLog.count({ where: { entity: "FollowPlan", action: "delete" } })).toBe(1);
    await 删(id);
    expect(await 项目上()).toEqual([丙, 3]);
  });

  it.each(["改期", "勾完", "删了"])("计划被人%s：改回时不收、不复活", async (动) => {
    const id = await 撞着记(丙);
    await 改(id, 丁, 6);
    if (动 === "删了") await raw.followPlan.deleteMany({});
    else await raw.followPlan.updateMany({ data: 动 === "勾完" ? { done: true } : { plannedAt: 刻(8) } });
    const 前 = await 计划们();
    await 改(id, 丙, 5);
    expect(await 计划们()).toEqual(前);
    await 删(id);
    expect(await 计划们()).toEqual(前);
  });
});

describe("后来有人动过：按项目现在的留", () => {
  it("同事把同一件挪到第 9 天：计划第 9 天，删了退回第 9 天", async () => {
    const id = await 撞着记(丙);
    await 同事改日(9);
    await 改(id, 丁, 6);
    expect(await 计划上()).toEqual([[丙, 9]]);
    await 删(id);
    expect(await 项目上()).toEqual([丙, 9]);
    expect(await 计划上()).toEqual([]);
  });

  it("同事挪过以后我只改日子：不留计划，删了退回第 9 天", async () => {
    const id = await 撞着记(丙);
    await 同事改日(9);
    await 改(id, 丙, 6);
    expect(await 计划上()).toEqual([]);
    await 删(id);
    expect(await 项目上()).toEqual([丙, 9]);
  });

  it("记的时候没撞，后来同事改了日子或事项：同事现在那件留成计划", async () => {
    const r = await 记(); 过();
    await 同事改日(9);
    expect((await 改(r.followUpId, 丁, 6)).提示).toContain("已另记成跟进计划");
    expect(await 计划上()).toEqual([[丙, 9]]);
    当同事();
    expect(await 写项目下一步(mocks.user, 项目, 乙, 墙(4), new Date())).toMatchObject({ ok: true });
    当我();
    await 改(r.followUpId, 戊, 7);
    expect(await 计划上()).toEqual([[丙, 9], [乙, 4]]);
    await 删(r.followUpId);
    expect(await 项目上()).toEqual([乙, 4]);
    expect(await 计划上()).toEqual([[丙, 9]]);
  });

  it("另记以后同事又把项目改回丙、换了日子：旧计划换成现在这份，不留两条", async () => {
    const id = await 撞着记(丙);
    await 改(id, 丁, 6);
    当同事(); await 写项目下一步(mocks.user, 项目, 丙, 墙(9), new Date()); 当我();
    await 改(id, 戊, 7);
    expect(await 计划上()).toEqual([[丙, 9]]);
  });

  it("同事动过丁、我又改回丙：两件都是同事的，都不丢", async () => {
    const id = await 撞着记(丙);
    await 改(id, 丁, 6);
    await 同事改日(9);
    await 改(id, 丙, 5);
    expect(await 计划上()).toEqual([[丙, 3], [丁, 9]]);
    await 删(id);
    expect(await 项目上()).toEqual([丁, 9]);
    expect(await 计划上()).toEqual([[丙, 3]]);
  });

  it("日子只有我自己动过（改这条、在待办上改）：仍是同事的第 3 天", async () => {
    const id = await 撞着记(丙);
    await 改(id, 丙, 6);
    expect(await 改项目下一步时间(项目, 墙(8))).toMatchObject({ ok: true });
    await 改(id, 丁, 6);
    expect(await 计划上()).toEqual([[丙, 3]]);
  });
});

describe("不该多计划的", () => {
  it("没撞过：改字、改日子、自己在待办上挪过再改，都不留计划；删了清空", async () => {
    const { followUpId: id } = await 记(); 过();
    await 改(id, 丁, 5); await 改(id, 丁, 6);
    expect(await 改项目下一步时间(项目, 墙(8))).toMatchObject({ ok: true });
    await 改(id, 戊, 7);
    expect(await 计划上()).toEqual([]);
    await 删(id);
    expect(await 项目上()).toEqual([null, null]);
  });

  it("负责人停用、我不是负责人：沟通照存，下一步不动、说一句，不报错", async () => {
    当同事();
    const { followUpId: id } = await 记(); 过();
    await raw.user.update({ where: { id: 我 }, data: { active: false } });
    expect((await 改(id, 丁, 6)).提示).toBeTruthy();
    expect(await 项目上()).toEqual([丙, 5]);
    expect(await 计划上()).toEqual([]);
  });
});

/** 永远成立：同事写的「丙」不丢（在项目上或计划里）；同事中途没动过时计划最多 1 条、不和项目上那件重；删了以后项目上是同事的 */
it("随机顺序：我来回改、同事中途挪日子", async () => {
  for (const 种子 of [1, 2, 3, 4]) {
    let s = 种子 * 7919;
    const 随 = (n: number) => { s = (s * 48271) % 2147483647; return s % n; };
    await raw.followUp.deleteMany({}); await raw.followPlan.deleteMany({}); await raw.auditLog.deleteMany({});
    await raw.project.update({ where: { id: 项目 }, data: { nextStepText: "甲：发报价", nextStepAt: 刻(2) } });
    分 = 0; 过();
    const id = await 撞着记(丙);
    const 动作: string[] = [], 话 = () => `种子 ${种子}：${动作.join(" → ")}`;
    let 动过 = false;
    for (let i = 0; i < 6; i++) {
      if (种子 % 2 === 0 && 随(3) === 0) { const n = 9 + i; 动作.push(`同事挪到 ${n}`); await 同事改日(n); 动过 = true; }
      const 前 = await 项目上(), 字 = [丙, 丁, 戊][随(3)], n = 3 + 随(4);
      动作.push(`改 ${字} ${n}`);
      await 改(id, 字, n);
      const 有 = await 计划上();
      expect([字, ...有.map((x) => x[0])], 话()).toContain(丙);
      if (Number(前[1]) >= 9 && 字 !== 前[0]) expect(有, 话()).toContainEqual(前);
      if (!动过) expect(有, 话()).toEqual(字 === 丙 ? [] : [[丙, 3]]);
    }
    await 删(id);
    const 末 = await 项目上();
    expect([末[0], ...(await 计划上()).map((x) => x[0])], 话()).toContain(丙);
    if (!动过) { expect(末, 话()).toEqual([丙, 3]); expect(await 计划上(), 话()).toEqual([]); }
  }
}, 60_000);
