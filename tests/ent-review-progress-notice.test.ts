/**
 * F-072（E-1029 选 A）：点评后 30 天内，被点评的项目推进节点或新增跟进，给点评人发站内提醒；同项目一天一条；可「不再提醒这个项目」。
 * 时钟全部注入（基 = 北京今天中午，各事件按基加减），不写日历字面量。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
const 登录 = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null } }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => 登录.user, getCurrentUser: async () => 登录.user }));
vi.mock("@/packs/feishu/lib/feishu-push", () => ({ 推通知们: async () => {} }));

import { defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 改项目节点, 批量改项目节点 } from "@/lib/project/node-write";
import { 记项目沟通 } from "@/lib/project/db";
import { saveFollowUp } from "@/app/(app)/customers/[id]/actions";
import { patchCustomer } from "@/app/(app)/customers/actions";
import { 默认组织规则 } from "@/lib/project/org-rules";
import { 教练范围开关key, 教练范围名单key } from "@/lib/enterprise/coach-scope";
import { 点评后有进展, 点评进展种类, 合成摘要, 静音点评进展, 静音键, 静音项目of, 进展键 } from "@/lib/enterprise/review-progress-notice";
import { 我的通知 } from "@/lib/enterprise/notify";
import { 过能看项目的收件人 } from "@/packs/coach/lib/coach-topic-db";
import { 读组织 } from "@/lib/enterprise/org";
import { 权限项目选 } from "@/lib/enterprise/permissions";
import { 北京今天零点 } from "@/lib/research/ent-limits";
import { dayjs } from "@/lib/utils";

const 天 = 86_400_000;
const 基 = new Date(北京今天零点().getTime() + 12 * 3_600_000);
const 加 = (ms: number) => new Date(基.getTime() + ms);

let 甲: string, 教练: string, 老板: string, 没角色: string, 停用: string, 客户: string, 项目: string;
let 序 = 0;
const 建人 = async (email: string, 补: Record<string, unknown> = {}) => (await raw.user.create({ data: { email, name: email, title: "", role: "SALES", password: "x", ...补 } })).id;
const 点评 = (authorId: string, at: Date, projectId = 项目) => raw.entCoachTopic.create({ data: { projectId, node: "痛点挖掘", title: "点评", body: "建议", authorId, createdAt: at } });
const 推 = (at: Date, 谁 = 甲, 到 = "方案敲定", projectId = 项目) =>
  raw.$transaction((tx) => 改项目节点(tx, { projectId, 从: { phase: "商机", node: "痛点挖掘", result: null }, 到: { phase: "商机", node: 到, result: null }, 操作人: { id: 谁 }, 另写: {}, 留痕: { userId: 谁, at } }));
const 提醒们 = (userId: string, projectId = 项目) => raw.entNotice.findMany({ where: { userId, kind: 点评进展种类, dedupeKey: { startsWith: `review-progress:${projectId}:` } }, orderBy: { createdAt: "asc" } });

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  甲 = await 建人("jia");
  教练 = await 建人("coach", { role: "ADMIN" });
  老板 = await 建人("boss");
  没角色 = await 建人("none");
  停用 = await 建人("off", { active: false });
  await raw.entMember.createMany({ data: [{ userId: 甲, bizRole: "sales" }, { userId: 教练, bizRole: "coach" }, { userId: 老板, bizRole: "director" }, { userId: 停用, bizRole: "director" }] });
  客户 = (await raw.customer.create({ data: { name: "客户甲", phone: "", salesOwnerId: 甲 } })).id;
  // 记沟通要有联系人；只有一位时系统自动带上
  await raw.contact.create({ data: { customerId: 客户, name: "联系人甲" } });
  项目 = (await raw.project.create({ data: { name: `项目${++序}`, customerId: 客户, ownerId: 甲, creatorId: 甲, phase: "商机", node: "痛点挖掘" } })).id;
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); invalidateSettingsCache(); });

describe("30 天窗口（以最近一次点评起算）", () => {
  it("29 天前点评、今天推进：点评人 1 条站内提醒，链项目页，不推飞书；摘要写推进到哪", async () => {
    await 点评(教练, 加(-29 * 天));
    await 推(基);
    const r = await 提醒们(教练);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ link: `/projects/${项目}`, feishuStatus: "没推", body: "推进到「方案敲定」", dedupeKey: 进展键(项目, 基) });
  });
  it("刚好 30 天算在内；31 天前的点评不提醒", async () => {
    await 点评(教练, 加(-30 * 天));
    await 点评(老板, 加(-31 * 天));
    await 推(基);
    expect(await 提醒们(教练)).toHaveLength(1);
    expect(await 提醒们(老板)).toHaveLength(0);
  });
  it("旧点评过期但 5 天前又点评了一次：按最近一次起算，提醒", async () => {
    await 点评(教练, 加(-60 * 天));
    await 点评(教练, 加(-5 * 天));
    await 推(基);
    expect(await 提醒们(教练)).toHaveLength(1);
  });
  it("系统管理员软删的点评不算", async () => {
    await raw.entCoachTopic.create({ data: { projectId: 项目, node: "n", title: "t", body: "b", authorId: 教练, createdAt: 加(-1 * 天), deletedAt: 基 } });
    await 推(基);
    expect(await 提醒们(教练)).toHaveLength(0);
  });
});

describe("一天合成一条", () => {
  it("同一天推进两次再记一条跟进：一行，摘要合并，已读的重新变未读", async () => {
    await 点评(教练, 加(-1 * 天));
    await 推(加(-3_600_000), 甲, "方案敲定");
    await raw.entNotice.updateMany({ where: { userId: 教练 }, data: { readAt: 基 } });
    await 推(基, 甲, "成交推进");
    const 沟通结果 = await 记项目沟通({ id: 甲, role: "SALES" }, 项目, { 阶段: "商机", type: "PHONE", content: "电话里聊了报价细节，客户要内部讨论", occurredAt: dayjs(基).format("YYYY-MM-DD HH:mm") }, 加(3_600_000));
    expect(沟通结果.ok).toBe(true);
    const r = await 提醒们(教练);
    expect(r).toHaveLength(1);
    expect(r[0].body).toBe("推进到「成交推进」；新增 1 条跟进");
    expect(r[0].readAt).toBeNull();
  });
  it("跨北京自然日：新建一条", async () => {
    await 点评(教练, 加(-1 * 天));
    await 推(基);
    await 推(加(天), 甲, "成交推进");
    expect(await 提醒们(教练)).toHaveLength(2);
  });
  it("合成摘要：节点取最新、跟进累加", () => {
    expect(合成摘要(null, { 种: "跟进" })).toBe("新增 1 条跟进");
    expect(合成摘要("新增 2 条跟进", { 种: "节点", 到: "签约" })).toBe("推进到「签约」；新增 2 条跟进");
    expect(合成摘要("推进到「甲」；新增 2 条跟进", { 种: "跟进" })).toBe("推进到「甲」；新增 3 条跟进");
    expect(合成摘要("推进到「甲」", { 种: "节点", 到: "乙" })).toBe("推进到「乙」");
  });
});

describe("不再提醒这个项目", () => {
  it("静音后不提醒；他再次点评后恢复；静音不影响别的点评人", async () => {
    await 点评(教练, 加(-2 * 天));
    await 点评(老板, 加(-2 * 天));
    await 静音点评进展(raw, 教练, 项目, 加(-1 * 天));
    await 推(基);
    expect(await 提醒们(教练)).toHaveLength(0);
    expect(await 提醒们(老板)).toHaveLength(1);
    await 点评(教练, 加(-3_600_000));
    await 推(加(3_600_000), 甲, "成交推进");
    expect(await 提醒们(教练)).toHaveLength(1);
  });
  it("静音记号不进铃铛；提醒行带静音项目 id", async () => {
    await 点评(教练, 加(-1 * 天));
    await 推(基);
    await 静音点评进展(raw, 教练, 项目, 基);
    const 行 = await 我的通知(教练);
    expect(行).toHaveLength(1);
    expect(行[0].静音项目).toBe(项目);
    expect(静音项目of("点评进展", 进展键(项目, 基))).toBe(项目);
    expect(静音项目of("别的", 静音键(项目))).toBeNull();
  });
  it("静音后重读通知（等于刷新）仍带已静音；他再点评、有新进展提醒后不再带（T-0353）", async () => {
    await 点评(教练, 加(-1 * 天));
    await 推(基);
    expect((await 我的通知(教练))[0].已静音).toBeUndefined();
    await 静音点评进展(raw, 教练, 项目, 加(3_600_000));
    expect((await 我的通知(教练))[0].已静音).toBe(true);
    await 点评(教练, 加(2 * 3_600_000));
    await 推(加(3 * 3_600_000), 甲, "成交推进");
    const 后 = await 我的通知(教练);
    expect(后[0].静音项目).toBe(项目);
    expect(后[0].已静音).toBeUndefined();
  });
});

describe("不提醒的情形", () => {
  it("点评人自己推进、自己写跟进：不提醒自己", async () => {
    await 点评(老板, 加(-天));
    await 推(基, 老板);
    expect(await 提醒们(老板)).toHaveLength(0);
  });
  it("改客户资料、改项目名：不提醒", async () => {
    await 点评(教练, 加(-天));
    登录.user = { ...登录.user, id: 甲, role: "SALES" };
    // 走真实的客户保存动作（patchCustomer）；没配必填规则，节点不会被推
    expect(await patchCustomer(客户, "remark", "备注一下")).toMatchObject({ ok: true });
    expect(await patchCustomer(客户, "addrDetail", "某路 1 号")).toMatchObject({ ok: true });
    expect((await raw.project.findUniqueOrThrow({ where: { id: 项目 } })).node).toBe("痛点挖掘");
    await raw.project.update({ where: { id: 项目 }, data: { name: "改名" } });
    expect(await raw.entNotice.count({ where: { kind: 点评进展种类 } })).toBe(0);
  });
  it("保存客户资料触发必填齐自动推进（节点往前推了）：点评人照常收到提醒", async () => {
    await 点评(教练, 加(-天));
    await setSetting("business", { projectMode: true });
    await setSetting("orgRules", { ...默认组织规则, 节点推进: { 开: true, 必填: { 痛点挖掘: ["国家"] }, 生效于: null, 范围: "全部" } });
    登录.user = { ...登录.user, id: 甲, role: "SALES" };
    expect(await patchCustomer(客户, "country", "德国")).toMatchObject({ ok: true });
    const 现 = await raw.project.findUniqueOrThrow({ where: { id: 项目 } });
    expect(现.node).not.toBe("痛点挖掘");
    const r = await 提醒们(教练);
    expect(r).toHaveLength(1);
    expect(r[0].body).toBe(`推进到「${现.node}」`);
  });
  it("没有业务角色（看不到项目）、已停用的点评人：不提醒", async () => {
    await 点评(没角色, 加(-天));
    await 点评(停用, 加(-天));
    await 推(基);
    expect(await raw.entNotice.count({ where: { kind: 点评进展种类 } })).toBe(0);
  });
  it("往回退不提醒（总控定：只在节点往前推进时提醒）", async () => {
    await 点评(教练, 加(-天));
    await raw.project.update({ where: { id: 项目 }, data: { node: "方案敲定" } });
    await raw.$transaction((tx) => 改项目节点(tx, { projectId: 项目, 从: { phase: "商机", node: "方案敲定", result: null }, 到: { phase: "商机", node: "痛点挖掘", result: null }, 操作人: { id: 甲 }, 另写: {}, 留痕: { userId: 甲, at: 基 } }));
    expect(await 提醒们(教练)).toHaveLength(0);
    await 推(加(3_600_000));
    expect(await 提醒们(教练)).toHaveLength(1);
  });
  it("项目合并、导入改项目带「不提醒点评人」：往前推也不提醒；两处调用都带标记", async () => {
    await 点评(教练, 加(-天));
    await raw.$transaction((tx) => 改项目节点(tx, { projectId: 项目, 从: { phase: "商机", node: "痛点挖掘", result: null }, 到: { phase: "商机", node: "方案敲定", result: null }, 操作人: { id: 甲 }, 另写: {}, 留痕: { userId: 甲, at: 基 }, 不提醒点评人: true }));
    expect(await 提醒们(教练)).toHaveLength(0);
    const 根 = path.resolve(__dirname, "../src");
    for (const f of ["lib/enterprise/project-merge.ts", "lib/enterprise-import/project-target.ts"]) expect(fs.readFileSync(path.join(根, f), "utf8")).toMatch(/不提醒点评人: true/);
  });
  it("节点没动（只换结局）不算推进", async () => {
    await 点评(教练, 加(-天));
    await raw.$transaction((tx) => 改项目节点(tx, { projectId: 项目, 从: { phase: "商机", node: "痛点挖掘", result: null }, 到: { phase: "商机", node: "痛点挖掘", result: "丢单" }, 操作人: { id: 甲 }, 另写: {}, 留痕: { userId: 甲, at: 基 } }));
    expect(await 提醒们(教练)).toHaveLength(0);
  });
});

describe("教练名单收窄 + 已结束又转过手的项目（T-0550：读组织于 照旧带已结项转手）", () => {
  it("教练名单只有结束时的负责人甲：项目结束后转给乙，写跟进后点评人照旧收到「点评后有进展」", async () => {
    const 乙 = await 建人("yi");
    await raw.entMember.create({ data: { userId: 乙, bizRole: "sales" } });
    await raw.project.update({ where: { id: 项目 }, data: { ownerId: 乙, closedAt: 加(-10 * 天) } });
    await raw.projectNodeLog.create({ data: { projectId: 项目, userId: 乙, at: 加(-5 * 天), kind: "transfer", fromOwnerId: 甲, toOwnerId: 乙, toPhase: "商机", toNode: "痛点挖掘" } });
    await raw.setting.createMany({ data: [{ key: 教练范围开关key, value: "true" }, { key: 教练范围名单key, value: JSON.stringify({ [教练]: [甲] }) }] });
    invalidateSettingsCache();
    忘掉企业版范围();
    await 点评(教练, 加(-天));
    await raw.$transaction((tx) => 点评后有进展(tx, { projectId: 项目, 谁: 乙, 事件: { 种: "跟进" }, 现在: 基 }));
    expect((await 提醒们(教练)).map((n) => n.body)).toEqual(["新增 1 条跟进"]);
  });
});

describe("各触发入口", () => {
  it("查重领取记沟通：挂到原有项目会提醒；建项目带出的不提醒", async () => {
    await 点评(教练, 加(-天));
    const { 查重领取记沟通 } = await import("@/lib/enterprise/dedupe-claim");
    const 好 = { type: "PHONE", method: null, initiator: null, content: "客户确认下周来厂验货", occurredAt: 基, nextStepAt: null, nextStepText: null };
    await raw.$transaction((tx) => 查重领取记沟通(tx, 甲, 项目, 好 as never, 基, true));
    expect(await 提醒们(教练)).toHaveLength(0);
    await raw.$transaction((tx) => 查重领取记沟通(tx, 甲, 项目, 好 as never, 基, false));
    expect((await 提醒们(教练)).map((n) => n.body)).toEqual(["新增 1 条跟进"]);
  });
  it("首页 AI 改节点（走 改项目节点，入口「首页AI」）往前推会提醒", async () => {
    await 点评(教练, 加(-天));
    await 推(基);
    expect((await 提醒们(教练)).map((n) => n.body)).toEqual(["推进到「方案敲定」"]);
  });
  it("批量改项目节点（市场分配进线索验证）", async () => {
    await 点评(教练, 加(-天));
    await raw.project.update({ where: { id: 项目 }, data: { phase: "线索", node: "潜客培育" } });
    await raw.$transaction((tx) => 批量改项目节点(tx, { ids: [项目], 从: { phase: "线索", node: "潜客培育" }, 到节点: "线索验证", 操作人: 甲, reason: "r" }));
    expect((await 提醒们(教练, 项目, ))[0]?.body).toBe("推进到「线索验证」");
  });
  it("客户页新建沟通（saveFollowUp 挂项目）", async () => {
    await 点评(教练, new Date(Date.now() - 天));
    登录.user = { ...登录.user, id: 甲, role: "SALES" };
    const r = await saveFollowUp({ customerId: 客户, type: "PHONE", content: "电话里聊了报价细节，客户要内部讨论", status: "已完成", occurredAt: dayjs().format("YYYY-MM-DD HH:mm"), projectId: 项目 } as never);
    expect(r).not.toHaveProperty("error");
    expect((await raw.entNotice.findMany({ where: { userId: 教练, kind: 点评进展种类 } })).map((n) => n.body)).toEqual(["新增 1 条跟进"]);
  });
});

describe("T-0643 停用下级建的项目离职交接走后：旧上级不再收进展提醒（收件人判定带交接痕）", () => {
  let 市管: string, 离职人: string, 项: string;
  beforeEach(async () => {
    市管 = await 建人("t643_sg");
    离职人 = await 建人("t643_qy", { active: false });
    await raw.entMember.createMany({ data: [{ userId: 市管, bizRole: "marketing_mgr" }, { userId: 离职人, bizRole: "channel_ops", managerId: 市管 }] });
    项 = (await raw.project.create({ data: { name: `T643项目${++序}`, customerId: 客户, ownerId: 甲, creatorId: 离职人, phase: "商机", node: "痛点挖掘" } })).id;
    await 点评(市管, 加(-天), 项);
    invalidateSettingsCache(); 忘掉企业版范围();
  });
  const 交接走 = () => raw.projectNodeLog.create({ data: { projectId: 项, userId: 市管, kind: "transfer", fromOwnerId: 离职人, toOwnerId: 甲, toPhase: "商机", toNode: "痛点挖掘", reason: "离职交接：原负责人 → 接手人" } });
  const 取项 = async () => (await raw.project.findUniqueOrThrow({ where: { id: 项 }, select: { name: true, node: true, ...权限项目选 } })) as never;

  it("对照（没交接）：旧上级（停用者的直属上级）照常收提醒、照常过收件人", async () => {
    await 推(基, 甲, "方案敲定", 项);
    expect(await 提醒们(市管, 项)).toHaveLength(1);
    expect(await 过能看项目的收件人([市管], await 取项(), await 读组织())).toEqual([市管]);
  });
  it("离职交接走了：不发进展提醒（含项目名、摘要的那条不落库）", async () => {
    await 交接走();
    await 推(基, 甲, "方案敲定", 项);
    expect(await 提醒们(市管, 项)).toHaveLength(0);
  });
  it("离职交接走了：主题通知的收件人过滤也不放行；新负责人（甲）不受影响", async () => {
    await 交接走();
    expect(await 过能看项目的收件人([市管, 甲], await 取项(), await 读组织())).toEqual([甲]);
  });
  it("在途：交接前已落库、还没读的提醒不追删（已发出的就是已发出）；交接后同一天再有进展，那一行不再被顶新", async () => {
    await 推(基, 甲, "方案敲定", 项);
    const 前 = await 提醒们(市管, 项);
    expect(前).toHaveLength(1);
    await 交接走();
    await 推(加(3_600_000), 甲, "方案敲定", 项);
    const 后 = await 提醒们(市管, 项);
    expect(后).toHaveLength(1);
    expect(后[0].createdAt.getTime()).toBe(前[0].createdAt.getTime());
  });
});

describe("只在收口处调用（改客户资料等入口不触发）", () => {
  it("调 点评后有进展 的只有五处", () => {
    const 根 = path.resolve(__dirname, "../src");
    const 命中: string[] = [];
    const 走 = (d: string) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) { if (f.name !== "generated") 走(p); } else if (/\.tsx?$/.test(f.name) && /点评后有进展\(/.test(fs.readFileSync(p, "utf8")) && !p.endsWith("review-progress-notice.ts")) 命中.push(path.relative(根, p)); } };
    走(根);
    expect(命中.sort()).toEqual(["app/(app)/customers/[id]/actions.ts", "lib/enterprise/dedupe-claim.ts", "lib/project/db.ts", "lib/project/node-write.ts"]);
  });
});
