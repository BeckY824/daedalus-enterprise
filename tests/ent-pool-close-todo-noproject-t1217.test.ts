/**
 * T-1217 审查必改 3（P-公海-06，E-544）：客户进公海，原负责人没做完的待办、跟进计划有没有在推项目都关掉；领取勾了才带回。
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
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 放进公海, 领取, 撤销公海, 查重领取 } from "@/app/(app)/customers/pool-actions";
import { 分配公海项目, 撤销公海项目 } from "@/app/(app)/pool/actions";
import { 自动分配不参与key } from "@/lib/enterprise/lead-assign";
import { 超时转生效key } from "@/lib/enterprise/reply-overdue";
import { 公海按线开关key } from "@/lib/enterprise/pool-by-line-switch";
import { 客户进公海清负责人, 单项目客户跟进公海 } from "@/lib/enterprise/pool-link";
import { 恢复后停用负责人去向 } from "@/lib/enterprise/restore-inactive-owner";
import { 离职放进公海 } from "@/lib/offboard-move";
import { 停用分拣 } from "@/lib/offboard-db";
import { 三态夜扫, 三态扫过键 } from "@/lib/enterprise/tri-state-db";
import { 默认组织规则, 默认三态规则 } from "@/lib/project/org-rules";
import { 北京日 } from "./helpers/beijing-date";
import { 公海规则 } from "@/lib/enterprise/pool-rules";
import { 加天 } from "@/lib/enterprise/tri-state";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 甲: 人, 乙: 人;
let 序 = 0;

const 造人 = async (key: string, name: string): Promise<人> => {
  const email = `${key}@x`;
  const u = await raw.user.create({ data: { email, name, title: "", role: "SALES", password: "x" } });
  await raw.entMember.create({ data: { userId: u.id, bizRole: "sales", line: "内贸" } });
  return { id: u.id, name, email, role: "SALES", title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => {
  mocks.user = { ...u };
  忘掉企业版范围();
  return 以谁的身份(u.id, fn);
};
/** 一位客户带一条待办、一条跟进计划；带项目 = 再挂一个在推项目 */
async function 造(带项目: boolean) {
  序++;
  const c = (await raw.customer.create({
    data: { name: `测试客户${序}`, phone: "", salesOwnerId: 甲.id, contacts: { create: { name: `联系人${序}`, phone: `139${String(序).padStart(8, "0")}`, isPrimary: true } } },
  })).id;
  if (带项目) await raw.project.create({ data: { name: `测试项目${序}`, customerId: c, ownerId: 甲.id, creatorId: 甲.id, phase: "线索", node: "线索验证" } });
  const t = (await raw.task.create({ data: { title: "寄样", customerId: c, ownerId: 甲.id } })).id;
  const f = (await raw.followPlan.create({ data: { subject: "回访", customerId: c, ownerId: 甲.id, plannedAt: new Date(定钟.getTime() + 86_400_000) } })).id;
  return { c, t, f };
}
type 造的 = Awaited<ReturnType<typeof 造>>;
const 看 = async (x: 造的) => {
  const t = await raw.task.findUniqueOrThrow({ where: { id: x.t } });
  const f = await raw.followPlan.findUniqueOrThrow({ where: { id: x.f } });
  return { 待办: [t.done, t.ownerId], 计划: [f.done, f.ownerId] };
};
const 关着 = () => ({ 待办: [true, 甲.id], 计划: [true, 甲.id] });
const 放 = async (x: 造的) => { const r = await 以(甲, () => 放进公海([x.c], "线索质量不达标")); expect(r.ok ? "" : r.error).toBe(""); };
const 领 = async (x: 造的, 带: boolean) => {
  const r = await 以(乙, () => 领取([x.c], 带));
  expect(r.ok).toBe(true);
  return r as Extract<typeof r, { ok: true }>;
};

const 定钟 = new Date("2019-11-19T04:00:00.000Z");
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(定钟);
});
afterEach(() => { vi.useRealTimers(); });
beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  甲 = await 造人("jia", "销售甲某");
  乙 = await 造人("yi", "销售乙某");
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
});
afterEach(async () => {
  await 等通知推完();
  vi.unstubAllEnvs();
});

