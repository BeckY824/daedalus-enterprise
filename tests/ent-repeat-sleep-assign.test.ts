/**
 * E-706 重复咨询遇沉睡客户自动分配（第 1 阶段，lib/enterprise/repeat-sleep.ts，入口 = 同号再次录入）。
 * 默认口径（12-02）：现算三态状态不是活跃 = 已触发；换最近的线索阶段项目；复用超时转出的写法换人 + 客户随线索；
 * 挑不到人退回并到现负责人 + 通知销售管理和系统管理员；录入人是负责人不触发；开关默认关、关着与原来一致。
 */
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (f: unknown) => f }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});
/** 并发后半段测试用：不为空时 重复咨询遇沉睡自动分配 先跑它（模拟「判完之后别人先把项目换了人」），回它给的结果；平时原样透传 */
const 拦 = vi.hoisted(() => ({ 钩: null as null | (() => Promise<unknown>) }));
vi.mock("@/lib/enterprise/repeat-sleep", async (原) => {
  const m = await 原<typeof import("@/lib/enterprise/repeat-sleep")>();
  return { ...m, 重复咨询遇沉睡自动分配: async (...a: Parameters<typeof m.重复咨询遇沉睡自动分配>) => (拦.钩 ? ((await 拦.钩()) as Awaited<ReturnType<typeof m.重复咨询遇沉睡自动分配>>) : m.重复咨询遇沉睡自动分配(...a)) };
});
const mocks = vi.hoisted(() => ({ user: null as null | { id: string; name: string; role: string; email: string } }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, currentUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));

import { resetDb } from "./reset";
import { 看全部 } from "@/lib/team-scope";
import { prisma } from "@/lib/prisma";
import { invalidateSettingsCache, setSetting, getSetting } from "@/lib/settings";
import { 冷却设置键 } from "@/lib/enterprise/return-cooldown";
import { 规则 } from "@/lib/enterprise/rules";
import { 忘掉企业版范围, 以谁的身份 } from "@/lib/enterprise/visibility";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 验号码 } from "@/lib/enterprise/contact-format";
import { 默认组织规则, 默认三态规则 } from "@/lib/project/org-rules";
import { 加天 } from "@/lib/enterprise/tri-state";
import { beijingDay } from "@/lib/business-clock";
import { 同号再次录入, 同号节点 } from "@/lib/enterprise/same-number-collab";
import { 重复咨询沉睡开关key } from "@/lib/enterprise/repeat-sleep-switch";
import { 重复咨询沉睡口径, 重复咨询换人排除录入人, 挑要换的项目, 是已触发, 录入人不触发, 首次沉睡已触发 } from "@/lib/enterprise/repeat-sleep";
import { 出口C建线索, 出口C框数据 } from "@/app/(app)/customers/repeat-inquiry-actions";
import { 出口C沉睡预告话 } from "@/lib/enterprise/repeat-inquiry";
import { 设重复咨询沉睡自动分配 } from "@/app/(app)/leads/assign-actions";
import { 重复咨询转出 } from "@/app/(app)/leads/assign-actions";
import { 重复咨询转令牌 } from "@/lib/enterprise/scheduled-assign-token";
import { 三态夜扫 } from "@/lib/enterprise/tri-state-db";
import { 系统 } from "@/lib/project/timeout";
import { 换负责人怎么来的 } from "@/lib/owner-log";
import { 换人方式 } from "@/lib/enterprise/tri-state-transfer";
import { 继续持有 } from "@/lib/enterprise/tri-state-hold";
import { 分配基准, 算起算 } from "@/lib/enterprise/reply-overdue";

const 号码 = "13800138000";
const 好号 = () => {
  const r = 验号码("手机号", 号码);
  if (!r.ok) throw new Error("号码样例没过格式");
  return r;
};
const 今天 = beijingDay(new Date());
const 前 = (n: number) => 加天(今天, -n);
const 那天 = (n: number) => new Date(`${前(n)}T00:00:00+08:00`);
/** 开三态；起算日在几天前（今天 = 第 n 天：默认 90 天沉睡） */
const 开三态 = (起算前: number) => setSetting("orgRules", { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: 前(起算前) }, 三态: { ...默认三态规则, 开: true } });

type 人 = { id: string; name: string; email: string; role: string };
async function 造人(id: string, name: string, bizRole: string, line: string | null = "内贸"): Promise<人> {
  const u = await prisma.user.create({ data: { id, email: `${id}@x.test`, name, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(line ? { line } : {}) } });
  return { id: u.id, name: u.name, email: u.email, role: "SALES" };
}

/** 一位客户（400 天前建）+ 一条线索项目，都在 负责人 名下；候选两位销售、一位市场（录入人）、一位销售管理、一位总管理 */
async function 现场(opt: { 项目阶段?: string; 另有项目?: boolean } = {}) {
  const 负责人 = await 造人("owner1", "小甲", "sales");
  const 候选 = await 造人("cand1", "小乙", "sales");
  const 市场 = await 造人("mkt1", "小丙", "channel_ops", null);
  const 销管 = await 造人("smgr1", "小戊", "sales_mgr");
  const 总管 = await 造人("dir1", "小己", "director", null);
  const 渠道 = await prisma.channel.create({ data: { name: "展会", channelOwnerId: 市场.id } });
  const 客户 = await prisma.customer.create({ data: { name: "编的客户甲", phone: "", salesOwnerId: 负责人.id, channelId: 渠道.id, createdAt: 那天(400), contacts: { create: { name: "", phone: 号码, isPrimary: true, createdAt: 那天(400) } } } });
  const 项目 = await prisma.project.create({
    data: { name: "编的项目甲", customerId: 客户.id, ownerId: 负责人.id, creatorId: 负责人.id, channelId: 渠道.id, phase: opt.项目阶段 ?? "线索", node: "潜客培育", bizLine: "内贸", createdAt: 那天(400), updatedAt: 那天(400) },
  });
  if (opt.另有项目) {
    await prisma.project.create({ data: { name: "编的项目乙", customerId: 客户.id, ownerId: 负责人.id, creatorId: 负责人.id, channelId: 渠道.id, phase: "线索", node: "潜客培育", bizLine: "内贸", createdAt: 那天(401), updatedAt: 那天(401) } });
  }
  return { 负责人, 候选, 市场, 销管, 总管, 渠道, 客户, 项目 };
}

