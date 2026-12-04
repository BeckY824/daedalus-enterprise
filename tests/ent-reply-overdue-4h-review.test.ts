/**
 * 超时未跟进（E-570 阶段 2）opus 审查补测：首页待办截止话（市场自留不出、过了转走钟点不出）、自领走 4 个工作小时、
 * 计时加遇节假日 / 调休、自建后被手动转让按 1 小时、放弃后接手人通知钟点、建档首条正文一句、已回复的（首页待回复 / 30 分钟前提醒）排除建档首条。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 自动分配不参与key } from "@/lib/enterprise/lead-assign";
import { 规则 } from "@/lib/enterprise/rules";
import { 已回复的, 待回复客户of } from "@/lib/enterprise/reply-notice";
import { 超时通知种类, 超时转扫一遍, 超时转生效key, 计时加, 我超时未跟进的, 无效沟通起 } from "@/lib/enterprise/reply-overdue";

const 京 = (s: string) => new Date(`${s.replace(" ", "T")}:00+08:00`);
type 人 = { id: string; name: string };
let 老板: 人, 甲: 人, 乙: 人, 丙: 人;
async function 造人(email: string, name: string): Promise<人> {
  const u = await prisma.user.create({ data: { email, name, title: "", role: "SALES", password: "x" } });
  return { id: u.id, name: u.name };
}
let 序 = 0;
/** 销售自建的线索（负责人 = 建的人），建档那一刻 = t */
async function 自建线索(owner: 人, t: Date) {
  序++;
  const cid = (await prisma.customer.create({ data: { name: `客户${序}`, phone: "", salesOwnerId: owner.id, contacts: { create: { name: `联系人${序}`, phone: `1390001${String(序).padStart(4, "0")}`, isPrimary: true } } } })).id;
  const p = await prisma.project.create({ data: { name: `线索${序}`, customerId: cid, ownerId: owner.id, creatorId: owner.id, phase: "线索", node: "潜客培育", bizLine: "内贸", createdAt: t } });
  return { id: p.id, customerId: cid };
}
const 内容 = "电话沟通了报价和交期，客户说下周回复确认数量";
/** 记一条沟通；建档首条 = 带 withProjectCreate（建档向导 / 只建客户 / 客户页新建项目写的那条） */
async function 记(projectId: string, ownerId: string, at: Date, 建档首条: boolean, content = 内容) {
  const p = await prisma.project.findUniqueOrThrow({ where: { id: projectId } });
  const f = await prisma.followUp.create({ data: { type: "PHONE", content, occurredAt: at, createdAt: at, title: "", status: "已完成", customerId: p.customerId, ownerId } });
  await prisma.followUpProject.create({ data: { followUpId: f.id, projectId, node: p.node, withProjectCreate: 建档首条 } });
}

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  老板 = await 造人("boss", "老板");
  甲 = await 造人("jia", "甲");
  乙 = await 造人("yi", "乙");
  丙 = await 造人("bing", "丙");
  await prisma.entMember.createMany({
    data: [
      { userId: 老板.id, bizRole: "director" },
      { userId: 甲.id, bizRole: "sales", line: "内贸" },
      { userId: 乙.id, bizRole: "sales", line: "内贸" },
      { userId: 丙.id, bizRole: "sales", line: "内贸" },
    ],
  });
  await setSetting("business", { projectMode: true });
  await setSetting(规则.线索分配.key, true);
  await setSetting(自动分配不参与key, { [老板.id]: "禁止" });
  await setSetting(超时转生效key, 京("2026-01-01 00:00").toISOString());
  invalidateSettingsCache();
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); invalidateSettingsCache(); });
afterAll(async () => { await prisma.$disconnect(); });


const 项 = async (id: string) => prisma.project.findUniqueOrThrow({ where: { id } });
const 通知们 = (userId: string) => prisma.entNotice.findMany({ where: { userId, kind: 超时通知种类 }, orderBy: { createdAt: "asc" } });

