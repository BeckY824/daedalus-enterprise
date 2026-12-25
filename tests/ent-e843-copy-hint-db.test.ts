/**
 * 有效沟通二期（P-沟通-16）存库那一半：保存动作放行能存、回醒目原因；③ 记标记；三条无效的沟通对钟不生效（不拨钟、不重置额度），
 * 和拨钟 / 额度同一个函数（tri-state-quota.ts 无效沟通原因of）。纯判定见 ent-meaningless-p2.test.ts
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const 记 = vi.hoisted(() => ({ 开: false, 句: [] as string[], 们: new Set<{ $queryRawUnsafe: (sql: string) => Promise<unknown> }>() }));
vi.mock("@/generated/prisma", async (原) => {
  const m = await 原<typeof import("@/generated/prisma")>();
  class 记数Client extends m.PrismaClient {
    async $disconnect() {
      记.们.delete(this as never);
      return super.$disconnect();
    }
    constructor(o: ConstructorParameters<typeof m.PrismaClient>[0] = {}) {
      super({ ...o, log: [{ emit: "event", level: "query" }, ...((o?.log as never[]) ?? [])] } as never);
      (this as unknown as { $on: (e: string, f: (x: { query: string }) => void) => void }).$on("query", (e) => { if (记.开) 记.句.push(e.query); });
      // 量的时候每个客户端都要等日志齐（tests/query-log.ts 都等齐）；断开的不再算
      记.们.add(this as never);
    }
  }
  return { ...m, PrismaClient: 记数Client };
});
const mocks = vi.hoisted(() => ({ user: { id: "", name: "乙", email: "乙", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
/** 同事的客户（团队互看「加跟进」档）那条拼接 SQL 分支：单测里凑不出团队互看，开了这个开关就让 只读客户 直接说「加跟进」 */
const 互看 = vi.hoisted(() => ({ 加跟进: false }));
vi.mock("@/lib/team-scope", async (原) => {
  const m = await 原<typeof import("@/lib/team-scope")>();
  return { ...m, 只读客户: async (...a: Parameters<typeof m.只读客户>) => (互看.加跟进 ? ("加跟进" as const) : m.只读客户(...a)) };
});
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 二期起键, 首条起键, 首条状态of } from "@/lib/enterprise/tri-state-quota";
import { 记无效标记 } from "@/lib/enterprise/meaningless-dup";
import { 读沟通判定须知 } from "@/lib/enterprise/meaningless-follow";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { saveFollowUp, 读同客户上一条 } from "@/app/(app)/customers/[id]/actions";
import { 读项目客户上一条, 记项目沟通Action } from "@/app/(app)/projects/actions";
import { 忘掉企业版范围, 以谁的身份 } from "@/lib/enterprise/visibility";
import { beijingDay } from "@/lib/business-clock";
import { 市场成员key } from "@/lib/enterprise/market";
import { 清复制读法限频, 复制读法每分钟上限, 限频话 } from "@/lib/enterprise/copy-hint";
import { 读客户上一条 } from "@/app/(app)/projects/actions";

/**
 * E-843：客户页状态条要比的「同客户上一条」（读同客户上一条）和保存时服务端 记重复标记 同口径；
 * 保存后固化（EntFollowJudgeNote）说的和状态条（首条状态of 带 复制）逐字一致
 */
const 句 = "客户在忙回头联系下周再约时间";
const 没权限话 = "你没有权限给这个客户记沟通，请找负责人";
let 乙: string, 丙: string, 客户: string;
const 记一条 = (content: string) => saveFollowUp({ customerId: 客户, type: "PHONE", status: "已完成", content, occurredAt: `${beijingDay(new Date())} 00:00` });

