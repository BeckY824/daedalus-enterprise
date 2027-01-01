/**
 * 企业版项目进公海清负责人（11-01 会议 C-01，lib/biz-core/pool-owner.ts）：
 *   - 进公海（放回、超时回收、离职放进公海）把 Project.ownerId 清成空串，原负责人只记在 pool-release 留痕里 = 历史负责人
 *   - 历史负责人领不回、别人能领；只认最后一次进公海前的那位
 *   - 历史负责人看不到：项目列表、统一公海页、按单个项目认权限（详情 / 附件）都挡；老板、主管不挡
 *   - 进公海时历史负责人在这个项目上没做完的待办关掉（done，记录留着）
 *   - 不是企业版：照旧留着负责人，不回避、不关待办
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "老板", email: "boss@local", role: "ADMIN", title: "", avatar: null as string | null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { 冷却过完 } from "./helpers/cooldown-elapsed";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/biz-core/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 加组员, 移出组员, 换组员角色, 能加组员 } from "@/lib/project/db";
import { 领取公海项目 } from "@/lib/flows/claim-pool-project";
import { 放回公海 } from "@/lib/flows/release-to-pool";
import { 权限组织 } from "@/lib/biz-core/org";
import { 读项目列表 } from "@/lib/project/list";
import { 读公海页 } from "@/lib/enterprise/unified-pool-db";
import { 公海规则, 进公海关待办尾 } from "@/lib/project-core/pool-rules";
import { 我回避的公海项目, 原负责人挡着, 清组员快照 } from "@/lib/biz-core/pool-owner";
import { 历史负责人, 公海无负责人 } from "@/lib/project-core/pool-owner";
import { 分配公海项目 } from "@/app/(app)/pool/actions";
import { 补内贸线 } from "./helpers/seed-line";
import { notify } from "@/lib/enterprise/notify";
import { 公海超时收回 } from "@/lib/flows/timeout-reclaim";

type 人 = { id: string; name: string; role: string };
let 老板: 人;
let 经理: 人;
let 乙: 人;
let 丙: 人;

/** 权限只认业务角色（11-01）：账号 ADMIN = 总管理、MANAGER = 销售管理、SALES = 销售成员 */
const 业务角色of: Record<string, string> = { ADMIN: "director", MANAGER: "sales_mgr", SALES: "sales" };
async function 造人(email: string, name: string, role: string): Promise<人> {
  const u = await prisma.user.create({ data: { email, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole: 业务角色of[role] } });
  await 补内贸线();
  return { id: u.id, name, role };
}
async function 客户(ownerId: string, name = "测试客户") {
  // 企业版客户没有电话（E-260）：号记在主要联系人上（放回公海查联系方式按联系人的号判）
  return (await prisma.customer.create({ data: { name, phone: "", salesOwnerId: ownerId, contacts: { create: { name: `${name}联系人`, phone: `139${Math.floor(Math.random() * 1e8).toString().padStart(8, "0")}`, isPrimary: true } } } })).id;
}
async function 项目(ownerId: string, customerId: string, name = "一号项目") {
  return (await prisma.project.create({ data: { name, customerId, ownerId, creatorId: ownerId } })).id;
}
/** T-0889 几条用的注入时刻（任意一个过去的整天）：只换 Date，定时器照走；每条用例后还原 */
const 定钟 = 20_000 * 86_400_000;
const 拨钟 = () => { vi.useFakeTimers({ toFake: ["Date"], now: 定钟 }); return new Date(定钟); };
const 当 = (u: 人) => { mocks.user = { ...mocks.user, id: u.id, name: u.name, role: u.role }; };
const 列表 = (u: 人) => { 当(u); return 以谁的身份(u.id, async () => (await 读项目列表(u, { pool: "1" }, 公海超时收回)).行.map((r) => r.id)); };
const 公海页项目 = (u: 人) => { 当(u); return 以谁的身份(u.id, async () => (await 读公海页(u, {}, 1, 100)).行.filter((r) => r.种 === "项目").map((r) => r.projectId)); };

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  公海规则.项目能单独领 = true;
  老板 = await 造人("boss", "老板", "ADMIN");
  经理 = await 造人("mgr", "经理", "MANAGER");
  乙 = await 造人("yi", "乙", "SALES");
  丙 = await 造人("bing", "丙", "SALES");
  await 补内贸线();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  公海规则.项目能单独领 = false;
  公海规则.原负责人看得到公海项目 = false;
  忘掉企业版范围();
});

