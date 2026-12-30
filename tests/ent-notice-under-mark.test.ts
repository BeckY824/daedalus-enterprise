import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

/**
 * 宁可少标：结果类消息、一批里还剩一件没办的消息，读一遍列表（现况 = 已办才会补标）、办一遍动作之后都仍未读。
 * 假库：EntNotice 按条件真过滤真改；别的表按给的行回。素材编造，时钟注入
 */
type 通 = { id: string; userId: string; dedupeKey: string; title: string; body: string; createdAt: Date; readAt: Date | null };
const 库 = vi.hoisted(() => ({ 通知: [] as unknown[], 表: {} as Record<string, unknown[]> }));
vi.mock("@/lib/prisma", () => {
  type 行 = Record<string, unknown>;
  const 中 = (v: unknown, c: unknown): boolean => {
    if (c === null) return v === null;
    if (c instanceof Date) return (v as Date).getTime() === c.getTime();
    if (typeof c !== "object") return v === c;
    const o = c as { in?: unknown[]; startsWith?: string; gte?: Date; lt?: Date };
    if (o.in) return o.in.includes(v);
    if (o.startsWith !== undefined) return String(v).startsWith(o.startsWith);
    return (!o.gte || (v as Date) >= o.gte) && (!o.lt || (v as Date) < o.lt);
  };
  const 合 = (r: 行, w: 行 = {}): boolean => Object.entries(w).every(([k, c]) =>
    k === "OR" ? (c as 行[]).some((x) => 合(r, x)) : k === "AND" ? (c as 行[]).every((x) => 合(r, x)) : 中(r[k], c));
  const 通知表 = {
    findMany: async (q: { where?: 行 }) => (库.通知 as 行[]).filter((r) => 合(r, q.where)).map((r) => ({ ...r })),
    updateMany: async (q: { where?: 行; data: 行 }) => { const 中的 = (库.通知 as 行[]).filter((r) => 合(r, q.where)); 中的.forEach((r) => Object.assign(r, q.data)); return { count: 中的.length }; },
  };
  const prisma = new Proxy({}, { get: (_, 表: string) => {
    if (表 === "entNotice") return 通知表;
    if (表 === "$queryRawUnsafe") return async (sql: string) => (库.表.状态 ?? []).filter((r) => sql.includes(`'${(r as { t: string }).t}' AS t`));
    return new Proxy({}, { get: (_t, 法: string) => async (q: { where?: 行 }) => {
      const 行们 = ((库.表[表] ?? []) as 行[]).filter((r) => 表 === "entDeleteRequest" || 表 === "entShareConfirm" ? 合(r, q?.where) : true);
      if (法 === "count") return 行们.length;
      if (法 === "groupBy") return 库.表.groupBy ?? [];
      if (法 === "findUnique" || 法 === "findFirst") return 行们[0] ?? null;
      return 行们;
    } });
  } });
  return { prisma, defaultClient: prisma };
});
vi.mock("@/lib/team-scope", () => ({ 看全部: (f: () => unknown) => f() }));
vi.mock("@/lib/enterprise/switch", () => ({ 企业版: () => true }));

import { 消息现况们 } from "@/lib/enterprise/notice-live";
import * as 公用联动 from "@/lib/enterprise/notice-settle";
import * as 财务联动 from "@/lib/project/finance-board/notice-settle-finance";
import * as 教练联动 from "@/packs/coach/lib/coach-topic-settle";

const 联动 = { ...公用联动, ...财务联动, ...教练联动 };