describe.each([["没有项目", false], ["带 1 个在推项目", true]] as const)("客户放回公海（%s）", (_名, 带项目) => {
  it("放回后待办、计划关着", async () => {
    const x = await 造(带项目);
    await 放(x);
    expect(await 看(x)).toEqual(关着());
  });
  it("领取勾了：带回给领取人", async () => {
    const x = await 造(带项目);
    await 放(x);
    await 领(x, true);
    expect(await 看(x)).toEqual({ 待办: [false, 乙.id], 计划: [false, 乙.id] });
    expect((await raw.task.findUniqueOrThrow({ where: { id: x.t } })).title).toBe("寄样");
  });
  it("领取没勾：不带", async () => {
    const x = await 造(带项目);
    await 放(x);
    await 领(x, false);
    expect(await 看(x)).toEqual(关着());
  });
  it("撤销放回：一起退回", async () => {
    const x = await 造(带项目);
    const r = await 以(甲, () => 放进公海([x.c], "线索质量不达标"));
    expect(r.ok).toBe(true);
    const u = await 以(甲, () => 撤销公海("放进", [{ id: x.c, 值: "" }], undefined, undefined, r.ok ? r.公海项目 : undefined));
    expect(u.ok).toBe(true);
    expect(await 看(x)).toEqual({ 待办: [false, 甲.id], 计划: [false, 甲.id] });
  });
});

it("批量放回：两位都关", async () => {
  const a = await 造(false), b = await 造(true);
  expect((await 以(甲, () => 放进公海([a.c, b.c], "线索质量不达标"))).ok).toBe(true);
  expect(await 看(a)).toEqual(关着());
  expect(await 看(b)).toEqual(关着());
});

it("自动退回（系统放，走同一处）：关掉，领取勾了带回", async () => {
  const x = await 造(false);
  await raw.$transaction(async (tx) => {
    await tx.customerPool.create({ data: { customerId: x.c, userId: null, reason: "超时自动退回" } });
    await 客户进公海清负责人(tx, [{ id: x.c, salesOwnerId: 甲.id }], null);
  });
  expect(await 看(x)).toEqual(关着());
  await 领(x, true);
  expect(await 看(x)).toEqual({ 待办: [false, 乙.id], 计划: [false, 乙.id] });
});

it("撤销领取：带回的那批关回去，再领一次照样带得回", async () => {
  const x = await 造(false);
  await 放(x);
  const r = await 领(x, true);
  const u = await 以(乙, () => 撤销公海("领取", r.原负责人!, r.带过来, undefined, r.公海项目));
  expect(u.ok).toBe(true);
  expect(await 看(x)).toEqual(关着());
  await 领(x, true);
  expect(await 看(x)).toEqual({ 待办: [false, 乙.id], 计划: [false, 乙.id] });
});

it("撤销领取：随项目带回的待办、计划也退回原样，再领一次照样带得回", async () => {
  const x = await 造(true);
  const p = await raw.project.findFirstOrThrow({ where: { customerId: x.c } });
  await raw.task.update({ where: { id: x.t }, data: { title: `寄样「${p.name}」` } });
  await raw.followPlan.update({ where: { id: x.f }, data: { projectId: p.id } });
  await 放(x);
  const r = await 领(x, true);
  expect((await 以(乙, () => 撤销公海("领取", r.原负责人!, r.带过来, undefined, r.公海项目))).ok).toBe(true);
  expect(await 看(x)).toEqual(关着());
  await 领(x, true);
  expect(await 看(x)).toEqual({ 待办: [false, 乙.id], 计划: [false, 乙.id] });
});

/** 逐项看：done、负责人、标题、接手标记 */
const 逐项 = async (x: 造的) => {
  const t = await raw.task.findUniqueOrThrow({ where: { id: x.t } });
  const f = await raw.followPlan.findUniqueOrThrow({ where: { id: x.f } });
  return [[t.done, t.ownerId, t.title, t.carriedFrom], [f.done, f.ownerId, f.subject, f.carriedFrom]];
};
const 待办of = async (id: string) => {
  const t = await raw.task.findUniqueOrThrow({ where: { id } });
  return [t.done, t.ownerId, t.title];
};