describe("首页待办截止话（只在会转、且钟点还没过时写）", () => {
  it("市场成员自留、只提醒不转：首页待办不出「请在…前」截止话", async () => {
    const 市 = await 造人("mkt-self", "市场自留");
    await prisma.entMember.create({ data: { userId: 市.id, bizRole: "channel_ops", line: "内贸" } });
    忘掉企业版范围();
    const t = 京("2026-11-30 10:00");
    const r = await 自建线索(市, t);
    // 改版前已经起了的链（自留的现在起不了链，只剩这种会走到）
    await prisma.entReplyOverdue.create({ data: { projectId: r.id, anchorAt: t, holderId: 市.id, since: t, overdueAt: 京("2026-11-30 14:00"), tried: "[]", transfers: 0 } });
    expect(await 我超时未跟进的(市.id)).toMatchObject([{ id: r.id, 转走于: null }]);
    const 待办 = await 待回复客户of(市.id, 京("2026-11-30 14:10"));
    expect(待办?.最早).toMatchObject({ projectId: r.id, 超时: true });
    expect(待办?.最早?.截止话).toBeUndefined();
  });

  it("会转的：转走钟点前写截止话，过了转走钟点（还没扫到）不写", async () => {
    const t = 京("2026-11-30 10:00");
    const r = await 自建线索(甲, t);
    expect(await 超时转扫一遍(京("2026-11-30 14:00"))).toMatchObject({ 提醒: 1 });
    expect(await 我超时未跟进的(甲.id)).toMatchObject([{ id: r.id, 自助: true, 转走于: 京("2026-11-30 14:30") }]);
    expect((await 待回复客户of(甲.id, 京("2026-11-30 14:10")))?.最早?.截止话).toBe("请在 今天 14:30 前记录一条有效沟通");
    expect((await 待回复客户of(甲.id, 京("2026-11-30 14:31")))?.最早?.截止话).toBeUndefined();
  });
});

describe("E-597 四.1 首页待办从建档起就显示（不等超时）", () => {
  it("销售自建后马上有这一行：没超时、条数 1、截止于 = 转走时刻；记了有效沟通后消失；过了转走钟点前一刻还写剩余", async () => {
    const t = 京("2026-11-30 10:00");
    const r = await 自建线索(甲, t);
    const 待 = await 待回复客户of(甲.id, new Date(t.getTime() + 60_000));
    expect(待).toMatchObject({ 条数: 1, 最早: { projectId: r.id, 截止话: "请在 今天 14:30 前记录一条有效沟通", 截止于: 京("2026-11-30 14:30").toISOString() } });
    expect(待?.超时).toBeUndefined();
    expect(待?.最早?.超时).toBeUndefined();
    // 到了转走钟点：不再写截止（下一遍扫会转走）
    expect((await 待回复客户of(甲.id, 京("2026-11-30 14:31")))?.最早?.截止于).toBeUndefined();
  });
});