const 我 = { id: "u1", role: "MEMBER" };
const 早 = new Date("2001-03-05T02:00:00Z");
const 晚 = new Date("2001-03-09T02:00:00Z");
const 状 = (t: string, id: string, s: string | null, by: string | null = null, x: string | null = null) => ({ t, id, s, by, x });
const 项目 = (id: string, 改: object = {}) => ({ id, ownerId: "u1", result: null, pooledAt: null, nextStepAt: null, awaitAssignAt: null, replyStartAt: null, replyEndAt: null, commissionOfflinePendingAt: null, commissionOfflineSettledAt: null, ...改 });
const 沟通过 = (projectId: string) => ({ projectId, node: "需求沟通", withProjectCreate: false, followUp: { id: `f-${projectId}`, type: "PHONE", title: "回访", content: "约好下周带样机到现场演示参数", createdAt: 晚, ownerId: "u1", dup: null } });
const 长号 = (头: string) => Array.from({ length: 20 }, (_, i) => `${头}${String(i).padStart(24, "0")}`);
const 项目批 = 长号("p"), 客户批 = 长号("k");
const 截 = (ids: string[]) => ids.join(",").slice(0, 400);
const 摆 = (键们: (string | [string, string, string?])[]) => {
  库.通知 = 键们.map((k, i): 通 => {
    const [dedupeKey, title, body] = typeof k === "string" ? [k, ""] : k;
    return { id: `n${i}`, userId: "u1", dedupeKey, title, body: body ?? "", createdAt: 早, readAt: null };
  });
  return 库.通知 as 通[];
};
const 现况 = () => 消息现况们(我, (库.通知 as 通[]).map((r) => ({ id: r.id })), 早);
/** 读一遍会被补标的键 + 办一遍动作后已读的键 */
const 会被标的 = async () => {
  const 况 = await 现况();
  return (库.通知 as 通[]).filter((r) => 况[r.id].态 === "已办" || r.readAt).map((r) => r.dedupeKey);
};

beforeEach(() => { 库.表 = {}; 库.通知 = []; vi.useFakeTimers({ now: 早, toFake: ["Date"] }); });
afterEach(() => vi.useRealTimers());