it.each([["没有项目", false], ["带 1 个在推项目", true]] as const)("发给原负责人本人的提醒放回不关、领取不转（%s）", async (_名, 带项目) => {
  const x = await 造(带项目);
  const 收回 = "项目「旧的那个」在「线索验证」超过处理时长没跟进，已回到线索公海";
  const 撞号 = "销售乙某疑似与您负责的客户重复，请及时核对";
  const a = (await raw.task.create({ data: { title: 收回, customerId: x.c, ownerId: 甲.id } })).id;
  const b = (await raw.task.create({ data: { title: 撞号, customerId: x.c, ownerId: 甲.id } })).id;
  await 放(x);
  expect(await 待办of(a)).toEqual([false, 甲.id, 收回]);
  expect(await 待办of(b)).toEqual([false, 甲.id, 撞号]);
  expect(await 看(x)).toEqual(关着());
  await 领(x, true);
  expect(await 待办of(a)).toEqual([false, 甲.id, 收回]);
  expect(await 待办of(b)).toEqual([false, 甲.id, 撞号]);
  expect(await 看(x)).toEqual({ 待办: [false, 乙.id], 计划: [false, 乙.id] });
});

it.each([["没有项目", false], ["带 1 个在推项目", true]] as const)("撤销放回：原有的接手标记不动，四项和放回前相同（%s）", async (_名, 带项目) => {
  const x = await 造(带项目);
  if (带项目) {
    const p = await raw.project.findFirstOrThrow({ where: { customerId: x.c } });
    await raw.task.update({ where: { id: x.t }, data: { title: `寄样「${p.name}」` } });
    await raw.followPlan.update({ where: { id: x.f }, data: { projectId: p.id } });
  }
  await raw.task.update({ where: { id: x.t }, data: { carriedFrom: "编造丙" } });
  await raw.followPlan.update({ where: { id: x.f }, data: { carriedFrom: "编造丙" } });
  const 前 = await 逐项(x);
  const r = await 以(甲, () => 放进公海([x.c], "线索质量不达标"));
  expect(r.ok).toBe(true);
  expect((await 以(甲, () => 撤销公海("放进", [{ id: x.c, 值: "" }], undefined, undefined, r.ok ? r.公海项目 : undefined))).ok).toBe(true);
  expect(await 逐项(x)).toEqual(前);
});

it("项目因业务线留在公海：领客户勾了，客户上的普通待办照样带回，项目自己的仍关着", async () => {
  await setSetting(公海按线开关key, true);
  const x = await 造(true);
  const p = await raw.project.findFirstOrThrow({ where: { customerId: x.c } });
  await raw.project.update({ where: { id: p.id }, data: { bizLine: "外贸" } });
  const 项目的 = (await raw.task.create({ data: { title: `打样「${p.name}」`, customerId: x.c, ownerId: 甲.id } })).id;
  await 放(x);
  await 领(x, true);
  expect((await raw.project.findUniqueOrThrow({ where: { id: p.id } })).pooledAt).not.toBeNull();
  expect(await 看(x)).toEqual({ 待办: [false, 乙.id], 计划: [false, 乙.id] });
  expect((await 待办of(项目的)).slice(0, 2)).toEqual([true, 甲.id]);
});