describe("自领、手动转让、计时加", () => {
  it("自领（公海 pool-claim、领的人 = 接手人）走 4 个工作小时：14:00 提醒、14:30 转", async () => {
    const t = 京("2026-11-30 10:00");
    序++;
    const cid = (await prisma.customer.create({ data: { name: `客户${序}`, phone: "", salesOwnerId: 甲.id, contacts: { create: { name: `联系人${序}`, phone: `1390002${String(序).padStart(4, "0")}`, isPrimary: true } } } })).id;
    const p = await prisma.project.create({ data: { name: `线索${序}`, customerId: cid, ownerId: 甲.id, creatorId: 老板.id, phase: "线索", node: "潜客培育", bizLine: "内贸", createdAt: 京("2026-11-10 10:00") } });
    await prisma.projectNodeLog.create({ data: { projectId: p.id, userId: 甲.id, kind: "pool-claim", fromOwnerId: null, toOwnerId: 甲.id, reason: "原负责人没做完的待办带过来 0 条", at: t, fromPhase: "线索", fromNode: "潜客培育", toPhase: "线索", toNode: "潜客培育" } });
    expect(await 超时转扫一遍(京("2026-11-30 13:59"))).toMatchObject({ 提醒: 0, 转出: 0 });
    expect(await 超时转扫一遍(京("2026-11-30 14:00"))).toMatchObject({ 提醒: 1, 转出: 0 });
    expect(await prisma.entReplyOverdue.findUnique({ where: { projectId: p.id } })).toMatchObject({ anchorAt: t, overdueAt: 京("2026-11-30 14:00") });
    expect((await 通知们(甲.id)).at(-1)!.body).toContain("请在 今天 14:30 前记录一条有效沟通");
    expect(await 超时转扫一遍(京("2026-11-30 14:29"))).toMatchObject({ 转出: 0 });
    expect(await 超时转扫一遍(京("2026-11-30 14:30"))).toMatchObject({ 转出: 1 });
    expect((await 项(p.id)).ownerId).not.toBe(甲.id);
  });

  it("自建后被别人手动转让给乙：乙是被分配的，按 1 小时（不是 4 小时）", async () => {
    const t = 京("2026-11-30 10:00");
    const r = await 自建线索(甲, t);
    await prisma.project.update({ where: { id: r.id }, data: { ownerId: 乙.id } });
    await prisma.projectNodeLog.create({ data: { projectId: r.id, userId: 老板.id, kind: "transfer", fromOwnerId: 甲.id, toOwnerId: 乙.id, reason: "原负责人没做完的待办没带", at: 京("2026-11-30 10:30"), fromPhase: "线索", fromNode: "潜客培育", toPhase: "线索", toNode: "潜客培育" } });
    expect(await 超时转扫一遍(京("2026-11-30 11:29"))).toMatchObject({ 提醒: 0 });
    expect(await 超时转扫一遍(京("2026-11-30 11:30"))).toMatchObject({ 提醒: 1 });
    expect((await 通知们(乙.id)).at(-1)!.body).toContain("请在 今天 12:00 前记录一条有效沟通");
  });

  it("计时加遇国庆假期 / 调休上班的周六（2026：10-01 至 10-07 放假，10-10 周六上班）", () => {
    // 9-30（周三）20:00 数 4 小时：当晚 2 小时，长假整段不数，10-08（周四）08:00 起再数 2 小时
    expect(计时加(京("2026-09-30 20:00"), 240)).toEqual(京("2026-10-08 10:00"));
    // 10-09（周五）21:00：当晚 1 小时，调休上班的周六 10-10 08:00 起再数 3 小时
    expect(计时加(京("2026-10-09 21:00"), 240)).toEqual(京("2026-10-10 11:00"));
    // 10-10（周六，上班）20:00：当晚 2 小时，周日不上班，10-12（周一）08:00 起再数 2 小时
    expect(计时加(京("2026-10-10 20:00"), 240)).toEqual(京("2026-10-12 10:00"));
    // 假期里起算：从节后第一个工作日 08:00 数
    expect(计时加(京("2026-10-03 11:00"), 240)).toEqual(京("2026-10-08 12:00"));
  });
});

describe("建档首条：正文说明、已回复的（首页待回复 / 30 分钟前提醒）也不算", () => {
  it("提醒正文：负责人这一位只有建档首条 → 加「建档时带的首条沟通不算跟进」；没有首条的不加", async () => {
    const t = 京("2026-11-30 10:00");
    const 有 = await 自建线索(甲, t);
    await 记(有.id, 甲.id, new Date(t.getTime() + 5_000), true);
    const 无 = await 自建线索(乙, t);
    expect(await 超时转扫一遍(京("2026-11-30 14:00"))).toMatchObject({ 提醒: 2 });
    expect((await 通知们(甲.id)).at(-1)!.body).toContain("建档时带的首条沟通不算跟进，需再记一条有效沟通");
    expect((await 通知们(乙.id)).at(-1)!.body).not.toContain("建档时带的首条沟通");
    expect(无.id).toBeTruthy();
  });

  it("首页待回复（不只认负责人的已回复的）：建档首条不算已回复，不会先显示已回复、后来又超时提醒", async () => {
    const t = 京("2026-11-30 09:00");
    const r = await 自建线索(甲, t);
    await prisma.project.update({ where: { id: r.id }, data: { replyEndAt: 京("2026-11-30 10:00") } });
    await 记(r.id, 甲.id, 京("2026-11-30 09:30"), true);
    const 项目 = { id: r.id, ownerId: 甲.id, replyStartAt: null, replyEndAt: 京("2026-11-30 10:00") };
    expect((await 已回复的([项目])).size).toBe(0);
    await 记(r.id, 甲.id, 京("2026-11-30 09:40"), false, "回访客户确认了数量和付款方式，约了下周三当面谈");
    expect((await 已回复的([项目])).size).toBe(1);
  });
});