describe("消息不误标", () => {
  it("放回一批里首行批了还有待审批：要办，放回办结不标；整批办完才标", async () => {
    const [行] = 摆(["release-cap:r1"]);
    库.表.状态 = [状("release", "r1", "已批准", "u2", "r1"), 状("release", "r1", "待审批", null, "r2")];
    expect((await 现况()).n0).toEqual({ 态: "要办" });
    await 联动.放回办结(["r1"]);
    expect(行.readAt).toBeNull();
    库.表.状态 = [状("release", "r2", "已批准", "u2", "r1"), 状("release", "r2", "已批准", "u2", "r2")];
    await 联动.放回办结(["r2"]);
    expect(行.readAt).not.toBeNull();
  });
  it("放回批一行都查不到：只看", async () => {
    摆(["release-cap:r9"]);
    库.表.状态 = [];
    expect((await 现况()).n0).toEqual({ 态: "只看" });
  });

  it("合并申请执行中：只看（执行失败会放回待同意）", async () => {
    摆(["merge-req:m9:收到"]);
    库.表.状态 = [状("merge", "m9", "执行中")];
    expect((await 现况()).n0).toEqual({ 态: "只看" });
  });

  it("合并：结束 / 同意 / 升级只看；我点过同意的「收到」= 已同意，没点过 = 要办", async () => {
    摆(["merge-req:m1:结束", "merge-req:m1:同意:u2", "merge-req:m1:升级", "merge-req:m2:结束", "merge-req:m2:收到", "merge-req:m3:收到"]);
    库.表.状态 = [状("merge", "m1", "已拒绝"), 状("merge", "m2", "待同意"), 状("merge", "m3", "待同意"), 状("approver", "m2", "待同意"), 状("approver", "m3", "同意")];
    expect(Object.values(await 现况())).toEqual([{ 态: "只看" }, { 态: "只看" }, { 态: "只看" }, { 态: "只看" }, { 态: "要办" }, { 态: "已办", 话: "已同意" }]);
    await 联动.合并办结("m1");
    expect((库.通知 as 通[]).filter((r) => r.readAt)).toEqual([]);
  });
  it("重复咨询超时结果只看", async () => {
    摆(["repeat-todo-timeout:t1", "repeat-todo-timeout-owner:t1"]);
    库.表.状态 = [状("repeat", "t1", "超时默认协同")];
    expect(await 会被标的()).toEqual([]);
    await 联动.重复办结("t1");
    expect(await 会被标的()).toEqual([]);
  });
  it("教练主题：关闭、回复只看；关了的发起写已关闭；主题办结只标发起和追问", async () => {
    摆(["coach-topic:c1:关闭", "coach-topic:c1:回复:h1", "coach-topic:c1:发起"]);
    库.表.状态 = [状("coach", "c1", "已关闭", "u1")];
    expect(Object.values(await 现况())).toEqual([{ 态: "只看" }, { 态: "只看" }, { 态: "已办", 话: "已关闭" }]);
    await 联动.主题办结("c1", "u1");
    expect((库.通知 as 通[]).filter((r) => r.readAt).map((r) => r.dedupeKey)).toEqual(["coach-topic:c1:发起"]);
  });
  it("批量分配键被截断：前面都办了也不算已办；里面有没办的 = 要办", async () => {
    摆([`assign:manual:${截(项目批)}:1`, `owner-assign:${截(客户批)}:u1:1`, `pool-assign:project:${截(项目批)}:u1:1`]);
    库.表.project = 项目批.slice(0, 15).map((id) => 项目(id));
    库.表.followUpProject = 项目批.slice(0, 15).map(沟通过);
    库.表.状态 = 客户批.slice(0, 15).map((id) => 状("cust", id, "u9"));
    expect(Object.values(await 现况())).toEqual([{ 态: "只看" }, { 态: "只看" }, { 态: "只看" }]);
    库.表.followUpProject = [];
    expect((await 现况()).n0).toEqual({ 态: "要办" });
  });
  it("批里有认不出的编号（混着老线索）：不算已办", async () => {
    摆(["assign:auto:a,lead1:1", "owner-assign:k1,k2:u1:1"]);
    库.表.project = [项目("a")];
    库.表.followUpProject = [沟通过("a")];
    库.表.状态 = [状("cust", "k1", "u9")];
    expect(await 会被标的()).toEqual([]);
  });
  it("待认领汇总里还有代收的：自己认完了也只看", async () => {
    摆([["pcr:2001-03-05:u1", "你有 1 个待认领超过 14 天", "你有 1 个待认领超过 14 天，请尽快跟进\n同事 名下有 2 个待认领超过 14 天（账号已停用，需你代为安排）"]]);
    expect(await 会被标的()).toEqual([]);
  });
  it("计划只改了别的、还没做完：计划办结不该由调用方标（日期没变不调）", async () => {
    const { 计划日期变了 } = await import("@/lib/enterprise/notice-settle");
    expect(计划日期变了({ plannedOn: "2001-03-05", plannedAt: 早 }, { on: "2001-03-05", at: 早 })).toBe(false);
    expect(计划日期变了({ plannedOn: null, plannedAt: 早 }, { on: "2001-03-09", at: 晚 })).toBe(true);
  });
  it("合并行：判完到标之间又并进一条（createdAt 顶新）不盖", async () => {
    const [行] = 摆(["due-merged:2001-03-05"]);
    库.通知.push({ id: "m", userId: "u1", dedupeKey: "dueitem:due:plan:f1:2001-03-05", title: "", body: "", createdAt: 早, readAt: 早 });
    库.表.followPlan = [{ id: "f1", ownerId: "u1", done: true, plannedOn: "2001-03-05", plannedAt: 早 }];
    库.表.followPlan = new Proxy(库.表.followPlan, { get: (t, k) => { if (k === "filter") 行.createdAt = 晚; return Reflect.get(t, k); } });
    await 联动.计划办结(["f1"], 早);
    expect(行.readAt).toBeNull();
  });
  it("总账：每种结果类消息、每种一批里还剩一件的，读一遍、办一遍动作，都仍未读", async () => {
    const 结果类 = [
      "release-cap-done:r1", "release-cap-done-owner:r1", "delete-request-done:d1", "delete-request-void:d1", "legacy-transfer-done:l1",
      "objection-done:o1:objector", "objection-done:o1:operator", "objection-done:o1:taker", "objection-done:o1:owner", "objection-void:o1:judge", "objection-void:o1:objector",
      "handover:h1:落空", "handover:h1:作废:接手", "merge-req:m1:结束", "merge-req:m1:同意:u2", "merge-req:m1:升级", "xmerge:x1:结束",
      "share-confirm:ok:s1", "share-confirm:expire:s1", "repeat-todo-timeout:t1", "repeat-todo-timeout-owner:t1", "repeat-note:c1:u1:2001-03-05",
      "apply-r:p1:u1:1:1", "price-done:p1:1", "price-rate-done:p1:1", "refund-confirm:f1:1", "refund-void:f1", "restore-reject:L1", "restore-request-done:L1",
      "coach-topic:c1:关闭", "coach-topic:c1:回复:h1", "verify:p1:判无效:1", "review-progress:p1:2001-03-05", "reply-overdue-out:p1:u1:1",
    ];
    const 剩一件 = [
      "release-cap:r1", "delete-request:d1", "merge-req:m2:收到", `assign:manual:${截(项目批)}:1`, `project-assign:a,b:u1:1`,
      `owner-assign:${截(客户批)}:u1:1`, "due-merged:2001-03-05", "price-rate:p1:USD,EUR:2001-03-05", "share-confirm:remind:s2",
    ];
    摆([...结果类, ...剩一件, ["pcr:2001-03-05:u1", "你有 1 个待认领超过 14 天", "你有 1 个待认领超过 14 天\n另一位名下有 2 个（需你代为安排）"]]);
    库.通知.push(
      { id: "m1", userId: "u1", dedupeKey: "dueitem:due:plan:f1:2001-03-05", title: "", body: "", createdAt: 早, readAt: 早 },
      { id: "m2", userId: "u1", dedupeKey: "dueitem:due:plan:f2:2001-03-05", title: "", body: "", createdAt: 早, readAt: 早 },
    );
    库.表.followPlan = [{ id: "f1", ownerId: "u1", done: true, plannedOn: "2001-03-05", plannedAt: 早 }, { id: "f2", ownerId: "u1", done: false, plannedOn: "2001-03-05", plannedAt: 早 }];
    库.表.project = [...项目批.slice(0, 15), "a", "b", "p1"].map((id) => 项目(id));
    库.表.followUpProject = [...项目批.slice(0, 15), "a"].map(沟通过);
    库.表.entDeleteRequest = [{ batchId: "d1", status: "待处理" }];
    库.表.entShareConfirm = [{ projectId: "s2", state: "待确认" }];
    库.表.状态 = [
      状("release", "r1", "已批准", "u2", "r1"), 状("release", "r1", "待审批", null, "r9"), 状("delete", "d1", "已同意", "u2"), 状("delete", "d1", "待处理"),
      状("merge", "m1", "已拒绝"), 状("merge", "m2", "待同意"), 状("approver", "m2", "待同意"), 状("repeat", "t1", "超时默认协同"), 状("coach", "c1", "已关闭", "u1"),
      状("share", "s2", "待确认"), 状("fin", "p1", null, null, '{"USD":7}'), ...客户批.slice(0, 15).map((id) => 状("cust", id, "u9")),
    ];
    const 标了 = () => (库.通知 as 通[]).filter((r) => !r.dedupeKey.startsWith("dueitem:") && r.readAt).map((r) => r.dedupeKey);
    expect(await 会被标的().then((x) => x.filter((k) => !k.startsWith("dueitem:")))).toEqual([]);
    await 联动.放回办结(["r1"]);
    await 联动.删除办结();
    await 联动.合并办结("m1");
    await 联动.合并办结("m2", "u9");
    await 联动.异议办结(["o1"], true);
    await 联动.划转办结(["l1"]);
    await 联动.重复办结("t1");
    await 联动.主题办结("c1", "u1");
    await 联动.共享办结("s2");
    await 联动.退款办结("f1");
    await 联动.开票办结("i1");
    await 联动.邀请办结("p1", "u1");
    await 联动.入组办结("p1", "u1");
    await 联动.认领办结("p1");
    await 联动.线索办结("a", "u1");
    await 联动.计划办结(["f1", "f2"], 早);
    expect(标了()).toEqual([]);
  });
});