it("已结束项目上的计划放回时关；系统计划不关；没勾什么都不转，勾了才带回", async () => {
  const 造两样 = async () => {
    const x = await 造(false);
    const p = await raw.project.create({ data: { name: `结束项目${x.c}`, customerId: x.c, ownerId: 甲.id, creatorId: 甲.id, phase: "订单", node: "已完成", result: "赢单" } });
    const 计划 = (补: object) => raw.followPlan.create({ data: { subject: "跟一下", customerId: x.c, ownerId: 甲.id, plannedAt: new Date(定钟.getTime() + 86_400_000), ...补 } });
    return { x, 售后: (await 计划({ afterSaleProjectId: p.id })).id, 系统: (await 计划({ autoBy: "mql-nurture" })).id };
  };
  const 计划of = async (id: string) => {
    const f = await raw.followPlan.findUniqueOrThrow({ where: { id } });
    return [f.done, f.ownerId];
  };
  const 没勾 = await 造两样();
  await 放(没勾.x);
  expect(await 计划of(没勾.售后)).toEqual([true, 甲.id]);
  expect(await 计划of(没勾.系统)).toEqual([false, 甲.id]);
  await 领(没勾.x, false);
  expect(await 计划of(没勾.售后)).toEqual([true, 甲.id]);
  expect(await 计划of(没勾.系统)).toEqual([false, 甲.id]);
  expect(await 看(没勾.x)).toEqual(关着());
  const 勾了 = await 造两样();
  await 放(勾了.x);
  await 领(勾了.x, true);
  expect(await 计划of(勾了.售后)).toEqual([false, 乙.id]);
  expect(await 计划of(勾了.系统)).toEqual([false, 乙.id]);
});

describe.each([["没有项目", false], ["带 1 个在推项目", true]] as const)("查重领取按默认勾带回（%s）", (_名, 带项目) => {
  it("放回前的待办归接手人；带回那行操作日志记点的人", async () => {
    const 加人 = async (key: string, name: string, bizRole: string) => {
      const u = await raw.user.create({ data: { email: `${key}@x`, name, title: "", role: "SALES", password: "x" } });
      await raw.entMember.create({ data: { userId: u.id, bizRole } });
      return { id: u.id, name, email: `${key}@x`, role: "SALES", title: "", avatar: null };
    };
    const 总管 = await 加人("boss", "总管某", "director");
    const 市场 = await 加人("mkt", "渠运某", "channel_ops");
    await setSetting(规则.线索分配.key, true);
    await setSetting(自动分配不参与key, { [总管.id]: "禁止", [甲.id]: "禁止" });
    await setSetting(超时转生效key, "2020-01-01T00:00:00.000Z");
    invalidateSettingsCache();
    const 渠道 = (await raw.channel.create({ data: { name: "小红书|笔记", channelOwnerId: 总管.id } })).id;
    const x = await 造(带项目);
    const 王 = await raw.contact.findFirstOrThrow({ where: { customerId: x.c } });
    await 放(x);
    const r = await 以(市场, () => 查重领取("手机号", 王.phone!, { type: "PHONE", content: "客户来电咨询报价", occurredAt: "2019-11-19 10:00" }, x.c, { 渠道, 对接人: { 原id: 王.id } }));
    expect(r.ok ? "" : r.error).toBe("");
    expect(await 看(x)).toEqual({ 待办: [false, 乙.id], 计划: [false, 乙.id] });
    expect((await raw.task.findUniqueOrThrow({ where: { id: x.t } })).title).toBe("寄样");
    expect(await 带回行(x.c)).toEqual([[市场.id, "客户出公海，原负责人 销售甲某 的待办和跟进计划：带回 2 条"]]);
  });
});

/** 客户层带回那行操作日志：点的人、那句话 */
const 带回行 = async (c: string) =>
  (await raw.auditLog.findMany({ where: { entity: "Customer", entityId: c, action: "pool-todo-reopen" } })).map((l) => [l.userId, l.summary]);

const 加同事 = async (key: string, name: string, bizRole: string) => {
  const u = await raw.user.create({ data: { email: `${key}@x`, name, title: "", role: "SALES", password: "x" } });
  await raw.entMember.create({ data: { userId: u.id, bizRole, line: "内贸" } });
  return { id: u.id, name, email: `${key}@x`, role: "SALES", title: "", avatar: null };
};