describe("公海按客户来源筛不漏客户（11-06 自定义筛选）", () => {
  const 造渠道 = async (name: string) => (await prisma.channel.create({ data: { name, channelOwnerId: 老板.id } })).id;
  const 按来源 = (u: 人, channelId: string) => { 当(u); return 以谁的身份(u.id, async () => (await 读项目列表(u, { pool: "1", channelId }, 公海超时收回)).行.map((r) => r.id)); };
  const 公海页按来源 = (u: 人, 来源: string) => { 当(u); return 以谁的身份(u.id, async () => (await 读公海页(u, { 来源 }, 1, 100)).行.filter((r) => r.种 === "项目").map((r) => r.projectId)); };

  it("公海里同事客户的项目：业务员看不到客户，就不能用客户的来源筛中它；项目自己选的来源能筛；老板都能", async () => {
    // 规则「按组织看客户」关着时谁都看得到客户，要开着才分得出来
    await setSetting(规则.按组织看客户.key, true);
    invalidateSettingsCache();
    忘掉企业版范围();
    const [客户来源, 项目来源] = [await 造渠道("客户的来源"), await 造渠道("项目的来源")];
    // 客户归丙、项目归丁：放回项目时客户不跟进公海（负责人不同，pool-link.ts），乙就看不到这位客户。
    // 项目各挂一位客户，否则同负责人的多项目客户会整体连带进公海（X-12）
    const 丁 = await 造人("ding", "丁", "SALES");
    const [c1, c2] = [await 客户(丙.id, "客户一"), await 客户(丙.id, "客户二")];
    await prisma.customer.updateMany({ where: { id: { in: [c1, c2] } }, data: { channelId: 客户来源 } });
    const 没选 = await 项目(丁.id, c1, "没选来源");
    const 选了 = await 项目(丁.id, c2, "选了来源");
    await prisma.project.update({ where: { id: 选了 }, data: { channelId: 项目来源 } });
    当(丁);
    expect(await 放回公海(丁, 没选)).toEqual({ ok: true });
    expect(await 放回公海(丁, 选了)).toEqual({ ok: true });

    expect(await 列表(乙)).toEqual(expect.arrayContaining([没选, 选了]));
    expect(await 按来源(乙, 客户来源)).toEqual([]);
    expect(await 公海页按来源(乙, 客户来源)).toEqual([]);
    expect(await 按来源(乙, 项目来源)).toEqual([选了]);
    expect(await 公海页按来源(乙, 项目来源)).toEqual([选了]);

    expect(await 按来源(老板, 客户来源)).toEqual([没选]);
    expect(await 公海页按来源(老板, 客户来源)).toEqual([没选]);
  });
});

describe("进公海清负责人", () => {
  it("放回公海：负责人清空，留痕记乙 = 历史负责人", async () => {
    const c = await 客户(老板.id);
    const p = await 项目(乙.id, c);
    expect(await 放回公海(乙, p)).toEqual({ ok: true });
    const 现 = await prisma.project.findUniqueOrThrow({ where: { id: p } });
    expect(现.pooledAt).not.toBeNull();
    expect(现.ownerId).toBe(公海无负责人);
    expect(await 历史负责人(prisma, p)).toBe(乙.id);
  });

  it("不是企业版：负责人照旧留着，不回避", async () => {
    vi.stubEnv("CRM_ENTERPRISE", "");
    const c = await 客户(老板.id);
    const p = await 项目(乙.id, c);
    expect(await 放回公海(乙, p)).toEqual({ ok: true });
    expect((await prisma.project.findUniqueOrThrow({ where: { id: p } })).ownerId).toBe(乙.id);
    expect(await 我回避的公海项目(prisma, 乙.id)).toEqual([]);
  });
});

describe("领取：只认历史负责人", () => {
  it("原负责人领不回，别人能领；领取留痕的 from 是历史负责人", async () => {
    const c = await 客户(老板.id);
    const p = await 项目(乙.id, c);
    await 放回公海(乙, p);
    expect(await 领取公海项目(乙, p)).toEqual({ ok: false, error: "还在冷却期，原负责人暂时不能领回" });
    expect(await 领取公海项目(丙, p)).toEqual({ ok: true });
    expect(await prisma.project.findUniqueOrThrow({ where: { id: p } })).toMatchObject({ ownerId: 丙.id, pooledAt: null });
    expect(await prisma.projectNodeLog.findFirstOrThrow({ where: { projectId: p, kind: "pool-claim" } })).toMatchObject({ fromOwnerId: 乙.id, toOwnerId: 丙.id });
  });

  it("只认最后一次进公海前的那位：丙领了再放回，乙能领、丙领不回", async () => {
    const c = await 客户(老板.id);
    const p = await 项目(乙.id, c);
    await 放回公海(乙, p);
    await 领取公海项目(丙, p);
    await 放回公海(丙, p);
    expect(await 历史负责人(prisma, p)).toBe(丙.id);
    await 冷却过完(prisma); // 测的是回避只认最近一次；冷却期过了，冷却自己的用例见 ent-return-cooldown-claim.test.ts
    expect(await 领取公海项目(丙, p)).toEqual({ ok: false, error: "还在冷却期，原负责人暂时不能领回" });
    expect(await 领取公海项目(乙, p)).toEqual({ ok: true });
  });
});

