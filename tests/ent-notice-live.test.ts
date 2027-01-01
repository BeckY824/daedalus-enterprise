import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

/** 消息现况：按那件事现在的状态判；假库顺带数查询句数、验证不写库。素材编造，时钟注入 */
const 库 = vi.hoisted(() => ({ 表: {} as Record<string, unknown[]>, 句: [] as string[], 已读: null as null | { where: unknown } }));
vi.mock("@/lib/prisma", () => {
  const prisma = new Proxy({}, { get: (_, 表: string) => {
    // 状态表并成的那一句：按 SQL 里出现的类回行
    if (表 === "$queryRawUnsafe") return async (sql: string) => { 库.句.push("$queryRawUnsafe"); return (库.表.状态 ?? []).filter((r) => sql.includes(`'${(r as { t: string }).t}' AS t`)); };
    return new Proxy({}, { get: (_t, 法: string) => async (q: { where?: { dedupeKey?: { startsWith?: string; in?: string[] } } }) => {
      库.句.push(`${表}.${法}`);
      if (法 === "groupBy") return 库.表.groupBy ?? [];
      if (法 === "findUnique" || 法 === "findFirst") return (库.表[表] ?? [])[0] ?? null;
      return 库.表[q?.where?.dedupeKey?.startsWith ? "记号" : q?.where?.dedupeKey?.in ? "回执" : 表] ?? [];
    } });
  } });
  return { prisma, defaultClient: prisma };
});
vi.mock("@/lib/team-scope", () => ({ 看全部: (f: () => unknown) => f() }));
vi.mock("@/lib/enterprise/switch", () => ({ 企业版: () => true }));
vi.mock("@/lib/enterprise/org", async (原) => ({ ...(await 原<object>()), 读组织: async () => ({ 成员: new Map([["u1", { 角色们: ["sales"] }], ["u9", { 角色们: ["sales"] }], ["boss", { 角色们: ["director"] }], ["mkt", { 角色们: ["marketing_mgr"] }]]), 离职上级: new Map([["gone", "u1"]]), 停用的: new Set(["gone"]) }) }));
// 放行、备货、底价这些消息只有财务板块开着才办得了（T-1259，关着的另见 ent-finance-off-notice）
vi.mock("@/lib/project-core/finance-board/switch", async (原) => ({ ...(await 原<object>()), 财务板块开着: () => true }));

import { 消息现况们 } from "@/lib/enterprise/notice-live";

const 我 = { id: "u1", role: "MEMBER" };
const 早 = new Date("2001-03-05T02:00:00Z");
const 晚 = new Date("2001-03-09T02:00:00Z");
const 跑 = (键们: (string | [string, string])[], 现在 = 早) => {
  库.表.entNotice = 键们.map((k, i) => ({ id: `n${i}`, dedupeKey: typeof k === "string" ? k : k[0], title: typeof k === "string" ? "" : k[1], createdAt: 早 }));
  return 消息现况们(我, 键们.map((_, i) => ({ id: `n${i}` })), 现在);
};
const 项目 = (id: string, 改: object = {}) => ({ id, ownerId: "u1", result: null, pooledAt: null, nextStepAt: null, awaitAssignAt: null, replyStartAt: null, replyEndAt: null, commissionOfflinePendingAt: null, commissionOfflineSettledAt: null, ...改 });
const 状 = (t: string, id: string, s: string | null, by: string | null = null, x: string | null = null) => ({ t, id, s, by, x });
const 挂沟通 = (projectId: string, at: Date, ownerId = "u1") => ({ projectId, node: "需求沟通", withProjectCreate: false, followUp: { id: `f-${projectId}`, type: "PHONE", title: "回访", content: "约好下周带样机到现场演示参数", createdAt: at, ownerId, dup: null } });

beforeEach(() => { 库.表 = {}; 库.句 = []; vi.useFakeTimers({ now: 早, toFake: ["Date"] }); });
afterEach(() => vi.useRealTimers());