it("撤销公海页分项目（客户整包出公海）：两位客户的待办、计划都关回归原负责人，再领照样带得回", async () => {
  const 管 = await 加同事("mgr", "销管某", "sales_mgr");
  const 丙 = await 加同事("bing", "销售丙某", "sales");
  // 接手的几位都在销管名下，客户那一半才让撤
  await raw.entMember.updateMany({ where: { userId: { in: [甲.id, 乙.id, 丙.id] } }, data: { managerId: 管.id } });
  const xs = [await 造(true), await 造(true)];
  for (const x of xs) await 放(x);
  const ps = (await raw.project.findMany({ where: { customerId: { in: xs.map((x) => x.c) } }, select: { id: true } })).map((p) => p.id);
  const r = await 以(管, () => 分配公海项目(ps, 乙.id, true));
  expect(r.ok ? r.没分到 : r.error).toEqual([]);
  const ok = r as Extract<typeof r, { ok: true }>;
  for (const x of xs) expect(await 看(x)).toEqual({ 待办: [false, 乙.id], 计划: [false, 乙.id] });
  expect((await 以(管, () => 撤销公海项目("分配", ps, 乙.id, ok.整包))).ok).toBe(true);
  expect(await raw.customerPool.count({ where: { customerId: { in: xs.map((x) => x.c) } } })).toBe(2);
  for (const x of xs) {
    expect(await 看(x)).toEqual(关着());
    expect((await raw.task.findUniqueOrThrow({ where: { id: x.t } })).title).not.toBe("寄样");
  }
  for (const x of xs) {
    const c = await 以(丙, () => 领取([x.c], true));
    expect(c.ok).toBe(true);
    expect(await 看(x)).toEqual({ 待办: [false, 丙.id], 计划: [false, 丙.id] });
  }
});

/** 甲的客户挂一个已赢单项目：售后回访（挂项目）+ 点名项目的待办 */
async function 造结束项目(线: string) {
  const x = await 造(false);
  const 名 = `结束项目${x.c}`;
  const p = await raw.project.create({ data: { name: 名, customerId: x.c, ownerId: 甲.id, creatorId: 甲.id, phase: "订单", node: "已完成", result: "赢单", bizLine: 线 } });
  const 回访 = (await raw.followPlan.create({ data: { subject: "售后回访", customerId: x.c, ownerId: 甲.id, plannedAt: new Date(定钟.getTime() + 86_400_000), afterSaleProjectId: p.id } })).id;
  const 点名的 = (await raw.task.create({ data: { title: `补单据「${名}」`, customerId: x.c, ownerId: 甲.id } })).id;
  return { x, 回访, 点名的 };
}
const 两样 = async (y: { 回访: string; 点名的: string }) => {
  const f = await raw.followPlan.findUniqueOrThrow({ where: { id: y.回访 } });
  const t = await raw.task.findUniqueOrThrow({ where: { id: y.点名的 } });
  return [[f.done, f.ownerId, f.subject, f.carriedFrom], [t.done, t.ownerId, t.title, t.carriedFrom]];
};

it.each([true, false])("已结束的别线项目仍归原负责人：它的计划、待办留给原负责人重新打开（领取勾=%s），撤销关回", async (带) => {
  const y = await 造结束项目("外贸");
  await 放(y.x);
  const 关 = await 两样(y);
  expect(关.map((v) => v.slice(0, 2))).toEqual([[true, 甲.id], [true, 甲.id]]);
  const r = await 领(y.x, 带);
  const 原样 = await 两样(y);
  expect(原样).toEqual([[false, 甲.id, "售后回访", null], [false, 甲.id, `补单据「结束项目${y.x.c}」`, null]]);
  expect(await 看(y.x)).toEqual(带 ? { 待办: [false, 乙.id], 计划: [false, 乙.id] } : 关着());
  expect(await 带回行(y.x.c)).toEqual([[乙.id, `客户出公海，原负责人 销售甲某 的待办和跟进计划：${带 ? "带回 2 条、" : ""}留给原负责人 2 条`]]);
  expect((await 以(乙, () => 撤销公海("领取", r.原负责人!, r.带过来, undefined, r.公海项目))).ok).toBe(true);
  expect(await 两样(y)).toEqual(关);
  expect(await 看(y.x)).toEqual(关着());
});