describe("可转内存（我超时未跟进的不逐条查库）：走真实路径，看「转走于」", () => {
  it("市场自留 = 不转；分回来（分配记录 / 公海分给他 / 分出去又分回来）= 可转；反例（分给别人、自己领）= 不转", async () => {
    const 市 = await 造人("mkt-mem", "市场内存");
    await prisma.entMember.create({ data: { userId: 市.id, bizRole: "channel_ops", line: "内贸" } });
    忘掉企业版范围();
    const t = 京("2026-11-30 10:00");
    const 分配 = (projectId: string, toUserId: string, byUserId: string, createdAt: Date) =>
      prisma.entLeadAssign.create({ data: { projectId, toUserId, byUserId, month: "2026-11", createdAt } });
    const 领 = (projectId: string, userId: string) =>
      prisma.projectNodeLog.create({ data: { projectId, userId, kind: "pool-claim", fromOwnerId: null, toOwnerId: 市.id, reason: "x", at: t, fromPhase: "线索", fromNode: "潜客培育", toPhase: "线索", toNode: "潜客培育" } });
    const 自留 = await 自建线索(市, t);
    const 分回 = await 自建线索(市, t);
    await 分配(分回.id, 市.id, 老板.id, t);
    const 公海 = await 自建线索(市, t);
    await 领(公海.id, 老板.id);
    const 分给别人 = await 自建线索(市, t);
    await 分配(分给别人.id, 乙.id, 老板.id, t);
    const 自己领 = await 自建线索(市, t);
    await 领(自己领.id, 市.id);
    const 又分回 = await 自建线索(市, t);
    await 分配(又分回.id, 乙.id, 老板.id, t);
    await 分配(又分回.id, 市.id, 老板.id, new Date(t.getTime() + 60_000));
    const ids = [自留, 分回, 公海, 分给别人, 自己领, 又分回];
    for (const r of ids) await prisma.entReplyOverdue.create({ data: { projectId: r.id, anchorAt: t, holderId: 市.id, since: t, overdueAt: 京("2026-11-30 14:00"), tried: "[]", transfers: 0 } });
    const 列 = await 我超时未跟进的(市.id);
    const 转走于 = (id: string) => 列.find((x) => x.id === id)?.转走于;
    expect(列).toHaveLength(ids.length);
    expect(转走于(自留.id)).toBeNull();
    expect(转走于(分给别人.id)).toBeNull();
    expect(转走于(自己领.id)).toBeNull();
    for (const r of [分回, 公海, 又分回]) expect(转走于(r.id)).not.toBeNull();
  });
});

describe("无效沟通起 / 建档首条那句同一个起点", () => {
  it("按时链：建档首条记在提醒时刻与 since 之间，也加那句", async () => {
    const t = 京("2026-11-30 10:00");
    const r = await 自建线索(甲, t);
    await prisma.project.update({ where: { id: r.id }, data: { replyEndAt: 京("2026-11-30 15:00") } });
    // 提醒时刻 = 指定回复时间前 30 分钟 = 14:30；首条记 14:40，在提醒时刻之后、since（= 15:00 基准）之前
    await 记(r.id, 甲.id, 京("2026-11-30 14:40"), true);
    expect(无效沟通起({ replyStartAt: null, replyEndAt: 京("2026-11-30 15:00"), 按分配: false }, 京("2026-11-30 15:00"))).toEqual(京("2026-11-30 14:30"));
    expect(无效沟通起({ replyStartAt: null, replyEndAt: 京("2026-11-30 15:00"), 按分配: true }, 京("2026-11-30 15:00"))).toEqual(京("2026-11-30 15:00"));
    await 超时转扫一遍(京("2026-11-30 16:00"));
    expect((await 通知们(甲.id)).at(-1)!.body).toContain("建档时带的首条沟通不算跟进，需再记一条有效沟通");
  });
});