describe("进公海清组员；系统管理员能改公海项目的组员（X-72、P-组员-01）", () => {
  it("放回公海清掉组员（进组的、等回的都清）；领走后旧组员不在", async () => {
    const p = await 项目(乙.id, await 客户(老板.id));
    await prisma.projectMember.createMany({ data: [
      { projectId: p, userId: 经理.id, inviteStatus: "JOINED" },
      { projectId: p, userId: 丙.id, inviteStatus: "INVITED" },
    ] });
    expect(await 放回公海(乙, p)).toEqual({ ok: true });
    expect(await prisma.projectMember.count({ where: { projectId: p } })).toBe(0);
    expect(await 领取公海项目(丙, p)).toEqual({ ok: true });
    expect(await prisma.projectMember.count({ where: { projectId: p } })).toBe(0);
  });

  it("客户整体进公海连带进去的项目也清组员", async () => {
    const { 客户名下在推项目进公海 } = await import("@/lib/enterprise/pool-link");
    const c = await 客户(乙.id);
    const p = await 项目(乙.id, c);
    await prisma.projectMember.create({ data: { projectId: p, userId: 丙.id, inviteStatus: "JOINED" } });
    await prisma.$transaction((tx) => 客户名下在推项目进公海(tx, [{ id: c, salesOwnerId: 乙.id }], 老板.id, null, new Date()));
    expect((await prisma.project.findUniqueOrThrow({ where: { id: p } })).pooledAt).not.toBeNull();
    expect(await prisma.projectMember.count({ where: { projectId: p } })).toBe(0);
  });

  it("撤销放进公海：项目还给原负责人，进公海时清掉的组员按快照还回去（角色、邀请状态照旧）；停用了的不还", async () => {
    await setSetting("business", { projectMode: true, poolDays: 30 });
    invalidateSettingsCache();
    const { 放进公海, 撤销公海 } = await import("@/app/(app)/customers/pool-actions");
    const 丁 = await 造人("ding", "丁", "SALES");
    const 角色 = await prisma.projectRole.create({ data: { name: "技术支持" } });
    const c = await 客户(乙.id);
    const p = await 项目(乙.id, c);
    await prisma.projectMember.createMany({ data: [
      { projectId: p, userId: 丙.id, roleId: 角色.id, inviteStatus: "JOINED", invitedById: 乙.id },
      { projectId: p, userId: 经理.id, inviteStatus: "INVITED", invitedById: 乙.id },
      { projectId: p, userId: 丁.id, inviteStatus: "JOINED" },
    ] });
    当(乙);
    const r = await 以谁的身份(乙.id, () => 放进公海([c], "线索质量不达标"));
    if (!r.ok) throw new Error(r.error);
    expect(r.公海项目).toEqual([p]);
    expect(await prisma.projectMember.count({ where: { projectId: p } })).toBe(0);
    expect(await prisma.auditLog.count({ where: { entity: "Project", entityId: p, action: 清组员快照 } })).toBe(1);
    await prisma.user.update({ where: { id: 丁.id }, data: { active: false } });
    await 以谁的身份(乙.id, () => 撤销公海("放进", [{ id: c, 值: 公海无负责人 }], undefined, undefined, r.公海项目));
    expect(await prisma.project.findUniqueOrThrow({ where: { id: p } })).toMatchObject({ ownerId: 乙.id, pooledAt: null });
    const 回来 = await prisma.projectMember.findMany({ where: { projectId: p }, select: { userId: true, roleId: true, inviteStatus: true, invitedById: true }, orderBy: { userId: "asc" } });
    expect(回来).toEqual([
      { userId: 丙.id, roleId: 角色.id, inviteStatus: "JOINED", invitedById: 乙.id },
      { userId: 经理.id, roleId: null, inviteStatus: "INVITED", invitedById: 乙.id },
    ].sort((a, b) => a.userId.localeCompare(b.userId)));
  });

  it("进公海清组员：待批的入组申请（APPLYING）只清不进快照，撤销放进公海不复活申请", async () => {
    await setSetting("business", { projectMode: true, poolDays: 30 });
    invalidateSettingsCache();
    const { 放进公海, 撤销公海 } = await import("@/app/(app)/customers/pool-actions");
    const c = await 客户(乙.id);
    const p = await 项目(乙.id, c);
    await prisma.projectMember.createMany({ data: [
      { projectId: p, userId: 丙.id, inviteStatus: "JOINED", invitedById: 乙.id },
      { projectId: p, userId: 经理.id, inviteStatus: "APPLYING" },
    ] });
    当(乙);
    const r = await 以谁的身份(乙.id, () => 放进公海([c], "线索质量不达标"));
    if (!r.ok) throw new Error(r.error);
    expect(await prisma.projectMember.count({ where: { projectId: p } })).toBe(0);
    const 快照 = await prisma.auditLog.findFirstOrThrow({ where: { entity: "Project", entityId: p, action: 清组员快照 } });
    expect(JSON.parse(快照.detail ?? "[]").map((m: { userId: string }) => m.userId)).toEqual([丙.id]);
    await 以谁的身份(乙.id, () => 撤销公海("放进", [{ id: c, 值: 公海无负责人 }], undefined, undefined, r.公海项目));
    expect((await prisma.projectMember.findMany({ where: { projectId: p } })).map((m) => m.inviteStatus)).toEqual(["JOINED"]);
  });

  it("T-0889 三个入口：撤销放进公海、回收站恢复项目、重新启用成员，收着的录音原状态回来", async () => {
    await setSetting("business", { projectMode: true, poolDays: 30 });
    invalidateSettingsCache();
    const { 放进公海, 撤销公海 } = await import("@/app/(app)/customers/pool-actions");
    const { 停用成员录音 } = await import("@/lib/enterprise/recording/rec-db");
    const { 放弃没发出的录音 } = await import("@/lib/biz-core/pool-owner");
    const { 恢复 } = await import("@/lib/enterprise/soft-delete");
    const { reactivateUser } = await import("@/app/(app)/settings/member-status-actions");
    const c = await 客户(乙.id);
    const p = await 项目(乙.id, c);
    const 录 = (await prisma.entCoachRecording.create({ data: { projectId: p, authorId: 丙.id, status: "待提交", sourceKind: "网页录", chunks: 0 } })).id;
    // 没有片的「上传中」本来就没目录，不算文件丢了
    await prisma.entCoachRecording.update({ where: { id: 录 }, data: { status: "上传中" } });
    const 状态 = async () => (await prisma.entCoachRecording.findUniqueOrThrow({ where: { id: 录 } })).status;

    当(乙);
    const r = await 以谁的身份(乙.id, () => 放进公海([c], "线索质量不达标"));
    if (!r.ok) throw new Error(r.error);
    expect(await 状态()).toBe("已放弃");
    await 以谁的身份(乙.id, () => 撤销公海("放进", [{ id: c, 值: 公海无负责人 }], undefined, undefined, r.公海项目));
    expect(await 状态()).toBe("上传中");

    const 删于 = 拨钟();
    await prisma.project.update({ where: { id: p }, data: { deletedAt: 删于 } });
    await prisma.$transaction((tx) => 放弃没发出的录音(tx, [p], 删于));
    expect(await 恢复(老板, "Project", p)).toMatchObject({ ok: true });
    expect(await 状态()).toBe("上传中");

    // 恢复客户：连带进回收站的项目上收着的录音一起放回
    await prisma.customer.update({ where: { id: c }, data: { deletedAt: 删于 } });
    await prisma.project.update({ where: { id: p }, data: { deletedAt: 删于 } });
    await prisma.$transaction((tx) => 放弃没发出的录音(tx, [p], 删于));
    expect(await 恢复(老板, "Customer", c)).toMatchObject({ ok: true });
    expect(await 状态()).toBe("上传中");

    await 停用成员录音(丙.id);
    await prisma.user.update({ where: { id: 丙.id }, data: { active: false } });
    当(老板);
    expect(await reactivateUser(丙.id)).toEqual({ ok: true });
    expect(await 状态()).toBe("上传中");
  });

  it("超时回收进公海：没发出的录音给录的人一条通知「没发出的录音 1 天后删」", async () => {
    const { 公海超时收回 } = await import("@/lib/flows/timeout-reclaim");
    const { 默认组织规则 } = await import("@/lib/project-core/org-rules");
    await setSetting("orgRules", { ...默认组织规则, 超时回收: { 开: true, 起算日: null, 节点天数: { 潜客培育: 3 } } });
    invalidateSettingsCache();
    const 今 = 拨钟();
    const p = (await prisma.project.create({ data: { name: "超时项目", customerId: await 客户(老板.id), ownerId: 乙.id, creatorId: 乙.id, createdAt: new Date(今.getTime() - 10 * 86400000) } })).id;
    await prisma.entCoachRecording.create({ data: { projectId: p, authorId: 丙.id, status: "待提交", sourceKind: "网页录" } });
    expect(await 以谁的身份(乙.id, () => 公海超时收回(乙, 今))).toBe(1);
    const 们 = await prisma.entNotice.findMany({ where: { userId: 丙.id, kind: "录音" } });
    expect(们.map((n) => n.title)).toEqual(["项目「超时项目」超时进了公海，你的 1 条没发出的录音 1 天后删"]);
  });

  it("超时收起的不被后来的删除、恢复带回来（领回不还原）；这次删时收起的照常回来", async () => {
    const { 进公海关主题 } = await import("@/lib/biz-core/pool-owner");
    const { 删项目 } = await import("@/lib/flows/delete-project-flow");
    const { 恢复 } = await import("@/lib/enterprise/soft-delete");
    拨钟();
    const c = await 客户(乙.id);
    const p = await 项目(乙.id, c);
    await 项目(乙.id, c, "二号项目");
    const 录 = async () => (await prisma.entCoachRecording.create({ data: { projectId: p, authorId: 丙.id, status: "上传中", sourceKind: "网页录", chunks: 0 } })).id;
    const 状态 = async (id: string) => (await prisma.entCoachRecording.findUniqueOrThrow({ where: { id } })).status;
    const 旧 = await 录();
    // 一小时前超时收起，之后项目又有人领走
    await prisma.$transaction((tx) => 进公海关主题(tx, [p], 老板.id, new Date(定钟 - 3600_000)));
    const 新 = await 录();
    当(老板);
    expect(await 以谁的身份(老板.id, () => 删项目(老板, p))).toMatchObject({ ok: true });
    expect(await 状态(新)).toBe("已放弃");
    expect(await 恢复(老板, "Project", p)).toMatchObject({ ok: true });
    expect(await 状态(新)).toBe("上传中");
    expect(await 状态(旧)).toBe("已放弃");
  });

  it("随客户删：名下项目没发出的录音当场收起（同一个删除时刻），恢复客户放回来", async () => {
    const { 软删客户, 恢复 } = await import("@/lib/enterprise/soft-delete");
    const 删于 = 拨钟();
    const c = await 客户(乙.id);
    const p = await 项目(乙.id, c);
    const 录 = (await prisma.entCoachRecording.create({ data: { projectId: p, authorId: 丙.id, status: "上传中", sourceKind: "网页录", chunks: 0 } })).id;
    const 读 = () => prisma.entCoachRecording.findUniqueOrThrow({ where: { id: 录 }, select: { status: true, deletedAt: true } });
    当(老板);
    await 以谁的身份(老板.id, () => prisma.$transaction((tx) => 软删客户(tx, [c], 删于)));
    expect(await 读()).toEqual({ status: "已放弃", deletedAt: 删于 });
    expect(await 恢复(老板, "Customer", c)).toMatchObject({ ok: true });
    expect((await 读()).status).toBe("上传中");
  });

  it("录音放回出错：撤销照样算成、日志照记，回一句并记一条错", async () => {
    await setSetting("business", { projectMode: true, poolDays: 30 });
    invalidateSettingsCache();
    const { 放进公海, 撤销公海 } = await import("@/app/(app)/customers/pool-actions");
    const { 恢复 } = await import("@/lib/enterprise/soft-delete");
    const { defaultClient } = await import("@/lib/prisma");
    拨钟();
    const c = await 客户(乙.id);
    const p = await 项目(乙.id, c);
    当(乙);
    const r = await 以谁的身份(乙.id, () => 放进公海([c], "线索质量不达标"));
    if (!r.ok) throw new Error(r.error);
    const 错 = vi.spyOn(console, "error").mockImplementation(() => {});
    const 坏 = vi.spyOn(defaultClient.entCoachRecording, "findMany").mockRejectedValue(new Error("库忙"));
    try {
      expect(await 以谁的身份(乙.id, () => 撤销公海("放进", [{ id: c, 值: 公海无负责人 }], undefined, undefined, r.公海项目))).toMatchObject({ ok: true, 提示: expect.stringContaining("录音放回时出错") });
      expect(await prisma.auditLog.count({ where: { action: "pool", summary: { contains: "撤销了刚才的放进公海" } } })).toBe(1);
      await prisma.project.update({ where: { id: p }, data: { deletedAt: new Date(定钟) } });
      expect(await 恢复(老板, "Project", p)).toMatchObject({ ok: true, 录音话: expect.stringContaining("录音放回时出错") });
      expect(错).toHaveBeenCalledWith(expect.stringContaining("录音放回"));
    } finally {
      坏.mockRestore();
      错.mockRestore();
    }
  });

  it("超时回收把客户也带进公海：名下跟着进的别的项目，录音的人一样收到通知", async () => {
    const { 公海超时收回 } = await import("@/lib/flows/timeout-reclaim");
    const { 默认组织规则 } = await import("@/lib/project-core/org-rules");
    await setSetting("orgRules", { ...默认组织规则, 超时回收: { 开: true, 起算日: null, 节点天数: { 潜客培育: 3 } } });
    invalidateSettingsCache();
    const 原 = 公海规则.单项目客户跟着进公海;
    公海规则.单项目客户跟着进公海 = true;
    try {
      const 今 = 拨钟();
      const c = await 客户(乙.id);
      const 超时 = (await prisma.project.create({ data: { name: "超时项目", customerId: c, ownerId: 乙.id, creatorId: 乙.id, createdAt: new Date(今.getTime() - 10 * 86400000) } })).id;
      const 没超 = await 项目(乙.id, c, "跟着走的项目");
      for (const projectId of [超时, 没超]) await prisma.entCoachRecording.create({ data: { projectId, authorId: 丙.id, status: "待提交", sourceKind: "网页录" } });
      await 以谁的身份(乙.id, () => 公海超时收回(乙, 今));
      const 们 = await prisma.entNotice.findMany({ where: { userId: 丙.id, kind: "录音" } });
      expect(们.map((n) => n.title).sort()).toEqual(["超时项目", "跟着走的项目"].map((n) => `项目「${n}」超时进了公海，你的 1 条没发出的录音 1 天后删`).sort());
    } finally {
      公海规则.单项目客户跟着进公海 = 原;
    }
  });

  it("超时回收进公海也清组员（快照记在系统名下）", async () => {
    const { 公海超时收回 } = await import("@/lib/flows/timeout-reclaim");
    const { 默认组织规则 } = await import("@/lib/project-core/org-rules");
    const { 系统 } = await import("@/lib/project-core/timeout");
    await setSetting("orgRules", { ...默认组织规则, 超时回收: { 开: true, 起算日: null, 节点天数: { 潜客培育: 3 } } });
    invalidateSettingsCache();
    const 今 = new Date();
    const p = (await prisma.project.create({ data: { name: "超时项目", customerId: await 客户(老板.id), ownerId: 乙.id, creatorId: 乙.id, createdAt: new Date(今.getTime() - 10 * 86400000) } })).id;
    await prisma.projectMember.create({ data: { projectId: p, userId: 丙.id, inviteStatus: "JOINED" } });
    expect(await 以谁的身份(乙.id, () => 公海超时收回(乙, 今))).toBe(1);
    expect((await prisma.project.findUniqueOrThrow({ where: { id: p } })).pooledAt).not.toBeNull();
    expect(await prisma.projectMember.count({ where: { projectId: p } })).toBe(0);
    expect(await prisma.auditLog.findFirstOrThrow({ where: { entityId: p, action: 清组员快照 } })).toMatchObject({ userId: 系统.id, userName: "系统" });
  });

  it("离职放进公海也清组员", async () => {
    const { 离职放进公海 } = await import("@/lib/enterprise/offboard-move");
    const { 停用分拣 } = await import("@/lib/biz-core/offboard-db");
    const p = await 项目(乙.id, await 客户(老板.id));
    await prisma.projectMember.create({ data: { projectId: p, userId: 丙.id, inviteStatus: "JOINED" } });
    await 以谁的身份(老板.id, () => prisma.$transaction(async (tx) => 离职放进公海(tx, await 停用分拣(tx, 乙.id, "公海", true), 老板.id)));
    expect((await prisma.project.findUniqueOrThrow({ where: { id: p } })).pooledAt).not.toBeNull();
    expect(await prisma.projectMember.count({ where: { projectId: p } })).toBe(0);
  });

  it("公海里的项目：系统管理员能加、换角色、移出组员；销售、销售管理不行", async () => {
    const p = await 项目(乙.id, await 客户(老板.id));
    await 放回公海(乙, p);
    const org = await 权限组织();
    const 公海里 = await prisma.project.findUniqueOrThrow({ where: { id: p } });
    expect(能加组员(老板, 公海里, org, false)).toBe(true);
    expect(能加组员(经理, 公海里, org, false)).toBe(false);
    当(经理);
    expect(await 加组员(经理, p, 丙.id, undefined, notify)).toMatchObject({ ok: false });
    当(老板);
    expect(await 加组员(老板, p, 丙.id, undefined, notify)).toEqual({ ok: true });
    const m = await prisma.projectMember.findFirstOrThrow({ where: { projectId: p, userId: 丙.id } });
    const 角色 = await prisma.projectRole.create({ data: { name: "测试角色" } });
    expect(await 换组员角色(老板, m.id, 角色.id)).toEqual({ ok: true });
    当(经理);
    expect(await 移出组员(经理, m.id)).toMatchObject({ ok: false });
    当(老板);
    expect(await 移出组员(老板, m.id)).toEqual({ ok: true });
    expect(await prisma.projectMember.count({ where: { projectId: p } })).toBe(0);
  });
});