it.each([true, false])("原负责人已停用：别线已结束项目的回访、待办保持关着，也不转给领取人（领取勾=%s）", async (带) => {
  const y = await 造结束项目("外贸");
  await 放(y.x);
  const 关 = await 两样(y);
  await raw.user.update({ where: { id: 甲.id }, data: { active: false } });
  const r = await 领(y.x, 带);
  expect(await 两样(y)).toEqual(关);
  expect(await 看(y.x)).toEqual(带 ? { 待办: [false, 乙.id], 计划: [false, 乙.id] } : 关着());
  expect((await 以(乙, () => 撤销公海("领取", r.原负责人!, r.带过来, undefined, r.公海项目))).ok).toBe(true);
  expect(await 两样(y)).toEqual(关);
  expect(await 看(y.x)).toEqual(关着());
});

it("同线的已结束项目：勾了随领取人，没勾不带", async () => {
  for (const 带 of [true, false]) {
    const y = await 造结束项目("内贸");
    await 放(y.x);
    await 领(y.x, 带);
    expect((await 两样(y)).map((v) => v.slice(0, 2))).toEqual(带 ? [[false, 乙.id], [false, 乙.id]] : [[true, 甲.id], [true, 甲.id]]);
  }
});

// 进公海的其余四个入口（手动放进公海上面已有）：都得走到客户层清负责人，原负责人在客户上的待办、计划才关得掉
describe.each([["没有项目", false], ["带 1 个在推项目", true]] as const)("别的入口进公海也关（%s）", (_名, 带项目) => {
  const 进了 = async (x: 造的) => {
    expect(await raw.customerPool.count({ where: { customerId: x.c } })).toBe(1);
    expect(await 看(x)).toEqual(关着());
  };

  it("离职放进公海", async () => {
    const x = await 造(带项目);
    await 以(乙, () => raw.$transaction(async (tx) => { await 离职放进公海(tx, await 停用分拣(tx, 甲.id, "公海", true), 乙.id); }));
    await 进了(x);
  });

  it("恢复后停用负责人去向（回收站恢复）", async () => {
    const x = await 造(带项目);
    await raw.user.update({ where: { id: 甲.id }, data: { active: false } });
    expect(await 恢复后停用负责人去向(x.c, 乙.id)).toMatchObject({ 进了公海: true });
    await 进了(x);
  });

  it("单项目客户跟进公海（开关默认关，打开时）", async () => {
    const x = await 造(带项目);
    // 真实路径里调它之前手上这个项目已经放进项目公海
    await raw.project.updateMany({ where: { customerId: x.c }, data: { pooledAt: 定钟 } });
    const 原 = 公海规则.单项目客户跟着进公海;
    公海规则.单项目客户跟着进公海 = true;
    try {
      expect(await 以(甲, () => raw.$transaction((tx) => 单项目客户跟进公海(tx, { customerId: x.c, ownerId: 甲.id }, 甲.id, 定钟)))).toBe(true);
    } finally {
      公海规则.单项目客户跟着进公海 = 原;
    }
    await 进了(x);
  });

  it("三态夜扫自动进公海", async () => {
    const x = await 造(带项目);
    await raw.customer.update({ where: { id: x.c }, data: { createdAt: new Date(定钟.getTime() - 300 * 86_400_000) } });
    await raw.project.updateMany({ where: { customerId: x.c }, data: { createdAt: new Date(定钟.getTime() - 300 * 86_400_000) } });
    const 今天 = 北京日(定钟);
    await setSetting("orgRules", { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: 加天(今天, -900) }, 三态: { ...默认三态规则, 开: true } });
    await 三态夜扫(new Date());
    // 第一遍建钟（待回收）；进待回收那天挪到 31 天前、提醒次数置满，第二遍收进公海
    await raw.entCustomerClock.updateMany({ data: { enteredDay: 加天(今天, -31), noticeCount: 3, lastNoticeDay: 加天(今天, -11) } });
    await setSetting(三态扫过键, null);
    invalidateSettingsCache();
    expect((await 三态夜扫(new Date()))!.进公海).toEqual([x.c]);
    await 进了(x);
  });
});