const 录 = async (我: 人, 内容 = "客户又来问了价格和交期") => {
  忘掉企业版范围();
  const r = await 以谁的身份(我.id, () => 同号再次录入(我, 好号(), { 入口: "新建线索", 内容 }));
  忘掉企业版范围();
  await 等通知推完();
  return r;
};
const 项目of = (id: string) => prisma.project.findUniqueOrThrow({ where: { id } });
const 客户of = (id: string) => prisma.customer.findUniqueOrThrow({ where: { id } });
const 通知们 = (userId: string) => prisma.entNotice.findMany({ where: { userId } });
const 开开关 = async () => {
  await setSetting(重复咨询沉睡开关key, true);
  invalidateSettingsCache();
};
/** 三态开着、起算日 95 天前 → 客户现在沉睡（90 天沉睡）；25 天前 → 活跃 */
const 沉睡着 = async () => { await 开三态(95); invalidateSettingsCache(); };
const 活跃着 = async () => { await 开三态(25); invalidateSettingsCache(); };

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  await setSetting("enterprise.repeat_inquiry.entry_v1", false); // 这个文件测旧「同号再次录入 + 组员邀请」路径；v1 入口见 ent-repeat-inquiry-v1-entry.test.ts
  invalidateSettingsCache();
  忘掉企业版范围();
  await setSetting("business", { projectMode: true } as never);
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(规则.线索分配.key, true);
  mocks.user = null;
});
afterEach(() => { 拦.钩 = null; vi.unstubAllEnvs(); 忘掉企业版范围(); invalidateSettingsCache(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("口径函数", () => {
  it("已触发 = 沉睡 / 待回收 / 该进公海；活跃、没计时不算", () => {
    expect(重复咨询沉睡口径.已触发状态).toEqual(["沉睡", "待回收", "该进公海"]);
    for (const s of ["沉睡", "待回收", "该进公海"]) expect(是已触发(s)).toBe(true);
    for (const s of ["活跃", "", null, undefined]) expect(是已触发(s)).toBe(false);
  });
  it("录入人是项目负责人 / 客户负责人不触发", () => {
    expect(录入人不触发("a", "a", "b")).toBe(true);
    expect(录入人不触发("b", "a", "b")).toBe(true);
    expect(录入人不触发("c", "a", "b")).toBe(false);
  });
  it("首次沉睡已触发：现算三态；三态没开 = 未触发；沉睡 = 触发；活跃 = 未触发", async () => {
    const x = await 现场();
    expect(await 首次沉睡已触发(x.客户.id)).toBe(false); // 三态没开
    await 活跃着();
    expect(await 首次沉睡已触发(x.客户.id)).toBe(false);
    await 沉睡着();
    expect(await 首次沉睡已触发(x.客户.id)).toBe(true);
  });
});

describe("开关", () => {
  it("默认关；只有系统管理员能拨，拨了写操作日志", async () => {
    const x = await 现场();
    expect(await getSetting<boolean>(重复咨询沉睡开关key)).toBeNull();
    mocks.user = x.市场;
    expect(await 设重复咨询沉睡自动分配(true)).toMatchObject({ ok: false });
    mocks.user = x.负责人;
    expect(await 设重复咨询沉睡自动分配(true)).toMatchObject({ ok: false });
    mocks.user = x.总管;
    expect(await 设重复咨询沉睡自动分配(true)).toEqual({ ok: true });
    invalidateSettingsCache();
    expect(await getSetting<boolean>(重复咨询沉睡开关key)).toBe(true);
    expect(await prisma.auditLog.count({ where: { entityId: 重复咨询沉睡开关key, summary: { startsWith: "打开" } } })).toBe(1);
    expect(await 设重复咨询沉睡自动分配(false)).toEqual({ ok: true });
    expect(await prisma.auditLog.count({ where: { entityId: 重复咨询沉睡开关key, summary: { startsWith: "关掉" } } })).toBe(1);
  });
  it("重复咨询转出不带令牌谁调都回不对外", async () => {
    const x = await 现场();
    expect(await 重复咨询转出(Symbol("x"), { id: 系统.id, name: 系统.name, email: "", role: "ADMIN", title: "" }, x.项目.id, x.负责人.id, "x")).toMatchObject({ ok: false, error: expect.stringContaining("不对外") });
  });
});

describe("同号再次录入撞到客户", () => {
  it("开关关着 + 客户沉睡：照旧并到现负责人，什么都没换", async () => {
    const x = await 现场();
    await 沉睡着();
    const r = await 录(x.市场);
    expect(r.走 && r.自动分配).toBeUndefined();
    expect((await 项目of(x.项目.id)).ownerId).toBe(x.负责人.id);
    expect((await 客户of(x.客户.id)).salesOwnerId).toBe(x.负责人.id);
    expect(await prisma.entLeadAssign.count()).toBe(0);
    expect((await 通知们(x.负责人.id)).filter((n) => n.kind === "撞号")).toHaveLength(1);
  });

  it("活跃：开关开着也照旧并入", async () => {
    const x = await 现场();
    await 开开关();
    await 活跃着();
    const r = await 录(x.市场);
    expect(r.走 && r.自动分配).toBeUndefined();
    expect((await 项目of(x.项目.id)).ownerId).toBe(x.负责人.id);
    expect(await prisma.entLeadAssign.count()).toBe(0);
  });

  it("沉睡：换负责人 + 留痕 + 通知 + 客户一起换 + 留痕写在换人后的项目上 + 不拨钟 + 名额照算", async () => {
    const x = await 现场();
    await 开开关();
    await 沉睡着();
    const r = await 录(x.市场);
    expect(r.走).toBe(true);
    if (!r.走) return;
    expect(r.自动分配).toEqual({ 原: "小甲", 新: "小乙" });
    expect(r.反馈).toContain("沉睡待定");
    expect(r.反馈).toContain("小乙");
    expect(r.负责人名).toBe("小乙");
    // 项目和客户都换给候选
    expect((await 项目of(x.项目.id)).ownerId).toBe(x.候选.id);
    expect((await 客户of(x.客户.id)).salesOwnerId).toBe(x.候选.id);
    // 分项目给全套留痕：转让痕（系统操作、带理由）、分配记录（计数）
    const 痕 = await prisma.projectNodeLog.findFirstOrThrow({ where: { projectId: x.项目.id, kind: "transfer" } });
    expect(痕).toMatchObject({ userId: 系统.id, fromOwnerId: x.负责人.id, toOwnerId: x.候选.id });
    expect(痕.reason).toContain(重复咨询沉睡口径.理由);
    expect(痕.reason).toContain("分配方式：自动分配");
    expect(痕.reason).not.toContain("超时未跟进自动转");
    const 分配 = await prisma.entLeadAssign.findFirstOrThrow({ where: { projectId: x.项目.id } });
    expect(分配).toMatchObject({ toUserId: x.候选.id, fromUserId: x.负责人.id, byUserId: 系统.id, counted: true });
    // 录入内容仍是系统留痕，写在换人后的项目上；不算有效沟通
    const f = await prisma.followUp.findFirstOrThrow({ where: { customerId: x.客户.id } });
    expect(f.title.startsWith("同号再次录入")).toBe(true);
    expect(f.content).toContain("客户又来问了价格和交期");
    expect(await prisma.followUpProject.findFirst({ where: { followUpId: f.id } })).toMatchObject({ projectId: x.项目.id, node: 同号节点 });
    expect(await prisma.entFollowUpFirstValid.count({ where: { followUpId: f.id } })).toBe(0);
    // 录入人（市场）仍收到组员邀请
    expect(await prisma.projectMember.findUnique({ where: { projectId_userId: { projectId: x.项目.id, userId: x.市场.id } } })).toMatchObject({ inviteStatus: "INVITED" });
    // 通知：新负责人（分配通知）、原负责人（写明原因）
    const 新收 = await 通知们(x.候选.id);
    expect(新收.some((n) => n.kind === "自动分配")).toBe(true);
    const 原收 = (await 通知们(x.负责人.id)).filter((n) => n.kind === "撞号");
    expect(原收).toHaveLength(1);
    expect(原收[0].title).toContain("客户已进入沉睡待定，重复咨询按规则自动分给 小乙");
    // 操作日志
    expect(await prisma.auditLog.count({ where: { summary: { contains: 重复咨询沉睡口径.理由 } } })).toBe(1);
    // A 口径：客户跟着走，三态钟归零：客户回正常跟进、客户最近跟进没动
    expect(await 首次沉睡已触发(x.客户.id)).toBe(false);
    expect((await 客户of(x.客户.id)).lastFollowAt).toBeNull();
  });

  it("待回收也算触发（起算 130 天前）", async () => {
    const x = await 现场();
    await 开开关();
    await 开三态(130);
    invalidateSettingsCache();
    expect(await 首次沉睡已触发(x.客户.id)).toBe(true);
    const r = await 录(x.市场);
    expect(r.走 && r.自动分配).toEqual({ 原: "小甲", 新: "小乙" });
    expect((await 项目of(x.项目.id)).ownerId).toBe(x.候选.id);
  });

  it("「我还在跟」推后回活跃：未触发，照旧并入；推后后又沉睡才再算触发", async () => {
    const x = await 现场();
    await 开开关();
    await 沉睡着();
    expect(await 首次沉睡已触发(x.客户.id)).toBe(true);
    const 推 = await 继续持有({ id: x.负责人.id, name: x.负责人.name, email: x.负责人.email, role: "SALES" } as never, x.客户.id, "我还在跟");
    expect(推.ok).toBe(true);
    expect(await 首次沉睡已触发(x.客户.id)).toBe(false);
    const r = await 录(x.市场);
    expect(r.走 && r.自动分配).toBeUndefined();
    expect((await 项目of(x.项目.id)).ownerId).toBe(x.负责人.id);
    expect(await prisma.entLeadAssign.count()).toBe(0);
    // 推后的 30 天过去、又进沉睡（现在往后 31 天）：又算触发
    expect(await 首次沉睡已触发(x.客户.id, new Date(Date.now() + 31 * 86_400_000))).toBe(true);
  });

  it("原负责人手上还有这位客户别的进行中项目：只换最近那条，客户留原负责人", async () => {
    const x = await 现场({ 另有项目: true });
    await 开开关();
    await 沉睡着();
    const r = await 录(x.市场);
    expect(r.走 && r.自动分配).toEqual({ 原: "小甲", 新: "小乙" });
    expect((await 项目of(x.项目.id)).ownerId).toBe(x.候选.id);
    expect((await 客户of(x.客户.id)).salesOwnerId).toBe(x.负责人.id);
    expect(await prisma.project.count({ where: { customerId: x.客户.id, ownerId: x.负责人.id } })).toBe(1);
  });

  it("挑不到人（候选都暂停）：退回并到现负责人，通知销售管理和系统管理员，不标待分配", async () => {
    const x = await 现场();
    await 开开关();
    await 沉睡着();
    // 候选和销售管理都不参与自动分配
    const { 自动分配不参与key } = await import("@/lib/enterprise/lead-assign");
    await setSetting(自动分配不参与key, { [x.候选.id]: "禁止", [x.销管.id]: "禁止", [x.总管.id]: "禁止" });
    invalidateSettingsCache();
    const r = await 录(x.市场);
    expect(r.走 && r.自动分配).toBeUndefined();
    expect((await 项目of(x.项目.id)).ownerId).toBe(x.负责人.id);
    expect((await 项目of(x.项目.id)).awaitAssignAt).toBeNull();
    expect(await prisma.entLeadAssign.count()).toBe(0);
    // 照旧并入：撞号通知给现负责人
    expect((await 通知们(x.负责人.id)).filter((n) => n.kind === "撞号")).toHaveLength(1);
    const 管 = (await 通知们(x.销管.id)).filter((n) => n.title.includes("挑不到人"));
    const 系 = (await 通知们(x.总管.id)).filter((n) => n.title.includes("挑不到人"));
    expect(管).toHaveLength(1);
    expect(系).toHaveLength(1);
    expect(管[0].body).not.toContain(号码);
  });

  it("录入人就是现项目负责人：不触发", async () => {
    const x = await 现场();
    await 开开关();
    await 沉睡着();
    const r = await 录(x.负责人);
    expect(r.走 && r.自动分配).toBeUndefined();
    expect((await 项目of(x.项目.id)).ownerId).toBe(x.负责人.id);
    expect(await prisma.entLeadAssign.count()).toBe(0);
  });

  it("项目不在线索阶段（商机）：退回原机制并到现负责人", async () => {
    const x = await 现场({ 项目阶段: "商机" });
    await 开开关();
    await 沉睡着();
    const r = await 录(x.市场);
    expect(r.走 && r.自动分配).toBeUndefined();
    expect((await 项目of(x.项目.id)).ownerId).toBe(x.负责人.id);
    expect(await prisma.entLeadAssign.count()).toBe(0);
  });

  it("10 分钟内同人同号再点：只换一次、不再换第二回", async () => {
    const x = await 现场();
    await 开开关();
    await 沉睡着();
    await 录(x.市场);
    const 第二 = await 录(x.市场);
    expect(第二.走 && 第二.已记过).toBe(true);
    expect(await prisma.entLeadAssign.count()).toBe(1);
    expect((await 项目of(x.项目.id)).ownerId).toBe(x.候选.id);
  });

  it("规则「线索分配」关着：没换成，照旧并到现负责人", async () => {
    const x = await 现场();
    await 开开关();
    await 沉睡着();
    await setSetting(规则.线索分配.key, false);
    invalidateSettingsCache();
    const r = await 录(x.市场);
    expect(r.走 && r.自动分配).toBeUndefined();
    expect((await 项目of(x.项目.id)).ownerId).toBe(x.负责人.id);
  });
});

/** E-706 第 2 阶段：出口 C（市场成员查号码撞上同事客户建「重复咨询」线索）遇沉睡客户 */
describe("出口 C 遇沉睡客户", () => {
  const 沟通 = { type: "PHONE", content: "老客户来电问新一期报价", occurredAt: "2026-11-20 10:00" } as const;
  const 当 = (u: 人) => { mocks.user = { ...u, role: "SALES" } as never; };
  const 交 = async (我: 人, 渠道: string) => {
    当(我);
    忘掉企业版范围();
    const r = await 出口C建线索("手机号", 号码, { ...沟通 }, { 渠道, 对接人: { 撞上的: true } });
    忘掉企业版范围();
    await 等通知推完();
    return r;
  };
  async function 出口场(opt: { 另有项目?: boolean } = {}) {
    const x = await 现场(opt);
    const 渠道2 = await prisma.channel.create({ data: { name: "小红书|笔记", channelOwnerId: x.市场.id } });
    return { ...x, 渠道2: 渠道2.id };
  }
  const 项目数 = (customerId: string) => prisma.project.count({ where: { customerId } });

  it("开关开 + 沉睡：不建线索、项目换人、沟通记到项目（系统留痕、不算有效沟通）、名额只记一次", async () => {
    const x = await 出口场();
    await 开开关();
    await 沉睡着();
    当(x.市场);
    const 框 = await 出口C框数据("手机号", 号码);
    expect(框.ok && 框.沉睡预告).toBe(出口C沉睡预告话);
    const r = await 交(x.市场, x.渠道2);
    expect(r).toMatchObject({ ok: true, 没建: true });
    expect(r.ok && r.提示).toContain("小乙");
    expect(r.ok && r.提示).toContain("没有新建线索");
    expect(await 项目数(x.客户.id)).toBe(1);
    expect(await prisma.project.count({ where: { source: "repeat-inquiry" } })).toBe(0);
    expect((await 项目of(x.项目.id)).ownerId).toBe(x.候选.id);
    expect((await 客户of(x.客户.id)).salesOwnerId).toBe(x.候选.id);
    // 沟通记到项目上，归接手人，正文留录入人（E-850 / E-853）
    const f = await prisma.followUp.findFirstOrThrow({ where: { customerId: x.客户.id } });
    expect(f).toMatchObject({ ownerId: x.候选.id });
    expect(f.content).toContain("录入人：小丙");
    expect(f.title.startsWith("同号再次录入")).toBe(true);
    expect(f.content).toContain("老客户来电问新一期报价");
    expect(await prisma.followUpProject.findFirst({ where: { followUpId: f.id } })).toMatchObject({ projectId: x.项目.id, node: 同号节点 });
    expect(await prisma.entFollowUpFirstValid.count({ where: { followUpId: f.id } })).toBe(0);
    // 名额只记一次（分项目给记的那条）
    expect(await prisma.entLeadAssign.count()).toBe(1);
    expect(await prisma.entLeadAssign.findFirstOrThrow({})).toMatchObject({ projectId: x.项目.id, toUserId: x.候选.id, counted: true });
    // 没有待补建记录
    expect(await prisma.auditLog.count({ where: { action: "unbuilt_failed" } })).toBe(0);
    // 新负责人收到分配通知；不拨三态钟
    expect((await 通知们(x.候选.id)).some((n) => n.kind === "自动分配")).toBe(true);
    expect(await 首次沉睡已触发(x.客户.id)).toBe(false);
    // 10 分钟内同人再交：认前一次，不落到新建线索、不再换
    const 再 = await 交(x.市场, x.渠道2);
    expect(再).toMatchObject({ ok: true, 没建: true });
    expect(await 项目数(x.客户.id)).toBe(1);
    expect(await prisma.entLeadAssign.count()).toBe(1);
    expect(await prisma.followUp.count({ where: { customerId: x.客户.id } })).toBe(1);
  });

  it("沉睡、旧开关关着：出口 C 照样预告、收回重分，不新建线索（E-850 / E-853）", async () => {
    const x = await 出口场();
    await 沉睡着();
    当(x.市场);
    const 框 = await 出口C框数据("手机号", 号码);
    expect(框.ok && 框.沉睡预告).toBe(出口C沉睡预告话);
    const r = await 交(x.市场, x.渠道2);
    expect(r).toMatchObject({ ok: true, 没建: true });
    expect(await 项目数(x.客户.id)).toBe(1);
    expect((await 项目of(x.项目.id)).ownerId).toBe(x.候选.id);
    expect((await 客户of(x.客户.id)).salesOwnerId).toBe(x.候选.id);
  });

  it("开关开着但客户活跃（未触发）：原出口 C 流程，无预告", async () => {
    const x = await 出口场();
    await 开开关();
    await 活跃着();
    当(x.市场);
    const 框 = await 出口C框数据("手机号", 号码);
    expect(框.ok && 框.沉睡预告).toBeUndefined();
    const r = await 交(x.市场, x.渠道2);
    expect(r).toMatchObject({ ok: true, 负责人: "小甲" });
    expect(await 项目数(x.客户.id)).toBe(2);
    expect(await prisma.project.count({ where: { source: "repeat-inquiry", ownerId: x.负责人.id } })).toBe(1);
    expect((await 项目of(x.项目.id)).ownerId).toBe(x.负责人.id);
  });

  it("挑不到人：留在公海等分配、不新建线索，通知原负责人和录入人（E-850 / E-853）", async () => {
    const x = await 出口场();
    await 开开关();
    await 沉睡着();
    const { 自动分配不参与key } = await import("@/lib/enterprise/lead-assign");
    await setSetting(自动分配不参与key, { [x.候选.id]: "禁止", [x.销管.id]: "禁止", [x.总管.id]: "禁止" });
    invalidateSettingsCache();
    const r = await 交(x.市场, x.渠道2);
    expect(r).toMatchObject({ ok: true, 没建: true });
    expect((await 项目of(x.项目.id)).ownerId).toBe("");
    expect((await 客户of(x.客户.id)).salesOwnerId).not.toBe(x.负责人.id);
    expect(await 项目数(x.客户.id)).toBe(1);
    expect(await prisma.project.count({ where: { source: "repeat-inquiry" } })).toBe(0);
    expect(await prisma.followUp.count({ where: { customerId: x.客户.id } })).toBe(1);
    for (const u of [x.负责人.id, x.市场.id]) expect((await 通知们(u)).filter((n) => n.title.includes("暂没分出去"))).toHaveLength(1);
    // 没人接就通知能分配的人：销售管理、系统管理员各一条
    for (const u of [x.销管.id, x.总管.id]) expect((await 通知们(u)).filter((n) => n.title.includes("在公海等分配"))).toHaveLength(1);
  });

  it("A 口径：客户跟着换负责人的，沉睡计时归零、回到正常跟进；之后再有人重复咨询照旧并到现负责人（不再按旧计时换）", async () => {
    const x = await 出口场();
    const 市场2 = await 造人("mkt2", "小庚", "channel_ops", null);
    await 开开关();
    await 沉睡着();
    expect(await 首次沉睡已触发(x.客户.id)).toBe(true);
    // 第一次：小甲 → 小乙，客户跟着走
    expect((await 录(x.市场)).走 && true).toBe(true);
    expect((await 项目of(x.项目.id)).ownerId).toBe(x.候选.id);
    expect((await 客户of(x.客户.id)).salesOwnerId).toBe(x.候选.id);
    expect(await prisma.entLeadAssign.count()).toBe(1);
    // 沉睡计时归零：回到正常跟进（未触发）
    expect(await 首次沉睡已触发(x.客户.id)).toBe(false);
    // 同号再次录入照旧并到现负责人（小乙），不再换
    const 二 = await 录(市场2);
    expect(二.走 && 二.自动分配).toBeUndefined();
    expect((await 项目of(x.项目.id)).ownerId).toBe(x.候选.id);
    expect(await prisma.entLeadAssign.count()).toBe(1);
  });

  it("A 口径：换人后客户回正常跟进，出口 C 框无预告、也不当已触发（走原流程，不沿用旧沉睡计时）", async () => {
    const x = await 出口场();
    const 市场2 = await 造人("mkt2", "小庚", "channel_ops", null);
    await 开开关();
    await 沉睡着();
    await 录(x.市场);
    expect((await 项目of(x.项目.id)).ownerId).toBe(x.候选.id);
    expect(await 首次沉睡已触发(x.客户.id)).toBe(false);
    当(市场2);
    const 框 = await 出口C框数据("手机号", 号码);
    expect(框.ok && 框.沉睡预告).toBeUndefined();
    const c = await 交(市场2, x.渠道2);
    expect(c.ok && (c as { 没建?: boolean }).没建).toBeFalsy();
    expect((await 项目of(x.项目.id)).ownerId).toBe(x.候选.id);
    expect(await prisma.entLeadAssign.count({ where: { projectId: x.项目.id } })).toBe(1);
    // 挑不到人那一支保持现状（原流程新建 + 通知）：已在「挑不到人」用例覆盖
  });

  it("换人分支带市场同事填的渠道和新对接人：联系人建到客户下、渠道进留痕和撞号台账", async () => {
    const x = await 出口场();
    await 开开关();
    await 沉睡着();
    当(x.市场);
    忘掉企业版范围();
    const r = await 出口C建线索("手机号", 号码, { ...沟通 }, { 渠道: x.渠道2, 对接人: { 名字: "编的新人", 职务: "采购" } });
    忘掉企业版范围();
    await 等通知推完();
    expect(r).toMatchObject({ ok: true, 没建: true });
    expect((await 项目of(x.项目.id)).ownerId).toBe(x.候选.id);
    expect(await prisma.contact.findFirst({ where: { customerId: x.客户.id, name: "编的新人" } })).toMatchObject({ position: "采购", isPrimary: false, createdById: x.市场.id });
    expect(await prisma.contactCustomer.count({ where: { customerId: x.客户.id, contact: { name: "编的新人" } } })).toBe(1);
    const f = await prisma.followUp.findFirstOrThrow({ where: { customerId: x.客户.id } });
    expect(f.content).toContain("渠道：小红书|笔记");
    expect(f.content).toContain("联系人：编的新人（采购）");
    const 撞 = await prisma.entDupeHit.findMany({ where: { userId: x.市场.id } });
    expect(撞.some((h) => h.result.includes("小红书|笔记"))).toBe(true);
  });

  it("换人分支：渠道名带手机号，写进沟通的打码（T-1258）", async () => {
    const x = await 出口场();
    const 号渠道 = await prisma.channel.create({ data: { name: "小红书|13900001234", channelOwnerId: x.市场.id } });
    await 开开关();
    await 沉睡着();
    当(x.市场);
    忘掉企业版范围();
    expect(await 出口C建线索("手机号", 号码, { ...沟通 }, { 渠道: 号渠道.id, 对接人: { 撞上的: true } })).toMatchObject({ ok: true, 没建: true });
    忘掉企业版范围();
    await 等通知推完();
    const f = await prisma.followUp.findFirstOrThrow({ where: { customerId: x.客户.id } });
    expect(f.content).toContain("渠道：小红书|139****1234");
    expect(f.content).not.toContain("13900001234");
  });

  it("换人分支缺渠道：同原流程报错、什么都不换", async () => {
    const x = await 出口场();
    await 开开关();
    await 沉睡着();
    当(x.市场);
    const r = await 出口C建线索("手机号", 号码, { ...沟通 }, { 渠道: "", 对接人: { 撞上的: true } });
    expect(r).toMatchObject({ ok: false });
    expect((await 项目of(x.项目.id)).ownerId).toBe(x.负责人.id);
  });

  it("两人同时交：只收回一次、名额只 1 条，后到的报错、不建线索", async () => {
    const x = await 出口场();
    const 市场2 = await 造人("mkt2", "小庚", "channel_ops", null);
    await 开开关();
    await 沉睡着();
    当(x.市场);
    const [a, b] = await Promise.all([
      以谁的身份(x.市场.id, () => 出口C建线索("手机号", 号码, { ...沟通 }, { 渠道: x.渠道2, 对接人: { 撞上的: true } })),
      以谁的身份(市场2.id, () => 出口C建线索("手机号", 号码, { ...沟通 }, { 渠道: x.渠道2, 对接人: { 撞上的: true } })),
    ]);
    await 等通知推完();
    const 成 = [a, b].filter((r) => r.ok);
    const 败 = [a, b].filter((r) => !r.ok);
    expect(成).toHaveLength(1);
    expect(成[0]).toMatchObject({ 没建: true });
    expect(败).toHaveLength(1);
    expect(败[0]).toMatchObject({ error: expect.any(String) });
    expect(await 项目数(x.客户.id)).toBe(1);
    expect(await prisma.project.count({ where: { source: "repeat-inquiry" } })).toBe(0);
    expect(await prisma.entLeadAssign.count({ where: { projectId: x.项目.id } })).toBe(1);
    expect((await 项目of(x.项目.id)).ownerId).toBe(x.候选.id);
    expect(await prisma.followUp.count({ where: { customerId: x.客户.id } })).toBe(1);
  });
});

describe("换人留痕", () => {
  it("客户随线索跟着走：换负责人记 repeat-sleep-assign、叫法「重复咨询遇沉睡自动分配」，不是超时转", async () => {
    const x = await 现场();
    await 开开关();
    await 沉睡着();
    await 录(x.市场);
    expect((await 客户of(x.客户.id)).salesOwnerId).toBe(x.候选.id);
    const 行 = await prisma.customerOwnerLog.findFirstOrThrow({ where: { customerId: x.客户.id }, orderBy: { at: "desc" } });
    expect(行.kind).toBe("repeat-sleep-assign");
    expect(换负责人怎么来的(行.kind)).toBe("重复咨询遇沉睡自动分配");
    expect(await prisma.customerOwnerLog.count({ where: { customerId: x.客户.id, kind: "overdue-assign" } })).toBe(0);
    // A 口径：客户跟着走，三态钟归零（不再是已触发），换人方式总归零
    expect(await 首次沉睡已触发(x.客户.id)).toBe(false);
    expect(换人方式["repeat-sleep-assign"]).toBe("重复咨询分配");
  });
});

describe("E-706 审查建议（12-03）", () => {
  it("建议 1：验证中的项目不挑；只剩验证中的 = 没有能换的项目，当没触发（框不预告，出口 C 照旧新建）", async () => {
    const x = await 现场({ 另有项目: true });
    await 开开关();
    await 沉睡着();
    const 乙 = await prisma.project.findFirstOrThrow({ where: { name: "编的项目乙" } });
    // 乙更新得更晚本该先挑它；乙在验证中 → 挑甲
    await prisma.project.update({ where: { id: 乙.id }, data: { updatedAt: new Date() } });
    await prisma.entLeadVerify.create({ data: { projectId: 乙.id, pending: "市场复核" } });
    expect((await 挑要换的项目(x.客户.id))?.id).toBe(x.项目.id);
    // 甲也在验证中：没有能换的
    await prisma.entLeadVerify.create({ data: { projectId: x.项目.id, pending: "销售终验" } });
    expect(await 挑要换的项目(x.客户.id)).toBeNull();
    mocks.user = { ...x.市场, role: "SALES" } as never;
    忘掉企业版范围();
    const 框 = await 出口C框数据("手机号", 号码);
    expect(框.ok && 框.沉睡预告).toBeUndefined();
  });

  it("建议 1：框里有沉睡预告时不再同时摆「没人接」（以实际分支为准）", async () => {
    const x = await 现场();
    await 开开关();
    await 沉睡着();
    mocks.user = { ...x.市场, role: "SALES" } as never;
    忘掉企业版范围();
    const 框 = await 出口C框数据("手机号", 号码);
    expect(框.ok && 框.沉睡预告).toBe(出口C沉睡预告话);
    expect(框.ok && 框.没人接).toBeUndefined();
  });

  it("建议 2：排除客户负责人（和项目不在同一人名下）：不会换给客户负责人", async () => {
    expect(重复咨询换人排除录入人).toBe(true);
    const x = await 现场();
    await 开开关();
    await 沉睡着();
    await prisma.customer.update({ where: { id: x.客户.id }, data: { salesOwnerId: x.候选.id } });
    const r = await 录(x.市场);
    // 候选里还有销售管理小戊：换给他，不换给客户负责人小乙（不排除时小乙排在前面）
    expect(r.走 && r.自动分配).toEqual({ 原: "小甲", 新: "小戊" });
    expect((await 项目of(x.项目.id)).ownerId).toBe(x.销管.id);
  });

  it("建议 2：排除录入人本人——录入人是销售时不分给他自己", async () => {
    const x = await 现场();
    await 开开关();
    await 沉睡着();
    const r = await 录(x.候选);
    // 不排除时录入人小乙排在前面；排除后换给销售管理小戊
    expect(r.走 && r.自动分配).toEqual({ 原: "小甲", 新: "小戊" });
    expect((await 项目of(x.项目.id)).ownerId).toBe(x.销管.id);
  });

  it("建议 3：已触发但没换成（别人刚先换了）：重读现负责人，通知和组员邀请发给现负责人", async () => {
    const x = await 现场();
    await 开开关();
    await 沉睡着();
    拦.钩 = async () => {
      // 判完之后、写之前：别人先把项目换给了小乙
      await 看全部(async () => {
        await prisma.project.update({ where: { id: x.项目.id }, data: { ownerId: x.候选.id } });
        await prisma.customer.update({ where: { id: x.客户.id }, data: { salesOwnerId: x.候选.id } });
      });
      return { 换了: false, 原因: "这条线索已被分配", 已触发: { 项目: { id: x.项目.id, name: "编的项目甲", ownerId: x.负责人.id, 负责人名: "小甲", channel: null } } };
    };
    const r = await 录(x.市场);
    expect(r.走 && r.负责人名).toBe("小乙");
    expect((await 通知们(x.候选.id)).some((n) => n.kind === "撞号")).toBe(true);
    expect((await 通知们(x.负责人.id)).some((n) => n.kind === "撞号")).toBe(false);
    expect(await prisma.projectMember.findUnique({ where: { projectId_userId: { projectId: x.项目.id, userId: x.市场.id } } })).toMatchObject({ inviteStatus: "INVITED" });
  });

  it("建议 4：10 分钟防重按记录写入时间 createdAt 算：留痕的发生时间（occurredAt）再早也认", async () => {
    const x = await 现场();
    await 开开关();
    await 沉睡着();
    const 一 = await 录(x.市场);
    expect(一.走 && 一.自动分配).toBeDefined();
    await prisma.followUp.updateMany({ where: { customerId: x.客户.id }, data: { occurredAt: new Date(Date.now() - 2 * 3_600_000) } });
    const 二 = await 录(x.市场);
    expect(二.走 && 二.已记过).toBe(true);
    expect(await prisma.followUp.count({ where: { customerId: x.客户.id } })).toBe(1);
    expect(await prisma.entLeadAssign.count()).toBe(1);
  });

  it("建议 5：被换项目上原有的超时转记录——换人后按现行为计时（断言现行为）", async () => {
    const x = await 现场();
    await 开开关();
    await 沉睡着();
    // 测的是起算基准；公海转回冷却里「超时转走也记」关掉，免得编的那条超时转让小甲冷却中被跳过（冷却自己的用例见 ent-return-cooldown*.test.ts）
    await setSetting(冷却设置键, { 超时转走也记: false });
    invalidateSettingsCache();
    // 换人之前这条项目已被超时自动转过一次（系统操作人、理由带 超时自动转），转给了小甲
    const 早 = new Date(Date.now() - 5 * 86_400_000);
    await prisma.projectNodeLog.create({ data: { projectId: x.项目.id, userId: 系统.id, kind: "transfer", toPhase: "线索", toNode: "潜客培育", reason: "超时未跟进自动转（编的）", fromOwnerId: x.候选.id, toOwnerId: x.负责人.id, at: 早 } });
    await 录(x.市场);
    expect((await 项目of(x.项目.id)).ownerId).toBe(x.候选.id);
    const 项 = await 项目of(x.项目.id);
    const 痕们 = await prisma.projectNodeLog.findMany({ where: { projectId: x.项目.id }, select: { kind: true, userId: true, reason: true, fromOwnerId: true, toOwnerId: true, at: true } });
    const 分配们 = await prisma.entLeadAssign.findMany({ where: { projectId: x.项目.id }, select: { toUserId: true, byUserId: true, createdAt: true } });
    const 新痕 = 痕们.find((l) => l.reason?.includes(重复咨询沉睡口径.理由))!;
    const 基准 = 分配基准(项, 痕们, 分配们, []);
    // 现行为：本规则的转让痕是最近一行非超时转的换人痕；算不算起算由 算起算 定，基准要么是这行的时刻、要么 null（不起超时链）。
    // 两者之外（比如落到早先那条超时转的时刻）都是错的：新负责人不能背着前一位的旧钟
    if (算起算(新痕, [])) expect(基准?.getTime()).toBe(新痕.at.getTime());
    else expect(基准).toBeNull();
    expect(基准?.getTime() ?? 新痕.at.getTime()).not.toBe(早.getTime());
  });
});

describe("E-706 第 4 单（审查必改 1 + 建议 3 条）", () => {
  const 当 = (u: 人) => { mocks.user = { ...u, role: "SALES" } as never; };
  /** 判不出线：项目没存流转线、负责人也没有所在事业部 */
  const 去掉线 = async (x: Awaited<ReturnType<typeof 现场>>) => {
    await prisma.entMember.update({ where: { userId: x.负责人.id }, data: { line: null } });
    await prisma.project.update({ where: { id: x.项目.id }, data: { flowLine: null } });
    忘掉企业版范围();
  };

  it("必改 1：判不出线（项目无 flowLine、负责人无事业部）：出口 C 沉睡照样预告、收回公海；判不出线没人可分，留公海、不新建（E-850 / E-853）", async () => {
    const x = await 现场();
    const 渠道2 = await prisma.channel.create({ data: { name: "小红书|笔记", channelOwnerId: x.市场.id } });
    await 开开关();
    await 沉睡着();
    await 去掉线(x);
    当(x.市场);
    const 框 = await 出口C框数据("手机号", 号码);
    expect(框.ok && 框.沉睡预告).toBe(出口C沉睡预告话);
    忘掉企业版范围();
    const r = await 出口C建线索("手机号", 号码, { type: "PHONE", content: "老客户来电问新一期报价", occurredAt: "2026-11-20 10:00" }, { 渠道: 渠道2.id, 对接人: { 撞上的: true } });
    忘掉企业版范围();
    await 等通知推完();
    expect(r).toMatchObject({ ok: true, 没建: true });
    expect((r as { 提示?: string }).提示).toContain("留在公海等分配");
    expect((await 项目of(x.项目.id)).ownerId).toBe("");
    expect(await prisma.entLeadAssign.count({ where: { projectId: x.项目.id } })).toBe(0);
    expect(await prisma.project.count({ where: { source: "repeat-inquiry" } })).toBe(0);
    const 原 = (await 通知们(x.负责人.id)).filter((n) => n.title.includes("暂没分出去"));
    expect(原).toHaveLength(1);
    expect(原[0].body).toContain("判不出");
    expect(原[0].body).not.toContain(号码);
    expect(原[0].body).not.toContain("留在原负责人手上");
    expect((await 通知们(x.销管.id)).filter((n) => n.title.includes("在公海等分配"))).toHaveLength(1);
  });

  it("必改 1：判不出线时同号再次录入也照旧并到现负责人（不算已触发没换）", async () => {
    const x = await 现场();
    await 开开关();
    await 沉睡着();
    await 去掉线(x);
    const r = await 录(x.市场);
    expect(r.走 && r.自动分配).toBeUndefined();
    expect((await 项目of(x.项目.id)).ownerId).toBe(x.负责人.id);
    expect(await prisma.entLeadAssign.count()).toBe(0);
  });

  it("必改 1：重复咨询转出把「判不出线」「已被分配」单独透出；别的失败不带这两个标记", async () => {
    const x = await 现场();
    await 开开关();
    await 沉睡着();
    const 系统人 = { id: 系统.id, name: 系统.name, email: "", role: "ADMIN", title: "" } as never;
    // 已被分配：界面上看到的负责人不是现负责人
    const 被 = await 看全部(() => 重复咨询转出(重复咨询转令牌, 系统人, x.项目.id, x.候选.id, "x"));
    expect(被).toMatchObject({ ok: false, 已被分配: true });
    // 判不出线
    await 去掉线(x);
    const 线 = await 看全部(() => 重复咨询转出(重复咨询转令牌, 系统人, x.项目.id, x.负责人.id, "x"));
    expect(线).toMatchObject({ ok: false, 判不出线: true });
    expect((线 as { 挑不到?: true }).挑不到).toBeUndefined();
    expect((线 as { 已被分配?: true }).已被分配).toBeUndefined();
    expect((await 项目of(x.项目.id)).ownerId).toBe(x.负责人.id);
  });

  it("建议 3：客户跟着换人后当场重算三态：钟立刻回「活跃」，不等夜扫", async () => {
    const x = await 现场();
    await 开开关();
    await 沉睡着();
    await 三态夜扫();
    expect((await prisma.entCustomerClock.findUniqueOrThrow({ where: { customerId: x.客户.id } })).state).toBe("沉睡");
    await 录(x.市场);
    expect((await 客户of(x.客户.id)).salesOwnerId).toBe(x.候选.id);
    expect((await prisma.entCustomerClock.findUniqueOrThrow({ where: { customerId: x.客户.id } })).state).toBe("活跃");
  });

  it("建议 4：客户留给原负责人（名下还有别的项目）时不设冷却：客户仍沉睡，下一次重复咨询（别的录入人）会再换（Even 定不设冷却）", async () => {
    const x = await 现场({ 另有项目: true });
    const 候选2 = await 造人("cand2", "小丁", "sales");
    const 市场2 = await 造人("mkt2", "小庚", "channel_ops", null);
    await 开开关();
    await 沉睡着();
    await 录(x.市场);
    expect((await 项目of(x.项目.id)).ownerId).toBe(x.候选.id);
    expect((await 客户of(x.客户.id)).salesOwnerId).toBe(x.负责人.id);
    expect(await 首次沉睡已触发(x.客户.id)).toBe(true);
    const r = await 录(市场2);
    // 再换给谁看本月分得最少的并列最早进池（销售管理也在池里），这里只钉：又换了、换的不是原项目负责人和客户负责人
    expect(r.走 && r.自动分配?.原).toBe("小乙");
    expect(r.走 && ["小丁", "小戊"].includes(r.自动分配?.新 ?? "")).toBe(true);
    expect([候选2.id, x.销管.id]).toContain((await 项目of(x.项目.id)).ownerId);
    expect((await 客户of(x.客户.id)).salesOwnerId).toBe(x.负责人.id);
    expect(await prisma.entLeadAssign.count()).toBe(2);
  });
});