describe("已结束的项目不能单独放回、不能单独领（X-70、P-公海-02）", () => {
  it("有结局的放回公海拒、不动；已在公海里的有结局项目领不了；没结局的照常", async () => {
    const c = await 客户(老板.id);
    const 结了 = await 项目(乙.id, c, "流失项目");
    await prisma.project.update({ where: { id: 结了 }, data: { result: "线索流失", closedAt: new Date() } });
    expect(await 放回公海(乙, 结了)).toMatchObject({ ok: false, error: expect.stringContaining("已经结束") });
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 结了 } })).pooledAt).toBeNull();
    // 老数据：已经在公海里的有结局项目（客户整体进公海连带进来的，照 M-公海-02 不在这里管）
    const c2 = await 客户(老板.id, "客户二");
    const 公海里结了 = await 项目(乙.id, c2, "老流失");
    await 放回公海(乙, 公海里结了);
    await prisma.project.update({ where: { id: 公海里结了 }, data: { result: "线索流失", closedAt: new Date() } });
    expect(await 领取公海项目(丙, 公海里结了)).toMatchObject({ ok: false, error: expect.stringContaining("已经结束") });
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 公海里结了 } })).pooledAt).not.toBeNull();
    const 没结 = await 项目(乙.id, await 客户(老板.id, "客户三"), "在跟");
    expect(await 放回公海(乙, 没结)).toEqual({ ok: true });
    expect(await 领取公海项目(丙, 没结)).toEqual({ ok: true });
  });

  it("分配公海项目也拦有结局的：分不到、说原因、还在公海；没结局的照分", async () => {
    await setSetting("business", { projectMode: true, poolDays: 30 });
    invalidateSettingsCache();
    const 结了 = await 项目(乙.id, await 客户(老板.id, "客户四"), "老流失");
    await 放回公海(乙, 结了);
    await prisma.project.update({ where: { id: 结了 }, data: { result: "线索流失", closedAt: new Date() } });
    const 没结 = await 项目(乙.id, await 客户(老板.id, "客户五"), "在跟");
    await 放回公海(乙, 没结);
    当(老板);
    const r = await 分配公海项目([结了, 没结], 丙.id);
    expect(r).toMatchObject({ ok: true, 分到: [没结], 没分到: [{ id: 结了, 原因: expect.stringContaining("已经结束") }] });
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 结了 } })).pooledAt).not.toBeNull();
  });
});