beforeEach(async () => {
  清复制读法限频();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  乙 = (await prisma.user.create({ data: { email: "乙", name: "乙", title: "", role: "SALES", password: "x" } })).id;
  丙 = (await prisma.user.create({ data: { email: "丙", name: "丙", title: "", role: "SALES", password: "x" } })).id;
  await prisma.entMember.create({ data: { userId: 乙, bizRole: "sales", line: "内贸" } });
  await prisma.entMember.create({ data: { userId: 丙, bizRole: "sales", line: "内贸" } });
  mocks.user = { ...mocks.user, id: 乙 };
  客户 = (await prisma.customer.create({ data: { name: "客户甲", phone: "", salesOwnerId: 乙, contacts: { create: { name: "甲联系人", phone: "13800000001", isPrimary: true } } } })).id;
  // 只负责项目、看不到客户的人记沟通带项目主联系人（T-0727）
  const 主联系人 = (await prisma.contact.findFirstOrThrow({ where: { customerId: 客户 } })).id;
  await prisma.project.create({ data: { name: "项目", customerId: 客户, ownerId: 乙, creatorId: 乙, phase: "线索", node: "线索验证", contactId: 主联系人 } });
  await setSetting(规则.无意义沟通拦.key, false);
  await setSetting(二期起键, new Date(Date.now() - 3600_000).toISOString());
  invalidateSettingsCache();
});
afterEach(async () => { await 等通知推完(); vi.unstubAllEnvs(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("读同客户上一条（只回布尔，不回上一条原文）", () => {
  it("没有上一条 = 不复制；不存在的客户说不在了；内容不是字符串不给", async () => {
    expect(await 读同客户上一条(客户, 句)).toEqual({ ok: true, 复制: false });
    expect((await 读同客户上一条("不存在", 句)).ok).toBe(false);
    expect((await 读同客户上一条(客户, undefined as never)).ok).toBe(false);
  });
  it("新口径（首条已启用）：状态条的布尔 = 保存时服务端比的结论，固化说和状态条同一句；跳过任务 / 提醒、同号留痕、已删；同事也一样；接口里没有原文字段", async () => {
    await setSetting(首条起键, new Date(Date.now() - 3600_000).toISOString());
    invalidateSettingsCache();
    expect(await 记一条(句)).toMatchObject({ ok: true });
    await prisma.followUp.create({ data: { type: "TASK", title: "待办", content: "别的内容别的内容", customerId: 客户, ownerId: 乙 } });
    await prisma.followUp.create({ data: { type: "PHONE", title: "同号再次录入", content: "留痕留痕留痕留痕", customerId: 客户, ownerId: 乙 } });
    await prisma.followUp.create({ data: { type: "PHONE", title: "", content: "删掉的删掉的删掉的", customerId: 客户, ownerId: 乙, deletedAt: new Date() } });
    const r = await 读同客户上一条(客户, ` ${句} `);
    expect(r).toEqual({ ok: true, 复制: true });
    expect(Object.keys(r).sort()).toEqual(["ok", "复制"]);
    expect(JSON.stringify(r)).not.toContain("客户在忙");
    for (const 噪声 of ["别的内容别的内容", "留痕留痕留痕留痕", "删掉的删掉的删掉的", "另一句"]) expect(await 读同客户上一条(客户, 噪声)).toEqual({ ok: true, 复制: false });
    expect(await 读同客户上一条(客户, "")).toEqual({ ok: true, 复制: false });
    mocks.user = { ...mocks.user, id: 丙 };
    // 同事（销售丙）不是这位客户的负责人、没进项目组：记不了沟通，就借不到「上一条是不是这句」（和保存同一道权限）
    const 同事 = await 读同客户上一条(客户, 句);
    expect(同事).toEqual({ ok: false, error: "你没有权限给这个客户记沟通，请找负责人" });
    mocks.user = { ...mocks.user, id: 乙 };
    const 须知 = await 读沟通判定须知();
    const 预览 = 首条状态of(句, "PHONE", { 占位词: 须知.占位词, 敷衍词: 须知.敷衍词, 门槛: 须知.门槛, 重复上一条: r.ok && r.复制 });
    expect(await 记一条(句)).toMatchObject({ ok: true });
    const 新 = await prisma.followUp.findFirstOrThrow({ where: { customerId: 客户, content: 句 }, orderBy: { createdAt: "desc" } });
    const 固化 = await prisma.entFollowJudgeNote.findUniqueOrThrow({ where: { followUpId: 新.id } });
    expect(固化.ok).toBe(false);
    expect(固化.text).toBe(预览.话);
    expect(固化.text).toBe("和同客户上一条一字不差（复制），不算");
  });
  it("不同句：布尔 false，固化也是有效", async () => {
    await setSetting(首条起键, new Date(Date.now() - 3600_000).toISOString());
    invalidateSettingsCache();
    await 记一条(句);
    const 另 = "另一句客户在忙回头联系下周再约时间";
    expect(await 读同客户上一条(客户, 另)).toEqual({ ok: true, 复制: false });
    expect(await 记一条(另)).toMatchObject({ ok: true });
    const 新 = await prisma.followUp.findFirstOrThrow({ where: { customerId: 客户, content: 另 } });
    expect((await prisma.entFollowJudgeNote.findUniqueOrThrow({ where: { followUpId: 新.id } })).ok).toBe(true);
  });
  it("老口径（首条没启用）：只认自己的、24 小时内的上一条；同事写的不算", async () => {
    await 记一条(句);
    expect(await 读同客户上一条(客户, 句)).toEqual({ ok: true, 复制: true });
    // 同事写的不算：把乙那条删了，只剩丙写的 → 乙问，老口径下不是复制
    await prisma.followUp.deleteMany({ where: { customerId: 客户, ownerId: 乙 } });
    await prisma.followUp.create({ data: { type: "PHONE", title: "", content: 句, customerId: 客户, ownerId: 丙 } });
    expect(await 读同客户上一条(客户, 句)).toEqual({ ok: true, 复制: false });
  });
  it("公海未领的客户：回的也只有布尔（接口没有原文字段）；能挂上项目才放行（同保存），不能领公海的 / 没项目可挂的不放行", async () => {
    await setSetting(首条起键, new Date(Date.now() - 3600_000).toISOString());
    invalidateSettingsCache();
    await 记一条(句);
    // 客户进公海：销售丙（能领公海）且有一个自己能记的项目（项目没进公海）→ 保存放行，问到的结论确定是 {ok:true, 复制:true}，接口里只有布尔、没有原文
    await prisma.customerPool.create({ data: { customerId: 客户, userId: 乙 } });
    mocks.user = { ...mocks.user, id: 丙 };
    // 丙在这位客户下没有能记的项目：保存说「先领取」，读法不放行
    expect(await 读同客户上一条(客户, 句)).toEqual({ ok: false, error: 没权限话 });
    await prisma.project.create({ data: { name: "丙的项目", customerId: 客户, ownerId: 丙, creatorId: 丙, phase: "线索", node: "线索验证" } });
    const r = await 读同客户上一条(客户, 句);
    expect(r).toEqual({ ok: true, 复制: true });
    expect(JSON.stringify(r)).not.toContain("客户在忙");
    // 标了无效的（领不了）：能直接挂上项目的存得下，读法放行；丙再有第二个项目 = 要选项目，保存不带项目说「请选一个关联项目」、选了项目能存，读法同样放行
    await prisma.customer.update({ where: { id: 客户 }, data: { poolInvalidAt: new Date() } });
    expect(await 读同客户上一条(客户, 句)).toEqual({ ok: true, 复制: true });
    await prisma.project.create({ data: { name: "丙的项目二", customerId: 客户, ownerId: 丙, creatorId: 丙, phase: "线索", node: "线索验证" } });
    expect(await 读同客户上一条(客户, 句)).toEqual({ ok: true, 复制: true });
    expect(await 记一条(句)).toMatchObject({ ok: false, error: "这位客户有几个在推项目，请选一个关联项目" });
    // 没标无效的、只差选项目：放行（保存时先领再选）
    await prisma.customer.update({ where: { id: 客户 }, data: { poolInvalidAt: null } });
    expect(await 读同客户上一条(客户, 句)).toEqual({ ok: true, 复制: true });
    // 不能领公海的角色（渠运）：保存拦，读法不放行
    const 渠 = (await prisma.user.create({ data: { email: "渠", name: "渠", title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: 渠, bizRole: "channel_ops" } });
    mocks.user = { ...mocks.user, id: 渠 };
    expect(await 读同客户上一条(客户, 句)).toEqual({ ok: false, error: 没权限话 });
    // 对照：标了无效 + 两个项目，选了项目保存能存（和读法放行一致）
    mocks.user = { ...mocks.user, id: 丙 };
    await prisma.customer.update({ where: { id: 客户 }, data: { poolInvalidAt: new Date() } });
    const 项目一 = (await prisma.project.findFirstOrThrow({ where: { customerId: 客户, ownerId: 丙 }, orderBy: { createdAt: "asc" } })).id;
    expect(await 读同客户上一条(客户, 句)).toEqual({ ok: true, 复制: true });
    expect(await saveFollowUp({ customerId: 客户, type: "PHONE", status: "已完成", content: 句, occurredAt: `${beijingDay(new Date())} 00:00`, projectId: 项目一 })).toMatchObject({ ok: true });
  });
});

describe("读项目客户上一条（首页回收预警 / AI 项目沟通卡只有项目 id）", () => {
  it("按项目找到客户、给和 读同客户上一条 同一个布尔；项目不存在说不在了；没有原文字段", async () => {
    const 项目 = (await prisma.project.findFirstOrThrow({ where: { customerId: 客户 } })).id;
    expect(await 读项目客户上一条(项目, 句)).toEqual({ ok: true, 复制: false });
    await setSetting(首条起键, new Date(Date.now() - 3600_000).toISOString());
    invalidateSettingsCache();
    await 记一条(句);
    expect(await 读项目客户上一条(项目, 句)).toEqual(await 读同客户上一条(客户, 句));
    const r = await 读项目客户上一条(项目, 句);
    expect(r).toEqual({ ok: true, 复制: true });
    expect(Object.keys(r).sort()).toEqual(["ok", "复制"]);
    expect((await 读项目客户上一条("不存在", 句)).ok).toBe(false);
    expect((await 读项目客户上一条("", 句)).ok).toBe(false);
  });
  it("状态条（布尔 + 首条状态of）说的和保存后固化同一句", async () => {
    await setSetting(首条起键, new Date(Date.now() - 3600_000).toISOString());
    invalidateSettingsCache();
    await 记一条(句);
    const 项目 = (await prisma.project.findFirstOrThrow({ where: { customerId: 客户 } })).id;
    const r = await 读项目客户上一条(项目, 句);
    const 须知 = await 读沟通判定须知();
    expect(r).toEqual({ ok: true, 复制: true });
    const 复制 = true;
    const 预览 = 首条状态of(句, "PHONE", { 占位词: 须知.占位词, 敷衍词: 须知.敷衍词, 门槛: 须知.门槛, 重复上一条: 复制 });
    expect(await 记一条(句)).toMatchObject({ ok: true });
    const 新 = await prisma.followUp.findFirstOrThrow({ where: { customerId: 客户, content: 句 }, orderBy: { createdAt: "desc" } });
    expect((await prisma.entFollowJudgeNote.findUniqueOrThrow({ where: { followUpId: 新.id } })).text).toBe(预览.话);
  });
});

describe("读法放行的正向情形（和保存放行的一致，不误拦）", () => {
  const 开首条 = async () => { await setSetting(首条起键, new Date(Date.now() - 3600_000).toISOString()); invalidateSettingsCache(); };
  const 项目的 = async () => (await prisma.project.findFirstOrThrow({ where: { customerId: 客户 } })).id;
  it("已进组的项目组员：客户页 / 项目页都问得到", async () => {
    await 开首条();
    await 记一条(句);
    const 项目 = await 项目的();
    await prisma.projectMember.create({ data: { projectId: 项目, userId: 丙, inviteStatus: "JOINED" } });
    mocks.user = { ...mocks.user, id: 丙 };
    expect(await 读同客户上一条(客户, 句)).toEqual({ ok: true, 复制: true });
    expect(await 读客户上一条(客户, 句)).toEqual({ ok: true, 复制: true });
    expect(await 读项目客户上一条(项目, 句)).toEqual({ ok: true, 复制: true });
  });
  it("交付结清的项目：已进组的组员、客户负责人在别人负责的结清项目上记售后回访，项目页读法问得到", async () => {
    await 开首条();
    await 记一条(句);
    const 项目 = await 项目的();
    // 项目负责人换成丙，结清；乙是客户负责人（没进组），丁是已进组的组员
    await prisma.project.update({ where: { id: 项目 }, data: { ownerId: 丙, result: "交付结清" } });
    const 丁 = (await prisma.user.create({ data: { email: "丁", name: "丁", title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: 丁, bizRole: "sales", line: "内贸" } });
    await prisma.projectMember.create({ data: { projectId: 项目, userId: 丁, inviteStatus: "JOINED" } });
    for (const 谁 of [乙, 丁]) {
      mocks.user = { ...mocks.user, id: 谁 };
      expect(await 读项目客户上一条(项目, 句)).toEqual({ ok: true, 复制: true });
    }
  });
  it("客户负责人看不到名下别人负责的交付结清项目（按组织看客户开着）：项目页读法仍问得到，不说「不在了」", async () => {
    await setSetting(规则.按组织看客户.key, true);
    await 开首条();
    await 记一条(句);
    const 项目 = await 项目的();
    await prisma.project.update({ where: { id: 项目 }, data: { ownerId: 丙, result: "交付结清" } });
    忘掉企业版范围();
    mocks.user = { ...mocks.user, id: 乙 };
    expect(await 以谁的身份(乙, () => prisma.project.count({ where: { id: 项目 } }))).toBe(0);
    expect(await 以谁的身份(乙, () => 读项目客户上一条(项目, 句))).toEqual({ ok: true, 复制: true });
  });
  it("同事的客户、客户下还没有项目：能先建项目再记，读法问得到", async () => {
    await 开首条();
    await 记一条(句);
    await prisma.project.deleteMany({ where: { customerId: 客户 } });
    互看.加跟进 = true;
    try {
      mocks.user = { ...mocks.user, id: 丙 };
      expect(await 读同客户上一条(客户, 句)).toEqual({ ok: true, 复制: true });
    } finally { 互看.加跟进 = false; }
  });
  it("客户在公海、项目没进公海、组员不能领公海（渠运）：项目页保存放行（记项目沟通不看公海），项目页读法（带项目 id）也放行", async () => {
    await 开首条();
    await 记一条(句);
    const 项目 = await 项目的();
    const 渠 = (await prisma.user.create({ data: { email: "渠", name: "渠", title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: 渠, bizRole: "channel_ops" } });
    await prisma.projectMember.create({ data: { projectId: 项目, userId: 渠, inviteStatus: "JOINED" } });
    await prisma.customerPool.create({ data: { customerId: 客户, userId: 乙 } });
    mocks.user = { ...mocks.user, id: 渠 };
    expect(await 读项目客户上一条(项目, 句)).toEqual({ ok: true, 复制: true });
    expect(await 记项目沟通Action(项目, { type: "PHONE", content: 句 + "另一句", occurredAt: `${beijingDay(new Date())} 00:00`, 阶段: "线索", 明确回复: true, 下一步: "周五前发报价单" } as never)).toMatchObject({ ok: true });
  });
});

describe("读法的取数范围 = 保存后打标的范围：读法「复制」⇔ 保存后 entFollowUpDup 有行（E-843）", () => {
  beforeEach(async () => { await setSetting(规则.按组织看客户.key, true); await setSetting(首条起键, new Date(Date.now() - 3600_000).toISOString()); invalidateSettingsCache(); 忘掉企业版范围(); });
  const 时刻 = () => `${beijingDay(new Date())} 00:00`;
  const 最新一条 = async (谁: string) => prisma.followUp.findFirstOrThrow({ where: { customerId: 客户, ownerId: 谁, deletedAt: null }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { id: true } });
  const 有标记 = async (id: string) => (await prisma.entFollowUpDup.count({ where: { followUpId: id } })) > 0;
  it("交付结清项目的负责人（销售丙）+ 客户在同事乙名下：读法 = 真保存（项目页售后回访）后的标记", async () => {
    await 记一条(句); // 乙（客户负责人）先记一条
    const 项目 = (await prisma.project.findFirstOrThrow({ where: { customerId: 客户 } })).id;
    await prisma.project.update({ where: { id: 项目 }, data: { ownerId: 丙, result: "交付结清" } });
    忘掉企业版范围();
    mocks.user = { ...mocks.user, id: 丙 };
    const 读 = await 以谁的身份(丙, () => 读项目客户上一条(项目, 句));
    expect(读).toEqual({ ok: true, 复制: false }); // 丙是项目负责人：保存按限定层写，乙名下客户的上一条他看不到
    const 存 = await 以谁的身份(丙, () => 记项目沟通Action(项目, { type: "PHONE", content: 句, occurredAt: 时刻(), 售后回访: true } as never));
    expect(存).toMatchObject({ ok: true });
    expect(await 有标记((await 最新一条(丙)).id)).toBe(false);
  });
  it("组员（客户对他是「全」）：读法 = 真保存（客户页挂项目）后的标记，两者都是复制", async () => {
    await 记一条(句);
    const 项目 = (await prisma.project.findFirstOrThrow({ where: { customerId: 客户 } })).id;
    await prisma.projectMember.create({ data: { projectId: 项目, userId: 丙, inviteStatus: "JOINED" } });
    忘掉企业版范围();
    mocks.user = { ...mocks.user, id: 丙 };
    const 读 = await 以谁的身份(丙, () => 读同客户上一条(客户, 句));
    expect(读).toEqual({ ok: true, 复制: true });
    const 存 = await 以谁的身份(丙, () => saveFollowUp({ customerId: 客户, type: "PHONE", status: "已完成", content: 句, occurredAt: 时刻(), projectId: 项目 }));
    expect(存).toMatchObject({ ok: true });
    expect(await 有标记((await 最新一条(丙)).id)).toBe(true);
  });
  it("组员（客户对他是「全」）：项目页路径（记项目沟通，组员按全部写）读法也是复制，保存后有标记", async () => {
    await 记一条(句);
    const 项目 = (await prisma.project.findFirstOrThrow({ where: { customerId: 客户 } })).id;
    await prisma.projectMember.create({ data: { projectId: 项目, userId: 丙, inviteStatus: "JOINED" } });
    忘掉企业版范围();
    mocks.user = { ...mocks.user, id: 丙 };
    expect(await 以谁的身份(丙, () => 读项目客户上一条(项目, 句))).toEqual({ ok: true, 复制: true });
    const 存 = await 以谁的身份(丙, () => 记项目沟通Action(项目, { type: "PHONE", content: 句, occurredAt: 时刻(), 阶段: "线索", 明确回复: true, 下一步: "周五前发报价单" } as never));
    expect(存).toMatchObject({ ok: true });
    expect(await 有标记((await 最新一条(丙)).id)).toBe(true);
  });
  it("普通销售（乙，客户负责人自己）：读法 = 真保存后的标记，复制", async () => {
    await 记一条(句);
    忘掉企业版范围();
    mocks.user = { ...mocks.user, id: 乙 };
    const 读 = await 以谁的身份(乙, () => 读同客户上一条(客户, 句));
    expect(读).toEqual({ ok: true, 复制: true });
    const 存 = await 以谁的身份(乙, () => 记一条(句));
    expect(存).toMatchObject({ ok: true });
    // 取保存返回的 id：同毫秒写入时按时间取「最新」可能取到前一条
    expect(await 有标记((存 as { id: string }).id)).toBe(true);
  });
  it("组员（乙记的上一条没挂项目）：客户页、项目页两个读法都放行并说复制，不是「没有权限」也不是不复制；保存后有标记，换一句则读法与标记都没有", async () => {
    // 乙记的上一条不挂项目（造数直接写库）：读法和保存都要找得到它
    await prisma.followUp.create({ data: { type: "PHONE", title: "", content: 句, customerId: 客户, ownerId: 乙, status: "已完成" } });
    const 项目 = (await prisma.project.findFirstOrThrow({ where: { customerId: 客户 } })).id;
    const 丁 = (await prisma.user.create({ data: { email: "丁", name: "丁", title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: 丁, bizRole: "sales", line: "内贸" } });
    await prisma.project.update({ where: { id: 项目 }, data: { ownerId: 丁 } });
    await prisma.projectMember.create({ data: { projectId: 项目, userId: 丙, inviteStatus: "JOINED" } });
    忘掉企业版范围();
    mocks.user = { ...mocks.user, id: 丙 };
    expect(await 以谁的身份(丙, () => 读同客户上一条(客户, 句))).toEqual({ ok: true, 复制: true });
    expect(await 以谁的身份(丙, () => 读客户上一条(客户, 句))).toEqual({ ok: true, 复制: true });
    expect(await 以谁的身份(丙, () => 读项目客户上一条(项目, 句))).toEqual({ ok: true, 复制: true });
    const 另 = 句 + "另一句";
    expect(await 以谁的身份(丙, () => 读同客户上一条(客户, 另))).toEqual({ ok: true, 复制: false });
    const 同 = await 以谁的身份(丙, () => saveFollowUp({ customerId: 客户, type: "PHONE", status: "已完成", content: 句, occurredAt: 时刻(), projectId: 项目 }));
    expect(同).toMatchObject({ ok: true });
    expect(await 有标记((同 as { id: string }).id)).toBe(true);
    const 不同 = await 以谁的身份(丙, () => saveFollowUp({ customerId: 客户, type: "PHONE", status: "已完成", content: 另, occurredAt: 时刻(), projectId: 项目 }));
    expect(不同).toMatchObject({ ok: true });
    expect(await 有标记((不同 as { id: string }).id)).toBe(false);
  });
  it("交付结清项目负责人（销售丙）+ 客户在同事乙名下：存一条无意义短句，无效标记照记（限定层看不到刚存的这条也不漏），固化的状态条结论同在；复制判断仍与读法一致", async () => {
    await 记一条(句);
    const 项目 = (await prisma.project.findFirstOrThrow({ where: { customerId: 客户 } })).id;
    await prisma.project.update({ where: { id: 项目 }, data: { ownerId: 丙, result: "交付结清" } });
    忘掉企业版范围();
    mocks.user = { ...mocks.user, id: 丙 };
    const 敷衍 = "好的收到谢谢";
    const 存 = await 以谁的身份(丙, () => 记项目沟通Action(项目, { type: "PHONE", content: 敷衍, occurredAt: 时刻(), 售后回访: true } as never));
    expect(存).toMatchObject({ ok: true });
    const id = (存 as { followUpId: string }).followUpId;
    expect((await prisma.entFollowUpInvalid.findUnique({ where: { followUpId: id } }))?.reason).toBeTruthy();
    expect(await prisma.entFollowJudgeNote.count({ where: { followUpId: id } })).toBe(1);
    expect(await 有标记(id)).toBe(false);
    // 复制判断：读法说不复制（限定层看不到乙的上一条），保存后也没有重复标记
    expect(await 以谁的身份(丙, () => 读项目客户上一条(项目, 句))).toEqual({ ok: true, 复制: false });
    const 同 = await 以谁的身份(丙, () => 记项目沟通Action(项目, { type: "PHONE", content: 句, occurredAt: 时刻(), 售后回访: true } as never));
    expect(同).toMatchObject({ ok: true });
    expect(await 有标记((同 as { followUpId: string }).followUpId)).toBe(false);
  });
  it.each([
    ["录音", { name: "通话.mp3", mime: "audio/mpeg", sha256: "a1" }],
    ["聊天记录", { name: "聊天.txt", mime: "text/plain", tag: "聊天记录", sha256: "a2" }],
  ])("交付结清项目负责人（销售丙）+ 客户在同事乙名下：刚存的无意义短句后传%s附件，无效标记被清掉、固化结论变有效（本条按 id 取要看全部）", async (_名, 附件) => {
    await 记一条(句);
    const 项目 = (await prisma.project.findFirstOrThrow({ where: { customerId: 客户 } })).id;
    await prisma.project.update({ where: { id: 项目 }, data: { ownerId: 丙, result: "交付结清" } });
    忘掉企业版范围();
    mocks.user = { ...mocks.user, id: 丙 };
    const 存 = await 以谁的身份(丙, () => 记项目沟通Action(项目, { type: "PHONE", content: "好的收到谢谢", occurredAt: 时刻(), 售后回访: true } as never));
    expect(存).toMatchObject({ ok: true });
    const id = (存 as { followUpId: string }).followUpId;
    expect((await prisma.entFollowUpInvalid.findUnique({ where: { followUpId: id } }))?.reason).toBeTruthy();
    expect((await prisma.entFollowJudgeNote.findUniqueOrThrow({ where: { followUpId: id } })).ok).toBe(false);
    await prisma.attachment.create({ data: { followUpId: id, size: 1, userId: 丙, ...附件 } });
    // 后传附件后重判：和上传路径一样在丙的限定层里调（本条与附件按 id 取都得看全部）
    expect(await 以谁的身份(丙, () => 记无效标记(prisma, id))).toBeNull();
    expect(await prisma.entFollowUpInvalid.findUnique({ where: { followUpId: id } })).toBeNull();
    expect((await prisma.entFollowJudgeNote.findUniqueOrThrow({ where: { followUpId: id } })).ok).toBe(true);
  });
});

describe("读法的放行条件 = 保存同一道写权限；限频", () => {
  // 按组织看客户开着：销售只看得到自己（和下属）负责的客户，别人的客户 / 项目就是「不在了」
  beforeEach(async () => { await setSetting(规则.按组织看客户.key, true); invalidateSettingsCache(); 忘掉企业版范围(); });
  const 开首条 = async () => { await setSetting(首条起键, new Date(Date.now() - 3600_000).toISOString()); invalidateSettingsCache(); };
  it("读项目客户上一条：看不到的项目回「不在了」；看得到但不能往里记沟通的回没权限；读客户上一条（项目页）同样不放行", async () => {
    await 开首条();
    await 记一条(句);
    const 项目 = (await prisma.project.findFirstOrThrow({ where: { customerId: 客户 } })).id;
    // 看不到：另一条线的销售（外贸），项目和客户都不在她的范围里
    const 外 = (await prisma.user.create({ data: { email: "外", name: "外", title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: 外, bizRole: "sales", line: "外贸" } });
    mocks.user = { ...mocks.user, id: 外 };
    const r = await 以谁的身份(外, () => 读项目客户上一条(项目, 句));
    expect(r.ok).toBe(false);
    expect((r as { error: string }).error).toContain("不在了");
    expect(await 读项目客户上一条("不存在的项目", 句)).toMatchObject({ ok: false, error: expect.stringContaining("不在了") });
    expect((await 以谁的身份(外, () => 读客户上一条(客户, 句))).ok).toBe(false);
  });
  it("项目负责人（销售丙）看不到别人负责的客户：读项目客户上一条按项目核权限，不回「客户不在了」，和记项目沟通同一结论", async () => {
    await 开首条();
    await 记一条(句);
    const 丙项目 = (await prisma.project.create({ data: { name: "丙的项目", customerId: 客户, ownerId: 丙, creatorId: 丙, phase: "线索", node: "线索验证", contactId: (await prisma.contact.findFirstOrThrow({ where: { customerId: 客户 } })).id } })).id;
    忘掉企业版范围();
    mocks.user = { ...mocks.user, id: 丙 };
    expect(await 以谁的身份(丙, () => prisma.customer.count({ where: { id: 客户 } }))).toBe(0);
    expect(await 以谁的身份(丙, () => 读项目客户上一条(丙项目, 句))).toEqual({ ok: true, 复制: false }); // 项目负责人保存写在限定层：上一条在他看不到的客户下，比对照限定层走（读法同视野 = 不复制），不泄原文
    expect(await 以谁的身份(丙, () => 记项目沟通Action(丙项目, { type: "PHONE", content: 句 + "组员另一句", occurredAt: `${beijingDay(new Date())} 00:00`, 阶段: "线索", 明确回复: true, 下一步: "周五前发报价单" } as never))).toMatchObject({ ok: true });
  });
  it("只读创建人：客户是我建的、现在转给别人负责，我看得到但只能看，不能借读法判复制；负责人本人照常", async () => {
    await 开首条();
    await 记一条(句);
    const 项目 = (await prisma.project.findFirstOrThrow({ where: { customerId: 客户 } })).id;
    await prisma.customerCreator.create({ data: { customerId: 客户, userId: 乙 } });
    await prisma.customer.update({ where: { id: 客户 }, data: { salesOwnerId: 丙 } });
    await prisma.project.update({ where: { id: 项目 }, data: { ownerId: 丙 } });
    忘掉企业版范围();
    mocks.user = { ...mocks.user, id: 乙 };
    const 乙看 = await 读同客户上一条(客户, 句);
    expect(乙看.ok).toBe(false);
    expect((乙看 as { error: string }).error).not.toContain("不在了");
    expect((await 读客户上一条(客户, 句)).ok).toBe(false);
    expect((await 读项目客户上一条(项目, 句)).ok).toBe(false);
    mocks.user = { ...mocks.user, id: 丙 };
    expect(await 读同客户上一条(客户, 句)).toEqual({ ok: true, 复制: true });
    expect(await 读项目客户上一条(项目, 句)).toEqual({ ok: true, 复制: true });
  });
  it("系统管理员（只读角色）、没设业务角色的人：就算客户看得到，也不能借读法判复制，回的是「没有权限」那句", async () => {
    await 开首条();
    await 记一条(句);
    const 项目 = (await prisma.project.findFirstOrThrow({ where: { customerId: 客户 } })).id;
    // 系统管理员（只读角色）：看得到全部，写全拒
    const 管 = (await prisma.user.create({ data: { email: "管", name: "管", title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: 管, bizRole: "admin" } });
    mocks.user = { ...mocks.user, id: 管 };
    expect(await 读同客户上一条(客户, 句)).toEqual({ ok: false, error: 没权限话 });
    expect(await 读项目客户上一条(项目, 句)).toEqual({ ok: false, error: 没权限话 });
    expect(await 读客户上一条(客户, 句)).toEqual({ ok: false, error: 没权限话 });
    // 没设业务角色：造「看得到」——客户负责人就是他（按组织看客户开着，自己负责的看得到），保存也记不了
    const 无 = (await prisma.user.create({ data: { email: "无", name: "无", title: "", role: "SALES", password: "x" } })).id;
    const 无客户 = (await prisma.customer.create({ data: { name: "客户无", phone: "", salesOwnerId: 无 } })).id;
    await prisma.project.create({ data: { name: "项目无", customerId: 无客户, ownerId: 无, creatorId: 无, phase: "线索", node: "线索验证" } });
    忘掉企业版范围();
    mocks.user = { ...mocks.user, id: 无 };
    const 无项目 = (await prisma.project.findFirstOrThrow({ where: { customerId: 无客户 } })).id;
    expect(await 读同客户上一条(无客户, 句)).toEqual({ ok: false, error: 没权限话 });
    expect(await 读项目客户上一条(无项目, 句)).toEqual({ ok: false, error: 没权限话 });
    // 对照：负责人本人照常问得到
    mocks.user = { ...mocks.user, id: 乙 };
    expect(await 读同客户上一条(客户, 句)).toEqual({ ok: true, 复制: true });
    expect(await 读项目客户上一条(项目, 句)).toEqual({ ok: true, 复制: true });
  });
  it("市场成员（channel_ops + 逐人设的市场成员）：建的客户转给销售后看得到但只能看，不能借读法判；自己有能记的项目时放行，和保存一致", async () => {
    await 开首条();
    await 记一条(句);
    const 项目 = (await prisma.project.findFirstOrThrow({ where: { customerId: 客户 } })).id;
    const 市 = (await prisma.user.create({ data: { email: "市", name: "市", title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: 市, bizRole: "channel_ops" } });
    await setSetting(市场成员key, [市]);
    await prisma.customerCreator.create({ data: { customerId: 客户, userId: 市 } });
    invalidateSettingsCache();
    忘掉企业版范围();
    mocks.user = { ...mocks.user, id: 市 };
    // 前提：他看得到这位客户，只是只能看
    expect(await 以谁的身份(市, () => prisma.customer.count({ where: { id: 客户 } }))).toBe(1);
    const 存 = await 以谁的身份(市, () => 记一条(句 + "不同"));
    expect(存).toMatchObject({ ok: false });
    expect(await 读同客户上一条(客户, 句)).toEqual({ ok: false, error: 没权限话 });
    expect(await 读项目客户上一条(项目, 句)).toEqual({ ok: false, error: 没权限话 });
    expect(await 读客户上一条(客户, 句)).toEqual({ ok: false, error: 没权限话 });
    // 他自己有一个能记的项目：项目页保存（记项目沟通）放行，项目页的读法同样放行（头注：靠限频兜，不另堵）
    await prisma.project.create({ data: { name: "市场自己的项目", customerId: 客户, ownerId: 市, creatorId: 市, phase: "线索", node: "线索验证" } });
    忘掉企业版范围();
    const 自己项目 = (await prisma.project.findFirstOrThrow({ where: { customerId: 客户, ownerId: 市 } })).id;
    expect(await 读项目客户上一条(自己项目, 句)).toEqual({ ok: true, 复制: true });
    const 存2 = await 以谁的身份(市, () => 记项目沟通Action(自己项目, { type: "PHONE", content: 句 + "再不同", occurredAt: `${beijingDay(new Date())} 00:00`, 阶段: "线索", 明确回复: true, 下一步: "周五前发报价单" } as never));
    expect(存2).toMatchObject({ ok: true });
    // 客户页保存（saveFollowUp）仍被限定层拒（客户对他只读）：客户页两个读法同样不放行，回没权限话；项目页读法放行
    const 存3 = await 以谁的身份(市, () => 记一条(句 + "客户页再不同"));
    expect(存3).toMatchObject({ ok: false });
    expect(await 以谁的身份(市, () => 读同客户上一条(客户, 句))).toEqual({ ok: false, error: 没权限话 });
    expect(await 以谁的身份(市, () => 读客户上一条(客户, 句))).toEqual({ ok: false, error: 没权限话 });
    expect(await 读项目客户上一条(自己项目, 句)).toMatchObject({ ok: true });
  });
  it("客户页保存被限定层拒的场景，客户页两个读法一律不放行（同事无项目、市场成员有自己的项目）；能保存的负责人两个读法放行", async () => {
    await 开首条();
    await 记一条(句);
    const 市 = (await prisma.user.create({ data: { email: "市", name: "市", title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: 市, bizRole: "channel_ops" } });
    await setSetting(市场成员key, [市]);
    await prisma.customerCreator.create({ data: { customerId: 客户, userId: 市 } });
    await prisma.project.create({ data: { name: "市场自己的项目", customerId: 客户, ownerId: 市, creatorId: 市, phase: "线索", node: "线索验证" } });
    invalidateSettingsCache();
    忘掉企业版范围();
    // 第二位市场成员（市二）：另一位客户（乙负责）的创建人，所以看得到、只读档 false，还有自己的项目，但客户不在他的写范围——保存被限定层拒
    const 市二 = (await prisma.user.create({ data: { email: "市二", name: "市二", title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: 市二, bizRole: "channel_ops" } });
    await setSetting(市场成员key, [市, 市二]);
    const 客户二 = (await prisma.customer.create({ data: { name: "客户乙二", phone: "", salesOwnerId: 乙, contacts: { create: { name: "乙二联系人", isPrimary: true } } } })).id;
    await prisma.customerCreator.create({ data: { customerId: 客户二, userId: 市二 } });
    await prisma.project.create({ data: { name: "市场二的项目", customerId: 客户二, ownerId: 市二, creatorId: 市二, phase: "线索", node: "线索验证" } });
    await prisma.followUp.create({ data: { type: "PHONE", content: 句, title: "", status: "已完成", customerId: 客户二, ownerId: 乙, occurredAt: new Date() } });
    invalidateSettingsCache();
    忘掉企业版范围();
    mocks.user = { ...mocks.user, id: 市二 };
    清复制读法限频();
    const 二存 = await 以谁的身份(市二, () => saveFollowUp({ customerId: 客户二, type: "PHONE", status: "已完成", content: 句 + "不同市二", occurredAt: `${beijingDay(new Date())} 00:00` }));
    expect(二存).toMatchObject({ ok: false });
    const 二读 = await 以谁的身份(市二, () => 读同客户上一条(客户二, 句));
    expect(二读).toEqual({ ok: false, error: 没权限话 });
    expect((二存 as { error: string }).error).toContain("改不了：这一条在只读的客户下面");
    for (const 谁 of [市]) {
      mocks.user = { ...mocks.user, id: 谁 };
      清复制读法限频();
      const 存 = await 以谁的身份(谁, () => 记一条(句 + "不同" + 谁));
      expect(存).toMatchObject({ ok: false });
      expect(await 以谁的身份(谁, () => 读同客户上一条(客户, 句))).toEqual({ ok: false, error: 没权限话 });
      expect(await 以谁的身份(谁, () => 读客户上一条(客户, 句))).toEqual({ ok: false, error: 没权限话 });
    }
    // 同事、客户下没有项目（丙）：保存拒、读法也不放行
    mocks.user = { ...mocks.user, id: 丙 };
    清复制读法限频();
    expect(await 以谁的身份(丙, () => 记一条(句 + "不同丙"))).toMatchObject({ ok: false });
    expect(await 以谁的身份(丙, () => 读同客户上一条(客户, 句))).toMatchObject({ ok: false });
    expect(await 以谁的身份(丙, () => 读客户上一条(客户, 句))).toMatchObject({ ok: false });
    mocks.user = { ...mocks.user, id: 乙 };
    expect(await 以谁的身份(乙, () => 记一条(句 + "负责人另一句"))).toMatchObject({ ok: true });
    expect(await 以谁的身份(乙, () => 读同客户上一条(客户, 句))).toMatchObject({ ok: true });
    expect(await 以谁的身份(乙, () => 读客户上一条(客户, 句))).toMatchObject({ ok: true });
  });
  it("限频：每人每分钟 " + 复制读法每分钟上限 + " 次（三个读法共用），超了回 ok:false；换人不受影响", async () => {
    const 项目 = (await prisma.project.findFirstOrThrow({ where: { customerId: 客户 } })).id;
    for (let i = 0; i < 复制读法每分钟上限; i++) {
      const f = [() => 读同客户上一条(客户, "句" + i), () => 读客户上一条(客户, "句" + i), () => 读项目客户上一条(项目, "句" + i)][i % 3];
      expect((await f()).ok).toBe(true);
    }
    expect(await 读同客户上一条(客户, "再问")).toEqual({ ok: false, error: 限频话 });
    expect(await 读客户上一条(客户, "再问")).toEqual({ ok: false, error: 限频话 });
    expect(await 读项目客户上一条(项目, "再问")).toEqual({ ok: false, error: 限频话 });
    mocks.user = { ...mocks.user, id: 丙 };
    expect(await 读同客户上一条(客户, "再问")).not.toEqual({ ok: false, error: 限频话 });
  });
});