describe("消息现况", () => {
  it("邀请接受了 → 已接受；还没回 → 要办", async () => {
    库.表.状态 = [状("member", "p1|u1", "JOINED", null, "0"), 状("member", "p2|u1", "INVITED", null, "0")];
    expect(await 跑(["invite:p1:u1:1", "invite:p2:u1:1"])).toEqual({ n0: { 态: "已办", 话: "已接受" }, n1: { 态: "要办" } });
  });
  it("别人先批了 → 已处理；自己批的说结果；划转生效 = 已同意、驳回 = 已退回", async () => {
    库.表.状态 = [状("release", "a", "已批准", "u2"), 状("release", "b", "已驳回", "u1"), 状("release", "c", "待审批"), 状("legacy", "d", "已生效", "u1"), 状("legacy", "e", "已驳回", "u1")];
    expect(await 跑(["release-cap:a", "release-cap:b", "release-cap:c", "legacy-transfer:d", "legacy-transfer:e"])).toEqual({
      n0: { 态: "已办", 话: "已处理" }, n1: { 态: "已办", 话: "已退回" }, n2: { 态: "要办" }, n3: { 态: "已办", 话: "已同意" }, n4: { 态: "已办", 话: "已退回" },
    });
  });
  it("等手工退回的那条：没做完 = 要办，做完 = 已办；待裁定那条裁完就算已办", async () => {
    库.表.状态 = [状("objection", "a", "待手工退回"), 状("objection", "b", "已退回")];
    expect(await 跑(["objection-hand:a", "objection-hand:b", "objection:a"])).toEqual({ n0: { 态: "要办" }, n1: { 态: "已办", 话: "已处理" }, n2: { 态: "已办", 话: "已处理" } });
  });
  it("交接等确认：还交给我 = 要办；改给了别人 = 已办；改回给我又算要办；撤回了 = 已办", async () => {
    库.表.状态 = [状("handover", "a", "待确认", null, "u1"), 状("handover", "b", "待确认", null, "u9"), 状("handover", "c", "已撤回", "u2", "u1")];
    expect(await 跑(["handover:a:发起", "handover:b:发起", "handover:c:发起"])).toEqual({ n0: { 态: "要办" }, n1: { 态: "已办", 话: "已改给别人" }, n2: { 态: "已办", 话: "已处理" } });
    库.表.状态 = [状("handover", "b", "待确认", null, "u1")];
    expect((await 跑(["handover:b:发起"])).n0).toEqual({ 态: "要办" });
    // 发给直属上级的「等你审核」：待审核时要办，审完算办了；退回重审时接手人那条只看
    库.表.状态 = [状("handover", "d", "待审核", null, "u1"), 状("handover", "f", "待审核", null, "u9"), 状("handover", "e", "待确认", null, "u9")];
    expect(await 跑(["handover:d:审核", "handover:e:审核", "handover:d:发起", "handover:f:发起"])).toEqual({ n0: { 态: "要办" }, n1: { 态: "已办", 话: "已通过" }, n2: { 态: "只看" }, n3: { 态: "已办", 话: "已改给别人" } });
  });
  it("线索待销售确认 / 认领：项目转走了 = 已转走；负责人停用归上级的照旧要办；复核那两步不看负责人，停在终判时只有系统管理员要办", async () => {
    库.表.project = [项目("a"), 项目("b", { ownerId: "u9" }), 项目("c", { ownerId: "gone" }), 项目("d", { ownerId: "u9" })];
    库.表.状态 = [状("verify", "a", "销售终验"), 状("verify", "b", "销售认领"), 状("verify", "c", "销售终验"), 状("verify", "d", "总管理终判")];
    expect(await 跑(["verify:a:销售终验:1", "verify:b:销售终验:1", "verify:c:销售认领:1", "verify:d:市场复核:1"])).toEqual({ n0: { 态: "要办" }, n1: { 态: "已办", 话: "已转走" }, n2: { 态: "要办" }, n3: { 态: "已办", 话: "已处理" } });
  });
  it("共享确认：点得了同意的要办；建的人、只被抄到的上级只看", async () => {
    库.表.状态 = [状("share", "a", "待确认", null, "u9|u1"), 状("share", "b", "待确认", null, "u1|u9"), 状("share", "c", "待确认", null, "u9|u9")];
    expect(await 跑(["share-confirm:remind:a", "share-confirm:remind:b", "share-confirm:ask:c:u1"])).toEqual({ n0: { 态: "要办" }, n1: { 态: "只看" }, n2: { 态: "只看" } });
  });
  it("点评过的项目有进展（只能点不再提醒）一律只看", async () => {
    expect((await 跑(["review-progress:p1:2001-03-05"])).n0).toEqual({ 态: "只看" });
  });
  it("跟进做完 → 已跟进；改期后又逾期：旧的已办、新的要办", async () => {
    库.表.followPlan = [
      { id: "f1", ownerId: "u1", done: true, plannedOn: "2001-03-04", plannedAt: 早 },
      { id: "f2", ownerId: "u1", done: false, plannedOn: "2001-03-07", plannedAt: 早 },
    ];
    expect(await 跑(["overdue:plan:f1:2001-03-04", "overdue:plan:f2:2001-03-02", "due:plan:f2:2001-03-07"], 早))
      .toEqual({ n0: { 态: "已办", 话: "已跟进" }, n1: { 态: "已办", 话: "已改期" }, n2: { 态: "要办" } });
    expect((await 跑(["overdue:plan:f2:2001-03-07"], 晚)).n0).toEqual({ 态: "要办" });
  });
  it("按天合并行：当天记号行全了结 → 已办", async () => {
    库.表.记号 = [{ dedupeKey: "dueitem:due:plan:f1:2001-03-05", createdAt: 早 }];
    库.表.followPlan = [{ id: "f1", ownerId: "u1", done: true, plannedOn: "2001-03-05", plannedAt: 早 }];
    expect((await 跑(["due-merged:2001-03-05"])).n0).toEqual({ 态: "已办", 话: "已跟进" });
  });
  it("分配：记过沟通 = 已沟通；豁免 = 已豁免；换了人 = 已转走；还在手上 = 要办；认不出的 id 只看", async () => {
    库.表.project = [项目("a"), 项目("b", { ownerId: "u9" }), 项目("c", { ownerId: "u9" }), 项目("d")];
    库.表.状态 = [状("giveup", "b", null), 状("cust", "k1", "u9"), 状("cust", "k2", "u1")];
    库.表.followUpProject = [挂沟通("a", 晚)];
    expect(await 跑(["assign:manual:a:1", "assign:auto:b:1", "project-assign:c:u1:1", "pool-assign:project:d:u1:1", "assign:auto:zz:1", "owner-assign:k1:u1:1", "pool-assign:customer:k2:u1:1"])).toEqual({
      n0: { 态: "已办", 话: "已沟通" }, n1: { 态: "已办", 话: "已豁免" }, n2: { 态: "已办", 话: "已转走" }, n3: { 态: "要办" }, n4: { 态: "只看" }, n5: { 态: "已办", 话: "已转走" }, n6: { 态: "只看" },
    });
  });
  it("待认领提醒：自己名下没有了 = 已认领；抄送给上级的不猜", async () => {
    expect(await 跑([["pcr:2001-03-05:u1", "你有 2 个待认领超过 14 天"], ["pcr:2001-03-04:u1", "待认领提醒：3 个超过 14 天"]])).toEqual({ n0: { 态: "已办", 话: "已认领" }, n1: { 态: "只看" } });
  });
  it("超时未跟进、指定回复：记了有效沟通 = 已办；改了指定时间 = 已改期", async () => {
    const 时 = new Date("2001-03-05T06:00:00Z");
    const 提 = new Date(时.getTime() - 30 * 60_000).toISOString();
    库.表.project = [项目("a"), 项目("b"), 项目("c", { replyStartAt: 时 }), 项目("d", { replyStartAt: 时 }), 项目("e", { replyStartAt: 时 })];
    库.表.followUpProject = [挂沟通("a", 晚), 挂沟通("c", 晚)];
    expect(await 跑([`reply-overdue:a:u1:${早.toISOString()}`, `reply-overdue:b:u1:${早.toISOString()}:再`, `reply-due:c:${提}`, `reply-due:d:${提}`, "reply-due:e:2001-03-01T00:00:00.000Z"])).toEqual({
      n0: { 态: "已办", 话: "已沟通" }, n1: { 态: "要办" }, n2: { 态: "已办", 话: "已回复" }, n3: { 态: "要办" }, n4: { 态: "已办", 话: "已改期" },
    });
  });
  it("线索验证、发货、底价、汇率、提成", async () => {
    库.表.project = [项目("a"), 项目("b"), 项目("c", { commissionOfflinePendingAt: 早, result: "交付结清" }), 项目("d")];
    库.表.状态 = [
      状("verify", "a", "市场复核"), 状("verify", "b", null),
      状("ship", "s1", "待放行"), 状("ship", "s2", "已备好"),
      状("fin", "a", null, null, null), 状("fin", "b", "100", null, '{"USD":7}'),
      状("com", "d", "88"),
    ];
    // T-1486：u1 是销售，待判定改由财务选（财务看到「要办」在 ent-commission-offline 里测）
    expect(await 跑(["verify:a:市场复核:1", "verify:b:市场复核:1", "verify:a:判无效:1", "ship-ask:s1:1", "ship-ready-ask:s2", "price-need:a", "price-ask:b:2001-03-05", "price-rate:b:USD,EUR:2001-03-05", "price-rate:b:USD:2001-03-05", `commission-pending:c:${早.getTime()}`, "commission-pending:d:1", "commission-base-price:d"])).toEqual({
      n0: { 态: "要办" }, n1: { 态: "已办", 话: "已处理" }, n2: { 态: "只看" }, n3: { 态: "要办" }, n4: { 态: "已办", 话: "已处理" },
      n5: { 态: "要办" }, n6: { 态: "已办", 话: "已填" }, n7: { 态: "要办" }, n8: { 态: "已办", 话: "已填" },
      n9: { 态: "已办", 话: "不由你判" }, n10: { 态: "已办", 话: "已判定" }, n11: { 态: "已办", 话: "已填" },
    });
  });
  it("申请恢复：客户还无效且申请在等 = 要办；已恢复、被驳回过 = 已处理", async () => {
    const 毫 = String(早.getTime() + 1000), 标 = String(早.getTime() - 86_400_000);
    库.表.状态 = [
      状("invalid", "k1", 标), 状("invalid", "k2", null), 状("invalid", "k3", 标),
      状("areq", "k1", "u7", 毫, "L1"), 状("areq", "k3", "u7", 毫, "L3"), 状("arej", "k3", '{"申请ids":["L3"]}', 毫),
    ];
    expect(await 跑(["restore-request:k1:u7:1", "restore-request:k2:u7:1", "restore-request:k3:u7:1"])).toEqual({ n0: { 态: "要办" }, n1: { 态: "已办", 话: "已处理" }, n2: { 态: "已办", 话: "已处理" } });
  });
  it("认不出的只看；只读不写；每类都来一条也不超过 12 句", async () => {
    库.表.状态 = [状("invalid", "k1", "1")];
    库.表.project = [项目("p", { replyStartAt: 早 })];
    库.表.记号 = [{ dedupeKey: "dueitem:due:plan:f1:2001-03-05", createdAt: 早 }];
    库.表.followUpProject = [挂沟通("p", 晚)];
    const r = await 跑(["auto:abc:1", "release-cap:a", "delete-request:b", "legacy-transfer:c", "objection:d", "handover:e:发起", "merge-req:f:1", "share-confirm:ask:g:u1", "repeat-todo:h", "invite:i:u1:1", "apply:i:u2:1",
      "invoice-ask:j", "refund-new:k", "coach-topic:t:1", "due:plan:f1:2001-03-05", "due:next:p:2001-03-05", "due-merged:2001-03-05", "assign:manual:p:1", "owner-assign:k9:u1:1", ["pcr:2001-03-05:u1", "你有 1 个待认领超过 14 天"],
      `reply-overdue:p:u1:${早.toISOString()}`, "reply-due:p:2001-03-05T01:30:00.000Z", "verify:p:市场复核:1", "restore-request:k1:u7:1", "ship-ask:s:1", "price-need:p", "commission-base-price:p"]);
    expect(r.n0).toEqual({ 态: "只看" });
    expect(库.句.length).toBeLessThanOrEqual(12);
    expect(库.句.every((s) => s === "$queryRawUnsafe" || /\.(findMany|findUnique|groupBy)$/.test(s))).toBe(true);
  });
});