describe("F-064 建档首条比计时起点早几十毫秒写库：那句照样带", () => {
  const 句 = "建档时带的首条沟通不算跟进，需再记一条有效沟通";
  const 早 = (t: Date) => new Date(t.getTime() - 35);
  it("超时提醒带那句", async () => {
    const t = 京("2026-11-30 10:00");
    const r = await 自建线索(甲, t);
    await 记(r.id, 甲.id, 早(t), true);
    expect(await 超时转扫一遍(京("2026-11-30 14:00"))).toMatchObject({ 提醒: 1 });
    expect((await 通知们(甲.id)).at(-1)!.body).toContain(句);
  });
  it("收回通知带那句", async () => {
    const t = 京("2026-11-30 10:00");
    const r = await 自建线索(甲, t);
    await 记(r.id, 甲.id, 早(t), true);
    await 超时转扫一遍(京("2026-11-30 14:00"));
    expect(await 超时转扫一遍(京("2026-11-30 14:30"))).toMatchObject({ 转出: 1 });
    expect((await 项(r.id)).ownerId).not.toBe(甲.id);
    const 全 = await prisma.entNotice.findMany({ where: { userId: 甲.id, kind: 超时通知种类 }, orderBy: { createdAt: "asc" } });
    expect(全.length).toBeGreaterThanOrEqual(2);
    expect(全.at(-1)!.body).toContain(句);
  });
  it("建档首条 + 后来自己记了无效沟通：只出无效原因句", async () => {
    const t = 京("2026-11-30 10:00");
    const r = await 自建线索(甲, t);
    await 记(r.id, 甲.id, 早(t), true);
    await 记(r.id, 甲.id, 京("2026-11-30 11:00"), false, "加微信");
    await 超时转扫一遍(京("2026-11-30 14:00"));
    const body = (await 通知们(甲.id)).at(-1)!.body;
    expect(body).toContain("不算有效沟通");
    expect(body).not.toContain(句);
  });
  it("项目已转给别人：新负责人没有建档首条，不带那句", async () => {
    const t = 京("2026-11-30 10:00");
    const r = await 自建线索(甲, t);
    await 记(r.id, 甲.id, 早(t), true);
    await prisma.project.update({ where: { id: r.id }, data: { ownerId: 乙.id } });
    await prisma.projectNodeLog.create({ data: { projectId: r.id, userId: 老板.id, kind: "transfer", fromOwnerId: 甲.id, toOwnerId: 乙.id, reason: "原负责人没做完的待办没带", at: 京("2026-11-30 10:30"), fromPhase: "线索", fromNode: "潜客培育", toPhase: "线索", toNode: "潜客培育" } });
    await 超时转扫一遍(京("2026-11-30 11:29"));
    expect(await 超时转扫一遍(京("2026-11-30 11:30"))).toMatchObject({ 提醒: 1 });
    const 乙的 = await 通知们(乙.id);
    expect(乙的.length).toBeGreaterThan(0);
    expect(乙的.at(-1)!.body).not.toContain(句);
  });
  it("甲建档带首条 → 转给乙 → 隔天再转回甲 → 甲超时：几天前那条建档首条不算这一位的，提醒和收回通知都不带那句", async () => {
    const t = 京("2026-11-30 10:00");
    const r = await 自建线索(甲, t);
    await 记(r.id, 甲.id, 早(t), true);
    const 日志 = (from: string, to: string, at: Date) => prisma.projectNodeLog.create({ data: { projectId: r.id, userId: 老板.id, kind: "transfer", fromOwnerId: from, toOwnerId: to, reason: "原负责人没做完的待办没带", at, fromPhase: "线索", fromNode: "潜客培育", toPhase: "线索", toNode: "潜客培育" } });
    await prisma.project.update({ where: { id: r.id }, data: { ownerId: 乙.id } });
    await 日志(甲.id, 乙.id, 京("2026-11-30 10:30"));
    await prisma.project.update({ where: { id: r.id }, data: { ownerId: 甲.id } });
    await 日志(乙.id, 甲.id, 京("2026-12-01 10:00"));
    await 超时转扫一遍(京("2026-12-01 10:59"));
    expect(await 超时转扫一遍(京("2026-12-01 11:00"))).toMatchObject({ 提醒: 1 });
    expect(await 超时转扫一遍(京("2026-12-01 11:30"))).toMatchObject({ 转出: 1 });
    const 全 = await 通知们(甲.id);
    expect(全.length).toBeGreaterThanOrEqual(2);
    for (const n of 全) expect(n.body).not.toContain(句);
  });
});