describe("历史负责人看不到", () => {
  it("项目公海列表、统一公海页、单个项目认权限都挡乙；丙、老板、主管看得到", async () => {
    const c = await 客户(老板.id);
    const p = await 项目(乙.id, c);
    await 放回公海(乙, p);
    expect(await 我回避的公海项目(prisma, 乙.id)).toEqual([p]);

    expect(await 列表(乙)).not.toContain(p);
    expect(await 列表(丙)).toContain(p);
    expect(await 列表(老板)).toContain(p);
    expect(await 列表(经理)).toContain(p);

    expect(await 公海页项目(乙)).not.toContain(p);
    expect(await 公海页项目(丙)).toContain(p);

    const 公海里 = await prisma.project.findUniqueOrThrow({ where: { id: p } });
    expect(await 原负责人挡着(prisma, 乙, 公海里)).toBe(true);
    expect(await 原负责人挡着(prisma, 丙, 公海里)).toBe(false);
    expect(await 原负责人挡着(prisma, 老板, 公海里)).toBe(false);
    expect(await 原负责人挡着(prisma, 经理, 公海里)).toBe(false);
  });

  it("别人领走后就不在公海了，乙也不再回避；开关「原负责人看得到公海项目」开着不挡", async () => {
    const c = await 客户(老板.id);
    const p = await 项目(乙.id, c);
    await 放回公海(乙, p);
    公海规则.原负责人看得到公海项目 = true;
    expect(await 我回避的公海项目(prisma, 乙.id)).toEqual([]);
    expect(await 列表(乙)).toContain(p);
    公海规则.原负责人看得到公海项目 = false;
    await 领取公海项目(丙, p);
    expect(await 我回避的公海项目(prisma, 乙.id)).toEqual([]);
    expect(await 原负责人挡着(prisma, 乙, await prisma.project.findUniqueOrThrow({ where: { id: p } }))).toBe(false);
  });
});

