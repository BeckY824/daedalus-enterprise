/**
 * 企业版「沟通必须挂项目」（11-17 客户定，取代 P-界面-35 / X-144；lib/biz-core/follow-needs-project.ts）。
 *   客户页记沟通（saveFollowUp）：没项目 / 没在推项目 / 都记不了 → 拦下说清楚、一条不存；几个在推项目没选 → 要选；只有一个 → 自动挂；
 *     公海客户没项目 → 先领取（不顺手领取）；待办 / 提醒照旧只挂客户；背调存档（企业版存进背调表、不写跟进）；
 *     没挂项目的待办改成沟通 → 拦（老的客户沟通照旧能改）
 *   完成跟进计划（saveFollowUp 的 附带.完成计划）：有项目照常记一笔 + 完成计划；没项目整条不存、计划不动（小框改走「只标完成」）
 *   项目详情记沟通（记项目沟通）：已进组的组员能记、ownerId 是记的人；已结束的项目不记
 *   首页 AI 记沟通卡（applyProposal）：卡上选了项目就挂它；几个没选要选；没项目拦下
 *   沟通可选项目：给完成计划小框、AI 卡用的那张单
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "小王", email: "s1", role: "SALES", title: "", avatar: null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/switch", () => ({ 企业版: () => true }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { dayjs } from "@/lib/utils";
import { saveFollowUp, type FollowUpInput } from "@/actions/customer-detail-actions";
import { 沟通可选项目 } from "@/actions/follow-pick-actions";
import { 领取 } from "@/actions/pool-claim-actions";
import { 公海按线开关key } from "@/lib/pool-by-line-switch";
import { applyProposal } from "@/actions/ai-apply";
import { 记项目沟通 } from "@/lib/flows/project-follow";
import { 规则 } from "@/lib/biz-core/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 存背调到客户 } from "@/actions/research-actions";
import { 初始状态 } from "@/lib/research/state";
import { 设客户背调 } from "@/lib/research/ent-switch";
import { 背调权限话 } from "@/lib/research/ent-store";
import { 无效客户不能记沟通话 } from "@/lib/project-core/pool-rules";
import {
  不挂项目也能存, 沟通没项目话, 沟通没在推项目话, 沟通项目都在公海话, 沟通要选项目话, 沟通都不能记话, 沟通项目已结束话, 沟通不是组员话, 待办改沟通话,
} from "@/lib/biz-core/follow-needs-project";

const 先领取话 = "这位客户在公海：先点「领取」，领取后再记沟通；名下没有你的项目时，先用「新建项目」建一个";
let 我: string, 同事: string, 客户: string;
let 序 = 0;
const 项目 = (补: Record<string, unknown> = {}) =>
  prisma.project.create({ data: { name: `项目${++序}`, customerId: 客户, ownerId: 我, creatorId: 我, phase: "商机", node: "明确需求", ...补 } });
const 记 = (补: Partial<FollowUpInput> = {}) => saveFollowUp({
  customerId: 客户, type: "PHONE", content: "聊了报价", status: "已完成", occurredAt: dayjs().format("YYYY-MM-DD HH:mm"), ...补,
});
const 挂在 = async (followUpId: string) => (await prisma.followUpProject.findUnique({ where: { followUpId } }))?.projectId ?? null;

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  await 设客户背调(true); // 12-02 Z12：背调总开关默认关，打开后才测存背调
  我 = (await prisma.user.create({ data: { email: "s1", name: "小王", title: "", role: "SALES", password: "x" } })).id;
  同事 = (await prisma.user.create({ data: { email: "s2", name: "小李", title: "", role: "SALES", password: "x" } })).id;
  await prisma.entMember.createMany({ data: [{ userId: 我, bizRole: "sales" }, { userId: 同事, bizRole: "sales" }] });
  mocks.user = { ...mocks.user, id: 我, role: "SALES" };
  客户 = (await prisma.customer.create({ data: { name: "客户甲", phone: "13800000001", salesOwnerId: 我, contacts: { create: { name: "测试联系人", isPrimary: true } } } })).id;
});

describe("客户页记沟通", () => {
  it("客户一个项目都没有：拦下说先建项目，一条不存", async () => {
    expect(await 记()).toEqual({ ok: false, error: 沟通没项目话, 没项目: true });
    expect(await prisma.followUp.count()).toBe(0);
  });

  it("项目都已结束或在公海：拦下说没有在推的项目", async () => {
    await 项目({ result: "丢单" });
    await 项目({ pooledAt: new Date() });
    expect(await 记()).toEqual({ ok: false, error: 沟通没在推项目话, 没项目: true });
    expect(await prisma.followUp.count()).toBe(0);
  });

  it("在推项目都是同事的、我不在组里：拦下说找负责人或新建", async () => {
    await 项目({ ownerId: 同事, creatorId: 同事 });
    expect(await 记()).toEqual({ ok: false, error: 沟通都不能记话 });
    expect(await prisma.followUp.count()).toBe(0);
  });

  it("几个在推项目、没选：要选（不猜）；选了挂选的那个", async () => {
    await 项目();
    const 二 = await 项目();
    expect(await 记()).toEqual({ ok: false, error: 沟通要选项目话 });
    expect(await prisma.followUp.count()).toBe(0);
    const r = await 记({ projectId: 二.id });
    expect(r).toMatchObject({ ok: true });
    expect(await 挂在((r as { id: string }).id)).toBe(二.id);
  });

  it("只有一个能记的在推项目（另有同事的、已结束的、我能记售后回访的交付结清）：没选也自动挂它，不挑交付结清", async () => {
    const 我的 = await 项目();
    await 项目({ ownerId: 同事, creatorId: 同事 });
    await 项目({ result: "成功交付" });
    await 项目({ result: "交付结清", phase: "订单", node: "交付" });
    const r = await 记();
    expect(r).toMatchObject({ ok: true });
    expect(await 挂在((r as { id: string }).id)).toBe(我的.id);
  });

  it("选了已结束的项目：不存（不再记成客户沟通）", async () => {
    await 项目();
    const 结束 = await 项目({ result: "丢单" });
    expect(await 记({ projectId: 结束.id })).toEqual({ ok: false, error: 沟通项目已结束话 });
    expect(await prisma.followUp.count()).toBe(0);
  });

  it("待办、提醒：没项目照样只挂客户", async () => {
    const 后天 = dayjs().add(2, "day").format("YYYY-MM-DD HH:mm");
    for (const type of ["TASK", "REMIND"]) {
      const r = await 记({ type, content: `要做的事 ${type}`, status: "待处理", dueAt: 后天, dueHasTime: true });
      expect(r).toMatchObject({ ok: true });
      expect(await 挂在((r as { id: string }).id)).toBeNull();
    }
  });

  it("背调存档：存进背调表、不写跟进（企业版不走跟进这条路）", async () => {
    expect(await 不挂项目也能存(() => 记({ type: "OTHER", content: "背调报告" }))).toMatchObject({ ok: true });
    const 背调 = { ...初始状态({ name: "客户甲" }), done: true };
    expect(await 存背调到客户(客户, 背调)).toMatchObject({ ok: true });
    // 企业版存背调到客户改存背调表（11-12），不再写跟进：跟进只剩上面「不挂项目也能存」写的那一条
    expect(await prisma.followUp.count({ where: { customerId: 客户, type: "OTHER" } })).toBe(1);
    expect(await prisma.entCustomerResearch.count({ where: { customerId: 客户 } })).toBe(1);
    expect(await prisma.followUpProject.count()).toBe(0);
    // 那一段过了就不免了
    expect(await 记({ type: "OTHER", content: "随手记" })).toMatchObject({ ok: false, error: 沟通没项目话 });
  });

  it("公海客户没在推项目：说先领取，不顺手领走", async () => {
    await prisma.customer.update({ where: { id: 客户 }, data: { salesOwnerId: 同事 } });
    await prisma.customerPool.create({ data: { customerId: 客户, reason: "手动", userId: 同事 } });
    expect(await 记()).toEqual({ ok: false, error: 先领取话, 没项目: true });
    expect(await prisma.customerPool.count({ where: { customerId: 客户 } })).toBe(1);
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: 客户 } })).salesOwnerId).toBe(同事);
  });

  it("[T-0893] 公海客户、同事另有在推项目：能领 / 原负责人 / 渠道运营 / 标了无效 / 回收站副手各说各的，和客户页同一句；首页 AI 卡说到客户页去点", async () => {
    await 项目({ ownerId: 同事, creatorId: 同事 });
    await prisma.customer.update({ where: { id: 客户 }, data: { salesOwnerId: 同事 } });
    await prisma.customerPool.create({ data: { customerId: 客户, reason: "手动", userId: 同事 } });
    const 错 = async () => ((await 记()) as { error?: string }).error;
    const 卡错 = async () => ((await applyProposal({ id: "k", kind: "add_followup", customerId: 客户, customerName: "客户甲", type: "PHONE", title: "", content: "聊了报价", occurredAt: dayjs().format("YYYY-MM-DD HH:mm"), reason: "测试" })) as { error?: string }).error;
    expect(await 错()).toBe(先领取话);
    expect(await 卡错()).toBe("这位客户在公海：先到客户页点「领取」，领取后再记沟通；名下没有你的项目时，先用「新建项目」建一个");
    await prisma.customer.update({ where: { id: 客户 }, data: { poolPrevOwnerId: 我 } });
    expect(await 错()).toBe("这位客户在公海：还在冷却期，原负责人暂时不能领回，等同事领取后由 TA 记沟通");
    await prisma.customer.update({ where: { id: 客户 }, data: { poolPrevOwnerId: null } });
    const 角色 = async (bizRole: string) => { await prisma.entMember.update({ where: { userId: 我 }, data: { bizRole } }); 忘掉企业版范围(); };
    await 角色("channel_ops");
    expect(await 错()).toBe("这位客户在公海：你的角色不能领取，要先由销售领取或分配给销售，才能记沟通");
    await 角色("sales");
    await prisma.customer.update({ where: { id: 客户 }, data: { poolInvalidAt: new Date(1_700_000_000_000) } });
    expect(await 错()).toBe(无效客户不能记沟通话);
    const 记录 = await prisma.entPoolInvalidLog.create({ data: { customerId: 客户, at: new Date(1_700_000_000_000), byUserId: "x", reason: "号码停机。" } });
    expect(await 错()).toMatch(new RegExp(`^${无效客户不能记沟通话}；.*日标的，原因：号码停机$`));
    await prisma.entPoolInvalidLog.delete({ where: { id: 记录.id } });
    await setSetting("enterprise.trash_helpers", 我); 忘掉企业版范围();
    expect(await 错()).toBe("这位客户标了无效，领不了也不能记沟通：先点「恢复」");
    expect(await 卡错()).toBe("这位客户标了无效，领不了也不能记沟通：先到客户页点「恢复」");
    await 角色("channel_ops");
    expect(await 错()).toBe("这位客户标了无效，领不了也不能记沟通：先点「恢复」");
    expect(await prisma.followUp.count()).toBe(0);
    expect(await prisma.customerPool.count({ where: { customerId: 客户 } })).toBe(1);
  });

  it("[T-1155c] 能领但当不了负责人（总管理、客户名下有分出去的项目）：只说先分配给销售", async () => {
    await 项目({ ownerId: 同事, creatorId: 同事, pooledAt: new Date(1_700_000_000_000) }); // 项目也在公海：没有能记的在推项目，领出来就算已分出
    await prisma.customer.update({ where: { id: 客户 }, data: { salesOwnerId: 同事 } });
    await prisma.customerPool.create({ data: { customerId: 客户, reason: "手动", userId: 同事 } });
    await prisma.entMember.update({ where: { userId: 我 }, data: { bizRole: "director" } }); 忘掉企业版范围();
    expect(((await 记()) as { error?: string }).error).toBe("这位客户在公海：先分配给销售，才能记沟通");
    expect(((await 记({ 售后回访: true })) as { error?: string }).error).toBe("这位客户在公海，先分配给销售，再记售后回访");
    expect(await prisma.followUp.count()).toBe(0);
  });

  it("[T-0893] 公海按业务线开着：别线客户说由本线销售领取，不叫他去领；判不出线、没设线、本线、开关关着照旧", async () => {
    await 项目({ ownerId: 同事, creatorId: 同事 });
    await prisma.customer.update({ where: { id: 客户 }, data: { salesOwnerId: 同事, bizLine: "内贸" } });
    await prisma.customerPool.create({ data: { customerId: 客户, reason: "手动", userId: 同事 } });
    const 设线 = async (line: string | null) => { await prisma.entMember.update({ where: { userId: 我 }, data: { line } }); 忘掉企业版范围(); };
    const 设开关 = async (on: boolean) => { await setSetting(公海按线开关key, on); invalidateSettingsCache(); };
    const 错 = async (补: Partial<FollowUpInput> = {}) => ((await 记(补)) as { error?: string }).error;
    const 卡错 = async () => ((await applyProposal({ id: "k", kind: "add_followup", customerId: 客户, customerName: "客户甲", type: "PHONE", title: "", content: "聊了报价", occurredAt: dayjs().format("YYYY-MM-DD HH:mm"), reason: "测试" })) as { error?: string }).error;
    const 别线话 = "这位客户在公海：不是你业务线的，由本线销售领取后记沟通";
    await 设线("外贸");
    expect(await 错()).toBe(先领取话); // 开关关着
    expect(await 错({ 售后回访: true })).toBe("这位客户在公海，先领取或分配，再记售后回访");
    await 设开关(true);
    expect(await 错()).toBe(别线话);
    expect(await 卡错()).toBe(别线话);
    expect(await 错({ 售后回访: true })).toBe(别线话);
    // 说的和领取时服务端判的是同一回事
    expect(await 领取([客户])).toMatchObject({ ok: false, error: expect.stringContaining("不是外贸线的") });
    await prisma.customer.update({ where: { id: 客户 }, data: { poolInvalidAt: new Date(1_700_000_000_000) } });
    expect(await 错()).toBe(无效客户不能记沟通话);
    await prisma.customer.update({ where: { id: 客户 }, data: { poolInvalidAt: null, bizLine: null } });
    expect(await 错()).toBe(先领取话); // 判不出线
    await prisma.customer.update({ where: { id: 客户 }, data: { bizLine: "内贸" } });
    await 设线(null);
    expect(await 错()).toBe(先领取话);
    await 设线("内贸");
    expect(await 错()).toBe(先领取话);
    expect(await prisma.followUp.count()).toBe(0);
    expect(await prisma.customerPool.count({ where: { customerId: 客户 } })).toBe(1);
  });

  it("[T-0893] 公海客户、自己有几个能记的在推项目没选：说要选项目，不叫人先领取", async () => {
    await 项目(); await 项目();
    await prisma.customerPool.create({ data: { customerId: 客户, reason: "手动", userId: 同事 } });
    expect(await 记()).toEqual({ ok: false, error: 沟通要选项目话 });
  });

  // 11-20 c2 实操：公海回收站里的无效客户（P-公海-09）领不了（M-权限-03）。真正的沟通挂不上在推项目：整条不存、说先恢复（原来照存一条、领取悄悄没成）
  it("标了无效的公海客户、名下没有我能记的在推项目：沟通不记、不领，说要先恢复", async () => {
    const 项 = await 项目({ ownerId: "", pooledAt: new Date() });
    await prisma.customer.update({ where: { id: 客户 }, data: { salesOwnerId: 同事, poolInvalidAt: new Date() } });
    await prisma.customerPool.create({ data: { customerId: 客户, reason: "手动", userId: 同事 } });
    expect(await 记()).toEqual({ ok: false, error: 无效客户不能记沟通话 });
    // 带了项目、项目不行（在公海里），手上又没别的能记：说无效、哪天标的、原因（实操 0102：原来只叫人另选项目，T-1889）
    expect(await 记({ projectId: 项.id })).toEqual({ ok: false, error: 无效客户不能记沟通话 });
    const 标记 = await prisma.entPoolInvalidLog.create({ data: { customerId: 客户, at: new Date(1_700_000_000_000), byUserId: 同事, reason: "客户甲的测试联系人说不做了" } });
    const 带原因 = (await 记({ projectId: 项.id }) as { error: string }).error;
    expect(带原因).toMatch(new RegExp(`^${无效客户不能记沟通话}；.*月.*日标的，原因：`));
    expect(带原因).not.toMatch(/客户甲|测试联系人/);
    await prisma.entPoolInvalidLog.delete({ where: { id: 标记.id } });
    // 手上另有能记的在推项目：照原话说是这个项目的问题，让人换一个
    const 另有 = await 项目({ ownerId: 我 });
    const 换一个 = (await 记({ projectId: 项.id }) as { error: string }).error;
    expect(换一个).not.toContain("无效");
    await prisma.project.delete({ where: { id: 另有.id } });
    expect(await 记({ type: "OTHER", content: "随手记" })).toEqual({ ok: false, error: 无效客户不能记沟通话 });
    expect(await prisma.followUp.count({ where: { customerId: 客户 } })).toBe(0);
    expect(await prisma.customerPool.count({ where: { customerId: 客户 } })).toBe(1);
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: 客户 } })).salesOwnerId).toBe(同事);
  });

  // 审查 29A：同事 A 把客户退回公海、又标了无效，我名下在推的项目留在原处（pooledAt 空）。首页 AI 记沟通卡 / 完成计划带 projectId 走这里，
  // 和项目页 记项目沟通Action 一样照记、挂我的项目；客户不领、还在公海、无效标不动
  it("标了无效的公海客户、我名下在推项目留在原处：挂上这个项目照记，不领客户", async () => {
    const 项 = await 项目({ ownerId: 我 });
    await prisma.customer.update({ where: { id: 客户 }, data: { salesOwnerId: 同事, poolInvalidAt: new Date() } });
    await prisma.customerPool.create({ data: { customerId: 客户, reason: "手动", userId: 同事 } });
    const 带项目 = await 记({ projectId: 项.id });
    expect(带项目).toMatchObject({ ok: true });
    expect(带项目).not.toHaveProperty("领取了");
    expect(await 挂在((带项目 as { id: string }).id)).toBe(项.id);
    // 没选：能记的只有这一个，自动挂它
    const 没选 = await 记({ content: "又聊了一次" });
    expect(没选).toMatchObject({ ok: true });
    expect(await 挂在((没选 as { id: string }).id)).toBe(项.id);
    expect(await prisma.customerPool.count({ where: { customerId: 客户 } })).toBe(1);
    const 客 = await prisma.customer.findUniqueOrThrow({ where: { id: 客户 } });
    expect(客.salesOwnerId).toBe(同事);
    expect(客.poolInvalidAt).not.toBeNull();
  });

  // 复审 29A：我名下两个在推项目留在原处，不选项目记沟通——是「请选一个」，不是「无效不能记」
  it("标了无效的公海客户、我名下两个在推项目留在原处、没选：照旧说请选一个关联项目", async () => {
    await 项目({ ownerId: 我 });
    await 项目({ ownerId: 我 });
    await prisma.customer.update({ where: { id: 客户 }, data: { salesOwnerId: 同事, poolInvalidAt: new Date() } });
    await prisma.customerPool.create({ data: { customerId: 客户, reason: "手动", userId: 同事 } });
    expect(await 记()).toEqual({ ok: false, error: 沟通要选项目话 });
    expect(await prisma.followUp.count({ where: { customerId: 客户 } })).toBe(0);
    expect(await prisma.customerPool.count({ where: { customerId: 客户 } })).toBe(1);
  });

  it("标了无效的公海客户：待办 / 提醒照旧能存（只挂客户），背调存档被公海挡下，都不领客户", async () => {
    await prisma.customer.update({ where: { id: 客户 }, data: { salesOwnerId: 同事, poolInvalidAt: new Date() } });
    await prisma.customerPool.create({ data: { customerId: 客户, reason: "手动", userId: 同事 } });
    const 后天 = dayjs().add(2, "day").format("YYYY-MM-DD HH:mm");
    expect(await 记({ type: "TASK", content: "要做的事", status: "待处理", dueAt: 后天, dueHasTime: true })).toMatchObject({ ok: true });
    // 企业版背调存档走背调表，公海里的客户（含标了无效的）不能存（客户背调挡），也就不写跟进、不领客户
    expect(await 存背调到客户(客户, { ...初始状态({ name: "客户甲" }), done: true })).toEqual({ ok: false, error: 背调权限话.公海 });
    expect(await prisma.followUp.count({ where: { customerId: 客户 } })).toBe(1);
    expect(await prisma.customerPool.count({ where: { customerId: 客户 } })).toBe(1);
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: 客户 } })).salesOwnerId).toBe(同事);
  });

  it("没挂项目的待办改成沟通：拦；挂了项目的、老的客户沟通照旧能改", async () => {
    await prisma.entMember.update({ where: { userId: 我 }, data: { bizRole: "sales_mgr" } });
    const 待办 = await prisma.followUp.create({ data: { title: "", customerId: 客户, type: "TASK", content: "要做", status: "已完成", occurredAt: new Date(), ownerId: 我 } });
    const 改 = (id: string, type: string, 版本: Date) => saveFollowUp({ id, 版本: 版本.toISOString(), customerId: 客户, type, content: "改了沟通内容", status: "已完成", occurredAt: dayjs().subtract(1, "hour").format("YYYY-MM-DD HH:mm") });
    expect(await 改(待办.id, "PHONE", 待办.updatedAt)).toEqual({ ok: false, error: 待办改沟通话 });
    const 老沟通 = await prisma.followUp.create({ data: { title: "", customerId: 客户, type: "PHONE", content: "老的", status: "已完成", occurredAt: new Date(), ownerId: 我 } });
    expect(await 改(老沟通.id, "WECHAT", 老沟通.updatedAt)).toMatchObject({ ok: true });
  });
});

describe("完成跟进计划时顺带记的一笔", () => {
  const 计划 = () => prisma.followPlan.create({ data: { subject: "发报价", plannedAt: new Date(), method: "电话沟通", customerId: 客户, ownerId: 我 } });
  const 完成着记 = (planId: string, 补: Partial<FollowUpInput> = {}) => 记({ ...补, 附带: { tasks: [], 完成计划: planId } });

  it("有项目：照常记一笔挂上项目，计划完成", async () => {
    const p = await 项目();
    const plan = await 计划();
    const r = await 完成着记(plan.id);
    expect(r).toMatchObject({ ok: true });
    expect(await 挂在((r as { id: string }).id)).toBe(p.id);
    expect((await prisma.followPlan.findUniqueOrThrow({ where: { id: plan.id } })).done).toBe(true);
  });

  it("没项目：整条不存，计划不动（小框只标完成那条路走 completePlan）；小框拿到的可选项目是空的", async () => {
    const plan = await 计划();
    expect(await 完成着记(plan.id)).toMatchObject({ ok: false, error: 沟通没项目话 });
    expect(await prisma.followUp.count()).toBe(0);
    expect((await prisma.followPlan.findUniqueOrThrow({ where: { id: plan.id } })).done).toBe(false);
    expect(await 沟通可选项目(客户)).toMatchObject({ ok: true, 项目们: [], 能建项目: true });
  });

  it("沟通可选项目一个能选的都没有时的那句（T-0849）：真没项目不带；都在公海说在公海；有结束的说没有在推的；有在推的不带", async () => {
    const 话 = async () => { const r = await 沟通可选项目(客户); return r.ok ? r.没项目话 : r.error; };
    expect(await 话()).toBeUndefined();
    const 海 = await 项目({ ownerId: "", pooledAt: new Date(0) });
    expect(await 话()).toBe(沟通项目都在公海话);
    const 丢 = await 项目({ result: "丢单" });
    expect(await 话()).toBe(沟通没在推项目话);
    await prisma.project.delete({ where: { id: 海.id } });
    expect(await 话()).toBe(沟通没在推项目话);
    await prisma.project.delete({ where: { id: 丢.id } });
    await 项目({ pooledAt: new Date(0) }); await 项目();
    expect(await 话()).toBeUndefined();
  });

  it("看得到客户、不能建项目的人（T-0849 审后）：只说请负责人处理，不叫他领取或新建", async () => {
    await prisma.entMember.update({ where: { userId: 我 }, data: { bizRole: "sales_mgr" } });
    await prisma.entMember.update({ where: { userId: 同事 }, data: { dottedManagerId: 我 } });
    await prisma.customer.update({ where: { id: 客户 }, data: { salesOwnerId: 同事 } });
    const 海 = await 项目({ ownerId: 同事, pooledAt: new Date(0) });
    await prisma.setting.upsert({ where: { key: 规则.按组织看客户.key }, update: { value: "true" }, create: { key: 规则.按组织看客户.key, value: "true" } });
    invalidateSettingsCache();
    忘掉企业版范围();
    const 问 = () => 以谁的身份(我, () => 沟通可选项目(客户));
    expect(await 问()).toMatchObject({ ok: true, 项目们: [], 能建项目: false, 没项目话: "这位客户的项目在公海，请联系负责人处理" });
    await prisma.project.update({ where: { id: 海.id }, data: { pooledAt: null, result: "丢单" } });
    expect(await 问()).toMatchObject({ ok: true, 能建项目: false, 没项目话: "这位客户没有在推的项目（都已结束或在公海），请联系负责人处理" });
  });

  it("客户和项目都在公海：记沟通卡上和保存时同一句，领不了的人不叫他去领取（1222B-3）", async () => {
    await prisma.customer.update({ where: { id: 客户 }, data: { salesOwnerId: 同事 } });
    await prisma.customerPool.create({ data: { customerId: 客户, reason: "测试" } });
    await 项目({ ownerId: "", creatorId: 同事, pooledAt: new Date(0) });
    const 设 = async (bizRole: string, line: string | null = null) => { await prisma.entMember.update({ where: { userId: 我 }, data: { bizRole, line } }); 忘掉企业版范围(); };
    const 卡 = async () => { const r = await 沟通可选项目(客户); if (!r.ok) throw new Error(r.error); return r; };
    const 存 = async () => { const r = await 记({ 不在客户页: true }); return r.ok ? "存上了" : r.error; };
    // 能领的：先领取或新建一个
    expect((await 卡()).没项目话).toBe("这位客户在公海：先到客户页点「领取」，领取后再记沟通；名下没有你的项目时，先用「新建项目」建一个");
    expect(await 存()).toBe((await 卡()).没项目话);
    // 能建项目、角色不能领（市场管理）
    await 设("marketing_mgr");
    const 市管 = await 卡();
    expect(市管).toMatchObject({ 能建项目: true, 没项目话: "这位客户在公海：你的角色不能领取，要先由销售领取或分配给销售，才能记沟通" });
    expect(await 存()).toBe(市管.没项目话);
    // 标了无效
    await 设("sales");
    await prisma.customer.update({ where: { id: 客户 }, data: { poolInvalidAt: new Date(0) } });
    expect((await 卡()).没项目话).toBe(无效客户不能记沟通话);
    expect(await 存()).toBe(无效客户不能记沟通话);
    // 别的业务线：不叫他去领，也不带出客户、项目名
    await prisma.customer.update({ where: { id: 客户 }, data: { poolInvalidAt: null, bizLine: "内贸" } });
    await setSetting(公海按线开关key, true); invalidateSettingsCache();
    await 设("sales", "外贸");
    const 别 = JSON.stringify(await 沟通可选项目(客户));
    expect(别).not.toMatch(/点「领取」|先领取|客户甲|项目\d/u);
    expect(await prisma.followUp.count()).toBe(0);
  });

  it("客户没进公海、只有项目在公海：角色不能领的人只说新建一个，不叫他领取（1222B-3）", async () => {
    await 项目({ ownerId: "", creatorId: 同事, pooledAt: new Date(0) });
    await prisma.entMember.update({ where: { userId: 我 }, data: { bizRole: "marketing_mgr" } });
    忘掉企业版范围();
    expect(await 沟通可选项目(客户)).toMatchObject({ ok: true, 能建项目: true, 没项目话: "这位客户的项目在公海，新建一个项目再记沟通" });
  });

  it("沟通可选项目的「能建项目」和服务端 给客户建项目 同一把尺：自己的客户 true，虚线下属的客户（只读）false，同样的客户页入口也这么摆", async () => {
    await prisma.entMember.update({ where: { userId: 我 }, data: { bizRole: "sales_mgr" } });
    await prisma.entMember.update({ where: { userId: 同事 }, data: { dottedManagerId: 我 } });
    const 下属的 = (await prisma.customer.create({ data: { name: "客户乙", phone: "13800000002", salesOwnerId: 同事, contacts: { create: { name: "测试联系人", isPrimary: true } } } })).id;
    await prisma.setting.upsert({ where: { key: 规则.按组织看客户.key }, update: { value: "true" }, create: { key: 规则.按组织看客户.key, value: "true" } });
    invalidateSettingsCache();
    忘掉企业版范围();
    await 以谁的身份(我, async () => {
      expect(await 沟通可选项目(客户)).toMatchObject({ ok: true, 能建项目: true });
      expect(await 沟通可选项目(下属的)).toMatchObject({ ok: true, 能建项目: false });
    });
  });

  it("沟通可选项目：只列我能记的在推项目，组员进组的也算", async () => {
    const 我的 = await 项目({ name: "我的" });
    const 同事的 = await 项目({ name: "同事的", ownerId: 同事, creatorId: 同事 });
    await prisma.projectMember.create({ data: { projectId: 同事的.id, userId: 我, inviteStatus: "JOINED" } });
    await 项目({ name: "别人的", ownerId: 同事, creatorId: 同事 });
    await 项目({ name: "结束的", result: "丢单" });
    const r = await 沟通可选项目(客户);
    expect(r.ok && r.项目们?.map((x) => x.id).sort()).toEqual([我的.id, 同事的.id].sort());
  });
});

describe("项目详情记沟通（记项目沟通）", () => {
  const 向导 = { type: "PHONE", content: "项目上聊了", occurredAt: dayjs().subtract(1, "hour").toISOString(), 下一步: "发报价", 阶段: "商机" };

  it("已进组的组员能记：记录是组员记的，项目负责人不变；只是被邀请的不能记", async () => {
    const p = await 项目({ ownerId: 同事, creatorId: 同事 });
    await prisma.projectMember.create({ data: { projectId: p.id, userId: 我, inviteStatus: "INVITED" } });
    expect(await 记项目沟通({ id: 我, role: "SALES" }, p.id, 向导)).toEqual({ ok: false, error: 沟通不是组员话 });
    await prisma.projectMember.update({ where: { projectId_userId: { projectId: p.id, userId: 我 } }, data: { inviteStatus: "JOINED" } });
    const r = await 记项目沟通({ id: 我, role: "SALES" }, p.id, 向导);
    expect(r).toMatchObject({ ok: true });
    const f = await prisma.followUp.findUniqueOrThrow({ where: { id: r.followUpId! } });
    expect(f.ownerId).toBe(我);
    expect(await 挂在(f.id)).toBe(p.id);
    expect((await prisma.project.findUniqueOrThrow({ where: { id: p.id } })).ownerId).toBe(同事);
  });

  it("已结束的项目：不记", async () => {
    const p = await 项目({ result: "丢单" });
    expect(await 记项目沟通({ id: 我, role: "SALES" }, p.id, 向导)).toEqual({ ok: false, error: 沟通项目已结束话 });
    expect(await prisma.followUp.count()).toBe(0);
  });
});

describe("首页 AI 记沟通卡", () => {
  beforeEach(async () => {
    await setSetting("business", { projectMode: true });
    invalidateSettingsCache();
  });
  const 卡 = (补: Record<string, unknown> = {}) => applyProposal({
    id: `f${++序}`, kind: "add_followup", customerId: 客户, customerName: "客户甲", reason: "测试",
    type: "PHONE", title: "", content: `电话聊了报价 ${序}`, occurredAt: dayjs().subtract(1, "hour").toISOString(), ...补,
  });
  const 最新挂在 = async () => 挂在((await prisma.followUp.findFirstOrThrow({ orderBy: { createdAt: "desc" } })).id);

  it("没项目：拦下说先建项目", async () => {
    expect(await 卡()).toMatchObject({ ok: false, error: 沟通没项目话 });
    expect(await prisma.followUp.count()).toBe(0);
  });

  it("几个在推项目没选：要选；卡上选了就挂选的那个", async () => {
    await 项目();
    const 二 = await 项目();
    expect(await 卡()).toMatchObject({ ok: false, error: 沟通要选项目话 });
    expect(await 卡({ projectId: 二.id })).toMatchObject({ ok: true });
    expect(await 最新挂在()).toBe(二.id);
  });

  it("唯一在推项目是同事的、我已进组：挂上（组员可记）", async () => {
    const p = await 项目({ ownerId: 同事, creatorId: 同事 });
    await prisma.projectMember.create({ data: { projectId: p.id, userId: 我, inviteStatus: "JOINED" } });
    expect(await 卡()).toMatchObject({ ok: true });
    expect(await 最新挂在()).toBe(p.id);
  });

  it("待办卡：没项目照样记在客户下", async () => {
    expect(await 卡({ type: "TASK" })).toMatchObject({ ok: true });
    expect(await 最新挂在()).toBeNull();
  });
});