describe("进公海关原负责人待办", () => {
  it("客户归别人：乙在这位客户上没做完的待办都关掉，记录留着；做完的、别人的、别的客户上的不动", async () => {
    const c = await 客户(老板.id);
    const 别的客户 = await 客户(乙.id, "另一位客户");
    const p = await 项目(乙.id, c);
    await 项目(乙.id, 别的客户, "别的项目");
    const 没做完 = await prisma.task.create({ data: { title: "回个电话", customerId: c, ownerId: 乙.id } });
    const 做完了 = await prisma.task.create({ data: { title: "发资料", customerId: c, ownerId: 乙.id, done: true } });
    const 别人的 = await prisma.task.create({ data: { title: "约见面", customerId: c, ownerId: 丙.id } });
    const 别处的 = await prisma.task.create({ data: { title: "送样品", customerId: 别的客户, ownerId: 乙.id } });
    await 放回公海(乙, p);
    const 看 = (id: string) => prisma.task.findUniqueOrThrow({ where: { id } });
    expect(await 看(没做完.id)).toMatchObject({ done: true, ownerId: 乙.id, title: `回个电话${进公海关待办尾}` });
    expect((await 看(没做完.id)).doneAt).not.toBeNull();
    expect(await 看(做完了.id)).toMatchObject({ done: true, title: "发资料" });
    expect(await 看(别人的.id)).toMatchObject({ done: false, title: "约见面" });
    expect(await 看(别处的.id)).toMatchObject({ done: false, title: "送样品" });
  });

  it("客户还归乙（名下有没结束的订单项目，客户不进公海）：只关标题点了这个项目名的", async () => {
    const c = await 客户(乙.id);
    const p = await 项目(乙.id, c, "一号项目");
    const 订单 = await 项目(乙.id, c, "二号项目");
    await prisma.project.update({ where: { id: 订单 }, data: { phase: "订单", node: "合同签订" } });
    const 这个 = await prisma.task.create({ data: { title: "「一号项目」该跟进了", customerId: c, ownerId: 乙.id } });
    const 那个 = await prisma.task.create({ data: { title: "「二号项目」该跟进了", customerId: c, ownerId: 乙.id } });
    const 客户上的 = await prisma.task.create({ data: { title: "回个电话", customerId: c, ownerId: 乙.id } });
    await 放回公海(乙, p);
    expect(await prisma.customerPool.count({ where: { customerId: c } })).toBe(0);
    expect((await prisma.task.findUniqueOrThrow({ where: { id: 这个.id } })).done).toBe(true);
    expect((await prisma.task.findUniqueOrThrow({ where: { id: 那个.id } })).done).toBe(false);
    expect((await prisma.task.findUniqueOrThrow({ where: { id: 客户上的.id } })).done).toBe(false);
  });

  it("开关关了 / 不是企业版：不关", async () => {
    公海规则.进公海关原负责人待办 = false;
    try {
      const c = await 客户(老板.id);
      const p = await 项目(乙.id, c);
      const t = await prisma.task.create({ data: { title: "回个电话", customerId: c, ownerId: 乙.id } });
      await 放回公海(乙, p);
      expect((await prisma.task.findUniqueOrThrow({ where: { id: t.id } })).done).toBe(false);
    } finally {
      公海规则.进公海关原负责人待办 = true;
    }
    vi.stubEnv("CRM_ENTERPRISE", "");
    const c2 = await 客户(老板.id);
    const p2 = await 项目(乙.id, c2);
    const t2 = await prisma.task.create({ data: { title: "回个电话", customerId: c2, ownerId: 乙.id } });
    await 放回公海(乙, p2);
    expect((await prisma.task.findUniqueOrThrow({ where: { id: t2.id } })).done).toBe(false);
  });
});
